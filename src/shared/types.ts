export type UserRole =
  | 'CITIZEN'
  | 'TRIAGE_OFFICER'
  | 'FIELD_WORKER'
  | 'DEPT_OFFICER'
  | 'DEPT_HEAD'
  | 'CABINET'
  | 'SYSTEM_ADMIN';

export type PortalRoute =
  | '/login'
  | '/register'
  | '/portal/citizen'
  | '/portal/triage'
  | '/portal/field'
  | '/portal/officer'
  | '/portal/dept-head'
  | '/portal/cabinet'
  | '/portal/admin';

export type AccountStatus = 'ACTIVE' | 'PENDING_ADMIN_APPROVAL' | 'SUSPENDED';

export type FieldProgressStatus = 'ASSIGNED' | 'EN_ROUTE' | 'ON_SITE_WORKING' | 'BLOCKED';

export interface AuthUser {
  id: string;
  userId?: string;
  ekid: string;
  role: UserRole;
  displayName: string;
  department: string | null;
  doptorSeatId: string | null;
  citizenUctHash: string | null;
  landingRoute: PortalRoute;
  isVerified?: boolean;
  accountStatus?: AccountStatus;
  /** Dhaka jurisdiction this officer/field agent is scoped to (strict isolation). */
  cityCorporation?: CityCorporation | null;
  zone?: string | null;
  ward?: string | null;
}

export interface RegisteredUserSummary {
  id: string;
  userId: string;
  ekid: string;
  fullName: string;
  phoneMasked: string;
  email: string | null;
  nidMasked: string;
  role: UserRole;
  department: string | null;
  doptorSeatId: string | null;
  employeeId: string | null;
  isVerified: boolean;
  accountStatus: AccountStatus;
  createdAt: string;
}

export type ComplaintStatus =
  | 'SUBMITTED'
  | 'ROUTED'
  | 'TRANSFERRED'
  | 'ARBITRATION_LOCKED'
  | 'IN_PROGRESS'
  | 'HOLD_REQUESTED'
  | 'ON_HOLD_PROCUREMENT'
  | 'DISASTER_SLA_SUSPENDED'
  | 'PENDING_CITIZEN_VERIFY'
  | 'CONTESTED_BY_OFFICER'
  | 'ESCALATED_TO_CABINET'
  | 'UNFOUNDED_CLEARED'
  | 'CLOSED';

export type UrgencyTier =
  | 'P1_EMERGENCY'
  | 'P2_URGENT'
  | 'P3_STANDARD'
  | 'P4_INFRASTRUCTURE';

export type IntakeChannel =
  | 'WEB_PORTAL'
  | 'MOBILE_OFFLINE_SYNC'
  | 'WHATSAPP_BOT'
  | 'MESSENGER_BOT'
  | 'UDC_ASSISTED_DESK'
  | 'SMS_USSD_DEGRADED';

export type DoptorRoleLevel =
  | 'FIELD_WORKER'
  | 'UNIT_SUPERVISOR'
  | 'GRO'
  | 'DISTRICT_DC_OR_EXEC_ENG'
  | 'DIVISIONAL_COMM_OR_DG'
  | 'MINISTRY_SECRETARY_CABINET';

export type HoldReasonCode =
  | 'EGP_TENDER_REQUIRED'
  | 'DNOTHI_BUDGET_APPROVAL'
  | 'INTER_AGENCY_NOC_PENDING';

export type CitizenVerdictType =
  | 'ACCEPTED'
  | 'REJECTED_WITH_EVIDENCE'
  | 'AUTO_CLOSED_72H_TIMEOUT';

export interface CitizenIdentity {
  uctToken: string;
  citizenUctHash: string;
  displayName: string;
  nidMasked: string;
  phoneMasked: string;
  credibilityScore: number;
  falseStrikeCount: number;
  requiresPreModeration: boolean;
}

export interface DoptorSeat {
  doptorSeatId: string;
  doptorOfficeId: string;
  ministryCode: string;
  directorateCode: string;
  designationTitleEn: string;
  designationTitleBn: string;
  roleLevel: DoptorRoleLevel;
  adminGeoCode: string;
  incumbentOfficerId: string | null;
  incumbentOfficerName: string | null;
  isVacant: boolean;
  additionalChargeSeatId: string | null;
  immediateSupervisorSeatId: string | null;
  esbIntegrationTier: 1 | 2 | 3;
}

export interface DepartmentConnector {
  code: string;
  name: string;
  ministry: string;
  esbTier: 1 | 2 | 3;
  webhookUrl: string;
  enabled: boolean;
  apaScore: number;
  slaCompliancePct: number;
  resolvedCount: number;
  breachedCount: number;
}

export interface AiRoutingConfig {
  autoRouteThreshold: number;
  groReviewThreshold: number;
  geoDedupeRadiusMeters: number;
  crisisSurgeMultiplier: number;
}

/** Dhaka city corporation (or non-Dhaka fallback) a grievance is routed to. */
export type CityCorporation = 'DNCC' | 'DSCC' | 'OTHER';

/** Service department (work-type) — the second strict-isolation axis. */
export type ServiceDepartment =
  | 'POWER_DESCO'
  | 'GAS_TITAS'
  | 'WATER_WASA'
  | 'LGD_ROADS'
  | 'HEALTH'
  | 'LAND'
  | 'TRANSPORT_BRTA'
  | 'GENERAL_ADMIN';

export interface GisJurisdiction {
  jurisdictionCode: string;
  jurisdictionType: 'BBS_ADMIN' | 'CITY_CORP_WARD' | 'WASA_MODS' | 'POWER_FEEDER' | 'ROAD_AUTHORITY';
  nameEn: string;
  nameBn: string;
  bbsGeoCode: string;
  primarySeatId: string;
  /** Strict Dhaka routing identity. */
  cityCorporation: CityCorporation;
  zone: string;
  ward: string;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  polygonCoords: [number, number][];
}

/**
 * AI (Gemini Vision) before/after resolution-proof verdict, attached to a
 * ResolutionReport when the verification endpoint has run. Optional/nullable so
 * existing reports (and the graceful no-Gemini path) stay valid.
 */
export interface ResolutionAiVerification {
  /** false = Gemini was unavailable or images were missing — treat as "manual review". */
  available: boolean;
  verified: boolean;
  confidence: number;
  reasonEn: string;
  reasonBn: string;
  engine: 'gemini' | 'unavailable';
  checkedAt: string;
}

export interface ResolutionReport {
  id: string;
  complaintId: string;
  submittedBySeatId: string;
  supervisorSignedBySeatId: string;
  afterPhotoUrl: string;
  afterLat: number;
  afterLng: number;
  gpsDistanceMeters: number;
  workSummary: string;
  citizenVerdict: CitizenVerdictType | null;
  citizenRejectionReason: string | null;
  citizenRejectionPhotoUrl: string | null;
  officerRebuttalNote: string | null;
  officerRebuttalUrl: string | null;
  rebuttalDeadlineAt: string | null;
  /** AI before/after verification verdict (feature: Resolution Verification). */
  aiVerification?: ResolutionAiVerification | null;
  createdAt: string;
  verifiedAt: string | null;
}

export interface AuditLogEntry {
  seqId: number;
  eventId: string;
  complaintId: string;
  actorType: 'CITIZEN' | 'DOPTOR_SEAT' | 'AI_TRIAGE' | 'SLA_WORKER' | 'ARBITRATOR' | 'CRISIS_ENGINE' | 'ADMIN';
  actorEkid: string;
  actorRole: UserRole | 'SYSTEM';
  actorIdentifier: string;
  eventType: string;
  fromStatus: ComplaintStatus | null;
  toStatus: ComplaintStatus | null;
  payload: Record<string, unknown>;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export interface EsbOutboxEvent {
  id: string;
  complaintId: string;
  targetAgencyCode: string;
  integrationTier: 1 | 2 | 3;
  eventType: string;
  payload: Record<string, unknown>;
  deliveryStatus: 'DELIVERED' | 'QUEUED_RPA' | 'PORTAL_SYNCED';
  createdAt: string;
}

export interface MasterCluster {
  id: string;
  h3HexIndex: string;
  aiCategoryCode: string;
  centerLat: number;
  centerLng: number;
  linkedComplaintCount: number;
  dynamicPriorityBoost: number;
  isMacroDisasterIncident: boolean;
  hexBoundary: [number, number][];
}

export interface CrisisZone {
  id: string;
  zoneCode: string;
  titleEn: string;
  titleBn: string;
  declaredBySeatId: string;
  surgeMultiplier: number;
  isActive: boolean;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  polygonCoords: [number, number][];
  activatedAt: string;
  deactivatedAt: string | null;
}

export interface Complaint {
  id: string;
  trackingCode: string;
  parentCaseId: string | null;
  masterClusterId: string | null;
  citizenUctHash: string;
  citizenMaskedLabel: string;
  isAnonymous: boolean;
  intakeChannel: IntakeChannel;
  rawTextOriginal: string;
  titleSummary: string;
  detectedLanguage: string;
  aiCategoryCode: string;
  agencyCode: string;
  aiConfidence: number;
  triageReviewed: boolean;
  urgencyTier: UrgencyTier;
  lat: number;
  lng: number;
  locationLabel: string;
  adminGeoCode: string;
  utilityPolygonCode: string;
  h3HexIndex: string;
  /** Service department (work-type) this grievance belongs to — dual-isolation axis. */
  department?: ServiceDepartment | null;
  /** Dhaka city corporation this grievance was routed to (strict DNCC/DSCC isolation). */
  cityCorporation?: CityCorporation | null;
  /** Administrative zone, e.g. "Zone-4 (Mirpur)". */
  zone?: string | null;
  /** Ward, e.g. "Ward-14". */
  ward?: string | null;
  assignedSeatId: string;
  assignedOfficeId: string;
  assignedRoleLevel: DoptorRoleLevel;
  /** Explicit user-level assignment (jurisdiction-scoped routing). */
  assignedTriageOfficerId?: string | null;
  assignedDeptOfficerId?: string | null;
  assignedFieldAgentId?: string | null;
  vacantFallbackNote: string | null;
  transferCount: number;
  isArbitrationLocked: boolean;
  arbitrationReason: string | null;
  crisisZoneId: string | null;
  holdReasonCode: HoldReasonCode | null;
  holdReferenceId: string | null;
  holdRequestedBySeatId: string | null;
  holdApprovedBySeatId: string | null;
  cabinetDirective: string | null;
  slaStartedAt: string;
  slaDeadlineAt: string;
  slaPausedAt: string | null;
  slaWarning80Sent: boolean;
  citizenVerifyDeadlineAt: string | null;
  escalationLevel: number;
  apaPenaltyCount: number;
  status: ComplaintStatus;
  fieldStatus?: FieldProgressStatus;
  voiceTranscript?: string | null;
  evidenceMediaUrls: string[];
  resolutionReport: ResolutionReport | null;
  /** Smart duplicate clustering: count of later reports linked to this case as duplicates. */
  duplicateCount?: number;
  /** If set, this report was detected as a duplicate of the referenced (canonical) complaint id. */
  duplicateOfId?: string | null;
  /**
   * AI (Gemini Vision) authenticity verdict for the citizen's attached photo,
   * surfaced to the receiving officer/ministry. Populated in the background on
   * submission, or on demand when an officer clicks "Verify Photo with AI".
   * Optional/nullable: absent = not analysed yet (officer can trigger it).
   */
  imageVerification?: ImageVerification | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubTicketPlan {
  agencyCode: string;
  categoryCode: string;
  urgencyTier: UrgencyTier;
  titleEn: string;
  titleBn: string;
  suggestedSeatId: string;
  rationale: string;
}

export interface AiTriageResult {
  detectedLanguage: 'bn' | 'banglish' | 'en' | 'mixed';
  extractedLocation: string;
  confidence: number;
  needsClarification: boolean;
  clarifyingQuestionsBn: string[];
  clarifyingQuestionsEn: string[];
  isCompound: boolean;
  lifeSafetyKeywordsDetected: boolean;
  visualEvidenceNote: string | null;
  subTickets: SubTicketPlan[];

  // --- JanataVoice-BD AI microservice extensions ---
  // All optional: absent on the Gemini / rule-based fallback paths, so existing
  // consumers keep working unchanged.
  /** false = the gated pipeline (Layer 0/1) rejected the input as invalid/out-of-scope. */
  isValid?: boolean;
  /** Short status chip, e.g. "❌ অবৈধ ইনপুট". */
  rejectionStatus?: string;
  /** Friendly Bangla reason shown to the citizen when isValid === false. */
  rejectionReason?: string;
  /** true = emergency auto-dispatch to 999 (is_emergency && conf >= 0.60). */
  dispatch999Alert?: boolean;
  /** Which engine produced this result. */
  triageEngine?: 'janatavoice' | 'gemini' | 'fallback';
  /** Raw multi-target predictions from the AI model (for officer transparency). */
  aiRouting?: {
    ministry?: string;
    department?: string;
    fieldUnit?: string;
    category?: string;
    slaTier?: string;
    jurisdictionAmbiguity?: string;
  };
}

// ===========================================================================
// Gemini-assist feature results (image→grievance, officer co-pilot,
// before/after verification, executive briefing). Each carries `available`
// so the UI can degrade gracefully when GEMINI_API_KEY is absent/rate-limited.
// ===========================================================================

/**
 * AI photo-authenticity verdict for a citizen's attached evidence photo. Stored
 * on the Complaint and shown to the receiving officer/ministry (NOT the citizen).
 * `available: false` means Gemini could not analyse it — treat as "not verified
 * yet / manual review", never as a rejection.
 */
export interface ImageVerification {
  available: boolean;
  isGenuineIssue: boolean;
  confidence: number;
  summaryEn: string;
  summaryBn: string;
  engine: 'gemini' | 'unavailable';
  checkedAt: string;
}

/** Feature 1 — Image-to-Grievance (Citizen Portal). */
export interface ImageGrievanceAnalysis {
  /** false = Gemini unavailable; the UI keeps the citizen's own text untouched. */
  available: boolean;
  /** false = not a genuine civic issue (selfie / irrelevant / random photo). */
  isCivicIssue: boolean;
  confidence: number;
  descriptionEn: string;
  descriptionBn: string;
  suggestedCategory: string;
  suggestedAgency?: string;
  /** Bilingual rejection text shown when isCivicIssue === false. */
  rejectionReasonEn?: string;
  rejectionReasonBn?: string;
  engine: 'gemini' | 'unavailable';
}

/** Feature 4 — Officer AI Co-pilot (Triage & Field Agent Portals). */
export interface OfficerCopilotResult {
  /** true even on the deterministic fallback — this feature always returns usable text. */
  available: boolean;
  summaryEn: string;
  summaryBn: string;
  draftReplyEn: string;
  draftReplyBn: string;
  engine: 'gemini' | 'fallback';
}

/** Feature 5 — Before vs. After Resolution Verification (Field Agent & Dept Head). */
export interface ResolutionVerification {
  available: boolean;
  verified: boolean;
  confidence: number;
  reasonEn: string;
  reasonBn: string;
  engine: 'gemini' | 'unavailable';
}

/** Feature 6 — Cabinet / Executive AI Insights (Department Head & Cabinet). */
export interface ExecutiveBriefing {
  available: boolean;
  generatedAt: string;
  cached: boolean;
  bullets: Array<{ en: string; bn: string }>;
  stats: {
    total: number;
    open: number;
    slaBreaches: number;
    emergencies: number;
    escalated: number;
    topHotspots: Array<{ label: string; count: number }>;
  };
  engine: 'gemini' | 'fallback';
}
