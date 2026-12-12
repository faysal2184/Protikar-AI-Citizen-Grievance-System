import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  LifeBuoy,
  Loader2,
  LocateFixed,
  Lock,
  MapPin,
  Mic,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Split,
  Square,
  XCircle,
} from 'lucide-react';
import { api, formatSlaCountdown, STATUS_LABELS, TIER_LABELS } from '../lib/api';
import { useLang } from '../lib/i18n';
import { AiVerificationBadge } from './AiVerificationBadge';
import type {
  AiTriageResult,
  AuditLogEntry,
  CitizenIdentity,
  Complaint,
  IntakeChannel,
} from '../shared/types';

interface CitizenPortalViewProps {
  citizen: CitizenIdentity;
  complaints: Complaint[];
  auditLogs?: AuditLogEntry[];
  activeTab?: 'complain' | 'track';
  onTabChange?: (tab: 'complain' | 'track') => void;
  onRefresh: () => Promise<void>;
}

const LOCATION_PRESETS = [
  { label: 'Mirpur-10 Circle, Ward-14 (Dhaka)', lat: 23.8069, lng: 90.3687 },
  { label: 'Dhanmondi Road 27 (DSCC Zone-1)', lat: 23.7461, lng: 90.3742 },
  { label: 'Hemayetpur Link Road (Savar Upazila)', lat: 23.8583, lng: 90.2667 },
  { label: 'Uttara Sector 9 (DESCO Feeder)', lat: 23.8759, lng: 90.3795 },
];

const TIMELINE_STEPS = [
  'Submitted',
  'AI Routed',
  'Field Assigned',
  'Work Completed',
  'Citizen Verify',
  'Closed',
];

const TIMELINE_STEPS_BN = [
  'দাখিল হয়েছে',
  'এআই প্রেরণ',
  'মাঠে বরাদ্দ',
  'কাজ সম্পন্ন',
  'নাগরিক যাচাই',
  'বন্ধ',
];

function computeStageIndex(c: Complaint): number {
  if (c.status === 'CLOSED' || c.status === 'UNFOUNDED_CLEARED') return 5;
  if (c.status === 'PENDING_CITIZEN_VERIFY' || c.status === 'CONTESTED_BY_OFFICER') return 4;
  if (c.resolutionReport) return 3;
  if (c.status === 'IN_PROGRESS' || c.fieldStatus === 'EN_ROUTE' || c.fieldStatus === 'ON_SITE_WORKING') return 2;
  if (
    c.status === 'ROUTED' ||
    c.status === 'TRANSFERRED' ||
    c.status === 'ARBITRATION_LOCKED' ||
    c.status === 'HOLD_REQUESTED' ||
    c.status === 'ON_HOLD_PROCUREMENT' ||
    c.status === 'ESCALATED_TO_CABINET'
  ) {
    return 1;
  }
  return 0;
}

function detectDeviceIntakeChannel(): IntakeChannel {
  if (typeof navigator === 'undefined') return 'WEB_PORTAL';
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string };
  };
  const effectiveType = nav.connection?.effectiveType;
  if (effectiveType === 'slow-2g' || effectiveType === '2g') {
    return 'SMS_USSD_DEGRADED';
  }
  const isStandalone =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(display-mode: standalone)').matches;
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: coarse)').matches;

  if (isStandalone || isMobileUa || isCoarsePointer) {
    return 'MOBILE_OFFLINE_SYNC';
  }
  return 'WEB_PORTAL';
}

export const CitizenPortalView: React.FC<CitizenPortalViewProps> = ({
  citizen,
  complaints,
  auditLogs = [],
  activeTab = 'complain',
  onTabChange,
  onRefresh,
}) => {
  const { t, lang } = useLang();
  const speechRecognitionSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition,
    );
  const [rawText, setRawText] = useState('');
  const [selectedLocIdx, setSelectedLocIdx] = useState(0);
  const [pinLat, setPinLat] = useState(LOCATION_PRESETS[0].lat);
  const [pinLng, setPinLng] = useState(LOCATION_PRESETS[0].lng);
  const [addressText, setAddressText] = useState(LOCATION_PRESETS[0].label);
  const [locationMode, setLocationMode] = useState<'gps' | 'manual'>('manual');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [addressResolving, setAddressResolving] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [addressResults, setAddressResults] = useState<Array<{ label: string; lat: number; lng: number }>>([]);
  const [showCoordInputs, setShowCoordInputs] = useState(false);

  const intakeChannel = detectDeviceIntakeChannel();
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [evidencePreview, setEvidencePreview] = useState<string>('');
  const [uploadedBase64, setUploadedBase64] = useState<string | undefined>(undefined);
  const [uploadedMime, setUploadedMime] = useState<string | undefined>(undefined);

  // Image-to-Grievance (Feature 1) state
  const [imageAnalyzing, setImageAnalyzing] = useState(false);
  const [imageAnalysisNote, setImageAnalysisNote] = useState<
    { type: 'ok' | 'warn' | 'err'; text: string } | null
  >(null);

  // Voice recording & real-time waveform state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceLang, setVoiceLang] = useState<'bn-BD' | 'en-US'>('bn-BD');
  const [waveformBars, setWaveformBars] = useState<number[]>(() => Array(20).fill(14));
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animTimerRef = useRef<number | null>(null);

  // Interactive Pin-Drop Mini Map
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapObjRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);

  const [triageLoading, setTriageLoading] = useState(false);
  const [triageResult, setTriageResult] = useState<AiTriageResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState<AiTriageResult | null>(null);
  const [clarificationText, setClarificationText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Track tab search & filter
  const [trackQuery, setTrackQuery] = useState('');
  const [trackFilter, setTrackFilter] = useState<'ALL' | 'PENDING_VERIFY' | 'ACTIVE' | 'CLOSED'>('ALL');

  // Two-Key Verification Modal state
  const [verifyTicket, setVerifyTicket] = useState<Complaint | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  const citizenTickets = complaints.filter(
    (c) => c.citizenUctHash === citizen.citizenUctHash || c.isAnonymous === false
  );

  const filteredTickets = citizenTickets.filter((c) => {
    if (trackFilter === 'PENDING_VERIFY' && c.status !== 'PENDING_CITIZEN_VERIFY') return false;
    if (
      trackFilter === 'ACTIVE' &&
      ['CLOSED', 'UNFOUNDED_CLEARED', 'PENDING_CITIZEN_VERIFY'].includes(c.status)
    ) {
      return false;
    }
    if (trackFilter === 'CLOSED' && !['CLOSED', 'UNFOUNDED_CLEARED'].includes(c.status)) return false;
    if (trackQuery.trim()) {
      const q = trackQuery.toLowerCase();
      return (
        c.trackingCode.toLowerCase().includes(q) ||
        c.titleSummary.toLowerCase().includes(q) ||
        c.locationLabel.toLowerCase().includes(q) ||
        c.agencyCode.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const resolveAddressFromCoords = async (lat: number, lng: number, accuracyMeters?: number) => {
    setAddressResolving(true);
    try {
      const res = await api.reverseGeocode(lat, lng);
      setAddressText(res.address);
      if (accuracyMeters !== undefined) {
        setGpsStatus({
          type: 'ok',
          text: `${t('Live GPS locked','লাইভ জিপিএস লক হয়েছে')} (±${Math.round(accuracyMeters)}m) — ${t('address auto-filled.','ঠিকানা স্বয়ংক্রিয়ভাবে পূরণ হয়েছে।')}`,
        });
      }
    } catch {
      if (accuracyMeters !== undefined) {
        setGpsStatus({
          type: 'ok',
          text: `${t('Live GPS coordinates captured','লাইভ জিপিএস স্থানাঙ্ক সংগ্রহ করা হয়েছে')} (±${Math.round(accuracyMeters)}m). ${t('You can refine the address manually.','আপনি ঠিকানাটি নিজে সংশোধন করতে পারেন।')}`,
        });
      }
    } finally {
      setAddressResolving(false);
    }
  };

  const resolveAddrRef = useRef(resolveAddressFromCoords);
  resolveAddrRef.current = resolveAddressFromCoords;

  const handleUseLiveGps = () => {
    setGpsStatus(null);
    setAddressResults([]);
    if (!navigator.geolocation) {
      setGpsStatus({
        type: 'err',
        text: t('GPS geolocation is unavailable in this browser. Please enter or pin your location manually.','এই ব্রাউজারে জিপিএস জিওলোকেশন উপলব্ধ নেই। অনুগ্রহ করে আপনার অবস্থান নিজে লিখুন বা পিন করুন।'),
      });
      setLocationMode('manual');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setLocationMode('gps');
        setSelectedLocIdx(-1);
        setPinLat(lat);
        setPinLng(lng);
        if (mapObjRef.current) {
          mapObjRef.current.setView([lat, lng], 15);
        }
        setGpsLoading(false);
        await resolveAddrRef.current(lat, lng, pos.coords.accuracy);
      },
      (err) => {
        setGpsLoading(false);
        setLocationMode('manual');
        const reason =
          err.code === 1
            ? t('Location permission denied. Select an area preset, search an address, or click the map manually.','অবস্থানের অনুমতি প্রত্যাখ্যাত হয়েছে। একটি এলাকা প্রিসেট নির্বাচন করুন, ঠিকানা অনুসন্ধান করুন, অথবা মানচিত্রে ক্লিক করুন।')
            : t('Unable to acquire live GPS signal. Select or pin your location manually.','লাইভ জিপিএস সিগন্যাল পাওয়া যায়নি। আপনার অবস্থান নির্বাচন করুন বা নিজে পিন করুন।');
        setGpsStatus({ type: 'err', text: reason });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleSearchAddress = async () => {
    const q = addressText.trim();
    if (q.length < 2) return;
    setSearchLoading(true);
    setGpsStatus(null);
    try {
      const res = await api.searchGeocode(q);
      setAddressResults(res.results);
      if (res.results.length === 0) {
        setGpsStatus({
          type: 'err',
          text: t('No matching location found. Try clicking directly on the map or adjusting coordinates.','কোনো মিলযুক্ত অবস্থান পাওয়া যায়নি। সরাসরি মানচিত্রে ক্লিক করুন অথবা স্থানাঙ্ক সমন্বয় করুন।'),
        });
      }
    } catch {
      setGpsStatus({
        type: 'err',
        text: t('Address lookup unavailable. Click the map or enter coordinates manually.','ঠিকানা অনুসন্ধান উপলব্ধ নেই। মানচিত্রে ক্লিক করুন অথবা স্থানাঙ্ক নিজে লিখুন।'),
      });
    } finally {
      setSearchLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'complain' || !mapElRef.current || mapObjRef.current) return;
    const map = L.map(mapElRef.current, {
      center: [pinLat, pinLng],
      zoom: 12,
      attributionControl: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map);
    const marker = L.circleMarker([pinLat, pinLng], {
      radius: 8,
      color: '#006A4E',
      fillColor: '#00523C',
      fillOpacity: 0.9,
      weight: 2,
    }).addTo(map);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      const lat = Number(ev.latlng.lat.toFixed(5));
      const lng = Number(ev.latlng.lng.toFixed(5));
      setLocationMode('manual');
      setSelectedLocIdx(-1);
      setAddressResults([]);
      setGpsStatus(null);
      setPinLat(lat);
      setPinLng(lng);
      marker.setLatLng([lat, lng]);
      resolveAddrRef.current(lat, lng);
    });

    mapObjRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapObjRef.current = null;
      markerRef.current = null;
    };
  }, [activeTab]);

  useEffect(() => {
    if (mapObjRef.current && markerRef.current) {
      markerRef.current.setLatLng([pinLat, pinLng]);
      mapObjRef.current.panTo([pinLat, pinLng]);
    }
  }, [pinLat, pinLng]);

  const stopVoiceRecording = () => {
    if (animTimerRef.current) {
      window.clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }
    audioStreamRef.current?.getTracks().forEach((t) => t.stop());
    audioStreamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setIsRecordingVoice(false);
    setWaveformBars(Array(20).fill(14));
  };

  useEffect(() => {
    return () => stopVoiceRecording();
  }, []);

  const handleToggleVoiceRecord = async () => {
    if (isRecordingVoice) {
      stopVoiceRecording();
      return;
    }
    setIsRecordingVoice(true);

    // Try Web Speech API for live Bangla STT
    const SpeechRec =
      (window as unknown as { webkitSpeechRecognition?: new () => unknown; SpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec() as {
          lang: string;
          onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
        };
        rec.lang = voiceLang;
        rec.onresult = (ev) => {
          const transcript = ev.results[0]?.[0]?.transcript;
          if (transcript) {
            setVoiceTranscript(transcript);
            setRawText((prev) => (prev ? `${prev} ${transcript}` : transcript));
          }
        };
        rec.onerror = () => {};
        rec.onend = () => stopVoiceRecording();
        rec.start();
      } catch {
        // continue to waveform fallback
      }
    }

    // Try Web Audio API AnalyserNode for real-time mic waveform
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioStreamRef.current = stream;
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        animTimerRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          const bars = Array.from({ length: 20 }, (_, i) => {
            const val = data[i % data.length] ?? 0;
            return Math.max(12, Math.min(100, Math.round((val / 255) * 100)));
          });
          setWaveformBars(bars);
        }, 80);
        return;
      }
    } catch {
      // Fallback simulated waveform + Bangla STT demo transcript when headless
    }

    let tick = 0;
    animTimerRef.current = window.setInterval(() => {
      tick += 1;
      setWaveformBars(
        Array.from({ length: 20 }, (_, i) =>
          Math.max(18, Math.round(35 + Math.sin(tick * 0.6 + i * 0.5) * 35 + ((i * 7) % 20)))
        )
      );
      if (tick === 16) {
        // Only seed a demo transcript when the browser has no live Web Speech API —
        // a supported browser keeps whatever its recognizer actually heard.
        if (!speechRecognitionSupported) {
          const sampleBn =
            'উত্তরা ৯ নম্বর সেক্টরে ট্রান্সফরমার বিকল হয়ে ২৪ ঘণ্টা ধরে বিদ্যুৎ নেই ও রাস্তায় পানি জমে আছে।';
          setVoiceTranscript(sampleBn);
          setRawText(sampleBn);
        }
        stopVoiceRecording();
      }
    }, 110);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      setEvidencePreview(result);
      setUploadedBase64(result);
      setUploadedMime(file.type || 'image/jpeg');
      setImageAnalysisNote(null);
    };
    reader.readAsDataURL(file);
  };

  const handleAiCheck = async (textOverride?: string) => {
    const text = (typeof textOverride === 'string' ? textOverride : rawText).trim();
    if (!text) return;
    setErrorMsg(null);
    setPreviewLoading(true);
    setPreviewResult(null);
    try {
      const result = await api.previewAiTriage({
        complaint_text: text,
        area_type: 'urban',
        lat: pinLat,
        lng: pinLng,
      });
      setPreviewResult(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('AI Check service error','এআই চেক সেবায় ত্রুটি'));
    } finally {
      setPreviewLoading(false);
    }
  };

  // Feature 1 — Image-to-Grievance: verify the civic photo, draft a bilingual
  // description into the textarea, then trigger JanataVoice-BD AI routing.
  const handleAutoFillFromImage = async () => {
    if (!uploadedBase64) return;
    setImageAnalyzing(true);
    setImageAnalysisNote(null);
    try {
      const r = await api.analyzeImage({ imageBase64: uploadedBase64, imageMimeType: uploadedMime });
      if (!r.available) {
        setImageAnalysisNote({
          type: 'warn',
          text: t(
            'AI auto-fill is unavailable right now — please type your description below.',
            'এআই স্বয়ংক্রিয় পূরণ এই মুহূর্তে উপলব্ধ নয় — অনুগ্রহ করে নিচে বিবরণ নিজে লিখুন।',
          ),
        });
        return;
      }
      if (!r.isCivicIssue) {
        setImageAnalysisNote({
          type: 'err',
          text: t(
            r.rejectionReasonEn || 'This photo does not look like a civic issue. Please upload a photo of the actual problem.',
            r.rejectionReasonBn || 'এই ছবিটি নাগরিক সমস্যা বলে মনে হচ্ছে না। অনুগ্রহ করে প্রকৃত সমস্যার ছবি আপলোড করুন।',
          ),
        });
        return;
      }
      const desc = lang === 'bn' ? r.descriptionBn || r.descriptionEn : r.descriptionEn || r.descriptionBn;
      if (desc) {
        setRawText(desc);
        setImageAnalysisNote({
          type: 'ok',
          text: `${t('Description drafted by AI from your photo.', 'আপনার ছবি থেকে এআই বিবরণ খসড়া করেছে।')}${
            r.suggestedCategory ? ` · ${r.suggestedCategory}` : ''
          }`,
        });
        // Trigger JanataVoice-BD AI routing preview on the generated text.
        void handleAiCheck(desc);
      }
    } catch (err) {
      setImageAnalysisNote({
        type: 'err',
        text: err instanceof Error ? err.message : t('Image analysis failed', 'ছবি বিশ্লেষণ ব্যর্থ হয়েছে'),
      });
    } finally {
      setImageAnalyzing(false);
    }
  };

  const renderAiCheckCard = () => {
    const r = previewResult;
    if (!r) return null;

    // Invalid / garbage / too short → crimson alert.
    if (r.isValid === false) {
      return (
        <div
          className="rounded-lg border p-3.5 space-y-1.5 animate-fade-in-up"
          style={{ borderColor: '#F42A41', backgroundColor: '#FEF2F3' }}
        >
          <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: '#F42A41' }}>
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {r.rejectionStatus || t('Invalid Complaint','অবৈধ অভিযোগ')}
          </div>
          <p className="text-xs leading-relaxed" style={{ color: '#9F1239' }}>
            {r.rejectionReason ||
              t(
                'Please enter a proper complaint with specific details (location, issue, etc.).',
                'অনুগ্রহ করে সুনির্দিষ্ট বিবরণসহ (অবস্থান, সমস্যা ইত্যাদি) একটি সঠিক অভিযোগ লিখুন।',
              )}
          </p>
        </div>
      );
    }

    // Valid → soft-mint Bangladesh-themed routing card.
    const ministry = r.aiRouting?.ministry;
    const department = r.aiRouting?.department;
    const fieldUnit = r.aiRouting?.fieldUnit;
    const category = r.aiRouting?.category || r.subTickets[0]?.categoryCode;
    const slaTier =
      r.aiRouting?.slaTier ||
      (r.subTickets[0] ? t(`tier.${r.subTickets[0].urgencyTier}`) : undefined);
    const clarifications = r.clarifyingQuestionsBn ?? [];

    const rows: Array<{ label: string; value?: string }> = [
      { label: t('Ministry','মন্ত্রণালয়'), value: ministry },
      { label: t('Department / Directorate','অধিদপ্তর / দপ্তর'), value: department },
      { label: t('Field Unit','মাঠপর্যায়ের ইউনিট'), value: fieldUnit },
    ].filter((row) => row.value);

    return (
      <div className="rounded-lg border overflow-hidden animate-fade-in-up" style={{ borderColor: '#B6D8CC' }}>
        <div
          className="flex items-center justify-between px-3.5 py-2 text-xs font-bold text-white"
          style={{ background: 'linear-gradient(to right, #006A4E, #00523C)' }}
        >
          <span className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            {t('AI Routing Preview','এআই রাউটিং প্রিভিউ')}
          </span>
          {r.dispatch999Alert && (
            <span
              className="px-2 py-0.5 rounded-full text-[10px] font-bold animate-pulse"
              style={{ backgroundColor: '#F42A41' }}
            >
              {t('🚨 999 Emergency','🚨 ৯৯৯ জরুরি')}
            </span>
          )}
        </div>

        <div className="p-3.5 space-y-2.5" style={{ backgroundColor: '#F7FAF8' }}>
          {rows.map((row) => (
            <div key={row.label} className="flex items-start justify-between gap-3 text-xs">
              <span className="text-slate-500 shrink-0">{row.label}</span>
              <span className="font-semibold text-slate-900 text-right">{row.value}</span>
            </div>
          ))}

          <div className="flex items-start justify-between gap-3 text-xs pt-2 border-t border-[#D5E8E0]">
            <span className="text-slate-500 shrink-0">{t('Category','অভিযোগের ধরন')}</span>
            <span className="font-semibold text-slate-900 text-right">
              {category || t('Not determined','নির্ধারণ করা যায়নি')}
            </span>
          </div>
          {slaTier && (
            <div className="flex items-start justify-between gap-3 text-xs">
              <span className="text-slate-500 shrink-0">{t('SLA Deadline','SLA সময়সীমা')}</span>
              <span className="font-semibold text-[#006A4E] text-right">{slaTier}</span>
            </div>
          )}

          {clarifications.length > 0 && (
            <div className="mt-1 rounded-md border border-amber-200 bg-amber-50 p-2.5 space-y-1">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-amber-900">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                {t('Needs clarification','স্পষ্টীকরণ প্রয়োজন')}
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-900">
                {clarifications.map((q, idx) => (
                  <li key={idx}>{q}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    );
  };

  const handleRunAiTriage = async (withClarification = false) => {
    setErrorMsg(null);
    setSuccessNotice(null);
    setTriageLoading(true);
    try {
      const result = await api.runAiTriage({
        rawText,
        lat: pinLat,
        lng: pinLng,
        imageBase64: uploadedBase64,
        imageMimeType: uploadedMime,
        clarificationAnswer: withClarification ? clarificationText : undefined,
      });
      setTriageResult(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('AI Triage service error','এআই ট্রায়াজ সেবায় ত্রুটি'));
    } finally {
      setTriageLoading(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!triageResult) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.submitIntake({
        citizenUctHash: citizen.citizenUctHash,
        isAnonymous,
        intakeChannel,
        rawText: clarificationText ? `${rawText} (${clarificationText})` : rawText,
        voiceTranscript: voiceTranscript || undefined,
        lat: pinLat,
        lng: pinLng,
        locationLabel: addressText.trim() || undefined,
        evidenceUrls: evidencePreview ? [evidencePreview] : [],
        triage: triageResult,
      });
      setSuccessNotice(
        res.createdTickets.length > 1
          ? `${t('Compound Case created','যৌথ কেস তৈরি হয়েছে')} (${res.createdTickets.map((t) => t.trackingCode).join(', ')}) — ${res.createdTickets.length}${t(' agencies, case split.','টি সংস্থায় কেস বিভক্ত।')}`
          : `${t('Ticket','টিকিট')} ${res.createdTickets[0]?.trackingCode} ${t('routed to','আসনে প্রেরণ করা হয়েছে:')} ${res.createdTickets[0]?.assignedSeatId}`
      );
      setTriageResult(null);
      setClarificationText('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to create complaint','অভিযোগ তৈরি করা যায়নি'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleTwoKeyVerify = async (verdict: 'ACCEPTED' | 'REJECTED_WITH_EVIDENCE') => {
    if (!verifyTicket) return;
    setVerifyBusy(true);
    setErrorMsg(null);
    try {
      await api.submitVerification(verifyTicket.id, {
        verdict,
        rejectionReason: verdict === 'REJECTED_WITH_EVIDENCE' ? rejectReason : undefined,
      });
      setVerifyTicket(null);
      setRejectReason('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Verification failed','যাচাইকরণ ব্যর্থ হয়েছে'));
    } finally {
      setVerifyBusy(false);
    }
  };

  return (
    <div key={activeTab} className="space-y-6 animate-fade-in-up">
      {/* Complain Tab: AI Multimodal Complaint Filing Studio */}
      {activeTab === 'complain' && (
        <section className="max-w-[780px] mx-auto bg-white border border-[#D5E8E0] rounded-xl p-6 space-y-5">
          {/* Help & Support micro-hero with gently floating civic accents */}
          <div className="relative overflow-hidden rounded-xl border border-[#D5E8E0] bg-gradient-to-r from-[#DCFCE7] to-[#F7FAF8] px-5 py-4 sm:flex sm:items-center sm:gap-4">
            <div className="relative z-10 sm:flex-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#006A4E]">
                <LifeBuoy className="w-3.5 h-3.5" />
                {t('Help & Support','সহায়তা ও সমর্থন')}
              </div>
              <p className="mt-1 text-sm font-medium leading-snug text-[#064E3B]">
                {t("We're here to help you file and resolve your grievance. Describe the issue — our AI assistant guides the rest.","আপনার অভিযোগ দাখিল ও নিষ্পত্তিতে আমরা পাশে আছি। সমস্যাটি বর্ণনা করুন — বাকিটা আমাদের এআই সহকারী পরিচালনা করবে।")}
              </p>
            </div>
            {/* Gently floating helpline-support illustration */}
            <img
              src="/assets/illustrations/helpline-support.jpeg"
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="animate-float shrink-0 mt-3 sm:mt-0 h-24 sm:h-28 w-auto object-contain mix-blend-multiply select-none mx-auto sm:mx-0"
            />
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {t('AI Multimodal Complaint Studio','এআই মাল্টিমোডাল অভিযোগ স্টুডিও')}
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                {t('Submit via Bangla/Banglish/English text, live voice recording, or street photo + GPS pin.','বাংলা/বাংলিশ/ইংরেজি টেক্সট, লাইভ ভয়েস রেকর্ডিং, অথবা রাস্তার ছবি + জিপিএস পিনের মাধ্যমে দাখিল করুন।')}
              </p>
            </div>
            <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-700 font-medium bg-[#F7FAF8] border border-[#D5E8E0] rounded-lg px-3 py-1.5">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="rounded border-slate-300 text-[#006A4E] focus:ring-[#006A4E]"
              />
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              {t('Whistleblower Mode','হুইসেলব্লোয়ার মোড')}
            </label>
          </div>

        {/* Area Preset (Manual Selection) */}
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {t('Area Preset (Manual Selection)','এলাকা প্রিসেট (ম্যানুয়াল নির্বাচন)')}
          </label>
          <select
            value={selectedLocIdx}
            onChange={(e) => {
              const idx = Number(e.target.value);
              setSelectedLocIdx(idx);
              setLocationMode('manual');
              setGpsStatus(null);
              setAddressResults([]);
              if (idx >= 0 && LOCATION_PRESETS[idx]) {
                setPinLat(LOCATION_PRESETS[idx].lat);
                setPinLng(LOCATION_PRESETS[idx].lng);
                setAddressText(LOCATION_PRESETS[idx].label);
                if (mapObjRef.current) {
                  mapObjRef.current.setView([LOCATION_PRESETS[idx].lat, LOCATION_PRESETS[idx].lng], 13);
                }
              }
            }}
            className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
          >
            <option value={-1}>{t('Custom / Live GPS Pin','কাস্টম / লাইভ জিপিএস পিন')}</option>
            {LOCATION_PRESETS.map((loc, idx) => (
              <option key={loc.label} value={idx}>
                {loc.label}
              </option>
            ))}
          </select>
        </div>

        {/* Live GPS Location + Auto-Filled / Manual Address + Interactive Pin-Drop Map */}
        <div className="p-4 bg-[#F7FAF8] border border-[#D5E8E0] rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <MapPin className="w-4 h-4 text-[#006A4E]" />
              {t('Location & Address','অবস্থান ও ঠিকানা')}
              <span className="font-mono font-normal text-slate-500 ml-1">
                ({locationMode === 'gps' ? t('Live GPS','লাইভ জিপিএস') : t('Manual / Map Pin','ম্যানুয়াল / মানচিত্র পিন')})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={gpsLoading}
                onClick={handleUseLiveGps}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift disabled:opacity-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                {gpsLoading ? t('Detecting GPS...','জিপিএস শনাক্ত হচ্ছে...') : t('Use Live GPS','লাইভ জিপিএস ব্যবহার করুন')}
              </button>
              <button
                type="button"
                onClick={() => setShowCoordInputs((prev) => !prev)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md whitespace-nowrap"
              >
                {showCoordInputs ? t('Hide Coordinates','স্থানাঙ্ক লুকান') : t('Manual Lat/Lng','ম্যানুয়াল অক্ষাংশ/দ্রাঘিমাংশ')}
              </button>
            </div>
          </div>

          {/* Address Field (Auto-filled by GPS or editable/searchable manually) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              {t('Street / Ward / Landmark Address','রাস্তা / ওয়ার্ড / ল্যান্ডমার্ক ঠিকানা')}{' '}
              {addressResolving && (
                <span className="text-[#006A4E] font-normal">{t('(Auto-filling from GPS...)','(জিপিএস থেকে স্বয়ংক্রিয়ভাবে পূরণ হচ্ছে...)')}</span>
              )}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={addressText}
                onChange={(e) => {
                  setAddressText(e.target.value);
                  setLocationMode('manual');
                  setSelectedLocIdx(-1);
                }}
                placeholder={t('Auto-filled via Live GPS or type address manually...','লাইভ জিপিএস থেকে স্বয়ংক্রিয়ভাবে পূরণ হয় অথবা ঠিকানা নিজে লিখুন...')}
                className="flex-1 text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
              />
              <button
                type="button"
                disabled={searchLoading || addressText.trim().length < 2}
                onClick={handleSearchAddress}
                className="px-3 py-2 text-xs font-semibold text-[#006A4E] bg-white hover:bg-emerald-50 border border-[#D5E8E0] disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" />
                {searchLoading ? t('Searching...','অনুসন্ধান চলছে...') : t('Find on Map','মানচিত্রে খুঁজুন')}
              </button>
            </div>

            {addressResults.length > 0 && (
              <div className="bg-white border border-[#D5E8E0] rounded-lg divide-y divide-slate-100 max-h-40 overflow-y-auto">
                {addressResults.map((item, idx) => (
                  <button
                    key={`${item.lat}-${item.lng}-${idx}`}
                    type="button"
                    onClick={() => {
                      const lat = Number(item.lat.toFixed(5));
                      const lng = Number(item.lng.toFixed(5));
                      setPinLat(lat);
                      setPinLng(lng);
                      setAddressText(item.label);
                      setLocationMode('manual');
                      setSelectedLocIdx(-1);
                      setAddressResults([]);
                      if (mapObjRef.current) {
                        mapObjRef.current.setView([lat, lng], 15);
                      }
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-[#F7FAF8] flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="font-mono text-[11px] text-[#006A4E] shrink-0">
                      {item.lat.toFixed(4)}, {item.lng.toFixed(4)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {showCoordInputs && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-600 mb-0.5">{t('Latitude (Manual)','অক্ষাংশ (ম্যানুয়াল)')}</label>
                <input
                  type="number"
                  step="0.00001"
                  value={pinLat}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) {
                      setPinLat(val);
                      setLocationMode('manual');
                      setSelectedLocIdx(-1);
                    }
                  }}
                  onBlur={() => resolveAddressFromCoords(pinLat, pinLng)}
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-0.5">{t('Longitude (Manual)','দ্রাঘিমাংশ (ম্যানুয়াল)')}</label>
                <input
                  type="number"
                  step="0.00001"
                  value={pinLng}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) {
                      setPinLng(val);
                      setLocationMode('manual');
                      setSelectedLocIdx(-1);
                    }
                  }}
                  onBlur={() => resolveAddressFromCoords(pinLat, pinLng)}
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-900"
                />
              </div>
            </div>
          )}

          {gpsStatus && (
            <div
              className={`px-3 py-2 rounded-lg border text-xs ${
                gpsStatus.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {gpsStatus.text}
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">{t('Click anywhere on the map to pin & auto-fill address','পিন করতে ও ঠিকানা স্বয়ংক্রিয়ভাবে পূরণ করতে মানচিত্রের যেকোনো স্থানে ক্লিক করুন')}</span>
              <span className="font-mono text-[#006A4E] tabular-nums">
                {pinLat.toFixed(5)}, {pinLng.toFixed(5)}
              </span>
            </div>
            <div
              ref={mapElRef}
              className="w-full h-40 rounded-lg border border-[#D5E8E0] overflow-hidden"
            />
          </div>
        </div>

        {/* Voice Recording Widget with Real-Time Waveform */}
        <div className="p-3 bg-[#F7FAF8] border border-[#D5E8E0] rounded-lg space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-800">
              {t('Voice Recorder & STT Preview','ভয়েস রেকর্ডার ও এসটিটি প্রিভিউ')}
            </span>
            <div className="flex items-center gap-2">
              {/* Bangla / English speech-recognition language toggle */}
              <div className="flex items-center gap-1 bg-white border border-[#D5E8E0] rounded-md p-0.5">
                {(['bn-BD', 'en-US'] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    disabled={isRecordingVoice}
                    onClick={() => setVoiceLang(l)}
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded disabled:opacity-60 ${
                      voiceLang === l ? 'bg-[#006A4E] text-white' : 'text-slate-600'
                    }`}
                  >
                    {l === 'bn-BD' ? 'বাংলা' : 'Eng'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleToggleVoiceRecord}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 ${
                  isRecordingVoice
                    ? 'bg-red-700 text-white'
                    : 'bg-[#006A4E] text-white hover:bg-[#00523C]'
                }`}
              >
                {isRecordingVoice ? (
                  <>
                    <Square className="w-3 h-3" />
                    {t('Stop Recording','রেকর্ডিং বন্ধ করুন')}
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    {t('Record Voice','ভয়েস রেকর্ড করুন')}
                  </>
                )}
              </button>
            </div>
          </div>
          <div className="h-7 flex items-center gap-1 px-1">
            {waveformBars.map((h, i) => (
              <div
                key={i}
                style={{ height: `${h}%` }}
                className={`flex-1 rounded-sm transition-all duration-75 ${
                  isRecordingVoice ? 'bg-[#006A4E]' : 'bg-slate-300'
                }`}
              />
            ))}
          </div>
          {!speechRecognitionSupported && (
            <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
              {t(
                'Live voice recognition isn’t supported in this browser. Please type your complaint below, or try Chrome/Edge.',
                'এই ব্রাউজারে লাইভ ভয়েস রিকগনিশন সমর্থিত নয়। অনুগ্রহ করে নিচে অভিযোগ টাইপ করুন, অথবা Chrome/Edge ব্যবহার করুন।',
              )}
            </div>
          )}
          {voiceTranscript && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-[#006A4E] bg-white border border-[#D5E8E0] rounded px-2.5 py-1.5">
                {t('Transcript:','ট্রান্সক্রিপ্ট:')} {voiceTranscript}
              </div>
              <button
                type="button"
                disabled={previewLoading || !rawText.trim()}
                onClick={() => handleAiCheck()}
                className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] disabled:opacity-50 rounded-md inline-flex items-center gap-1.5"
              >
                {previewLoading ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                {t('AI Check','AI চেক করুন')}
              </button>
            </div>
          )}
        </div>

        {/* Complaint Description */}
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {t('Grievance Description (Bangla / Banglish / English)','অভিযোগের বিবরণ (বাংলা / বাংলিশ / ইংরেজি)')}
          </label>
          <textarea
            rows={3}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (!e.target.value.trim()) setPreviewResult(null);
            }}
            placeholder={t('Describe the issue in Bangla, Banglish, or English...','বাংলা, বাংলিশ বা ইংরেজিতে সমস্যাটি বর্ণনা করুন...')}
            className="w-full text-sm border border-slate-300 rounded-lg p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
          />

          {/* AI Check — pre-submit routing preview */}
          <div className="mt-2 space-y-2.5">
            <button
              type="button"
              disabled={previewLoading || !rawText.trim()}
              onClick={() => handleAiCheck()}
              className="w-full py-2 px-4 text-sm font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              {previewLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {previewLoading ? t('Checking...','যাচাই করা হচ্ছে...') : t('AI Check','AI চেক করুন')}
            </button>
            {renderAiCheckCard()}
          </div>
        </div>

        {/* Photo Evidence Attachment */}
        <div className="flex items-center justify-between gap-4 border border-dashed border-slate-300 rounded-lg p-3 bg-slate-50">
          <div className="flex items-center gap-3 min-w-0">
            {evidencePreview ? (
              <img
                src={evidencePreview}
                alt={t('Complaint site evidence','অভিযোগের স্থানের প্রমাণ')}
                referrerPolicy="no-referrer"
                className="w-14 h-12 object-cover rounded border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-14 h-12 rounded border border-slate-200 bg-white flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4 text-slate-400" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-800 truncate">
                {evidencePreview ? t('Geo-tagged site photo attached','জিও-ট্যাগযুক্ত স্থানের ছবি সংযুক্ত করা হয়েছে') : t('Attach street photo (optional)','রাস্তার ছবি সংযুক্ত করুন (ঐচ্ছিক)')}
              </div>
              <div className="text-xs text-slate-500">{t('Analyzed by Gemini Vision & OCR','জেমিনি ভিশন ও ওসিআর দ্বারা বিশ্লেষিত')}</div>
            </div>
          </div>
          <label className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0">
            {t('Upload','আপলোড')}
            <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
          </label>
        </div>

        {/* Feature 1 — Image-to-Grievance: AI reads the photo, drafts the description & routes it */}
        {evidencePreview && (
          <div className="space-y-2">
            <button
              type="button"
              disabled={imageAnalyzing || !uploadedBase64}
              onClick={handleAutoFillFromImage}
              className="w-full py-2 px-4 text-sm font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              {imageAnalyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {imageAnalyzing
                ? t('Analyzing photo with AI...', 'এআই দিয়ে ছবি বিশ্লেষণ চলছে...')
                : t('Auto-fill with AI', 'AI দিয়ে বিবরণ লিখুন')}
            </button>
            {imageAnalysisNote && (
              <div
                className={`px-3 py-2 rounded-lg border text-xs flex items-start gap-2 ${
                  imageAnalysisNote.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : imageAnalysisNote.type === 'warn'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {imageAnalysisNote.type === 'ok' ? (
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{imageAnalysisNote.text}</span>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successNotice}</span>
            </div>
            {onTabChange && (
              <button
                type="button"
                onClick={() => onTabChange('track')}
                className="px-2.5 py-1 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-md whitespace-nowrap"
              >
                {t('Track Ticket →','টিকিট অগ্রগতি →')}
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={triageLoading || !rawText.trim()}
          onClick={() => handleRunAiTriage(false)}
          className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2"
        >
          <Send className="w-4 h-4" />
          {triageLoading ? t('Analyzing via Gemini AI...','জেমিনি এআই-এর মাধ্যমে বিশ্লেষণ চলছে...') : t('Analyze & Preview AI Routing','বিশ্লেষণ করুন ও এআই প্রেরণ প্রিভিউ দেখুন')}
        </button>

        {/* AI Triage Preview / Clarifying Questions */}
        {triageResult && (
          <div className="border-t border-slate-200 pt-4 space-y-3">
            {triageResult.isValid === false ? (
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg space-y-2">
                <div className="text-xs font-semibold text-rose-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {triageResult.rejectionStatus || t('Invalid Input','অবৈধ ইনপুট')}
                </div>
                <p className="text-xs text-rose-800 leading-relaxed">
                  {triageResult.rejectionReason ||
                    t(
                      'This does not look like a valid civic grievance. Please describe your issue clearly.',
                      'এটি একটি বৈধ নাগরিক অভিযোগ বলে মনে হচ্ছে না। অনুগ্রহ করে আপনার সমস্যাটি স্পষ্টভাবে বর্ণনা করুন।',
                    )}
                </p>
                <p className="text-[11px] text-rose-700/80">
                  {t(
                    'Edit your description above, then run the analysis again.',
                    'উপরে আপনার বিবরণ সম্পাদনা করে আবার বিশ্লেষণ চালান।',
                  )}
                </p>
              </div>
            ) : (
              <>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">{t('AI Triage Assessment','এআই ট্রায়াজ মূল্যায়ন')}</span>
              <span className="font-mono text-slate-600 tabular-nums">
                {t('Confidence','আস্থা')} {(triageResult.confidence * 100).toFixed(0)}% · {t('Lang','ভাষা')}{' '}
                {triageResult.detectedLanguage.toUpperCase()}
              </span>
            </div>

            {triageResult.needsClarification ? (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg space-y-2.5">
                <div className="text-xs font-semibold text-amber-900">
                  {t('Confidence below 60% — Clarification Required Before Ticket Creation','আস্থা ৬০%-এর নিচে — টিকিট তৈরির আগে স্পষ্টীকরণ প্রয়োজন')}
                </div>
                <ul className="text-xs text-amber-900 space-y-1 list-disc pl-4">
                  {triageResult.clarifyingQuestionsBn.map((q, idx) => (
                    <li key={idx}>
                      {q}{' '}
                      {triageResult.clarifyingQuestionsEn[idx]
                        ? `(${triageResult.clarifyingQuestionsEn[idx]})`
                        : ''}
                    </li>
                  ))}
                </ul>
                <input
                  type="text"
                  value={clarificationText}
                  onChange={(e) => setClarificationText(e.target.value)}
                  placeholder={t('Provide specific landmark, street, or utility issue...','নির্দিষ্ট ল্যান্ডমার্ক, রাস্তা বা সেবা সংক্রান্ত সমস্যা উল্লেখ করুন...')}
                  className="w-full text-xs border border-amber-300 bg-white rounded-md px-3 py-2 text-slate-900"
                />
                <button
                  type="button"
                  disabled={!clarificationText.trim() || triageLoading}
                  onClick={() => handleRunAiTriage(true)}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md"
                >
                  {t('Re-Evaluate with Clarification','স্পষ্টীকরণসহ পুনঃমূল্যায়ন করুন')}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-slate-600">
                  {t('Location NER:','অবস্থান NER:')}{' '}
                  <span className="font-medium text-slate-900">{triageResult.extractedLocation}</span>
                  {triageResult.isCompound && (
                    <span className="ml-2 font-semibold text-indigo-700 inline-flex items-center gap-1">
                      <Split className="w-3.5 h-3.5" />
                      {t('Compound Split','যৌথ বিভাজন')} ({triageResult.subTickets.length} {t('Agencies','সংস্থা')})
                    </span>
                  )}
                </div>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                  {triageResult.subTickets.map((st, idx) => (
                    <div key={idx} className="p-3 bg-slate-50 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900">{st.titleEn}</span>
                        <span className={TIER_LABELS[st.urgencyTier]?.colorClass ?? 'text-slate-700'}>
                          {t(`tier.${st.urgencyTier}`)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600">{st.titleBn}</div>
                      <div className="text-xs font-mono text-slate-500">
                        {st.agencyCode} · {t('Seat','আসন')} {st.suggestedSeatId}
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmSubmit}
                  className="w-full py-2 px-4 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                >
                  {submitting ? t('Routing to Doptor Seats...','দপ্তর আসনে প্রেরণ করা হচ্ছে...') : t('Confirm & Dispatch Official Tickets','নিশ্চিত করুন ও সরকারি টিকিট প্রেরণ করুন')}
                </button>
              </div>
            )}
              </>
            )}
          </div>
        )}
      </section>
      )}

      {/* Track Tab: Live Citizen Timeline & Two-Key Verification */}
      {activeTab === 'track' && (
      <section className="max-w-[960px] mx-auto space-y-5">
        {/* Smart-tracking hero banner */}
        <div className="relative overflow-hidden rounded-xl border border-[#D5E8E0] bg-gradient-to-r from-[#DCFCE7] to-[#F7FAF8] px-5 py-4 sm:flex sm:items-center sm:gap-4">
          <div className="relative z-10 sm:flex-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#006A4E]">
              <MapPin className="w-3.5 h-3.5" />
              {t('Smart Tracking','স্মার্ট ট্র্যাকিং')}
            </div>
            <p className="mt-1 text-sm font-medium leading-snug text-[#064E3B]">
              {t('Follow every grievance in real time — from routing to field resolution and your final verification.','প্রতিটি অভিযোগ বাস্তব সময়ে অনুসরণ করুন — প্রেরণ থেকে মাঠপর্যায়ের নিষ্পত্তি ও আপনার চূড়ান্ত যাচাইকরণ পর্যন্ত।')}
            </p>
          </div>
          <img
            src="/assets/illustrations/smart-tracking.jpeg"
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="animate-float shrink-0 mt-3 sm:mt-0 h-24 sm:h-28 w-auto object-contain mix-blend-multiply select-none mx-auto sm:mx-0"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D5E8E0] pb-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {t('Live Citizen Status Tracker & Two-Key Verification','লাইভ নাগরিক অবস্থা ট্র্যাকার ও দ্বৈত-কী যাচাইকরণ')}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {t('Track complaint progress step-by-step from routing through field completion and citizen verification.','প্রেরণ থেকে মাঠপর্যায়ের কাজ সম্পন্ন ও নাগরিক যাচাইকরণ পর্যন্ত অভিযোগের অগ্রগতি ধাপে ধাপে অনুসরণ করুন।')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {filteredTickets.length} {t('Cases','কেস')}
            </span>
            {onTabChange && (
              <button
                type="button"
                onClick={() => onTabChange('complain')}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-lg whitespace-nowrap"
              >
                {t('+ New Complaint','+ নতুন অভিযোগ')}
              </button>
            )}
          </div>
        </div>

        {/* Search & Status Filter Bar */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={trackQuery}
              onChange={(e) => setTrackQuery(e.target.value)}
              placeholder={t('Search by tracking code (BD-2026-...), location, or agency...','ট্র্যাকিং কোড (BD-2026-...), অবস্থান বা সংস্থা দিয়ে অনুসন্ধান করুন...')}
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#D5E8E0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#006A4E]"
            />
          </div>
          <div className="flex items-center gap-1 bg-white border border-[#D5E8E0] rounded-lg p-1">
            {(
              [
                ['ALL', t('All','সব')],
                ['PENDING_VERIFY', t('Verify Action','যাচাই পদক্ষেপ')],
                ['ACTIVE', t('In Progress','চলমান')],
                ['CLOSED', t('Closed','বন্ধ')],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTrackFilter(k)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                  trackFilter === k ? 'bg-[#006A4E] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {filteredTickets.map((c) => {
            const sla = formatSlaCountdown(c);
            const statusInfo = STATUS_LABELS[c.status];
            const tierInfo = TIER_LABELS[c.urgencyTier];
            const stageIdx = computeStageIndex(c);

            return (
              <article
                key={c.id}
                className="bg-white border border-[#D5E8E0] rounded-xl p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
                      <span className="font-semibold text-slate-900">{c.trackingCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className={tierInfo.colorClass}>{t(`tier.${c.urgencyTier}`)}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-sans font-semibold ${statusInfo.colorClass}`}>
                        {t(`status.${c.status}`)}
                      </span>
                      {c.isAnonymous && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans text-slate-600">{t('Whistleblower Masked','হুইসেলব্লোয়ার গোপন')}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{c.titleSummary}</h3>
                  </div>

                  <div className="text-right text-xs font-mono tabular-nums">
                    <div
                      className={
                        sla.tone === 'breach'
                          ? 'text-red-700 font-semibold'
                          : sla.tone === 'warning'
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-700'
                      }
                    >
                      <Clock className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                      {sla.label}
                    </div>
                    <div className="text-slate-500 mt-0.5">{c.agencyCode}</div>
                  </div>
                </div>

                {/* Visual 6-Stage Step-by-Step Timeline */}
                <div className="grid grid-cols-6 gap-1 pt-1">
                  {TIMELINE_STEPS.map((label, idx) => {
                    const done = idx <= stageIdx;
                    return (
                      <div key={label} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full ${
                            done ? 'bg-[#006A4E]' : 'bg-slate-200'
                          }`}
                        />
                        <div
                          className={`text-[10px] leading-tight truncate ${
                            done ? 'font-semibold text-[#006A4E]' : 'text-slate-400'
                          }`}
                        >
                          {t(label, TIMELINE_STEPS_BN[idx])}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <p className="text-sm text-slate-600 leading-relaxed">{c.rawTextOriginal}</p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    {c.locationLabel}
                  </span>
                  <span className="font-mono">{t('Seat:','আসন:')} {c.assignedSeatId}</span>
                  <span className="font-mono">H3: {c.h3HexIndex}</span>
                  {c.parentCaseId && (
                    <span className="font-mono text-indigo-700">{t('Compound Sub-Ticket','যৌথ উপ-টিকিট')}</span>
                  )}
                </div>

                {c.holdReferenceId && (
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-900">
                    <span className="font-semibold">{t('Public Procurement Milestone:','সরকারি ক্রয় মাইলফলক:')}</span> {t('SLA paused under','এসএলএ স্থগিত রাখা হয়েছে')}{' '}
                    <span className="font-mono font-semibold">{c.holdReferenceId}</span> ({c.holdReasonCode})
                  </div>
                )}

                {(() => {
                  const latestAudit = auditLogs.find((a) => a.complaintId === c.id);
                  if (!latestAudit) return null;
                  return (
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {t('SHA-256 Ledger:','SHA-256 লেজার:')} {latestAudit.eventType} · {latestAudit.entryHash.slice(0, 28)}…
                    </div>
                  );
                })()}

                {/* Two-Key Verification Action Banner */}
                {c.status === 'PENDING_CITIZEN_VERIFY' && c.resolutionReport && (
                  <div className="p-4 bg-[#F7FAF8] border border-[#D5E8E0] rounded-lg space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-[#006A4E]">
                        {t('Two-Key Citizen Verification Required (72h Window)','দ্বৈত-কী নাগরিক যাচাইকরণ প্রয়োজন (৭২ ঘণ্টার সময়সীমা)')}
                      </div>
                      <span className="text-xs font-mono text-[#006A4E]">
                        {t('GPS Verified:','জিপিএস যাচাইকৃত:')} {c.resolutionReport.gpsDistanceMeters}m {t('from site','সাইট থেকে')} (&le;100m)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                      <img
                        src={c.resolutionReport.afterPhotoUrl}
                        alt={t('Geo-tagged after repair photo','জিও-ট্যাগযুক্ত মেরামত-পরবর্তী ছবি')}
                        referrerPolicy="no-referrer"
                        className="w-full h-24 object-cover rounded-md border border-[#D5E8E0]"
                      />
                      <div className="sm:col-span-2 space-y-2">
                        {c.resolutionReport.aiVerification && (
                          <AiVerificationBadge verification={c.resolutionReport.aiVerification} />
                        )}
                        <p className="text-xs text-slate-700">{c.resolutionReport.workSummary}</p>
                        <button
                          type="button"
                          onClick={() => setVerifyTicket(c)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-md"
                        >
                          {t('Confirm Resolved / Reject & Reopen','নিষ্পত্তি নিশ্চিত করুন / প্রত্যাখ্যান ও পুনরায় চালু করুন')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
          {filteredTickets.length === 0 && (
            <div className="bg-white border border-[#D5E8E0] rounded-xl p-8 text-center text-xs text-slate-500">
              {t('No matching complaints found for the selected filter.','নির্বাচিত ফিল্টারের জন্য কোনো মিলযুক্ত অভিযোগ পাওয়া যায়নি।')}
            </div>
          )}
        </div>
      </section>
      )}

      {/* Two-Key Citizen Verification Modal */}
      {verifyTicket && verifyTicket.resolutionReport && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/assets/illustrations/problem-resolved.jpeg"
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  className="hidden sm:block h-12 w-16 shrink-0 rounded-lg object-cover border border-[#D5E8E0] shadow-sm"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-slate-900">
                    {t('Two-Key Resolution Verification','দ্বৈত-কী নিষ্পত্তি যাচাইকরণ')}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    {verifyTicket.trackingCode} · {t('After-Photo GPS Delta','কাজ-পরবর্তী ছবির জিপিএস পার্থক্য')}{' '}
                    {verifyTicket.resolutionReport.gpsDistanceMeters}m
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVerifyTicket(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-xs font-medium text-slate-500 mb-1">{t('Before (Reported)','পূর্ববর্তী (রিপোর্টকৃত)')}</div>
                {verifyTicket.evidenceMediaUrls[0] ? (
                  <img
                    src={verifyTicket.evidenceMediaUrls[0]}
                    alt={t('Before evidence','পূর্ববর্তী প্রমাণ')}
                    referrerPolicy="no-referrer"
                    className="w-full h-32 object-cover rounded-lg border border-slate-200"
                  />
                ) : (
                  <div className="w-full h-32 bg-slate-100 rounded-lg flex items-center justify-center text-xs text-slate-400">
                    {t('No initial photo','কোনো প্রাথমিক ছবি নেই')}
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500 mb-1">{t('After (Field Report)','পরবর্তী (মাঠ প্রতিবেদন)')}</div>
                <img
                  src={verifyTicket.resolutionReport.afterPhotoUrl}
                  alt={t('After resolution','নিষ্পত্তি-পরবর্তী')}
                  referrerPolicy="no-referrer"
                  className="w-full h-32 object-cover rounded-lg border border-emerald-300"
                />
              </div>
            </div>

            {verifyTicket.resolutionReport.aiVerification && (
              <AiVerificationBadge
                verification={verifyTicket.resolutionReport.aiVerification}
                showReason
              />
            )}

            <div className="text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200">
              <span className="font-semibold">{t('Field Worker Log:','মাঠকর্মীর লগ:')}</span>{' '}
              {verifyTicket.resolutionReport.workSummary}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('If rejecting, provide reason & on-site evidence note','প্রত্যাখ্যান করলে কারণ ও সরেজমিন প্রমাণের নোট দিন')}
              </label>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t('e.g., Drain cover missing again / water still leaking...','যেমন, ড্রেনের ঢাকনা আবার নেই / এখনও পানি চুইয়ে পড়ছে...')}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={verifyBusy || !rejectReason.trim()}
                onClick={() => handleTwoKeyVerify('REJECTED_WITH_EVIDENCE')}
                className="px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                {t('Reject & Reopen','প্রত্যাখ্যান ও পুনরায় চালু')}
              </button>
              <button
                type="button"
                disabled={verifyBusy}
                onClick={() => handleTwoKeyVerify('ACCEPTED')}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-lg inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('Confirm Resolved & Close','নিষ্পত্তি নিশ্চিত করুন ও বন্ধ করুন')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
