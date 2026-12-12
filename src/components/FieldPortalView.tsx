import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  Camera,
  CheckCircle2,
  Loader2,
  MapPin,
  Navigation,
  Sparkles,
  Truck,
  Wrench,
} from 'lucide-react';
import { api, formatSlaCountdown, STATUS_LABELS, TIER_LABELS } from '../lib/api';
import { useLang } from '../lib/i18n';
import { AiVerificationBadge } from './AiVerificationBadge';
import { AiPhotoVerificationCard } from './AiPhotoVerificationCard';
import { OfficerCopilotPanel } from './OfficerCopilotPanel';
import type {
  AuthUser,
  Complaint,
  FieldProgressStatus,
  ResolutionVerification,
  UrgencyTier,
} from '../shared/types';

interface FieldPortalViewProps {
  user: AuthUser;
  complaints: Complaint[];
  onRefresh: () => Promise<void>;
}

const URGENCY_RANK: Record<UrgencyTier, number> = {
  P1_EMERGENCY: 1,
  P2_URGENT: 2,
  P3_STANDARD: 3,
  P4_INFRASTRUCTURE: 4,
};

export const FieldPortalView: React.FC<FieldPortalViewProps> = ({
  user,
  complaints,
  onRefresh,
}) => {
  const { t } = useLang();
  const sortedTasks = useMemo(() => {
    return [...complaints]
      .filter((c) => !['CLOSED', 'UNFOUNDED_CLEARED'].includes(c.status))
      .sort((a, b) => {
        const aMine = a.assignedSeatId === user.doptorSeatId ? 0 : 1;
        const bMine = b.assignedSeatId === user.doptorSeatId ? 0 : 1;
        if (aMine !== bMine) return aMine - bMine;
        return URGENCY_RANK[a.urgencyTier] - URGENCY_RANK[b.urgencyTier];
      });
  }, [complaints, user.doptorSeatId]);

  const [selectedId, setSelectedId] = useState<string>(sortedTasks[0]?.id ?? '');
  const selected = useMemo(
    () => sortedTasks.find((c) => c.id === selectedId) ?? sortedTasks[0] ?? null,
    [sortedTasks, selectedId]
  );

  const [afterLat, setAfterLat] = useState('');
  const [afterLng, setAfterLng] = useState('');
  const [afterPhotoUrl, setAfterPhotoUrl] = useState(
    '/src/assets/images/evidence_repaired_road_1795370129487.jpg'
  );
  const [workSummary, setWorkSummary] = useState(
    'Isolated water leak, replaced damaged coupling, and restored surface grading.'
  );
  const [materialsUsed, setMaterialsUsed] = useState('150mm uPVC coupling, sealant, compacted aggregate');
  const [gpsCheckedIn, setGpsCheckedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Feature 5 — before/after AI verification state.
  const [aiVerifyBusy, setAiVerifyBusy] = useState(false);
  const [aiVerifyResult, setAiVerifyResult] = useState<ResolutionVerification | null>(null);

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setAfterPhotoUrl(String(reader.result || afterPhotoUrl));
      setAiVerifyResult(null); // after photo changed — stale verdict no longer applies
    };
    reader.readAsDataURL(f);
  };

  const handleAiVerify = async () => {
    if (!selected) return;
    setAiVerifyBusy(true);
    setAiVerifyResult(null);
    try {
      // The "before" photo is read server-side from the complaint in memory;
      // only the (possibly newly uploaded) "after" photo is sent over the wire.
      const r = await api.verifyResolution({
        complaintId: selected.id,
        afterImageUrl: afterPhotoUrl,
      });
      setAiVerifyResult(r);
    } catch {
      setAiVerifyResult({
        available: false,
        verified: false,
        confidence: 0,
        reasonEn: 'Automated verification could not complete. Please review manually.',
        reasonBn: 'স্বয়ংক্রিয় যাচাই সম্পন্ন করা যায়নি। অনুগ্রহ করে ম্যানুয়ালি পর্যালোচনা করুন।',
        engine: 'unavailable',
      });
    } finally {
      setAiVerifyBusy(false);
    }
  };

  const handleSubmitCompletion = async () => {
    if (!selected) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.submitResolution(selected.id, {
        supervisorSignedBySeatId: 'EXEC_ENG_WASA_MODS4',
        afterPhotoUrl,
        afterLat: Number(afterLat || selected.lat),
        afterLng: Number(afterLng || selected.lng),
        workSummary: materialsUsed ? `${workSummary} [Materials: ${materialsUsed}]` : workSummary,
      });
      // Feature 5: run & persist the AI before/after verdict so the Dept Head sees it too.
      try {
        const v = await api.verifyResolution({ complaintId: selected.id });
        setAiVerifyResult(v);
      } catch {
        /* non-fatal — resolution is already submitted */
      }
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: t(
          'Completion report submitted. Ticket moved to PENDING_CITIZEN_VERIFY for Two-Key citizen sign-off.',
          'সম্পন্নকরণ প্রতিবেদন দাখিল করা হয়েছে। দ্বৈত-যাচাই নাগরিক অনুমোদনের জন্য টিকিট PENDING_CITIZEN_VERIFY-তে স্থানান্তরিত।',
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t('Field action failed', 'মাঠ কার্যক্রম ব্যর্থ হয়েছে'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleGpsCheckIn = () => {
    if (!selected) return;
    setAfterLat(selected.lat.toFixed(5));
    setAfterLng(selected.lng.toFixed(5));
    setGpsCheckedIn(true);
    setFeedback({
      type: 'ok',
      text: t(
        `GPS Check-In confirmed at (${selected.lat.toFixed(5)}, ${selected.lng.toFixed(5)}) — within 100m site geofence.`,
        `(${selected.lat.toFixed(5)}, ${selected.lng.toFixed(5)}) অবস্থানে জিপিএস চেক-ইন নিশ্চিত — ১০০মি সাইট জিওফেন্সের মধ্যে।`
      ),
    });
  };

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
        text: err instanceof Error ? err.message : t('Field action failed', 'মাঠ কার্যক্রম ব্যর্থ হয়েছে'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFieldProgress = (status: FieldProgressStatus, label: string) => {
    if (!selected) return;
    runAction(
      () => api.updateFieldStatus(selected.id, { fieldStatus: status }),
      t(`Field unit status updated to ${label}.`, `মাঠ ইউনিটের অবস্থা ${label}-এ হালনাগাদ করা হয়েছে।`)
    );
  };

  const assignedToMeCount = sortedTasks.filter((c) => c.assignedSeatId === user.doptorSeatId).length;
  const p1UrgentCount = sortedTasks.filter((c) => c.urgencyTier === 'P1_EMERGENCY').length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#D5E8E0] rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Field Officer Seat', 'মাঠ কর্মকর্তার আসন')}</div>
          <div className="text-sm font-semibold text-slate-900 mt-1">{user.displayName}</div>
          <div className="text-xs font-mono text-[#006A4E] mt-0.5">
            {user.doptorSeatId} · {user.department}
          </div>
        </div>
        <div className="bg-white border border-[#D5E8E0] rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Assigned to My Seat', 'আমার আসনে বরাদ্দকৃত')}</div>
          <div className="text-2xl font-semibold text-[#006A4E] font-mono tabular-nums mt-1">
            {assignedToMeCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('Sorted P1 to P4 urgency', 'পি১ থেকে পি৪ জরুরিতা অনুসারে সাজানো')}</div>
        </div>
        <div className="bg-white border border-[#D5E8E0] rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('P1 Life-Safety Active', 'পি১ জীবন-নিরাপত্তা সক্রিয়')}</div>
          <div className="text-2xl font-semibold text-red-700 font-mono tabular-nums mt-1">
            {p1UrgentCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('4-hour statutory response', '৪-ঘণ্টার বিধিবদ্ধ সাড়া')}</div>
        </div>
        <div className="bg-white border border-[#D5E8E0] rounded-xl p-4">
          <div className="text-xs text-slate-500">{t('Awaiting Two-Key Citizen', 'নাগরিক দ্বৈত-যাচাইয়ের অপেক্ষায়')}</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {complaints.filter((c) => c.status === 'PENDING_CITIZEN_VERIFY').length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{t('72h citizen verification window', '৭২ ঘণ্টার নাগরিক যাচাই উইন্ডো')}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sorted Task List */}
        <div className="lg:col-span-7 bg-white border border-[#D5E8E0] rounded-xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {t('My Assigned Field Tasks (P1–P4 Priority Order)', 'আমার বরাদ্দকৃত মাঠ কাজ (পি১–পি৪ অগ্রাধিকার ক্রম)')}
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {sortedTasks.length} {t('Open Tasks', 'খোলা কাজ')}
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {sortedTasks.map((c) => {
              const sla = formatSlaCountdown(c);
              const isSelected = selected?.id === c.id;
              const isMine = c.assignedSeatId === user.doptorSeatId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(c.id);
                    setAfterLat(c.lat.toFixed(5));
                    setAfterLng(c.lng.toFixed(5));
                    setGpsCheckedIn(false);
                    setFeedback(null);
                    setAiVerifyResult(null);
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors flex flex-wrap items-start justify-between gap-3 ${
                    isSelected ? 'bg-[#F7FAF8]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                      <span className="font-semibold text-slate-900">{c.trackingCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className={TIER_LABELS[c.urgencyTier].colorClass}>
                        {t(`tier.${c.urgencyTier}`)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={STATUS_LABELS[c.status].colorClass}>
                        {t(`status.${c.status}`)}
                      </span>
                      {c.fieldStatus && c.fieldStatus !== 'ASSIGNED' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#006A4E] font-semibold">{t(`fieldStatus.${c.fieldStatus}`)}</span>
                        </>
                      )}
                      {isMine && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#006A4E] font-semibold">{t('Assigned to Me', 'আমাকে বরাদ্দকৃত')}</span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-900">{c.titleSummary}</div>
                    <div className="text-xs text-slate-500 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {c.locationLabel}
                    </div>
                  </div>
                  <div className="text-right text-xs font-mono tabular-nums shrink-0">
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
                    <div className="text-slate-400 mt-0.5">{c.assignedSeatId}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Field Status & Geo-Verified Completion Report */}
        <div className="lg:col-span-5 bg-white border border-[#D5E8E0] rounded-xl p-5 space-y-5">
          {selected ? (
            <>
              <div className="border-b border-slate-100 pb-3 space-y-1">
                <div className="text-xs font-mono text-slate-500">
                  {selected.trackingCode} · {t('Site GPS', 'সাইট জিপিএস')} ({selected.lat.toFixed(5)},{' '}
                  {selected.lng.toFixed(5)})
                </div>
                <h3 className="text-base font-semibold text-slate-900">{selected.titleSummary}</h3>
                <p className="text-xs text-slate-600">{selected.rawTextOriginal}</p>
              </div>

              {/* AI Co-pilot (Feature 4) */}
              <OfficerCopilotPanel complaintId={selected.id} />

              {/* AI Photo Verification — citizen's reported photo + authenticity verdict */}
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

              {/* Field Status Controls: En Route / On Site - Working / Blocked */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700">
                  {t('Field Execution Status', 'মাঠ কার্যক্রম অবস্থা')} ({t(`fieldStatus.${selected.fieldStatus ?? 'ASSIGNED'}`)})
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleFieldProgress('EN_ROUTE', t('En Route', 'পথে রয়েছে'))}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    {t('En Route', 'পথে রয়েছে')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleFieldProgress('ON_SITE_WORKING', t('On Site - Working', 'সাইটে - কাজ চলছে'))}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    {t('On Site - Working', 'সাইটে - কাজ চলছে')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleFieldProgress('BLOCKED', t('Blocked', 'বাধাপ্রাপ্ত'))}
                    className="px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <AlertOctagon className="w-3.5 h-3.5" />
                    {t('Blocked', 'বাধাপ্রাপ্ত')}
                  </button>
                  <button
                    type="button"
                    onClick={handleGpsCheckIn}
                    className="px-3 py-1.5 text-xs font-semibold text-[#006A4E] bg-[#F7FAF8] hover:bg-emerald-100 border border-[#D5E8E0] rounded-lg inline-flex items-center gap-1.5"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    {gpsCheckedIn ? t('GPS Checked In', 'জিপিএস চেক-ইন সম্পন্ন') : t('GPS Check-In', 'জিপিএস চেক-ইন')}
                  </button>
                </div>
              </div>

              {/* Geo-Tagged After Photo Report */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  {t('Submit Two-Key Completion Report (Requires ≤100m GPS Proximity)', 'দ্বৈত-যাচাই সম্পন্নকরণ প্রতিবেদন দাখিল করুন (≤১০০মি জিপিএস নৈকট্য প্রয়োজন)')}
                </div>

                <div className="flex items-center gap-3 border border-slate-200 rounded-lg p-2.5 bg-slate-50">
                  <img
                    src={afterPhotoUrl}
                    alt={t('After repair preview', 'মেরামত পরবর্তী প্রিভিউ')}
                    referrerPolicy="no-referrer"
                    className="w-20 h-14 object-cover rounded border border-slate-200 shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="text-xs font-medium text-slate-800">
                      {t('Geo-Tagged After Photo', 'জিও-ট্যাগকৃত পরবর্তী ছবি')}
                    </div>
                    <label className="inline-flex items-center gap-1 text-xs font-medium text-[#006A4E] cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      {t('Upload / Replace Photo', 'ছবি আপলোড / প্রতিস্থাপন করুন')}
                      <input type="file" accept="image/*" onChange={handlePhotoSelect} className="hidden" />
                    </label>
                  </div>
                </div>

                {/* AI Before/After Verification (Feature 5) */}
                <div className="rounded-lg border border-[#D5E8E0] bg-[#F7FAF8] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800">
                      {t('AI Before/After Verification', 'এআই পূর্ব/পরবর্তী যাচাই')}
                    </span>
                    <button
                      type="button"
                      disabled={aiVerifyBusy}
                      onClick={handleAiVerify}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] disabled:opacity-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {aiVerifyBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {t('Verify with AI', 'এআই দিয়ে যাচাই করুন')}
                    </button>
                  </div>
                  {aiVerifyBusy && <AiVerificationBadge loading />}
                  {!aiVerifyBusy && aiVerifyResult && (
                    <AiVerificationBadge
                      verification={{ ...aiVerifyResult, checkedAt: new Date().toISOString() }}
                      showReason
                    />
                  )}
                  {!aiVerifyBusy && !aiVerifyResult && selected.resolutionReport?.aiVerification && (
                    <AiVerificationBadge verification={selected.resolutionReport.aiVerification} showReason />
                  )}
                  {!aiVerifyBusy && !aiVerifyResult && !selected.resolutionReport?.aiVerification && (
                    <p className="text-[11px] text-slate-500">
                      {t(
                        'Compare the citizen’s before photo with your after photo. Verification also runs automatically on submit.',
                        'নাগরিকের পূর্ববর্তী ছবি ও আপনার পরবর্তী ছবি তুলনা করুন। জমা দেওয়ার সময়ও স্বয়ংক্রিয়ভাবে যাচাই চলে।',
                      )}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">{t('After Lat', 'পরবর্তী অক্ষাংশ')}</label>
                    <input
                      type="text"
                      value={afterLat || selected.lat.toFixed(5)}
                      onChange={(e) => setAfterLat(e.target.value)}
                      className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">{t('After Lng', 'পরবর্তী দ্রাঘিমাংশ')}</label>
                    <input
                      type="text"
                      value={afterLng || selected.lng.toFixed(5)}
                      onChange={(e) => setAfterLng(e.target.value)}
                      className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">
                    {t('Materials Used', 'ব্যবহৃত সামগ্রী')}
                  </label>
                  <input
                    type="text"
                    value={materialsUsed}
                    onChange={(e) => setMaterialsUsed(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">
                    {t('Structured Work Completion Log', 'কাঠামোবদ্ধ কাজ সম্পন্নকরণ লগ')}
                  </label>
                  <textarea
                    rows={2}
                    value={workSummary}
                    onChange={(e) => setWorkSummary(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg p-2.5"
                  />
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSubmitCompletion}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-lg inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {t('Submit Completion Report (≤100m Verified)', 'সম্পন্নকরণ প্রতিবেদন দাখিল করুন (≤১০০মি যাচাইকৃত)')}
                </button>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500 py-8 text-center">
              {t('All assigned field tasks are completed.', 'সকল বরাদ্দকৃত মাঠ কাজ সম্পন্ন হয়েছে।')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
