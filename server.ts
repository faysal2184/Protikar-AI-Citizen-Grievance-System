import dotenv from 'dotenv';
import express, { type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runMultimodalAiTriage } from './src/server/aiTriageService.ts';
import {
  ACCOUNT_REGISTRY,
  authenticateByCredentials,
  authenticateDemoRole,
  clearSessionCookie,
  DEMO_JURISDICTION_ACCOUNTS,
  extractAuthUser,
  issuePhoneOtp,
  listRegisteredUsersForAdmin,
  maskPhone,
  recoverAccountByOtp,
  registerAccount,
  requireAuth,
  requireRoles,
  SEEDED_ACCOUNTS,
  setSessionCookie,
  signJwt,
  verifyJwt,
  verifyOfficialAccount,
  type AuthenticatedRequest,
} from './src/server/authService.ts';
import { DOPTOR_SEATS, GIS_JURISDICTIONS, resolveGisJurisdiction } from './src/server/organogram.ts';
import { workflowStore } from './src/server/workflowEngine.ts';
import {
  ensureCatalog,
  hydrateComplaints,
  persistComplaints,
  updateComplaint,
  isDbEnabled,
} from './src/server/grievanceRepo.ts';
import { isComplaintVisibleTo, isEventRecipient, type RealtimeEvent } from './src/server/jurisdiction.ts';
import {
  analyzeImageToGrievance,
  executiveSummary,
  officerAssist,
  verifyImageAuthenticity,
  verifyResolution,
  type ExecutiveStats,
} from './src/server/geminiAssist.ts';
import type { AuthUser, Complaint, FieldProgressStatus, UserRole } from './src/shared/types.ts';

const MEDIA_PREFIXES = ['/src/assets/', 'https://', 'data:image/'];
function isAnalyzablePhoto(url: unknown): url is string {
  return typeof url === 'string' && MEDIA_PREFIXES.some((p) => url.startsWith(p));
}

/**
 * Fire-and-forget Gemini photo-authenticity check for a freshly created
 * grievance, persisted onto the complaint for the receiving officer/ministry.
 * Never awaited by the request and never throws — citizen submission must not
 * wait on (or fail because of) AI.
 */
function scheduleImageVerification(complaint: Complaint): void {
  const photo = complaint.evidenceMediaUrls?.find(isAnalyzablePhoto);
  if (!photo) return;
  void (async () => {
    try {
      const verdict = await verifyImageAuthenticity({ imageUrl: photo });
      workflowStore.attachImageVerification(complaint.id, verdict);
    } catch (err) {
      console.warn('[ai] background image verification failed:', (err as Error)?.message ?? err);
    }
  })();
}

dotenv.config();

const PORT = Number(process.env.PORT ?? 3000);

const CLOSED_COMPLAINT_STATUSES = new Set(['CLOSED', 'UNFOUNDED_CLEARED']);

/** Short, human SLA label passed to the officer co-pilot prompt. */
function computeSlaLabel(c: Complaint): string {
  if (CLOSED_COMPLAINT_STATUSES.has(c.status)) return 'Completed';
  if (c.status === 'ON_HOLD_PROCUREMENT' || c.status === 'DISASTER_SLA_SUSPENDED') return 'SLA clock paused';
  const remMs = new Date(c.slaDeadlineAt).getTime() - Date.now();
  if (remMs <= 0) return `Breached (~${Math.round(Math.abs(remMs) / 3_600_000)}h overdue)`;
  const hrs = Math.floor(remMs / 3_600_000);
  return hrs >= 48 ? `~${Math.floor(hrs / 24)}d remaining` : `~${hrs}h remaining`;
}

/** Aggregate the live grievance statistics the executive briefing summarizes. */
function buildExecutiveStats(): ExecutiveStats {
  const complaints = workflowStore.complaints;
  const now = Date.now();
  const isClosed = (c: Complaint) => CLOSED_COMPLAINT_STATUSES.has(c.status);
  const isBreached = (c: Complaint) =>
    !isClosed(c) &&
    c.status !== 'ON_HOLD_PROCUREMENT' &&
    c.status !== 'DISASTER_SLA_SUSPENDED' &&
    new Date(c.slaDeadlineAt).getTime() < now;

  const open = complaints.filter((c) => !isClosed(c));
  const byAgency = workflowStore.departments
    .map((d) => {
      const deptTickets = complaints.filter((c) => c.agencyCode === d.code);
      return {
        code: d.code,
        active: deptTickets.filter((c) => !isClosed(c)).length,
        breaches: deptTickets.filter(isBreached).length,
      };
    })
    .sort((a, b) => b.active - a.active);

  const labelCounts = new Map<string, number>();
  for (const c of open) {
    const label = c.locationLabel || 'Unspecified area';
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  const topHotspots = [...labelCounts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    total: complaints.length,
    open: open.length,
    slaBreaches: complaints.filter(isBreached).length,
    emergencies: open.filter((c) => c.urgencyTier === 'P1_EMERGENCY').length,
    escalated: complaints.filter(
      (c) => c.status === 'ESCALATED_TO_CABINET' || (c.escalationLevel >= 1 && !isClosed(c)),
    ).length,
    pendingCitizenVerify: complaints.filter((c) => c.status === 'PENDING_CITIZEN_VERIFY').length,
    byAgency,
    topHotspots,
    crisisActive: workflowStore.crisisZones.some((z) => z.isActive),
  };
}

// =============================================================================
// Real-time hub — Server-Sent Events (SSE). Render-compatible (plain HTTP,
// no sockets). Each connected portal is scoped by role + Dhaka jurisdiction so
// events reach only the officers/citizens who should receive them.
// =============================================================================
interface SseClient {
  id: string;
  user: AuthUser;
  res: Response;
}
const sseClients = new Map<string, SseClient>();

function sseWrite(client: SseClient, event: string, data: unknown): void {
  try {
    client.res.write(`event: ${event}\n`);
    client.res.write(`data: ${JSON.stringify(data)}\n\n`);
  } catch {
    sseClients.delete(client.id);
  }
}

/** Push a grievance lifecycle event to every eligible connected client. */
function broadcastGrievanceEvent(event: RealtimeEvent, complaint: Complaint): void {
  const base = {
    event,
    complaintId: complaint.id,
    trackingCode: complaint.trackingCode,
    titleSummary: complaint.titleSummary,
    cityCorporation: complaint.cityCorporation ?? null,
    zone: complaint.zone ?? null,
    ward: complaint.ward ?? null,
    locationLabel: complaint.locationLabel,
    urgencyTier: complaint.urgencyTier,
    status: complaint.status,
    at: new Date().toISOString(),
  };
  for (const client of sseClients.values()) {
    if (isEventRecipient(event, client.user, complaint)) {
      sseWrite(client, event, base);
    }
  }
}

/** Best-effort persist + broadcast for the complaint with this id after a mutation. */
function emitComplaintChange(id: string, event: RealtimeEvent): void {
  const c = workflowStore.complaints.find((x) => x.id === id);
  if (!c) return;
  void updateComplaint(c);
  broadcastGrievanceEvent(event, c);
}

/** Map a field seat to the demo field agent's userId so 'assigned' targets them. */
function fieldAgentUserIdForSeat(seatId: string | undefined | null): string | null {
  if (!seatId) return null;
  const acc = ACCOUNT_REGISTRY.find((a) => a.role === 'FIELD_WORKER' && a.doptorSeatId === seatId);
  return acc?.userId ?? null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // --- Database: upsert catalog, seed demo users & hydrate persisted complaints ---
  if (isDbEnabled()) {
    try {
      await ensureCatalog();
      const persisted = await hydrateComplaints();
      workflowStore.hydrateComplaints(persisted);
      // Persist the seeded/in-memory demo complaints so a fresh DB is populated.
      void persistComplaints(workflowStore.complaints);
      console.log(
        `[db] PostgreSQL connected. Hydrated ${persisted.length} persisted grievance(s) into the workflow store.`,
      );
    } catch (err) {
      console.warn('[db] boot persistence init failed (continuing in-memory):', (err as Error)?.message ?? err);
    }
  } else {
    console.log('[db] No DATABASE_URL set — running with in-memory store (no persistence).');
  }

  // Background SLA Escalation Worker (checks every 60s)
  setInterval(() => {
    workflowStore.runSlaEscalationSweep();
  }, 60_000);

  // ===========================================================================
  // 1. Unified Authentication & RBAC Session Endpoints
  // ===========================================================================

  app.get('/api/auth/me', (req, res) => {
    const user = extractAuthUser(req);
    res.json({
      user,
      demoPersonas: SEEDED_ACCOUNTS.map((a) => ({
        id: a.id,
        ekid: a.ekid,
        role: a.role,
        displayName: a.displayName,
        departmentBadge: a.departmentBadge,
        doptorSeatId: a.doptorSeatId,
        landingRoute: a.landingRoute,
      })),
      jurisdictionDemoAccounts: DEMO_JURISDICTION_ACCOUNTS,
    });
  });

  app.post('/api/auth/otp/send', (req, res) => {
    try {
      const { phone, purpose } = req.body ?? {};
      if (!phone || (purpose !== 'REGISTER' && purpose !== 'RECOVERY')) {
        res.status(400).json({ error: 'Valid phone and purpose (REGISTER or RECOVERY) are required.' });
        return;
      }
      const result = issuePhoneOtp(String(phone), purpose);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to issue OTP.' });
    }
  });

  app.post('/api/auth/register', (req, res) => {
    try {
      const {
        fullName,
        phone,
        email,
        nidNumber,
        role,
        password,
        confirmPassword,
        otpCode,
        department,
        doptorSeatId,
        employeeId,
      } = req.body ?? {};

      const { account, user } = registerAccount({
        fullName: String(fullName ?? ''),
        phone: String(phone ?? ''),
        email: email ? String(email) : undefined,
        nidNumber: String(nidNumber ?? ''),
        role: (role ?? 'CITIZEN') as UserRole,
        password: String(password ?? ''),
        confirmPassword: String(confirmPassword ?? ''),
        otpCode: String(otpCode ?? ''),
        department: department ? String(department) : undefined,
        doptorSeatId: doptorSeatId ? String(doptorSeatId) : undefined,
        employeeId: employeeId ? String(employeeId) : undefined,
      });

      if (account.role === 'CITIZEN' && account.citizenUctHash) {
        workflowStore.registerCitizenIdentity({
          uctToken: account.userId,
          citizenUctHash: account.citizenUctHash,
          displayName: account.displayName,
          nidMasked: account.nidMasked,
          phoneMasked: maskPhone(account.phone),
          credibilityScore: 90,
          falseStrikeCount: 0,
          requiresPreModeration: false,
        });
      }

      workflowStore.logSystemLifecycleEvent({
        actorEkid: account.ekid,
        actorRole: account.role,
        eventType: 'EKID_ACCOUNT_REGISTERED',
        payload: {
          userId: account.userId,
          role: account.role,
          accountStatus: account.accountStatus,
          department: account.department,
          doptorSeatId: account.doptorSeatId,
        },
      });

      res.status(201).json({
        user,
        userId: account.userId,
        ekid: account.ekid,
        accountStatus: account.accountStatus,
        isVerified: account.isVerified,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  app.post('/api/auth/recover', (req, res) => {
    try {
      const { phone, otpCode, newPassword } = req.body ?? {};
      const recovered = recoverAccountByOtp({
        phone: String(phone ?? ''),
        otpCode: String(otpCode ?? ''),
        newPassword: String(newPassword ?? ''),
      });
      workflowStore.logSystemLifecycleEvent({
        actorEkid: recovered.ekid,
        actorRole: recovered.role,
        eventType: 'EKID_CREDENTIAL_RECOVERED_OTP',
        payload: { userId: recovered.userId },
      });
      res.json({ ok: true, ...recovered });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Account recovery failed.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { userId, password } = req.body ?? {};
    if (!userId || !password) {
      res.status(400).json({ error: 'Verified User ID / ekID and password are required.' });
      return;
    }
    const authResult = authenticateByCredentials(String(userId), String(password));
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const token = signJwt(authResult.user);
    setSessionCookie(res, token);
    res.json({ user: authResult.user, token });
  });

  app.post('/api/auth/demo-login', (req, res) => {
    const { role } = req.body ?? {};
    const user = authenticateDemoRole(role as UserRole);
    if (!user) {
      res.status(400).json({ error: 'Unknown demo role requested.' });
      return;
    }
    const token = signJwt(user);
    setSessionCookie(res, token);
    res.json({ user, token });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ===========================================================================
  // 2. Authenticated Bootstrap & State Snapshot
  // ===========================================================================

  app.get('/api/bootstrap', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    // Strict Dhaka (DNCC/DSCC) jurisdiction isolation + whistleblower masking.
    const complaints = workflowStore.complaints
      .filter((c) => isComplaintVisibleTo(user, c))
      .map((c) => {
      const shouldMask =
        c.isAnonymous &&
        (['FIELD_WORKER', 'DEPT_OFFICER'].includes(user.role) ||
          (user.role === 'CITIZEN' && c.citizenUctHash !== user.citizenUctHash));
      if (shouldMask) {
        return {
          ...c,
          citizenUctHash: 'REDACTED_WHISTLEBLOWER',
          citizenMaskedLabel: `Whistleblower · ${c.citizenUctHash.slice(0, 8)}`,
        };
      }
      return c;
    });

    res.json({
      user,
      citizens: Array.from(workflowStore.citizens.values()),
      doptorSeats: Object.values(DOPTOR_SEATS),
      departments: workflowStore.departments,
      aiConfig: workflowStore.aiConfig,
      gisJurisdictions: GIS_JURISDICTIONS,
      complaints,
      clusters: workflowStore.clusters,
      crisisZones: workflowStore.crisisZones,
      auditLogs: workflowStore.auditLogs.slice(-100).reverse(),
      auditIntegrity: workflowStore.verifyAuditChain(),
      esbOutbox: workflowStore.esbOutbox,
      registeredUsers: user.role === 'SYSTEM_ADMIN' ? listRegisteredUsersForAdmin() : [],
    });
  });

  // ===========================================================================
  // 2a2. Grievance list — dual-isolation (department × zone) filtered to the user.
  // ===========================================================================
  app.get('/api/grievances', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const grievances = workflowStore.complaints
      .filter((c) => isComplaintVisibleTo(user, c))
      .map((c) =>
        c.isAnonymous &&
        (['FIELD_WORKER', 'DEPT_OFFICER'].includes(user.role) ||
          (user.role === 'CITIZEN' && c.citizenUctHash !== user.citizenUctHash))
          ? { ...c, citizenUctHash: 'REDACTED_WHISTLEBLOWER', citizenMaskedLabel: `Whistleblower · ${c.citizenUctHash.slice(0, 8)}` }
          : c,
      );
    res.json({ grievances, count: grievances.length });
  });

  // ===========================================================================
  // 2a. Real-time stream (Server-Sent Events) — scoped by role + jurisdiction.
  // ===========================================================================
  app.get('/api/events/stream', (req: AuthenticatedRequest, res) => {
    // EventSource cannot send an Authorization header, so authenticate via the
    // session cookie, a Bearer header, or a short-lived ?token= query fallback.
    let user = extractAuthUser(req);
    if (!user) {
      const qToken = typeof req.query.token === 'string' ? req.query.token : '';
      if (qToken) user = verifyJwt(qToken);
    }
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();

    const id = crypto.randomUUID();
    const client: SseClient = { id, user, res };
    sseClients.set(id, client);

    // Initial hello + live counters so the client can confirm the connection.
    sseWrite(client, 'connected', {
      ok: true,
      userId: user.userId ?? null,
      role: user.role,
      cityCorporation: user.cityCorporation ?? null,
      at: new Date().toISOString(),
    });

    // Heartbeat keeps proxies (Render) from closing an idle stream.
    const heartbeat = setInterval(() => {
      try {
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(id);
    });
  });

  // ===========================================================================
  // 2b. Geocode Reverse (GPS -> Address) & Manual Address Search
  // ===========================================================================

  app.get('/api/geocode/reverse', requireAuth, async (req: AuthenticatedRequest, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
      return;
    }

    const gis = resolveGisJurisdiction(lat, lng);
    const fallbackAddress = `${gis.nameEn} (${lat.toFixed(4)}, ${lng.toFixed(4)})`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
      const upstream = await fetch(url, {
        headers: {
          'User-Agent': 'NagorikProtikar-BD/1.0',
          'Accept-Language': 'en,bn',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (upstream.ok) {
        const json = (await upstream.json()) as {
          display_name?: string;
          address?: Record<string, string | undefined>;
        };
        const a = json.address ?? {};
        const parts = [
          a.road || a.pedestrian || a.residential,
          a.neighbourhood || a.suburb || a.quarter || a.village,
          a.city_district || a.town || a.city || a.county,
          a.postcode,
        ].filter((v): v is string => Boolean(v && v.trim()));
        const formatted = parts.length > 0 ? parts.join(', ') : json.display_name || fallbackAddress;
        res.json({ address: formatted, source: 'nominatim' });
        return;
      }
    } catch {
      // Fallback gracefully to local GIS zone resolution
    }

    res.json({ address: fallbackAddress, source: 'gis-fallback' });
  });

  app.get('/api/geocode/search', requireAuth, async (req: AuthenticatedRequest, res) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) {
      res.json({ results: [] });
      return;
    }

    const localPlaces: Array<{ label: string; lat: number; lng: number }> = [
      ...GIS_JURISDICTIONS.map((j) => ({
        label: j.nameEn,
        lat: j.centerLat,
        lng: j.centerLng,
      })),
      { label: 'Mirpur-10 Circle, Ward-14, Dhaka', lat: 23.8069, lng: 90.3687 },
      { label: 'Dhanmondi Road 27, DSCC Zone-1, Dhaka', lat: 23.7461, lng: 90.3742 },
      { label: 'Hemayetpur Link Road, Savar, Dhaka', lat: 23.8583, lng: 90.2667 },
      { label: 'Uttara Sector 9, Dhaka', lat: 23.8759, lng: 90.3795 },
      { label: 'Motijheel Commercial Area, Dhaka', lat: 23.733, lng: 90.4172 },
      { label: 'Gulshan-2 Circle, Dhaka', lat: 23.7949, lng: 90.4143 },
      { label: 'Agrabad Commercial Area, Chattogram', lat: 22.3249, lng: 91.8126 },
      { label: 'Zindabazar Point, Sylhet', lat: 24.8949, lng: 91.8687 },
    ];

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=bd&limit=5&q=${encodeURIComponent(q)}`;
      const upstream = await fetch(url, {
        headers: {
          'User-Agent': 'NagorikProtikar-BD/1.0',
          'Accept-Language': 'en,bn',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (upstream.ok) {
        const list = (await upstream.json()) as Array<{
          display_name?: string;
          lat?: string;
          lon?: string;
        }>;
        const results = list
          .map((item) => ({
            label: item.display_name ?? '',
            lat: Number(item.lat),
            lng: Number(item.lon),
          }))
          .filter((item) => item.label && Number.isFinite(item.lat) && Number.isFinite(item.lng));
        if (results.length > 0) {
          res.json({ results });
          return;
        }
      }
    } catch {
      // Fallback to local Bangladesh directory
    }

    const ql = q.toLowerCase();
    const matched = localPlaces.filter((p) => p.label.toLowerCase().includes(ql)).slice(0, 5);
    res.json({ results: matched.length > 0 ? matched : localPlaces.slice(0, 4) });
  });

  // ===========================================================================
  // 3. Citizen Intake & Multimodal AI Triage
  // ===========================================================================

  app.post(
    '/api/ai/triage',
    requireRoles(['CITIZEN', 'TRIAGE_OFFICER', 'SYSTEM_ADMIN']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { rawText, lat, lng, imageBase64, imageMimeType, clarificationAnswer } = req.body ?? {};
        if (!rawText || typeof lat !== 'number' || typeof lng !== 'number') {
          res.status(400).json({ error: 'rawText, lat, and lng are required.' });
          return;
        }
        const triage = await runMultimodalAiTriage({
          rawText: String(rawText),
          lat,
          lng,
          imageBase64,
          imageMimeType,
          clarificationAnswer,
        });
        res.json(triage);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'AI Triage failed';
        res.status(500).json({ error: message });
      }
    }
  );

  // Lightweight, text-only routing preview ("AI Check") — runs the JanataVoice-BD
  // triage pipeline and returns the result WITHOUT creating a complaint.
  app.post(
    '/api/triage/preview',
    requireRoles(['CITIZEN', 'TRIAGE_OFFICER', 'SYSTEM_ADMIN']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { complaint_text, area_type, language_style, lat, lng } = req.body ?? {};
        if (!complaint_text || typeof complaint_text !== 'string' || !complaint_text.trim()) {
          res.status(400).json({ error: 'complaint_text is required.' });
          return;
        }
        const triage = await runMultimodalAiTriage({
          rawText: String(complaint_text),
          lat: typeof lat === 'number' ? lat : undefined,
          lng: typeof lng === 'number' ? lng : undefined,
          areaType: typeof area_type === 'string' ? area_type : undefined,
          languageStyle: typeof language_style === 'string' ? language_style : undefined,
        });
        res.json(triage);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'AI Triage preview failed';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/complaints/intake',
    requireRoles(['CITIZEN', 'TRIAGE_OFFICER', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const user = req.authUser!;
        const { citizenUctHash, isAnonymous, intakeChannel, rawText, voiceTranscript, lat, lng, locationLabel, evidenceUrls, triage } =
          req.body ?? {};
        if (!rawText || typeof lat !== 'number' || typeof lng !== 'number' || !triage) {
          res.status(400).json({ error: 'Missing required intake fields or AI triage result.' });
          return;
        }
        const isSafeMediaUrl = (u: unknown): u is string =>
          typeof u === 'string' &&
          (u.startsWith('/src/assets/') || u.startsWith('https://') || u.startsWith('data:image/'));
        const safeEvidence = Array.isArray(evidenceUrls) ? evidenceUrls.filter(isSafeMediaUrl) : [];
        const effectiveHash = user.citizenUctHash ?? citizenUctHash;
        const result = workflowStore.intakeFromTriage({
          citizenUctHash: effectiveHash,
          actorEkid: user.ekid,
          isAnonymous: Boolean(isAnonymous),
          intakeChannel: intakeChannel ?? 'WEB_PORTAL',
          rawText,
          voiceTranscript: voiceTranscript ? String(voiceTranscript) : undefined,
          lat,
          lng,
          locationLabel: typeof locationLabel === 'string' && locationLabel.trim() ? locationLabel.trim().slice(0, 220) : undefined,
          evidenceUrls: safeEvidence,
          triage,
        });
        // Kick off background AI photo-authenticity checks (non-blocking) so the
        // receiving officer/ministry sees a verdict without the citizen waiting.
        for (const created of result.createdTickets) {
          scheduleImageVerification(created);
          broadcastGrievanceEvent('grievance:created', created);
        }
        // Persist the new grievance lifecycle to PostgreSQL (best-effort).
        void persistComplaints(result.createdTickets);
        res.status(201).json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Intake creation failed' });
      }
    }
  );

  // ===========================================================================
  // 3b. Gemini AI-Assist Features (image→grievance, officer co-pilot,
  //     before/after verification, executive briefing). Each endpoint degrades
  //     gracefully: when GEMINI_API_KEY is missing/rate-limited it returns a
  //     usable fallback payload (HTTP 200), never a 500.
  // ===========================================================================

  // Feature 1 — Image-to-Grievance: verify a civic photo & auto-draft a bilingual description.
  app.post(
    '/api/ai/analyze-image',
    requireRoles(['CITIZEN', 'TRIAGE_OFFICER', 'SYSTEM_ADMIN']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { imageBase64, imageMimeType, imageUrl } = req.body ?? {};
        if (
          (typeof imageBase64 !== 'string' || !imageBase64) &&
          (typeof imageUrl !== 'string' || !imageUrl)
        ) {
          res.status(400).json({ error: 'imageBase64 or imageUrl is required.' });
          return;
        }
        const result = await analyzeImageToGrievance({
          imageBase64: typeof imageBase64 === 'string' ? imageBase64 : undefined,
          imageMimeType: typeof imageMimeType === 'string' ? imageMimeType : undefined,
          imageUrl: typeof imageUrl === 'string' ? imageUrl : undefined,
        });
        res.json(result);
      } catch {
        // Never crash the citizen flow — return the graceful "unavailable" shape.
        res.json({
          available: false,
          isCivicIssue: true,
          confidence: 0,
          descriptionEn: '',
          descriptionBn: '',
          suggestedCategory: '',
          engine: 'unavailable',
        });
      }
    }
  );

  // Photo authenticity verification (officer / ministry facing). Reads the
  // citizen's attached photo from the stored complaint, runs Gemini Vision, and
  // persists the verdict so every receiving portal sees the same result. Used
  // both as the on-demand "Verify Photo with AI" action and as a re-check.
  app.post(
    '/api/ai/verify-image',
    requireRoles(['TRIAGE_OFFICER', 'FIELD_WORKER', 'DEPT_OFFICER', 'DEPT_HEAD', 'SYSTEM_ADMIN']),
    async (req: AuthenticatedRequest, res) => {
      const notAnalysed = (summaryEn: string, summaryBn: string) => ({
        available: false,
        isGenuineIssue: true,
        confidence: 0,
        summaryEn,
        summaryBn,
        engine: 'unavailable' as const,
        checkedAt: new Date().toISOString(),
      });
      try {
        const { complaintId } = req.body ?? {};
        const complaint = complaintId ? workflowStore.getComplaintById(String(complaintId)) : undefined;
        if (!complaint) {
          res.status(404).json({ error: 'Complaint not found for the given complaintId.' });
          return;
        }
        const photo = complaint.evidenceMediaUrls?.find(isAnalyzablePhoto);
        if (!photo) {
          res.json(
            notAnalysed(
              'No analyzable photo is attached to this grievance.',
              'এই অভিযোগে যাচাইযোগ্য কোনো ছবি সংযুক্ত নেই।',
            ),
          );
          return;
        }
        const verdict = await verifyImageAuthenticity({ imageUrl: photo });
        workflowStore.attachImageVerification(complaint.id, verdict);
        res.json(verdict);
      } catch {
        // Never crash the officer flow — return a graceful "manual review" verdict.
        res.json(
          notAnalysed(
            'Automated photo verification could not complete. Please review the photo manually.',
            'স্বয়ংক্রিয় ছবি যাচাই সম্পন্ন করা যায়নি। অনুগ্রহ করে ছবিটি ম্যানুয়ালি পর্যালোচনা করুন।',
          ),
        );
      }
    }
  );

  // Feature 4 — Officer AI Co-pilot: 2-line summary + bilingual draft reply for a grievance.
  app.post(
    '/api/ai/officer-assist',
    requireRoles(['TRIAGE_OFFICER', 'FIELD_WORKER', 'DEPT_OFFICER', 'DEPT_HEAD', 'CABINET', 'SYSTEM_ADMIN']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { complaintId } = req.body ?? {};
        const c = complaintId ? workflowStore.getComplaintById(String(complaintId)) : undefined;
        if (!c) {
          res.status(404).json({ error: 'Complaint not found for the given complaintId.' });
          return;
        }
        const result = await officerAssist({
          trackingCode: c.trackingCode,
          titleSummary: c.titleSummary,
          rawText: c.rawTextOriginal,
          category: c.aiCategoryCode,
          agencyCode: c.agencyCode,
          urgencyTier: c.urgencyTier,
          status: c.status,
          locationLabel: c.locationLabel,
          assignedSeatId: c.assignedSeatId,
          slaLabel: computeSlaLabel(c),
        });
        res.json(result);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Officer co-pilot failed.' });
      }
    }
  );

  // Feature 5 — Before/After Resolution Verification: compare evidence photos via Gemini Vision.
  app.post(
    '/api/ai/verify-resolution',
    requireRoles(['FIELD_WORKER', 'DEPT_OFFICER', 'DEPT_HEAD', 'SYSTEM_ADMIN']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { complaintId, beforeImageUrl, afterImageUrl } = req.body ?? {};
        let beforeSrc = typeof beforeImageUrl === 'string' ? beforeImageUrl : undefined;
        let afterSrc = typeof afterImageUrl === 'string' ? afterImageUrl : undefined;

        let complaint: Complaint | undefined;
        if (complaintId) {
          complaint = workflowStore.getComplaintById(String(complaintId));
          if (!complaint) {
            res.status(404).json({ error: 'Complaint not found for the given complaintId.' });
            return;
          }
          beforeSrc = beforeSrc || complaint.evidenceMediaUrls[0];
          afterSrc = afterSrc || complaint.resolutionReport?.afterPhotoUrl;
        }

        const verification = await verifyResolution({
          beforeImage: beforeSrc,
          afterImage: afterSrc,
          workSummary: complaint?.resolutionReport?.workSummary,
          issueTitle: complaint?.titleSummary,
        });

        // Persist onto the resolution report so the Dept Head portal sees the same verdict.
        if (complaint && complaint.resolutionReport) {
          workflowStore.attachResolutionAiVerification(complaint.id, {
            ...verification,
            checkedAt: new Date().toISOString(),
          });
        }

        res.json(verification);
      } catch {
        res.json({
          available: false,
          verified: false,
          confidence: 0,
          reasonEn: 'Automated AI verification could not complete. Please review the photos manually.',
          reasonBn: 'স্বয়ংক্রিয় এআই যাচাই সম্পন্ন করা যায়নি। অনুগ্রহ করে ছবিগুলো ম্যানুয়ালি পর্যালোচনা করুন।',
          engine: 'unavailable',
        });
      }
    }
  );

  // Feature 6 — Executive AI Insights: cached (10 min) 3-bullet daily briefing.
  app.get(
    '/api/ai/executive-summary',
    requireRoles(['DEPT_HEAD', 'CABINET', 'SYSTEM_ADMIN']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
        const stats = buildExecutiveStats();
        const briefing = await executiveSummary(stats, { forceRefresh });
        res.json(briefing);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Executive briefing failed.' });
      }
    }
  );

  // ===========================================================================
  // 4. Triage Officer & Arbitration Endpoints
  // ===========================================================================

  app.post(
    '/api/complaints/:id/triage-route',
    requireRoles(['TRIAGE_OFFICER', 'DEPT_HEAD', 'CABINET', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const {
          targetSeatId,
          urgencyTier,
          agencyCode,
          splitSecondAgencyCode,
          splitSecondSeatId,
          splitSecondTitle,
        } = req.body ?? {};
        const result = workflowStore.triageReviewAndRoute({
          complaintId: req.params.id,
          actor: req.authUser!,
          targetSeatId,
          urgencyTier,
          agencyCode,
          splitSecondAgencyCode,
          splitSecondSeatId,
          splitSecondTitle,
        });
        emitComplaintChange(req.params.id, 'grievance:updated');
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Triage routing failed' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/arbitrate',
    requireRoles(['TRIAGE_OFFICER', 'DEPT_HEAD', 'CABINET', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { bindingSeatId, markUnfounded, decisionNote } = req.body ?? {};
        const updated = workflowStore.resolveArbitration({
          complaintId: req.params.id,
          actor: req.authUser!,
          bindingSeatId: bindingSeatId ?? 'EXEC_ENG_WASA_MODS4',
          markUnfounded: Boolean(markUnfounded),
          decisionNote: decisionNote || 'Binding jurisdiction directive issued.',
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Arbitration failed' });
      }
    }
  );

  // ===========================================================================
  // 5. Department Officer (GRO) & Field Worker Execution Endpoints
  // ===========================================================================

  app.post(
    '/api/complaints/:id/assign-field',
    requireRoles(['DEPT_OFFICER', 'DEPT_HEAD', 'TRIAGE_OFFICER', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { fieldSeatId } = req.body ?? {};
        const resolvedFieldSeat = fieldSeatId ?? 'FIELD_WASA_MIRPUR';
        const updated = workflowStore.assignToFieldWorker({
          complaintId: req.params.id,
          actor: req.authUser!,
          fieldSeatId: resolvedFieldSeat,
        });
        const target = workflowStore.complaints.find((x) => x.id === req.params.id);
        if (target) {
          target.assignedFieldAgentId = fieldAgentUserIdForSeat(resolvedFieldSeat);
          void updateComplaint(target);
          broadcastGrievanceEvent('grievance:assigned', target);
        }
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Assignment failed' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/start',
    requireRoles(['FIELD_WORKER', 'DEPT_OFFICER', 'DEPT_HEAD', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const updated = workflowStore.startWork(req.params.id, req.authUser!);
        emitComplaintChange(req.params.id, 'grievance:updated');
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start work' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/field-status',
    requireRoles(['FIELD_WORKER', 'DEPT_OFFICER', 'DEPT_HEAD', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { fieldStatus, note } = req.body ?? {};
        const allowed: FieldProgressStatus[] = ['ASSIGNED', 'EN_ROUTE', 'ON_SITE_WORKING', 'BLOCKED'];
        if (!allowed.includes(fieldStatus)) {
          res.status(400).json({ error: 'Invalid field status transition.' });
          return;
        }
        const updated = workflowStore.updateFieldProgress({
          complaintId: req.params.id,
          actor: req.authUser!,
          fieldStatus,
          note: note ? String(note) : undefined,
        });
        emitComplaintChange(req.params.id, 'grievance:updated');
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Status update failed' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/transfer',
    requireRoles(['DEPT_OFFICER', 'FIELD_WORKER', 'DEPT_HEAD', 'TRIAGE_OFFICER', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { fromSeatId, toSeatId, rationale } = req.body ?? {};
        const updated = workflowStore.transferComplaint({
          complaintId: req.params.id,
          actor: req.authUser!,
          fromSeatId: fromSeatId ?? req.authUser!.doptorSeatId ?? 'EXEC_ENG_WASA_MODS4',
          toSeatId,
          rationale: rationale || 'Jurisdiction realignment requested',
        });
        res.json(updated);
      } catch (err) {
        res.status(409).json({ error: err instanceof Error ? err.message : 'Transfer rejected' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/resolve',
    requireRoles(['FIELD_WORKER', 'DEPT_OFFICER', 'DEPT_HEAD', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { supervisorSignedBySeatId, afterPhotoUrl, afterLat, afterLng, workSummary } =
          req.body ?? {};
        const safeAfterPhoto =
          typeof afterPhotoUrl === 'string' &&
          (afterPhotoUrl.startsWith('/src/assets/') ||
            afterPhotoUrl.startsWith('https://') ||
            afterPhotoUrl.startsWith('data:image/'))
            ? afterPhotoUrl
            : '/src/assets/images/evidence_repaired_road_1795370129487.jpg';
        const updated = workflowStore.submitResolutionReport({
          complaintId: req.params.id,
          actor: req.authUser!,
          supervisorSignedBySeatId: supervisorSignedBySeatId ?? 'EXEC_ENG_WASA_MODS4',
          afterPhotoUrl: safeAfterPhoto,
          afterLat: Number(afterLat),
          afterLng: Number(afterLng),
          workSummary,
        });
        emitComplaintChange(req.params.id, 'grievance:updated');
        res.json(updated);
      } catch (err) {
        res.status(422).json({ error: err instanceof Error ? err.message : 'Resolution rejected' });
      }
    }
  );

  // ===========================================================================
  // 6. Two-Key Citizen Verification
  // ===========================================================================

  app.post(
    '/api/complaints/:id/verify',
    requireRoles(['CITIZEN', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { verdict, rejectionReason, rejectionPhotoUrl } = req.body ?? {};
        const updated = workflowStore.submitCitizenVerification({
          complaintId: req.params.id,
          actor: req.authUser!,
          verdict,
          rejectionReason,
          rejectionPhotoUrl,
        });
        emitComplaintChange(req.params.id, 'grievance:updated');
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Verification failed' });
      }
    }
  );

  // ===========================================================================
  // 7. Officer Fairness (e-GP Hold Request/Approval & 48h Right of Reply)
  // ===========================================================================

  app.post(
    '/api/complaints/:id/procurement-hold',
    requireRoles(['DEPT_OFFICER', 'DEPT_HEAD', 'CABINET', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { holdReasonCode, holdReferenceId } = req.body ?? {};
        const updated = workflowStore.requestProcurementHold({
          complaintId: req.params.id,
          actor: req.authUser!,
          holdReasonCode: holdReasonCode ?? 'EGP_TENDER_REQUIRED',
          holdReferenceId: holdReferenceId ?? '',
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Hold request failed' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/procurement-decide',
    requireRoles(['DEPT_HEAD', 'CABINET', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { approve, note } = req.body ?? {};
        const updated = workflowStore.decideProcurementHold({
          complaintId: req.params.id,
          actor: req.authUser!,
          approve: Boolean(approve),
          note,
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Decision failed' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/rebuttal',
    requireRoles(['DEPT_OFFICER', 'FIELD_WORKER', 'DEPT_HEAD', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { rebuttalNote, rebuttalUrl } = req.body ?? {};
        const updated = workflowStore.submitOfficerRebuttal({
          complaintId: req.params.id,
          actor: req.authUser!,
          rebuttalNote,
          rebuttalUrl,
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Rebuttal failed' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/adjudicate-rebuttal',
    requireRoles(['DEPT_HEAD', 'CABINET', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { upholdOfficer, note } = req.body ?? {};
        const updated = workflowStore.adjudicateRebuttal({
          complaintId: req.params.id,
          actor: req.authUser!,
          upholdOfficer: Boolean(upholdOfficer),
          note: note ?? 'Adjudicated by Department Head',
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Adjudication failed' });
      }
    }
  );

  // ===========================================================================
  // 8. SLA Simulation, Cabinet Directives, Disaster Crisis, & Admin Config
  // ===========================================================================

  app.post(
    '/api/complaints/:id/simulate-breach',
    requireRoles(['DEPT_OFFICER', 'DEPT_HEAD', 'CABINET', 'TRIAGE_OFFICER', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const updated = workflowStore.forceSimulateSlaBreach(req.params.id, req.authUser!);
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Simulation failed' });
      }
    }
  );

  app.post(
    '/api/complaints/:id/cabinet-directive',
    requireRoles(['CABINET', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { directive, targetSeatId } = req.body ?? {};
        const updated = workflowStore.issueCabinetDirective({
          complaintId: req.params.id,
          actor: req.authUser!,
          directive: directive || 'Immediate Cabinet remedial action ordered.',
          targetSeatId,
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Directive failed' });
      }
    }
  );

  app.post(
    '/api/crisis/toggle',
    requireRoles(['CABINET', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { zoneId, activate } = req.body ?? {};
        const zone = workflowStore.toggleCrisisMode({
          zoneId,
          activate: Boolean(activate),
          actor: req.authUser!,
        });
        res.json(zone);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Crisis toggle failed' });
      }
    }
  );

  app.post(
    '/api/admin/seats/:seatId',
    requireRoles(['DEPT_HEAD', 'SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { isVacant, incumbentOfficerName } = req.body ?? {};
        const updated = workflowStore.updateSeatAssignment({
          seatId: req.params.seatId,
          actor: req.authUser!,
          isVacant: Boolean(isVacant),
          incumbentOfficerName: incumbentOfficerName ? String(incumbentOfficerName) : null,
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Seat update failed' });
      }
    }
  );

  app.post(
    '/api/admin/departments/:code',
    requireRoles(['SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { enabled, esbTier, webhookUrl } = req.body ?? {};
        const updated = workflowStore.updateDepartmentConnector({
          code: req.params.code,
          actor: req.authUser!,
          enabled,
          esbTier,
          webhookUrl,
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Department update failed' });
      }
    }
  );

  app.post(
    '/api/admin/users/:id/verify',
    requireRoles(['SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const { approve, doptorSeatId } = req.body ?? {};
        const updated = verifyOfficialAccount({
          targetId: req.params.id,
          approve: Boolean(approve),
          doptorSeatId: doptorSeatId ? String(doptorSeatId) : undefined,
        });
        workflowStore.logSystemLifecycleEvent({
          actorEkid: req.authUser!.ekid,
          actorRole: req.authUser!.role,
          eventType: approve ? 'OFFICIAL_ACCOUNT_VERIFIED' : 'OFFICIAL_ACCOUNT_SUSPENDED',
          payload: {
            targetUserId: updated.userId,
            role: updated.role,
            doptorSeatId: updated.doptorSeatId,
            accountStatus: updated.accountStatus,
          },
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Verification failed' });
      }
    }
  );

  app.post(
    '/api/admin/ai-config',
    requireRoles(['SYSTEM_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      try {
        const updated = workflowStore.updateAiConfig({
          ...req.body,
          actor: req.authUser!,
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'AI config update failed' });
      }
    }
  );

  app.get('/api/specs', requireAuth, (_req, res) => {
    const readSafe = (rel: string) => {
      try {
        return fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8');
      } catch {
        return '';
      }
    };
    res.json({
      prismaSchema: readSafe('prisma/schema.prisma'),
      prismaSeed: readSafe('prisma/seed.ts'),
      sqlSchema: readSafe('database/migrations/001_init_postgis_grievance_schema.sql'),
      openApiYaml: readSafe('contracts/openapi-v1.yaml'),
      webhookSchemaJson: readSafe('contracts/webhook-events.schema.json'),
      dockerComposeYaml: readSafe('docker-compose.yml'),
    });
  });

  // Mount Vite middlewares in dev or serve dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      // Never serve the SPA shell for unknown API routes.
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nagorik Protikar server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
