// =============================================================================
// Service department (work-type) taxonomy — the second isolation axis.
//
// Every grievance is routed to exactly one service department (what KIND of work
// it is: electricity, gas, water, roads…). Combined with the Dhaka zone, this
// gives strict dual isolation: an officer sees only their department AND zone.
// =============================================================================

import type { ServiceDepartment } from '../shared/types.ts';

export type { ServiceDepartment };

export const SERVICE_DEPARTMENTS: Record<ServiceDepartment, { en: string; bn: string }> = {
  POWER_DESCO: { en: 'Power (DESCO/DPDC)', bn: 'বিদ্যুৎ (ডেসকো/ডিপিডিসি)' },
  GAS_TITAS: { en: 'Gas (Titas)', bn: 'গ্যাস (তিতাস)' },
  WATER_WASA: { en: 'Water & Sewerage (WASA)', bn: 'পানি ও পয়ঃনিষ্কাশন (ওয়াসা)' },
  LGD_ROADS: { en: 'Roads, Drainage & Waste (LGD)', bn: 'সড়ক, নর্দমা ও বর্জ্য (এলজিডি)' },
  HEALTH: { en: 'Health (DGHS)', bn: 'স্বাস্থ্য (ডিজিএইচএস)' },
  LAND: { en: 'Land', bn: 'ভূমি' },
  TRANSPORT_BRTA: { en: 'Transport (BRTA)', bn: 'পরিবহন (বিআরটিএ)' },
  GENERAL_ADMIN: { en: 'General / District Admin', bn: 'সাধারণ / জেলা প্রশাসন' },
};

export function isServiceDepartment(x: unknown): x is ServiceDepartment {
  return typeof x === 'string' && x in SERVICE_DEPARTMENTS;
}

/** Map a raw AI agency code to a canonical service department (specific codes only). */
function fromAgencyCode(agencyCode: string | undefined): ServiceDepartment | null {
  switch ((agencyCode || '').toUpperCase()) {
    case 'DESCO':
    case 'DPDC':
    case 'POWER_DIV':
    case 'POWER_DESCO':
      return 'POWER_DESCO';
    case 'TITAS':
    case 'GAS':
    case 'GAS_TITAS':
      return 'GAS_TITAS';
    case 'DHAKA_WASA':
    case 'WASA':
    case 'WATER_WASA':
      return 'WATER_WASA';
    case 'LGD':
    case 'LGED':
    case 'DNCC':
    case 'DSCC':
    case 'RHD':
    case 'LGD_ROADS':
      return 'LGD_ROADS';
    case 'HEALTH':
      return 'HEALTH';
    case 'LAND':
      return 'LAND';
    case 'BRTA':
    case 'TRANSPORT_BRTA':
      return 'TRANSPORT_BRTA';
    default:
      return null;
  }
}

const KEYWORDS: Array<{ dept: ServiceDepartment; re: RegExp }> = [
  {
    dept: 'POWER_DESCO',
    re: /(electric|electricity|\bpower\b|current|load.?shed|transformer|voltage|meter reading|বিদ্যুৎ|বিদ্যুত|কারেন্ট|লোডশেড|ট্রান্সফরমার|মিটার|বৈদ্যুতিক)/i,
  },
  { dept: 'GAS_TITAS', re: /(\bgas\b|titas|cylinder|chula|গ্যাস|তিতাস|সিলিন্ডার|চুলা)/i },
  {
    dept: 'WATER_WASA',
    re: /(\bwater\b|wasa|\bpani\b|sewer|sewerage|supply line|drinking water|পানি|পানির|ওয়াসা|পয়ঃ|সুয়ারেজ|সাপ্লাই)/i,
  },
  {
    dept: 'LGD_ROADS',
    re: /(\broad\b|rasta|pothole|\bgorto\b|\bdrain\b|manhole|garbage|dustbin|waste|footpath|waterlog|জলাবদ্ধ|রাস্তা|সড়ক|গর্ত|নর্দমা|ড্রেন|ম্যানহোল|ময়লা|আবর্জনা|ডাস্টবিন|বর্জ্য|ফুটপাত)/i,
  },
  {
    dept: 'HEALTH',
    re: /(hospital|clinic|\bhealth\b|doctor|dengue|mosquito|স্বাস্থ্য|হাসপাতাল|ক্লিনিক|ডাক্তার|ডেঙ্গু|মশা)/i,
  },
  { dept: 'LAND', re: /(\bland\b|jomi|mutation|khatian|dolil|namjari|ভূমি|জমি|নামজারি|খতিয়ান|দলিল)/i },
  {
    dept: 'TRANSPORT_BRTA',
    re: /(brta|driving license|fitness|\bbus\b|rickshaw|গাড়ি|লাইসেন্স|বিআরটিএ|বাস|রিকশা)/i,
  },
];

/**
 * Resolve the canonical service department for a grievance from the AI agency
 * code, refined by keyword matching on the complaint text so routing is
 * meaningful even on the rule-based fallback (which emits a generic code).
 */
export function resolveServiceDepartment(agencyCode: string | undefined, text: string): ServiceDepartment {
  const fromCode = fromAgencyCode(agencyCode);
  if (fromCode) return fromCode;
  const hay = text || '';
  for (const { dept, re } of KEYWORDS) {
    if (re.test(hay)) return dept;
  }
  return 'GENERAL_ADMIN';
}
