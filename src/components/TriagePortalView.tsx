import React, { useMemo, useState } from 'react';
import { CheckCircle2, Gavel, Layers, Split } from 'lucide-react';
import { api, formatSlaCountdown, STATUS_LABELS, TIER_LABELS } from '../lib/api';
import { useLang } from '../lib/i18n';
import { OfficerCopilotPanel } from './OfficerCopilotPanel';
import { AiPhotoVerificationCard } from './AiPhotoVerificationCard';
import type { Complaint, DoptorSeat, MasterCluster, UrgencyTier } from '../shared/types';

interface TriagePortalViewProps {
  complaints: Complaint[];
  clusters: MasterCluster[];
  allSeats: DoptorSeat[];
  onRefresh: () => Promise<void>;
}

export const TriagePortalView: React.FC<TriagePortalViewProps> = ({
  complaints,
  clusters,
  allSeats,
  onRefresh,
}) => {
  const { t } = useLang();
  const [selectedId, setSelectedId] = useState<string>('');
  const [targetSeatId, setTargetSeatId] = useState('ZEO_DNCC_ZONE_2');
  const [agencyCode, setAgencyCode] = useState('LGD');
  const [urgencyTier, setUrgencyTier] = useState<UrgencyTier>('P2_URGENT');
  const [enableSplit, setEnableSplit] = useState(false);
  const [splitAgency, setSplitAgency] = useState('DHAKA_WASA');
  const [splitSeat, setSplitSeat] = useState('FIELD_WASA_MIRPUR');
  const [splitTitle, setSplitTitle] = useState('');

  const [arbBindingSeat, setArbBindingSeat] = useState('EXEC_ENG_LGED_SAVAR');
  const [arbNote, setArbNote] = useState(
    'GIS boundary verification confirms Upazila LGED engineering jurisdiction.'
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const triageQueue = useMemo(
    () =>
      complaints.filter(
        (c) =>
          !c.triageReviewed ||
          (c.aiConfidence >= 0.6 && c.aiConfidence < 0.85) ||
          c.status === 'ARBITRATION_LOCKED'
      ),
    [complaints]
  );

  const selected = useMemo(
    () =>
      complaints.find((c) => c.id === selectedId) ??
      triageQueue[0] ??
      complaints[0] ??
      null,
    [complaints, triageQueue, selectedId]
  );

  const lowConfCount = complaints.filter((c) => !c.triageReviewed || c.aiConfidence < 0.85).length;
  const arbCount = complaints.filter((c) => c.status === 'ARBITRATION_LOCKED').length;
  const duplicateReports = clusters.reduce((acc, cl) => acc + Math.max(0, cl.linkedComplaintCount - 1), 0);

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
        text: err instanceof Error ? err.message : t('Triage operation failed', 'ট্রায়াজ কার্যক্রম ব্যর্থ হয়েছে'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Low-Confidence Queue (60–84%)', 'নিম্ন-আত্মবিশ্বাস সারি (৬০–৮৪%)')}</div>
          <div className="text-2xl font-semibold text-amber-700 font-mono tabular-nums mt-1">
            {lowConfCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('Requires human GRO confirmation', 'মানব GRO-এর নিশ্চিতকরণ প্রয়োজন')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('2-Hop Arbitration Locked', '২-হপ মধ্যস্থতা স্থগিত')}</div>
          <div className="text-2xl font-semibold text-indigo-700 font-mono tabular-nums mt-1">
            {arbCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('Binding seat assignment required', 'বাধ্যতামূলক দপ্তর বরাদ্দ প্রয়োজন')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('H3 Geo-Spatial Clusters', 'H3 ভূ-স্থানিক ক্লাস্টার')}</div>
          <div className="text-2xl font-semibold text-[#006A4E] font-mono tabular-nums mt-1">
            {clusters.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{duplicateReports} {t('deduplicated reports', 'সদৃশ অপসারিত প্রতিবেদন')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Compound Cases Active', 'সক্রিয় যৌগিক কেস')}</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {complaints.filter((c) => c.parentCaseId !== null).length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('Parent/Child multi-agency tickets', 'মূল/শাখা বহু-সংস্থা টিকিট')}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Triage & Arbitration Queue */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {t('AI Confidence Review & 2-Hop Arbitration Queue', 'এআই আত্মবিশ্বাস পর্যালোচনা ও ২-হপ মধ্যস্থতা সারি')}
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {triageQueue.length} {t('Priority Items', 'অগ্রাধিকার আইটেম')}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {(triageQueue.length > 0 ? triageQueue : complaints.slice(0, 5)).map((c) => {
                const sla = formatSlaCountdown(c);
                const isSelected = selected?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setAgencyCode(c.agencyCode);
                      setUrgencyTier(c.urgencyTier);
                      setFeedback(null);
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex flex-wrap items-start justify-between gap-3 ${
                      isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                        <span className="font-semibold text-slate-900">{c.trackingCode}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t('AI', 'এআই')} {(c.aiConfidence * 100).toFixed(0)}%</span>
                        <span aria-hidden="true">·</span>
                        <span className={STATUS_LABELS[c.status].colorClass}>
                          {t(`status.${c.status}`)}
                        </span>
                        {(c.duplicateCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-amber-800">
                            <Layers className="w-3 h-3" />
                            {t('Similar', 'একই এলাকা')} ({c.duplicateCount}{t('', 'টি')})
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-medium text-slate-900">{c.titleSummary}</div>
                      <div className="text-xs text-slate-500 truncate max-w-lg">{c.rawTextOriginal}</div>
                    </div>
                    <div className="text-right text-xs font-mono tabular-nums shrink-0">
                      <div className={TIER_LABELS[c.urgencyTier].colorClass}>
                        {t(`tier.${c.urgencyTier}`)}
                      </div>
                      <div className="text-slate-500 mt-0.5">{sla.label}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Geo-Spatial Duplicate Clusters */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#006A4E]" />
              <h3 className="text-sm font-semibold text-slate-900">
                {t('Geo-Spatial Duplicate Clusters (200m Radius · Uber H3 Res-8)', 'ভূ-স্থানিক সদৃশ ক্লাস্টার (২০০মি ব্যাসার্ধ · Uber H3 Res-8)')}
              </h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {clusters.map((cl) => (
                <div key={cl.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-semibold text-slate-900">
                      {cl.h3HexIndex} · {cl.aiCategoryCode}
                    </div>
                    <div className="text-slate-500 font-mono">
                      {t('Centroid', 'কেন্দ্রবিন্দু')} ({cl.centerLat.toFixed(4)}, {cl.centerLng.toFixed(4)})
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-semibold text-[#006A4E]">
                      {cl.linkedComplaintCount} {t('Linked Reports', 'সংযুক্ত প্রতিবেদন')}
                    </div>
                    <div className="text-slate-500">{t('Priority Boost', 'অগ্রাধিকার বৃদ্ধি')} +{cl.dynamicPriorityBoost}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Triage Classification Override, Compound Splitter, & Arbitration */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          {selected ? (
            <>
              <div className="border-b border-slate-100 pb-3 space-y-1">
                <div className="flex items-center justify-between text-xs font-mono text-slate-500">
                  <span className="font-semibold text-slate-900">{selected.trackingCode}</span>
                  <span>{t('AI Confidence', 'এআই আত্মবিশ্বাস')} {(selected.aiConfidence * 100).toFixed(0)}%</span>
                </div>
                <h3 className="text-base font-semibold text-slate-900">{selected.titleSummary}</h3>
                <p className="text-xs text-slate-600">{selected.rawTextOriginal}</p>
              </div>

              {(selected.duplicateCount ?? 0) > 0 && (
                <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <Layers className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <span className="font-semibold">
                      {t('Similar Reports', 'একই এলাকার অভিযোগ')} ({selected.duplicateCount}{t('', 'টি')})
                    </span>{' '}
                    {t(
                      'nearby citizens reported the same issue within 500m — priority auto-boosted at ≥3.',
                      '৫০০ মিটারের মধ্যে কাছাকাছি নাগরিকরা একই সমস্যা জানিয়েছেন — ৩টিতে পৌঁছালে অগ্রাধিকার স্বয়ংক্রিয়ভাবে বৃদ্ধি পায়।',
                    )}
                  </span>
                </div>
              )}

              {/* AI Co-pilot (Feature 4) */}
              <OfficerCopilotPanel complaintId={selected.id} />

              {/* AI Photo Verification — officer sees the citizen photo + authenticity verdict */}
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

              {selected.status === 'ARBITRATION_LOCKED' ? (
                <div className="space-y-3 bg-indigo-50/50 border border-indigo-200 rounded-lg p-4">
                  <div className="text-xs font-semibold text-indigo-950 flex items-center gap-1.5">
                    <Gavel className="w-4 h-4" />
                    {t('Resolve 2-Hop Jurisdiction Dispute', '২-হপ এখতিয়ার বিরোধ নিষ্পত্তি')} ({selected.transferCount}/2 {t('Transfers', 'স্থানান্তর')})
                  </div>
                  <p className="text-xs text-indigo-900">{selected.arbitrationReason}</p>
                  <select
                    value={arbBindingSeat}
                    onChange={(e) => setArbBindingSeat(e.target.value)}
                    className="w-full text-xs border border-indigo-200 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {allSeats
                      .filter((s) => !s.isVacant)
                      .map((s) => (
                        <option key={s.doptorSeatId} value={s.doptorSeatId}>
                          {s.doptorSeatId} ({s.directorateCode})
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
                          `${t('Binding arbitration assigned to', 'বাধ্যতামূলক মধ্যস্থতা বরাদ্দ করা হয়েছে:')} ${arbBindingSeat}.`
                        )
                      }
                      className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg"
                    >
                      {t('Issue Binding Route', 'বাধ্যতামূলক প্রেরণ জারি করুন')}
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
                              decisionNote: 'Cleared as unfounded after triage inspection.',
                            }),
                          t('Marked UNFOUNDED_CLEARED (zero officer penalty).', 'UNFOUNDED_CLEARED হিসেবে চিহ্নিত (কোনো কর্মকর্তা শাস্তি নেই)।')
                        )
                      }
                      className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                    >
                      {t('Mark Unfounded', 'ভিত্তিহীন চিহ্নিত করুন')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="text-xs font-semibold text-slate-900">
                    {t('Review Classification & Route to Department Seat', 'শ্রেণিবিন্যাস পর্যালোচনা ও দপ্তর আসনে প্রেরণ')}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">{t('Agency', 'সংস্থা')}</label>
                      <select
                        value={agencyCode}
                        onChange={(e) => setAgencyCode(e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                      >
                        <option value="LGD">LGD (City Corp / LGED)</option>
                        <option value="DHAKA_WASA">DHAKA_WASA</option>
                        <option value="DPDC">DPDC / DESCO</option>
                        <option value="BRTA">BRTA</option>
                        <option value="POLICE_999">POLICE_999</option>
                        <option value="HEALTH">HEALTH</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">{t('Urgency Tier', 'জরুরিতা স্তর')}</label>
                      <select
                        value={urgencyTier}
                        onChange={(e) => setUrgencyTier(e.target.value as UrgencyTier)}
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                      >
                        <option value="P1_EMERGENCY">{t('P1 Emergency (4h)', 'পি১ জরুরি (৪ ঘণ্টা)')}</option>
                        <option value="P2_URGENT">{t('P2 Urgent (48h)', 'পি২ অতীব জরুরি (৪৮ ঘণ্টা)')}</option>
                        <option value="P3_STANDARD">{t('P3 Standard (7d)', 'পি৩ সাধারণ (৭ দিন)')}</option>
                        <option value="P4_INFRASTRUCTURE">{t('P4 Infrastructure (30d)', 'পি৪ অবকাঠামো (৩০ দিন)')}</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {t('Target Doptor Seat', 'লক্ষ্য দপ্তর আসন')}
                    </label>
                    <select
                      value={targetSeatId}
                      onChange={(e) => setTargetSeatId(e.target.value)}
                      className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                    >
                      {allSeats.map((s) => (
                        <option key={s.doptorSeatId} value={s.doptorSeatId}>
                          {s.doptorSeatId} ({s.directorateCode}){s.isVacant ? ` ${t('[VACANT]', '[শূন্য]')}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableSplit}
                      onChange={(e) => setEnableSplit(e.target.checked)}
                      className="rounded border-slate-300 text-[#006A4E]"
                    />
                    <Split className="w-3.5 h-3.5 text-slate-500" />
                    {t('Split Compound Multi-Department Child Ticket', 'যৌগিক বহু-দপ্তর শাখা টিকিট বিভাজন')}
                  </label>

                  {enableSplit && (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={splitAgency}
                          onChange={(e) => setSplitAgency(e.target.value)}
                          className="text-xs border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                        >
                          <option value="DHAKA_WASA">DHAKA_WASA</option>
                          <option value="LGD">LGD</option>
                          <option value="DPDC">DPDC</option>
                          <option value="BRTA">BRTA</option>
                        </select>
                        <select
                          value={splitSeat}
                          onChange={(e) => setSplitSeat(e.target.value)}
                          className="text-xs font-mono border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                        >
                          {allSeats
                            .filter((s) => !s.isVacant)
                            .map((s) => (
                              <option key={s.doptorSeatId} value={s.doptorSeatId}>
                                {s.doptorSeatId}
                              </option>
                            ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        value={splitTitle}
                        onChange={(e) => setSplitTitle(e.target.value)}
                        placeholder={t('Child ticket summary (e.g., Clear blocked storm drain)', 'শাখা টিকিট সারাংশ (উদাহরণ: অবরুদ্ধ ঝড়ের নালা পরিষ্কার)')}
                        className="w-full text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        () =>
                          api.triageRoute(selected.id, {
                            targetSeatId,
                            urgencyTier,
                            agencyCode,
                            ...(enableSplit
                              ? {
                                  splitSecondAgencyCode: splitAgency,
                                  splitSecondSeatId: splitSeat,
                                  splitSecondTitle: splitTitle,
                                }
                              : {}),
                          }),
                        enableSplit
                          ? `${t('Verified and split into Parent/Child tickets routed to', 'যাচাইকৃত এবং মূল/শাখা টিকিটে বিভাজন করে প্রেরিত:')} ${targetSeatId} & ${splitSeat}.`
                          : `${t('Classification verified and routed to', 'শ্রেণিবিন্যাস যাচাইকৃত এবং প্রেরিত:')} ${targetSeatId}.`
                      )
                    }
                    className="w-full py-2 px-4 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00412F] rounded-lg inline-flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {t('Confirm Triage & Route Ticket', 'ট্রায়াজ নিশ্চিত ও টিকিট প্রেরণ করুন')}
                  </button>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
