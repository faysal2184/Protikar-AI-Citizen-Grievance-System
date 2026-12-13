import crypto from 'node:crypto';
import { cellToBoundary, latLngToCell } from 'h3-js';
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
  FieldProgressStatus,
  HoldReasonCode,
  IntakeChannel,
  MasterCluster,
  UrgencyTier,
  UserRole,
} from '../shared/types.ts';
import {
  CITIZEN_PROFILES,
  DOPTOR_SEATS,
  getNextEscalationSeat,
  haversineDistanceMeters,
  resolveActiveDoptorSeat,
  resolveArbitratorSeat,
  resolveGisJurisdiction,
} from './organogram.ts';
import { resolveServiceDepartment } from './serviceTaxonomy.ts';

const SLA_HOURS_BY_TIER: Record<UrgencyTier, number> = {
  P1_EMERGENCY: 4,
  P2_URGENT: 48,
  P3_STANDARD: 168, // 7 days
  P4_INFRASTRUCTURE: 720, // 30 days
};

/** Smart duplicate-case detection: proximity radius (~500m) for linking reports. */
const DUPLICATE_RADIUS_METERS = 500;
/** When a cluster of duplicates reaches this many linked reports, auto-escalate priority. */
const DUPLICATE_ESCALATION_THRESHOLD = 3;
/** Urgency order (lower index = higher priority) for duplicate-surge escalation. */
const URGENCY_ORDER: UrgencyTier[] = ['P1_EMERGENCY', 'P2_URGENT', 'P3_STANDARD', 'P4_INFRASTRUCTURE'];

const CLOSED_STATUSES: ComplaintStatus[] = ['CLOSED', 'UNFOUNDED_CLEARED'];

class GrievanceWorkflowStore {
  public citizens: Map<string, CitizenIdentity> = new Map();
  public complaints: Complaint[] = [];
  public clusters: MasterCluster[] = [];
  public crisisZones: CrisisZone[] = [];
  public auditLogs: AuditLogEntry[] = [];
  public esbOutbox: EsbOutboxEvent[] = [];
  public departments: DepartmentConnector[] = [
    {
      code: 'LGD',
      name: 'Local Government Division (DNCC / DSCC / LGED)',
      ministry: 'Ministry of LGRD & Cooperatives',
      esbTier: 1,
      webhookUrl: 'https://esb.lgd.gov.bd/webhooks/grievance',
      enabled: true,
      apaScore: 91.4,
      slaCompliancePct: 89.2,
      resolvedCount: 1420,
      breachedCount: 48,
    },
    {
      code: 'DHAKA_WASA',
      name: 'Dhaka Water Supply & Sewerage Authority (WASA)',
      ministry: 'Ministry of LGRD & Cooperatives',
      esbTier: 1,
      webhookUrl: 'https://esb.dhakawasa.org.bd/api/v1/tickets',
      enabled: true,
      apaScore: 86.8,
      slaCompliancePct: 84.5,
      resolvedCount: 894,
      breachedCount: 62,
    },
    {
      code: 'DPDC',
      name: 'Power Division (DPDC / DESCO)',
      ministry: 'Ministry of Power, Energy & Mineral Resources',
      esbTier: 1,
      webhookUrl: 'https://nocs-esb.dpdc.org.bd/grievance-hook',
      enabled: true,
      apaScore: 93.1,
      slaCompliancePct: 92.8,
      resolvedCount: 1105,
      breachedCount: 29,
    },
    {
      code: 'BRTA',
      name: 'Bangladesh Road Transport Authority (BRTA)',
      ministry: 'Ministry of Road Transport & Bridges',
      esbTier: 2,
      webhookUrl: 'https://rpa-bridge.brta.gov.bd/queue/intake',
      enabled: true,
      apaScore: 79.5,
      slaCompliancePct: 76.4,
      resolvedCount: 412,
      breachedCount: 74,
    },
    {
      code: 'POLICE_999',
      name: 'National Emergency 999 / Bangladesh Police',
      ministry: 'Ministry of Home Affairs',
      esbTier: 1,
      webhookUrl: 'https://cad.999.gov.bd/esb/p1-stream',
      enabled: true,
      apaScore: 96.2,
      slaCompliancePct: 95.6,
      resolvedCount: 2310,
      breachedCount: 19,
    },
    {
      code: 'HEALTH',
      name: 'Directorate General of Health Services (DGHS)',
      ministry: 'Ministry of Health & Family Welfare',
      esbTier: 2,
      webhookUrl: 'https://dghs-esb.mohfw.gov.bd/grievance',
      enabled: true,
      apaScore: 84.2,
      slaCompliancePct: 81.9,
      resolvedCount: 638,
      breachedCount: 51,
    },
  ];
  public aiConfig: AiRoutingConfig = {
    autoRouteThreshold: 0.85,
    groReviewThreshold: 0.6,
    geoDedupeRadiusMeters: 200,
    crisisSurgeMultiplier: 5.0,
  };

  private seqCounter = 1;
  private ticketCounter = 4820;

  constructor() {
    for (const c of CITIZEN_PROFILES) {
      this.citizens.set(c.citizenUctHash, { ...c });
    }
    this.seedInitialNationalData();
    this.backfillJurisdiction();
  }

  /** Tag any complaint missing (department, cityCorporation, zone, ward). */
  private backfillJurisdiction(): void {
    for (const c of this.complaints) {
      if (!c.cityCorporation) {
        const gis = resolveGisJurisdiction(c.lat, c.lng);
        c.cityCorporation = gis.cityCorporation;
        c.zone = gis.zone;
        c.ward = gis.ward;
      }
      if (!c.department) {
        c.department = resolveServiceDepartment(c.agencyCode, `${c.rawTextOriginal} ${c.titleSummary}`);
      }
    }
  }

  /**
   * Merge persisted complaint snapshots (loaded from PostgreSQL on boot) into the
   * in-memory set so grievances survive restarts/redeploys. DB rows win on id
   * collisions; demo seed complaints not present in the DB are kept. Idempotent.
   */
  public hydrateComplaints(persisted: Complaint[]): void {
    if (!persisted.length) return;
    const byId = new Map<string, Complaint>();
    for (const c of persisted) byId.set(c.id, c);
    for (const c of this.complaints) if (!byId.has(c.id)) byId.set(c.id, c);
    this.complaints = Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  private nextTrackingCode(prefix = 'DHK'): string {
    this.ticketCounter += 1;
    return `BD-2026-${prefix}-${String(this.ticketCounter).padStart(6, '0')}`;
  }

  private computeSlaDeadline(startedAt: Date, tier: UrgencyTier): Date {
    const hours = SLA_HOURS_BY_TIER[tier] ?? 168;
    return new Date(startedAt.getTime() + hours * 3600 * 1000);
  }

  private appendAuditLog(params: {
    complaintId: string;
    actorType: AuditLogEntry['actorType'];
    actorEkid?: string;
    actorRole?: UserRole | 'SYSTEM';
    actorIdentifier: string;
    eventType: string;
    fromStatus: ComplaintStatus | null;
    toStatus: ComplaintStatus | null;
    payload: Record<string, unknown>;
    createdAt?: string;
  }): AuditLogEntry {
    const prevHash =
      this.auditLogs.length > 0
        ? this.auditLogs[this.auditLogs.length - 1].entryHash
        : '0'.repeat(64);
    const createdAt = params.createdAt ?? new Date().toISOString();
    const eventId = crypto.randomUUID();
    const actorEkid = params.actorEkid ?? params.actorIdentifier;
    const actorRole = params.actorRole ?? 'SYSTEM';
    const raw = JSON.stringify({
      seq: this.seqCounter,
      eventId,
      prevHash,
      complaintId: params.complaintId,
      actorType: params.actorType,
      actorEkid,
      actorRole,
      actorIdentifier: params.actorIdentifier,
      eventType: params.eventType,
      fromStatus: params.fromStatus,
      toStatus: params.toStatus,
      payload: params.payload,
      createdAt,
    });
    const entryHash = crypto.createHash('sha256').update(raw).digest('hex');
    const entry: AuditLogEntry = {
      seqId: this.seqCounter++,
      eventId,
      complaintId: params.complaintId,
      actorType: params.actorType,
      actorEkid,
      actorRole,
      actorIdentifier: params.actorIdentifier,
      eventType: params.eventType,
      fromStatus: params.fromStatus,
      toStatus: params.toStatus,
      payload: params.payload,
      prevHash,
      entryHash,
      createdAt,
    };
    this.auditLogs.push(entry);
    return entry;
  }

  private emitEsbEvent(params: {
    complaintId: string;
    targetAgencyCode: string;
    integrationTier: 1 | 2 | 3;
    eventType: string;
    payload: Record<string, unknown>;
  }): void {
    const status =
      params.integrationTier === 1
        ? 'DELIVERED'
        : params.integrationTier === 2
          ? 'QUEUED_RPA'
          : 'PORTAL_SYNCED';
    this.esbOutbox.unshift({
      id: crypto.randomUUID(),
      complaintId: params.complaintId,
      targetAgencyCode: params.targetAgencyCode,
      integrationTier: params.integrationTier,
      eventType: params.eventType,
      payload: params.payload,
      deliveryStatus: status,
      createdAt: new Date().toISOString(),
    });
    if (this.esbOutbox.length > 80) {
      this.esbOutbox.length = 80;
    }
  }

  private upsertSpatialCluster(lat: number, lng: number, categoryCode: string): MasterCluster {
    const h3HexIndex = latLngToCell(lat, lng, 8);
    for (const cluster of this.clusters) {
      if (
        cluster.aiCategoryCode === categoryCode &&
        haversineDistanceMeters(lat, lng, cluster.centerLat, cluster.centerLng) <=
          this.aiConfig.geoDedupeRadiusMeters
      ) {
        cluster.linkedComplaintCount += 1;
        cluster.dynamicPriorityBoost = Math.min(3, Math.floor(cluster.linkedComplaintCount / 2));
        return cluster;
      }
    }

    const boundary = cellToBoundary(h3HexIndex).map(([bLat, bLng]) => [bLat, bLng] as [number, number]);
    const cluster: MasterCluster = {
      id: crypto.randomUUID(),
      h3HexIndex,
      aiCategoryCode: categoryCode,
      centerLat: lat,
      centerLng: lng,
      linkedComplaintCount: 1,
      dynamicPriorityBoost: 0,
      isMacroDisasterIncident: false,
      hexBoundary: boundary,
    };
    this.clusters.push(cluster);
    return cluster;
  }

  // -------------------------------------------------------------------------
  // Smart duplicate clustering — link a new report to an existing OPEN case in
  // the same ~500m area + category/agency (or high text similarity), bump the
  // parent's duplicateCount, and auto-escalate priority at the threshold.
  // -------------------------------------------------------------------------

  /** Follow the duplicate chain to the canonical (non-duplicate) parent complaint. */
  private canonicalComplaint(c: Complaint): Complaint {
    let current = c;
    const seen = new Set<string>();
    while (current.duplicateOfId && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = this.complaints.find((x) => x.id === current.duplicateOfId);
      if (!parent) break;
      current = parent;
    }
    return current;
  }

  /** Crude Jaccard token overlap for text similarity (0..1). */
  private textSimilarity(a: string, b: string): number {
    const tokenize = (s: string) =>
      new Set(
        s
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s]/gu, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 3),
      );
    const ta = tokenize(a);
    const tb = tokenize(b);
    if (ta.size === 0 || tb.size === 0) return 0;
    let inter = 0;
    for (const w of ta) if (tb.has(w)) inter += 1;
    return inter / (ta.size + tb.size - inter);
  }

  /** Find the canonical open complaint this new report duplicates, if any. */
  private detectDuplicateParent(candidate: Complaint, excludeIds: Set<string>): Complaint | null {
    // Scan oldest-first so the earliest report becomes the canonical parent.
    for (let i = this.complaints.length - 1; i >= 0; i -= 1) {
      const existing = this.complaints[i];
      if (excludeIds.has(existing.id)) continue;
      if (existing.id === candidate.id) continue;
      if (CLOSED_STATUSES.includes(existing.status)) continue;
      // Never collapse intentional compound siblings into one another.
      if (candidate.parentCaseId && existing.parentCaseId === candidate.parentCaseId) continue;

      const distance = haversineDistanceMeters(candidate.lat, candidate.lng, existing.lat, existing.lng);
      if (distance > DUPLICATE_RADIUS_METERS) continue;

      const sameCategory = existing.aiCategoryCode === candidate.aiCategoryCode;
      const sameAgency = existing.agencyCode === candidate.agencyCode;
      const textMatch = this.textSimilarity(existing.rawTextOriginal, candidate.rawTextOriginal) >= 0.45;
      if (sameCategory || sameAgency || textMatch) {
        return this.canonicalComplaint(existing);
      }
    }
    return null;
  }

  private linkDuplicateToParent(parent: Complaint, duplicate: Complaint): void {
    const now = new Date();
    parent.duplicateCount = (parent.duplicateCount ?? 0) + 1;
    parent.updatedAt = now.toISOString();

    this.appendAuditLog({
      complaintId: parent.id,
      actorType: 'AI_TRIAGE',
      actorEkid: 'duplicate-cluster-ai',
      actorRole: 'SYSTEM',
      actorIdentifier: 'duplicate-cluster-ai',
      eventType: 'DUPLICATE_REPORT_LINKED',
      fromStatus: null,
      toStatus: null,
      payload: {
        duplicateComplaintId: duplicate.id,
        duplicateTrackingCode: duplicate.trackingCode,
        duplicateCount: parent.duplicateCount,
        distanceMeters: Number(
          haversineDistanceMeters(parent.lat, parent.lng, duplicate.lat, duplicate.lng).toFixed(1),
        ),
      },
    });

    // Auto-escalate the parent's priority once enough duplicates accumulate.
    if (
      parent.duplicateCount >= DUPLICATE_ESCALATION_THRESHOLD &&
      !CLOSED_STATUSES.includes(parent.status)
    ) {
      const currentIdx = URGENCY_ORDER.indexOf(parent.urgencyTier);
      if (currentIdx > 0) {
        const prevTier = parent.urgencyTier;
        const higherTier = URGENCY_ORDER[currentIdx - 1];
        parent.urgencyTier = higherTier;
        parent.slaDeadlineAt = this.computeSlaDeadline(
          new Date(parent.slaStartedAt),
          higherTier,
        ).toISOString();
        this.appendAuditLog({
          complaintId: parent.id,
          actorType: 'AI_TRIAGE',
          actorEkid: 'duplicate-cluster-ai',
          actorRole: 'SYSTEM',
          actorIdentifier: 'duplicate-cluster-ai',
          eventType: 'DUPLICATE_SURGE_PRIORITY_ESCALATED',
          fromStatus: parent.status,
          toStatus: parent.status,
          payload: {
            fromTier: prevTier,
            toTier: higherTier,
            duplicateCount: parent.duplicateCount,
            threshold: DUPLICATE_ESCALATION_THRESHOLD,
          },
        });
      }
    }
  }

  /** Public read accessor used by AI-assist endpoints. */
  public getComplaintById(id: string): Complaint | undefined {
    return this.complaints.find((c) => c.id === id);
  }

  /**
   * Persist a Gemini photo-authenticity verdict onto a complaint, so every
   * receiving officer/ministry portal sees the same verification. Safe no-op
   * (returns undefined) if the complaint no longer exists — background jobs
   * must never throw.
   */
  public attachImageVerification(
    complaintId: string,
    verification: NonNullable<Complaint['imageVerification']>,
  ): Complaint | undefined {
    const c = this.complaints.find((x) => x.id === complaintId);
    if (!c) return undefined;
    c.imageVerification = verification;
    c.updatedAt = new Date().toISOString();
    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'AI_TRIAGE',
      actorEkid: 'image-verify-ai',
      actorRole: 'SYSTEM',
      actorIdentifier: 'image-verify-ai',
      eventType: 'AI_IMAGE_VERIFICATION_ATTACHED',
      fromStatus: null,
      toStatus: null,
      payload: {
        available: verification.available,
        isGenuineIssue: verification.isGenuineIssue,
        confidence: verification.confidence,
        engine: verification.engine,
      },
    });
    return c;
  }

  /** Persist a Gemini before/after verification verdict onto a resolution report. */
  public attachResolutionAiVerification(
    complaintId: string,
    verification: NonNullable<Complaint['resolutionReport']>['aiVerification'],
  ): Complaint {
    const c = this.findComplaintOrThrow(complaintId);
    if (!c.resolutionReport) {
      throw new Error('No resolution report exists for this complaint.');
    }
    c.resolutionReport.aiVerification = verification ?? null;
    c.updatedAt = new Date().toISOString();
    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'AI_TRIAGE',
      actorEkid: 'resolution-verify-ai',
      actorRole: 'SYSTEM',
      actorIdentifier: 'resolution-verify-ai',
      eventType: 'AI_RESOLUTION_VERIFICATION_ATTACHED',
      fromStatus: null,
      toStatus: null,
      payload: {
        available: verification?.available ?? false,
        verified: verification?.verified ?? false,
        confidence: verification?.confidence ?? 0,
        engine: verification?.engine ?? 'unavailable',
      },
    });
    return c;
  }

  public verifyAuditChain(): { valid: boolean; checkedCount: number; brokenAtSeqId: number | null } {
    let expectedPrev = '0'.repeat(64);
    for (const log of this.auditLogs) {
      if (log.prevHash !== expectedPrev) {
        return { valid: false, checkedCount: this.auditLogs.length, brokenAtSeqId: log.seqId };
      }
      const raw = JSON.stringify({
        seq: log.seqId,
        eventId: log.eventId,
        prevHash: log.prevHash,
        complaintId: log.complaintId,
        actorType: log.actorType,
        actorEkid: log.actorEkid,
        actorRole: log.actorRole,
        actorIdentifier: log.actorIdentifier,
        eventType: log.eventType,
        fromStatus: log.fromStatus,
        toStatus: log.toStatus,
        payload: log.payload,
        createdAt: log.createdAt,
      });
      const recomputed = crypto.createHash('sha256').update(raw).digest('hex');
      if (recomputed !== log.entryHash) {
        return { valid: false, checkedCount: this.auditLogs.length, brokenAtSeqId: log.seqId };
      }
      expectedPrev = log.entryHash;
    }
    return { valid: true, checkedCount: this.auditLogs.length, brokenAtSeqId: null };
  }

  public registerCitizenIdentity(profile: CitizenIdentity): void {
    this.citizens.set(profile.citizenUctHash, profile);
  }

  public logSystemLifecycleEvent(params: {
    actorEkid: string;
    actorRole: UserRole | 'SYSTEM';
    eventType: string;
    payload: Record<string, unknown>;
  }): AuditLogEntry {
    return this.appendAuditLog({
      complaintId: 'SYSTEM-AUTH-LEDGER',
      actorType: params.actorRole === 'SYSTEM_ADMIN' ? 'ADMIN' : 'CITIZEN',
      actorEkid: params.actorEkid,
      actorRole: params.actorRole,
      actorIdentifier: params.actorEkid,
      eventType: params.eventType,
      fromStatus: null,
      toStatus: null,
      payload: params.payload,
    });
  }

  public intakeFromTriage(params: {
    citizenUctHash: string;
    actorEkid?: string;
    isAnonymous: boolean;
    intakeChannel: IntakeChannel;
    rawText: string;
    voiceTranscript?: string;
    lat: number;
    lng: number;
    locationLabel?: string;
    evidenceUrls: string[];
    triage: AiTriageResult;
  }): { parentCaseId: string | null; createdTickets: Complaint[] } {
    const citizen = this.citizens.get(params.citizenUctHash) ?? CITIZEN_PROFILES[1];
    const gis = resolveGisJurisdiction(params.lat, params.lng);
    const parentCaseId = params.triage.subTickets.length > 1 ? crypto.randomUUID() : null;
    const now = new Date();
    const activeCrisis = this.findActiveCrisisForPoint(params.lat, params.lng);

    const createdTickets: Complaint[] = [];
    const createdIds = new Set<string>();

    for (const sub of params.triage.subTickets) {
      const id = crypto.randomUUID();
      const trackingCode = this.nextTrackingCode(gis.bbsGeoCode.slice(0, 4) === '3026' ? 'DHK' : 'BD');
      const cluster = this.upsertSpatialCluster(params.lat, params.lng, sub.categoryCode);
      const { resolvedSeat, fallbackNote } = resolveActiveDoptorSeat(sub.suggestedSeatId);

      let initialStatus: ComplaintStatus = 'ROUTED';
      let finalSeat = resolvedSeat;
      if (activeCrisis && (sub.urgencyTier === 'P3_STANDARD' || sub.urgencyTier === 'P4_INFRASTRUCTURE')) {
        initialStatus = 'DISASTER_SLA_SUSPENDED';
      } else if (activeCrisis && sub.urgencyTier === 'P1_EMERGENCY' && params.triage.lifeSafetyKeywordsDetected) {
        finalSeat = DOPTOR_SEATS.CMD_999_DISASTER_STREAM;
      }

      const deadline = this.computeSlaDeadline(now, sub.urgencyTier);
      const needsTriageReview = params.triage.confidence < this.aiConfig.autoRouteThreshold;

      const complaint: Complaint = {
        id,
        trackingCode,
        parentCaseId,
        masterClusterId: cluster.id,
        citizenUctHash: citizen.citizenUctHash,
        citizenMaskedLabel: params.isAnonymous
          ? `Whistleblower · ${citizen.citizenUctHash.slice(0, 8)}`
          : citizen.displayName,
        isAnonymous: params.isAnonymous,
        intakeChannel: params.intakeChannel,
        rawTextOriginal: params.rawText,
        titleSummary: sub.titleEn,
        detectedLanguage: params.triage.detectedLanguage,
        aiCategoryCode: sub.categoryCode,
        agencyCode: sub.agencyCode,
        aiConfidence: params.triage.confidence,
        triageReviewed: !needsTriageReview,
        urgencyTier: sub.urgencyTier,
        lat: params.lat,
        lng: params.lng,
        locationLabel: params.locationLabel || params.triage.extractedLocation || gis.nameEn,
        adminGeoCode: gis.bbsGeoCode,
        utilityPolygonCode: gis.jurisdictionCode,
        department: resolveServiceDepartment(sub.agencyCode, `${params.rawText} ${sub.titleEn}`),
        cityCorporation: gis.cityCorporation,
        zone: gis.zone,
        ward: gis.ward,
        h3HexIndex: cluster.h3HexIndex,
        assignedSeatId: finalSeat.doptorSeatId,
        assignedTriageOfficerId: null,
        assignedDeptOfficerId: null,
        assignedFieldAgentId: null,
        assignedOfficeId: finalSeat.doptorOfficeId,
        assignedRoleLevel: finalSeat.roleLevel,
        vacantFallbackNote: fallbackNote,
        transferCount: 0,
        isArbitrationLocked: false,
        arbitrationReason: null,
        crisisZoneId: activeCrisis?.id ?? null,
        holdReasonCode: null,
        holdReferenceId: null,
        holdRequestedBySeatId: null,
        holdApprovedBySeatId: null,
        cabinetDirective: null,
        slaStartedAt: now.toISOString(),
        slaDeadlineAt: deadline.toISOString(),
        slaPausedAt: initialStatus === 'DISASTER_SLA_SUSPENDED' ? now.toISOString() : null,
        slaWarning80Sent: false,
        citizenVerifyDeadlineAt: null,
        escalationLevel: 0,
        apaPenaltyCount: 0,
        status: initialStatus,
        fieldStatus: 'ASSIGNED',
        voiceTranscript: params.voiceTranscript ?? null,
        evidenceMediaUrls: params.evidenceUrls,
        resolutionReport: null,
        duplicateCount: 0,
        duplicateOfId: null,
        imageVerification: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };

      // Feature: smart duplicate clustering — link to an existing nearby open case.
      const duplicateParent = this.detectDuplicateParent(complaint, createdIds);
      if (duplicateParent) {
        complaint.duplicateOfId = duplicateParent.id;
      }

      this.complaints.unshift(complaint);
      createdTickets.push(complaint);
      createdIds.add(complaint.id);

      if (duplicateParent) {
        this.linkDuplicateToParent(duplicateParent, complaint);
      }

      this.appendAuditLog({
        complaintId: complaint.id,
        actorType: 'AI_TRIAGE',
        actorEkid: params.actorEkid ?? 'gemini-4-hydrogen-triage',
        actorRole: 'CITIZEN',
        actorIdentifier: 'gemini-4-hydrogen-triage',
        eventType: 'TICKET_TRIAGED_AND_ROUTED',
        fromStatus: 'SUBMITTED',
        toStatus: complaint.status,
        payload: {
          trackingCode: complaint.trackingCode,
          parentCaseId,
          masterClusterId: cluster.id,
          h3HexIndex: cluster.h3HexIndex,
          assignedSeatId: finalSeat.doptorSeatId,
          aiConfidence: params.triage.confidence,
          vacantFallbackNote: fallbackNote,
        },
      });

      this.emitEsbEvent({
        complaintId: complaint.id,
        targetAgencyCode: sub.agencyCode,
        integrationTier: finalSeat.esbIntegrationTier,
        eventType:
          activeCrisis && sub.urgencyTier === 'P1_EMERGENCY'
            ? 'CRISIS_P1_EMERGENCY_STREAM'
            : 'TICKET_ROUTED',
        payload: {
          trackingCode: complaint.trackingCode,
          doptorSeatId: finalSeat.doptorSeatId,
          h3HexIndex: cluster.h3HexIndex,
        },
      });
    }

    return { parentCaseId, createdTickets };
  }

  public triageReviewAndRoute(params: {
    complaintId: string;
    actor: AuthUser;
    targetSeatId: string;
    urgencyTier?: UrgencyTier;
    agencyCode?: string;
    splitSecondAgencyCode?: string;
    splitSecondSeatId?: string;
    splitSecondTitle?: string;
  }): { primary: Complaint; childTicket: Complaint | null } {
    const c = this.findComplaintOrThrow(params.complaintId);
    const prev = c.status;
    const { resolvedSeat, fallbackNote } = resolveActiveDoptorSeat(params.targetSeatId);

    c.assignedSeatId = resolvedSeat.doptorSeatId;
    c.assignedOfficeId = resolvedSeat.doptorOfficeId;
    c.assignedRoleLevel = resolvedSeat.roleLevel;
    c.vacantFallbackNote = fallbackNote;
    if (params.urgencyTier) {
      c.urgencyTier = params.urgencyTier;
      c.slaDeadlineAt = this.computeSlaDeadline(new Date(c.slaStartedAt), params.urgencyTier).toISOString();
    }
    if (params.agencyCode) {
      c.agencyCode = params.agencyCode;
    }
    c.triageReviewed = true;
    c.status = 'ROUTED';
    c.updatedAt = new Date().toISOString();

    let childTicket: Complaint | null = null;
    if (params.splitSecondAgencyCode && params.splitSecondSeatId) {
      const parentId = c.parentCaseId ?? crypto.randomUUID();
      c.parentCaseId = parentId;
      const splitSeat = resolveActiveDoptorSeat(params.splitSecondSeatId);
      const now = new Date();
      childTicket = {
        ...c,
        id: crypto.randomUUID(),
        trackingCode: this.nextTrackingCode('DHK'),
        parentCaseId: parentId,
        titleSummary:
          params.splitSecondTitle?.trim() || `${params.splitSecondAgencyCode} compound sub-task for ${c.locationLabel}`,
        agencyCode: params.splitSecondAgencyCode,
        assignedSeatId: splitSeat.resolvedSeat.doptorSeatId,
        assignedOfficeId: splitSeat.resolvedSeat.doptorOfficeId,
        assignedRoleLevel: splitSeat.resolvedSeat.roleLevel,
        vacantFallbackNote: splitSeat.fallbackNote,
        triageReviewed: true,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
      this.complaints.unshift(childTicket);
    }

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.actor.doptorSeatId ?? params.actor.ekid,
      eventType: childTicket ? 'TRIAGE_REVIEW_AND_COMPOUND_SPLIT' : 'TRIAGE_CONFIDENCE_VERIFIED',
      fromStatus: prev,
      toStatus: c.status,
      payload: {
        assignedSeatId: c.assignedSeatId,
        agencyCode: c.agencyCode,
        spawnedChildTrackingCode: childTicket?.trackingCode ?? null,
      },
    });

    return { primary: c, childTicket };
  }

  public assignToFieldWorker(params: {
    complaintId: string;
    actor: AuthUser;
    fieldSeatId: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    const prev = c.status;
    const { resolvedSeat, fallbackNote } = resolveActiveDoptorSeat(params.fieldSeatId);
    c.assignedSeatId = resolvedSeat.doptorSeatId;
    c.assignedOfficeId = resolvedSeat.doptorOfficeId;
    c.assignedRoleLevel = resolvedSeat.roleLevel;
    c.vacantFallbackNote = fallbackNote;
    c.status = 'IN_PROGRESS';
    c.updatedAt = new Date().toISOString();

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.actor.doptorSeatId ?? params.actor.ekid,
      eventType: 'ASSIGNED_TO_FIELD_WORKER',
      fromStatus: prev,
      toStatus: 'IN_PROGRESS',
      payload: { assignedSeatId: c.assignedSeatId },
    });
    return c;
  }

  public startWork(complaintId: string, actor: AuthUser): Complaint {
    const c = this.findComplaintOrThrow(complaintId);
    const prev = c.status;
    c.status = 'IN_PROGRESS';
    c.fieldStatus = 'ON_SITE_WORKING';
    c.updatedAt = new Date().toISOString();
    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: actor.ekid,
      actorRole: actor.role,
      actorIdentifier: actor.doptorSeatId ?? actor.ekid,
      eventType: 'FIELD_EXECUTION_STARTED',
      fromStatus: prev,
      toStatus: 'IN_PROGRESS',
      payload: { seatId: actor.doptorSeatId, fieldStatus: 'ON_SITE_WORKING' },
    });
    return c;
  }

  public updateFieldProgress(params: {
    complaintId: string;
    actor: AuthUser;
    fieldStatus: FieldProgressStatus;
    note?: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    const prev = c.status;
    c.fieldStatus = params.fieldStatus;
    if (params.fieldStatus === 'EN_ROUTE' || params.fieldStatus === 'ON_SITE_WORKING') {
      c.status = 'IN_PROGRESS';
    }
    c.updatedAt = new Date().toISOString();
    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.actor.doptorSeatId ?? params.actor.ekid,
      eventType: `FIELD_STATUS_${params.fieldStatus}`,
      fromStatus: prev,
      toStatus: c.status,
      payload: {
        fieldStatus: params.fieldStatus,
        note: params.note ?? null,
        seatId: params.actor.doptorSeatId,
      },
    });
    return c;
  }

  public transferComplaint(params: {
    complaintId: string;
    actor: AuthUser;
    fromSeatId: string;
    toSeatId: string;
    rationale: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);

    if (c.isArbitrationLocked) {
      throw new Error('Ticket is ARBITRATION_LOCKED. Transfers are permanently disabled.');
    }

    const now = Date.now();
    const startMs = new Date(c.slaStartedAt).getTime();
    const endMs = new Date(c.slaDeadlineAt).getTime();
    const elapsedFraction = (now - startMs) / Math.max(1, endMs - startMs);

    if (elapsedFraction > 0.15) {
      throw new Error(
        `Transfer window expired: ${(elapsedFraction * 100).toFixed(1)}% of SLA elapsed (limit is first 15%).`
      );
    }

    if (c.urgencyTier === 'P1_EMERGENCY' && c.status === 'ROUTED') {
      throw new Error(
        'P1 Accept-First, Dispute-Later Rule: Primary office must begin hazard mitigation before requesting transfer.'
      );
    }

    const prevStatus = c.status;
    c.transferCount += 1;
    c.updatedAt = new Date().toISOString();

    if (c.transferCount >= 2) {
      const arbitrator = DOPTOR_SEATS.TRIAGE_OFF_GRS;
      c.status = 'ARBITRATION_LOCKED';
      c.isArbitrationLocked = true;
      c.arbitrationReason = `2-hop transfer cap reached (${params.rationale})`;
      c.assignedSeatId = arbitrator.doptorSeatId;
      c.assignedOfficeId = arbitrator.doptorOfficeId;
      c.assignedRoleLevel = arbitrator.roleLevel;

      this.appendAuditLog({
        complaintId: c.id,
        actorType: 'DOPTOR_SEAT',
        actorEkid: params.actor.ekid,
        actorRole: params.actor.role,
        actorIdentifier: params.fromSeatId,
        eventType: 'ARBITRATION_LOCKED_2_HOPS',
        fromStatus: prevStatus,
        toStatus: 'ARBITRATION_LOCKED',
        payload: {
          transferCount: c.transferCount,
          arbitratorSeatId: arbitrator.doptorSeatId,
          rationale: params.rationale,
        },
      });
      return c;
    }

    const { resolvedSeat, fallbackNote } = resolveActiveDoptorSeat(params.toSeatId);
    c.status = 'TRANSFERRED';
    c.assignedSeatId = resolvedSeat.doptorSeatId;
    c.assignedOfficeId = resolvedSeat.doptorOfficeId;
    c.assignedRoleLevel = resolvedSeat.roleLevel;
    c.vacantFallbackNote = fallbackNote;

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.fromSeatId,
      eventType: 'TICKET_TRANSFERRED',
      fromStatus: prevStatus,
      toStatus: 'TRANSFERRED',
      payload: {
        fromSeatId: params.fromSeatId,
        toSeatId: resolvedSeat.doptorSeatId,
        transferCount: c.transferCount,
        rationale: params.rationale,
      },
    });

    return c;
  }

  public resolveArbitration(params: {
    complaintId: string;
    actor: AuthUser;
    bindingSeatId: string;
    markUnfounded?: boolean;
    decisionNote: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    const prev = c.status;
    const arbitratorSeatId = params.actor.doptorSeatId ?? resolveArbitratorSeat(c.adminGeoCode, true).doptorSeatId;

    if (params.markUnfounded) {
      c.status = 'UNFOUNDED_CLEARED';
      c.arbitrationReason = params.decisionNote;
      c.updatedAt = new Date().toISOString();
      const citizen = this.citizens.get(c.citizenUctHash);
      if (citizen) {
        citizen.falseStrikeCount += 1;
        citizen.credibilityScore = Math.max(0, citizen.credibilityScore - 35);
        citizen.requiresPreModeration = citizen.falseStrikeCount >= 3;
      }
      this.appendAuditLog({
        complaintId: c.id,
        actorType: 'ARBITRATOR',
        actorEkid: params.actor.ekid,
        actorRole: params.actor.role,
        actorIdentifier: arbitratorSeatId,
        eventType: 'CLEARED_AS_UNFOUNDED',
        fromStatus: prev,
        toStatus: 'UNFOUNDED_CLEARED',
        payload: { decisionNote: params.decisionNote, zeroOfficerPenalty: true },
      });
      return c;
    }

    const { resolvedSeat } = resolveActiveDoptorSeat(params.bindingSeatId);
    c.status = 'IN_PROGRESS';
    c.assignedSeatId = resolvedSeat.doptorSeatId;
    c.assignedOfficeId = resolvedSeat.doptorOfficeId;
    c.assignedRoleLevel = resolvedSeat.roleLevel;
    c.arbitrationReason = `Binding Arbitration by ${arbitratorSeatId}: ${params.decisionNote}`;
    c.updatedAt = new Date().toISOString();

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'ARBITRATOR',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: arbitratorSeatId,
      eventType: 'BINDING_ARBITRATION_ISSUED',
      fromStatus: prev,
      toStatus: 'IN_PROGRESS',
      payload: { bindingSeatId: resolvedSeat.doptorSeatId, decisionNote: params.decisionNote },
    });
    return c;
  }

  public requestProcurementHold(params: {
    complaintId: string;
    actor: AuthUser;
    holdReasonCode: HoldReasonCode;
    holdReferenceId: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    if (!/^(eGP|DNothi)-[A-Za-z0-9-]+$/i.test(params.holdReferenceId.trim())) {
      throw new Error('Invalid e-GP Tender ID or D-Nothi Reference format (expected eGP-... or DNothi-...).');
    }
    const prev = c.status;
    c.holdReasonCode = params.holdReasonCode;
    c.holdReferenceId = params.holdReferenceId.trim();
    c.holdRequestedBySeatId = params.actor.doptorSeatId ?? 'EXEC_ENG_WASA_MODS4';
    c.updatedAt = new Date().toISOString();

    if (params.actor.role === 'DEPT_HEAD' || params.actor.role === 'CABINET') {
      c.status = 'ON_HOLD_PROCUREMENT';
      c.holdApprovedBySeatId = params.actor.doptorSeatId ?? 'DEPT_HEAD_LGD';
      c.slaPausedAt = c.updatedAt;
    } else {
      c.status = 'HOLD_REQUESTED';
      c.holdApprovedBySeatId = null;
    }

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: c.holdRequestedBySeatId,
      eventType:
        c.status === 'ON_HOLD_PROCUREMENT' ? 'PROCUREMENT_HOLD_PLACED' : 'PROCUREMENT_HOLD_REQUESTED',
      fromStatus: prev,
      toStatus: c.status,
      payload: {
        holdReasonCode: params.holdReasonCode,
        holdReferenceId: c.holdReferenceId,
      },
    });
    return c;
  }

  public decideProcurementHold(params: {
    complaintId: string;
    actor: AuthUser;
    approve: boolean;
    note?: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    if (c.status !== 'HOLD_REQUESTED') {
      throw new Error('Ticket does not have a pending procurement hold request.');
    }
    const prev = c.status;
    const now = new Date().toISOString();
    c.updatedAt = now;

    if (params.approve) {
      c.status = 'ON_HOLD_PROCUREMENT';
      c.holdApprovedBySeatId = params.actor.doptorSeatId ?? 'DEPT_HEAD_LGD';
      c.slaPausedAt = now;
    } else {
      c.status = 'IN_PROGRESS';
      c.holdReasonCode = null;
      c.holdReferenceId = null;
      c.holdApprovedBySeatId = null;
      c.slaPausedAt = null;
    }

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.actor.doptorSeatId ?? params.actor.ekid,
      eventType: params.approve ? 'PROCUREMENT_HOLD_APPROVED' : 'PROCUREMENT_HOLD_REJECTED',
      fromStatus: prev,
      toStatus: c.status,
      payload: { note: params.note ?? '' },
    });
    return c;
  }

  public submitResolutionReport(params: {
    complaintId: string;
    actor: AuthUser;
    supervisorSignedBySeatId: string;
    afterPhotoUrl: string;
    afterLat: number;
    afterLng: number;
    workSummary: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    const distance = haversineDistanceMeters(c.lat, c.lng, params.afterLat, params.afterLng);
    if (distance > 100) {
      throw new Error(
        `GPS Verification Failed: After-photo coordinates are ${distance.toFixed(1)}m away from complaint site (Two-Key rule requires <= 100.0m).`
      );
    }

    const prev = c.status;
    const now = new Date();
    const verifyDeadline = new Date(now.getTime() + 72 * 3600 * 1000);
    const submitterSeat = params.actor.doptorSeatId ?? 'FIELD_WASA_MIRPUR';

    c.status = 'PENDING_CITIZEN_VERIFY';
    c.citizenVerifyDeadlineAt = verifyDeadline.toISOString();
    c.updatedAt = now.toISOString();
    c.resolutionReport = {
      id: crypto.randomUUID(),
      complaintId: c.id,
      submittedBySeatId: submitterSeat,
      supervisorSignedBySeatId: params.supervisorSignedBySeatId,
      afterPhotoUrl: params.afterPhotoUrl,
      afterLat: params.afterLat,
      afterLng: params.afterLng,
      gpsDistanceMeters: Number(distance.toFixed(2)),
      workSummary: params.workSummary,
      citizenVerdict: null,
      citizenRejectionReason: null,
      citizenRejectionPhotoUrl: null,
      officerRebuttalNote: null,
      officerRebuttalUrl: null,
      rebuttalDeadlineAt: null,
      createdAt: now.toISOString(),
      verifiedAt: null,
    };

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: submitterSeat,
      eventType: 'RESOLUTION_SUBMITTED_TWO_KEY_PENDING',
      fromStatus: prev,
      toStatus: 'PENDING_CITIZEN_VERIFY',
      payload: {
        gpsDistanceMeters: c.resolutionReport.gpsDistanceMeters,
        supervisorSignedBySeatId: params.supervisorSignedBySeatId,
        citizenVerifyDeadlineAt: c.citizenVerifyDeadlineAt,
      },
    });
    return c;
  }

  public submitCitizenVerification(params: {
    complaintId: string;
    actor: AuthUser;
    verdict: 'ACCEPTED' | 'REJECTED_WITH_EVIDENCE';
    rejectionReason?: string;
    rejectionPhotoUrl?: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    if (c.status !== 'PENDING_CITIZEN_VERIFY' || !c.resolutionReport) {
      throw new Error('Ticket is not awaiting Two-Key citizen verification.');
    }

    const now = new Date();
    const prev = c.status;

    if (params.verdict === 'ACCEPTED') {
      c.status = 'CLOSED';
      c.resolutionReport.citizenVerdict = 'ACCEPTED';
      c.resolutionReport.verifiedAt = now.toISOString();
      c.updatedAt = now.toISOString();

      this.appendAuditLog({
        complaintId: c.id,
        actorType: 'CITIZEN',
        actorEkid: params.actor.ekid,
        actorRole: params.actor.role,
        actorIdentifier: params.actor.ekid,
        eventType: 'TWO_KEY_CITIZEN_ACCEPTED_CLOSED',
        fromStatus: prev,
        toStatus: 'CLOSED',
        payload: { verdict: 'ACCEPTED' },
      });
      return c;
    }

    // Citizen Rejected -> Auto-reopen, escalate to Dept Officer / Dept Head, open 48h Right of Reply
    const escalatedSeat = getNextEscalationSeat(c.assignedSeatId);
    c.status = 'IN_PROGRESS';
    c.escalationLevel += 1;
    c.assignedSeatId = escalatedSeat.doptorSeatId;
    c.assignedOfficeId = escalatedSeat.doptorOfficeId;
    c.assignedRoleLevel = escalatedSeat.roleLevel;
    c.resolutionReport.citizenVerdict = 'REJECTED_WITH_EVIDENCE';
    c.resolutionReport.citizenRejectionReason = params.rejectionReason || 'Issue persists on site';
    c.resolutionReport.citizenRejectionPhotoUrl = params.rejectionPhotoUrl || null;
    c.resolutionReport.rebuttalDeadlineAt = new Date(now.getTime() + 48 * 3600 * 1000).toISOString();
    c.resolutionReport.verifiedAt = now.toISOString();
    c.updatedAt = now.toISOString();

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'CITIZEN',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.actor.ekid,
      eventType: 'TWO_KEY_CITIZEN_REJECTED_ESCALATED',
      fromStatus: prev,
      toStatus: 'IN_PROGRESS',
      payload: {
        rejectionReason: c.resolutionReport.citizenRejectionReason,
        escalatedToSeatId: escalatedSeat.doptorSeatId,
        rebuttalDeadlineAt: c.resolutionReport.rebuttalDeadlineAt,
      },
    });
    return c;
  }

  public submitOfficerRebuttal(params: {
    complaintId: string;
    actor: AuthUser;
    rebuttalNote: string;
    rebuttalUrl?: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    const prev = c.status;
    c.status = 'CONTESTED_BY_OFFICER';
    if (c.resolutionReport) {
      c.resolutionReport.officerRebuttalNote = params.rebuttalNote;
      c.resolutionReport.officerRebuttalUrl = params.rebuttalUrl ?? null;
    }
    c.updatedAt = new Date().toISOString();

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.actor.doptorSeatId ?? params.actor.ekid,
      eventType: 'OFFICER_RIGHT_OF_REPLY_SUBMITTED',
      fromStatus: prev,
      toStatus: 'CONTESTED_BY_OFFICER',
      payload: { rebuttalNote: params.rebuttalNote },
    });
    return c;
  }

  public adjudicateRebuttal(params: {
    complaintId: string;
    actor: AuthUser;
    upholdOfficer: boolean;
    note: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    if (c.status !== 'CONTESTED_BY_OFFICER') {
      throw new Error('Ticket is not currently contested by officer.');
    }
    const prev = c.status;
    c.status = params.upholdOfficer ? 'UNFOUNDED_CLEARED' : 'IN_PROGRESS';
    c.arbitrationReason = params.note;
    c.updatedAt = new Date().toISOString();

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.actor.doptorSeatId ?? params.actor.ekid,
      eventType: params.upholdOfficer ? 'REBUTTAL_UPHELD_CLEARED' : 'REBUTTAL_OVERRULED_REWORK',
      fromStatus: prev,
      toStatus: c.status,
      payload: { note: params.note },
    });
    return c;
  }

  public issueCabinetDirective(params: {
    complaintId: string;
    actor: AuthUser;
    directive: string;
    targetSeatId?: string;
  }): Complaint {
    const c = this.findComplaintOrThrow(params.complaintId);
    const prev = c.status;
    c.cabinetDirective = params.directive;
    if (params.targetSeatId) {
      const { resolvedSeat } = resolveActiveDoptorSeat(params.targetSeatId);
      c.assignedSeatId = resolvedSeat.doptorSeatId;
      c.assignedOfficeId = resolvedSeat.doptorOfficeId;
      c.assignedRoleLevel = resolvedSeat.roleLevel;
    }
    c.status = 'IN_PROGRESS';
    c.slaDeadlineAt = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
    c.updatedAt = new Date().toISOString();

    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'DOPTOR_SEAT',
      actorEkid: params.actor.ekid,
      actorRole: params.actor.role,
      actorIdentifier: params.actor.doptorSeatId ?? params.actor.ekid,
      eventType: 'CABINET_BINDING_DIRECTIVE_ISSUED',
      fromStatus: prev,
      toStatus: c.status,
      payload: { directive: params.directive, assignedSeatId: c.assignedSeatId },
    });
    return c;
  }

  public updateSeatAssignment(params: {
    seatId: string;
    actor: AuthUser;
    isVacant: boolean;
    incumbentOfficerName: string | null;
  }): DoptorSeat {
    const seat = DOPTOR_SEATS[params.seatId];
    if (!seat) {
      throw new Error(`Doptor seat ${params.seatId} not found.`);
    }
    seat.isVacant = params.isVacant;
    seat.incumbentOfficerName = params.isVacant ? null : params.incumbentOfficerName;
    seat.incumbentOfficerId = params.isVacant ? null : `OFF-REASSIGN-${Date.now().toString().slice(-4)}`;

    const targetComplaint = this.complaints[0];
    if (targetComplaint) {
      this.appendAuditLog({
        complaintId: targetComplaint.id,
        actorType: 'ADMIN',
        actorEkid: params.actor.ekid,
        actorRole: params.actor.role,
        actorIdentifier: params.actor.ekid,
        eventType: 'DOPTOR_SEAT_UPDATED',
        fromStatus: targetComplaint.status,
        toStatus: targetComplaint.status,
        payload: { seatId: params.seatId, isVacant: seat.isVacant, incumbent: seat.incumbentOfficerName },
      });
    }
    return seat;
  }

  public updateDepartmentConnector(params: {
    code: string;
    actor: AuthUser;
    enabled?: boolean;
    esbTier?: 1 | 2 | 3;
    webhookUrl?: string;
  }): DepartmentConnector {
    const dept = this.departments.find((d) => d.code === params.code);
    if (!dept) throw new Error(`Department ${params.code} not found.`);
    if (typeof params.enabled === 'boolean') dept.enabled = params.enabled;
    if (params.esbTier) dept.esbTier = params.esbTier;
    if (params.webhookUrl) dept.webhookUrl = params.webhookUrl;

    const targetComplaint = this.complaints[0];
    if (targetComplaint) {
      this.appendAuditLog({
        complaintId: targetComplaint.id,
        actorType: 'ADMIN',
        actorEkid: params.actor.ekid,
        actorRole: params.actor.role,
        actorIdentifier: params.actor.ekid,
        eventType: 'ESB_CONNECTOR_CONFIG_UPDATED',
        fromStatus: targetComplaint.status,
        toStatus: targetComplaint.status,
        payload: { code: dept.code, enabled: dept.enabled, esbTier: dept.esbTier },
      });
    }
    return dept;
  }

  public updateAiConfig(params: Partial<AiRoutingConfig> & { actor: AuthUser }): AiRoutingConfig {
    if (typeof params.autoRouteThreshold === 'number') {
      this.aiConfig.autoRouteThreshold = Math.min(0.99, Math.max(0.6, params.autoRouteThreshold));
    }
    if (typeof params.groReviewThreshold === 'number') {
      this.aiConfig.groReviewThreshold = Math.min(0.84, Math.max(0.3, params.groReviewThreshold));
    }
    if (typeof params.geoDedupeRadiusMeters === 'number') {
      this.aiConfig.geoDedupeRadiusMeters = Math.min(1000, Math.max(50, params.geoDedupeRadiusMeters));
    }
    if (typeof params.crisisSurgeMultiplier === 'number') {
      this.aiConfig.crisisSurgeMultiplier = Math.min(20, Math.max(2, params.crisisSurgeMultiplier));
    }
    return this.aiConfig;
  }

  public runSlaEscalationSweep(): { warningsIssued: number; escalatedCount: number } {
    const now = Date.now();
    let warningsIssued = 0;
    let escalatedCount = 0;

    for (const c of this.complaints) {
      if (
        c.status === 'CLOSED' ||
        c.status === 'UNFOUNDED_CLEARED' ||
        c.status === 'ON_HOLD_PROCUREMENT' ||
        c.status === 'DISASTER_SLA_SUSPENDED' ||
        c.status === 'PENDING_CITIZEN_VERIFY'
      ) {
        continue;
      }

      const start = new Date(c.slaStartedAt).getTime();
      const deadline = new Date(c.slaDeadlineAt).getTime();
      const total = Math.max(1, deadline - start);
      const elapsedRatio = (now - start) / total;

      if (elapsedRatio >= 0.8 && !c.slaWarning80Sent) {
        c.slaWarning80Sent = true;
        warningsIssued += 1;
        this.appendAuditLog({
          complaintId: c.id,
          actorType: 'SLA_WORKER',
          actorEkid: 'sla-escalation-daemon',
          actorRole: 'SYSTEM',
          actorIdentifier: 'sla-escalation-daemon',
          eventType: 'SLA_WARNING_80_PERCENT',
          fromStatus: c.status,
          toStatus: c.status,
          payload: { elapsedPercent: Math.round(elapsedRatio * 100), currentSeatId: c.assignedSeatId },
        });
      }

      if (now > deadline) {
        const nextSeat = getNextEscalationSeat(c.assignedSeatId);
        if (nextSeat.doptorSeatId !== c.assignedSeatId || c.escalationLevel < 3) {
          const prevSeat = c.assignedSeatId;
          const prevStatus = c.status;
          c.assignedSeatId = nextSeat.doptorSeatId;
          c.assignedOfficeId = nextSeat.doptorOfficeId;
          c.assignedRoleLevel = nextSeat.roleLevel;
          c.escalationLevel += 1;
          c.apaPenaltyCount += 1;
          if (nextSeat.roleLevel === 'MINISTRY_SECRETARY_CABINET' || c.escalationLevel >= 3) {
            c.status = 'ESCALATED_TO_CABINET';
          }
          c.slaDeadlineAt = new Date(now + 24 * 3600 * 1000).toISOString();
          c.updatedAt = new Date(now).toISOString();
          escalatedCount += 1;

          this.appendAuditLog({
            complaintId: c.id,
            actorType: 'SLA_WORKER',
            actorEkid: 'sla-escalation-daemon',
            actorRole: 'SYSTEM',
            actorIdentifier: 'sla-escalation-daemon',
            eventType: 'SLA_BREACHED_APA_ESCALATION',
            fromStatus: prevStatus,
            toStatus: c.status,
            payload: {
              fromSeatId: prevSeat,
              toSeatId: nextSeat.doptorSeatId,
              escalationLevel: c.escalationLevel,
              apaPenaltyRecorded: true,
            },
          });
        }
      }
    }

    return { warningsIssued, escalatedCount };
  }

  public forceSimulateSlaBreach(complaintId: string, actor: AuthUser): Complaint {
    const c = this.findComplaintOrThrow(complaintId);
    c.slaDeadlineAt = new Date(Date.now() - 60000).toISOString();
    this.runSlaEscalationSweep();
    this.appendAuditLog({
      complaintId: c.id,
      actorType: 'SLA_WORKER',
      actorEkid: actor.ekid,
      actorRole: actor.role,
      actorIdentifier: actor.doptorSeatId ?? actor.ekid,
      eventType: 'SLA_BREACH_SIMULATION_TRIGGERED',
      fromStatus: c.status,
      toStatus: c.status,
      payload: { escalatedSeatId: c.assignedSeatId, escalationLevel: c.escalationLevel },
    });
    return c;
  }

  public toggleCrisisMode(params: { zoneId: string; activate: boolean; actor: AuthUser }): CrisisZone {
    const zone = this.crisisZones.find((z) => z.id === params.zoneId);
    if (!zone) {
      throw new Error('Crisis zone not found.');
    }
    const now = new Date().toISOString();
    const seatId = params.actor.doptorSeatId ?? 'HIGH_AUTH_CABINET';
    zone.isActive = params.activate;
    if (params.activate) {
      zone.activatedAt = now;
      zone.deactivatedAt = null;
      for (const c of this.complaints) {
        const dist = haversineDistanceMeters(c.lat, c.lng, zone.centerLat, zone.centerLng);
        if (dist <= zone.radiusMeters) {
          c.crisisZoneId = zone.id;
          if (
            (c.urgencyTier === 'P3_STANDARD' || c.urgencyTier === 'P4_INFRASTRUCTURE') &&
            c.status !== 'CLOSED' &&
            c.status !== 'UNFOUNDED_CLEARED'
          ) {
            const prev = c.status;
            c.status = 'DISASTER_SLA_SUSPENDED';
            c.slaPausedAt = now;
            this.appendAuditLog({
              complaintId: c.id,
              actorType: 'CRISIS_ENGINE',
              actorEkid: params.actor.ekid,
              actorRole: params.actor.role,
              actorIdentifier: seatId,
              eventType: 'DISASTER_P3_P4_SLA_SUSPENDED',
              fromStatus: prev,
              toStatus: 'DISASTER_SLA_SUSPENDED',
              payload: { zoneCode: zone.zoneCode },
            });
          }
        }
      }
    } else {
      zone.deactivatedAt = now;
      for (const c of this.complaints) {
        if (c.crisisZoneId === zone.id && c.status === 'DISASTER_SLA_SUSPENDED') {
          c.status = 'IN_PROGRESS';
          c.slaPausedAt = null;
          this.appendAuditLog({
            complaintId: c.id,
            actorType: 'CRISIS_ENGINE',
            actorEkid: params.actor.ekid,
            actorRole: params.actor.role,
            actorIdentifier: seatId,
            eventType: 'DISASTER_SLA_RESUMED',
            fromStatus: 'DISASTER_SLA_SUSPENDED',
            toStatus: 'IN_PROGRESS',
            payload: { zoneCode: zone.zoneCode },
          });
        }
      }
    }
    return zone;
  }

  private findActiveCrisisForPoint(lat: number, lng: number): CrisisZone | null {
    for (const z of this.crisisZones) {
      if (z.isActive && haversineDistanceMeters(lat, lng, z.centerLat, z.centerLng) <= z.radiusMeters) {
        return z;
      }
    }
    return null;
  }

  private findComplaintOrThrow(id: string): Complaint {
    const found = this.complaints.find((c) => c.id === id);
    if (!found) {
      throw new Error(`Complaint ${id} not found.`);
    }
    return found;
  }

  private seedInitialNationalData(): void {
    const now = Date.now();
    const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();
    const hoursFromNow = (h: number) => new Date(now + h * 3600 * 1000).toISOString();

    this.crisisZones.push({
      id: 'crisis-mirpur-flood-2026',
      zoneCode: 'MODMR-DHK-NORTH-MONSOON',
      titleEn: 'Dhaka North Monsoon Surge & Drainage Emergency Zone',
      titleBn: 'ঢাকা উত্তর মৌসুমি জলবদ্ধতা ও জরুরি দুর্যোগ এলাকা',
      declaredBySeatId: 'HIGH_AUTH_CABINET',
      surgeMultiplier: 5.8,
      isActive: false,
      centerLat: 23.8069,
      centerLng: 90.3687,
      radiusMeters: 4200,
      polygonCoords: [
        [23.83, 90.345],
        [23.83, 90.395],
        [23.78, 90.395],
        [23.78, 90.345],
      ],
      activatedAt: hoursAgo(2),
      deactivatedAt: hoursAgo(1),
    });

    // 1. Compound Parent Case (Mirpur-10): WASA Field Work (Kamrul Hasan) + DNCC Road
    const compoundParentId = '11111111-1111-4111-8111-111111111101';
    const cluster1 = this.upsertSpatialCluster(23.8069, 90.3687, 'WATER_MAIN_BURST');
    cluster1.linkedComplaintCount = 4;
    cluster1.dynamicPriorityBoost = 2;

    const c1: Complaint = {
      id: '22222222-2222-4222-8222-222222222201',
      trackingCode: 'BD-2026-DHK-004801',
      parentCaseId: compoundParentId,
      masterClusterId: cluster1.id,
      citizenUctHash: CITIZEN_PROFILES[1].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[1].displayName,
      isAnonymous: false,
      intakeChannel: 'WEB_PORTAL',
      rawTextOriginal:
        'মিরপুর ১০ গোলচত্বরের পাশে ওয়াসার মেইন পাইপ ফেটে পুরো রাস্তা তলিয়ে গেছে এবং রাস্তা ভেঙে বড় গর্ত তৈরি হয়েছে।',
      titleSummary: 'Burst Dhaka WASA water main flooding Mirpur-10 arterial road',
      detectedLanguage: 'bn',
      aiCategoryCode: 'WATER_MAIN_BURST',
      agencyCode: 'DHAKA_WASA',
      aiConfidence: 0.94,
      triageReviewed: true,
      urgencyTier: 'P2_URGENT',
      lat: 23.8069,
      lng: 90.3687,
      locationLabel: 'Mirpur-10 Circle, Ward-14, Dhaka',
      adminGeoCode: '302614',
      utilityPolygonCode: 'DNCC_WARD_14_MIRPUR',
      h3HexIndex: cluster1.h3HexIndex,
      assignedSeatId: 'FIELD_WASA_MIRPUR',
      assignedOfficeId: 'WASA_MODS_ZONE_4',
      assignedRoleLevel: 'FIELD_WORKER',
      vacantFallbackNote: null,
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: null,
      holdReferenceId: null,
      holdRequestedBySeatId: null,
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(3.5),
      slaDeadlineAt: hoursFromNow(44.5),
      slaPausedAt: null,
      slaWarning80Sent: false,
      citizenVerifyDeadlineAt: null,
      escalationLevel: 0,
      apaPenaltyCount: 0,
      status: 'IN_PROGRESS',
      evidenceMediaUrls: ['/src/assets/images/evidence_water_road_1795370129676.jpg'],
      resolutionReport: null,
      duplicateCount: 3,
      duplicateOfId: null,
      createdAt: hoursAgo(3.5),
      updatedAt: hoursAgo(1.2),
    };

    const c2: Complaint = {
      id: '22222222-2222-4222-8222-222222222202',
      trackingCode: 'BD-2026-DHK-004802',
      parentCaseId: compoundParentId,
      masterClusterId: cluster1.id,
      citizenUctHash: CITIZEN_PROFILES[1].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[1].displayName,
      isAnonymous: false,
      intakeChannel: 'WEB_PORTAL',
      rawTextOriginal:
        'মিরপুর ১০ গোলচত্বরের পাশে ওয়াসার মেইন পাইপ ফেটে পুরো রাস্তা তলিয়ে গেছে এবং রাস্তা ভেঙে বড় গর্ত তৈরি হয়েছে।',
      titleSummary: 'Asphalt carriageway collapse & crater repair (Mirpur-10)',
      detectedLanguage: 'bn',
      aiCategoryCode: 'ROAD_SURFACE_DAMAGE',
      agencyCode: 'LGD',
      aiConfidence: 0.91,
      triageReviewed: true,
      urgencyTier: 'P3_STANDARD',
      lat: 23.8071,
      lng: 90.369,
      locationLabel: 'Mirpur-10 Circle, Ward-14, Dhaka',
      adminGeoCode: '302614',
      utilityPolygonCode: 'DNCC_WARD_14_MIRPUR',
      h3HexIndex: cluster1.h3HexIndex,
      assignedSeatId: 'EXEC_ENG_WASA_MODS4',
      assignedOfficeId: 'WASA_MODS_ZONE_4',
      assignedRoleLevel: 'DISTRICT_DC_OR_EXEC_ENG',
      vacantFallbackNote: null,
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: null,
      holdReferenceId: null,
      holdRequestedBySeatId: null,
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(3.5),
      slaDeadlineAt: hoursFromNow(164.5),
      slaPausedAt: null,
      slaWarning80Sent: false,
      citizenVerifyDeadlineAt: null,
      escalationLevel: 0,
      apaPenaltyCount: 0,
      status: 'ROUTED',
      evidenceMediaUrls: ['/src/assets/images/evidence_water_road_1795370129676.jpg'],
      resolutionReport: null,
      createdAt: hoursAgo(3.5),
      updatedAt: hoursAgo(3.5),
    };

    // 2. P1 Emergency Whistleblower Complaint (80% SLA warning!)
    const cluster2 = this.upsertSpatialCluster(23.7461, 90.3742, 'LIVE_POWER_HAZARD');
    const c3: Complaint = {
      id: '22222222-2222-4222-8222-222222222203',
      trackingCode: 'BD-2026-DHK-004805',
      parentCaseId: null,
      masterClusterId: cluster2.id,
      citizenUctHash: CITIZEN_PROFILES[1].citizenUctHash,
      citizenMaskedLabel: `Whistleblower · ${CITIZEN_PROFILES[1].citizenUctHash.slice(0, 8)}`,
      isAnonymous: true,
      intakeChannel: 'WHATSAPP_BOT',
      rawTextOriginal:
        'Dhanmondi 27 er corner e electric pole hele porse, live wire jhulche rasta upore. Khub risky!',
      titleSummary: 'Tilted 11kV utility pole with exposed live overhead conductors',
      detectedLanguage: 'banglish',
      aiCategoryCode: 'LIVE_POWER_HAZARD',
      agencyCode: 'DPDC',
      aiConfidence: 0.96,
      triageReviewed: true,
      urgencyTier: 'P1_EMERGENCY',
      lat: 23.7461,
      lng: 90.3742,
      locationLabel: 'Dhanmondi Road 27, Dhaka',
      adminGeoCode: '302616',
      utilityPolygonCode: 'DSCC_ZONE_1_DHANMONDI',
      h3HexIndex: cluster2.h3HexIndex,
      assignedSeatId: 'FIELD_WASA_MIRPUR',
      assignedOfficeId: 'DPDC_NOCS_MIRPUR',
      assignedRoleLevel: 'FIELD_WORKER',
      vacantFallbackNote: null,
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: null,
      holdReferenceId: null,
      holdRequestedBySeatId: null,
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(3.3),
      slaDeadlineAt: hoursFromNow(0.7), // >80% elapsed
      slaPausedAt: null,
      slaWarning80Sent: true,
      citizenVerifyDeadlineAt: null,
      escalationLevel: 0,
      apaPenaltyCount: 0,
      status: 'IN_PROGRESS',
      evidenceMediaUrls: ['/src/assets/images/evidence_power_pole_1795370129567.jpg'],
      resolutionReport: null,
      createdAt: hoursAgo(3.3),
      updatedAt: hoursAgo(0.4),
    };

    // 3. PENDING_CITIZEN_VERIFY for Nusrat Jahan Mim (submitted by Kamrul Hasan)
    const cluster3 = this.upsertSpatialCluster(23.7512, 90.3811, 'DRAINAGE_AND_ROAD_PATCH');
    const c4: Complaint = {
      id: '22222222-2222-4222-8222-222222222204',
      trackingCode: 'BD-2026-DHK-004798',
      parentCaseId: null,
      masterClusterId: cluster3.id,
      citizenUctHash: CITIZEN_PROFILES[1].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[1].displayName,
      isAnonymous: false,
      intakeChannel: 'MOBILE_OFFLINE_SYNC',
      rawTextOriginal: 'কলাবাগান মেইন রোডে ড্রেনের ঢাকনা ভাঙা ও রাস্তা গর্ত হয়ে আছে।',
      titleSummary: 'Storm drain grating & asphalt surface restoration (Kalabagan)',
      detectedLanguage: 'bn',
      aiCategoryCode: 'DRAINAGE_AND_ROAD_PATCH',
      agencyCode: 'LGD',
      aiConfidence: 0.89,
      triageReviewed: true,
      urgencyTier: 'P2_URGENT',
      lat: 23.7512,
      lng: 90.3811,
      locationLabel: 'Kalabagan Bus Stand, DSCC Zone-1',
      adminGeoCode: '302616',
      utilityPolygonCode: 'DSCC_ZONE_1_DHANMONDI',
      h3HexIndex: cluster3.h3HexIndex,
      assignedSeatId: 'FIELD_WASA_MIRPUR',
      assignedOfficeId: 'WASA_MODS_ZONE_4',
      assignedRoleLevel: 'FIELD_WORKER',
      vacantFallbackNote: null,
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: null,
      holdReferenceId: null,
      holdRequestedBySeatId: null,
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(18),
      slaDeadlineAt: hoursFromNow(30),
      slaPausedAt: null,
      slaWarning80Sent: false,
      citizenVerifyDeadlineAt: hoursFromNow(64),
      escalationLevel: 0,
      apaPenaltyCount: 0,
      status: 'PENDING_CITIZEN_VERIFY',
      evidenceMediaUrls: ['/src/assets/images/evidence_water_road_1795370129676.jpg'],
      resolutionReport: {
        id: 'rep-4798',
        complaintId: '22222222-2222-4222-8222-222222222204',
        submittedBySeatId: 'FIELD_WASA_MIRPUR',
        supervisorSignedBySeatId: 'EXEC_ENG_WASA_MODS4',
        afterPhotoUrl: '/src/assets/images/evidence_repaired_road_1795370129487.jpg',
        afterLat: 23.7513,
        afterLng: 90.3812,
        gpsDistanceMeters: 15.1,
        workSummary: 'Installed cast-iron storm drain grate and compacted hot-mix asphalt patch across 14 sqm.',
        citizenVerdict: null,
        citizenRejectionReason: null,
        citizenRejectionPhotoUrl: null,
        officerRebuttalNote: null,
        officerRebuttalUrl: null,
        rebuttalDeadlineAt: null,
        createdAt: hoursAgo(8),
        verifiedAt: null,
      },
      createdAt: hoursAgo(18),
      updatedAt: hoursAgo(8),
    };

    // 4. ARBITRATION_LOCKED (2-hop dispute for Triage Officer Tariqul Islam)
    const cluster4 = this.upsertSpatialCluster(23.8583, 90.2667, 'CULVERT_STRUCTURAL_REPAIR');
    const c5: Complaint = {
      id: '22222222-2222-4222-8222-222222222205',
      trackingCode: 'BD-2026-DHK-004789',
      parentCaseId: null,
      masterClusterId: cluster4.id,
      citizenUctHash: CITIZEN_PROFILES[2].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[2].displayName,
      isAnonymous: false,
      intakeChannel: 'UDC_ASSISTED_DESK',
      rawTextOriginal: 'সাভার হেমায়েতপুর সংযোগ সড়কের কালভার্ট ভেঙে গেছে, যানবাহন চলাচল ঝুঁকিপূর্ণ।',
      titleSummary: 'Damaged approach culvert on Savar Hemayetpur link road',
      detectedLanguage: 'bn',
      aiCategoryCode: 'CULVERT_STRUCTURAL_REPAIR',
      agencyCode: 'LGD',
      aiConfidence: 0.76,
      triageReviewed: false, // 60%-84% low confidence + Arbitration Locked
      urgencyTier: 'P2_URGENT',
      lat: 23.8583,
      lng: 90.2667,
      locationLabel: 'Hemayetpur, Savar Upazila, Dhaka',
      adminGeoCode: '302672',
      utilityPolygonCode: 'SAVAR_UPAZILA_LGED',
      h3HexIndex: cluster4.h3HexIndex,
      assignedSeatId: 'TRIAGE_OFF_GRS',
      assignedOfficeId: 'GRS_NATIONAL_TRIAGE',
      assignedRoleLevel: 'GRO',
      vacantFallbackNote: null,
      transferCount: 2,
      isArbitrationLocked: true,
      arbitrationReason: '2-hop transfer cap reached between LGED Savar and DNCC Zone-2 over boundary road ownership.',
      crisisZoneId: null,
      holdReasonCode: null,
      holdReferenceId: null,
      holdRequestedBySeatId: null,
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(14),
      slaDeadlineAt: hoursFromNow(10),
      slaPausedAt: null,
      slaWarning80Sent: false,
      citizenVerifyDeadlineAt: null,
      escalationLevel: 1,
      apaPenaltyCount: 0,
      status: 'ARBITRATION_LOCKED',
      evidenceMediaUrls: [],
      resolutionReport: null,
      createdAt: hoursAgo(14),
      updatedAt: hoursAgo(2),
    };

    // 5. Low-Confidence (71%) Triage Review Ticket (for Tariqul Islam)
    const cluster5 = this.upsertSpatialCluster(23.7937, 90.4066, 'STREETLIGHT_AND_SIGNAL');
    const c6: Complaint = {
      id: '22222222-2222-4222-8222-222222222206',
      trackingCode: 'BD-2026-DHK-004810',
      parentCaseId: null,
      masterClusterId: cluster5.id,
      citizenUctHash: CITIZEN_PROFILES[0].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[0].displayName,
      isAnonymous: false,
      intakeChannel: 'SMS_USSD_DEGRADED',
      rawTextOriginal: 'Banani Kakoli signal er light nosto r side drain block hoye pani jomche',
      titleSummary: 'Kakoli traffic signal outage & blocked roadside storm drain',
      detectedLanguage: 'banglish',
      aiCategoryCode: 'STREETLIGHT_AND_SIGNAL',
      agencyCode: 'BRTA',
      aiConfidence: 0.71, // 60%-84% -> Needs GRO / Triage confirmation or compound split!
      triageReviewed: false,
      urgencyTier: 'P3_STANDARD',
      lat: 23.7937,
      lng: 90.4066,
      locationLabel: 'Banani Kakoli Intersection, Dhaka',
      adminGeoCode: '302614',
      utilityPolygonCode: 'DNCC_WARD_14_MIRPUR',
      h3HexIndex: cluster5.h3HexIndex,
      assignedSeatId: 'TRIAGE_OFF_GRS',
      assignedOfficeId: 'GRS_NATIONAL_TRIAGE',
      assignedRoleLevel: 'GRO',
      vacantFallbackNote: null,
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: null,
      holdReferenceId: null,
      holdRequestedBySeatId: null,
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(1.2),
      slaDeadlineAt: hoursFromNow(166.8),
      slaPausedAt: null,
      slaWarning80Sent: false,
      citizenVerifyDeadlineAt: null,
      escalationLevel: 0,
      apaPenaltyCount: 0,
      status: 'ROUTED',
      evidenceMediaUrls: [],
      resolutionReport: null,
      createdAt: hoursAgo(1.2),
      updatedAt: hoursAgo(1.2),
    };

    // 6. HOLD_REQUESTED (Pending Engr. Mahmudul Haque Dept Head Approval)
    const cluster6 = this.upsertSpatialCluster(23.8103, 90.3654, 'PUMP_HOUSE_EXPANSION');
    const c7: Complaint = {
      id: '22222222-2222-4222-8222-222222222207',
      trackingCode: 'BD-2026-DHK-004782',
      parentCaseId: null,
      masterClusterId: cluster6.id,
      citizenUctHash: CITIZEN_PROFILES[1].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[1].displayName,
      isAnonymous: false,
      intakeChannel: 'WEB_PORTAL',
      rawTextOriginal: 'মিরপুর ১১ পাম্প হাউজের সাবমার্সিবল মোটর অকেজো, ৩ দিন ধরে পানির চাপ নেই।',
      titleSummary: 'Mirpur-11 deep tubewell pump motor procurement replacement',
      detectedLanguage: 'bn',
      aiCategoryCode: 'PUMP_HOUSE_EXPANSION',
      agencyCode: 'LGD',
      aiConfidence: 0.92,
      triageReviewed: true,
      urgencyTier: 'P4_INFRASTRUCTURE',
      lat: 23.8103,
      lng: 90.3654,
      locationLabel: 'Mirpur Section-11 Pump Station, Dhaka',
      adminGeoCode: '302614',
      utilityPolygonCode: 'DNCC_WARD_14_MIRPUR',
      h3HexIndex: cluster6.h3HexIndex,
      assignedSeatId: 'EXEC_ENG_WASA_MODS4',
      assignedOfficeId: 'WASA_MODS_ZONE_4',
      assignedRoleLevel: 'DISTRICT_DC_OR_EXEC_ENG',
      vacantFallbackNote: null,
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: 'EGP_TENDER_REQUIRED',
      holdReferenceId: 'eGP-2026-441209',
      holdRequestedBySeatId: 'EXEC_ENG_WASA_MODS4',
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(42),
      slaDeadlineAt: hoursFromNow(678),
      slaPausedAt: null,
      slaWarning80Sent: false,
      citizenVerifyDeadlineAt: null,
      escalationLevel: 0,
      apaPenaltyCount: 0,
      status: 'HOLD_REQUESTED',
      evidenceMediaUrls: [],
      resolutionReport: null,
      createdAt: hoursAgo(42),
      updatedAt: hoursAgo(2),
    };

    // 7. ESCALATED_TO_CABINET (Level-3 Escalation for Dr. Shahriar Kabir)
    const cluster7 = this.upsertSpatialCluster(23.7261, 90.3976, 'MEDICAL_EMERGENCY_WARD');
    const c8: Complaint = {
      id: '22222222-2222-4222-8222-222222222208',
      trackingCode: 'BD-2026-DHK-004740',
      parentCaseId: null,
      masterClusterId: cluster7.id,
      citizenUctHash: CITIZEN_PROFILES[0].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[0].displayName,
      isAnonymous: false,
      intakeChannel: 'VOICE_HOTLINE_999' as IntakeChannel,
      rawTextOriginal: 'Emergency oxygen manifold line pressure drop reported near Dhaka Medical corridor.',
      titleSummary: 'Hospital emergency oxygen supply & backup generator outage',
      detectedLanguage: 'en',
      aiCategoryCode: 'MEDICAL_EMERGENCY_WARD',
      agencyCode: 'HEALTH',
      aiConfidence: 0.95,
      triageReviewed: true,
      urgencyTier: 'P1_EMERGENCY',
      lat: 23.7261,
      lng: 90.3976,
      locationLabel: 'Bakshibazar / Medical Corridor, Dhaka',
      adminGeoCode: '302616',
      utilityPolygonCode: 'DSCC_ZONE_1_DHANMONDI',
      h3HexIndex: cluster7.h3HexIndex,
      assignedSeatId: 'HIGH_AUTH_CABINET',
      assignedOfficeId: 'CABINET_OVERSIGHT_DIV',
      assignedRoleLevel: 'MINISTRY_SECRETARY_CABINET',
      vacantFallbackNote: null,
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: null,
      holdReferenceId: null,
      holdRequestedBySeatId: null,
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(6),
      slaDeadlineAt: hoursAgo(2),
      slaPausedAt: null,
      slaWarning80Sent: true,
      citizenVerifyDeadlineAt: null,
      escalationLevel: 3,
      apaPenaltyCount: 2,
      status: 'ESCALATED_TO_CABINET',
      evidenceMediaUrls: [],
      resolutionReport: null,
      createdAt: hoursAgo(6),
      updatedAt: hoursAgo(1),
    };

    // 8. CLOSED (Two-Key Verified Completed Ticket)
    const c9: Complaint = {
      id: '22222222-2222-4222-8222-222222222209',
      trackingCode: 'BD-2026-DHK-004711',
      parentCaseId: null,
      masterClusterId: cluster1.id,
      citizenUctHash: CITIZEN_PROFILES[1].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[1].displayName,
      isAnonymous: false,
      intakeChannel: 'WEB_PORTAL',
      rawTextOriginal: 'মিরপুর ৬ নম্বর বাজার সংলগ্ন রাস্তায় জলাবদ্ধতা ও ড্রেন পরিষ্কারের আবেদন।',
      titleSummary: 'Mirpur-6 Bazaar stormwater drain desilting & grate clearance',
      detectedLanguage: 'bn',
      aiCategoryCode: 'DRAINAGE_DESILTING',
      agencyCode: 'LGD',
      aiConfidence: 0.93,
      triageReviewed: true,
      urgencyTier: 'P2_URGENT',
      lat: 23.8124,
      lng: 90.3621,
      locationLabel: 'Mirpur-6 Bazaar, Ward-14, Dhaka',
      adminGeoCode: '302614',
      utilityPolygonCode: 'DNCC_WARD_14_MIRPUR',
      h3HexIndex: cluster1.h3HexIndex,
      assignedSeatId: 'FIELD_WASA_MIRPUR',
      assignedOfficeId: 'WASA_MODS_ZONE_4',
      assignedRoleLevel: 'FIELD_WORKER',
      vacantFallbackNote: null,
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: null,
      holdReferenceId: null,
      holdRequestedBySeatId: null,
      holdApprovedBySeatId: null,
      cabinetDirective: null,
      slaStartedAt: hoursAgo(40),
      slaDeadlineAt: hoursFromNow(8),
      slaPausedAt: null,
      slaWarning80Sent: false,
      citizenVerifyDeadlineAt: hoursFromNow(24),
      escalationLevel: 0,
      apaPenaltyCount: 0,
      status: 'CLOSED',
      evidenceMediaUrls: ['/src/assets/images/evidence_water_road_1795370129676.jpg'],
      resolutionReport: {
        id: 'rep-4711',
        complaintId: '22222222-2222-4222-8222-222222222209',
        submittedBySeatId: 'FIELD_WASA_MIRPUR',
        supervisorSignedBySeatId: 'EXEC_ENG_WASA_MODS4',
        afterPhotoUrl: '/src/assets/images/evidence_repaired_road_1795370129487.jpg',
        afterLat: 23.8124,
        afterLng: 90.3622,
        gpsDistanceMeters: 10.2,
        workSummary: 'Desilted 85m storm drain line and cleared catch basin.',
        citizenVerdict: 'ACCEPTED',
        citizenRejectionReason: null,
        citizenRejectionPhotoUrl: null,
        officerRebuttalNote: null,
        officerRebuttalUrl: null,
        rebuttalDeadlineAt: null,
        createdAt: hoursAgo(14),
        verifiedAt: hoursAgo(10),
      },
      createdAt: hoursAgo(40),
      updatedAt: hoursAgo(10),
    };

    // 9. ON_HOLD_PROCUREMENT (Approved e-GP + Vacant Seat Fallback example)
    const cluster8 = this.upsertSpatialCluster(23.8759, 90.3795, 'FEEDER_SUB_STATION_UPGRADE');
    const c10: Complaint = {
      id: '22222222-2222-4222-8222-222222222210',
      trackingCode: 'BD-2026-DHK-004771',
      parentCaseId: null,
      masterClusterId: cluster8.id,
      citizenUctHash: CITIZEN_PROFILES[1].citizenUctHash,
      citizenMaskedLabel: CITIZEN_PROFILES[1].displayName,
      isAnonymous: false,
      intakeChannel: 'WEB_PORTAL',
      rawTextOriginal: 'Uttara Sector 9 transformer capacity overloaded causing daily voltage drop.',
      titleSummary: 'Uttara Sector 9 250kVA distribution transformer replacement',
      detectedLanguage: 'en',
      aiCategoryCode: 'FEEDER_SUB_STATION_UPGRADE',
      agencyCode: 'DPDC',
      aiConfidence: 0.92,
      triageReviewed: true,
      urgencyTier: 'P4_INFRASTRUCTURE',
      lat: 23.8759,
      lng: 90.3795,
      locationLabel: 'Uttara Sector 9, Dhaka',
      adminGeoCode: '302695',
      utilityPolygonCode: 'UTTARA_DESCO_SECTOR_7',
      h3HexIndex: cluster8.h3HexIndex,
      assignedSeatId: 'EXEC_ENG_DPDC_MIRPUR',
      assignedOfficeId: 'DPDC_NOCS_MIRPUR',
      assignedRoleLevel: 'DISTRICT_DC_OR_EXEC_ENG',
      vacantFallbackNote:
        'Seat FIELD_DESCO_UTTARA is VACANT -> Auto-routed to Additional Charge (EXEC_ENG_DPDC_MIRPUR).',
      transferCount: 0,
      isArbitrationLocked: false,
      arbitrationReason: null,
      crisisZoneId: null,
      holdReasonCode: 'EGP_TENDER_REQUIRED',
      holdReferenceId: 'eGP-2026-994120',
      holdRequestedBySeatId: 'EXEC_ENG_DPDC_MIRPUR',
      holdApprovedBySeatId: 'DEPT_HEAD_LGD',
      cabinetDirective: null,
      slaStartedAt: hoursAgo(96),
      slaDeadlineAt: hoursFromNow(624),
      slaPausedAt: hoursAgo(40),
      slaWarning80Sent: false,
      citizenVerifyDeadlineAt: null,
      escalationLevel: 0,
      apaPenaltyCount: 0,
      status: 'ON_HOLD_PROCUREMENT',
      evidenceMediaUrls: [],
      resolutionReport: null,
      createdAt: hoursAgo(96),
      updatedAt: hoursAgo(40),
    };

    this.complaints.push(c1, c2, c3, c4, c5, c6, c7, c8, c9, c10);

    for (const c of this.complaints) {
      this.appendAuditLog({
        complaintId: c.id,
        actorType: 'AI_TRIAGE',
        actorEkid: 'gemini-4-hydrogen-triage',
        actorRole: 'SYSTEM',
        actorIdentifier: 'gemini-4-hydrogen-triage',
        eventType: 'TICKET_INITIALIZED',
        fromStatus: 'SUBMITTED',
        toStatus: c.status,
        payload: {
          trackingCode: c.trackingCode,
          assignedSeatId: c.assignedSeatId,
          h3HexIndex: c.h3HexIndex,
        },
        createdAt: c.createdAt,
      });
    }
  }
}

export const workflowStore = new GrievanceWorkflowStore();
