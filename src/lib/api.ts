import type {
  AiRoutingConfig,
  AiTriageResult,
  AuditLogEntry,
  AuthUser,
  CitizenIdentity,
  Complaint,
  ComplaintStatus,
  CrisisZone,
  DepartmentConnector,
  DoptorSeat,
  EsbOutboxEvent,
  ExecutiveBriefing,
  FieldProgressStatus,
  GisJurisdiction,
  HoldReasonCode,
  ImageGrievanceAnalysis,
  ImageVerification,
  IntakeChannel,
  MasterCluster,
  OfficerCopilotResult,
  PortalRoute,
  RegisteredUserSummary,
  ResolutionVerification,
  UrgencyTier,
  UserRole,
} from '../shared/types';

export interface DemoPersonaInfo {
  id: string;
  ekid: string;
  role: UserRole;
  displayName: string;
  departmentBadge: string | null;
  doptorSeatId: string | null;
  landingRoute: PortalRoute;
}

export interface JurisdictionDemoAccount {
  userId: string;
  role: UserRole;
  displayName: string;
  department: string | null;
  departmentBadge: string | null;
  cityCorporation: 'DNCC' | 'DSCC' | 'OTHER' | null;
  zone: string | null;
}

export interface BootstrapData {
  user: AuthUser;
  citizens: CitizenIdentity[];
  doptorSeats: DoptorSeat[];
  departments: DepartmentConnector[];
  aiConfig: AiRoutingConfig;
  gisJurisdictions: GisJurisdiction[];
  complaints: Complaint[];
  clusters: MasterCluster[];
  crisisZones: CrisisZone[];
  auditLogs: AuditLogEntry[];
  auditIntegrity: { valid: boolean; checkedCount: number; brokenAtSeqId: number | null };
  esbOutbox: EsbOutboxEvent[];
  registeredUsers: RegisteredUserSummary[];
}

// Held strictly in JS memory (never localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setInMemoryAuthToken(token: string | null) {
  inMemoryToken = token;
}

/** The current in-memory auth token (used to authenticate the SSE EventSource). */
export function getInMemoryAuthToken(): string | null {
  return inMemoryToken;
}

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      ...headers,
      ...(options?.headers as Record<string, string> | undefined),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  authMe: () =>
    apiJson<{
      user: AuthUser | null;
      demoPersonas: DemoPersonaInfo[];
      jurisdictionDemoAccounts?: JurisdictionDemoAccount[];
    }>('/api/auth/me'),
  sendOtp: (
    target: string,
    purpose: 'REGISTER' | 'RECOVERY',
    channel: 'email' | 'mobile' = 'mobile'
  ) =>
    apiJson<{
      ok: boolean;
      channel: 'email' | 'mobile';
      maskedTarget: string;
      maskedPhone: string;
      expiresInSeconds: number;
      emailDelivered?: boolean;
      sandboxVerificationCode?: string;
    }>('/api/auth/otp/send', {
      method: 'POST',
      body: JSON.stringify({ channel, target, phone: channel === 'mobile' ? target : undefined, purpose }),
    }),
  register: (body: {
    fullName: string;
    phone: string;
    email?: string;
    nidNumber: string;
    role: UserRole;
    password: string;
    confirmPassword: string;
    otpCode: string;
    otpChannel?: 'email' | 'mobile';
    department?: string;
    doptorSeatId?: string;
    employeeId?: string;
  }) =>
    apiJson<{
      user: AuthUser;
      userId: string;
      ekid: string;
      accountStatus: string;
      isVerified: boolean;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  recoverAccount: (body: { phone: string; otpCode: string; newPassword: string }) =>
    apiJson<{ ok: boolean; userId: string; ekid: string; displayName: string; role: UserRole }>(
      '/api/auth/recover',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  login: (userId: string, password: string) =>
    apiJson<{ user: AuthUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ userId, password }),
    }),
  demoLogin: (role: UserRole) =>
    apiJson<{ user: AuthUser; token: string }>('/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
  logout: () =>
    apiJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  bootstrap: () => apiJson<BootstrapData>('/api/bootstrap'),
  runAiTriage: (body: {
    rawText: string;
    lat: number;
    lng: number;
    imageBase64?: string;
    imageMimeType?: string;
    clarificationAnswer?: string;
  }) =>
    apiJson<AiTriageResult>('/api/ai/triage', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  previewAiTriage: (body: {
    complaint_text: string;
    area_type?: string;
    language_style?: string;
    lat?: number;
    lng?: number;
  }) =>
    apiJson<AiTriageResult>('/api/triage/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  // --- Gemini AI-assist features (graceful fallbacks server-side) ---
  analyzeImage: (body: { imageBase64?: string; imageMimeType?: string; imageUrl?: string }) =>
    apiJson<ImageGrievanceAnalysis>('/api/ai/analyze-image', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  officerAssist: (complaintId: string) =>
    apiJson<OfficerCopilotResult>('/api/ai/officer-assist', {
      method: 'POST',
      body: JSON.stringify({ complaintId }),
    }),
  // Officer/ministry-facing photo authenticity check — verifies the citizen's
  // attached photo and persists the verdict onto the complaint.
  verifyImage: (complaintId: string) =>
    apiJson<ImageVerification>('/api/ai/verify-image', {
      method: 'POST',
      body: JSON.stringify({ complaintId }),
    }),
  verifyResolution: (body: { complaintId?: string; beforeImageUrl?: string; afterImageUrl?: string }) =>
    apiJson<ResolutionVerification>('/api/ai/verify-resolution', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  executiveSummary: (forceRefresh = false) =>
    apiJson<ExecutiveBriefing>(`/api/ai/executive-summary${forceRefresh ? '?refresh=1' : ''}`),
  reverseGeocode: (lat: number, lng: number) =>
    apiJson<{ address: string; source: string }>(`/api/geocode/reverse?lat=${lat}&lng=${lng}`),
  searchGeocode: (q: string) =>
    apiJson<{ results: Array<{ label: string; lat: number; lng: number }> }>(
      `/api/geocode/search?q=${encodeURIComponent(q)}`
    ),
  submitIntake: (body: {
    citizenUctHash?: string;
    isAnonymous: boolean;
    intakeChannel: IntakeChannel;
    rawText: string;
    voiceTranscript?: string;
    lat: number;
    lng: number;
    locationLabel?: string;
    evidenceUrls: string[];
    triage: AiTriageResult;
  }) =>
    apiJson<{ parentCaseId: string | null; createdTickets: Complaint[] }>('/api/complaints/intake', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  triageRoute: (
    id: string,
    body: {
      targetSeatId: string;
      urgencyTier?: UrgencyTier;
      agencyCode?: string;
      splitSecondAgencyCode?: string;
      splitSecondSeatId?: string;
      splitSecondTitle?: string;
    }
  ) =>
    apiJson<{ primary: Complaint; childTicket: Complaint | null }>(`/api/complaints/${id}/triage-route`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  assignField: (id: string, fieldSeatId: string) =>
    apiJson<Complaint>(`/api/complaints/${id}/assign-field`, {
      method: 'POST',
      body: JSON.stringify({ fieldSeatId }),
    }),
  startWork: (id: string) =>
    apiJson<Complaint>(`/api/complaints/${id}/start`, {
      method: 'POST',
    }),
  updateFieldStatus: (id: string, body: { fieldStatus: FieldProgressStatus; note?: string }) =>
    apiJson<Complaint>(`/api/complaints/${id}/field-status`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  transferSeat: (id: string, body: { fromSeatId?: string; toSeatId: string; rationale: string }) =>
    apiJson<Complaint>(`/api/complaints/${id}/transfer`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  arbitrate: (
    id: string,
    body: {
      bindingSeatId: string;
      markUnfounded?: boolean;
      decisionNote: string;
    }
  ) =>
    apiJson<Complaint>(`/api/complaints/${id}/arbitrate`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  procurementHold: (
    id: string,
    body: { holdReasonCode: HoldReasonCode; holdReferenceId: string }
  ) =>
    apiJson<Complaint>(`/api/complaints/${id}/procurement-hold`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decideProcurementHold: (id: string, body: { approve: boolean; note?: string }) =>
    apiJson<Complaint>(`/api/complaints/${id}/procurement-decide`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitResolution: (
    id: string,
    body: {
      supervisorSignedBySeatId: string;
      afterPhotoUrl: string;
      afterLat: number;
      afterLng: number;
      workSummary: string;
    }
  ) =>
    apiJson<Complaint>(`/api/complaints/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitVerification: (
    id: string,
    body: {
      verdict: 'ACCEPTED' | 'REJECTED_WITH_EVIDENCE';
      rejectionReason?: string;
      rejectionPhotoUrl?: string;
    }
  ) =>
    apiJson<Complaint>(`/api/complaints/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitRebuttal: (id: string, body: { rebuttalNote: string; rebuttalUrl?: string }) =>
    apiJson<Complaint>(`/api/complaints/${id}/rebuttal`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adjudicateRebuttal: (id: string, body: { upholdOfficer: boolean; note: string }) =>
    apiJson<Complaint>(`/api/complaints/${id}/adjudicate-rebuttal`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  simulateBreach: (id: string) =>
    apiJson<Complaint>(`/api/complaints/${id}/simulate-breach`, {
      method: 'POST',
    }),
  cabinetDirective: (id: string, body: { directive: string; targetSeatId?: string }) =>
    apiJson<Complaint>(`/api/complaints/${id}/cabinet-directive`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  toggleCrisis: (zoneId: string, activate: boolean) =>
    apiJson<CrisisZone>('/api/crisis/toggle', {
      method: 'POST',
      body: JSON.stringify({ zoneId, activate }),
    }),
  updateSeat: (seatId: string, body: { isVacant: boolean; incumbentOfficerName: string | null }) =>
    apiJson<DoptorSeat>(`/api/admin/seats/${seatId}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateDepartment: (code: string, body: { enabled?: boolean; esbTier?: 1 | 2 | 3; webhookUrl?: string }) =>
    apiJson<DepartmentConnector>(`/api/admin/departments/${code}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  verifyOfficialUser: (
    targetId: string,
    body: { approve: boolean; doptorSeatId?: string }
  ) =>
    apiJson<RegisteredUserSummary>(`/api/admin/users/${targetId}/verify`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAiConfig: (body: Partial<AiRoutingConfig>) =>
    apiJson<AiRoutingConfig>('/api/admin/ai-config', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

export function formatSlaCountdown(complaint: Complaint): {
  label: string;
  elapsedPct: number;
  tone: 'nominal' | 'warning' | 'breach' | 'paused';
} {
  if (complaint.status === 'CLOSED' || complaint.status === 'UNFOUNDED_CLEARED') {
    return { label: 'Completed', elapsedPct: 0, tone: 'nominal' };
  }
  if (complaint.status === 'ON_HOLD_PROCUREMENT' || complaint.status === 'DISASTER_SLA_SUSPENDED') {
    return { label: 'SLA Clock Paused', elapsedPct: 0, tone: 'paused' };
  }

  const now = Date.now();
  const start = new Date(complaint.slaStartedAt).getTime();
  const end = new Date(complaint.slaDeadlineAt).getTime();
  const total = Math.max(1, end - start);
  const elapsedPct = Math.min(100, Math.max(0, Math.round(((now - start) / total) * 100)));
  const remainingMs = end - now;

  if (remainingMs <= 0) {
    const overdueH = Math.abs(Math.round(remainingMs / 3600000));
    return { label: `Breached (${overdueH}h overdue)`, elapsedPct: 100, tone: 'breach' };
  }

  const totalMins = Math.floor(remainingMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const label = hours >= 48 ? `${Math.floor(hours / 24)}d ${hours % 24}h left` : `${hours}h ${mins}m left`;

  return {
    label,
    elapsedPct,
    tone: elapsedPct >= 80 ? 'warning' : 'nominal',
  };
}

export const STATUS_LABELS: Record<ComplaintStatus, { label: string; colorClass: string }> = {
  SUBMITTED: { label: 'Submitted', colorClass: 'text-slate-700' },
  ROUTED: { label: 'Routed to Seat', colorClass: 'text-emerald-800' },
  TRANSFERRED: { label: 'Transferred', colorClass: 'text-amber-700' },
  ARBITRATION_LOCKED: { label: 'Arbitration Locked', colorClass: 'text-indigo-700' },
  IN_PROGRESS: { label: 'In Progress', colorClass: 'text-sky-800' },
  HOLD_REQUESTED: { label: 'Hold Pending Approval', colorClass: 'text-indigo-700' },
  ON_HOLD_PROCUREMENT: { label: 'Procurement Hold', colorClass: 'text-indigo-800' },
  DISASTER_SLA_SUSPENDED: { label: 'Disaster SLA Paused', colorClass: 'text-amber-800' },
  PENDING_CITIZEN_VERIFY: { label: 'Pending Two-Key Verify', colorClass: 'text-emerald-800' },
  CONTESTED_BY_OFFICER: { label: 'Officer Rebuttal', colorClass: 'text-amber-800' },
  ESCALATED_TO_CABINET: { label: 'Escalated to Cabinet', colorClass: 'text-red-700' },
  UNFOUNDED_CLEARED: { label: 'Unfounded (Cleared)', colorClass: 'text-slate-500' },
  CLOSED: { label: 'Closed (Verified)', colorClass: 'text-emerald-800' },
};

export const TIER_LABELS: Record<UrgencyTier, { label: string; slaText: string; colorClass: string }> = {
  P1_EMERGENCY: { label: 'P1 Emergency', slaText: '4h SLA', colorClass: 'text-red-700 font-semibold' },
  P2_URGENT: { label: 'P2 Urgent', slaText: '48h SLA', colorClass: 'text-amber-700 font-semibold' },
  P3_STANDARD: { label: 'P3 Standard', slaText: '7d SLA', colorClass: 'text-slate-700 font-medium' },
  P4_INFRASTRUCTURE: { label: 'P4 Infrastructure', slaText: '30d SLA', colorClass: 'text-slate-600 font-medium' },
};
