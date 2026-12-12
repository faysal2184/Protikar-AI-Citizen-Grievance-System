import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  FileCheck2,
  Gavel,
  PauseCircle,
  Play,
  ShieldAlert,
} from 'lucide-react';
import { api, formatSlaCountdown, STATUS_LABELS, TIER_LABELS } from '../lib/api';
import { useLang } from '../lib/i18n';
import { AiPhotoVerificationCard } from './AiPhotoVerificationCard';
import type { Complaint, DoptorSeat, HoldReasonCode } from '../shared/types';

interface OfficerDeskViewProps {
  activeSeat: DoptorSeat;
  allSeats: DoptorSeat[];
  complaints: Complaint[];
  onRefresh: () => Promise<void>;
}

type FilterTab = 'ALL' | 'ACTIONABLE' | 'ARBITRATION' | 'HOLD' | 'CLOSED';

export const OfficerDeskView: React.FC<OfficerDeskViewProps> = ({
  activeSeat,
  allSeats,
  complaints,
  onRefresh,
}) => {
  const { t } = useLang();
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(complaints[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal states
  const [transferTarget, setTransferTarget] = useState('ZEO_DNCC_ZONE_2');
  const [transferRationale, setTransferRationale] = useState(
    'Road boundary belongs to City Corporation feeder jurisdiction'
  );
  const [holdCode, setHoldCode] = useState<HoldReasonCode>('EGP_TENDER_REQUIRED');
  const [holdRef, setHoldRef] = useState('eGP-2026-441209');
  const [afterLat, setAfterLat] = useState('');
  const [afterLng, setAfterLng] = useState('');
  const [workSummary, setWorkSummary] = useState(
    'Completed field repair, flushed line, and restored road surface.'
  );
  const [arbBindingSeat, setArbBindingSeat] = useState('EXEC_ENG_LGED_SAVAR');
  const [arbNote, setArbNote] = useState(
    'GIS boundary inspection confirms Upazila LGED structural responsibility.'
  );
  const [rebuttalText, setRebuttalText] = useState('');

  const filtered = useMemo(() => {
    return complaints.filter((c) => {
      if (filter === 'ACTIONABLE') {
        if (!['ROUTED', 'TRANSFERRED', 'IN_PROGRESS', 'CONTESTED_BY_OFFICER'].includes(c.status))
          return false;
      } else if (filter === 'ARBITRATION') {
        if (c.status !== 'ARBITRATION_LOCKED') return false;
      } else if (filter === 'HOLD') {
        if (!['ON_HOLD_PROCUREMENT', 'DISASTER_SLA_SUSPENDED'].includes(c.status)) return false;
      } else if (filter === 'CLOSED') {
        if (!['CLOSED', 'UNFOUNDED_CLEARED', 'PENDING_CITIZEN_VERIFY'].includes(c.status))
          return false;
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          c.trackingCode.toLowerCase().includes(q) ||
          c.titleSummary.toLowerCase().includes(q) ||
          c.assignedSeatId.toLowerCase().includes(q) ||
          c.agencyCode.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [complaints, filter, search]);

  const selected = useMemo(
    () => complaints.find((c) => c.id === selectedId) ?? filtered[0] ?? null,
    [complaints, selectedId, filtered]
  );

  const selectTicket = (c: Complaint) => {
    setSelectedId(c.id);
    setAfterLat(c.lat.toFixed(5));
    setAfterLng(c.lng.toFixed(5));
    setFeedback(null);
  };

  const runAction = async (fn: () => Promise<unknown>, okMessage: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await fn();
      await onRefresh();
      setFeedback({ type: 'ok', text: okMessage });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : t('Operation rejected by workflow engine', 'ওয়ার্কফ্লো ইঞ্জিন কর্তৃক কার্যক্রম প্রত্যাখ্যাত'),
      });
    } finally {
      setBusy(false);
    }
  };

  const counts = useMemo(() => {
    const slaBreachedOrWarning = complaints.filter((c) => {
      const s = formatSlaCountdown(c);
      return s.tone === 'breach' || s.tone === 'warning';
    }).length;
    const arbCount = complaints.filter((c) => c.status === 'ARBITRATION_LOCKED').length;
    const holdCount = complaints.filter((c) => c.status === 'ON_HOLD_PROCUREMENT').length;
    const verifyCount = complaints.filter((c) => c.status === 'PENDING_CITIZEN_VERIFY').length;
    return { slaBreachedOrWarning, arbCount, holdCount, verifyCount };
  }, [complaints]);

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Active Doptor Seat', 'সক্রিয় দপ্তর আসন')}</div>
          <div className="text-sm font-semibold text-slate-900 mt-1 truncate">
            {activeSeat.designationTitleEn}
          </div>
          <div className="text-xs font-mono text-emerald-800 mt-0.5">
            {activeSeat.doptorSeatId} · {t('Tier', 'টিয়ার')} {activeSeat.esbIntegrationTier} ESB
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('SLA Warning / Breached', 'এসএলএ সতর্কতা / লঙ্ঘিত')}</div>
          <div className="text-2xl font-semibold text-amber-700 font-mono tabular-nums mt-1">
            {counts.slaBreachedOrWarning}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('80%+ elapsed or APA escalated', '৮০%+ অতিবাহিত অথবা এপিএ উত্থাপিত')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Arbitration Locked (2 Hops)', 'মধ্যস্থতায় স্থগিত (২ হপ)')}</div>
          <div className="text-2xl font-semibold text-indigo-700 font-mono tabular-nums mt-1">
            {counts.arbCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('24h binding decision SLA', '২৪ ঘণ্টার বাধ্যতামূলক সিদ্ধান্তের সময়সীমা')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Pending Two-Key Verify', 'দ্বৈত-যাচাইয়ের অপেক্ষায়')}</div>
          <div className="text-2xl font-semibold text-emerald-800 font-mono tabular-nums mt-1">
            {counts.verifyCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t(`${counts.holdCount} on e-GP hold`, `${counts.holdCount}টি ই-জিপি স্থগিতাবস্থায়`)}</div>
        </div>
      </div>

      {/* Main Split Workspace: Queue Table (7 cols) + Governance Action Panel (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['ALL', t('All Tickets', 'সকল টিকিট')],
                  ['ACTIONABLE', t('Actionable', 'কার্যযোগ্য')],
                  ['ARBITRATION', t('Arbitration', 'মধ্যস্থতা')],
                  ['HOLD', t('Paused/Hold', 'স্থগিত')],
                  ['CLOSED', t('Verify/Closed', 'যাচাই/নিষ্পন্ন')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    filter === key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search tracking code, seat, agency...', 'ট্র্যাকিং কোড, আসন, সংস্থা অনুসন্ধান করুন...')}
              className="text-xs border border-slate-300 rounded-lg px-3 py-1.5 w-full sm:w-56"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">{t('Ticket & Tier', 'টিকিট ও টিয়ার')}</th>
                  <th className="py-2.5 px-3">{t('Assigned Seat', 'বরাদ্দকৃত আসন')}</th>
                  <th className="py-2.5 px-3">{t('Status', 'অবস্থা')}</th>
                  <th className="py-2.5 px-4 text-right">{t('SLA / Hops', 'এসএলএ / হপ')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((c) => {
                  const sla = formatSlaCountdown(c);
                  const isSelected = selected?.id === c.id;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => selectTicket(c)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">
                          {c.trackingCode}
                        </div>
                        <div className="text-slate-600 truncate max-w-[210px] mt-0.5">
                          {c.titleSummary}
                        </div>
                        <div className={`mt-0.5 ${TIER_LABELS[c.urgencyTier].colorClass}`}>
                          {t(`tier.${c.urgencyTier}`)}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700">
                        <div>{c.assignedSeatId}</div>
                        <div className="text-slate-400">{t('Lvl', 'স্তর')} {c.escalationLevel}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`font-semibold ${STATUS_LABELS[c.status].colorClass}`}>
                          {t(`status.${c.status}`)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <div
                          className={
                            sla.tone === 'breach'
                              ? 'text-red-700 font-semibold'
                              : sla.tone === 'warning'
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-700'
                          }
                        >
                          {sla.label}
                        </div>
                        <div className="text-slate-400 mt-0.5">
                          {t('Hops', 'হপ')} {c.transferCount}/2
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-500">
                {t('No tickets match the current filter.', 'বর্তমান ফিল্টারের সাথে কোনো টিকিট মেলেনি।')}
              </div>
            )}
          </div>
        </div>

        {/* Right Panel: Selected Ticket Governance & Anti-Gaming Controls */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          {selected ? (
            <>
              <div className="border-b border-slate-100 pb-3 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-500">
                  <span className="font-semibold text-slate-900">{selected.trackingCode}</span>
                  <span>
                    {t('Transfers', 'স্থানান্তর')} {selected.transferCount}/2 · {t('APA Penalties', 'এপিএ দণ্ড')} {selected.apaPenaltyCount}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-slate-900">
                  {selected.titleSummary}
                </h3>
                <div className="text-xs text-slate-600">{selected.rawTextOriginal}</div>
                {selected.vacantFallbackNote && (
                  <div className="mt-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                    {selected.vacantFallbackNote}
                  </div>
                )}
                {selected.arbitrationReason && (
                  <div className="mt-2 p-2.5 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-900">
                    {selected.arbitrationReason}
                  </div>
                )}
              </div>

              {/* AI Photo Verification — citizen photo + authenticity verdict for the officer */}
              <AiPhotoVerificationCard
                complaintId={selected.id}
                photoUrls={selected.evidenceMediaUrls}
                verification={selected.imageVerification}
                showThumbnails
                onRefresh={onRefresh}
              />

              {feedback && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {/* Quick State Controls */}
              <div className="flex flex-wrap gap-2">
                {selected.status === 'ROUTED' || selected.status === 'TRANSFERRED' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        () => api.startWork(selected.id),
                        t('Field execution started (IN_PROGRESS).', 'মাঠ কার্যক্রম শুরু হয়েছে (IN_PROGRESS)।')
                      )
                    }
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-md inline-flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {t('Accept & Start Field Work', 'গ্রহণ ও মাঠ কাজ শুরু করুন')}
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () => api.assignField(selected.id, 'FIELD_WASA_MIRPUR'),
                      t('Assigned to Field Worker Kamrul Hasan (FIELD_WASA_MIRPUR).', 'মাঠকর্মী কামরুল হাসান (FIELD_WASA_MIRPUR)-কে বরাদ্দ করা হয়েছে।')
                    )
                  }
                  className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md"
                >
                  {t('Assign to Field Worker (Kamrul Hasan)', 'মাঠকর্মীকে বরাদ্দ করুন (কামরুল হাসান)')}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () => api.simulateBreach(selected.id),
                      t('SLA breach simulated: ticket escalated upward & APA impact logged.', 'এসএলএ লঙ্ঘন সিমুলেট করা হয়েছে: টিকিট ঊর্ধ্বে উত্থাপিত ও এপিএ প্রভাব লিপিবদ্ধ।')
                    )
                  }
                  className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md inline-flex items-center gap-1.5"
                >
                  <AlertOctagon className="w-3.5 h-3.5" />
                  {t('Simulate SLA Breach', 'এসএলএ লঙ্ঘন সিমুলেট করুন')}
                </button>
              </div>

              {/* 1. Transfer Seat (Enforces <= 2 Hops & 15% SLA Window) */}
              <div className="border-t border-slate-100 pt-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                  <span className="inline-flex items-center gap-1.5">
                    <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500" />
                    {t('Jurisdiction Transfer (Max 2 Hops · First 15% SLA)', 'এখতিয়ার স্থানান্তর (সর্বোচ্চ ২ হপ · প্রথম ১৫% এসএলএ)')}
                  </span>
                  <span className="font-mono text-slate-500">
                    {selected.isArbitrationLocked
                      ? t('LOCKED', 'স্থগিত')
                      : `${selected.transferCount}/2 ${t('Used', 'ব্যবহৃত')}`}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <select
                    value={transferTarget}
                    onChange={(e) => setTransferTarget(e.target.value)}
                    disabled={selected.isArbitrationLocked}
                    className="text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {allSeats.map((s) => (
                      <option key={s.doptorSeatId} value={s.doptorSeatId}>
                        {s.doptorSeatId} ({s.directorateCode}){s.isVacant ? t(' [VACANT]', ' [শূন্য]') : ''}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={transferRationale}
                    onChange={(e) => setTransferRationale(e.target.value)}
                    disabled={selected.isArbitrationLocked}
                    className="text-xs border border-slate-300 rounded-lg px-2.5 py-2"
                    placeholder={t('Transfer rationale...', 'স্থানান্তরের যুক্তি...')}
                  />
                  <button
                    type="button"
                    disabled={busy || selected.isArbitrationLocked}
                    onClick={() =>
                      runAction(
                        () =>
                          api.transferSeat(selected.id, {
                            fromSeatId: selected.assignedSeatId,
                            toSeatId: transferTarget,
                            rationale: transferRationale,
                          }),
                        t('Transfer processed by state machine.', 'স্থানান্তর স্টেট মেশিন কর্তৃক প্রক্রিয়াকৃত।')
                      )
                    }
                    className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md"
                  >
                    {selected.isArbitrationLocked
                      ? t('Transfer Disabled (Arbitration Locked)', 'স্থানান্তর নিষ্ক্রিয় (মধ্যস্থতায় স্থগিত)')
                      : t('Request Seat Transfer', 'আসন স্থানান্তরের অনুরোধ করুন')}
                  </button>
                </div>
              </div>

              {/* 2. Binding Arbitration (when ARBITRATION_LOCKED) */}
              {selected.status === 'ARBITRATION_LOCKED' && (
                <div className="border-t border-slate-100 pt-4 space-y-2.5 bg-indigo-50/50 p-3 rounded-lg">
                  <div className="text-xs font-semibold text-indigo-950 inline-flex items-center gap-1.5">
                    <Gavel className="w-3.5 h-3.5" />
                    {t('Binding Jurisdiction Arbitrator Desk', 'বাধ্যতামূলক এখতিয়ার মধ্যস্থতাকারী ডেস্ক')}
                  </div>
                  <select
                    value={arbBindingSeat}
                    onChange={(e) => setArbBindingSeat(e.target.value)}
                    className="w-full text-xs border border-indigo-200 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {allSeats.map((s) => (
                      <option key={s.doptorSeatId} value={s.doptorSeatId}>
                        {t('Assign Binding Seat:', 'বাধ্যতামূলক আসন বরাদ্দ:')} {s.doptorSeatId}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={arbNote}
                    onChange={(e) => setArbNote(e.target.value)}
                    className="w-full text-xs border border-indigo-200 rounded-lg px-2.5 py-2 bg-white"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            api.arbitrate(selected.id, {
                              bindingSeatId: arbBindingSeat,
                              decisionNote: arbNote,
                            }),
                          t(`Binding decision issued: assigned to ${arbBindingSeat}.`, `বাধ্যতামূলক সিদ্ধান্ত জারি: ${arbBindingSeat}-কে বরাদ্দ করা হয়েছে।`)
                        )
                      }
                      className="flex-1 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-md"
                    >
                      {t('Issue Binding Directive', 'বাধ্যতামূলক নির্দেশনা জারি করুন')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            api.arbitrate(selected.id, {
                              bindingSeatId: arbBindingSeat,
                              markUnfounded: true,
                              decisionNote: 'Site verification proved complaint fabricated.',
                            }),
                          t('Marked UNFOUNDED_CLEARED (zero officer penalty; citizen credibility deducted).', 'UNFOUNDED_CLEARED হিসেবে চিহ্নিত (কর্মকর্তার কোনো দণ্ড নেই; নাগরিকের বিশ্বাসযোগ্যতা হ্রাস)।')
                        )
                      }
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
                    >
                      {t('Mark Unfounded', 'ভিত্তিহীন চিহ্নিত করুন')}
                    </button>
                  </div>
                </div>
              )}

              {/* 3. e-GP / D-Nothi Procurement Hold */}
              <div className="border-t border-slate-100 pt-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <PauseCircle className="w-3.5 h-3.5 text-slate-500" />
                  {t('PPR 2008 e-GP / D-Nothi Procurement Hold (Pending Dept Head Approval)', 'পিপিআর ২০০৮ ই-জিপি / ডি-নথি ক্রয়প্রক্রিয়াজনিত স্থগিত (দপ্তর প্রধানের অনুমোদনের অপেক্ষায়)')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={holdCode}
                    onChange={(e) => setHoldCode(e.target.value as HoldReasonCode)}
                    className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                  >
                    <option value="EGP_TENDER_REQUIRED">{t('e-GP Tender Required', 'ই-জিপি দরপত্র প্রয়োজন')}</option>
                    <option value="DNOTHI_BUDGET_APPROVAL">{t('D-Nothi Budget Approval', 'ডি-নথি বাজেট অনুমোদন')}</option>
                    <option value="INTER_AGENCY_NOC_PENDING">{t('Inter-Agency NOC', 'আন্তঃসংস্থা এনওসি')}</option>
                  </select>
                  <input
                    type="text"
                    value={holdRef}
                    onChange={(e) => setHoldRef(e.target.value)}
                    placeholder="eGP-2026-..."
                    className="text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () =>
                        api.procurementHold(selected.id, {
                          holdReasonCode: holdCode,
                          holdReferenceId: holdRef,
                        }),
                      t(`Hold requested under ${holdRef} -> Sent to Department Head for approval.`, `${holdRef} রেফারেন্সে স্থগিতের অনুরোধ -> অনুমোদনের জন্য দপ্তর প্রধানের নিকট প্রেরিত।`)
                    )
                  }
                  className="px-3 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md"
                >
                  {t('Request SLA Hold with e-GP Reference', 'ই-জিপি রেফারেন্সসহ এসএলএ স্থগিতের অনুরোধ করুন')}
                </button>
              </div>

              {/* 4. Two-Key Field Resolution Submission (<= 100m GPS check) */}
              <div className="border-t border-slate-100 pt-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <FileCheck2 className="w-3.5 h-3.5 text-slate-500" />
                  {t('Submit Two-Key Field Resolution (≤100m GPS Check)', 'দ্বৈত-যাচাই মাঠ নিষ্পত্তি দাখিল করুন (≤১০০মি জিপিএস যাচাই)')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">
                      {t('After-Photo Lat (Site:', 'পরবর্তী-ছবির অক্ষাংশ (সাইট:')} {selected.lat.toFixed(4)})
                    </label>
                    <input
                      type="text"
                      value={afterLat || selected.lat.toFixed(5)}
                      onChange={(e) => setAfterLat(e.target.value)}
                      className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">
                      {t('After-Photo Lng (Site:', 'পরবর্তী-ছবির দ্রাঘিমাংশ (সাইট:')} {selected.lng.toFixed(4)})
                    </label>
                    <input
                      type="text"
                      value={afterLng || selected.lng.toFixed(5)}
                      onChange={(e) => setAfterLng(e.target.value)}
                      className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={workSummary}
                  onChange={(e) => setWorkSummary(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () =>
                        api.submitResolution(selected.id, {
                          supervisorSignedBySeatId:
                            activeSeat.immediateSupervisorSeatId ?? 'DEPT_HEAD_LGD',
                          afterPhotoUrl:
                            '/src/assets/images/evidence_repaired_road_1795370129487.jpg',
                          afterLat: Number(afterLat || selected.lat),
                          afterLng: Number(afterLng || selected.lng),
                          workSummary,
                        }),
                      t('Resolution submitted -> Moved to PENDING_CITIZEN_VERIFY (72h Two-Key window).', 'নিষ্পত্তি দাখিল করা হয়েছে -> PENDING_CITIZEN_VERIFY-তে স্থানান্তরিত (৭২ ঘণ্টার দ্বৈত-যাচাই উইন্ডো)।')
                    )
                  }
                  className="w-full px-3 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {t('Submit Geo-Tagged Resolution for Citizen Verification', 'নাগরিক যাচাইয়ের জন্য জিও-ট্যাগকৃত নিষ্পত্তি দাখিল করুন')}
                </button>
              </div>

              {/* 5. 48-Hour Officer Right of Reply (if rejected by citizen) */}
              {selected.resolutionReport?.citizenVerdict === 'REJECTED_WITH_EVIDENCE' && (
                <div className="border-t border-slate-100 pt-4 space-y-2 bg-amber-50 p-3 rounded-lg">
                  <div className="text-xs font-semibold text-amber-900 inline-flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {t('48-Hour Officer Right of Reply (Counter-Evidence)', '৪৮-ঘণ্টার কর্মকর্তার জবাব প্রদানের অধিকার (পাল্টা প্রমাণ)')}
                  </div>
                  <p className="text-xs text-amber-800">
                    {t('Citizen rejected:', 'নাগরিক প্রত্যাখ্যান করেছেন:')} {selected.resolutionReport.citizenRejectionReason}
                  </p>
                  <input
                    type="text"
                    value={rebuttalText}
                    onChange={(e) => setRebuttalText(e.target.value)}
                    placeholder={t('Upload field log or counter-evidence explanation...', 'মাঠ লগ বা পাল্টা প্রমাণের ব্যাখ্যা আপলোড করুন...')}
                    className="w-full text-xs border border-amber-300 rounded-md px-2.5 py-1.5 bg-white"
                  />
                  <button
                    type="button"
                    disabled={busy || !rebuttalText.trim()}
                    onClick={() =>
                      runAction(
                        () =>
                          api.submitRebuttal(selected.id, {
                            rebuttalNote: rebuttalText,
                          }),
                        t('Officer rebuttal recorded -> Sent to Department Head for adjudication.', 'কর্মকর্তার আপত্তি লিপিবদ্ধ -> নিষ্পত্তির জন্য দপ্তর প্রধানের নিকট প্রেরিত।')
                      )
                    }
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-800 hover:bg-amber-900 rounded-md"
                  >
                    {t('Submit Counter-Evidence (CONTESTED_BY_OFFICER)', 'পাল্টা প্রমাণ দাখিল করুন (CONTESTED_BY_OFFICER)')}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="text-xs text-slate-500 py-8 text-center">
              {t('Select a ticket from the queue to inspect Doptor routing and SLA controls.', 'দপ্তর প্রেরণ ও এসএলএ নিয়ন্ত্রণ পরিদর্শনের জন্য সারি থেকে একটি টিকিট নির্বাচন করুন।')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
