import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  ExecutiveBriefing,
  ImageGrievanceAnalysis,
  ImageVerification,
  OfficerCopilotResult,
  ResolutionVerification,
} from '../shared/types.ts';

/**
 * Gemini-assist service — the free-tier Google Gemini features layered on top of
 * the primary JanataVoice-BD / Modal triage engine:
 *
 *   1. Image-to-Grievance        (analyzeImageToGrievance)   — Citizen Portal
 *   4. Officer AI Co-pilot       (officerAssist)             — Triage & Field
 *   5. Resolution Verification   (verifyResolution)          — Field & Dept Head
 *   6. Executive AI Insights     (executiveSummary)          — Dept Head & Cabinet
 *
 * EVERY function degrades gracefully: if GEMINI_API_KEY is missing, the model is
 * rate-limited, or a call throws, it returns a usable fallback payload rather
 * than crashing. The server never surfaces a 500 for "AI is down".
 */

/**
 * Model is configurable via GEMINI_MODEL. The feature request named the free-tier
 * `gemini-2.5-flash`, but the live Gemini API now returns that model as
 * deprecated ("no longer available to new users") and directs callers to its
 * free-tier successor `gemini-3.5-flash-lite`, which is what we default to so the
 * AI features work out of the box. Override with GEMINI_MODEL for any other model
 * (e.g. GEMINI_MODEL=gemini-2.5-flash).
 */
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// ---------------------------------------------------------------------------
// Image resolution — turn a data URL / local asset path / http(s) URL into the
// inline base64 bytes Gemini Vision expects. Returns null (never throws) when it
// cannot be resolved, so callers fall back to the "manual review" path.
// ---------------------------------------------------------------------------

interface InlineImage {
  mimeType: string;
  data: string;
}

function parseDataUrl(src: string): InlineImage | null {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(src);
  if (!match) return null;
  const mimeType = match[1] || 'image/jpeg';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] ?? '';
  const data = isBase64 ? payload : Buffer.from(decodeURIComponent(payload)).toString('base64');
  return { mimeType, data };
}

/** Map a served asset path (e.g. /src/assets/.. or /assets/..) to a safe on-disk file. */
function resolveLocalAsset(src: string): string | null {
  const clean = src.split('?')[0].split('#')[0];
  if (clean.includes('..')) return null;
  const root = process.cwd();
  let abs: string | null = null;
  if (clean.startsWith('/src/assets/')) {
    abs = path.resolve(root, '.' + clean); // -> <cwd>/src/assets/...
  } else if (clean.startsWith('/assets/')) {
    abs = path.resolve(root, 'public' + clean); // -> <cwd>/public/assets/...
  }
  if (!abs) return null;
  const srcAssets = path.resolve(root, 'src/assets');
  const pubAssets = path.resolve(root, 'public/assets');
  if (!abs.startsWith(srcAssets) && !abs.startsWith(pubAssets)) return null;
  return fs.existsSync(abs) ? abs : null;
}

function mimeFromExt(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

async function resolveImageToInlineData(
  src: string | undefined | null,
  explicitMime?: string,
): Promise<InlineImage | null> {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;

  // 1. Data URL (citizen/field uploads arrive this way).
  if (trimmed.startsWith('data:')) return parseDataUrl(trimmed);

  // 2. Local served asset (seeded evidence / repaired-road samples).
  const localFile = resolveLocalAsset(trimmed);
  if (localFile) {
    try {
      const data = fs.readFileSync(localFile).toString('base64');
      return { mimeType: explicitMime || mimeFromExt(localFile), data };
    } catch {
      return null;
    }
  }

  // 3. Remote http(s) image — fetch with a short timeout + size guard.
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const resp = await fetch(trimmed, { signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok) return null;
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.byteLength > 18 * 1024 * 1024) return null; // stay within inline limits
      const mimeType = explicitMime || resp.headers.get('content-type') || 'image/jpeg';
      return { mimeType: mimeType.split(';')[0].trim(), data: buf.toString('base64') };
    } catch {
      return null;
    }
  }

  // 4. Bare base64 with an explicit mime.
  if (explicitMime && /^[A-Za-z0-9+/=\s]+$/.test(trimmed) && trimmed.length > 64) {
    return { mimeType: explicitMime, data: trimmed.replace(/\s+/g, '') };
  }
  return null;
}

/** Strip code fences / stray prose and parse the first JSON object a model emits. */
function safeParseJson<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  let text = raw.trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) text = text.slice(start, end + 1);
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

// ===========================================================================
// Feature 1 — Image-to-Grievance
// ===========================================================================

export async function analyzeImageToGrievance(input: {
  imageBase64?: string;
  imageMimeType?: string;
  imageUrl?: string;
}): Promise<ImageGrievanceAnalysis> {
  const unavailable: ImageGrievanceAnalysis = {
    available: false,
    isCivicIssue: true, // do not block submission when AI is down
    confidence: 0,
    descriptionEn: '',
    descriptionBn: '',
    suggestedCategory: '',
    engine: 'unavailable',
  };

  if (!isGeminiConfigured()) return unavailable;

  const inline =
    (await resolveImageToInlineData(input.imageBase64 ?? input.imageUrl, input.imageMimeType)) ??
    (await resolveImageToInlineData(input.imageUrl, input.imageMimeType));
  if (!inline) return unavailable;

  try {
    const ai = getGeminiClient();
    const systemInstruction = `You are the civic-issue vision analyst for the Government of Bangladesh grievance portal "Nagorik Protikar".
Look at the attached photo and decide whether it depicts a GENUINE public civic/municipal issue a citizen would report to the government — e.g. a burst water pipe, waterlogged or broken road, pothole, overflowing drain/garbage, fallen/leaning electric pole, live/dangling wire, broken streetlight, damaged footpath, illegal construction, or similar public-infrastructure problem.
It is NOT a civic issue if it is a selfie or portrait of people, a pet, food, a screenshot, a meme, indoor/private household scenes, product photos, or any random/irrelevant image.
If it IS a civic issue: write a concise, factual 1–2 sentence grievance description in BOTH natural English and natural Bangla (describe only what is visibly wrong and, if visible, where), and pick the single best category label (short, e.g. "Water main burst", "Road damage / pothole", "Waterlogging", "Live electric hazard", "Street light outage", "Garbage / drainage"). Also suggest the responsible agency code from: DHAKA_WASA, DPDC, LGD, BRTA, POLICE_999, HEALTH.
If it is NOT a civic issue, set isCivicIssue=false and give a short, polite bilingual reason telling the citizen the photo is not a valid civic complaint.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: {
        parts: [
          { inlineData: { mimeType: inline.mimeType, data: inline.data } },
          { text: 'Analyze this photo for a civic grievance.' },
        ],
      },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isCivicIssue: { type: Type.BOOLEAN },
            confidence: { type: Type.NUMBER },
            descriptionEn: { type: Type.STRING },
            descriptionBn: { type: Type.STRING },
            suggestedCategory: { type: Type.STRING },
            suggestedAgency: { type: Type.STRING },
            rejectionReasonEn: { type: Type.STRING },
            rejectionReasonBn: { type: Type.STRING },
          },
          required: ['isCivicIssue', 'confidence', 'descriptionEn', 'descriptionBn', 'suggestedCategory'],
        },
      },
    });

    const parsed = safeParseJson<Partial<ImageGrievanceAnalysis>>(response.text);
    if (!parsed || typeof parsed.isCivicIssue !== 'boolean') return unavailable;

    return {
      available: true,
      isCivicIssue: parsed.isCivicIssue,
      confidence: clamp01(Number(parsed.confidence ?? 0.7)),
      descriptionEn: String(parsed.descriptionEn ?? '').trim(),
      descriptionBn: String(parsed.descriptionBn ?? '').trim(),
      suggestedCategory: String(parsed.suggestedCategory ?? '').trim(),
      suggestedAgency: parsed.suggestedAgency ? String(parsed.suggestedAgency).trim() : undefined,
      rejectionReasonEn: parsed.rejectionReasonEn
        ? String(parsed.rejectionReasonEn).trim()
        : 'This photo does not appear to show a public civic issue. Please upload a clear photo of the problem (road, water, electricity, drainage, etc.).',
      rejectionReasonBn: parsed.rejectionReasonBn
        ? String(parsed.rejectionReasonBn).trim()
        : 'এই ছবিটি কোনো সরকারি/নাগরিক সমস্যা বলে মনে হচ্ছে না। অনুগ্রহ করে সমস্যার (রাস্তা, পানি, বিদ্যুৎ, নর্দমা ইত্যাদি) একটি স্পষ্ট ছবি আপলোড করুন।',
      engine: 'gemini',
    };
  } catch (err) {
    console.warn('[geminiAssist] analyzeImageToGrievance failed:', (err as Error)?.message ?? err);
    return unavailable;
  }
}

// ===========================================================================
// Photo authenticity verification (officer / ministry facing)
// ---------------------------------------------------------------------------
// Reuses the civic-issue vision analysis above, but returns the officer-facing
// ImageVerification shape (isGenuineIssue + bilingual reason). Runs in the
// background on submission and on demand from the officer portals. Never throws:
// when Gemini is unavailable it returns available=false (treated as "not yet
// verified / manual review"), and never pre-judges the citizen's photo as fake.
// ===========================================================================

export async function verifyImageAuthenticity(input: {
  imageBase64?: string;
  imageMimeType?: string;
  imageUrl?: string;
}): Promise<ImageVerification> {
  const now = () => new Date().toISOString();
  const analysis = await analyzeImageToGrievance(input);

  if (!analysis.available) {
    return {
      available: false,
      isGenuineIssue: true, // do not flag a citizen's photo as fake just because AI is down
      confidence: 0,
      summaryEn: 'Automated photo verification is unavailable right now — manual officer review needed.',
      summaryBn: 'স্বয়ংক্রিয় ছবি যাচাই এই মুহূর্তে উপলব্ধ নয় — কর্মকর্তার ম্যানুয়াল পর্যালোচনা প্রয়োজন।',
      engine: 'unavailable',
      checkedAt: now(),
    };
  }

  return {
    available: true,
    isGenuineIssue: analysis.isCivicIssue,
    confidence: analysis.confidence,
    summaryEn: analysis.isCivicIssue
      ? analysis.descriptionEn || 'The photo appears to show a genuine public civic issue.'
      : analysis.rejectionReasonEn || 'This photo may be irrelevant or not a genuine civic issue — please review.',
    summaryBn: analysis.isCivicIssue
      ? analysis.descriptionBn || 'ছবিটি একটি প্রকৃত নাগরিক/সরকারি সমস্যা বলে মনে হচ্ছে।'
      : analysis.rejectionReasonBn || 'এই ছবিটি অপ্রাসঙ্গিক বা প্রকৃত নাগরিক সমস্যা না-ও হতে পারে — অনুগ্রহ করে পর্যালোচনা করুন।',
    engine: 'gemini',
    checkedAt: now(),
  };
}

// ===========================================================================
// Feature 4 — Officer AI Co-pilot
// ===========================================================================

export interface OfficerAssistInput {
  trackingCode: string;
  titleSummary: string;
  rawText: string;
  category: string;
  agencyCode: string;
  urgencyTier: string;
  status: string;
  locationLabel: string;
  assignedSeatId: string;
  slaLabel?: string;
}

export async function officerAssist(input: OfficerAssistInput): Promise<OfficerCopilotResult> {
  if (isGeminiConfigured()) {
    try {
      const ai = getGeminiClient();
      const systemInstruction = `You are an AI co-pilot for Bangladesh government grievance-redress officers (Triage Officers and Field Agents).
Given one grievance, produce: (1) a crisp 2-line executive summary an officer can read at a glance, and (2) a polite, professional draft reply the officer can edit before sending to the citizen.
Write BOTH an English and a Bangla version of the summary and of the reply. The reply must be respectful, acknowledge the issue, state the current status/next step, and avoid over-promising. Keep the Bangla natural and formal (সরকারি সেবার আনুষ্ঠানিক ভাষা). Do not invent facts beyond what is given.`;
      const promptText = `Grievance:
- Tracking code: ${input.trackingCode}
- Title: ${input.titleSummary}
- Citizen's words: ${input.rawText}
- Category: ${input.category}
- Agency: ${input.agencyCode}
- Urgency: ${input.urgencyTier}
- Current status: ${input.status}
- Location: ${input.locationLabel}
- Assigned seat: ${input.assignedSeatId}
- SLA: ${input.slaLabel ?? 'n/a'}`;

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: { parts: [{ text: promptText }] },
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summaryEn: { type: Type.STRING },
              summaryBn: { type: Type.STRING },
              draftReplyEn: { type: Type.STRING },
              draftReplyBn: { type: Type.STRING },
            },
            required: ['summaryEn', 'summaryBn', 'draftReplyEn', 'draftReplyBn'],
          },
        },
      });

      const parsed = safeParseJson<Partial<OfficerCopilotResult>>(response.text);
      if (parsed && parsed.summaryEn && parsed.draftReplyEn) {
        return {
          available: true,
          summaryEn: String(parsed.summaryEn).trim(),
          summaryBn: String(parsed.summaryBn ?? '').trim() || officerFallback(input).summaryBn,
          draftReplyEn: String(parsed.draftReplyEn).trim(),
          draftReplyBn: String(parsed.draftReplyBn ?? '').trim() || officerFallback(input).draftReplyBn,
          engine: 'gemini',
        };
      }
    } catch (err) {
      console.warn('[geminiAssist] officerAssist failed, using template:', (err as Error)?.message ?? err);
    }
  }
  return officerFallback(input);
}

/** Deterministic, always-available officer draft built from the grievance fields. */
function officerFallback(input: OfficerAssistInput): OfficerCopilotResult {
  const summaryEn = `${input.urgencyTier} • ${input.category || 'Grievance'} at ${input.locationLabel || 'reported location'} — status ${input.status}, assigned to ${input.assignedSeatId}. ${input.slaLabel ? `SLA: ${input.slaLabel}.` : ''}`.trim();
  const summaryBn = `${input.urgencyTier} • ${input.category || 'অভিযোগ'} — ${input.locationLabel || 'উল্লিখিত স্থান'}; অবস্থা ${input.status}, দায়িত্বে ${input.assignedSeatId}।`;
  const draftReplyEn = `Dear Citizen,

Thank you for reporting "${input.titleSummary}" (Ref: ${input.trackingCode}). We have registered your grievance and it is currently "${input.status}" with our responsible unit (${input.assignedSeatId}). Our team is taking the necessary steps and will update you as work progresses. We appreciate your patience and civic cooperation.

— Grievance Redress Officer, Nagorik Protikar`;
  const draftReplyBn = `প্রিয় নাগরিক,

“${input.titleSummary}” (রেফ: ${input.trackingCode}) অভিযোগটি জানানোর জন্য ধন্যবাদ। আপনার অভিযোগটি আমরা নথিভুক্ত করেছি; এটি বর্তমানে দায়িত্বপ্রাপ্ত ইউনিটে (${input.assignedSeatId}) “${input.status}” অবস্থায় রয়েছে। আমাদের দল প্রয়োজনীয় ব্যবস্থা গ্রহণ করছে এবং অগ্রগতির সাথে সাথে আপনাকে অবহিত করা হবে। আপনার ধৈর্য ও নাগরিক সহযোগিতার জন্য কৃতজ্ঞতা।

— অভিযোগ নিষ্পত্তি কর্মকর্তা, নাগরিক প্রতিকার`;
  return { available: true, summaryEn, summaryBn, draftReplyEn, draftReplyBn, engine: 'fallback' };
}

// ===========================================================================
// Feature 5 — Before vs. After Resolution Verification
// ===========================================================================

export async function verifyResolution(input: {
  beforeImage?: string;
  beforeMime?: string;
  afterImage?: string;
  afterMime?: string;
  workSummary?: string;
  issueTitle?: string;
}): Promise<ResolutionVerification> {
  const unavailable = (reasonEn: string, reasonBn: string): ResolutionVerification => ({
    available: false,
    verified: false,
    confidence: 0,
    reasonEn,
    reasonBn,
    engine: 'unavailable',
  });

  const before = await resolveImageToInlineData(input.beforeImage, input.beforeMime);
  const after = await resolveImageToInlineData(input.afterImage, input.afterMime);

  if (!before || !after) {
    return unavailable(
      'Both the original "before" photo and the field "after" photo are required for automated verification. Manual review needed.',
      'স্বয়ংক্রিয় যাচাইয়ের জন্য মূল “পূর্ববর্তী” ছবি ও মাঠপর্যায়ের “পরবর্তী” ছবি — দুটোই প্রয়োজন। ম্যানুয়াল পর্যালোচনা প্রয়োজন।',
    );
  }
  if (!isGeminiConfigured()) {
    return unavailable(
      'Automated AI verification is unavailable right now. A supervisor should review the before/after photos manually.',
      'এই মুহূর্তে স্বয়ংক্রিয় এআই যাচাই উপলব্ধ নয়। একজন সুপারভাইজার পূর্ববর্তী/পরবর্তী ছবি ম্যানুয়ালি পর্যালোচনা করবেন।',
    );
  }

  try {
    const ai = getGeminiClient();
    const systemInstruction = `You are a resolution-verification inspector for Bangladesh's civic grievance system.
You receive two photos of the SAME location: the FIRST is the "before" (the reported problem) and the SECOND is the "after" (the field team's proof of repair).
Judge whether the "after" photo genuinely shows the SAME type of issue resolved/repaired at a plausibly matching location.
Set verified=true only if the after photo credibly shows the problem fixed. Set verified=false if the problem clearly persists, the after photo is unrelated/irrelevant, looks staged or from a different place, or is otherwise suspicious.
Give a realistic confidence (0..1) and a short, specific bilingual reason (English + Bangla).`;
    const context = `Reported issue: ${input.issueTitle ?? 'n/a'}. Field work summary: ${input.workSummary ?? 'n/a'}.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: {
        parts: [
          { text: 'BEFORE photo (reported problem):' },
          { inlineData: { mimeType: before.mimeType, data: before.data } },
          { text: 'AFTER photo (field repair proof):' },
          { inlineData: { mimeType: after.mimeType, data: after.data } },
          { text: context },
        ],
      },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verified: { type: Type.BOOLEAN },
            confidence: { type: Type.NUMBER },
            reasonEn: { type: Type.STRING },
            reasonBn: { type: Type.STRING },
          },
          required: ['verified', 'confidence', 'reasonEn', 'reasonBn'],
        },
      },
    });

    const parsed = safeParseJson<Partial<ResolutionVerification>>(response.text);
    if (!parsed || typeof parsed.verified !== 'boolean') {
      return unavailable(
        'The verification model returned an unreadable result. Manual review recommended.',
        'যাচাই মডেল একটি অপাঠযোগ্য ফলাফল দিয়েছে। ম্যানুয়াল পর্যালোচনা সুপারিশ করা হচ্ছে।',
      );
    }
    return {
      available: true,
      verified: parsed.verified,
      confidence: clamp01(Number(parsed.confidence ?? 0.5)),
      reasonEn: String(parsed.reasonEn ?? '').trim() || (parsed.verified ? 'Repair appears consistent with the reported issue.' : 'Evidence looks inconsistent — review recommended.'),
      reasonBn: String(parsed.reasonBn ?? '').trim() || (parsed.verified ? 'মেরামত রিপোর্টকৃত সমস্যার সাথে সামঞ্জস্যপূর্ণ মনে হচ্ছে।' : 'প্রমাণে অসঙ্গতি রয়েছে — পর্যালোচনা সুপারিশ করা হচ্ছে।'),
      engine: 'gemini',
    };
  } catch (err) {
    console.warn('[geminiAssist] verifyResolution failed:', (err as Error)?.message ?? err);
    return unavailable(
      'Automated AI verification could not complete. Please review the before/after photos manually.',
      'স্বয়ংক্রিয় এআই যাচাই সম্পন্ন করা যায়নি। অনুগ্রহ করে পূর্ববর্তী/পরবর্তী ছবি ম্যানুয়ালি পর্যালোচনা করুন।',
    );
  }
}

// ===========================================================================
// Feature 6 — Executive AI Insights (10-minute in-memory cache)
// ===========================================================================

export interface ExecutiveStats {
  total: number;
  open: number;
  slaBreaches: number;
  emergencies: number;
  escalated: number;
  pendingCitizenVerify: number;
  byAgency: Array<{ code: string; active: number; breaches: number }>;
  topHotspots: Array<{ label: string; count: number }>;
  crisisActive: boolean;
}

const EXEC_CACHE_TTL_MS = 10 * 60 * 1000;
let execCache: { at: number; result: ExecutiveBriefing } | null = null;

export async function executiveSummary(
  stats: ExecutiveStats,
  options: { forceRefresh?: boolean } = {},
): Promise<ExecutiveBriefing> {
  if (!options.forceRefresh && execCache && Date.now() - execCache.at < EXEC_CACHE_TTL_MS) {
    return { ...execCache.result, cached: true };
  }

  const baseStats: ExecutiveBriefing['stats'] = {
    total: stats.total,
    open: stats.open,
    slaBreaches: stats.slaBreaches,
    emergencies: stats.emergencies,
    escalated: stats.escalated,
    topHotspots: stats.topHotspots.slice(0, 5),
  };

  let result: ExecutiveBriefing;
  if (isGeminiConfigured()) {
    try {
      result = await geminiExecutiveBriefing(stats, baseStats);
    } catch (err) {
      console.warn('[geminiAssist] executiveSummary failed, using rule-based:', (err as Error)?.message ?? err);
      result = ruleBasedBriefing(stats, baseStats);
    }
  } else {
    result = ruleBasedBriefing(stats, baseStats);
  }

  execCache = { at: Date.now(), result };
  return result;
}

async function geminiExecutiveBriefing(
  stats: ExecutiveStats,
  baseStats: ExecutiveBriefing['stats'],
): Promise<ExecutiveBriefing> {
  const ai = getGeminiClient();
  const systemInstruction = `You are the executive intelligence analyst for Bangladesh's national grievance-redress grid.
From the live aggregate statistics, write a concise daily briefing of EXACTLY 3 bullets for cabinet/department-head leadership.
Each bullet must be short (<= 22 words), decision-useful, and highlight hotspots, SLA-breach risk, emergency load, or bottlenecks. Provide each bullet in BOTH English and Bangla. Do not fabricate numbers beyond the data given.`;
  const promptText = `Live statistics:
- Total tickets: ${stats.total}
- Open/active: ${stats.open}
- SLA breaches (overdue): ${stats.slaBreaches}
- P1 emergencies: ${stats.emergencies}
- Escalated to higher authority: ${stats.escalated}
- Pending citizen verification: ${stats.pendingCitizenVerify}
- Disaster crisis mode active: ${stats.crisisActive ? 'YES' : 'no'}
- By agency (code: active/breaches): ${stats.byAgency.map((a) => `${a.code}:${a.active}/${a.breaches}`).join(', ') || 'n/a'}
- Geographic hotspots (area: reports): ${stats.topHotspots.map((h) => `${h.label}:${h.count}`).join(', ') || 'n/a'}`;

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: { parts: [{ text: promptText }] },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          bullets: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                en: { type: Type.STRING },
                bn: { type: Type.STRING },
              },
              required: ['en', 'bn'],
            },
          },
        },
        required: ['bullets'],
      },
    },
  });

  const parsed = safeParseJson<{ bullets?: Array<{ en?: string; bn?: string }> }>(response.text);
  const bullets = (parsed?.bullets ?? [])
    .filter((b) => b && (b.en || b.bn))
    .slice(0, 3)
    .map((b) => ({ en: String(b.en ?? b.bn ?? '').trim(), bn: String(b.bn ?? b.en ?? '').trim() }));

  if (bullets.length === 0) return ruleBasedBriefing(stats, baseStats);

  return {
    available: true,
    generatedAt: new Date().toISOString(),
    cached: false,
    bullets,
    stats: baseStats,
    engine: 'gemini',
  };
}

/** Rule-based 3-bullet briefing computed directly from the aggregates. */
function ruleBasedBriefing(
  stats: ExecutiveStats,
  baseStats: ExecutiveBriefing['stats'],
): ExecutiveBriefing {
  const bullets: Array<{ en: string; bn: string }> = [];

  if (stats.emergencies > 0 || stats.crisisActive) {
    bullets.push({
      en: `${stats.emergencies} active P1 life-safety emergency case(s)${stats.crisisActive ? ' amid an active disaster-crisis declaration' : ''} — prioritise 4-hour response.`,
      bn: `${stats.emergencies} টি সক্রিয় পি১ জীবন-নিরাপত্তা জরুরি কেস${stats.crisisActive ? ' এবং সক্রিয় দুর্যোগ-সংকট ঘোষণা চলছে' : ''} — ৪-ঘণ্টার সাড়াকে অগ্রাধিকার দিন।`,
    });
  }
  if (stats.slaBreaches > 0) {
    const worst = [...stats.byAgency].sort((a, b) => b.breaches - a.breaches)[0];
    bullets.push({
      en: `${stats.slaBreaches} ticket(s) have breached SLA${worst && worst.breaches > 0 ? `; ${worst.code} is the top bottleneck` : ''} — escalate overdue cases.`,
      bn: `${stats.slaBreaches} টি টিকিট এসএলএ লঙ্ঘন করেছে${worst && worst.breaches > 0 ? `; সবচেয়ে বড় প্রতিবন্ধক ${worst.code}` : ''} — বিলম্বিত কেস উত্থাপন করুন।`,
    });
  }
  if (stats.topHotspots.length > 0) {
    const h = stats.topHotspots[0];
    bullets.push({
      en: `Geographic hotspot: "${h.label}" has ${h.count} clustered report(s) — consider a coordinated field deployment.`,
      bn: `ভৌগোলিক হটস্পট: “${h.label}”-এ ${h.count} টি ক্লাস্টারকৃত প্রতিবেদন — সমন্বিত মাঠ মোতায়েন বিবেচনা করুন।`,
    });
  }
  while (bullets.length < 3) {
    if (bullets.length === 0) {
      bullets.push({
        en: `${stats.open} of ${stats.total} grievances are active; load is nominal with no SLA breaches currently flagged.`,
        bn: `${stats.total} টির মধ্যে ${stats.open} টি অভিযোগ সক্রিয়; বর্তমানে কোনো এসএলএ লঙ্ঘন চিহ্নিত হয়নি — চাপ স্বাভাবিক।`,
      });
    } else if (bullets.length === 1) {
      bullets.push({
        en: `${stats.escalated} case(s) escalated to higher authority and ${stats.pendingCitizenVerify} awaiting citizen two-key verification.`,
        bn: `${stats.escalated} টি কেস ঊর্ধ্বতন কর্তৃপক্ষে উত্থাপিত এবং ${stats.pendingCitizenVerify} টি নাগরিক দ্বৈত-কী যাচাইয়ের অপেক্ষায়।`,
      });
    } else {
      bullets.push({
        en: `Monitor the top agencies by active load: ${stats.byAgency.slice(0, 3).map((a) => `${a.code} (${a.active})`).join(', ') || 'n/a'}.`,
        bn: `সক্রিয় চাপ অনুযায়ী শীর্ষ সংস্থাগুলো পর্যবেক্ষণ করুন: ${stats.byAgency.slice(0, 3).map((a) => `${a.code} (${a.active})`).join(', ') || 'নেই'}।`,
      });
    }
  }

  return {
    available: true,
    generatedAt: new Date().toISOString(),
    cached: false,
    bullets: bullets.slice(0, 3),
    stats: baseStats,
    engine: 'fallback',
  };
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}
