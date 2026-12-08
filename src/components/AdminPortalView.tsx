import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  UserCheck,
} from 'lucide-react';
import { api, type SpecArtifacts } from '../lib/api';
import type {
  AiRoutingConfig,
  AuditLogEntry,
  DepartmentConnector,
  DoptorSeat,
  EsbOutboxEvent,
  RegisteredUserSummary,
} from '../shared/types';
import { useLang } from '../lib/i18n';

interface AdminPortalViewProps {
  doptorSeats: DoptorSeat[];
  departments: DepartmentConnector[];
  aiConfig: AiRoutingConfig;
  auditLogs: AuditLogEntry[];
  auditIntegrity: { valid: boolean; checkedCount: number; brokenAtSeqId: number | null };
  esbOutbox: EsbOutboxEvent[];
  registeredUsers: RegisteredUserSummary[];
  onRefresh: () => Promise<void>;
}

export const AdminPortalView: React.FC<AdminPortalViewProps> = ({
  doptorSeats,
  departments,
  aiConfig,
  auditLogs,
  auditIntegrity,
  esbOutbox,
  registeredUsers,
  onRefresh,
}) => {
  const { t } = useLang();

  const [activeTab, setActiveTab] = useState<
    'verification' | 'ledger' | 'connectors' | 'thresholds' | 'specs'
  >('verification');
  const [specs, setSpecs] = useState<SpecArtifacts | null>(null);
  const [specTab, setSpecTab] = useState<'prisma' | 'seed' | 'sql' | 'openapi' | 'docker'>('prisma');
  const [copied, setCopied] = useState(false);

  const [ledgerQuery, setLedgerQuery] = useState('');
  const [seatEdits, setSeatEdits] = useState<Record<string, string>>({});

  const [autoThresh, setAutoThresh] = useState(aiConfig.autoRouteThreshold);
  const [groThresh, setGroThresh] = useState(aiConfig.groReviewThreshold);
  const [dedupeRadius, setDedupeRadius] = useState(aiConfig.geoDedupeRadiusMeters);
  const [crisisMult, setCrisisMult] = useState(aiConfig.crisisSurgeMultiplier);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    api.specs().then(setSpecs).catch(() => setSpecs(null));
  }, []);

  const pendingCount = registeredUsers.filter(
    (u) => u.accountStatus === 'PENDING_ADMIN_APPROVAL'
  ).length;

  const sortedUsers = [...registeredUsers].sort((a, b) => {
    const aPend = a.accountStatus === 'PENDING_ADMIN_APPROVAL' ? 0 : 1;
    const bPend = b.accountStatus === 'PENDING_ADMIN_APPROVAL' ? 0 : 1;
    return aPend - bPend;
  });

  const filteredLogs = ledgerQuery.trim()
    ? auditLogs.filter((l) => {
        const q = ledgerQuery.toLowerCase();
        return (
          l.eventType.toLowerCase().includes(q) ||
          l.actorEkid.toLowerCase().includes(q) ||
          l.entryHash.toLowerCase().includes(q) ||
          l.complaintId.toLowerCase().includes(q)
        );
      })
    : auditLogs;

  const handleVerifyOfficial = async (u: RegisteredUserSummary, approve: boolean) => {
    setBusy(true);
    setFeedback(null);
    try {
      const seatOverride = seatEdits[u.id] ?? u.doptorSeatId ?? undefined;
      await api.verifyOfficialUser(u.id, { approve, doptorSeatId: seatOverride });
      await onRefresh();
      setFeedback(
        approve
          ? `${t('Approved official account', 'অফিসিয়াল অ্যাকাউন্ট অনুমোদিত হয়েছে')}: ${u.userId} (${u.fullName}) · ${t('Seat', 'আসন')}: ${seatOverride}.`
          : `${t('Suspended account', 'অ্যাকাউন্ট স্থগিত করা হয়েছে')}: ${u.userId} (${u.fullName}).`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : t('Verification update failed.', 'যাচাই হালনাগাদ ব্যর্থ হয়েছে।'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await api.updateAiConfig({
        autoRouteThreshold: Number(autoThresh),
        groReviewThreshold: Number(groThresh),
        geoDedupeRadiusMeters: Number(dedupeRadius),
        crisisSurgeMultiplier: Number(crisisMult),
      });
      await onRefresh();
      setFeedback(t('AI routing confidence thresholds and H3 clustering radius updated.', 'AI রাউটিং কনফিডেন্স থ্রেশহোল্ড এবং H3 ক্লাস্টারিং ব্যাসার্ধ হালনাগাদ করা হয়েছে।'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleConnector = async (dept: DepartmentConnector) => {
    setBusy(true);
    try {
      await api.updateDepartment(dept.code, { enabled: !dept.enabled });
      await onRefresh();
      setFeedback(`${t('Updated ESB connector state for', 'ESB কানেক্টর অবস্থা হালনাগাদ করা হয়েছে —')} ${dept.code}.`);
    } finally {
      setBusy(false);
    }
  };

  const currentSpecContent =
    specTab === 'prisma'
      ? specs?.prismaSchema ?? t('Loading Prisma schema...', 'Prisma স্কিমা লোড হচ্ছে...')
      : specTab === 'seed'
        ? specs?.prismaSeed ?? t('Loading Prisma seed...', 'Prisma সিড লোড হচ্ছে...')
        : specTab === 'sql'
          ? specs?.sqlSchema ?? t('Loading SQL DDL...', 'SQL DDL লোড হচ্ছে...')
          : specTab === 'openapi'
            ? specs?.openApiYaml ?? t('Loading OpenAPI...', 'OpenAPI লোড হচ্ছে...')
            : specs?.dockerComposeYaml ?? t('Loading Docker Compose...', 'Docker Compose লোড হচ্ছে...');

  const handleCopy = async () => {
    await navigator.clipboard.writeText(currentSpecContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D5E8E0] pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {t('System Administration & Cryptographic Audit Console', 'সিস্টেম প্রশাসন ও ক্রিপ্টোগ্রাফিক অডিট কনসোল')}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {t('Verify newly registered official accounts, audit the SHA-256 ledger, configure ESB connectors, and tune SLA/AI rules.', 'নতুন নিবন্ধিত অফিসিয়াল অ্যাকাউন্ট যাচাই করুন, SHA-256 লেজার নিরীক্ষা করুন, ESB কানেক্টর কনফিগার করুন এবং SLA/AI নিয়ম সমন্বয় করুন।')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-[#D5E8E0] rounded-lg">
          {(
            [
              ['verification', `${t('Official Verification', 'অফিসিয়াল যাচাই')} (${pendingCount})`],
              ['ledger', t('SHA-256 Ledger', 'SHA-256 লেজার')],
              ['connectors', t('ESB & Doptor Seats', 'ESB ও Doptor আসন')],
              ['thresholds', t('AI & H3 Rules', 'AI ও H3 নিয়ম')],
              ['specs', t('Prisma & Schemas', 'Prisma ও স্কিমা')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === key
                  ? 'bg-[#006A4E] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-[#D5E8E0] text-xs text-[#006A4E]">
          {feedback}
        </div>
      )}

      {activeTab === 'verification' && (
        <section className="bg-white border border-[#D5E8E0] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#006A4E]" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {t('Official Account & Doptor Seat Verification Queue', 'অফিসিয়াল অ্যাকাউন্ট ও Doptor আসন যাচাই সারি')}
                </h3>
                <p className="text-xs text-slate-500">
                  {t('Approve newly registered staff accounts, verify NID & Employee ID, and bind active Doptor Seat IDs.', 'নতুন নিবন্ধিত কর্মীদের অ্যাকাউন্ট অনুমোদন করুন, NID ও কর্মচারী আইডি যাচাই করুন এবং সক্রিয় Doptor আসন আইডি সংযুক্ত করুন।')}
                </p>
              </div>
            </div>
            <span className="text-xs font-mono text-amber-700 font-semibold">
              {pendingCount} {t('Pending Approval', 'অনুমোদনের অপেক্ষায়')}
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {sortedUsers.map((u) => {
              const isPending = u.accountStatus === 'PENDING_ADMIN_APPROVAL';
              const seatVal = seatEdits[u.id] ?? u.doptorSeatId ?? '';
              return (
                <div
                  key={u.id}
                  className={`p-4 flex flex-wrap items-center justify-between gap-4 text-xs ${
                    isPending ? 'bg-[#F7FAF8]' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 text-sm">{u.fullName}</span>
                      <span className="font-mono text-[#006A4E] font-semibold">{u.userId}</span>
                      <span className="font-mono text-slate-500">{t(`role.${u.role}`)}</span>
                      <span
                        className={`font-mono font-semibold ${
                          u.accountStatus === 'ACTIVE'
                            ? 'text-[#006A4E]'
                            : u.accountStatus === 'PENDING_ADMIN_APPROVAL'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {t(`acct.${u.accountStatus}`)}
                      </span>
                    </div>
                    <div className="font-mono text-slate-500">
                      {u.nidMasked} · {u.phoneMasked}
                      {u.employeeId ? ` · ${t('EmpID', 'কর্মচারী আইডি')}: ${u.employeeId}` : ''}
                      {u.department ? ` · ${t('Dept', 'দপ্তর')}: ${u.department}` : ''}
                    </div>
                  </div>

                  {u.role !== 'CITIZEN' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={seatVal}
                        onChange={(e) =>
                          setSeatEdits((prev) => ({ ...prev, [u.id]: e.target.value }))
                        }
                        className="text-xs font-mono border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                      >
                        {doptorSeats.map((s) => (
                          <option key={s.doptorSeatId} value={s.doptorSeatId}>
                            {s.doptorSeatId}
                          </option>
                        ))}
                      </select>

                      {u.accountStatus !== 'ACTIVE' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleVerifyOfficial(u, true)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-md inline-flex items-center gap-1"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {t('Approve & Activate', 'অনুমোদন ও সক্রিয় করুন')}
                        </button>
                      )}
                      {u.accountStatus !== 'SUSPENDED' && u.role !== 'SYSTEM_ADMIN' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleVerifyOfficial(u, false)}
                          className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md"
                        >
                          {t('Suspend', 'স্থগিত করুন')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {activeTab === 'ledger' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-8 bg-white border border-[#D5E8E0] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {t('Append-Only SHA-256 Cryptographic Audit Ledger', 'শুধু-সংযোজন SHA-256 ক্রিপ্টোগ্রাফিক অডিট লেজার')}
                </h3>
                <p className="text-xs text-slate-500">
                  {t('Every state transition, transfer, registration, and verdict is hash-chained sequentially.', 'প্রতিটি অবস্থা পরিবর্তন, স্থানান্তর, নিবন্ধন এবং সিদ্ধান্ত ক্রমানুসারে হ্যাশ-চেইনকৃত।')}
                </p>
              </div>
              <div className="flex items-center gap-3">
                {auditIntegrity.valid ? (
                  <span className="text-xs font-mono font-semibold text-[#006A4E] inline-flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" />
                    {t('Chain Verified', 'চেইন যাচাইকৃত')} ({auditIntegrity.checkedCount} {t('Records', 'রেকর্ড')})
                  </span>
                ) : (
                  <span className="text-xs font-mono font-semibold text-red-700 inline-flex items-center gap-1">
                    <AlertTriangle className="w-4 h-4" />
                    {t('Mismatch at', 'অমিল')} #{auditIntegrity.brokenAtSeqId}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onRefresh()}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('Re-Verify', 'পুনঃযাচাই')}
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={ledgerQuery}
                onChange={(e) => setLedgerQuery(e.target.value)}
                placeholder={t('Search by event type, actor ekID, complaint ID, or SHA-256 hash...', 'ইভেন্ট টাইপ, অ্যাক্টর ekID, অভিযোগ আইডি বা SHA-256 হ্যাশ দিয়ে অনুসন্ধান করুন...')}
                className="w-full pl-8 pr-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {filteredLogs.map((log) => (
                <div key={log.seqId} className="py-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      #{log.seqId} · {log.eventType}
                    </span>
                    <span className="font-mono text-slate-400">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="font-mono text-slate-600">
                    {t('Actor', 'সম্পাদনকারী')}: {log.actorEkid} ({log.actorRole}) · {log.fromStatus ?? 'INIT'} →{' '}
                    {log.toStatus ?? 'LEDGER'}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 truncate">
                    <Lock className="w-3 h-3 inline mr-1 -mt-0.5" />
                    {t('prev', 'পূর্ববর্তী')}:{log.prevHash.slice(0, 16)}… · {t('curr', 'বর্তমান')}:{log.entryHash}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-4 bg-white border border-[#D5E8E0] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
              {t('Live 3-Tier ESB Webhook Outbox', 'লাইভ 3-স্তর ESB ওয়েবহুক আউটবক্স')}
            </h3>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto text-xs">
              {esbOutbox.length === 0 ? (
                <div className="py-8 text-center text-slate-500">
                  {t('No new webhook dispatches yet in this session.', 'এই সেশনে এখনও কোনো নতুন ওয়েবহুক প্রেরণ হয়নি।')}
                </div>
              ) : (
                esbOutbox.map((ev) => (
                  <div key={ev.id} className="py-2.5 space-y-0.5">
                    <div className="flex justify-between font-mono">
                      <span className="font-semibold text-slate-900">{ev.targetAgencyCode}</span>
                      <span className="text-[#006A4E]">{ev.deliveryStatus}</span>
                    </div>
                    <div className="font-mono text-slate-600">{ev.eventType}</div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {activeTab === 'connectors' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-[#D5E8E0] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
              {t('Connected Bangladesh Ministries & Agencies (6+ Connectors)', 'সংযুক্ত বাংলাদেশ মন্ত্রণালয় ও সংস্থা (6+ কানেক্টর)')}
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              {departments.map((d) => (
                <div key={d.code} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      <span className="font-mono text-[#006A4E] mr-2">{d.code}</span>
                      {d.name}
                    </div>
                    <div className="font-mono text-slate-500 truncate mt-0.5">
                      {t('Tier', 'স্তর')} {d.esbTier} · {d.webhookUrl}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleConnector(d)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 ${
                      d.enabled
                        ? 'bg-emerald-50 text-[#006A4E] border border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {d.enabled ? t('Connected', 'সংযুক্ত') : t('Paused', 'স্থগিত')}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-[#D5E8E0] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
              {t('Doptor Organogram Seat Registry', 'Doptor অর্গানোগ্রাম আসন নিবন্ধন')} ({doptorSeats.length} {t('Seats', 'আসন')})
            </h3>
            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto text-xs">
              {doptorSeats.map((s) => (
                <div key={s.doptorSeatId} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-semibold text-slate-900">{s.doptorSeatId}</div>
                    <div className="text-slate-600">{s.designationTitleEn}</div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div className={s.isVacant ? 'text-red-700 font-semibold' : 'text-[#006A4E]'}>
                      {s.isVacant ? t('VACANT', 'শূন্য') : s.incumbentOfficerName}
                    </div>
                    <div className="text-slate-400">{t('Tier', 'স্তর')} {s.esbIntegrationTier}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {activeTab === 'thresholds' && (
        <form
          onSubmit={handleSaveAiConfig}
          className="bg-white border border-[#D5E8E0] rounded-xl p-6 max-w-xl space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Sliders className="w-4 h-4 text-[#006A4E]" />
            <h3 className="text-sm font-semibold text-slate-900">
              {t('AI Routing Confidence & Spatial Clustering Thresholds', 'AI রাউটিং কনফিডেন্স ও স্থানিক ক্লাস্টারিং থ্রেশহোল্ড')}
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {t('Auto-Route Confidence Min (0.60–0.99)', 'অটো-রাউট কনফিডেন্স সর্বনিম্ন (0.60–0.99)')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0.60"
                max="0.99"
                value={autoThresh}
                onChange={(e) => setAutoThresh(Number(e.target.value))}
                className="w-full font-mono border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {t('GRO Clarification Cutoff (0.30–0.84)', 'GRO স্পষ্টীকরণ কাটঅফ (0.30–0.84)')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0.30"
                max="0.84"
                value={groThresh}
                onChange={(e) => setGroThresh(Number(e.target.value))}
                className="w-full font-mono border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {t('Geo Dedupe Radius (meters)', 'জিও ডিডুপ ব্যাসার্ধ (মিটার)')}
              </label>
              <input
                type="number"
                step="10"
                min="50"
                max="1000"
                value={dedupeRadius}
                onChange={(e) => setDedupeRadius(Number(e.target.value))}
                className="w-full font-mono border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {t('Crisis Surge Multiplier (x baseline)', 'সংকট সার্জ গুণক (x বেসলাইন)')}
              </label>
              <input
                type="number"
                step="0.5"
                min="2"
                max="20"
                value={crisisMult}
                onChange={(e) => setCrisisMult(Number(e.target.value))}
                className="w-full font-mono border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-lg"
          >
            {t('Save Routing Policy', 'রাউটিং নীতি সংরক্ষণ')}
          </button>
        </form>
      )}

      {activeTab === 'specs' && (
        <div className="bg-white border border-[#D5E8E0] rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['prisma', 'Prisma Schema'],
                  ['seed', 'prisma/seed.ts'],
                  ['sql', 'PostGIS DDL'],
                  ['openapi', 'OpenAPI 3.1'],
                  ['docker', 'Docker Compose'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSpecTab(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    specTab === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg inline-flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#006A4E]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? t('Copied', 'কপি হয়েছে') : t('Copy', 'কপি')}
            </button>
          </div>
          <pre className="p-5 text-xs font-mono text-slate-800 bg-slate-50/40 overflow-x-auto max-h-[560px] leading-relaxed">
            {currentSpecContent}
          </pre>
        </div>
      )}
    </div>
  );
};
