import React, { useEffect, useState } from 'react';
import { KeyRound, LogIn, MapPin, ShieldCheck, Smartphone } from 'lucide-react';
import { api, type JurisdictionDemoAccount } from '../lib/api';
import { useLang } from '../lib/i18n';
import type { AuthUser, PortalRoute, UserRole } from '../shared/types';

export interface DemoRoleItem {
  id: string;
  role: UserRole;
  ekid: string;
  userId: string;
  roleTitle: string;
  personName: string;
  department?: string;
  targetRoute: PortalRoute;
}

export const DEMO_ROLES: DemoRoleItem[] = [
  {
    id: 'citizen',
    role: 'CITIZEN',
    ekid: 'ekid-nusrat-01',
    userId: 'CIT-2026-00001',
    roleTitle: 'Citizen',
    personName: 'Nusrat Jahan Mim',
    targetRoute: '/portal/citizen',
  },
  {
    id: 'triage',
    role: 'TRIAGE_OFFICER',
    ekid: 'ekid-tariqul-02',
    userId: 'TRG-2026-00002',
    roleTitle: 'Triage Officer',
    personName: 'Tariqul Islam',
    targetRoute: '/portal/triage',
  },
  {
    id: 'field',
    role: 'FIELD_WORKER',
    ekid: 'ekid-kamrul-03',
    userId: 'FLD-2026-00003',
    roleTitle: 'Field Worker',
    personName: 'Kamrul Hasan',
    department: 'LGD',
    targetRoute: '/portal/field',
  },
  {
    id: 'dept_officer',
    role: 'DEPT_OFFICER',
    ekid: 'ekid-farhana-04',
    userId: 'GRO-2026-00004',
    roleTitle: 'Department Officer',
    personName: 'Farhana Yasmin',
    department: 'LGD',
    targetRoute: '/portal/officer',
  },
  {
    id: 'dept_head',
    role: 'DEPT_HEAD',
    ekid: 'ekid-mahmudul-05',
    userId: 'DHD-2026-00005',
    roleTitle: 'Department Head',
    personName: 'Engr. Mahmudul Haque',
    department: 'LGD',
    targetRoute: '/portal/dept-head',
  },
  {
    id: 'cabinet',
    role: 'CABINET',
    ekid: 'ekid-shahriar-06',
    userId: 'CAB-2026-00006',
    roleTitle: 'High Authority / Cabinet',
    personName: 'Dr. Shahriar Kabir',
    targetRoute: '/portal/cabinet',
  },
  {
    id: 'sys_admin',
    role: 'SYSTEM_ADMIN',
    ekid: 'ekid-faysal-07',
    userId: 'ADM-2026-00007',
    roleTitle: 'System Administrator',
    personName: 'Faysal Mahmud (Admin)',
    targetRoute: '/portal/admin',
  },
];

// Bangla display labels for the demo role tiles (English stays in DEMO_ROLES).
const ROLE_TITLE_BN: Record<string, string> = {
  CITIZEN: 'নাগরিক',
  TRIAGE_OFFICER: 'ট্রায়াজ কর্মকর্তা',
  FIELD_WORKER: 'মাঠকর্মী',
  DEPT_OFFICER: 'দপ্তর কর্মকর্তা',
  DEPT_HEAD: 'দপ্তর প্রধান',
  CABINET: 'উচ্চ কর্তৃপক্ষ / মন্ত্রিপরিষদ',
  SYSTEM_ADMIN: 'সিস্টেম প্রশাসক',
};

// Role → flat-illustration avatar in /assets/roles/
export const ROLE_IMG: Record<UserRole, string> = {
  CITIZEN: 'citizen',
  TRIAGE_OFFICER: 'triage',
  FIELD_WORKER: 'field',
  DEPT_OFFICER: 'officer',
  DEPT_HEAD: 'dept-head',
  CABINET: 'cabinet',
  SYSTEM_ADMIN: 'admin',
};

interface RoleAccessViewProps {
  currentUser: AuthUser | null;
  prefillUserId?: string;
  onAuthenticated: (user: AuthUser, token: string) => void;
  onNavigateRegister: () => void;
}

export const RoleAccessView: React.FC<RoleAccessViewProps> = ({
  currentUser,
  prefillUserId,
  onAuthenticated,
  onNavigateRegister,
}) => {
  const { t } = useLang();
  const [userId, setUserId] = useState(prefillUserId || 'ekid-kamrul-03');
  const [password, setPassword] = useState('');
  const [busyRole, setBusyRole] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Forgot User ID / Password via Phone OTP recovery panel
  const [showRecovery, setShowRecovery] = useState(false);
  const [recPhone, setRecPhone] = useState('+8801711000001');
  const [recOtp, setRecOtp] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recNotice, setRecNotice] = useState<string | null>(null);
  const [recBusy, setRecBusy] = useState(false);

  const [dualAccounts, setDualAccounts] = useState<JurisdictionDemoAccount[]>([]);

  useEffect(() => {
    if (prefillUserId) setUserId(prefillUserId);
  }, [prefillUserId]);

  useEffect(() => {
    let active = true;
    api
      .authMe()
      .then((r) => {
        if (active) setDualAccounts(r.jurisdictionDemoAccounts ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const fillLogin = (uid: string) => {
    setUserId(uid);
    setPassword('Demo@2026');
    setErrorMsg(null);
  };

  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFormBusy(true);
    try {
      const { user, token } = await api.login(userId, password);
      onAuthenticated(user, token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Sign-in failed', 'সাইন ইন ব্যর্থ হয়েছে'));
    } finally {
      setFormBusy(false);
    }
  };

  const handleDemoLogin = async (roleItem: DemoRoleItem) => {
    setErrorMsg(null);
    setBusyRole(roleItem.id);
    try {
      const { user, token } = await api.demoLogin(roleItem.role);
      onAuthenticated(user, token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Demo login failed', 'ডেমো লগইন ব্যর্থ হয়েছে'));
    } finally {
      setBusyRole(null);
    }
  };

  const handleSendRecoveryOtp = async () => {
    setErrorMsg(null);
    setRecNotice(null);
    setRecBusy(true);
    try {
      const res = await api.sendOtp(recPhone, 'RECOVERY');
      setRecNotice(
        `${t('Recovery OTP sent to', 'পুনরুদ্ধার ওটিপি পাঠানো হয়েছে')} ${res.maskedPhone}.${
          res.sandboxVerificationCode
            ? ` (${t('Sandbox OTP', 'স্যান্ডবক্স ওটিপি')}: ${res.sandboxVerificationCode})`
            : ''
        }`
      );
      if (res.sandboxVerificationCode) setRecOtp(res.sandboxVerificationCode);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('Failed to send recovery OTP.', 'পুনরুদ্ধার ওটিপি পাঠাতে ব্যর্থ হয়েছে।')
      );
    } finally {
      setRecBusy(false);
    }
  };

  const handleRecoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setRecBusy(true);
    try {
      const res = await api.recoverAccount({
        phone: recPhone,
        otpCode: recOtp,
        newPassword: recNewPassword,
      });
      setUserId(res.userId);
      setPassword(recNewPassword);
      setRecNotice(
        `${t('Password updated for', 'পাসওয়ার্ড হালনাগাদ হয়েছে —')} ${res.displayName}. ${t('Your User ID is', 'আপনার ইউজার আইডি')} ${res.userId} (${res.ekid}).`
      );
      setShowRecovery(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Recovery failed.', 'পুনরুদ্ধার ব্যর্থ হয়েছে।'));
    } finally {
      setRecBusy(false);
    }
  };

  return (
    <div className="max-w-[1120px] mx-auto py-3 space-y-8">
      {/* Hero Intro Block */}
      <section className="flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-[1.15] text-balance">
            {t(
              'One-Stop National Citizen Grievance & Accountability System',
              'ওয়ান-স্টপ জাতীয় নাগরিক অভিযোগ ও জবাবদিহি ব্যবস্থা'
            )}
          </h1>
          <p className="text-sm text-slate-600 max-w-xl">
            {t(
              'Report a problem, track it in real time, and verify the fix — all with your verified ekID.',
              'একটি সমস্যা জানান, বাস্তব সময়ে অগ্রগতি অনুসরণ করুন এবং সমাধান যাচাই করুন — সবই আপনার যাচাইকৃত ইকেআইডি দিয়ে।'
            )}
          </p>
        </div>
        <img
          src="/assets/illustrations/submit-complaint.jpeg"
          alt=""
          aria-hidden="true"
          loading="lazy"
          className="animate-float hidden md:block h-40 lg:h-44 w-auto object-contain mix-blend-multiply select-none shrink-0"
        />
      </section>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {recNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-[#D5E8E0] text-xs text-[#006A4E]">
          {recNotice}
        </div>
      )}

      {/* Split Auth Workspace: Verified User ID + Password Form & Demo Role Access */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white border border-[#D5E8E0] rounded-2xl p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#006A4E]" />
              {t('Unified User ID / ekID Sign-In', 'একীভূত ইউজার আইডি / ইকেআইডি সাইন ইন')}
            </h2>
            <p className="text-xs text-slate-500">
              {t('Sign in with your User ID (', 'সাইন ইন করুন আপনার ইউজার আইডি (')}
              <span className="font-mono">CIT-2026-…</span>
              {t('), ekID, Doptor Seat ID, or phone number.', '), ইকেআইডি, দপ্তর আসন আইডি, বা ফোন নম্বর দিয়ে।')}
            </p>
          </div>

          {!showRecovery ? (
            <form onSubmit={handleCredentialLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('User ID / ekID / Doptor Seat ID', 'ইউজার আইডি / ইকেআইডি / দপ্তর আসন আইডি')}
                </label>
                <input
                  type="text"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder={t('e.g., CIT-2026-00001 or ekid-nusrat-01', 'যেমন, CIT-2026-00001 বা ekid-nusrat-01')}
                  required
                  className="w-full text-sm font-mono border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">{t('Password', 'পাসওয়ার্ড')}</label>
                  <button
                    type="button"
                    onClick={() => setShowRecovery(true)}
                    className="text-[11px] font-medium text-[#006A4E] hover:underline"
                  >
                    {t('Forgot User ID / Password via Phone OTP?', 'ফোন ওটিপির মাধ্যমে ইউজার আইডি / পাসওয়ার্ড ভুলে গেছেন?')}
                  </button>
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('Enter account password', 'অ্যাকাউন্টের পাসওয়ার্ড লিখুন')}
                  required
                  className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
                />
              </div>

              <button
                type="submit"
                disabled={formBusy}
                className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                {formBusy
                  ? t('Verifying Credentials...', 'তথ্য যাচাই করা হচ্ছে...')
                  : t('Sign In & Open Portal', 'সাইন ইন করে পোর্টাল খুলুন')}
              </button>

              {dualAccounts.length > 0 && (
                <div className="mt-2 rounded-xl border border-[#D5E8E0] bg-[#F7FAF8] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#006A4E] uppercase tracking-wide mb-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {t('Strict Dual-Isolation Demo Logins', 'কঠোর দ্বৈত-পৃথকীকরণ ডেমো লগইন')}
                  </div>
                  <p className="text-[11px] text-slate-500 mb-2">
                    {t(
                      'Each officer sees ONLY their Department + Zone. Click to fill, then Sign In (password Demo@2026).',
                      'প্রতিটি কর্মকর্তা শুধু তাদের দপ্তর + এলাকা দেখেন। ফিল করতে ক্লিক করুন, তারপর সাইন ইন (পাসওয়ার্ড Demo@2026)।',
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {dualAccounts.map((a) => (
                      <button
                        key={a.userId}
                        type="button"
                        onClick={() => fillLogin(a.userId)}
                        className="text-left rounded-lg border border-[#D5E8E0] bg-white hover:border-[#006A4E] hover:bg-[#006A4E]/5 px-2.5 py-1.5 transition-colors"
                      >
                        <div className="text-[11px] font-semibold text-slate-800 truncate">
                          {a.departmentBadge || a.department}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {a.role === 'FIELD_WORKER' ? t('Field Agent', 'ফিল্ড এজেন্ট') : t('Officer', 'কর্মকর্তা')}
                          {' · '}
                          {a.cityCorporation} · {a.zone}
                        </div>
                        <div className="text-[10px] font-mono text-[#006A4E] truncate">{a.userId}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleRecoverSubmit} className="space-y-3 bg-[#F7FAF8] border border-[#D5E8E0] rounded-xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#006A4E]">
                  {t('Phone OTP Recovery', 'ফোন ওটিপি পুনরুদ্ধার')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowRecovery(false)}
                  className="text-[11px] text-slate-500 hover:text-slate-800"
                >
                  {t('Back to Login', 'লগইনে ফিরে যান')}
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="tel"
                  value={recPhone}
                  onChange={(e) => setRecPhone(e.target.value)}
                  placeholder="+8801711000001"
                  required
                  className="flex-1 text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                />
                <button
                  type="button"
                  disabled={recBusy}
                  onClick={handleSendRecoveryOtp}
                  className="px-3 py-2 text-xs font-semibold text-[#006A4E] bg-white border border-[#D5E8E0] rounded-lg inline-flex items-center gap-1"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  {t('Send OTP', 'ওটিপি পাঠান')}
                </button>
              </div>
              <input
                type="text"
                value={recOtp}
                onChange={(e) => setRecOtp(e.target.value)}
                placeholder={t('6-digit OTP code', '৬-সংখ্যার ওটিপি কোড')}
                required
                className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
              />
              <input
                type="password"
                minLength={8}
                value={recNewPassword}
                onChange={(e) => setRecNewPassword(e.target.value)}
                placeholder={t('New password (min 8 chars)', 'নতুন পাসওয়ার্ড (সর্বনিম্ন ৮ অক্ষর)')}
                required
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
              />
              <button
                type="submit"
                disabled={recBusy}
                className="w-full py-2 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-lg"
              >
                {t('Reset Password & Retrieve User ID', 'পাসওয়ার্ড রিসেট করে ইউজার আইডি পুনরুদ্ধার করুন')}
              </button>
            </form>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">{t('Need an account?', 'অ্যাকাউন্ট প্রয়োজন?')}</span>
            <button
              type="button"
              onClick={onNavigateRegister}
              className="font-semibold text-[#006A4E] hover:underline"
            >
              {t('Register with NID & OTP →', 'এনআইডি ও ওটিপি দিয়ে নিবন্ধন করুন →')}
            </button>
          </div>
        </section>

        {/* Demo Role Access Card */}
        <section className="lg:col-span-7 bg-white border border-[#D5E8E0] rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              {t('Demo Role Access', 'ডেমো রোল অ্যাক্সেস')}
            </h2>
            <div className="text-xs text-slate-500 font-mono">
              {t('Password:', 'পাসওয়ার্ড:')} <span className="text-slate-700 font-medium">Demo@2026</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {DEMO_ROLES.map((role) => {
              const isSelected = currentUser?.role === role.role;
              const isBusy = busyRole === role.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  disabled={busyRole !== null}
                  onClick={() => handleDemoLogin(role)}
                  className={`group text-left rounded-xl px-4 py-3.5 border transition-colors flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'border-[#006A4E] bg-[#F7FAF8]'
                      : 'border-slate-200 bg-white hover:border-[#006A4E]/60 hover:bg-[#F7FAF8]'
                  }`}
                >
                  <div className="w-14 h-14 shrink-0 overflow-hidden rounded-xl bg-white border border-[#D5E8E0] shadow-sm">
                    <img
                      src={`/assets/roles/${ROLE_IMG[role.role]}.jpeg`}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900">
                      {t(role.roleTitle, ROLE_TITLE_BN[role.role] ?? role.roleTitle)}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      <span>{role.personName}</span>
                      {role.department && (
                        <>
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span className="text-[#006A4E] font-medium">{role.department}</span>
                        </>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {role.userId} · {role.targetRoute}
                    </div>
                  </div>
                  <LogIn
                    className={`w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${
                      isBusy ? 'opacity-40' : 'text-[#006A4E]'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
