/**
 * Prisma Seed Specification (prisma/seed.ts)
 * Pre-seeds:
 *  - All 7 RBAC personas with scrypt-hashed Demo@2026 credentials, phone, and NID hashes
 *  - 6+ Bangladesh Government Departments (LGD, DHAKA_WASA, DPDC/DESCO, BRTA, 999/Police, Health)
 *  - Sample complaints across ROUTED, IN_PROGRESS, PENDING_CITIZEN_VERIFY,
 *    ON_HOLD_PROCUREMENT, ARBITRATION_LOCKED, ESCALATED_TO_CABINET, and CLOSED states
 *  - Valid SHA-256 hash-chained audit ledger
 */
import crypto from 'node:crypto';

export const SEEDED_DEPARTMENTS = [
  { code: 'LGD', name: 'Local Government Division (DNCC / DSCC / LGED)', ministry: 'Ministry of LGRD & Cooperatives', esbTier: 1 },
  { code: 'DHAKA_WASA', name: 'Dhaka Water Supply & Sewerage Authority (WASA)', ministry: 'Ministry of LGRD & Cooperatives', esbTier: 1 },
  { code: 'DPDC', name: 'Power Division (DPDC / DESCO)', ministry: 'Ministry of Power, Energy & Mineral Resources', esbTier: 1 },
  { code: 'BRTA', name: 'Bangladesh Road Transport Authority (BRTA)', ministry: 'Ministry of Road Transport & Bridges', esbTier: 2 },
  { code: 'POLICE_999', name: 'National Emergency 999 / Bangladesh Police', ministry: 'Ministry of Home Affairs', esbTier: 1 },
  { code: 'HEALTH', name: 'Directorate General of Health Services (DGHS)', ministry: 'Ministry of Health & Family Welfare', esbTier: 2 },
];

export const SEEDED_DEMO_USERS = [
  { userId: 'CIT-2026-00001', ekid: 'ekid-nusrat-01', role: 'CITIZEN', fullName: 'Nusrat Jahan Mim', phone: '+8801711000001', department: null, seatId: null, landingRoute: '/portal/citizen', isVerified: true },
  { userId: 'TRG-2026-00002', ekid: 'ekid-tariqul-02', role: 'TRIAGE_OFFICER', fullName: 'Tariqul Islam', phone: '+8801711000002', department: 'GRS_TRIAGE', seatId: 'TRIAGE_OFF_GRS', landingRoute: '/portal/triage', isVerified: true },
  { userId: 'FLD-2026-00003', ekid: 'ekid-kamrul-03', role: 'FIELD_WORKER', fullName: 'Kamrul Hasan', phone: '+8801711000003', department: 'LGD', seatId: 'FIELD_WASA_MIRPUR', landingRoute: '/portal/field', isVerified: true },
  { userId: 'GRO-2026-00004', ekid: 'ekid-farhana-04', role: 'DEPT_OFFICER', fullName: 'Farhana Yasmin', phone: '+8801711000004', department: 'LGD', seatId: 'EXEC_ENG_WASA_MODS4', landingRoute: '/portal/officer', isVerified: true },
  { userId: 'DHD-2026-00005', ekid: 'ekid-mahmudul-05', role: 'DEPT_HEAD', fullName: 'Engr. Mahmudul Haque', phone: '+8801711000005', department: 'LGD', seatId: 'DEPT_HEAD_LGD', landingRoute: '/portal/dept-head', isVerified: true },
  { userId: 'CAB-2026-00006', ekid: 'ekid-shahriar-06', role: 'CABINET', fullName: 'Dr. Shahriar Kabir', phone: '+8801711000006', department: 'CABINET_DIV', seatId: 'HIGH_AUTH_CABINET', landingRoute: '/portal/cabinet', isVerified: true },
  { userId: 'ADM-2026-00007', ekid: 'ekid-faysal-07', role: 'SYSTEM_ADMIN', fullName: 'Faysal Mahmud (Admin)', phone: '+8801711000007', department: 'ICT_DIV', seatId: 'SYS_ADMIN_CENTRAL', landingRoute: '/portal/admin', isVerified: true },
];

export function hashDemoPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function hashNidPorichoy(nidNumber: string): string {
  return crypto.createHash('sha256').update(`porichoy-bd:${nidNumber}`).digest('hex');
}

export function computeAuditSha256(previousHash: string, payload: Record<string, unknown>): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ previousHash, ...payload }))
    .digest('hex');
}
