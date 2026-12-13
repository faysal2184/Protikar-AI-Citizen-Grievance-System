import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CheckCircle2, FilePlus2, LogOut, PhoneCall, Radio, SearchCheck, ShieldCheck, User } from 'lucide-react';
import { api, formatSlaCountdown, setInMemoryAuthToken, STATUS_LABELS, type BootstrapData } from './lib/api';
import { useLang } from './lib/i18n';
import { useGrievanceStream, type GrievanceStreamEvent } from './lib/realtime';
import type { AuthUser, PortalRoute, UserRole } from './shared/types';
import { RoleAccessView, ROLE_IMG } from './components/RoleAccessView';
import { RegisterView } from './components/RegisterView';
import { CitizenPortalView } from './components/CitizenPortalView';
import { TriagePortalView } from './components/TriagePortalView';
import { FieldPortalView } from './components/FieldPortalView';
import { OfficerDeskView } from './components/OfficerDeskView';
import { DeptHeadPortalView } from './components/DeptHeadPortalView';
import { CabinetPortalView } from './components/CabinetPortalView';
import { AdminPortalView } from './components/AdminPortalView';

/** Human-readable labels for service departments (dual-isolation axis). */
const SERVICE_DEPT_LABEL: Record<string, { en: string; bn: string }> = {
  POWER_DESCO: { en: 'Power (DESCO/DPDC)', bn: 'বিদ্যুৎ (ডেসকো/ডিপিডিসি)' },
  GAS_TITAS: { en: 'Gas (Titas)', bn: 'গ্যাস (তিতাস)' },
  WATER_WASA: { en: 'Water & Sewerage', bn: 'পানি ও পয়ঃনিষ্কাশন' },
  LGD_ROADS: { en: 'Roads, Drainage & Waste', bn: 'সড়ক, নর্দমা ও বর্জ্য' },
  HEALTH: { en: 'Health', bn: 'স্বাস্থ্য' },
  LAND: { en: 'Land', bn: 'ভূমি' },
  TRANSPORT_BRTA: { en: 'Transport (BRTA)', bn: 'পরিবহন (বিআরটিএ)' },
  GENERAL_ADMIN: { en: 'General / District Admin', bn: 'সাধারণ / জেলা প্রশাসন' },
};

const ROUTE_ALLOWED_ROLES: Record<Exclude<PortalRoute, '/login' | '/register'>, UserRole[]> = {
  '/portal/citizen': ['CITIZEN', 'SYSTEM_ADMIN'],
  '/portal/triage': ['TRIAGE_OFFICER', 'SYSTEM_ADMIN'],
  '/portal/field': ['FIELD_WORKER', 'SYSTEM_ADMIN'],
  '/portal/officer': ['DEPT_OFFICER', 'SYSTEM_ADMIN'],
  '/portal/dept-head': ['DEPT_HEAD', 'SYSTEM_ADMIN'],
  '/portal/cabinet': ['CABINET', 'SYSTEM_ADMIN'],
  '/portal/admin': ['SYSTEM_ADMIN'],
};

function normalizePath(pathname: string): PortalRoute {
  if (pathname === '/portal/field-worker') return '/portal/field';
  if (pathname === '/portal/dept-officer') return '/portal/officer';
  const valid: PortalRoute[] = [
    '/login',
    '/register',
    '/portal/citizen',
    '/portal/triage',
    '/portal/field',
    '/portal/officer',
    '/portal/dept-head',
    '/portal/cabinet',
    '/portal/admin',
  ];
  return valid.includes(pathname as PortalRoute) ? (pathname as PortalRoute) : '/login';
}

export default function App() {
  const [route, setRoute] = useState<PortalRoute>(() => normalizePath(window.location.pathname));
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [booting, setBooting] = useState(true);
  const [guardNotice, setGuardNotice] = useState<string | null>(null);
  const [prefillUserId, setPrefillUserId] = useState<string | undefined>(undefined);

  // Citizen portal active feature ('complain' vs 'track')
  const [citizenTab, setCitizenTab] = useState<'complain' | 'track'>('complain');

  // Global language (English / Bangla) from the i18n context.
  const { lang, setLang, t } = useLang();

  // Top-right Notification & Profile dropdown state
  const [openMenu, setOpenMenu] = useState<'notifications' | 'profile' | null>(null);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() => new Set());
  const topRightRef = useRef<HTMLDivElement | null>(null);

  const navigate = useCallback((target: PortalRoute, replace = false) => {
    if (window.location.pathname !== target) {
      if (replace) {
        window.history.replaceState({}, '', target);
      } else {
        window.history.pushState({}, '', target);
      }
    }
    setRoute(target);
    setOpenMenu(null);
  }, []);

  const loadAuthenticatedState = useCallback(async () => {
    const snapshot = await api.bootstrap();
    setData(snapshot);
    setAuthUser(snapshot.user);
    return snapshot;
  }, []);

  // --- Real-time (SSE) live updates: refresh list + toast + "● Live" indicator ---
  const [liveToast, setLiveToast] = useState<{ id: number; titleEn: string; titleBn: string } | null>(
    null,
  );
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleBootstrapRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      loadAuthenticatedState().catch(() => undefined);
    }, 450);
  }, [loadAuthenticatedState]);

  const handleLiveEvent = useCallback(
    (e: GrievanceStreamEvent) => {
      scheduleBootstrapRefresh();
      const area =
        [e.zone, e.cityCorporation].filter(Boolean).join(' · ') || e.locationLabel || '';
      const label: Record<GrievanceStreamEvent['event'], { en: string; bn: string }> = {
        'grievance:created': { en: 'New grievance filed', bn: 'নতুন অভিযোগ এসেছে' },
        'grievance:assigned': { en: 'Case assigned to you', bn: 'আপনাকে কেস বরাদ্দ হয়েছে' },
        'grievance:updated': { en: 'Case status updated', bn: 'কেসের অবস্থা হালনাগাদ' },
      };
      const l = label[e.event];
      setLiveToast({
        id: Date.now(),
        titleEn: area ? `${l.en} — ${area}` : l.en,
        titleBn: area ? `${l.bn} — ${area}` : l.bn,
      });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setLiveToast(null), 6000);
    },
    [scheduleBootstrapRefresh],
  );

  const streamEnabled = Boolean(authUser) && route !== '/login' && route !== '/register';
  const { connected: liveConnected } = useGrievanceStream(streamEnabled, handleLiveEvent);

  // Initial session probe
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await api.authMe();
        if (!active) return;
        const current = normalizePath(window.location.pathname);
        if (me.user) {
          setAuthUser(me.user);
          await loadAuthenticatedState();
          if (current === '/login') {
            navigate(me.user.landingRoute, true);
          }
        } else if (current !== '/register') {
          navigate('/login', true);
        }
      } catch {
        const current = normalizePath(window.location.pathname);
        if (active && current !== '/register') navigate('/login', true);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadAuthenticatedState, navigate]);

  // Browser back/forward sync
  useEffect(() => {
    const onPop = () => {
      setRoute(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Close top-right popovers on outside click or Escape
  useEffect(() => {
    const handleClickOutside = (ev: MouseEvent) => {
      if (topRightRef.current && !topRightRef.current.contains(ev.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  // Client-side RBAC Middleware Guard
  useEffect(() => {
    if (booting) return;
    if (route === '/login' || route === '/register') return;

    if (!authUser) {
      navigate('/login', true);
      return;
    }

    const allowed = ROUTE_ALLOWED_ROLES[route];
    if (!allowed.includes(authUser.role)) {
      setGuardNotice(
        `Role ${authUser.role} is not authorized for ${route}. Redirected to ${authUser.landingRoute}.`
      );
      navigate(authUser.landingRoute, true);
    }
  }, [route, authUser, booting, navigate]);

  const handleAuthenticated = async (user: AuthUser, token: string) => {
    setInMemoryAuthToken(token);
    setAuthUser(user);
    setGuardNotice(null);
    setCitizenTab('complain');
    setReadNotifIds(new Set());
    await loadAuthenticatedState();
    navigate(user.landingRoute);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setOpenMenu(null);
    setReadNotifIds(new Set());
    setInMemoryAuthToken(null);
    setAuthUser(null);
    setData(null);
    setGuardNotice(null);
    navigate('/login');
  };

  const refresh = useCallback(async () => {
    if (!authUser) return;
    await loadAuthenticatedState();
  }, [authUser, loadAuthenticatedState]);

  const activeCitizen =
    (authUser?.citizenUctHash
      ? data?.citizens.find((c) => c.citizenUctHash === authUser.citizenUctHash)
      : undefined) ??
    data?.citizens[1] ??
    data?.citizens[0];

  const activeSeat =
    (authUser?.doptorSeatId
      ? data?.doptorSeats.find((s) => s.doptorSeatId === authUser.doptorSeatId)
      : undefined) ??
    data?.doptorSeats[0];

  const notifications = useMemo(() => {
    if (!data || !authUser) return [];
    const items: Array<{ id: string; title: string; detail: string; targetRoute?: PortalRoute; targetTab?: 'track' }> = [];
    const push = (item: { id: string; title: string; detail: string; targetRoute?: PortalRoute; targetTab?: 'track' }) => {
      items.push({ ...item, id: `${authUser.id}:${item.id}` });
    };

    switch (authUser.role) {
      case 'CITIZEN': {
        const myHash = authUser.citizenUctHash || activeCitizen?.citizenUctHash;
        const myComplaints = data.complaints.filter((c) => c.citizenUctHash === myHash);
        for (const c of myComplaints) {
          if (c.status === 'PENDING_CITIZEN_VERIFY') {
            push({
              id: `cit-verify-${c.id}`,
              title: `Two-Key Verification Required · ${c.trackingCode}`,
              detail: `${c.titleSummary} — review field after-photo and confirm or reject.`,
              targetRoute: '/portal/citizen',
              targetTab: 'track',
            });
          } else if (c.status === 'ON_HOLD_PROCUREMENT') {
            push({
              id: `cit-hold-${c.id}`,
              title: `Procurement SLA Hold · ${c.trackingCode}`,
              detail: `${c.holdReferenceId ?? c.agencyCode} — ${c.titleSummary}`,
              targetRoute: '/portal/citizen',
              targetTab: 'track',
            });
          } else if (c.status === 'IN_PROGRESS' || c.fieldStatus === 'EN_ROUTE' || c.fieldStatus === 'ON_SITE_WORKING') {
            push({
              id: `cit-field-${c.id}`,
              title: `Field Team Update (${c.fieldStatus ?? 'In Progress'}) · ${c.trackingCode}`,
              detail: c.titleSummary,
              targetRoute: '/portal/citizen',
              targetTab: 'track',
            });
          } else if (c.status === 'ROUTED' || c.status === 'TRANSFERRED') {
            push({
              id: `cit-routed-${c.id}`,
              title: `Assigned to ${c.agencyCode} · ${c.trackingCode}`,
              detail: `${c.titleSummary} · Seat ${c.assignedSeatId}`,
              targetRoute: '/portal/citizen',
              targetTab: 'track',
            });
          } else if (c.status === 'CLOSED' || c.status === 'UNFOUNDED_CLEARED') {
            push({
              id: `cit-closed-${c.id}`,
              title: `${STATUS_LABELS[c.status].label} · ${c.trackingCode}`,
              detail: c.titleSummary,
              targetRoute: '/portal/citizen',
              targetTab: 'track',
            });
          }
        }
        break;
      }

      case 'TRIAGE_OFFICER': {
        for (const c of data.complaints) {
          if (c.status === 'ARBITRATION_LOCKED') {
            push({
              id: `trg-arb-${c.id}`,
              title: `2-Hop Arbitration Locked · ${c.trackingCode}`,
              detail: c.arbitrationReason ?? c.titleSummary,
              targetRoute: '/portal/triage',
            });
          } else if (!c.triageReviewed || (c.aiConfidence >= 0.6 && c.aiConfidence < 0.85)) {
            push({
              id: `trg-lowconf-${c.id}`,
              title: `AI Review (${Math.round(c.aiConfidence * 100)}%) · ${c.trackingCode}`,
              detail: c.titleSummary,
              targetRoute: '/portal/triage',
            });
          } else if (c.parentCaseId !== null) {
            push({
              id: `trg-split-${c.id}`,
              title: `Compound Sub-Ticket · ${c.trackingCode}`,
              detail: `${c.agencyCode} · ${c.titleSummary}`,
              targetRoute: '/portal/triage',
            });
          }
        }
        break;
      }

      case 'FIELD_WORKER': {
        const myFieldTasks = data.complaints.filter(
          (c) =>
            c.assignedSeatId === authUser.doptorSeatId &&
            !['CLOSED', 'UNFOUNDED_CLEARED'].includes(c.status)
        );
        for (const c of myFieldTasks) {
          if (c.resolutionReport?.citizenVerdict === 'REJECTED_WITH_EVIDENCE') {
            push({
              id: `fld-rej-${c.id}`,
              title: `Citizen Rejected Resolution · ${c.trackingCode}`,
              detail: c.resolutionReport.citizenRejectionReason ?? c.titleSummary,
              targetRoute: '/portal/field',
            });
          } else if (c.urgencyTier === 'P1_EMERGENCY') {
            push({
              id: `fld-p1-${c.id}`,
              title: `P1 Emergency Dispatch · ${c.trackingCode}`,
              detail: `${c.locationLabel} — ${c.titleSummary}`,
              targetRoute: '/portal/field',
            });
          } else {
            push({
              id: `fld-task-${c.id}`,
              title: `Assigned Field Task · ${c.trackingCode}`,
              detail: `${c.locationLabel} — ${c.titleSummary}`,
              targetRoute: '/portal/field',
            });
          }
        }
        break;
      }

      case 'DEPT_OFFICER': {
        const myDeptTickets = data.complaints.filter(
          (c) =>
            (c.assignedSeatId === authUser.doptorSeatId ||
              (authUser.department && c.department === authUser.department)) &&
            !['CLOSED', 'UNFOUNDED_CLEARED'].includes(c.status)
        );
        for (const c of myDeptTickets) {
          const sla = formatSlaCountdown(c);
          if (c.resolutionReport?.citizenVerdict === 'REJECTED_WITH_EVIDENCE') {
            push({
              id: `off-rebut-${c.id}`,
              title: `48h Right of Reply · ${c.trackingCode}`,
              detail: c.resolutionReport.citizenRejectionReason ?? c.titleSummary,
              targetRoute: '/portal/officer',
            });
          } else if (c.status === 'ARBITRATION_LOCKED') {
            push({
              id: `off-arb-${c.id}`,
              title: `Arbitration Locked · ${c.trackingCode}`,
              detail: c.arbitrationReason ?? c.titleSummary,
              targetRoute: '/portal/officer',
            });
          } else if (sla.tone === 'breach' || sla.tone === 'warning') {
            push({
              id: `off-sla-${c.id}`,
              title: `SLA ${sla.tone === 'breach' ? 'Breach' : 'Warning'} (${sla.label}) · ${c.trackingCode}`,
              detail: `${c.assignedSeatId} — ${c.titleSummary}`,
              targetRoute: '/portal/officer',
            });
          } else if (c.assignedSeatId === authUser.doptorSeatId) {
            push({
              id: `off-seat-${c.id}`,
              title: `Seat Ticket (${STATUS_LABELS[c.status].label}) · ${c.trackingCode}`,
              detail: c.titleSummary,
              targetRoute: '/portal/officer',
            });
          }
        }
        break;
      }

      case 'DEPT_HEAD': {
        for (const c of data.complaints) {
          if (c.status === 'HOLD_REQUESTED') {
            push({
              id: `dhd-hold-${c.id}`,
              title: `e-GP Hold Approval Needed · ${c.trackingCode}`,
              detail: `${c.holdReferenceId ?? c.holdReasonCode} — ${c.titleSummary}`,
              targetRoute: '/portal/dept-head',
            });
          } else if (c.status === 'CONTESTED_BY_OFFICER') {
            push({
              id: `dhd-rebut-${c.id}`,
              title: `Contested Rebuttal Adjudication · ${c.trackingCode}`,
              detail: c.resolutionReport?.officerRebuttalNote ?? c.titleSummary,
              targetRoute: '/portal/dept-head',
            });
          } else if (c.escalationLevel >= 1 && !['CLOSED', 'UNFOUNDED_CLEARED'].includes(c.status)) {
            push({
              id: `dhd-esc-${c.id}`,
              title: `Escalated Case (Lvl ${c.escalationLevel}) · ${c.trackingCode}`,
              detail: `${c.agencyCode} · ${c.assignedSeatId} — ${c.titleSummary}`,
              targetRoute: '/portal/dept-head',
            });
          }
        }
        for (const s of data.doptorSeats.filter((seat) => seat.isVacant)) {
          push({
            id: `dhd-vacant-${s.doptorSeatId}`,
            title: `Vacant Seat Fallback Active · ${s.doptorSeatId}`,
            detail: `${s.designationTitleEn} — routed to ${s.additionalChargeSeatId ?? s.immediateSupervisorSeatId ?? 'supervisor'}`,
            targetRoute: '/portal/dept-head',
          });
        }
        break;
      }

      case 'CABINET': {
        for (const z of data.crisisZones.filter((zone) => zone.isActive)) {
          push({
            id: `cab-crisis-${z.id}`,
            title: `Disaster Crisis Mode Active · ${z.zoneCode}`,
            detail: `${z.titleEn} — H3 surge clustering & P1 stream enabled.`,
            targetRoute: '/portal/cabinet',
          });
        }
        for (const c of data.complaints) {
          if (c.status === 'ESCALATED_TO_CABINET' || c.escalationLevel >= 2) {
            push({
              id: `cab-esc-${c.id}`,
              title: `Cabinet Escalation (Lvl ${c.escalationLevel}) · ${c.trackingCode}`,
              detail: `${c.agencyCode} — ${c.titleSummary}`,
              targetRoute: '/portal/cabinet',
            });
          }
        }
        break;
      }

      case 'SYSTEM_ADMIN': {
        for (const u of data.registeredUsers.filter((usr) => usr.accountStatus === 'PENDING_ADMIN_APPROVAL')) {
          push({
            id: `adm-pending-${u.id}`,
            title: `Official Approval Pending · ${u.userId}`,
            detail: `${u.fullName} (${u.role}) · ${u.department ?? 'N/A'}`,
            targetRoute: '/portal/admin',
          });
        }
        if (!data.auditIntegrity.valid) {
          push({
            id: `adm-chain-${data.auditIntegrity.brokenAtSeqId ?? 'err'}`,
            title: `Audit Ledger Integrity Mismatch`,
            detail: `Broken SHA-256 chain detected at record #${data.auditIntegrity.brokenAtSeqId}`,
            targetRoute: '/portal/admin',
          });
        }
        for (const log of data.auditLogs
          .filter((l) =>
            ['USER_REGISTERED', 'OFFICIAL_VERIFIED', 'AI_CONFIG_UPDATED', 'CONNECTOR_TOGGLED'].includes(
              l.eventType
            )
          )
          .slice(0, 4)) {
          push({
            id: `adm-log-${log.seqId}`,
            title: log.eventType.replace(/_/g, ' '),
            detail: `Actor ${log.actorEkid} · ${new Date(log.createdAt).toLocaleTimeString()}`,
            targetRoute: '/portal/admin',
          });
        }
        break;
      }
    }

    return items.slice(0, 7);
  }, [data, authUser, activeCitizen]);

  const unreadCount = notifications.filter((n) => !readNotifIds.has(n.id)).length;

  const markAllRead = () => {
    setReadNotifIds(new Set(notifications.map((n) => n.id)));
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7FAF8] text-slate-900">
      {/* Top Bar: Brand + Complain/Track Nav + Notification/Profile/Log Out */}
      <header className="bg-white border-b border-[#D5E8E0] px-6 py-3">
        <div className="max-w-[1360px] mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <a
              href="/login"
              onClick={(e) => {
                e.preventDefault();
                navigate(authUser ? authUser.landingRoute : '/login');
              }}
              className="text-lg font-bold tracking-tight text-[#006A4E] whitespace-nowrap shrink-0"
            >
              {t('Nagorik Protikar', 'নাগরিক প্রতিকার')}
            </a>

            {/* Complain & Track buttons on top */}
            {authUser && (authUser.role === 'CITIZEN' || authUser.role === 'SYSTEM_ADMIN') && (
              <nav className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCitizenTab('complain');
                    navigate('/portal/citizen');
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    route === '/portal/citizen' && citizenTab === 'complain'
                      ? 'bg-[#006A4E] text-white'
                      : 'text-slate-700 hover:bg-[#F7FAF8] border border-transparent hover:border-[#D5E8E0]'
                  }`}
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  {t('Complain', 'অভিযোগ করুন')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCitizenTab('track');
                    navigate('/portal/citizen');
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    route === '/portal/citizen' && citizenTab === 'track'
                      ? 'bg-[#006A4E] text-white'
                      : 'text-slate-700 hover:bg-[#F7FAF8] border border-transparent hover:border-[#D5E8E0]'
                  }`}
                >
                  <SearchCheck className="w-3.5 h-3.5" />
                  {t('Track', 'অগ্রগতি দেখুন')}
                </button>

                {authUser.role === 'SYSTEM_ADMIN' && (
                  <div className="hidden lg:flex items-center gap-4 ml-3 pl-3 border-l border-slate-200 text-xs font-medium text-slate-600">
                    {(
                      [
                        [t('Admin Console', 'অ্যাডমিন কনসোল'), '/portal/admin'],
                        [t('Cabinet Command', 'মন্ত্রিপরিষদ কমান্ড'), '/portal/cabinet'],
                        [t('Triage Desk', 'ট্রায়াজ ডেস্ক'), '/portal/triage'],
                      ] as const
                    ).map(([label, target]) => (
                      <button
                        key={target}
                        type="button"
                        onClick={() => navigate(target)}
                        className={`whitespace-nowrap shrink-0 hover:text-slate-900 ${
                          route === target ? 'text-[#006A4E] font-semibold' : ''
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </nav>
            )}
          </div>

          {/* Top Right Side: Notification Option, Profile Icon, Log Out Option */}
          <div ref={topRightRef} className="relative flex items-center gap-2 shrink-0">
            {/* National Emergency Hotline — crimson accent with soft pulse ring */}
            <a
              href="tel:999"
              aria-label="National emergency hotline 999"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F42A41] hover:bg-[#D61F35] text-white text-xs font-bold shadow-sm animate-pulse-soft hover-lift"
            >
              <PhoneCall className="w-3.5 h-3.5 animate-ring-wiggle" />
              999
              <span className="hidden md:inline font-semibold tracking-wide">{t('Hotline', 'হটলাইন')}</span>
            </a>

            {/* Real-time connection indicator (● Live) */}
            {streamEnabled && (
              <span
                title={
                  liveConnected
                    ? t('Live updates connected', 'লাইভ আপডেট সংযুক্ত')
                    : t('Reconnecting…', 'পুনঃসংযোগ হচ্ছে…')
                }
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold border transition-colors ${
                  liveConnected
                    ? 'bg-[#006A4E]/10 border-[#006A4E] text-[#006A4E]'
                    : 'bg-slate-100 border-slate-300 text-slate-500'
                }`}
              >
                <Radio className={`w-3.5 h-3.5 ${liveConnected ? 'animate-pulse' : ''}`} />
                {liveConnected ? t('Live', 'লাইভ') : t('Connecting…', 'সংযোগ হচ্ছে…')}
              </span>
            )}

            {/* Bilingual pill toggle (English / বাংলা) */}
            <div className="hidden md:inline-flex items-center rounded-full border border-[#006A4E] p-0.5 text-[11px] font-semibold select-none">
              <button
                type="button"
                aria-pressed={lang === 'en'}
                onClick={() => setLang('en')}
                className={`px-2.5 py-1 rounded-full transition-all duration-200 ${
                  lang === 'en' ? 'bg-[#006A4E] text-white shadow-sm' : 'text-[#006A4E] hover:bg-[#F7FAF8]'
                }`}
              >
                Eng
              </button>
              <button
                type="button"
                aria-pressed={lang === 'bn'}
                onClick={() => setLang('bn')}
                className={`px-2.5 py-1 rounded-full transition-all duration-200 ${
                  lang === 'bn' ? 'bg-[#006A4E] text-white shadow-sm' : 'text-[#006A4E] hover:bg-[#F7FAF8]'
                }`}
              >
                বাংলা
              </button>
            </div>

            {authUser ? (
              <>
                {/* Notification Bell */}
                <button
                  type="button"
                  aria-label="Notifications"
                  onClick={() => setOpenMenu((m) => (m === 'notifications' ? null : 'notifications'))}
                  className={`relative p-2 rounded-lg border transition-colors ${
                    openMenu === 'notifications'
                      ? 'bg-[#F7FAF8] border-[#006A4E] text-[#006A4E]'
                      : 'bg-white border-[#D5E8E0] text-slate-700 hover:bg-[#F7FAF8]'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#F42A41] text-white text-[10px] font-mono font-bold flex items-center justify-center animate-pulse-soft">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {/* Dual-isolation scope badge: Department • City Corp • Zone */}
                {authUser.role !== 'CITIZEN' && (authUser.department || authUser.cityCorporation) && (
                  <span
                    className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#006A4E]/10 border border-[#006A4E]/25 text-[11px] font-semibold text-[#00523C] max-w-[320px] truncate"
                    title={t('Your isolation scope', 'আপনার পৃথকীকরণ পরিসর')}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    {[
                      authUser.department
                        ? SERVICE_DEPT_LABEL[authUser.department]
                          ? t(SERVICE_DEPT_LABEL[authUser.department].en, SERVICE_DEPT_LABEL[authUser.department].bn)
                          : authUser.department
                        : null,
                      authUser.cityCorporation,
                      authUser.zone,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                )}

                {/* Profile Icon */}
                <button
                  type="button"
                  aria-label="User Profile"
                  onClick={() => setOpenMenu((m) => (m === 'profile' ? null : 'profile'))}
                  className={`p-2 rounded-lg border transition-colors inline-flex items-center gap-1.5 ${
                    openMenu === 'profile'
                      ? 'bg-[#F7FAF8] border-[#006A4E] text-[#006A4E]'
                      : 'bg-white border-[#D5E8E0] text-slate-700 hover:bg-[#F7FAF8]'
                  }`}
                >
                  <User className="w-4 h-4" />
                  <span className="hidden sm:inline text-xs font-medium max-w-[120px] truncate">
                    {authUser.displayName}
                  </span>
                </button>

                {/* Log Out Option */}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-2 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {t('Log Out', 'লগ আউট')}
                </button>

                {/* Notification Popover */}
                {openMenu === 'notifications' && (
                  <div className="absolute right-0 top-12 z-50 w-80 sm:w-96 bg-white border border-[#D5E8E0] rounded-xl shadow-lg overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                      <div>
                        <span className="text-xs font-semibold text-slate-900">
                          {t('My Notifications', 'আমার বিজ্ঞপ্তি')}
                        </span>
                        <span className="ml-2 text-[10px] font-mono text-[#006A4E]">
                          {t(`role.${authUser.role}`)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-[11px] font-medium text-[#006A4E] hover:underline"
                      >
                        {t('Mark all read', 'সব পঠিত চিহ্নিত করুন')}
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-500">
                          {t('No role notifications right now.', 'এই মুহূর্তে কোনো বিজ্ঞপ্তি নেই।')}
                        </div>
                      ) : (
                        notifications.map((n) => {
                          const isRead = readNotifIds.has(n.id);
                          return (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => {
                                setReadNotifIds((prev) => new Set(prev).add(n.id));
                                setOpenMenu(null);
                                if (n.targetTab === 'track') {
                                  setCitizenTab('track');
                                }
                                navigate(n.targetRoute ?? authUser.landingRoute);
                              }}
                              className={`w-full text-left px-4 py-3 hover:bg-[#F7FAF8] transition-colors space-y-0.5 ${
                                isRead ? 'opacity-65' : ''
                              }`}
                            >
                              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#006A4E] shrink-0" />
                                <span className="truncate">{n.title}</span>
                              </div>
                              <div className="text-[11px] text-slate-600 line-clamp-2 pl-5">
                                {n.detail}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Profile Popover */}
                {openMenu === 'profile' && (
                  <div className="absolute right-0 top-12 z-50 w-72 bg-white border border-[#D5E8E0] rounded-xl shadow-lg p-4 space-y-3 text-xs">
                    <div className="flex items-start gap-3 border-b border-slate-100 pb-3">
                      <div className="w-9 h-9 rounded-lg overflow-hidden bg-white border border-[#D5E8E0] shrink-0">
                        <img
                          src={`/assets/roles/${ROLE_IMG[authUser.role]}.jpeg`}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 text-sm truncate">
                          {authUser.displayName}
                        </div>
                        <div className="font-mono text-[#006A4E] text-[11px]">{t(`role.${authUser.role}`)}</div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-slate-500">{t('User ID / ekID', 'ইউজার আইডি / ইকেআইডি')}</span>
                        <span className="font-mono text-slate-900">
                          {authUser.userId || authUser.ekid}
                        </span>
                      </div>
                      {authUser.role === 'CITIZEN' && activeCitizen && (
                        <>
                          <div className="flex justify-between">
                            <span className="text-slate-500">{t('Porichoy NID', 'পরিচয় এনআইডি')}</span>
                            <span className="font-mono text-slate-900">{activeCitizen.nidMasked}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-500">{t('Credibility Score', 'বিশ্বাসযোগ্যতা স্কোর')}</span>
                            <span className="font-mono font-semibold text-[#006A4E]">
                              {activeCitizen.credibilityScore}/100
                            </span>
                          </div>
                        </>
                      )}
                      {authUser.department && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">{t('Department', 'দপ্তর')}</span>
                          <span className="font-semibold text-slate-900 text-right">
                            {SERVICE_DEPT_LABEL[authUser.department]
                              ? t(SERVICE_DEPT_LABEL[authUser.department].en, SERVICE_DEPT_LABEL[authUser.department].bn)
                              : authUser.department}
                          </span>
                        </div>
                      )}
                      {(authUser.cityCorporation || authUser.zone) && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">{t('Jurisdiction', 'এখতিয়ার')}</span>
                          <span className="font-mono text-slate-900 text-right">
                            {[authUser.cityCorporation, authUser.zone].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                      )}
                      {authUser.doptorSeatId && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">{t('Doptor Seat', 'দপ্তর আসন')}</span>
                          <span className="font-mono text-slate-900">{authUser.doptorSeatId}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-slate-500">{t('Verification', 'যাচাইকরণ')}</span>
                        <span className="inline-flex items-center gap-1 font-mono text-[#006A4E] font-semibold">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {t('Verified ekID', 'যাচাইকৃত ইকেআইডি')}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      {(authUser.role === 'CITIZEN' || authUser.role === 'SYSTEM_ADMIN') && (
                        <button
                          type="button"
                          onClick={() => {
                            setCitizenTab('track');
                            navigate('/portal/citizen');
                          }}
                          className="flex-1 py-1.5 text-center font-medium text-[#006A4E] bg-[#F7FAF8] border border-[#D5E8E0] rounded-md"
                        >
                          {t('My Tickets', 'আমার টিকিট')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="flex-1 py-1.5 text-center font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md"
                      >
                        {t('Log Out', 'লগ আউট')}
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => navigate(route === '/register' ? '/login' : '/register')}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#006A4E] hover:bg-[#00523C] hover-lift rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {route === '/register' ? t('ekID Sign In', 'ইকেআইডি সাইন ইন') : t('Register ekID', 'ইকেআইডি নিবন্ধন')}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main key={route} className="flex-1 max-w-[1360px] w-full mx-auto px-6 py-7 space-y-5 animate-fade-in-up">
        {guardNotice && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            {guardNotice}
          </div>
        )}

        {booting ? (
          <div className="bg-white border border-[#D5E8E0] rounded-xl p-10 text-center text-sm text-slate-500">
            {t('Verifying National SSO Session...', 'জাতীয় এসএসও সেশন যাচাই করা হচ্ছে...')}
          </div>
        ) : route === '/register' ? (
          <RegisterView
            onNavigateLogin={(uid) => {
              if (uid) setPrefillUserId(uid);
              navigate('/login');
            }}
          />
        ) : route === '/login' ? (
          <RoleAccessView
            currentUser={authUser}
            prefillUserId={prefillUserId}
            onAuthenticated={handleAuthenticated}
            onNavigateRegister={() => navigate('/register')}
          />
        ) : data && authUser && activeCitizen && activeSeat ? (
          <>
            {route === '/portal/citizen' && (
              <CitizenPortalView
                citizen={activeCitizen}
                complaints={data.complaints}
                auditLogs={data.auditLogs}
                activeTab={citizenTab}
                onTabChange={setCitizenTab}
                onRefresh={refresh}
              />
            )}
            {route === '/portal/triage' && (
              <TriagePortalView
                complaints={data.complaints}
                clusters={data.clusters}
                allSeats={data.doptorSeats}
                onRefresh={refresh}
              />
            )}
            {route === '/portal/field' && (
              <FieldPortalView
                user={authUser}
                complaints={data.complaints}
                onRefresh={refresh}
              />
            )}
            {route === '/portal/officer' && (
              <OfficerDeskView
                activeSeat={activeSeat}
                allSeats={data.doptorSeats}
                complaints={data.complaints}
                onRefresh={refresh}
              />
            )}
            {route === '/portal/dept-head' && (
              <DeptHeadPortalView
                complaints={data.complaints}
                doptorSeats={data.doptorSeats}
                onRefresh={refresh}
              />
            )}
            {route === '/portal/cabinet' && (
              <CabinetPortalView
                complaints={data.complaints}
                departments={data.departments}
                doptorSeats={data.doptorSeats}
                clusters={data.clusters}
                jurisdictions={data.gisJurisdictions}
                crisisZones={data.crisisZones}
                onRefresh={refresh}
              />
            )}
            {route === '/portal/admin' && (
              <AdminPortalView
                doptorSeats={data.doptorSeats}
                departments={data.departments}
                aiConfig={data.aiConfig}
                auditLogs={data.auditLogs}
                auditIntegrity={data.auditIntegrity}
                esbOutbox={data.esbOutbox}
                registeredUsers={data.registeredUsers}
                onRefresh={refresh}
              />
            )}
          </>
        ) : (
          <div className="bg-white border border-[#D5E8E0] rounded-xl p-8 text-center text-sm text-slate-600">
            {t('Loading role workspace...', 'রোল ওয়ার্কস্পেস লোড হচ্ছে...')}
          </div>
        )}
      </main>

      <footer className="border-t border-[#A7F3D0] bg-[#DCFCE7] px-6 py-4 text-xs text-[#064E3B]">
        <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            {t(
              'অভিযোগ ও প্রতিকার · One-Stop National Citizen Grievance & Accountability System (Bangladesh)',
              'অভিযোগ ও প্রতিকার · বাংলাদেশের নাগরিক অভিযোগ ও জবাবদিহিতার সমন্বিত জাতীয় ব্যবস্থা',
            )}
          </span>
          <span className="text-[#064E3B]/75">{t('ekID SSO · 7-Role RBAC · PostGIS + H3 · SHA-256 Audit Ledger', 'ইকেআইডি এসএসও · ৭-রোল আরবিএসি · পোস্টজিআইএস + এইচ৩ · এসএইচএ-২৫৬ অডিট লেজার')}</span>
        </div>
      </footer>

      {/* Live update toast (bilingual) */}
      {liveToast && (
        <div className="fixed top-20 right-5 z-[60] max-w-xs animate-fade-in-up">
          <div className="flex items-start gap-2.5 rounded-xl border border-[#006A4E] bg-white shadow-lg px-4 py-3">
            <span className="mt-1 inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-[#006A4E] animate-pulse" />
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#006A4E] uppercase tracking-wide">
                {t('Live', 'লাইভ')}
              </div>
              <div className="text-xs text-slate-800 leading-snug">
                {t(liveToast.titleEn, liveToast.titleBn)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="ml-1 text-slate-400 hover:text-slate-700 text-xs"
              aria-label={t('Dismiss', 'বন্ধ করুন')}
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
