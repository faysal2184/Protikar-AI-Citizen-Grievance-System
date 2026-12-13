import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, KeyRound, Mail, ShieldCheck, Smartphone, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { useLang } from '../lib/i18n';
import type { UserRole } from '../shared/types';

interface RegisterViewProps {
  onNavigateLogin: (prefillUserId?: string) => void;
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; isOfficial: boolean }> = [
  { value: 'CITIZEN', label: 'Citizen (ekID Public Profile)', isOfficial: false },
  { value: 'TRIAGE_OFFICER', label: 'Triage Officer (GRS AI Review)', isOfficial: true },
  { value: 'FIELD_WORKER', label: 'Field Worker (On-Site Execution)', isOfficial: true },
  { value: 'DEPT_OFFICER', label: 'Department Officer (GRO / অনিক)', isOfficial: true },
  { value: 'DEPT_HEAD', label: 'Department Head (DG / Zone Chief)', isOfficial: true },
  { value: 'CABINET', label: 'High Authority / Cabinet Division', isOfficial: true },
  { value: 'SYSTEM_ADMIN', label: 'System Administrator (ICT Division)', isOfficial: true },
];

const DEPARTMENT_OPTIONS = [
  { code: 'LGD', label: 'LGD — Local Government Division (DNCC / DSCC / LGED)' },
  { code: 'DHAKA_WASA', label: 'DHAKA_WASA — Dhaka Water Supply & Sewerage Authority' },
  { code: 'DPDC', label: 'DPDC / DESCO — Power Division' },
  { code: 'BRTA', label: 'BRTA — Bangladesh Road Transport Authority' },
  { code: 'POLICE_999', label: 'POLICE_999 — National Emergency 999 / Bangladesh Police' },
  { code: 'HEALTH', label: 'HEALTH — Directorate General of Health Services' },
  { code: 'GRS_TRIAGE', label: 'GRS_TRIAGE — Central Grievance Triage Unit' },
  { code: 'CABINET_DIV', label: 'CABINET_DIV — Cabinet Division Oversight' },
  { code: 'ICT_DIV', label: 'ICT_DIV — ICT Division System Administration' },
];

// Bangla display labels for the <select> options (English stays in the data arrays
// above, agency/department codes are preserved verbatim).
const ROLE_OPTION_BN: Record<string, string> = {
  CITIZEN: 'নাগরিক (ইকেআইডি পাবলিক প্রোফাইল)',
  TRIAGE_OFFICER: 'ট্রায়াজ কর্মকর্তা (GRS এআই পর্যালোচনা)',
  FIELD_WORKER: 'মাঠকর্মী (সরেজমিন বাস্তবায়ন)',
  DEPT_OFFICER: 'দপ্তর কর্মকর্তা (GRO / অনিক)',
  DEPT_HEAD: 'দপ্তর প্রধান (DG / জোন প্রধান)',
  CABINET: 'উচ্চ কর্তৃপক্ষ / মন্ত্রিপরিষদ বিভাগ',
  SYSTEM_ADMIN: 'সিস্টেম প্রশাসক (আইসিটি বিভাগ)',
};

const DEPARTMENT_OPTION_BN: Record<string, string> = {
  LGD: 'LGD — স্থানীয় সরকার বিভাগ (DNCC / DSCC / LGED)',
  DHAKA_WASA: 'DHAKA_WASA — ঢাকা পানি সরবরাহ ও পয়ঃনিষ্কাশন কর্তৃপক্ষ',
  DPDC: 'DPDC / DESCO — বিদ্যুৎ বিভাগ',
  BRTA: 'BRTA — বাংলাদেশ সড়ক পরিবহন কর্তৃপক্ষ',
  POLICE_999: 'POLICE_999 — জাতীয় জরুরি সেবা ৯৯৯ / বাংলাদেশ পুলিশ',
  HEALTH: 'HEALTH — স্বাস্থ্য অধিদপ্তর',
  GRS_TRIAGE: 'GRS_TRIAGE — কেন্দ্রীয় অভিযোগ ট্রায়াজ ইউনিট',
  CABINET_DIV: 'CABINET_DIV — মন্ত্রিপরিষদ বিভাগের তদারকি',
  ICT_DIV: 'ICT_DIV — আইসিটি বিভাগের সিস্টেম প্রশাসন',
};

export const RegisterView: React.FC<RegisterViewProps> = ({ onNavigateLogin }) => {
  const { t } = useLang();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+8801');
  const [otpChannel, setOtpChannel] = useState<'email' | 'mobile'>('mobile');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentMsg, setOtpSentMsg] = useState<string | null>(null);
  const [sandboxCode, setSandboxCode] = useState<string | null>(null);
  const [otpBusy, setOtpBusy] = useState(false);

  const [email, setEmail] = useState('');
  const [nidNumber, setNidNumber] = useState('');
  const [role, setRole] = useState<UserRole>('CITIZEN');
  const [department, setDepartment] = useState('LGD');
  const [doptorSeatId, setDoptorSeatId] = useState('FIELD_WASA_MIRPUR');
  const [employeeId, setEmployeeId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [submitBusy, setSubmitBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [registeredResult, setRegisteredResult] = useState<{
    userId: string;
    ekid: string;
    accountStatus: string;
    isVerified: boolean;
  } | null>(null);

  const isOfficialRole = role !== 'CITIZEN';
  const nidClean = nidNumber.replace(/[\s-]/g, '');
  const nidValid = /^\d{10}$|^\d{17}$/.test(nidClean);

  const switchOtpChannel = (channel: 'email' | 'mobile') => {
    setOtpChannel(channel);
    setOtpSentMsg(null);
    setSandboxCode(null);
    setOtpCode('');
    setErrorMsg(null);
  };

  const handleSendOtp = async () => {
    setErrorMsg(null);
    setOtpSentMsg(null);
    setSandboxCode(null);
    const target = otpChannel === 'email' ? email.trim() : phone.trim();
    if (!target) {
      setErrorMsg(
        otpChannel === 'email'
          ? t('Enter your email address to receive the Email OTP.', 'ইমেইল ওটিপি পেতে আপনার ইমেইল ঠিকানা লিখুন।')
          : t('Enter your mobile number to receive the Mobile OTP.', 'মোবাইল ওটিপি পেতে আপনার মোবাইল নম্বর লিখুন।')
      );
      return;
    }
    setOtpBusy(true);
    try {
      const res = await api.sendOtp(target, 'REGISTER', otpChannel);
      if (otpChannel === 'email' && res.emailDelivered === false && !res.sandboxVerificationCode) {
        setOtpSentMsg(
          t(
            'Email OTP delivery is unavailable right now. Please use Mobile OTP instead.',
            'এই মুহূর্তে ইমেইল ওটিপি পাঠানো যাচ্ছে না। অনুগ্রহ করে মোবাইল ওটিপি ব্যবহার করুন।'
          )
        );
      } else {
        setOtpSentMsg(
          otpChannel === 'email'
            ? `${t('A 6-digit OTP has been sent to your email', 'আপনার ইমেইলে ৬-সংখ্যার ওটিপি পাঠানো হয়েছে')} ${res.maskedTarget} ${t('(valid 5 min).', '(৫ মিনিট পর্যন্ত বৈধ)।')}`
            : `${t('A 6-digit OTP has been sent to', '৬-সংখ্যার ওটিপি পাঠানো হয়েছে')} ${res.maskedTarget} ${t('(valid 5 min).', '(৫ মিনিট পর্যন্ত বৈধ)।')}`
        );
      }
      if (res.sandboxVerificationCode) {
        setSandboxCode(res.sandboxVerificationCode);
        setOtpCode(res.sandboxVerificationCode);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to send OTP.', 'ওটিপি পাঠাতে ব্যর্থ হয়েছে।'));
    } finally {
      setOtpBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitBusy(true);
    try {
      const res = await api.register({
        fullName,
        phone,
        email: email.trim() || undefined,
        nidNumber,
        role,
        password,
        confirmPassword,
        otpCode,
        otpChannel,
        ...(isOfficialRole
          ? { department, doptorSeatId, employeeId }
          : {}),
      });
      setRegisteredResult({
        userId: res.userId,
        ekid: res.ekid,
        accountStatus: res.accountStatus,
        isVerified: res.isVerified,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Registration failed.', 'নিবন্ধন ব্যর্থ হয়েছে।'));
    } finally {
      setSubmitBusy(false);
    }
  };

  if (registeredResult) {
    return (
      <div className="max-w-[640px] mx-auto py-6">
        <section className="bg-white border border-[#D5E8E0] rounded-2xl p-7 space-y-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-[#006A4E] shrink-0 mt-0.5" />
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {t('Unified ekID Registration Complete', 'একীভূত ইকেআইডি নিবন্ধন সম্পন্ন')}
              </h1>
              <p className="text-xs text-slate-600 mt-1">
                {registeredResult.isVerified
                  ? t(
                      'Your NID and phone OTP are verified via Porichoy/ekID. You can sign in immediately across all Bangladesh government services.',
                      'আপনার এনআইডি ও ফোন ওটিপি পরিচয়/ইকেআইডির মাধ্যমে যাচাই করা হয়েছে। আপনি এখনই বাংলাদেশ সরকারের সকল সেবায় সাইন ইন করতে পারবেন।'
                    )
                  : t(
                      'Your official account has been recorded in the SHA-256 ledger with status PENDING_ADMIN_APPROVAL until verified by a System Administrator.',
                      'আপনার দাপ্তরিক অ্যাকাউন্টটি SHA-256 লেজারে PENDING_ADMIN_APPROVAL স্ট্যাটাসে নথিভুক্ত হয়েছে এবং সিস্টেম প্রশাসক কর্তৃক যাচাই না হওয়া পর্যন্ত এই অবস্থায় থাকবে।'
                    )}
              </p>
            </div>
          </div>

          <div className="bg-[#F7FAF8] border border-[#D5E8E0] rounded-xl p-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">{t('Generated User ID (Login Handle)', 'তৈরি হওয়া ইউজার আইডি (লগইন হ্যান্ডেল)')}</span>
              <span className="font-mono font-bold text-[#006A4E] text-sm">
                {registeredResult.userId}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('Unified ekID Token', 'একীভূত ইকেআইডি টোকেন')}</span>
              <span className="font-mono text-slate-800">{registeredResult.ekid}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('Account Verification Status', 'অ্যাকাউন্ট যাচাই স্ট্যাটাস')}</span>
              <span
                className={`font-mono font-semibold ${
                  registeredResult.isVerified ? 'text-[#006A4E]' : 'text-amber-700'
                }`}
              >
                {registeredResult.accountStatus}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="text-xs text-slate-500">
              {t('Save your User ID (', 'ভবিষ্যতে সাইন ইনের জন্য আপনার ইউজার আইডি (')}
              <span className="font-mono">{registeredResult.userId}</span>
              {t(') for future sign-ins.', ') সংরক্ষণ করুন।')}
            </span>
            <button
              type="button"
              onClick={() => onNavigateLogin(registeredResult.userId)}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-lg inline-flex items-center gap-1.5"
            >
              {t('Proceed to Unified Sign-In', 'একীভূত সাইন ইনে যান')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-[920px] mx-auto py-3 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {t('Unified ekID Account Registration', 'একীভূত ইকেআইডি অ্যাকাউন্ট নিবন্ধন')}
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            {t(
              'Register once with Porichoy NID and your choice of Email OTP or Mobile OTP verification. Citizens receive instant access; official staff roles route to System Administrator verification.',
              'পরিচয় এনআইডি এবং আপনার পছন্দমতো ইমেইল ওটিপি বা মোবাইল ওটিপি যাচাইয়ের মাধ্যমে একবার নিবন্ধন করুন। নাগরিকরা তাৎক্ষণিক অ্যাক্সেস পান; দাপ্তরিক কর্মীদের রোল সিস্টেম প্রশাসকের যাচাইয়ের জন্য প্রেরিত হয়।'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateLogin()}
          className="text-xs font-semibold text-[#006A4E] hover:underline whitespace-nowrap shrink-0"
        >
          {t('Already have an ekID? Sign In', 'ইতিমধ্যে ইকেআইডি আছে? সাইন ইন করুন')}
        </button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      <form
        onSubmit={handleRegister}
        className="bg-white border border-[#D5E8E0] rounded-2xl p-6 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('Full Name (Bangla / English) *', 'পূর্ণ নাম (বাংলা / ইংরেজি) *')}
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t('e.g., Tanvir Ahmed / তানভীর আহমেদ', 'যেমন, Tanvir Ahmed / তানভীর আহমেদ')}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('Role Selection (7-Role RBAC) *', 'রোল নির্বাচন (৭-রোল RBAC) *')}
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {t(r.label, ROLE_OPTION_BN[r.value] ?? r.label)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {otpChannel === 'mobile'
                ? t('Mobile Number (+8801XXXXXXXXX) *', 'মোবাইল নম্বর (+8801XXXXXXXXX) *')
                : t('Mobile Number (+8801XXXXXXXXX) — optional', 'মোবাইল নম্বর (+8801XXXXXXXXX) — ঐচ্ছিক')}
            </label>
            <div className="flex gap-2">
              <input
                type="tel"
                required={otpChannel === 'mobile'}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+88017XXXXXXXX"
                className="flex-1 text-sm font-mono border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
              />
              {otpChannel === 'mobile' && (
                <button
                  type="button"
                  disabled={otpBusy}
                  onClick={handleSendOtp}
                  className="px-3 py-2 text-xs font-semibold text-[#006A4E] bg-[#F7FAF8] hover:bg-emerald-100 border border-[#D5E8E0] rounded-lg whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  {otpBusy ? t('Sending...', 'পাঠানো হচ্ছে...') : t('Send OTP', 'ওটিপি পাঠান')}
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {otpChannel === 'email'
                ? t('Email Address *', 'ইমেইল ঠিকানা *')
                : t('Email Address (Optional)', 'ইমেইল ঠিকানা (ঐচ্ছিক)')}
            </label>
            <div className="flex gap-2">
              <input
                type="email"
                required={otpChannel === 'email'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@domain.gov.bd"
                className="flex-1 text-sm border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
              />
              {otpChannel === 'email' && (
                <button
                  type="button"
                  disabled={otpBusy}
                  onClick={handleSendOtp}
                  className="px-3 py-2 text-xs font-semibold text-[#006A4E] bg-[#F7FAF8] hover:bg-emerald-100 border border-[#D5E8E0] rounded-lg whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                >
                  <Mail className="w-3.5 h-3.5" />
                  {otpBusy ? t('Sending...', 'পাঠানো হচ্ছে...') : t('Send OTP', 'ওটিপি পাঠান')}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* OTP Verification Method: Email OR Mobile */}
        <div className="p-4 bg-[#F7FAF8] border border-[#D5E8E0] rounded-xl space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#006A4E]">
            <KeyRound className="w-4 h-4" />
            {t('Choose OTP Verification Method', 'ওটিপি যাচাইয়ের মাধ্যম নির্বাচন করুন')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => switchOtpChannel('email')}
              className={`px-3 py-2.5 text-xs font-semibold rounded-lg border inline-flex items-center justify-center gap-1.5 transition-colors ${
                otpChannel === 'email'
                  ? 'bg-[#006A4E] text-white border-[#006A4E]'
                  : 'bg-white text-slate-700 border-slate-300 hover:border-[#006A4E]/60'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              {t('Email OTP', 'ইমেইল ওটিপি')}
            </button>
            <button
              type="button"
              onClick={() => switchOtpChannel('mobile')}
              className={`px-3 py-2.5 text-xs font-semibold rounded-lg border inline-flex items-center justify-center gap-1.5 transition-colors ${
                otpChannel === 'mobile'
                  ? 'bg-[#006A4E] text-white border-[#006A4E]'
                  : 'bg-white text-slate-700 border-slate-300 hover:border-[#006A4E]/60'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              {t('Mobile OTP', 'মোবাইল ওটিপি')}
            </button>
          </div>

          {otpSentMsg && (
            <div className="text-[11px] text-[#006A4E]">
              {otpSentMsg}
              {sandboxCode && (
                <span className="ml-1 font-mono font-semibold">
                  ({t('Sandbox OTP', 'স্যান্ডবক্স ওটিপি')}: {sandboxCode})
                </span>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {otpChannel === 'email'
                ? t('Email OTP Verification Code *', 'ইমেইল ওটিপি যাচাই কোড *')
                : t('Mobile OTP Verification Code *', 'মোবাইল ওটিপি যাচাই কোড *')}
            </label>
            <input
              type="text"
              required
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              placeholder={
                otpChannel === 'email'
                  ? t('6-digit Email OTP', '৬-সংখ্যার ইমেইল ওটিপি')
                  : t('6-digit SMS OTP', '৬-সংখ্যার এসএমএস ওটিপি')
              }
              className="w-full text-sm font-mono border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium text-slate-700">
              {t('NID Number (10 or 17 digits) *', 'এনআইডি নম্বর (১০ বা ১৭ সংখ্যা) *')}
            </label>
            {nidClean.length > 0 && (
              <span
                className={`text-[11px] font-mono ${
                  nidValid ? 'text-[#006A4E]' : 'text-amber-700'
                }`}
              >
                {nidValid
                  ? t('Porichoy Format Valid', 'পরিচয় ফরম্যাট সঠিক')
                  : `${nidClean.length} ${t('digits (need 10 or 17)', 'সংখ্যা (১০ বা ১৭ প্রয়োজন)')}`}
              </span>
            )}
          </div>
          <input
            type="text"
            required
            value={nidNumber}
            onChange={(e) => setNidNumber(e.target.value)}
            placeholder={t('10-digit Smart NID or 17-digit NID', '১০-সংখ্যার স্মার্ট এনআইডি বা ১৭-সংখ্যার এনআইডি')}
            className="w-full text-sm font-mono border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
          />
        </div>

        {/* Role-Conditional Official / Doptor Fields */}
        {isOfficialRole && (
          <div className="p-4 bg-[#F7FAF8] border border-[#D5E8E0] rounded-xl space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#006A4E]">
              <ShieldCheck className="w-4 h-4" />
              {t(
                'Government Official Doptor Credentials (Requires System Admin Approval)',
                'সরকারি দাপ্তরিক পরিচয়পত্র (সিস্টেম অ্যাডমিনের অনুমোদন প্রয়োজন)'
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('Department / Ministry *', 'দপ্তর / মন্ত্রণালয় *')}
                </label>
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                >
                  {DEPARTMENT_OPTIONS.map((d) => (
                    <option key={d.code} value={d.code}>
                      {t(d.label, DEPARTMENT_OPTION_BN[d.code] ?? d.label)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('Doptor Seat / Designation ID *', 'দপ্তর আসন / পদবি আইডি *')}
                </label>
                <input
                  type="text"
                  required
                  value={doptorSeatId}
                  onChange={(e) => setDoptorSeatId(e.target.value)}
                  placeholder={t('e.g., EXEC_ENG_WASA_MODS4', 'যেমন, EXEC_ENG_WASA_MODS4')}
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('Official Employee ID *', 'দাপ্তরিক কর্মচারী আইডি *')}
                </label>
                <input
                  type="text"
                  required
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  placeholder={t('e.g., EMP-LGD-3029', 'যেমন, EMP-LGD-3029')}
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                />
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('Password (min 8 characters) *', 'পাসওয়ার্ড (সর্বনিম্ন ৮ অক্ষর) *')}
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('Create strong password', 'শক্তিশালী পাসওয়ার্ড তৈরি করুন')}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('Confirm Password *', 'পাসওয়ার্ড নিশ্চিত করুন *')}
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder={t('Repeat password', 'পাসওয়ার্ড পুনরায় লিখুন')}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[#006A4E]" />
            {isOfficialRole
              ? t(
                  'Official accounts enter PENDING_ADMIN_APPROVAL queue upon submission.',
                  'দাখিলের পর দাপ্তরিক অ্যাকাউন্ট PENDING_ADMIN_APPROVAL সারিতে যুক্ত হয়।'
                )
              : t(
                  'Citizen accounts receive an instant CIT-2026-XXXXX User ID.',
                  'নাগরিক অ্যাকাউন্ট তাৎক্ষণিকভাবে একটি CIT-2026-XXXXX ইউজার আইডি পায়।'
                )}
          </div>
          <button
            type="submit"
            disabled={submitBusy}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift disabled:opacity-50 rounded-lg inline-flex items-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            {submitBusy
              ? t('Verifying & Issuing ekID...', 'যাচাই ও ইকেআইডি ইস্যু করা হচ্ছে...')
              : t('Create Unified ekID Account', 'একীভূত ইকেআইডি অ্যাকাউন্ট তৈরি করুন')}
          </button>
        </div>
      </form>
    </div>
  );
};
