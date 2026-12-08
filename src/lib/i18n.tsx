import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/* ===========================================================================
   Global language context (English / Bangla)
   ---------------------------------------------------------------------------
   Usage inside any component:

     import { useLang } from '../lib/i18n';
     const { t, lang } = useLang();

     // Inline pair form (preferred for one-off UI strings):
     <h2>{t('National Disaster Surge Monitor', 'জাতীয় দুর্যোগ সার্জ মনিটর')}</h2>

     // Keyed form for repeated enum labels (status / tier / role):
     <span>{t(`status.${complaint.status}`)}</span>

   Dynamic backend data (grievance text, tracking codes, IDs, names) must NOT
   be wrapped — only static labels, headings, buttons, statuses and badges.
   =========================================================================== */

export type Lang = 'en' | 'bn';

const STORAGE_KEY = 'nagorik.lang';

/**
 * Keyed dictionary for strings that repeat across many views — chiefly the
 * enum labels that are rendered dynamically (e.g. `t(`status.${c.status}`)`).
 * One-off strings are translated inline via `t('English', 'বাংলা')`.
 */
const DICT: Record<string, { en: string; bn: string }> = {
  // Complaint statuses (mirror STATUS_LABELS in lib/api.ts)
  'status.SUBMITTED': { en: 'Submitted', bn: 'জমা দেওয়া হয়েছে' },
  'status.ROUTED': { en: 'Routed to Seat', bn: 'দপ্তরে প্রেরিত' },
  'status.TRANSFERRED': { en: 'Transferred', bn: 'স্থানান্তরিত' },
  'status.ARBITRATION_LOCKED': { en: 'Arbitration Locked', bn: 'মধ্যস্থতায় স্থগিত' },
  'status.IN_PROGRESS': { en: 'In Progress', bn: 'চলমান' },
  'status.HOLD_REQUESTED': { en: 'Hold Pending Approval', bn: 'অনুমোদনের অপেক্ষায় স্থগিত' },
  'status.ON_HOLD_PROCUREMENT': { en: 'Procurement Hold', bn: 'ক্রয়প্রক্রিয়াজনিত স্থগিত' },
  'status.DISASTER_SLA_SUSPENDED': { en: 'Disaster SLA Paused', bn: 'দুর্যোগকালীন এসএলএ স্থগিত' },
  'status.PENDING_CITIZEN_VERIFY': { en: 'Pending Two-Key Verify', bn: 'দ্বৈত-যাচাইয়ের অপেক্ষায়' },
  'status.CONTESTED_BY_OFFICER': { en: 'Officer Rebuttal', bn: 'কর্মকর্তার আপত্তি' },
  'status.ESCALATED_TO_CABINET': { en: 'Escalated to Cabinet', bn: 'মন্ত্রিপরিষদে উত্থাপিত' },
  'status.UNFOUNDED_CLEARED': { en: 'Unfounded (Cleared)', bn: 'ভিত্তিহীন (নিষ্পত্তিকৃত)' },
  'status.CLOSED': { en: 'Closed (Verified)', bn: 'নিষ্পন্ন (যাচাইকৃত)' },

  // Urgency tiers (mirror TIER_LABELS in lib/api.ts)
  'tier.P1_EMERGENCY': { en: 'P1 Emergency', bn: 'পি১ জরুরি' },
  'tier.P2_URGENT': { en: 'P2 Urgent', bn: 'পি২ অতীব জরুরি' },
  'tier.P3_STANDARD': { en: 'P3 Standard', bn: 'পি৩ সাধারণ' },
  'tier.P4_INFRASTRUCTURE': { en: 'P4 Infrastructure', bn: 'পি৪ অবকাঠামো' },

  // Roles
  'role.CITIZEN': { en: 'Citizen', bn: 'নাগরিক' },
  'role.TRIAGE_OFFICER': { en: 'Triage Officer', bn: 'ট্রায়াজ কর্মকর্তা' },
  'role.FIELD_WORKER': { en: 'Field Worker', bn: 'মাঠকর্মী' },
  'role.DEPT_OFFICER': { en: 'Department Officer', bn: 'দপ্তর কর্মকর্তা' },
  'role.DEPT_HEAD': { en: 'Department Head', bn: 'দপ্তর প্রধান' },
  'role.CABINET': { en: 'Cabinet', bn: 'মন্ত্রিপরিষদ' },
  'role.SYSTEM_ADMIN': { en: 'System Admin', bn: 'সিস্টেম অ্যাডমিন' },

  // Field worker progress status
  'fieldStatus.ASSIGNED': { en: 'Assigned', bn: 'বরাদ্দকৃত' },
  'fieldStatus.EN_ROUTE': { en: 'En Route', bn: 'পথে রয়েছে' },
  'fieldStatus.ON_SITE_WORKING': { en: 'On Site - Working', bn: 'সাইটে - কাজ চলছে' },
  'fieldStatus.BLOCKED': { en: 'Blocked', bn: 'বাধাপ্রাপ্ত' },

  // Account status
  'acct.ACTIVE': { en: 'Active', bn: 'সক্রিয়' },
  'acct.PENDING_ADMIN_APPROVAL': { en: 'Pending Approval', bn: 'অনুমোদনের অপেক্ষায়' },
  'acct.SUSPENDED': { en: 'Suspended', bn: 'স্থগিত' },
};

/** Translate. Two forms:
 *  - `t('English', 'বাংলা')` — inline pair.
 *  - `t('some.key')` — dictionary lookup (falls back to the key text itself).
 */
export type TFn = (enOrKey: string, bn?: string) => string;

interface LanguageContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  toggleLang: () => void;
  t: TFn;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function readInitialLang(): Lang {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'bn' || stored === 'en') return stored;
  } catch {
    /* localStorage unavailable (private mode) — fall through to default */
  }
  return 'en';
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readInitialLang);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore persistence failures */
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);
  const toggleLang = useCallback(
    () => setLangState((prev) => (prev === 'en' ? 'bn' : 'en')),
    [],
  );

  const t = useCallback<TFn>(
    (enOrKey, bn) => {
      if (bn !== undefined) {
        return lang === 'bn' ? bn : enOrKey;
      }
      const entry = DICT[enOrKey];
      if (entry) return lang === 'bn' ? entry.bn : entry.en;
      return enOrKey; // unknown key → show the given text as-is
    },
    [lang],
  );

  const value = useMemo<LanguageContextValue>(
    () => ({ lang, setLang, toggleLang, t }),
    [lang, setLang, toggleLang, t],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLang(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLang must be used within a LanguageProvider');
  }
  return ctx;
}

/** Convenience hook when a component only needs the translate function. */
export function useT(): TFn {
  return useLang().t;
}
