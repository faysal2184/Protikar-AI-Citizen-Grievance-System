import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileText,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  ShieldAlert,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { api, formatSlaCountdown, STATUS_LABELS, TIER_LABELS } from '../lib/api';
import type { Complaint, DoptorSeat } from '../shared/types';
import { useLang } from '../lib/i18n';
import { AiVerificationBadge } from './AiVerificationBadge';
import { AiPhotoVerificationCard } from './AiPhotoVerificationCard';
import { ExecutiveBriefingCard } from './ExecutiveBriefingCard';

interface DeptHeadPortalViewProps {
  complaints: Complaint[];
  doptorSeats: DoptorSeat[];
  onRefresh: () => Promise<void>;
}

export const DeptHeadPortalView: React.FC<DeptHeadPortalViewProps> = ({
  complaints,
  doptorSeats,
  onRefresh,
}) => {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [seatOfficerInput, setSeatOfficerInput] = useState<Record<string, string>>({});
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [heatmapMinimized, setHeatmapMinimized] = useState(false);

  const selectedCase = selectedCaseId
    ? complaints.find((c) => c.id === selectedCaseId) ?? null
    : null;

  useEffect(() => {
    if (!selectedCaseId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedCaseId(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedCaseId]);

  const holdRequests = complaints.filter((c) => c.status === 'HOLD_REQUESTED');
  const contestedTickets = complaints.filter((c) => c.status === 'CONTESTED_BY_OFFICER');
  const level2Escalated = complaints.filter(
    (c) => c.escalationLevel >= 1 && !['CLOSED', 'UNFOUNDED_CLEARED'].includes(c.status)
  );
  const vacantSeats = doptorSeats.filter((s) => s.isVacant);

  const runAction = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await fn();
      await onRefresh();
      setFeedback({ type: 'ok', text: okText });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t('Action failed', 'কার্যক্রম ব্যর্থ হয়েছে'),
      });
    } finally {
      setBusy(false);
    }
  };

  // Unit SLA compliance summary
  const unitMetrics = ['LGD', 'DHAKA_WASA', 'DPDC', 'BRTA', 'POLICE_999', 'HEALTH'].map((dept) => {
    const deptTickets = complaints.filter((c) => c.agencyCode === dept);
    const warningsOrBreaches = deptTickets.filter((c) => {
      const s = formatSlaCountdown(c);
      return s.tone === 'warning' || s.tone === 'breach';
    }).length;
    return {
      dept,
      total: deptTickets.length,
      warningsOrBreaches,
    };
  });

  return (
    <div className="space-y-6">
      {/* AI Executive Briefing (Feature 6) */}
      <ExecutiveBriefingCard />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Pending e-GP Hold Approvals', 'অপেক্ষমাণ ই-জিপি স্থগিতাদেশ অনুমোদন')}</div>
          <div className="text-2xl font-semibold text-indigo-700 font-mono tabular-nums mt-1">
            {holdRequests.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('PPR 2008 SLA pause review', 'পিপিআর ২০০৮ এসএলএ স্থগিত পর্যালোচনা')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Contested Rebuttals', 'বিতর্কিত জবাব')}</div>
          <div className="text-2xl font-semibold text-amber-700 font-mono tabular-nums mt-1">
            {contestedTickets.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('48h Right-of-Reply adjudication', '৪৮ ঘণ্টা জবাব-অধিকার নিষ্পত্তি')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Level 1–2 Escalated', 'লেভেল ১–২ উত্থাপিত')}</div>
          <div className="text-2xl font-semibold text-red-700 font-mono tabular-nums mt-1">
            {level2Escalated.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('Active unit supervisory cases', 'সক্রিয় ইউনিট তদারকি মামলা')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Vacant Doptor Seats', 'শূন্য দপ্তর পদ')}</div>
          <div className="text-2xl font-semibold text-[#006A4E] font-mono tabular-nums mt-1">
            {vacantSeats.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('Zero-Black-Hole fallback active', 'জিরো-ব্ল্যাক-হোল ফলব্যাক সক্রিয়')}</div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: e-GP Hold Approvals & Contested Rebuttals */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {t('e-GP / D-Nothi SLA Hold Approval Queue', 'ই-জিপি / ডি-নথি এসএলএ স্থগিতাদেশ অনুমোদন সারি')}
              </h2>
              <span className="text-xs font-mono text-slate-500">{holdRequests.length} {t('Pending', 'অপেক্ষমাণ')}</span>
            </div>

            {holdRequests.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                {t('No pending e-GP procurement hold requests. Department Officers can request holds from the Officer Desk.', 'কোনো অপেক্ষমাণ ই-জিপি ক্রয় স্থগিতাদেশের অনুরোধ নেই। দপ্তর কর্মকর্তাগণ অফিসার ডেস্ক থেকে স্থগিতাদেশের অনুরোধ করতে পারেন।')}
              </div>
            ) : (
              <div className="space-y-3">
                {holdRequests.map((c) => (
                  <div key={c.id} className="border border-slate-200 rounded-lg p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <button
                        type="button"
                        onClick={() => setSelectedCaseId(c.id)}
                        className="font-semibold text-[#006A4E] hover:underline focus:outline-none focus:underline text-left cursor-pointer"
                      >
                        {c.trackingCode}
                      </button>
                      <span className="text-indigo-700 font-semibold">{c.holdReferenceId}</span>
                    </div>
                    <div className="text-sm font-medium text-slate-900">{c.titleSummary}</div>
                    <div className="text-xs text-slate-600">
                      {t('Requested by', 'অনুরোধকারী')} <span className="font-mono">{c.holdRequestedBySeatId}</span> · {t('Reason:', 'কারণ:')}{' '}
                      <span className="font-mono">{c.holdReasonCode}</span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            () =>
                              api.decideProcurementHold(c.id, {
                                approve: true,
                                note: 'e-GP Tender Reference verified against CPTU registry.',
                              }),
                            `${t('Approved e-GP hold', 'ই-জিপি স্থগিতাদেশ অনুমোদিত')} ${c.holdReferenceId} — ${t('SLA paused.', 'এসএলএ স্থগিত করা হয়েছে।')}`
                          )
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00412F] rounded-md inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t('Approve SLA Hold', 'এসএলএ স্থগিতাদেশ অনুমোদন')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            () =>
                              api.decideProcurementHold(c.id, {
                                approve: false,
                                note: 'Insufficient tender documentation; resume work.',
                              }),
                            `${t('Rejected hold request on', 'স্থগিতাদেশের অনুরোধ প্রত্যাখ্যাত')} ${c.trackingCode} — ${t('returned to IN_PROGRESS.', 'IN_PROGRESS অবস্থায় ফেরত পাঠানো হয়েছে।')}`
                          )
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md inline-flex items-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        {t('Reject Hold', 'স্থগিতাদেশ প্রত্যাখ্যান')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {t('Contested Resolutions (48h Right-of-Reply Adjudication)', 'বিতর্কিত নিষ্পত্তি (৪৮ ঘণ্টা জবাব-অধিকার নিষ্পত্তি)')}
              </h2>
              <span className="text-xs font-mono text-slate-500">{contestedTickets.length} {t('Open', 'উন্মুক্ত')}</span>
            </div>

            {contestedTickets.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                {t('No contested officer rebuttals pending adjudication.', 'নিষ্পত্তির জন্য অপেক্ষমাণ কোনো বিতর্কিত কর্মকর্তা জবাব নেই।')}
              </div>
            ) : (
              <div className="space-y-3">
                {contestedTickets.map((c) => (
                  <div key={c.id} className="border border-amber-200 bg-amber-50/40 rounded-lg p-4 space-y-2.5">
                    <div className="text-xs font-mono font-semibold text-slate-900">
                      {c.trackingCode} · {c.assignedSeatId}
                    </div>
                    <div className="text-sm font-medium text-slate-900">{c.titleSummary}</div>
                    <div className="text-xs text-slate-700">
                      {t('Officer Rebuttal:', 'কর্মকর্তার জবাব:')} {c.resolutionReport?.officerRebuttalNote}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            () =>
                              api.adjudicateRebuttal(c.id, {
                                upholdOfficer: true,
                                note: 'Counter-evidence verified; cleared with zero officer penalty.',
                              }),
                            `${c.trackingCode} ${t('cleared as UNFOUNDED_CLEARED.', 'UNFOUNDED_CLEARED হিসেবে নিষ্পত্তি করা হয়েছে।')}`
                          )
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#006A4E] rounded-md"
                      >
                        {t('Uphold Officer (Clear Penalty)', 'কর্মকর্তার পক্ষে রায় (শাস্তি মওকুফ)')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            () =>
                              api.adjudicateRebuttal(c.id, {
                                upholdOfficer: false,
                                note: 'Rework ordered after site audit.',
                              }),
                            `${c.trackingCode} ${t('returned for field rework.', 'মাঠপর্যায়ে পুনঃকাজের জন্য ফেরত পাঠানো হয়েছে।')}`
                          )
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-md"
                      >
                        {t('Order Rework', 'পুনঃকাজের নির্দেশ')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Unit SLA Breach Heatmap & Vacant Seat Reassignment */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div
              className={`flex items-center justify-between gap-2 ${
                heatmapMinimized ? '' : 'border-b border-slate-100 pb-2.5'
              }`}
            >
              <h2 className="text-sm font-semibold text-slate-900">
                {t('Department SLA Breach Heatmap', 'দপ্তর এসএলএ লঙ্ঘন হিটম্যাপ')}
              </h2>
              <button
                type="button"
                onClick={() => setHeatmapMinimized((prev) => !prev)}
                aria-expanded={!heatmapMinimized}
                className="px-2.5 py-1 text-xs font-medium text-[#006A4E] bg-[#F7FAF8] hover:bg-emerald-50 border border-[#D5E8E0] rounded-md inline-flex items-center gap-1 whitespace-nowrap"
              >
                {heatmapMinimized ? (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    {t('Expand', 'প্রসারিত')}
                  </>
                ) : (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    {t('Minimize', 'সংকুচিত')}
                  </>
                )}
              </button>
            </div>
            {!heatmapMinimized && (
              <div className="divide-y divide-slate-100 text-xs">
                {unitMetrics.map((m) => (
                  <div key={m.dept} className="py-2.5 flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-800">{m.dept}</span>
                    <div className="font-mono tabular-nums flex items-center gap-4">
                      <span className="text-slate-500">{m.total} {t('Tickets', 'টিকিট')}</span>
                      <span
                        className={
                          m.warningsOrBreaches > 0 ? 'text-red-700 font-semibold' : 'text-[#006A4E]'
                        }
                      >
                        {m.warningsOrBreaches} {t('Alerts', 'সতর্কতা')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
              <UserCheck className="w-4 h-4 text-[#006A4E]" />
              <h2 className="text-sm font-semibold text-slate-900">
                {t('Vacant Seat & Incumbent Reassignment', 'শূন্য পদ ও দায়িত্বপ্রাপ্ত কর্মকর্তা পুনর্বরাদ্দ')}
              </h2>
            </div>
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {doptorSeats.slice(0, 8).map((seat) => (
                <div key={seat.doptorSeatId} className="border border-slate-200 rounded-lg p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">{seat.doptorSeatId}</span>
                    <span className={seat.isVacant ? 'text-red-700 font-semibold' : 'text-[#006A4E]'}>
                      {seat.isVacant ? t('VACANT (Fallback Active)', 'শূন্য (ফলব্যাক সক্রিয়)') : seat.incumbentOfficerName}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={seatOfficerInput[seat.doptorSeatId] ?? seat.incumbentOfficerName ?? ''}
                      onChange={(e) =>
                        setSeatOfficerInput((prev) => ({
                          ...prev,
                          [seat.doptorSeatId]: e.target.value,
                        }))
                      }
                      placeholder={t('Assign officer name...', 'কর্মকর্তার নাম বরাদ্দ করুন...')}
                      className="flex-1 text-xs border border-slate-300 rounded-md px-2 py-1"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            api.updateSeat(seat.doptorSeatId, {
                              isVacant: false,
                              incumbentOfficerName:
                                seatOfficerInput[seat.doptorSeatId] || 'Engr. Assigned Officer',
                            }),
                          `${t('Assigned incumbent to', 'দায়িত্বপ্রাপ্ত কর্মকর্তা বরাদ্দ করা হয়েছে')} ${seat.doptorSeatId}.`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-[#006A4E] rounded-md whitespace-nowrap"
                    >
                      {t('Assign', 'বরাদ্দ')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            api.updateSeat(seat.doptorSeatId, {
                              isVacant: !seat.isVacant,
                              incumbentOfficerName: seat.incumbentOfficerName,
                            }),
                          `${t('Toggled vacancy state for', 'শূন্যপদের অবস্থা পরিবর্তন করা হয়েছে')} ${seat.doptorSeatId}.`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                    >
                      {seat.isVacant ? t('Fill', 'পূরণ') : t('Vacate', 'শূন্য করুন')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <ShieldAlert className="w-4 h-4 text-red-700" />
                {t('Escalated Unit Cases', 'উত্থাপিত ইউনিট মামলা')}
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {t('Click ID for details', 'বিস্তারিত দেখতে আইডিতে ক্লিক করুন')}
              </span>
            </div>
            {level2Escalated.length === 0 ? (
              <div className="text-xs text-slate-500 border-t border-slate-100 pt-2">
                {t('No active Level 1–2 escalated cases.', 'কোনো সক্রিয় লেভেল ১–২ উত্থাপিত মামলা নেই।')}
              </div>
            ) : (
              level2Escalated.map((c) => (
                <div
                  key={c.id}
                  className="text-xs border-t border-slate-100 pt-2 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCaseId(c.id)}
                    className="font-mono font-semibold text-[#006A4E] hover:underline focus:outline-none focus:underline text-left cursor-pointer"
                  >
                    {c.trackingCode}
                  </button>
                  <span className={TIER_LABELS[c.urgencyTier].colorClass}>
                    {t('Lvl', 'লেভেল')} {c.escalationLevel} · {t(`status.${c.status}`)}
                  </span>
                </div>
              ))
            )}
          </section>
        </div>
      </div>

      {selectedCase && (() => {
        const sla = formatSlaCountdown(selectedCase);
        const assignedSeat = doptorSeats.find(
          (s) => s.doptorSeatId === selectedCase.assignedSeatId
        );
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
            onClick={() => setSelectedCaseId(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="escalated-case-modal-title"
          >
            <div
              className="bg-white border border-[#D5E8E0] rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span className="font-semibold text-slate-900">
                      {selectedCase.trackingCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={TIER_LABELS[selectedCase.urgencyTier].colorClass}>
                      {t(`tier.${selectedCase.urgencyTier}`)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-sans font-semibold ${STATUS_LABELS[selectedCase.status].colorClass}`}>
                      {t(`status.${selectedCase.status}`)}
                    </span>
                    {(selectedCase.duplicateCount ?? 0) > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          <Layers className="w-3 h-3" />
                          {t('Similar Reports', 'একই এলাকার অভিযোগ')} ({selectedCase.duplicateCount}{t('', 'টি')})
                        </span>
                      </>
                    )}
                  </div>
                  <h3
                    id="escalated-case-modal-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    {selectedCase.titleSummary}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCaseId(null)}
                  aria-label={t('Close case details', 'মামলার বিস্তারিত বন্ধ করুন')}
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-md hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* SLA & Escalation Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-[#F7FAF8] border border-[#D5E8E0] rounded-lg p-3">
                  <div className="text-slate-500 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {t('SLA Status', 'এসএলএ অবস্থা')}
                  </div>
                  <div
                    className={`font-mono font-semibold mt-1 ${
                      sla.tone === 'breach'
                        ? 'text-red-700'
                        : sla.tone === 'warning'
                          ? 'text-amber-700'
                          : 'text-[#006A4E]'
                    }`}
                  >
                    {sla.label}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">{t('Escalation / APA', 'উত্থাপন / এপিএ')}</div>
                  <div className="font-mono font-semibold text-red-700 mt-1">
                    {t('Lvl', 'লেভেল')} {selectedCase.escalationLevel} · {selectedCase.apaPenaltyCount} {t('Penalties', 'শাস্তি')}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">{t('Transfers', 'স্থানান্তর')}</div>
                  <div className="font-mono font-semibold text-slate-900 mt-1">
                    {selectedCase.transferCount}/2 {t('Hops', 'হপ')}
                    {selectedCase.isArbitrationLocked ? ' ' + t('(Locked)', '(লক করা)') : ''}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">{t('AI Triage', 'এআই ট্রায়াজ')}</div>
                  <div className="font-mono font-semibold text-slate-900 mt-1">
                    {(selectedCase.aiConfidence * 100).toFixed(0)}% ·{' '}
                    {selectedCase.detectedLanguage.toUpperCase()}
                  </div>
                </div>
              </div>

              {/* Original Grievance Text */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#006A4E]" />
                  {t('Full Complaint Description', 'সম্পূর্ণ অভিযোগের বিবরণ')}
                </div>
                <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  {selectedCase.rawTextOriginal}
                </p>
                {selectedCase.voiceTranscript && (
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    <span className="font-semibold text-slate-800">{t('Voice Transcript:', 'কণ্ঠ প্রতিলিপি:')}</span>{' '}
                    {selectedCase.voiceTranscript}
                  </div>
                )}
              </div>

              {/* Jurisdiction & Seat Assignment */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                  <div className="font-semibold text-slate-900">{t('Doptor Assignment', 'দপ্তর বরাদ্দ')}</div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">{t('Agency', 'সংস্থা')}</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {selectedCase.agencyCode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">{t('Assigned Seat', 'বরাদ্দকৃত পদ')}</span>
                    <span className="font-mono text-slate-900">
                      {selectedCase.assignedSeatId}
                    </span>
                  </div>
                  {assignedSeat && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">{t('Incumbent', 'দায়িত্বপ্রাপ্ত কর্মকর্তা')}</span>
                      <span className="text-slate-800 text-right">
                        {assignedSeat.isVacant
                          ? t('VACANT (Fallback)', 'শূন্য (ফলব্যাক)')
                          : assignedSeat.incumbentOfficerName ?? assignedSeat.designationTitleEn}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">{t('Office / Level', 'অফিস / স্তর')}</span>
                    <span className="font-mono text-slate-700">
                      {selectedCase.assignedOfficeId} · {selectedCase.assignedRoleLevel}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">{t('Complainant', 'অভিযোগকারী')}</span>
                    <span className="text-slate-800">
                      {selectedCase.isAnonymous
                        ? t('Whistleblower Masked', 'হুইসেলব্লোয়ার গোপনকৃত')
                        : selectedCase.citizenMaskedLabel}
                    </span>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#006A4E]" />
                    {t('Geo-Spatial & Timeline', 'ভূ-স্থানিক ও সময়রেখা')}
                  </div>
                  <div className="text-slate-800">{selectedCase.locationLabel}</div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">{t('Coordinates', 'স্থানাঙ্ক')}</span>
                    <span className="font-mono text-slate-700">
                      {selectedCase.lat.toFixed(5)}, {selectedCase.lng.toFixed(5)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">{t('BBS / Utility', 'বিবিএস / ইউটিলিটি')}</span>
                    <span className="font-mono text-slate-700">
                      {selectedCase.adminGeoCode} · {selectedCase.utilityPolygonCode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">{t('H3 Index', 'এইচ৩ সূচক')}</span>
                    <span className="font-mono text-slate-700">{selectedCase.h3HexIndex}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">{t('SLA Deadline', 'এসএলএ সময়সীমা')}</span>
                    <span className="font-mono text-slate-700">
                      {new Date(selectedCase.slaDeadlineAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Conditional Governance Notes */}
              {(selectedCase.vacantFallbackNote ||
                selectedCase.arbitrationReason ||
                selectedCase.holdReferenceId ||
                selectedCase.cabinetDirective) && (
                <div className="space-y-2 text-xs">
                  {selectedCase.vacantFallbackNote && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
                      <span className="font-semibold">{t('Vacant Seat Fallback:', 'শূন্য পদ ফলব্যাক:')}</span>{' '}
                      {selectedCase.vacantFallbackNote}
                    </div>
                  )}
                  {selectedCase.arbitrationReason && (
                    <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg text-indigo-900">
                      <span className="font-semibold">{t('Arbitration Note:', 'সালিশ নোট:')}</span>{' '}
                      {selectedCase.arbitrationReason}
                    </div>
                  )}
                  {selectedCase.holdReferenceId && (
                    <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg text-indigo-900">
                      <span className="font-semibold">{t('Procurement Hold:', 'ক্রয় স্থগিতাদেশ:')}</span>{' '}
                      <span className="font-mono">{selectedCase.holdReferenceId}</span> (
                      {selectedCase.holdReasonCode})
                      {selectedCase.holdRequestedBySeatId && (
                        <>
                          {' '}
                          · {t('Requested by', 'অনুরোধকারী')}{' '}
                          <span className="font-mono">{selectedCase.holdRequestedBySeatId}</span>
                        </>
                      )}
                      {selectedCase.holdApprovedBySeatId && (
                        <>
                          {' '}
                          · {t('Approved by', 'অনুমোদনকারী')}{' '}
                          <span className="font-mono">{selectedCase.holdApprovedBySeatId}</span>
                        </>
                      )}
                    </div>
                  )}
                  {selectedCase.cabinetDirective && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-900">
                      <span className="font-semibold">{t('Cabinet Directive:', 'মন্ত্রিপরিষদ নির্দেশনা:')}</span>{' '}
                      {selectedCase.cabinetDirective}
                    </div>
                  )}
                </div>
              )}

              {/* Evidence Media */}
              {selectedCase.evidenceMediaUrls.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-900">
                    {t('Submitted Evidence', 'দাখিলকৃত প্রমাণ')} ({selectedCase.evidenceMediaUrls.length})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {selectedCase.evidenceMediaUrls.map((url, idx) => (
                      <img
                        key={idx}
                        src={url}
                        alt={`Evidence ${idx + 1} for ${selectedCase.trackingCode}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-28 object-cover rounded-lg border border-slate-200"
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* AI Photo Verification — authenticity verdict for the citizen's evidence photo */}
              <AiPhotoVerificationCard
                complaintId={selectedCase.id}
                photoUrls={selectedCase.evidenceMediaUrls}
                verification={selectedCase.imageVerification}
                onRefresh={onRefresh}
              />

              {/* Resolution Report */}
              {selectedCase.resolutionReport && (
                <div className="border border-[#D5E8E0] bg-[#F7FAF8] rounded-lg p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 font-semibold text-[#006A4E]">
                    <span>{t('Field Resolution Report', 'মাঠপর্যায়ের নিষ্পত্তি প্রতিবেদন')}</span>
                    <span className="font-mono">
                      {t('GPS Delta', 'জিপিএস পার্থক্য')} {selectedCase.resolutionReport.gpsDistanceMeters}m
                    </span>
                  </div>
                  {selectedCase.resolutionReport.aiVerification && (
                    <AiVerificationBadge
                      verification={selectedCase.resolutionReport.aiVerification}
                      showReason
                    />
                  )}
                  <p className="text-slate-700">{selectedCase.resolutionReport.workSummary}</p>
                  <div className="text-slate-500 font-mono">
                    {t('Submitted by', 'দাখিলকারী')} {selectedCase.resolutionReport.submittedBySeatId} · {t('Signed by', 'স্বাক্ষরকারী')}{' '}
                    {selectedCase.resolutionReport.supervisorSignedBySeatId}
                  </div>
                  {selectedCase.resolutionReport.citizenRejectionReason && (
                    <div className="text-red-800">
                      <span className="font-semibold">{t('Citizen Rejection:', 'নাগরিকের প্রত্যাখ্যান:')}</span>{' '}
                      {selectedCase.resolutionReport.citizenRejectionReason}
                    </div>
                  )}
                  {selectedCase.resolutionReport.officerRebuttalNote && (
                    <div className="text-amber-900">
                      <span className="font-semibold">{t('Officer Rebuttal:', 'কর্মকর্তার জবাব:')}</span>{' '}
                      {selectedCase.resolutionReport.officerRebuttalNote}
                    </div>
                  )}
                </div>
              )}

              {/* Modal Footer */}
              <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs text-slate-500">
                <span className="font-mono">
                  {t('Channel:', 'চ্যানেল:')} {selectedCase.intakeChannel} · {t('Created', 'তৈরি')}{' '}
                  {new Date(selectedCase.createdAt).toLocaleString()}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCaseId(null)}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00412F] rounded-md"
                >
                  {t('Close', 'বন্ধ')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
