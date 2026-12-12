import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Flame, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { useLang } from '../lib/i18n';
import type { ExecutiveBriefing } from '../shared/types';

/**
 * Feature 6 — Cabinet / Executive AI Insights.
 * "AI দৈনিক সারসংক্ষেপ / AI Executive Briefing" card: a concise 3-bullet daily
 * briefing (cached 10 min server-side) with a manual Refresh. Falls back to a
 * rule-based briefing when Gemini is unavailable, so it always renders.
 */
export const ExecutiveBriefingCard: React.FC = () => {
  const { t } = useLang();
  const [briefing, setBriefing] = useState<ExecutiveBriefing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (forceRefresh: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.executiveSummary(forceRefresh);
      setBriefing(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load briefing');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const stats = briefing?.stats;
  const statChips: Array<{ label: string; value: number; tone: string }> = stats
    ? [
        { label: t('Open', 'সক্রিয়'), value: stats.open, tone: 'text-[#006A4E]' },
        { label: t('SLA Breaches', 'এসএলএ লঙ্ঘন'), value: stats.slaBreaches, tone: 'text-red-700' },
        { label: t('P1 Emergencies', 'পি১ জরুরি'), value: stats.emergencies, tone: 'text-red-700' },
        { label: t('Escalated', 'উত্থাপিত'), value: stats.escalated, tone: 'text-amber-700' },
      ]
    : [];

  return (
    <section
      className="rounded-xl border overflow-hidden"
      style={{ borderColor: '#B6D8CC' }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-white"
        style={{ background: 'linear-gradient(to right, #006A4E, #00523C)' }}
      >
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4" />
          <div>
            <h2 className="text-sm font-semibold leading-tight">
              {t('AI Executive Briefing', 'এআই দৈনিক সারসংক্ষেপ')}
            </h2>
            <p className="text-[11px] text-emerald-100/90 leading-tight">
              {t('Daily national grievance intelligence', 'জাতীয় অভিযোগ বিষয়ক দৈনিক গোয়েন্দা বিশ্লেষণ')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {briefing && (
            <span className="hidden sm:inline text-[11px] font-mono text-emerald-100/90">
              {briefing.engine === 'gemini'
                ? t('Gemini', 'জেমিনি')
                : t('Rule-based', 'নিয়মভিত্তিক')}
              {briefing.cached ? ` · ${t('cached', 'ক্যাশড')}` : ''}
            </span>
          )}
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading}
            className="px-2.5 py-1 text-[11px] font-semibold bg-white/15 hover:bg-white/25 disabled:opacity-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('Refresh', 'রিফ্রেশ')}
          </button>
        </div>
      </div>

      <div className="p-5 space-y-4" style={{ backgroundColor: '#F7FAF8' }}>
        {loading && !briefing && (
          <div className="flex items-center gap-2 text-xs text-slate-600 py-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#006A4E]" />
            {t('Generating today’s briefing…', 'আজকের সারসংক্ষেপ তৈরি হচ্ছে…')}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {briefing && (
          <>
            {/* Stat chips */}
            {statChips.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {statChips.map((chip) => (
                  <div key={chip.label} className="bg-white border border-[#D5E8E0] rounded-lg px-3 py-2">
                    <div className="text-[11px] text-slate-500">{chip.label}</div>
                    <div className={`text-lg font-mono font-semibold tabular-nums ${chip.tone}`}>
                      {chip.value}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 3-bullet briefing */}
            <ul className="space-y-2">
              {briefing.bullets.map((b, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-sm text-slate-800 bg-white border border-[#D5E8E0] rounded-lg px-3.5 py-2.5"
                >
                  <span
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                    style={{ backgroundColor: '#006A4E' }}
                  >
                    {idx + 1}
                  </span>
                  <span className="leading-relaxed">{t(b.en, b.bn)}</span>
                </li>
              ))}
            </ul>

            {/* Hotspots */}
            {stats && stats.topHotspots.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <Flame className="w-3.5 h-3.5 text-amber-600" />
                  {t('Geographic Hotspots', 'ভৌগোলিক হটস্পট')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {stats.topHotspots.map((h) => (
                    <span
                      key={h.label}
                      className="inline-flex items-center gap-1.5 text-[11px] bg-white border border-[#D5E8E0] rounded-full px-2.5 py-1 text-slate-700"
                    >
                      <span className="truncate max-w-[220px]">{h.label}</span>
                      <span className="font-mono font-semibold text-[#006A4E]">{h.count}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="text-[11px] text-slate-400 font-mono">
              {t('Generated', 'তৈরি')} {new Date(briefing.generatedAt).toLocaleString()}
              {!briefing.available && ` · ${t('AI offline — computed from live stats', 'এআই অফলাইন — লাইভ পরিসংখ্যান থেকে গণনাকৃত')}`}
            </div>
          </>
        )}
      </div>
    </section>
  );
};
