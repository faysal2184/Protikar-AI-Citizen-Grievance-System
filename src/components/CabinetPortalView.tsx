import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { ChevronDown, ChevronUp, Download, FileText, Maximize2, Minimize2, Printer, Radio, Send, ShieldAlert } from 'lucide-react';
import { api, STATUS_LABELS, TIER_LABELS } from '../lib/api';
import { useLang } from '../lib/i18n';
import { ExecutiveBriefingCard } from './ExecutiveBriefingCard';
import type {
  Complaint,
  CrisisZone,
  DepartmentConnector,
  DoptorSeat,
  GisJurisdiction,
  MasterCluster,
} from '../shared/types';

interface CabinetPortalViewProps {
  complaints: Complaint[];
  departments: DepartmentConnector[];
  doptorSeats: DoptorSeat[];
  clusters: MasterCluster[];
  jurisdictions: GisJurisdiction[];
  crisisZones: CrisisZone[];
  onRefresh: () => Promise<void>;
}

export const CabinetPortalView: React.FC<CabinetPortalViewProps> = ({
  complaints,
  departments,
  doptorSeats,
  clusters,
  jurisdictions,
  crisisZones,
  onRefresh,
}) => {
  const { t } = useLang();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [directiveText, setDirectiveText] = useState(
    'Deploy immediate emergency response unit and report within 4 hours to Cabinet GRS Cell.'
  );
  const [targetSeatId, setTargetSeatId] = useState('EXEC_ENG_WASA_MODS4');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showApaReport, setShowApaReport] = useState(false);
  const [heatmapMinimized, setHeatmapMinimized] = useState(false);

  const escalatedTickets = complaints.filter(
    (c) => c.status === 'ESCALATED_TO_CABINET' || c.escalationLevel >= 2
  );
  const primaryCrisis = crisisZones[0];

  useEffect(() => {
    if (!showApaReport) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowApaReport(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showApaReport]);

  const apaRows = departments.map((d) => {
    const deptTickets = complaints.filter((c) => c.agencyCode === d.code);
    const activeCount = deptTickets.filter(
      (c) => !['CLOSED', 'UNFOUNDED_CLEARED'].includes(c.status)
    ).length;
    const escalatedCount = deptTickets.filter((c) => c.escalationLevel >= 1).length;
    const p1Count = deptTickets.filter((c) => c.urgencyTier === 'P1_EMERGENCY').length;
    return {
      ...d,
      activeCount,
      escalatedCount,
      p1Count,
    };
  });

  const avgApaScore =
    departments.length > 0
      ? departments.reduce((sum, d) => sum + d.apaScore, 0) / departments.length
      : 0;
  const avgSlaCompliance =
    departments.length > 0
      ? departments.reduce((sum, d) => sum + d.slaCompliancePct, 0) / departments.length
      : 0;
  const totalResolved = departments.reduce((sum, d) => sum + d.resolvedCount, 0);
  const totalBreached = departments.reduce((sum, d) => sum + d.breachedCount, 0);

  const handleDownloadApaCsv = () => {
    const escapeCsv = (val: string | number) => {
      const s = String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      'Agency Code',
      'Department / Agency',
      'Ministry',
      'ESB Tier',
      'APA Score',
      'SLA Compliance (%)',
      'Active Tickets',
      'Escalated Cases',
      'P1 Emergencies',
      'Resolved Count',
      'Breached Count',
      'Connector Status',
    ];
    const rows = apaRows.map((d) => [
      d.code,
      d.name,
      d.ministry,
      `Tier ${d.esbTier}`,
      d.apaScore.toFixed(1),
      d.slaCompliancePct.toFixed(1),
      d.activeCount,
      d.escalatedCount,
      d.p1Count,
      d.resolvedCount,
      d.breachedCount,
      d.enabled ? 'ACTIVE' : 'DISABLED',
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCsv).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'national-apa-governance-scorecard-fy2026-27.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [23.805, 90.35],
      zoom: 12,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors · National Cabinet GIS',
      maxZoom: 18,
    }).addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    for (const j of jurisdictions) {
      L.polygon(j.polygonCoords, {
        color: '#475569',
        weight: 1,
        dashArray: '4 4',
        fillColor: '#94a3b8',
        fillOpacity: 0.06,
      }).addTo(group);
    }

    for (const z of crisisZones) {
      if (!z.isActive) continue;
      L.polygon(z.polygonCoords, {
        color: '#F42A41',
        weight: 2,
        fillColor: '#F42A41',
        fillOpacity: 0.14,
      }).addTo(group);
    }

    const anyCrisisActive = crisisZones.some((z) => z.isActive);
    for (const cluster of clusters) {
      const hot = cluster.linkedComplaintCount >= 2 || anyCrisisActive;
      L.polygon(cluster.hexBoundary, {
        color: hot ? '#d97706' : '#006A4E',
        weight: 1.5,
        fillColor: hot ? '#f59e0b' : '#10b981',
        fillOpacity: hot ? 0.28 : 0.15,
      })
        .bindPopup(
          `<strong>H3 Res-8: ${cluster.h3HexIndex}</strong><br/>Reports: ${cluster.linkedComplaintCount}`
        )
        .addTo(group);
    }

    for (const c of complaints) {
      const color =
        c.urgencyTier === 'P1_EMERGENCY'
          ? '#F42A41'
          : c.urgencyTier === 'P2_URGENT'
            ? '#d97706'
            : '#006A4E';
      L.circleMarker([c.lat, c.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      })
        .bindPopup(`<strong>${c.trackingCode}</strong><br/>${c.titleSummary}`)
        .addTo(group);
    }
  }, [complaints, clusters, jurisdictions, crisisZones]);

  useEffect(() => {
    if (!heatmapMinimized && mapRef.current) {
      const id = window.setTimeout(() => {
        mapRef.current?.invalidateSize();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [heatmapMinimized]);

  const handleToggleCrisis = async () => {
    if (!primaryCrisis) return;
    setBusy(true);
    try {
      await api.toggleCrisis(primaryCrisis.id, !primaryCrisis.isActive);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDirective = async (complaintId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await api.cabinetDirective(complaintId, {
        directive: directiveText,
        targetSeatId,
      });
      await onRefresh();
      setFeedback(
        t(
          'Binding Cabinet directive issued and logged to SHA-256 audit ledger.',
          'বাধ্যতামূলক মন্ত্রিপরিষদ নির্দেশনা জারি করা হয়েছে এবং SHA-256 অডিট লেজারে অন্তর্ভুক্ত করা হয়েছে।',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* AI Executive Briefing (Feature 6) */}
      <ExecutiveBriefingCard />

      {/* Disaster Crisis Mode Control Banner */}
      {primaryCrisis && (
        <div
          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4 ${
            primaryCrisis.isActive
              ? 'bg-red-50 border-red-300 text-red-950'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Radio className={`w-4 h-4 ${primaryCrisis.isActive ? 'text-red-700' : 'text-slate-500'}`} />
              {primaryCrisis.isActive
                ? `${t('Disaster Crisis Mode Active', 'দুর্যোগ সংকট মোড সক্রিয়')} — ${primaryCrisis.titleEn}`
                : `${t('National Disaster Surge Monitor — Nominal', 'জাতীয় দুর্যোগ সার্জ মনিটর — স্বাভাবিক')} (${primaryCrisis.titleEn})`}
            </div>
            <p className="text-xs text-slate-600">
              {t(
                'Activate Crisis Mode to cluster surges via Uber H3 Resolution 8, suspend routine P3/P4 SLAs, and stream P1 emergencies directly to 999 / Fire Service / CPP.',
                'Uber H3 রেজোলিউশন ৮-এর মাধ্যমে সার্জ ক্লাস্টার করতে, নিয়মিত P3/P4 এসএলএ স্থগিত করতে এবং P1 জরুরি অবস্থা সরাসরি 999 / ফায়ার সার্ভিস / CPP-তে পাঠাতে সংকট মোড চালু করুন।',
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleToggleCrisis}
            className={`px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              primaryCrisis.isActive
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'bg-red-700 text-white hover:bg-red-800'
            }`}
          >
            {primaryCrisis.isActive
              ? t('Deactivate Crisis Mode', 'সংকট মোড নিষ্ক্রিয় করুন')
              : t('Trigger Disaster Crisis Mode', 'দুর্যোগ সংকট মোড চালু করুন')}
          </button>
        </div>
      )}

      {/* Ministry-Wide APA Governance Scorecard (opens on APA Report click) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div
          className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
            showApaReport ? 'border-b border-slate-200' : ''
          }`}
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {t(
                'National Annual Performance Agreement (APA) Governance Scorecard',
                'জাতীয় বার্ষিক কর্মসম্পাদন চুক্তি (এপিএ) সুশাসন স্কোরকার্ড',
              )}
            </h2>
            <p className="text-xs text-slate-500">
              {t(
                'Live SLA compliance and grievance resolution indices across all 6 connected ministries/departments',
                'সংযুক্ত সকল ৬টি মন্ত্রণালয়/দপ্তর জুড়ে লাইভ এসএলএ পরিপালন ও অভিযোগ নিষ্পত্তি সূচক',
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono text-[#006A4E] font-semibold mr-1">{t('FY 2026–27', 'অর্থবছর ২০২৬–২৭')}</span>
            <button
              type="button"
              onClick={() => setShowApaReport((prev) => !prev)}
              aria-expanded={showApaReport}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00412F] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              {showApaReport ? t('Close APA Report', 'এপিএ প্রতিবেদন বন্ধ করুন') : t('APA Report', 'এপিএ প্রতিবেদন')}
              {showApaReport ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadApaCsv}
              className="px-3 py-1.5 text-xs font-semibold text-[#006A4E] bg-[#F7FAF8] hover:bg-emerald-50 border border-[#D5E8E0] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {t('Export CSV', 'সিএসভি রপ্তানি')}
            </button>
          </div>
        </div>

        {showApaReport && (
          <div className="space-y-4">
            {/* National Summary Metrics */}
            <div className="px-5 pt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-[#F7FAF8] border border-[#D5E8E0] rounded-lg p-3">
                <div className="text-slate-500">{t('National Avg APA Score', 'জাতীয় গড় এপিএ স্কোর')}</div>
                <div className="text-xl font-mono font-semibold text-[#006A4E] tabular-nums mt-0.5">
                  {avgApaScore.toFixed(1)}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div className="text-slate-500">{t('Avg SLA Compliance', 'গড় এসএলএ পরিপালন')}</div>
                <div className="text-xl font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                  {avgSlaCompliance.toFixed(1)}%
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div className="text-slate-500">{t('Total Resolved', 'মোট নিষ্পত্তিকৃত')}</div>
                <div className="text-xl font-mono font-semibold text-[#006A4E] tabular-nums mt-0.5">
                  {totalResolved}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div className="text-slate-500">{t('Total SLA Breaches', 'মোট এসএলএ লঙ্ঘন')}</div>
                <div className="text-xl font-mono font-semibold text-red-700 tabular-nums mt-0.5">
                  {totalBreached}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border-t border-slate-100">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                    <th className="py-2.5 px-5">{t('Department / Agency', 'দপ্তর / সংস্থা')}</th>
                    <th className="py-2.5 px-3">{t('Ministry', 'মন্ত্রণালয়')}</th>
                    <th className="py-2.5 px-3 text-right">{t('APA Score', 'এপিএ স্কোর')}</th>
                    <th className="py-2.5 px-3 text-right">{t('SLA Compliance', 'এসএলএ পরিপালন')}</th>
                    <th className="py-2.5 px-3 text-right">{t('Active', 'সক্রিয়')}</th>
                    <th className="py-2.5 px-3 text-right">{t('Escalated', 'উত্থাপিত')}</th>
                    <th className="py-2.5 px-3 text-right">{t('Resolved', 'নিষ্পত্তিকৃত')}</th>
                    <th className="py-2.5 px-5 text-right">{t('Breaches', 'লঙ্ঘন')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {apaRows.map((d) => (
                    <tr key={d.code} className="hover:bg-slate-50">
                      <td className="py-3 px-5 font-medium text-slate-900">
                        <span className="font-mono text-[#006A4E] mr-2">{d.code}</span>
                        {d.name}
                      </td>
                      <td className="py-3 px-3 text-slate-600">{d.ministry}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {d.apaScore.toFixed(1)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#006A4E]">
                        {d.slaCompliancePct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {d.activeCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700">
                        {d.escalatedCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {d.resolvedCount}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-red-700">
                        {d.breachedCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="font-mono">
                {departments.length} {t('Ministries', 'মন্ত্রণালয়')} · {complaints.length}{' '}
                {t('Tracked Tickets', 'ট্র্যাককৃত টিকিট')} · {escalatedTickets.length}{' '}
                {t('Cabinet Escalations', 'মন্ত্রিপরিষদ উত্থাপন')}
              </span>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                {t('Print Report', 'প্রতিবেদন মুদ্রণ')}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Level-3/4 Cabinet Escalations + H3 Surge Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-red-700" />
              {t('Level-3 / Level-4 Cabinet Escalations', 'লেভেল-৩ / লেভেল-৪ মন্ত্রিপরিষদ উত্থাপন')}
            </h3>
            <span className="text-xs font-mono text-red-700 font-semibold">
              {escalatedTickets.length} {t('Critical', 'সংকটপূর্ণ')}
            </span>
          </div>

          {feedback && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              {feedback}
            </div>
          )}

          <div className="space-y-3">
            {escalatedTickets.map((c) => (
              <div key={c.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-semibold text-slate-900">{c.trackingCode}</span>
                  <span className={TIER_LABELS[c.urgencyTier].colorClass}>
                    {t('Lvl', 'লেভেল')} {c.escalationLevel} · {t(`status.${c.status}`)}
                  </span>
                </div>
                <div className="text-sm font-medium text-slate-900">{c.titleSummary}</div>
                <div className="text-xs text-slate-600">{c.rawTextOriginal}</div>
                <div className="space-y-2 pt-1 border-t border-slate-100">
                  <select
                    value={targetSeatId}
                    onChange={(e) => setTargetSeatId(e.target.value)}
                    className="w-full text-xs font-mono border border-slate-300 rounded-md px-2.5 py-1.5 bg-white"
                  >
                    {doptorSeats
                      .filter((s) => !s.isVacant)
                      .map((s) => (
                        <option key={s.doptorSeatId} value={s.doptorSeatId}>
                          {t('Direct Seat:', 'সরাসরি দপ্তর:')} {s.doptorSeatId}
                        </option>
                      ))}
                  </select>
                  <input
                    type="text"
                    value={directiveText}
                    onChange={(e) => setDirectiveText(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-md px-2.5 py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDirective(c.id)}
                    className="w-full py-1.5 px-3 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00412F] rounded-md inline-flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {t('Issue Binding Cabinet Directive', 'বাধ্যতামূলক মন্ত্রিপরিষদ নির্দেশনা জারি করুন')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div
            className={`px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
              heatmapMinimized ? '' : 'border-b border-slate-200'
            }`}
          >
            <span className="font-semibold text-slate-900">
              {t('National GIS & Uber H3 (Resolution 8) Surge Heatmap', 'জাতীয় GIS ও Uber H3 (রেজোলিউশন ৮) সার্জ হিটম্যাপ')}
            </span>
            <div className="flex items-center gap-3">
              {!heatmapMinimized && (
                <span className="text-slate-500">
                  {t('Red: P1 · Amber: P2/Surge Hex · Emerald: Nominal', 'লাল: P1 · অ্যাম্বার: P2/সার্জ হেক্স · এমারেল্ড: স্বাভাবিক')}
                </span>
              )}
              <button
                type="button"
                onClick={() => setHeatmapMinimized((prev) => !prev)}
                aria-expanded={!heatmapMinimized}
                className="px-2.5 py-1 text-xs font-medium text-[#006A4E] bg-[#F7FAF8] hover:bg-emerald-50 border border-[#D5E8E0] rounded-md inline-flex items-center gap-1 whitespace-nowrap"
              >
                {heatmapMinimized ? (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    {t('Expand', 'বড় করুন')}
                  </>
                ) : (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    {t('Minimize', 'ছোট করুন')}
                  </>
                )}
              </button>
            </div>
          </div>
          <div
            ref={mapContainerRef}
            className={heatmapMinimized ? 'hidden' : 'w-full h-[460px]'}
          />
        </section>
      </div>
    </div>
  );
};
