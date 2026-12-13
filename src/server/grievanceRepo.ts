// =============================================================================
// Grievance persistence layer (PostgreSQL via Prisma).
//
// Scope (per product decision): the grievance *lifecycle* — create / list /
// assign / status — is persisted here. Richer workflow actions (arbitration,
// procurement holds, rebuttals, crisis) remain on the in-memory engine, whose
// full object is stored losslessly in `snapshotJson` for restart hydration.
//
// Every function is best-effort: a DB failure is logged once and swallowed so
// the in-memory request path never breaks.
// =============================================================================
import { getPrisma, isDbEnabled, noteDbFailure } from './prisma.ts';
import { DOPTOR_SEATS } from './organogram.ts';
import type { Complaint } from '../shared/types.ts';

/** Upsert the department + seat catalog so complaint FKs always resolve. */
export async function ensureCatalog(): Promise<void> {
  const prisma = getPrisma();
  if (!prisma) return;
  try {
    const seats = Object.values(DOPTOR_SEATS);
    // 1. Departments (derived from each seat's directorate code).
    const deptCodes = new Map<string, string>();
    for (const s of seats) deptCodes.set(s.directorateCode, s.ministryCode);
    for (const [code, ministry] of deptCodes) {
      await prisma.department.upsert({
        where: { code },
        update: {},
        create: { code, name: code, ministry: ministry || code },
      });
    }
    // 2. Seats.
    for (const s of seats) {
      await prisma.doptorSeat.upsert({
        where: { doptorSeatId: s.doptorSeatId },
        update: { isVacant: s.isVacant, incumbentOfficerName: s.incumbentOfficerName },
        create: {
          doptorSeatId: s.doptorSeatId,
          doptorOfficeId: s.doptorOfficeId,
          departmentCode: s.directorateCode,
          designationTitleEn: s.designationTitleEn,
          designationTitleBn: s.designationTitleBn,
          roleLevel: s.roleLevel,
          adminGeoCode: s.adminGeoCode,
          incumbentOfficerName: s.incumbentOfficerName,
          isVacant: s.isVacant,
          additionalChargeSeatId: s.additionalChargeSeatId,
          immediateSupervisorSeatId: s.immediateSupervisorSeatId,
        },
      });
    }
  } catch (err) {
    noteDbFailure('ensureCatalog', err);
  }
}

/** Upsert a minimal citizen User row for the given UCT hash; returns its id. */
async function ensureCitizenUser(uctHash: string, displayName: string): Promise<string | null> {
  const prisma = getPrisma();
  if (!prisma) return null;
  try {
    const user = await prisma.user.upsert({
      where: { citizenUctHash: uctHash },
      update: {},
      create: {
        userId: `CIT-${uctHash.slice(0, 18)}`,
        ekidHash: `ekid-${uctHash}`,
        fullName: displayName || 'Citizen',
        phone: `uct-${uctHash.slice(0, 20)}`,
        nidHash: `nid-${uctHash}`,
        role: 'CITIZEN',
        citizenUctHash: uctHash,
        passwordHash: 'seeded-no-login',
      },
      select: { id: true },
    });
    return user.id;
  } catch (err) {
    noteDbFailure('ensureCitizenUser', err);
    return null;
  }
}

function toComplaintRow(c: Complaint, citizenId: string) {
  const seat = DOPTOR_SEATS[c.assignedSeatId];
  const deptCode = seat?.directorateCode ?? 'GRS_SYS_ADMIN';
  return {
    trackingCode: c.trackingCode,
    citizenId,
    isAnonymous: c.isAnonymous,
    descriptionText: c.rawTextOriginal,
    voiceTranscript: c.voiceTranscript ?? null,
    evidenceUrls: c.evidenceMediaUrls ?? [],
    titleSummary: c.titleSummary,
    aiDepartment: deptCode,
    aiConfidence: c.aiConfidence,
    urgencyTier: c.urgencyTier,
    lat: c.lat,
    lng: c.lng,
    locationLabel: c.locationLabel,
    h3HexIndex: c.h3HexIndex,
    assignedSeatId: c.assignedSeatId,
    transferCount: c.transferCount,
    isArbitrationLocked: c.isArbitrationLocked,
    holdReasonCode: c.holdReasonCode ?? null,
    holdReferenceId: c.holdReferenceId ?? null,
    slaStartedAt: new Date(c.slaStartedAt),
    slaDeadline: new Date(c.slaDeadlineAt),
    slaPausedAt: c.slaPausedAt ? new Date(c.slaPausedAt) : null,
    escalationLevel: c.escalationLevel,
    status: c.status,
    serviceDepartment: c.department ?? null,
    cityCorporation: c.cityCorporation ?? null,
    zone: c.zone ?? null,
    ward: c.ward ?? null,
    assignedTriageOfficerId: c.assignedTriageOfficerId ?? null,
    assignedDeptOfficerId: c.assignedDeptOfficerId ?? null,
    assignedFieldAgentId: c.assignedFieldAgentId ?? null,
    snapshotJson: JSON.parse(JSON.stringify(c)),
  };
}

/** Persist (create or update) one complaint, keyed by its tracking code. */
export async function persistComplaint(c: Complaint): Promise<void> {
  const prisma = getPrisma();
  if (!prisma) return;
  try {
    const citizenId = await ensureCitizenUser(c.citizenUctHash, c.citizenMaskedLabel);
    if (!citizenId) return;
    const row = toComplaintRow(c, citizenId);
    await prisma.complaint.upsert({
      where: { trackingCode: c.trackingCode },
      create: row,
      update: row,
    });
  } catch (err) {
    noteDbFailure('persistComplaint', err);
  }
}

/** Persist many complaints (used for the initial lifecycle write of a batch). */
export async function persistComplaints(list: Complaint[]): Promise<void> {
  for (const c of list) await persistComplaint(c);
}

/** updateComplaint is an alias for persistComplaint (upsert keeps them in sync). */
export const updateComplaint = persistComplaint;

/** Load every persisted complaint's lossless snapshot for in-memory hydration. */
export async function hydrateComplaints(): Promise<Complaint[]> {
  const prisma = getPrisma();
  if (!prisma) return [];
  try {
    const rows = await prisma.complaint.findMany({ orderBy: { createdAt: 'desc' } });
    return rows
      .map((r) => r.snapshotJson as unknown as Complaint | null)
      .filter((c): c is Complaint => Boolean(c && c.id && c.trackingCode));
  } catch (err) {
    noteDbFailure('hydrateComplaints', err);
    return [];
  }
}

export { isDbEnabled };
