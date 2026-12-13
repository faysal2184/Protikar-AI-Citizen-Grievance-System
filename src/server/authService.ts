import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type {
  AccountStatus,
  AuthUser,
  PortalRoute,
  RegisteredUserSummary,
  UserRole,
} from '../shared/types.ts';
import { CITIZEN_PROFILES } from './organogram.ts';
import { sendOtpEmail } from './mailer.ts';

/** OTP delivery channel the user chose on the registration / recovery form. */
export type OtpChannel = 'email' | 'mobile';

export interface StoredAccount extends AuthUser {
  userId: string;
  phone: string;
  email: string | null;
  nidHash: string;
  nidMasked: string;
  employeeId: string | null;
  isVerified: boolean;
  accountStatus: AccountStatus;
  passwordHash: string;
  departmentBadge: string | null;
  createdAt: string;
}

const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
export const AUTH_COOKIE_NAME = 'np_session';

function hashPassword(password: string, salt?: string): string {
  const s = salt ?? crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, s, 64).toString('hex');
  return `${s}:${key}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function normalizeBdPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s-]/g, '');
  if (/^\+8801[3-9]\d{8}$/.test(cleaned)) return cleaned;
  if (/^8801[3-9]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^01[3-9]\d{8}$/.test(cleaned)) return `+88${cleaned}`;
  return null;
}

export function maskPhone(phone: string): string {
  if (phone.length < 7) return '****';
  return `${phone.slice(0, 6)}****${phone.slice(-3)}`;
}

/** Trim + lowercase an email and validate a basic RFC-ish shape. */
export function normalizeEmail(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned)) return cleaned;
  return null;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '****';
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}${'*'.repeat(Math.max(2, local.length - 2))}@${domain}`;
}

export function validatePorichoyNid(nidRaw: string): {
  valid: boolean;
  nidHash: string;
  nidMasked: string;
} {
  const cleaned = nidRaw.replace(/[\s-]/g, '');
  const valid = /^\d{10}$|^\d{17}$/.test(cleaned);
  const nidHash = crypto.createHash('sha256').update(`porichoy-bd:${cleaned}`).digest('hex');
  const nidMasked = cleaned.length >= 4 ? `NID-****${cleaned.slice(-4)}` : 'NID-INVALID';
  return { valid, nidHash, nidMasked };
}

export const ROLE_LANDING_ROUTE: Record<UserRole, PortalRoute> = {
  CITIZEN: '/portal/citizen',
  TRIAGE_OFFICER: '/portal/triage',
  FIELD_WORKER: '/portal/field',
  DEPT_OFFICER: '/portal/officer',
  DEPT_HEAD: '/portal/dept-head',
  CABINET: '/portal/cabinet',
  SYSTEM_ADMIN: '/portal/admin',
};

const INITIAL_DEMO_CREDENTIAL = process.env.DEMO_ACCESS_PASSWORD || 'Demo@2026';

export const ACCOUNT_REGISTRY: StoredAccount[] = [
  {
    id: 'usr-citizen-01',
    userId: 'CIT-2026-00001',
    ekid: 'ekid-nusrat-01',
    role: 'CITIZEN',
    displayName: 'Nusrat Jahan Mim',
    phone: '+8801711000001',
    email: 'nusrat.mim@citizen.gov.bd',
    nidHash: validatePorichoyNid('19941234567890123').nidHash,
    nidMasked: 'NID-****0123',
    employeeId: null,
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: null,
    departmentBadge: null,
    doptorSeatId: null,
    citizenUctHash: CITIZEN_PROFILES[1].citizenUctHash,
    landingRoute: '/portal/citizen',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-triage-02',
    userId: 'TRG-2026-00002',
    ekid: 'ekid-tariqul-02',
    role: 'TRIAGE_OFFICER',
    displayName: 'Tariqul Islam',
    phone: '+8801711000002',
    email: 'tariqul.islam@grs.gov.bd',
    nidHash: validatePorichoyNid('19881234567890456').nidHash,
    nidMasked: 'NID-****0456',
    employeeId: 'EMP-GRS-1042',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'GRS_TRIAGE',
    departmentBadge: 'GRS AI Triage',
    doptorSeatId: 'TRIAGE_OFF_GRS',
    citizenUctHash: null,
    landingRoute: '/portal/triage',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-field-03',
    userId: 'FLD-2026-00003',
    ekid: 'ekid-kamrul-03',
    role: 'FIELD_WORKER',
    displayName: 'Kamrul Hasan',
    phone: '+8801711000003',
    email: 'kamrul.hasan@lgd.gov.bd',
    nidHash: validatePorichoyNid('19901234567890789').nidHash,
    nidMasked: 'NID-****0789',
    employeeId: 'EMP-LGD-2189',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'LGD_ROADS',
    departmentBadge: 'LGD Roads · Mirpur',
    doptorSeatId: 'FIELD_WASA_MIRPUR',
    cityCorporation: 'DNCC',
    zone: 'Zone-4 (Mirpur)',
    ward: 'Ward-14',
    citizenUctHash: null,
    landingRoute: '/portal/field',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-officer-04',
    userId: 'GRO-2026-00004',
    ekid: 'ekid-farhana-04',
    role: 'DEPT_OFFICER',
    displayName: 'Farhana Yasmin',
    phone: '+8801711000004',
    email: 'farhana.yasmin@lgd.gov.bd',
    nidHash: validatePorichoyNid('19871234567890321').nidHash,
    nidMasked: 'NID-****0321',
    employeeId: 'EMP-LGD-1108',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'LGD_ROADS',
    departmentBadge: 'LGD Roads · Mirpur',
    doptorSeatId: 'EXEC_ENG_WASA_MODS4',
    cityCorporation: 'DNCC',
    zone: 'Zone-4 (Mirpur)',
    ward: 'Ward-14',
    citizenUctHash: null,
    landingRoute: '/portal/officer',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-head-05',
    userId: 'DHD-2026-00005',
    ekid: 'ekid-mahmudul-05',
    role: 'DEPT_HEAD',
    displayName: 'Engr. Mahmudul Haque',
    phone: '+8801711000005',
    email: 'mahmudul.haque@lgd.gov.bd',
    nidHash: validatePorichoyNid('19781234567890654').nidHash,
    nidMasked: 'NID-****0654',
    employeeId: 'EMP-LGD-0041',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'LGD_ROADS',
    departmentBadge: 'LGD Roads (Head)',
    doptorSeatId: 'DEPT_HEAD_LGD',
    citizenUctHash: null,
    landingRoute: '/portal/dept-head',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-cabinet-06',
    userId: 'CAB-2026-00006',
    ekid: 'ekid-shahriar-06',
    role: 'CABINET',
    displayName: 'Dr. Shahriar Kabir',
    phone: '+8801711000006',
    email: 'shahriar.kabir@cabinet.gov.bd',
    nidHash: validatePorichoyNid('19731234567890987').nidHash,
    nidMasked: 'NID-****0987',
    employeeId: 'EMP-CAB-0009',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'CABINET_DIV',
    departmentBadge: 'Cabinet Division',
    doptorSeatId: 'HIGH_AUTH_CABINET',
    citizenUctHash: null,
    landingRoute: '/portal/cabinet',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-admin-07',
    userId: 'ADM-2026-00007',
    ekid: 'ekid-faysal-07',
    role: 'SYSTEM_ADMIN',
    displayName: 'Faysal Mahmud (Admin)',
    phone: '+8801711000007',
    email: 'faysal.mahmud@ictd.gov.bd',
    nidHash: validatePorichoyNid('19921234567890234').nidHash,
    nidMasked: 'NID-****0234',
    employeeId: 'EMP-ICT-0001',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'ICT_DIV',
    departmentBadge: 'System Admin',
    doptorSeatId: 'SYS_ADMIN_CENTRAL',
    citizenUctHash: null,
    landingRoute: '/portal/admin',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  },
  // Pre-seeded pending official registration for Admin Verification Console demonstration
  {
    id: 'usr-pending-08',
    userId: 'FLD-2026-00914',
    ekid: 'ekid-sadia-08',
    role: 'FIELD_WORKER',
    displayName: 'Sadia Afrin',
    phone: '+8801819000814',
    email: 'sadia.afrin@dpdc.org.bd',
    nidHash: validatePorichoyNid('19955566778899112').nidHash,
    nidMasked: 'NID-****9112',
    employeeId: 'EMP-DPDC-4418',
    isVerified: false,
    accountStatus: 'PENDING_ADMIN_APPROVAL',
    department: 'DPDC',
    departmentBadge: 'DPDC',
    doptorSeatId: 'EXEC_ENG_DPDC_DHANMONDI',
    citizenUctHash: null,
    landingRoute: '/portal/field',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
  },
  // ===========================================================================
  // Dhaka jurisdiction demo officers — strict DNCC / DSCC isolation testing.
  // Sign in with the User ID below + the demo password (default: Demo@2026).
  // ===========================================================================
  // --- DNCC (North) · Mirpur / Ward-14 ---
  {
    id: 'usr-dncc-triage-10',
    userId: 'TRG-DNCC-00010',
    ekid: 'ekid-dncc-triage-10',
    role: 'TRIAGE_OFFICER',
    displayName: 'Rokeya Sultana (DNCC Triage)',
    phone: '+8801711000010',
    email: 'rokeya.sultana@dncc.gov.bd',
    nidHash: validatePorichoyNid('19901234500010001').nidHash,
    nidMasked: 'NID-****0010',
    employeeId: 'EMP-DNCC-3101',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'DNCC',
    departmentBadge: 'DNCC Zone-4 Triage',
    doptorSeatId: 'TRIAGE_OFF_GRS',
    cityCorporation: 'DNCC',
    zone: 'Zone-4 (Mirpur)',
    ward: 'Ward-14',
    citizenUctHash: null,
    landingRoute: '/portal/triage',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 20 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-dncc-officer-11',
    userId: 'GRO-DNCC-00011',
    ekid: 'ekid-dncc-officer-11',
    role: 'DEPT_OFFICER',
    displayName: 'Md. Ziaur Rahman (DNCC)',
    phone: '+8801711000011',
    email: 'ziaur.rahman@dncc.gov.bd',
    nidHash: validatePorichoyNid('19881234500011002').nidHash,
    nidMasked: 'NID-****0011',
    employeeId: 'EMP-DNCC-2110',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'LGD_ROADS',
    departmentBadge: 'LGD Roads · Mirpur',
    doptorSeatId: 'ZEO_DNCC_ZONE_2',
    cityCorporation: 'DNCC',
    zone: 'Zone-4 (Mirpur)',
    ward: 'Ward-14',
    citizenUctHash: null,
    landingRoute: '/portal/officer',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 20 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-dncc-field-12',
    userId: 'FLD-DNCC-00012',
    ekid: 'ekid-dncc-field-12',
    role: 'FIELD_WORKER',
    displayName: 'Abdul Karim (DNCC Field)',
    phone: '+8801711000012',
    email: 'abdul.karim@dncc.gov.bd',
    nidHash: validatePorichoyNid('19931234500012003').nidHash,
    nidMasked: 'NID-****0012',
    employeeId: 'EMP-DNCC-5120',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'LGD_ROADS',
    departmentBadge: 'LGD Roads · Mirpur (Field)',
    doptorSeatId: 'FIELD_WASA_MIRPUR',
    cityCorporation: 'DNCC',
    zone: 'Zone-4 (Mirpur)',
    ward: 'Ward-14',
    citizenUctHash: null,
    landingRoute: '/portal/field',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 20 * 86400 * 1000).toISOString(),
  },
  // --- DSCC (South) · Dhanmondi / Ward-15 ---
  {
    id: 'usr-dscc-triage-13',
    userId: 'TRG-DSCC-00013',
    ekid: 'ekid-dscc-triage-13',
    role: 'TRIAGE_OFFICER',
    displayName: 'Nasima Begum (DSCC Triage)',
    phone: '+8801711000013',
    email: 'nasima.begum@dscc.gov.bd',
    nidHash: validatePorichoyNid('19911234500013004').nidHash,
    nidMasked: 'NID-****0013',
    employeeId: 'EMP-DSCC-3113',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'DSCC',
    departmentBadge: 'DSCC Zone-1 Triage',
    doptorSeatId: 'TRIAGE_OFF_GRS',
    cityCorporation: 'DSCC',
    zone: 'Zone-1 (Dhanmondi/Shahbagh)',
    ward: 'Ward-15',
    citizenUctHash: null,
    landingRoute: '/portal/triage',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 20 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-dscc-officer-14',
    userId: 'GRO-DSCC-00014',
    ekid: 'ekid-dscc-officer-14',
    role: 'DEPT_OFFICER',
    displayName: 'Shahidul Alam (DSCC)',
    phone: '+8801711000014',
    email: 'shahidul.alam@dscc.gov.bd',
    nidHash: validatePorichoyNid('19861234500014005').nidHash,
    nidMasked: 'NID-****0014',
    employeeId: 'EMP-DSCC-2114',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'LGD_ROADS',
    departmentBadge: 'LGD Roads · Dhanmondi',
    doptorSeatId: 'EXEC_ENG_DSCC_DHANMONDI',
    cityCorporation: 'DSCC',
    zone: 'Zone-1 (Dhanmondi/Shahbagh)',
    ward: 'Ward-15',
    citizenUctHash: null,
    landingRoute: '/portal/officer',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 20 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-dscc-field-15',
    userId: 'FLD-DSCC-00015',
    ekid: 'ekid-dscc-field-15',
    role: 'FIELD_WORKER',
    displayName: 'Jahangir Alam (DSCC Field)',
    phone: '+8801711000015',
    email: 'jahangir.alam@dscc.gov.bd',
    nidHash: validatePorichoyNid('19941234500015006').nidHash,
    nidMasked: 'NID-****0015',
    employeeId: 'EMP-DSCC-5115',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'LGD_ROADS',
    departmentBadge: 'LGD Roads · Dhanmondi (Field)',
    doptorSeatId: 'EXEC_ENG_DSCC_DHANMONDI',
    cityCorporation: 'DSCC',
    zone: 'Zone-1 (Dhanmondi/Shahbagh)',
    ward: 'Ward-15',
    citizenUctHash: null,
    landingRoute: '/portal/field',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 20 * 86400 * 1000).toISOString(),
  },
  // --- Power (DESCO) · Mirpur (DNCC Zone-4) ---
  {
    id: 'usr-pwr-mir-off-20',
    userId: 'PWR-DNCC-00020',
    ekid: 'ekid-pwr-mir-off-20',
    role: 'DEPT_OFFICER',
    displayName: 'Rafiqul Islam (Power · Mirpur)',
    phone: '+8801711000020',
    email: 'rafiqul.power@desco.org.bd',
    nidHash: validatePorichoyNid('19881234500020007').nidHash,
    nidMasked: 'NID-****0020',
    employeeId: 'EMP-DESCO-2120',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'POWER_DESCO',
    departmentBadge: 'Power (DESCO) · Mirpur',
    doptorSeatId: 'EXEC_ENG_DPDC_MIRPUR',
    cityCorporation: 'DNCC',
    zone: 'Zone-4 (Mirpur)',
    ward: 'Ward-14',
    citizenUctHash: null,
    landingRoute: '/portal/officer',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 18 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-pwr-mir-fld-21',
    userId: 'PWR-FLD-00021',
    ekid: 'ekid-pwr-mir-fld-21',
    role: 'FIELD_WORKER',
    displayName: 'Sohel Rana (Power Field · Mirpur)',
    phone: '+8801711000021',
    email: 'sohel.power@desco.org.bd',
    nidHash: validatePorichoyNid('19931234500021008').nidHash,
    nidMasked: 'NID-****0021',
    employeeId: 'EMP-DESCO-5121',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'POWER_DESCO',
    departmentBadge: 'Power (DESCO) Field · Mirpur',
    doptorSeatId: 'EXEC_ENG_DPDC_MIRPUR',
    cityCorporation: 'DNCC',
    zone: 'Zone-4 (Mirpur)',
    ward: 'Ward-14',
    citizenUctHash: null,
    landingRoute: '/portal/field',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 18 * 86400 * 1000).toISOString(),
  },
  // --- Gas (Titas) · Uttara (DNCC Zone-1) ---
  {
    id: 'usr-gas-utt-off-22',
    userId: 'GAS-DNCC-00022',
    ekid: 'ekid-gas-utt-off-22',
    role: 'DEPT_OFFICER',
    displayName: 'Nazmul Hoque (Gas · Uttara)',
    phone: '+8801711000022',
    email: 'nazmul.gas@titas.gov.bd',
    nidHash: validatePorichoyNid('19871234500022009').nidHash,
    nidMasked: 'NID-****0022',
    employeeId: 'EMP-TITAS-2122',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'GAS_TITAS',
    departmentBadge: 'Gas (Titas) · Uttara',
    doptorSeatId: 'FIELD_DESCO_UTTARA',
    cityCorporation: 'DNCC',
    zone: 'Zone-1 (Uttara)',
    ward: 'Ward-01',
    citizenUctHash: null,
    landingRoute: '/portal/officer',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 18 * 86400 * 1000).toISOString(),
  },
  {
    id: 'usr-gas-utt-fld-23',
    userId: 'GAS-FLD-00023',
    ekid: 'ekid-gas-utt-fld-23',
    role: 'FIELD_WORKER',
    displayName: 'Mizanur Rahman (Gas Field · Uttara)',
    phone: '+8801711000023',
    email: 'mizanur.gas@titas.gov.bd',
    nidHash: validatePorichoyNid('19941234500023010').nidHash,
    nidMasked: 'NID-****0023',
    employeeId: 'EMP-TITAS-5123',
    isVerified: true,
    accountStatus: 'ACTIVE',
    department: 'GAS_TITAS',
    departmentBadge: 'Gas (Titas) Field · Uttara',
    doptorSeatId: 'FIELD_DESCO_UTTARA',
    cityCorporation: 'DNCC',
    zone: 'Zone-1 (Uttara)',
    ward: 'Ward-01',
    citizenUctHash: null,
    landingRoute: '/portal/field',
    passwordHash: hashPassword(INITIAL_DEMO_CREDENTIAL),
    createdAt: new Date(Date.now() - 18 * 86400 * 1000).toISOString(),
  },
];

export const SEEDED_ACCOUNTS = ACCOUNT_REGISTRY.slice(0, 7);

/**
 * Dual-isolation demo officers/field agents (Department × Zone), surfaced on the
 * login page so strict isolation is easy to test. Sign in with the User ID +
 * the demo password (default: Demo@2026).
 */
const DUAL_DEMO_USER_IDS = [
  'PWR-DNCC-00020',
  'PWR-FLD-00021',
  'GAS-DNCC-00022',
  'GAS-FLD-00023',
  'GRO-DNCC-00011',
  'FLD-DNCC-00012',
  'GRO-DSCC-00014',
  'FLD-DSCC-00015',
];
export const DEMO_JURISDICTION_ACCOUNTS = DUAL_DEMO_USER_IDS.map((uid) => {
  const a = ACCOUNT_REGISTRY.find((x) => x.userId === uid)!;
  return {
    userId: a.userId,
    role: a.role,
    displayName: a.displayName,
    department: a.department,
    departmentBadge: a.departmentBadge,
    cityCorporation: a.cityCorporation ?? null,
    zone: a.zone ?? null,
  };
});

// =============================================================================
// OTP Store (5-minute TTL) — Email OR Mobile channel
// =============================================================================

interface OtpRecord {
  otpHash: string;
  purpose: 'REGISTER' | 'RECOVERY';
  expiresAt: number;
}

const otpStore = new Map<string, OtpRecord>();

/** Normalize the OTP target for the chosen channel, or null if it is invalid. */
function normalizeOtpTarget(channel: OtpChannel, targetRaw: string): string | null {
  return channel === 'email' ? normalizeEmail(targetRaw) : normalizeBdPhone(targetRaw);
}

function otpKey(channel: OtpChannel, normalizedTarget: string, purpose: string): string {
  return `${channel}:${normalizedTarget}:${purpose}`;
}

function otpHashFor(channel: OtpChannel, normalizedTarget: string, purpose: string, code: string): string {
  return crypto.createHash('sha256').update(`${channel}:${normalizedTarget}:${purpose}:${code}`).digest('hex');
}

export interface IssueOtpResult {
  channel: OtpChannel;
  /** Masked phone or email the code was dispatched to. */
  maskedTarget: string;
  /** Kept for backward compatibility with the mobile-only callers. */
  maskedPhone: string;
  expiresInSeconds: number;
  /** For the email channel: whether Gmail SMTP actually accepted the message. */
  emailDelivered?: boolean;
  /** Only present outside production, so the sandbox flow stays usable. */
  sandboxVerificationCode?: string;
}

/**
 * Issues a 6-digit OTP for the chosen channel. For `email` it is sent over
 * Gmail SMTP (nodemailer); for `mobile` it rides the existing SMS/sandbox flow.
 */
export async function issueOtp(
  channel: OtpChannel,
  targetRaw: string,
  purpose: 'REGISTER' | 'RECOVERY'
): Promise<IssueOtpResult> {
  const normalized = normalizeOtpTarget(channel, targetRaw);
  if (!normalized) {
    throw new Error(
      channel === 'email'
        ? 'Enter a valid email address to receive the Email OTP.'
        : 'Enter a valid Bangladesh mobile number (+8801XXXXXXXXX or 01XXXXXXXXX).'
    );
  }

  if (purpose === 'RECOVERY') {
    const exists = ACCOUNT_REGISTRY.some((a) =>
      channel === 'email' ? a.email?.toLowerCase() === normalized : a.phone === normalized
    );
    if (!exists) {
      throw new Error(
        channel === 'email'
          ? 'No registered ekID account found for this email address.'
          : 'No registered ekID account found for this phone number.'
      );
    }
  }

  const code = String(crypto.randomInt(100000, 999999));
  otpStore.set(otpKey(channel, normalized, purpose), {
    otpHash: otpHashFor(channel, normalized, purpose, code),
    purpose,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  let emailDelivered: boolean | undefined;
  if (channel === 'email') {
    emailDelivered = await sendOtpEmail(normalized, code, purpose);
  }

  return {
    channel,
    maskedTarget: channel === 'email' ? maskEmail(normalized) : maskPhone(normalized),
    maskedPhone: channel === 'email' ? maskEmail(normalized) : maskPhone(normalized),
    expiresInSeconds: 300,
    ...(channel === 'email' ? { emailDelivered } : {}),
    ...(process.env.NODE_ENV !== 'production' ? { sandboxVerificationCode: code } : {}),
  };
}

export function verifyOtp(
  channel: OtpChannel,
  targetRaw: string,
  otpCode: string,
  purpose: 'REGISTER' | 'RECOVERY'
): boolean {
  const normalized = normalizeOtpTarget(channel, targetRaw);
  if (!normalized) return false;
  const key = otpKey(channel, normalized, purpose);
  const rec = otpStore.get(key);
  if (!rec || rec.expiresAt < Date.now()) return false;
  const actualHash = otpHashFor(channel, normalized, purpose, otpCode.trim());
  const ok = crypto.timingSafeEqual(Buffer.from(actualHash), Buffer.from(rec.otpHash));
  if (ok) {
    otpStore.delete(key);
  }
  return ok;
}

/** Mobile-channel convenience wrapper retained for the account-recovery flow. */
export function verifyPhoneOtp(
  phoneRaw: string,
  otpCode: string,
  purpose: 'REGISTER' | 'RECOVERY'
): boolean {
  return verifyOtp('mobile', phoneRaw, otpCode, purpose);
}

// =============================================================================
// Unified Registration, Login & Recovery
// =============================================================================

export interface RegisterInput {
  fullName: string;
  phone: string;
  email?: string;
  nidNumber: string;
  role: UserRole;
  password: string;
  confirmPassword: string;
  otpCode: string;
  /** Which channel the OTP was sent to and must be verified against. */
  otpChannel?: OtpChannel;
  department?: string;
  doptorSeatId?: string;
  employeeId?: string;
}

export function registerAccount(input: RegisterInput): {
  account: StoredAccount;
  user: AuthUser;
} {
  const fullName = input.fullName.trim();
  if (fullName.length < 3) {
    throw new Error('Full Name must be at least 3 characters.');
  }

  const otpChannel: OtpChannel = input.otpChannel === 'email' ? 'email' : 'mobile';

  // Phone is required for the Mobile OTP channel; optional (secondary) for Email.
  const normalizedPhone = normalizeBdPhone(input.phone);
  if (otpChannel === 'mobile' && !normalizedPhone) {
    throw new Error('Valid Bangladesh mobile number (+8801XXXXXXXXX) is required.');
  }
  if (normalizedPhone && ACCOUNT_REGISTRY.some((a) => a.phone === normalizedPhone)) {
    throw new Error('This phone number is already registered with an ekID account.');
  }

  // Email is required for the Email OTP channel; optional for Mobile.
  const normalizedEmail = input.email ? normalizeEmail(input.email) : null;
  if (otpChannel === 'email' && !normalizedEmail) {
    throw new Error('A valid email address is required to receive and verify the Email OTP.');
  }
  if (normalizedEmail && ACCOUNT_REGISTRY.some((a) => a.email?.toLowerCase() === normalizedEmail)) {
    throw new Error('This email address is already registered with an ekID account.');
  }

  // Verify the OTP against whichever channel the user chose.
  if (otpChannel === 'email') {
    if (!verifyOtp('email', normalizedEmail!, input.otpCode, 'REGISTER')) {
      throw new Error('Invalid or expired Email OTP code. Request a new OTP and verify.');
    }
  } else if (!verifyOtp('mobile', normalizedPhone!, input.otpCode, 'REGISTER')) {
    throw new Error('Invalid or expired Mobile OTP code. Request a new OTP and verify.');
  }

  const nidCheck = validatePorichoyNid(input.nidNumber);
  if (!nidCheck.valid) {
    throw new Error('NID must be a valid 10-digit Smart NID or 17-digit NID number.');
  }

  if (input.password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  if (input.password !== input.confirmPassword) {
    throw new Error('Password and Confirm Password do not match.');
  }

  const role = input.role;
  const isCitizen = role === 'CITIZEN';
  if (!isCitizen) {
    if (!input.department?.trim() || !input.doptorSeatId?.trim() || !input.employeeId?.trim()) {
      throw new Error(
        'Official roles require Department/Ministry, Doptor Seat ID, and Official Employee ID.'
      );
    }
  }

  const suffix = String(crypto.randomInt(10000, 99999));
  const prefix = isCitizen
    ? 'CIT'
    : role === 'TRIAGE_OFFICER'
      ? 'TRG'
      : role === 'FIELD_WORKER'
        ? 'FLD'
        : role === 'DEPT_OFFICER'
          ? 'GRO'
          : role === 'DEPT_HEAD'
            ? 'DHD'
            : role === 'CABINET'
              ? 'CAB'
              : 'ADM';

  const userId = `${prefix}-2026-${suffix}`;
  const ekid = `ekid-${prefix.toLowerCase()}-${suffix}`;
  const citizenUctHash = isCitizen
    ? `uct-${crypto.createHash('sha256').update(`${userId}:${nidCheck.nidHash}`).digest('hex').slice(0, 12)}`
    : null;

  const account: StoredAccount = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    ekid,
    role,
    displayName: fullName,
    phone: normalizedPhone ?? '',
    email: normalizedEmail ?? input.email?.trim() ?? null,
    nidHash: nidCheck.nidHash,
    nidMasked: nidCheck.nidMasked,
    employeeId: isCitizen ? null : input.employeeId!.trim(),
    isVerified: isCitizen,
    accountStatus: isCitizen ? 'ACTIVE' : 'PENDING_ADMIN_APPROVAL',
    department: isCitizen ? null : input.department!.trim(),
    departmentBadge: isCitizen ? null : input.department!.trim(),
    doptorSeatId: isCitizen ? null : input.doptorSeatId!.trim(),
    citizenUctHash,
    landingRoute: ROLE_LANDING_ROUTE[role],
    passwordHash: hashPassword(input.password),
    createdAt: new Date().toISOString(),
  };

  ACCOUNT_REGISTRY.push(account);
  return { account, user: toPublicAuthUser(account) };
}

export function recoverAccountByOtp(input: {
  phone: string;
  otpCode: string;
  newPassword: string;
}): { userId: string; ekid: string; displayName: string; role: UserRole } {
  const normalized = normalizeBdPhone(input.phone);
  if (!normalized) {
    throw new Error('Enter a valid Bangladesh mobile number.');
  }
  if (!verifyPhoneOtp(normalized, input.otpCode, 'RECOVERY')) {
    throw new Error('Invalid or expired OTP code.');
  }
  if (input.newPassword.length < 8) {
    throw new Error('New password must be at least 8 characters.');
  }
  const account = ACCOUNT_REGISTRY.find((a) => a.phone === normalized);
  if (!account) {
    throw new Error('Account not found for this phone number.');
  }
  account.passwordHash = hashPassword(input.newPassword);
  return {
    userId: account.userId,
    ekid: account.ekid,
    displayName: account.displayName,
    role: account.role,
  };
}

export function listRegisteredUsersForAdmin(): RegisteredUserSummary[] {
  return ACCOUNT_REGISTRY.map((a) => ({
    id: a.id,
    userId: a.userId,
    ekid: a.ekid,
    fullName: a.displayName,
    phoneMasked: maskPhone(a.phone),
    email: a.email,
    nidMasked: a.nidMasked,
    role: a.role,
    department: a.department,
    doptorSeatId: a.doptorSeatId,
    employeeId: a.employeeId,
    isVerified: a.isVerified,
    accountStatus: a.accountStatus,
    createdAt: a.createdAt,
  }));
}

export function verifyOfficialAccount(input: {
  targetId: string;
  approve: boolean;
  doptorSeatId?: string;
}): RegisteredUserSummary {
  const account = ACCOUNT_REGISTRY.find((a) => a.id === input.targetId || a.userId === input.targetId);
  if (!account) {
    throw new Error('Registered user account not found.');
  }
  if (input.doptorSeatId?.trim()) {
    account.doptorSeatId = input.doptorSeatId.trim();
  }
  account.isVerified = input.approve;
  account.accountStatus = input.approve ? 'ACTIVE' : 'SUSPENDED';

  return {
    id: account.id,
    userId: account.userId,
    ekid: account.ekid,
    fullName: account.displayName,
    phoneMasked: maskPhone(account.phone),
    email: account.email,
    nidMasked: account.nidMasked,
    role: account.role,
    department: account.department,
    doptorSeatId: account.doptorSeatId,
    employeeId: account.employeeId,
    isVerified: account.isVerified,
    accountStatus: account.accountStatus,
    createdAt: account.createdAt,
  };
}

// =============================================================================
// JWT & Session Verification
// =============================================================================

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signJwt(user: AuthUser): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.ekid,
      userId: user.userId,
      id: user.id,
      role: user.role,
      displayName: user.displayName,
      department: user.department,
      doptorSeatId: user.doptorSeatId,
      citizenUctHash: user.citizenUctHash,
      landingRoute: user.landingRoute,
      isVerified: user.isVerified,
      accountStatus: user.accountStatus,
      cityCorporation: user.cityCorporation ?? null,
      zone: user.zone ?? null,
      ward: user.ward ?? null,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    })
  );
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest()
  );
  return `${header}.${payload}.${signature}`;
}

export function verifyJwt(token: string): AuthUser | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, payload, sig] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(payload)) as AuthUser & { exp: number; sub?: string };
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      id: decoded.id,
      userId: decoded.userId,
      ekid: decoded.sub ?? decoded.ekid,
      role: decoded.role,
      displayName: decoded.displayName,
      department: decoded.department,
      doptorSeatId: decoded.doptorSeatId,
      citizenUctHash: decoded.citizenUctHash,
      landingRoute: decoded.landingRoute,
      isVerified: decoded.isVerified,
      accountStatus: decoded.accountStatus,
      cityCorporation: decoded.cityCorporation ?? null,
      zone: decoded.zone ?? null,
      ward: decoded.ward ?? null,
    };
  } catch {
    return null;
  }
}

export function authenticateByCredentials(
  userIdInput: string,
  password: string
): { ok: true; user: AuthUser } | { ok: false; status: 401 | 403; error: string } {
  const trimmed = userIdInput.trim();
  const normalized = trimmed.toLowerCase();
  const normalizedPhone = normalizeBdPhone(trimmed);

  const account = ACCOUNT_REGISTRY.find(
    (a) =>
      a.userId.toLowerCase() === normalized ||
      a.ekid.toLowerCase() === normalized ||
      (a.doptorSeatId && a.doptorSeatId.toLowerCase() === normalized) ||
      (normalizedPhone && a.phone === normalizedPhone)
  );
  if (!account || !verifyPassword(password, account.passwordHash)) {
    return { ok: false, status: 401, error: 'Invalid User ID / ekID or password.' };
  }
  if (account.accountStatus === 'PENDING_ADMIN_APPROVAL') {
    return {
      ok: false,
      status: 403,
      error: `Account ${account.userId} is pending System Administrator verification before sign-in.`,
    };
  }
  if (account.accountStatus === 'SUSPENDED') {
    return {
      ok: false,
      status: 403,
      error: `Account ${account.userId} has been suspended by System Administration.`,
    };
  }
  return { ok: true, user: toPublicAuthUser(account) };
}

export function authenticateDemoRole(role: UserRole): AuthUser | null {
  const account = SEEDED_ACCOUNTS.find((a) => a.role === role);
  if (!account) return null;
  return toPublicAuthUser(account);
}

export function toPublicAuthUser(account: StoredAccount): AuthUser {
  return {
    id: account.id,
    userId: account.userId,
    ekid: account.ekid,
    role: account.role,
    displayName: account.displayName,
    department: account.department,
    doptorSeatId: account.doptorSeatId,
    citizenUctHash: account.citizenUctHash,
    landingRoute: account.landingRoute,
    isVerified: account.isVerified,
    accountStatus: account.accountStatus,
    cityCorporation: account.cityCorporation ?? null,
    zone: account.zone ?? null,
    ward: account.ward ?? null,
  };
}

function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractAuthContext(
  req: Request
): { user: AuthUser; via: 'bearer' | 'cookie' } | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const user = verifyJwt(token);
    if (user) return { user, via: 'bearer' };
  }
  const cookieToken = parseCookie(req.headers.cookie, AUTH_COOKIE_NAME);
  if (cookieToken) {
    const user = verifyJwt(cookieToken);
    if (user) return { user, via: 'cookie' };
  }
  return null;
}

export function extractAuthUser(req: Request): AuthUser | null {
  return extractAuthContext(req)?.user ?? null;
}

function passesCsrfCheck(req: Request, via: 'bearer' | 'cookie'): boolean {
  if (via === 'bearer') return true;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return true;
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host.split(',')[0].trim();
    } catch {
      return false;
    }
  }
  return false;
}

export function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=43200; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const ctx = extractAuthContext(req);
  if (!ctx) {
    res.status(401).json({ error: 'Authentication required. Please sign in via ekID or Demo Role Access.' });
    return;
  }
  if (!passesCsrfCheck(req, ctx.via)) {
    res.status(403).json({ error: 'Cross-site request rejected.' });
    return;
  }
  req.authUser = ctx.user;
  next();
}

export function requireRoles(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const ctx = extractAuthContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!passesCsrfCheck(req, ctx.via)) {
      res.status(403).json({ error: 'Cross-site request rejected.' });
      return;
    }
    if (!allowedRoles.includes(ctx.user.role)) {
      res.status(403).json({
        error: `Access denied for role ${ctx.user.role}. Redirecting to ${ctx.user.landingRoute}.`,
        redirectTo: ctx.user.landingRoute,
      });
      return;
    }
    req.authUser = ctx.user;
    next();
  };
}
