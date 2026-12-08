import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AiTriageResult, SubTicketPlan, UrgencyTier } from '../shared/types.ts';
import { DOPTOR_SEATS } from './organogram.ts';

/**
 * Multimodal AI triage orchestrator.
 *
 * Routing order (each layer gracefully falls through to the next, so the app
 * never crashes when a dependency is down):
 *   1. JanataVoice-BD microservice  (custom scikit-learn models, AI_TRIAGE_URL)
 *   2. Gemini                       (if GEMINI_API_KEY is configured)
 *   3. Deterministic rule-based mock (always succeeds, never throws)
 */

interface TriageInput {
  rawText: string;
  /** Optional: a text-only preview (e.g. "AI Check") may have no map pin yet. */
  lat?: number;
  lng?: number;
  imageBase64?: string;
  imageMimeType?: string;
  clarificationAnswer?: string;
  /** Optional overrides forwarded straight to the JanataVoice-BD model. */
  areaType?: string;
  languageStyle?: string;
}

/** Input with GPS guaranteed, after runMultimodalAiTriage() fills in defaults. */
type ResolvedInput = TriageInput & { lat: number; lng: number };

const DEFAULT_SEAT_ID = 'ZEO_DNCC_ZONE_2';
// Dhaka city centre — used only to format a placeholder location when a
// text-only preview arrives without a map pin.
const DEFAULT_LAT = 23.8103;
const DEFAULT_LNG = 90.4125;
const VALID_TIERS = new Set<UrgencyTier>([
  'P1_EMERGENCY',
  'P2_URGENT',
  'P3_STANDARD',
  'P4_INFRASTRUCTURE',
]);

export async function runMultimodalAiTriage(input: TriageInput): Promise<AiTriageResult> {
  const combinedText = input.clarificationAnswer
    ? `${input.rawText}\n\nCitizen Clarification: ${input.clarificationAnswer}`
    : input.rawText;

  // Guarantee GPS so downstream formatting never sees undefined (a text-only
  // preview may arrive without a map pin).
  const resolved: ResolvedInput = {
    ...input,
    lat: typeof input.lat === 'number' ? input.lat : DEFAULT_LAT,
    lng: typeof input.lng === 'number' ? input.lng : DEFAULT_LNG,
  };

  // --- Layer 1: JanataVoice-BD AI microservice (primary) ---
  try {
    return await callJanataVoiceService(combinedText, resolved);
  } catch (err) {
    console.warn(
      '[triage] JanataVoice-BD service unavailable, falling back to Gemini:',
      (err as Error)?.message ?? err,
    );
  }

  // --- Layer 2: Gemini (fallback) ---
  try {
    return await runGeminiTriage(combinedText, resolved);
  } catch (err) {
    console.warn(
      '[triage] Gemini fallback failed, using rule-based mock:',
      (err as Error)?.message ?? err,
    );
  }

  // --- Layer 3: deterministic rule-based mock (last resort, never throws) ---
  return ruleBasedFallbackTriage(combinedText, resolved);
}

// ---------------------------------------------------------------------------
// Layer 1 — JanataVoice-BD microservice client
// ---------------------------------------------------------------------------

async function callJanataVoiceService(
  combinedText: string,
  input: ResolvedInput,
): Promise<AiTriageResult> {
  const url = process.env.AI_TRIAGE_URL || 'http://127.0.0.1:8000/triage';
  const areaType = input.areaType || process.env.AI_DEFAULT_AREA_TYPE || 'urban';
  const style = input.languageStyle || detectLanguage(combinedText).style;

  // Serverless (e.g. Modal) scales to zero, so the first request after idle is a
  // cold start while the model loads. Default 30s covers that; override with
  // AI_TRIAGE_TIMEOUT_MS (e.g. 5000 when pointing at an always-warm local service).
  const timeoutMs = Number(process.env.AI_TRIAGE_TIMEOUT_MS) || 30000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        complaint_text: combinedText,
        area_type: areaType,
        language_style: style,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      throw new Error(`AI triage service responded HTTP ${resp.status}`);
    }

    const data = (await resp.json()) as JanataVoiceResponse;

    // Service is up but its models aren't loaded — treat as unavailable so we
    // fall back rather than surfacing an internal error to the citizen.
    if (data?.service_unavailable) {
      throw new Error(`AI triage service not ready: ${data.error ?? 'models not loaded'}`);
    }

    return mapJanataVoiceToResult(data, combinedText, input);
  } finally {
    clearTimeout(timer);
  }
}

interface JanataVoiceResponse {
  is_valid?: boolean;
  status?: string;
  reason?: string;
  service_unavailable?: boolean;
  error?: string;
  validity_score?: number;
  predictions?: Record<string, { label?: string; confidence?: number }>;
  dispatch_999_alert?: boolean;
  has_location?: boolean;
  clarifications?: unknown;
  needs_clarification?: boolean;
  overall_confidence?: number;
}

function mapJanataVoiceToResult(
  data: JanataVoiceResponse,
  combinedText: string,
  input: ResolvedInput,
): AiTriageResult {
  const { detected } = detectLanguage(combinedText);

  // Layer 0/1 rejection — the pipeline decided this isn't a valid grievance.
  if (data?.is_valid === false) {
    return {
      detectedLanguage: detected,
      extractedLocation: '',
      confidence: 0,
      needsClarification: true,
      clarifyingQuestionsBn: [],
      clarifyingQuestionsEn: [],
      isCompound: false,
      lifeSafetyKeywordsDetected: false,
      visualEvidenceNote: null,
      subTickets: [],
      isValid: false,
      rejectionStatus: typeof data.status === 'string' ? data.status : '❌ অবৈধ ইনপুট',
      rejectionReason:
        typeof data.reason === 'string' && data.reason.trim()
          ? data.reason
          : 'ইনপুটটি একটি বৈধ অভিযোগ হিসেবে শনাক্ত করা যায়নি। অনুগ্রহ করে আপনার সমস্যাটি স্পষ্টভাবে লিখুন।',
      triageEngine: 'janatavoice',
    };
  }

  const preds = (data?.predictions ?? {}) as NonNullable<JanataVoiceResponse['predictions']>;
  const label = (key: string): string =>
    typeof preds[key]?.label === 'string' ? (preds[key]!.label as string) : '';

  const dispatch999 = Boolean(data?.dispatch_999_alert);
  const ministry = label('ministry');
  const department = label('department_directorate');
  const fieldUnit = label('field_unit_role');
  const category = label('category');
  const slaLabel = label('sla_tier');
  const jurisdiction = label('jurisdiction_ambiguity');

  const clarifications: string[] = Array.isArray(data?.clarifications)
    ? (data.clarifications as unknown[]).filter((c): c is string => typeof c === 'string')
    : [];

  const overall =
    typeof data?.overall_confidence === 'number'
      ? data.overall_confidence
      : typeof preds.category?.confidence === 'number'
        ? (preds.category.confidence as number)
        : 0.5;

  const tier = normalizeTier(slaLabel, dispatch999);
  const routeTrail = [ministry, department, fieldUnit].filter(Boolean).join(' › ');

  const subTicket: SubTicketPlan = {
    agencyCode: department || ministry || 'FIELD_ADMIN',
    categoryCode: category || 'GENERAL',
    urgencyTier: tier,
    titleEn: category || 'Citizen grievance',
    titleBn: category || 'নাগরিক অভিযোগ',
    suggestedSeatId: resolveSeat(fieldUnit, department),
    rationale: routeTrail
      ? `JanataVoice-BD AI routing · ${routeTrail}`
      : 'JanataVoice-BD AI routing',
  };

  return {
    detectedLanguage: detected,
    extractedLocation: `${input.lat.toFixed(5)}, ${input.lng.toFixed(5)}`,
    confidence: overall,
    needsClarification: Boolean(data?.needs_clarification) || clarifications.length > 0 || overall < 0.6,
    clarifyingQuestionsBn: clarifications,
    clarifyingQuestionsEn: [],
    isCompound: false,
    lifeSafetyKeywordsDetected: dispatch999,
    visualEvidenceNote: null,
    subTickets: [subTicket],
    isValid: true,
    dispatch999Alert: dispatch999,
    triageEngine: 'janatavoice',
    aiRouting: {
      ministry: ministry || undefined,
      department: department || undefined,
      fieldUnit: fieldUnit || undefined,
      category: category || undefined,
      slaTier: slaLabel || undefined,
      jurisdictionAmbiguity: jurisdiction || undefined,
    },
  };
}

// ---------------------------------------------------------------------------
// Layer 2 — Gemini
// ---------------------------------------------------------------------------

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const AVAILABLE_SEAT_IDS = Object.keys(DOPTOR_SEATS).join(', ');

async function runGeminiTriage(
  combinedText: string,
  input: ResolvedInput,
): Promise<AiTriageResult> {
  const ai = getGeminiClient();

  const systemInstruction = `You are the National AI Grievance Triage Engine for the Government of Bangladesh.
Analyze citizen complaints written in Bangla, Banglish (Romanized Bangla), or English, along with any attached street evidence photos.
Your responsibilities:
1. Detect language ('bn', 'banglish', 'en', or 'mixed') and extract specific Bangladesh geographic landmarks/wards/upazilas (Bangla Geo-NER).
2. Classify across Bangladesh Ministries & Agencies (DHAKA_WASA, DPDC, DESCO, DNCC, DSCC, LGED, RHD, BRTA, FSCD_999_CPP, FIELD_ADMIN).
3. Detect compound multi-department complaints (e.g., burst water pipe + fallen power pole + broken road) and split into sequenced sub-tickets, one per responsible agency.
4. Assign urgency tier:
   - P1_EMERGENCY (4h SLA): live wires, gas leaks, structural collapse, embankment breach, trapped citizens, medical rescue.
   - P2_URGENT (48h SLA): water supply outage, burst main, flooded thoroughfare, blocked main drain, transformer failure.
   - P3_STANDARD (10d SLA): road potholes, streetlight outage, waste pickup delay, routine municipal service delay.
   - P4_INFRASTRUCTURE (30d SLA): major structural/capital construction or long-term drainage/bridge requests.
5. Assign a realistic confidence score (0.0 to 1.0). If the input is too vague to identify the civic problem or agency (e.g. "help me please" or "অসুবিধা হচ্ছে" with no specifics), set confidence < 0.60, needsClarification = true, and provide 1-2 short clarifying questions in both Bangla and English. Otherwise set confidence >= 0.72 and needsClarification = false.
6. Map each sub-ticket's suggestedSeatId strictly to one of these Doptor seats: ${AVAILABLE_SEAT_IDS}.
7. Flag lifeSafetyKeywordsDetected = true if life-safety emergency terms appear (trapped, electrocution, live wire, fire, embankment breach, medical rescue, আটকা, বাঁধ, আগুন, বিদ্যুৎস্পৃষ্ট).`;

  const promptText = `Complaint text: "${combinedText}"
GPS Coordinates: (${input.lat.toFixed(5)}, ${input.lng.toFixed(5)})`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (input.imageBase64 && input.imageMimeType) {
    const cleanBase64 = input.imageBase64.replace(/^data:[^;]+;base64,/, '');
    parts.push({
      inlineData: {
        mimeType: input.imageMimeType,
        data: cleanBase64,
      },
    });
  }
  parts.push({ text: promptText });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedLanguage: { type: Type.STRING },
          extractedLocation: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
          needsClarification: { type: Type.BOOLEAN },
          clarifyingQuestionsBn: { type: Type.ARRAY, items: { type: Type.STRING } },
          clarifyingQuestionsEn: { type: Type.ARRAY, items: { type: Type.STRING } },
          isCompound: { type: Type.BOOLEAN },
          lifeSafetyKeywordsDetected: { type: Type.BOOLEAN },
          visualEvidenceNote: { type: Type.STRING },
          subTickets: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                agencyCode: { type: Type.STRING },
                categoryCode: { type: Type.STRING },
                urgencyTier: { type: Type.STRING },
                titleEn: { type: Type.STRING },
                titleBn: { type: Type.STRING },
                suggestedSeatId: { type: Type.STRING },
                rationale: { type: Type.STRING },
              },
              required: [
                'agencyCode',
                'categoryCode',
                'urgencyTier',
                'titleEn',
                'titleBn',
                'suggestedSeatId',
                'rationale',
              ],
            },
          },
        },
        required: [
          'detectedLanguage',
          'extractedLocation',
          'confidence',
          'needsClarification',
          'clarifyingQuestionsBn',
          'clarifyingQuestionsEn',
          'isCompound',
          'lifeSafetyKeywordsDetected',
          'subTickets',
        ],
      },
    },
  });

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson) as AiTriageResult;

  // Normalize urgencyTier and suggestedSeatId to guarantee strict type safety
  parsed.subTickets = (parsed.subTickets || []).map((st) => ({
    ...st,
    urgencyTier: VALID_TIERS.has(st.urgencyTier) ? st.urgencyTier : 'P3_STANDARD',
    suggestedSeatId: DOPTOR_SEATS[st.suggestedSeatId] ? st.suggestedSeatId : DEFAULT_SEAT_ID,
  }));

  if (parsed.confidence < 0.6) {
    parsed.needsClarification = true;
  }

  parsed.visualEvidenceNote = parsed.visualEvidenceNote ?? null;
  parsed.isValid = true;
  parsed.triageEngine = 'gemini';

  return parsed;
}

// ---------------------------------------------------------------------------
// Layer 3 — deterministic rule-based mock (never throws)
// ---------------------------------------------------------------------------

function ruleBasedFallbackTriage(combinedText: string, input: ResolvedInput): AiTriageResult {
  const { detected } = detectLanguage(combinedText);
  const emergency =
    /(live wire|electrocut|fire|gas leak|collapse|trapped|আগুন|বিদ্যুৎ|গ্যাস|ধস|আটকা|বাঁধ|বিদ্যুৎস্পৃষ্ট)/i.test(
      combinedText,
    );
  const urgent = /(water|wasa|পানি|drain|নর্দমা|sewer|transformer|ট্রান্সফরমার|জলাবদ্ধ)/i.test(
    combinedText,
  );
  const tier: UrgencyTier = emergency ? 'P1_EMERGENCY' : urgent ? 'P2_URGENT' : 'P3_STANDARD';

  return {
    detectedLanguage: detected,
    extractedLocation: `${input.lat.toFixed(5)}, ${input.lng.toFixed(5)}`,
    confidence: 0.45,
    needsClarification: true,
    clarifyingQuestionsBn: [
      'স্বয়ংক্রিয় এআই রাউটিং এই মুহূর্তে উপলব্ধ নয়। অনুগ্রহ করে সমস্যাটি সংক্ষেপে নিশ্চিত করুন এবং নিকটবর্তী ল্যান্ডমার্ক উল্লেখ করুন।',
    ],
    clarifyingQuestionsEn: [
      'Automated AI routing is temporarily unavailable. Please briefly confirm the issue and mention a nearby landmark.',
    ],
    isCompound: false,
    lifeSafetyKeywordsDetected: emergency,
    visualEvidenceNote: null,
    subTickets: [
      {
        agencyCode: 'FIELD_ADMIN',
        categoryCode: 'GENERAL',
        urgencyTier: tier,
        titleEn: 'Citizen grievance (manual review)',
        titleBn: 'নাগরিক অভিযোগ (ম্যানুয়াল পর্যালোচনা)',
        suggestedSeatId: DEFAULT_SEAT_ID,
        rationale: 'Rule-based fallback — AI services unavailable; routed for manual triage.',
      },
    ],
    isValid: true,
    triageEngine: 'fallback',
  };
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Detect the dominant script to pick the model's `language_style` and the UI language tag. */
function detectLanguage(text: string): {
  style: 'bangla' | 'banglish' | 'english';
  detected: AiTriageResult['detectedLanguage'];
} {
  const bangla = (text.match(/[ঀ-৿]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const total = bangla + latin;

  if (total === 0) return { style: 'banglish', detected: 'mixed' };

  const ratio = bangla / total;
  if (ratio >= 0.6) return { style: 'bangla', detected: 'bn' };
  if (ratio <= 0.05) return { style: 'english', detected: 'en' };
  return { style: 'banglish', detected: 'mixed' };
}

/** Map an SLA-tier label (+ 999 dispatch flag) onto the app's UrgencyTier enum. */
function normalizeTier(slaLabel: string | undefined, dispatch999: boolean): UrgencyTier {
  if (dispatch999) return 'P1_EMERGENCY';
  const s = String(slaLabel ?? '').toUpperCase();

  // The model emits an ordinal "Tier N" scale that lines up 1:1 with the app's
  // four tiers — honour that first (and before any "15-30d" duration digits).
  const ordinal = s.match(/\b(?:TIER|P)\s*([1-4])\b/);
  if (ordinal) {
    return (['P1_EMERGENCY', 'P2_URGENT', 'P3_STANDARD', 'P4_INFRASTRUCTURE'] as const)[
      Number(ordinal[1]) - 1
    ];
  }

  // Fallback: keyword / SLA-duration heuristics.
  if (s.includes('EMERGENC') || /\b4\s*H/.test(s)) return 'P1_EMERGENCY';
  if (s.includes('URGENT') || s.includes('48')) return 'P2_URGENT';
  if (s.includes('INFRA') || s.includes('30')) return 'P4_INFRASTRUCTURE';
  if (s.includes('STANDARD') || s.includes('10')) return 'P3_STANDARD';
  return 'P3_STANDARD';
}

/** Pick the first candidate that is a real Doptor seat, else the safe default. */
function resolveSeat(...candidates: Array<string | undefined>): string {
  for (const c of candidates) {
    if (c && DOPTOR_SEATS[c]) return c;
  }
  return DEFAULT_SEAT_ID;
}
