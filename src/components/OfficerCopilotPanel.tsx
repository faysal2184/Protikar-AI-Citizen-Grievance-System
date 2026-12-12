import React, { useEffect, useState } from 'react';
import { Bot, Check, Copy, Loader2, Send, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { useLang } from '../lib/i18n';
import type { OfficerCopilotResult } from '../shared/types';

interface OfficerCopilotPanelProps {
  complaintId: string;
  /**
   * Optional sink for the one-click "Use Draft" action — e.g., a portal can
   * prefill its own reply/notes field. When omitted, the panel still adopts the
   * draft (copies it to the clipboard, ready to send to the citizen).
   */
  onUseDraft?: (draftText: string, replyLang: 'en' | 'bn') => void;
}

/**
 * Feature 4 — Officer AI Co-pilot (Triage & Field Agent portals).
 * A self-contained "AI অ্যাসিস্ট্যান্ট / AI Co-pilot" card: generates a crisp
 * 2-line executive summary plus an editable, bilingual draft reply the officer
 * can copy and send. Always returns something useful (server falls back to a
 * deterministic template when Gemini is unavailable).
 */
export const OfficerCopilotPanel: React.FC<OfficerCopilotPanelProps> = ({ complaintId, onUseDraft }) => {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<OfficerCopilotResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replyLang, setReplyLang] = useState<'en' | 'bn'>(lang);
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const [used, setUsed] = useState(false);

  // Reset whenever the selected grievance changes.
  useEffect(() => {
    setOpen(false);
    setResult(null);
    setError(null);
    setDraft('');
    setCopied(false);
    setUsed(false);
  }, [complaintId]);

  const generate = async () => {
    setOpen(true);
    setLoading(true);
    setError(null);
    setUsed(false);
    try {
      const r = await api.officerAssist(complaintId);
      setResult(r);
      const useLangKey: 'en' | 'bn' = lang;
      setReplyLang(useLangKey);
      setDraft(useLangKey === 'bn' ? r.draftReplyBn : r.draftReplyEn);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('AI co-pilot unavailable', 'এআই সহকারী উপলব্ধ নয়'));
    } finally {
      setLoading(false);
    }
  };

  const switchReplyLang = (next: 'en' | 'bn') => {
    if (!result) return;
    setReplyLang(next);
    setDraft(next === 'bn' ? result.draftReplyBn : result.draftReplyEn);
    setCopied(false);
    setUsed(false);
  };

  const copyDraft = async () => {
    try {
      await navigator.clipboard?.writeText(draft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  // One-click "Use Draft": hand the (possibly edited) draft to the portal if it
  // wants it, and always adopt it — copied to the clipboard, ready to send to
  // the citizen — with a persistent confirmation.
  const useDraft = async () => {
    if (!draft.trim()) return;
    onUseDraft?.(draft, replyLang);
    try {
      await navigator.clipboard?.writeText(draft);
    } catch {
      /* clipboard is optional — the draft is still adopted */
    }
    setUsed(true);
    setCopied(false);
  };

  return (
    <div className="rounded-lg border" style={{ borderColor: '#D5E8E0' }}>
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : generate())}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-white rounded-t-lg"
        style={{ background: 'linear-gradient(to right, #006A4E, #00523C)' }}
      >
        <span className="flex items-center gap-1.5">
          <Bot className="w-4 h-4" />
          {t('AI Assistant / Co-pilot', 'এআই অ্যাসিস্ট্যান্ট / সহকারী')}
        </span>
        {loading ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Sparkles className="w-3.5 h-3.5" />
        )}
      </button>

      {open && (
        <div className="p-3.5 space-y-3" style={{ backgroundColor: '#F7FAF8' }}>
          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-[#006A4E]" />
              {t('Generating summary & draft reply…', 'সারাংশ ও খসড়া জবাব তৈরি হচ্ছে…')}
            </div>
          )}

          {error && !loading && (
            <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {error}
            </div>
          )}

          {result && !loading && (
            <>
              {/* Executive Summary (bilingual) */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#006A4E]">
                  {t('Executive Summary', 'নির্বাহী সারসংক্ষেপ')}
                </div>
                <p className="text-xs text-slate-800 leading-relaxed bg-white border border-[#D5E8E0] rounded-md px-3 py-2">
                  {t(result.summaryEn, result.summaryBn)}
                </p>
              </div>

              {/* Draft Reply with language toggle + copy */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#006A4E]">
                    {t('Draft Reply to Citizen', 'নাগরিকের জন্য খসড়া জবাব')}
                  </div>
                  <div className="flex items-center gap-1 bg-white border border-[#D5E8E0] rounded-md p-0.5">
                    {(['en', 'bn'] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => switchReplyLang(l)}
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded ${
                          replyLang === l ? 'bg-[#006A4E] text-white' : 'text-slate-600'
                        }`}
                      >
                        {l === 'en' ? 'Eng' : 'বাংলা'}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={6}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setUsed(false);
                  }}
                  className="w-full text-xs border border-slate-300 rounded-md p-2.5 bg-white text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    {result.engine === 'gemini'
                      ? t('Drafted by Gemini — edit before sending.', 'জেমিনি দ্বারা খসড়াকৃত — পাঠানোর আগে সম্পাদনা করুন।')
                      : t('Template draft (AI offline) — edit before sending.', 'টেমপ্লেট খসড়া (এআই অফলাইন) — পাঠানোর আগে সম্পাদনা করুন।')}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={copyDraft}
                      className="px-2.5 py-1 text-[11px] font-semibold text-[#006A4E] bg-white border border-[#D5E8E0] hover:bg-emerald-50 rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? t('Copied', 'কপি হয়েছে') : t('Copy', 'কপি')}
                    </button>
                    <button
                      type="button"
                      onClick={useDraft}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      {used ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                      {t('Use Draft', 'ড্রাফট ব্যবহার করুন')}
                    </button>
                  </div>
                </div>
                {used && (
                  <div className="text-[11px] font-medium text-[#006A4E] bg-emerald-50 border border-[#D5E8E0] rounded-md px-2.5 py-1.5">
                    {t(
                      '✓ Draft adopted — ready to send to the citizen.',
                      '✓ খসড়া গৃহীত — নাগরিকের কাছে পাঠানোর জন্য প্রস্তুত।',
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={generate}
                className="text-[11px] font-semibold text-[#006A4E] hover:underline inline-flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                {t('Regenerate', 'পুনরায় তৈরি করুন')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
