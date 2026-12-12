import React, { useEffect, useState } from 'react';
import {
  ImageIcon,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Sparkles,
} from 'lucide-react';
import { api } from '../lib/api';
import { useLang } from '../lib/i18n';
import type { ImageVerification } from '../shared/types';

interface AiPhotoVerificationCardProps {
  complaintId: string;
  /** The citizen's attached evidence photos (data URL / asset path / https). */
  photoUrls?: string[];
  /** Verdict already stored on the complaint (from background analysis on submit). */
  verification?: ImageVerification | null;
  /** Show the citizen photo thumbnails inside the card (portals that don't already render them). */
  showThumbnails?: boolean;
  /** Re-pull the parent's data after a fresh verification persists on the server. */
  onRefresh?: () => void;
  className?: string;
}

/**
 * Officer / ministry-facing AI photo-authenticity card. Shown in the receiving
 * portals (Triage, Department Officer, Field Agent, Department Head) next to the
 * citizen's attached photo. Surfaces the Gemini-Vision verdict — a green
 * "verified issue photo" badge or an amber "possibly wrong/irrelevant photo"
 * warning — and a "Verify Photo with AI" button to run it on demand when the
 * photo wasn't pre-analysed. Citizens never see this (they have no AI photo check).
 */
export const AiPhotoVerificationCard: React.FC<AiPhotoVerificationCardProps> = ({
  complaintId,
  photoUrls = [],
  verification = null,
  showThumbnails = false,
  onRefresh,
  className = '',
}) => {
  const { t } = useLang();
  const [current, setCurrent] = useState<ImageVerification | null>(verification);
  const [busy, setBusy] = useState(false);

  // Reset to the stored verdict whenever we switch to a different grievance.
  useEffect(() => {
    setCurrent(verification);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complaintId]);

  const hasPhoto = photoUrls.length > 0;

  const runVerify = async () => {
    setBusy(true);
    try {
      const result = await api.verifyImage(complaintId);
      setCurrent(result);
      onRefresh?.();
    } catch {
      setCurrent({
        available: false,
        isGenuineIssue: true,
        confidence: 0,
        summaryEn: 'Automated photo verification could not complete. Please review the photo manually.',
        summaryBn: 'স্বয়ংক্রিয় ছবি যাচাই সম্পন্ন করা যায়নি। অনুগ্রহ করে ছবিটি ম্যানুয়ালি পর্যালোচনা করুন।',
        engine: 'unavailable',
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setBusy(false);
    }
  };

  // Badge tone + label from the current verdict.
  const pct = current ? Math.round((current.confidence ?? 0) * 100) : 0;
  let tone: { border: string; bg: string; fg: string };
  let icon: React.ReactNode;
  let label: string;

  if (!current || !current.available) {
    tone = { border: '#CBD5E1', bg: '#F8FAFC', fg: '#475569' };
    icon = <ShieldQuestion className="w-3.5 h-3.5" />;
    label = current
      ? t('Not verified — manual review', 'যাচাই হয়নি — ম্যানুয়াল পর্যালোচনা')
      : t('Not analysed yet', 'এখনো বিশ্লেষণ করা হয়নি');
  } else if (current.isGenuineIssue) {
    tone = { border: '#006A4E', bg: '#ECFDF5', fg: '#00523C' };
    icon = <ShieldCheck className="w-3.5 h-3.5" />;
    label = `${t('✅ Verified issue photo', '✅ যাচাইকৃত সমস্যার ছবি')} · ${pct}%`;
  } else {
    tone = { border: '#D97706', bg: '#FFFBEB', fg: '#92400E' };
    icon = <ShieldAlert className="w-3.5 h-3.5" />;
    label = `${t('⚠️ Possibly wrong/irrelevant photo', '⚠️ ভুল বা অপ্রাসঙ্গিক ছবি হতে পারে')} · ${pct}%`;
  }

  const reason = current ? t(current.summaryEn || '', current.summaryBn || '') : '';

  return (
    <div
      className={`rounded-lg border p-3 space-y-2.5 ${className}`}
      style={{ borderColor: '#D5E8E0', backgroundColor: '#F7FAF8' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <ImageIcon className="w-3.5 h-3.5 text-[#006A4E]" />
          {t('AI Photo Verification', 'AI ছবির যাচাইকরণ')}
        </span>
        {hasPhoto && (
          <button
            type="button"
            disabled={busy}
            onClick={runVerify}
            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] disabled:opacity-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {current
              ? t('Re-verify Photo', 'ছবি পুনঃযাচাই')
              : t('Verify Photo with AI', 'AI দিয়ে ছবি যাচাই করুন')}
          </button>
        )}
      </div>

      {showThumbnails && hasPhoto && (
        <div className="flex flex-wrap gap-2">
          {photoUrls.map((url, idx) => (
            <img
              key={idx}
              src={url}
              alt={`Citizen evidence ${idx + 1}`}
              referrerPolicy="no-referrer"
              className="w-20 h-16 object-cover rounded border border-slate-200"
            />
          ))}
        </div>
      )}

      {!hasPhoto ? (
        <p className="text-[11px] text-slate-500">
          {t('No photo attached to this grievance.', 'এই অভিযোগে কোনো ছবি সংযুক্ত নেই।')}
        </p>
      ) : (
        <div className="space-y-1">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
            style={{ borderColor: tone.border, backgroundColor: tone.bg, color: tone.fg }}
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : icon}
            {busy ? t('AI analysing photo…', 'এআই ছবি বিশ্লেষণ করছে…') : label}
          </span>
          {!busy && reason && (
            <p className="text-[11px] leading-snug" style={{ color: tone.fg }}>
              {reason}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
