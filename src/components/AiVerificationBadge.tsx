import React from 'react';
import { Loader2, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { useLang } from '../lib/i18n';
import type { ResolutionAiVerification } from '../shared/types';

interface AiVerificationBadgeProps {
  verification?: ResolutionAiVerification | null;
  /** Show the short bilingual reason underneath the badge. */
  showReason?: boolean;
  /** Render a lightweight "checking…" state. */
  loading?: boolean;
  className?: string;
}

/**
 * Feature 5 — Before vs. After Resolution Verification badge.
 * Renders the Gemini-Vision verdict ("AI যাচাইকৃত সমাধান" / "সন্দেহজনক প্রমাণ — রিভিউ প্রয়োজন")
 * or a neutral "manual review" chip when the AI was unavailable.
 */
export const AiVerificationBadge: React.FC<AiVerificationBadgeProps> = ({
  verification,
  showReason = false,
  loading = false,
  className = '',
}) => {
  const { t } = useLang();

  if (loading) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${className}`}
        style={{ borderColor: '#D5E8E0', backgroundColor: '#F7FAF8', color: '#006A4E' }}
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        {t('AI verifying resolution…', 'এআই সমাধান যাচাই করছে…')}
      </span>
    );
  }

  if (!verification) return null;

  const { available, verified, confidence, reasonEn, reasonBn } = verification;
  const pct = Math.round((confidence ?? 0) * 100);

  let tone: { border: string; bg: string; fg: string };
  let icon: React.ReactNode;
  let label: string;

  if (!available) {
    tone = { border: '#CBD5E1', bg: '#F8FAFC', fg: '#475569' };
    icon = <ShieldQuestion className="w-3.5 h-3.5" />;
    label = t('Manual review needed', 'ম্যানুয়াল পর্যালোচনা প্রয়োজন');
  } else if (verified) {
    tone = { border: '#006A4E', bg: '#ECFDF5', fg: '#00523C' };
    icon = <ShieldCheck className="w-3.5 h-3.5" />;
    label = `${t('AI-Verified Resolution', 'এআই যাচাইকৃত সমাধান')} · ${pct}%`;
  } else {
    tone = { border: '#F42A41', bg: '#FEF2F3', fg: '#9F1239' };
    icon = <ShieldAlert className="w-3.5 h-3.5" />;
    label = `${t('Suspicious proof — review needed', 'সন্দেহজনক প্রমাণ — রিভিউ প্রয়োজন')} · ${pct}%`;
  }

  const reason = t(reasonEn || '', reasonBn || '');

  return (
    <div className={`space-y-1 ${className}`}>
      <span
        className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
        style={{ borderColor: tone.border, backgroundColor: tone.bg, color: tone.fg }}
      >
        {icon}
        {label}
      </span>
      {showReason && reason && (
        <p className="text-[11px] leading-snug" style={{ color: tone.fg }}>
          {reason}
        </p>
      )}
    </div>
  );
};
