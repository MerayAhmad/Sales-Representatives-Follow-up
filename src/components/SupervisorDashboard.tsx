import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  LayoutGrid,
  MapPin,
  Mic,
  Navigation,
  RefreshCw,
  Search,
  Users,
  Video,
} from 'lucide-react';
import { fetchClients, fetchSupervisorTeam } from '../lib/api';
import {
  exportClientsToCsv,
  exportJourneysToCsv,
  fetchJourneys,
} from '../lib/syncService';
import { JourneyDetailDrawer } from './JourneyDetailDrawer';
import {
  ACTIVE_CLIENT_TYPE_OPTIONS,
  formatClientTypeLabel,
  REVIEW_STATUS_LABELS,
  SYRIAN_GOVERNORATES,
  type ClientRecord,
  type ClientType,
  type JourneyReport,
  type ReviewStatus,
  type UserProfile,
} from '../types/field';

interface SupervisorDashboardProps {
  user: UserProfile;
  isOnline: boolean;
  refreshTick?: number;
}

type SupSection = 'reports' | 'clients' | 'geography' | 'team';
type KpiViewTab = 'main' | 'all' | 'approved' | 'pending';

function formatArabicDateLabel(dateKey: string): string {
  if (!dateKey || dateKey === 'unknown') return 'تاريخ غير محدد';
  const parsed = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  return parsed.toLocaleDateString('ar-SY', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function getJourneyClientSearchText(j: JourneyReport): string {
  return j.events
    .map((ev) => `${ev.clientName || ''} ${ev.clientAccountCode || ''} ${ev.governorate || ''} ${ev.area || ''}`)
    .join(' ');
}

export const SupervisorDashboard: React.FC<SupervisorDashboardProps> = ({
  user,
  isOnline,
  refreshTick = 0,
}) => {
  const [section, setSection] = useState<SupSection>('reports');
  const [journeys, setJourneys] = useState<JourneyReport[]>([]);
  const [team, setTeam] = useState<UserProfile[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [loadingJourneys, setLoadingJourneys] = useState(true);

  const [kpiViewTab, setKpiViewTab] = useState<KpiViewTab>('main');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ReviewStatus>('all');
  const [govFilter, setGovFilter] = useState<string>('all');
  const [supFilter, setSupFilter] = useState<string>('all');
  const [accFilter, setAccFilter] = useState<string>('all');
  const [repFilter, setRepFilter] = useState<string>('all');
  const [dateRangeFilter, setDateRangeFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');

  const [expandedDateKeys, setExpandedDateKeys] = useState<Record<string, boolean>>({});
  const [expandedDateRepKeys, setExpandedDateRepKeys] = useState<Record<string, boolean>>({});

  const [clientSearch, setClientSearch] = useState('');
  const [clientSupFilter, setClientSupFilter] = useState<string>('all');
  const [clientRepFilter, setClientRepFilter] = useState<string>('all');
  const [clientCatFilter, setClientCatFilter] = useState<string>('all');
  const [clientGovFilter, setClientGovFilter] = useState<string>('all');
  const [expandedClientRepIds, setExpandedClientRepIds] = useState<Record<string, boolean>>({});

  const [selectedJourney, setSelectedJourney] = useState<JourneyReport | null>(null);

  const loadData = useCallback(async () => {
    if (!isOnline) {
      setLoadingJourneys(false);
      return;
    }
    setLoadingJourneys(true);
    try {
      const [journeyRows, teamRows, clientRows] = await Promise.all([
        fetchJourneys('role'),
        fetchSupervisorTeam(),
        fetchClients('role'),
      ]);
      setJourneys(journeyRows);
      setTeam(teamRows);
      setClients(clientRows);
    } finally {
      setLoadingJourneys(false);
    }
  }, [isOnline]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTick]);

  const supervisorsList = useMemo(() => {
    const sups = team.filter((m) => m.role === 'supervisor');
    if (sups.length === 0 && user.role === 'supervisor') {
      return [user];
    }
    return sups;
  }, [team, user]);

  const accountantsList = useMemo(() => {
    return team.filter((m) => m.role === 'accountant');
  }, [team]);

  const repsList = useMemo(() => team.filter((m) => m.role === 'rep'), [team]);

  const repNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of team) map.set(m.uid, m.fullName);
    return map;
  }, [team]);

  const repsForReportFilter = useMemo(() => {
    return repsList.filter((r) => {
      if (supFilter !== 'all') {
        if (supFilter === 'unassigned') {
          if (r.supervisorId) return false;
        } else if (r.supervisorId !== supFilter) {
          return false;
        }
      }
      if (accFilter !== 'all') {
        if (accFilter === 'unassigned') {
          if (r.accountantId) return false;
        } else if (r.accountantId !== accFilter) {
          return false;
        }
      }
      return true;
    });
  }, [repsList, supFilter, accFilter]);

  const repsForClientFilter = useMemo(() => {
    if (clientSupFilter === 'all') return repsList;
    if (clientSupFilter === 'unassigned') return repsList.filter((r) => !r.supervisorId);
    return repsList.filter((r) => r.supervisorId === clientSupFilter);
  }, [repsList, clientSupFilter]);

  const baseFilteredJourneys = useMemo(() => {
    const now = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);
    const q = searchTerm.trim().toLowerCase();

    return journeys.filter((j) => {
      if (govFilter !== 'all' && j.governorate !== govFilter) {
        const eventMatchesGov = j.events.some((ev) => ev.governorate === govFilter);
        if (!eventMatchesGov) return false;
      }
      if (supFilter !== 'all') {
        if (supFilter === 'unassigned') {
          if (j.supervisorId) return false;
        } else if (j.supervisorId !== supFilter) {
          return false;
        }
      }
      if (accFilter !== 'all') {
        if (accFilter === 'unassigned') {
          if (j.accountantId) return false;
        } else if (j.accountantId !== accFilter) {
          return false;
        }
      }
      if (repFilter !== 'all' && j.repId !== repFilter) return false;

      const dateIso = j.startedAtIso || j.createdAt;
      if (dateRangeFilter === 'today') {
        if (!dateIso.startsWith(todayStr)) return false;
      } else if (dateRangeFilter === '7d') {
        if (now - new Date(dateIso).getTime() > 7 * 86400000) return false;
      } else if (dateRangeFilter === '30d') {
        if (now - new Date(dateIso).getTime() > 30 * 86400000) return false;
      }

      if (q) {
        const hay = `${j.tripCode} ${j.repName} ${j.governorate} ${getJourneyClientSearchText(j)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [journeys, govFilter, supFilter, accFilter, repFilter, dateRangeFilter, searchTerm]);

  const filteredJourneys = useMemo(() => {
    if (statusFilter === 'all') return baseFilteredJourneys;
    return baseFilteredJourneys.filter((j) => j.reviewStatus === statusFilter);
  }, [baseFilteredJourneys, statusFilter]);

  const approvedJourneys = useMemo(
    () => baseFilteredJourneys.filter((j) => j.reviewStatus === 'approved'),
    [baseFilteredJourneys]
  );

  const pendingJourneys = useMemo(
    () => baseFilteredJourneys.filter((j) => j.reviewStatus === 'pending'),
    [baseFilteredJourneys]
  );

  const kpis = useMemo(
    () => ({
      total: baseFilteredJourneys.length,
      approved: approvedJourneys.length,
      pending: pendingJourneys.length,
    }),
    [baseFilteredJourneys.length, approvedJourneys.length, pendingJourneys.length]
  );

  const kpiTabJourneys = useMemo(() => {
    if (kpiViewTab === 'all') return baseFilteredJourneys;
    if (kpiViewTab === 'approved') return approvedJourneys;
    if (kpiViewTab === 'pending') return pendingJourneys;
    return filteredJourneys;
  }, [kpiViewTab, baseFilteredJourneys, approvedJourneys, pendingJourneys, filteredJourneys]);

  // 2-Level Nested Collapsible Grouping: Date (YYYY-MM-DD desc) -> Rep -> Journeys
  const groupedByDateAndRep = useMemo(() => {
    const dateMap = new Map<
      string,
      {
        dateKey: string;
        totalJourneys: number;
        pendingCount: number;
        repsMap: Map<
          string,
          {
            repId: string;
            repName: string;
            accountantName: string;
            journeys: JourneyReport[];
          }
        >;
      }
    >();

    for (const j of filteredJourneys) {
      const dateKey = (j.startedAtIso || j.createdAt || '').slice(0, 10) || 'unknown';
      let dateEntry = dateMap.get(dateKey);
      if (!dateEntry) {
        dateEntry = {
          dateKey,
          totalJourneys: 0,
          pendingCount: 0,
          repsMap: new Map(),
        };
        dateMap.set(dateKey, dateEntry);
      }
      dateEntry.totalJourneys += 1;
      if (j.reviewStatus === 'pending') dateEntry.pendingCount += 1;

      const repKey = j.repId || 'unknown';
      let repEntry = dateEntry.repsMap.get(repKey);
      if (!repEntry) {
        repEntry = {
          repId: repKey,
          repName: j.repName || repNameById.get(repKey) || 'مندوب غير محدد',
          accountantName: j.accountantName || '',
          journeys: [],
        };
        dateEntry.repsMap.set(repKey, repEntry);
      }
      repEntry.journeys.push(j);
    }

    return Array.from(dateMap.values())
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
      .map((d) => ({
        dateKey: d.dateKey,
        totalJourneys: d.totalJourneys,
        pendingCount: d.pendingCount,
        reps: Array.from(d.repsMap.values()).sort((a, b) =>
          a.repName.localeCompare(b.repName, 'ar')
        ),
      }));
  }, [filteredJourneys, repNameById]);

  const toggleDateGroup = (dateKey: string) => {
    setExpandedDateKeys((prev) => ({ ...prev, [dateKey]: !prev[dateKey] }));
  };

  const toggleDateRepGroup = (dateKey: string, repId: string) => {
    const key = `${dateKey}__${repId}`;
    setExpandedDateRepKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllJourneyGroupsExpanded = (expand: boolean) => {
    const nextDates: Record<string, boolean> = {};
    const nextReps: Record<string, boolean> = {};
    for (const d of groupedByDateAndRep) {
      nextDates[d.dateKey] = expand;
      for (const r of d.reps) {
        nextReps[`${d.dateKey}__${r.repId}`] = expand;
      }
    }
    setExpandedDateKeys(nextDates);
    setExpandedDateRepKeys(nextReps);
  };

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    return clients.filter((c) => {
      if (clientSupFilter !== 'all') {
        if (clientSupFilter === 'unassigned') {
          if (c.supervisorId) return false;
        } else if (c.supervisorId !== clientSupFilter) {
          return false;
        }
      }
      if (clientRepFilter !== 'all' && c.repId !== clientRepFilter) return false;
      if (clientCatFilter !== 'all' && c.clientType !== clientCatFilter) return false;
      if (clientGovFilter !== 'all' && c.governorate !== clientGovFilter) return false;
      if (q) {
        const repLabel = c.repName || repNameById.get(c.repId) || '';
        const hay = `${c.accountCode || ''} ${c.clientName} ${c.clientPhone} ${repLabel} ${c.governorate} ${c.area}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clients, clientSupFilter, clientRepFilter, clientCatFilter, clientGovFilter, clientSearch, repNameById]);

  const groupedClientsByRep = useMemo(() => {
    const map = new Map<
      string,
      {
        repId: string;
        repName: string;
        supervisorName: string;
        accountantName: string;
        totalDebtUsd: number;
        clients: ClientRecord[];
      }
    >();

    for (const c of filteredClients) {
      const repKey = c.repId || (c.repName ? `unlinked::${c.repName}` : 'unknown');
      const repName = (c.repId ? repNameById.get(c.repId) : '') || c.repName || 'مندوب غير محدد';
      const existing = map.get(repKey);
      const debt = Number(c.debtBalanceUsd ?? 0);
      if (existing) {
        existing.clients.push(c);
        existing.totalDebtUsd += debt;
      } else {
        map.set(repKey, {
          repId: repKey,
          repName,
          supervisorName: c.supervisorName || '',
          accountantName: c.accountantName || '',
          totalDebtUsd: debt,
          clients: [c],
        });
      }
    }

    return Array.from(map.values())
      .map((grp) => ({
        ...grp,
        totalDebtUsd: Math.round(grp.totalDebtUsd * 100) / 100,
      }))
      .sort((a, b) => a.repName.localeCompare(b.repName, 'ar'));
  }, [filteredClients, repNameById]);

  const setAllClientGroupsExpanded = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    for (const g of groupedClientsByRep) next[g.repId] = expand;
    setExpandedClientRepIds(next);
  };

  const governorateBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { governorate: string; journeyCount: number; gpsPointsCount: number; eventsCount: number }
    >();
    for (const j of journeys) {
      const gov = j.governorate || 'غير محدد';
      const curr = map.get(gov) || {
        governorate: gov,
        journeyCount: 0,
        gpsPointsCount: 0,
        eventsCount: 0,
      };
      curr.journeyCount += 1;
      curr.eventsCount += j.events.length;
      if (j.startPoint?.hasGps) curr.gpsPointsCount += 1;
      curr.gpsPointsCount += j.events.filter((ev) => ev.hasGps).length;
      map.set(gov, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.journeyCount - a.journeyCount);
  }, [journeys]);

  const latestGpsCheckpoints = useMemo(() => {
    const points: {
      id: string;
      tripCode: string;
      repName: string;
      label: string;
      governorate: string;
      timestampIso: string;
      lat: number;
      lng: number;
      journey: JourneyReport;
    }[] = [];

    for (const j of journeys) {
      if (j.startPoint?.hasGps) {
        points.push({
          id: `${j.id}_start`,
          tripCode: j.tripCode,
          repName: j.repName,
          label: 'انطلاق الرحلة',
          governorate: j.governorate,
          timestampIso: j.startPoint.timestampIso || j.startedAtIso,
          lat: j.startPoint.gpsLat,
          lng: j.startPoint.gpsLng,
          journey: j,
        });
      }
      for (const ev of j.events) {
        if (ev.hasGps) {
          points.push({
            id: `${j.id}_${ev.id}`,
            tripCode: j.tripCode,
            repName: j.repName,
            label: ev.clientName ? `حركة فعالة: ${ev.clientName}` : 'نقطة ميدانية',
            governorate: ev.governorate || j.governorate,
            timestampIso: ev.timestampIso,
            lat: ev.gpsLat,
            lng: ev.gpsLng,
            journey: j,
          });
        }
      }
    }

    return points
      .sort((a, b) => b.timestampIso.localeCompare(a.timestampIso))
      .slice(0, 25);
  }, [journeys]);

  const renderJourneyAttachments = (j: JourneyReport) => {
    const hasAnyGps = Boolean(j.startPoint?.hasGps) || j.events.some((ev) => ev.hasGps);
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
        <span className="inline-flex items-center gap-1">
          <Navigation className="h-3.5 w-3.5 text-teal-700" />
          <span>{hasAnyGps ? 'GPS موثق' : 'بدون GPS'}</span>
        </span>
        {j.audioCount > 0 && (
          <span className="inline-flex items-center gap-0.5 font-medium text-teal-700">
            <Mic className="h-3.5 w-3.5" />
            <span>{j.audioCount} صوت</span>
          </span>
        )}
        {j.photoCount > 0 && (
          <span className="inline-flex items-center gap-0.5 font-medium text-slate-700">
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{j.photoCount} صور</span>
          </span>
        )}
        {j.videoCount > 0 && (
          <span className="inline-flex items-center gap-0.5 font-medium text-slate-700">
            <Video className="h-3.5 w-3.5" />
            <span>{j.videoCount} فيديو</span>
          </span>
        )}
        <span className="text-slate-500">· {j.events.length} حركة</span>
      </div>
    );
  };

  const renderJourneyStatusBadge = (status: ReviewStatus) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>{REVIEW_STATUS_LABELS.approved}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
        <Clock className="h-3.5 w-3.5" />
        <span>{REVIEW_STATUS_LABELS.pending}</span>
      </span>
    );
  };

  const renderJourneyRowCard = (j: JourneyReport, showRepName = true, idx = 0) => (
    <div
      key={j.id}
      className={`flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-teal-50/40 ${
        idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'
      }`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-0.5 font-mono-tabular text-xs font-bold text-teal-900"
            dir="ltr"
          >
            {j.tripCode}
          </span>
          {showRepName && (
            <span className="text-sm font-bold text-slate-900">{j.repName}</span>
          )}
          {renderJourneyStatusBadge(j.reviewStatus)}
          {j.editApprovalStatus === 'requested' && (
            <span className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">
              طلب تعديل معلق
            </span>
          )}
          <span className="font-mono-tabular text-xs text-slate-500">
            {new Date(j.startedAtIso || j.createdAt).toLocaleTimeString('ar-SY', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>
        {renderJourneyAttachments(j)}
      </div>

      <button
        type="button"
        onClick={() => setSelectedJourney(j)}
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
      >
        <Eye className="h-3.5 w-3.5" />
        <span>إظهار التفاصيل</span>
      </button>
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full shrink-0 lg:w-64">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="px-3 pb-2 pt-1 text-xs font-semibold text-slate-500">
            {user.role === 'accountant'
              ? 'لوحة المحاسب'
              : user.role === 'admin'
              ? 'لوحة التقارير المركزية'
              : 'لوحة مشرف المندوبين'}
          </p>
          <nav className="flex flex-row gap-1 overflow-x-auto lg:flex-col">
            <button
              type="button"
              onClick={() => setSection('reports')}
              className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'reports'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <LayoutGrid className="h-4 w-4 shrink-0" />
              <span>تقارير مندوبيّ ({journeys.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('clients')}
              className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'clients'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Building2 className="h-4 w-4 shrink-0" />
              <span>عملاء مندوبيّ ({clients.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('geography')}
              className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'geography'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <MapPin className="h-4 w-4 shrink-0" />
              <span>التغطية الجغرافية</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('team')}
              className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'team'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              <span>فريق مندوبيّ ({repsList.length})</span>
            </button>
          </nav>

          <div className="mt-4 hidden border-t border-slate-100 pt-4 lg:block">
            <p className="px-3 text-xs font-semibold text-slate-500">تصدير البيانات</p>
            <div className="mt-2 space-y-2 px-1">
              {section === 'clients' ? (
                <button
                  type="button"
                  disabled={filteredClients.length === 0}
                  onClick={() => exportClientsToCsv(filteredClients, 'akbaytara_team_clients')}
                  className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>تصدير قائمة العملاء CSV</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={filteredJourneys.length === 0}
                  onClick={() => exportJourneysToCsv(filteredJourneys)}
                  className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>تصدير الرحلات CSV</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1 space-y-6">
        {section === 'reports' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  مراجعة تقارير رحلات المندوبين
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  {user.role === 'admin'
                    ? 'عرض كافة الرحلات الميدانية عبر الشركة'
                    : 'تظهر هنا حصراً رحلات المندوبين المربوطين بحسابك'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={loadData}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingJourneys ? 'animate-spin' : ''}`} />
                  <span>تحديث</span>
                </button>
                <button
                  type="button"
                  disabled={filteredJourneys.length === 0}
                  onClick={() => exportJourneysToCsv(filteredJourneys)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 lg:hidden whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>تصدير CSV</span>
                </button>
              </div>
            </div>

            {/* Strictly 3 Clickable KPI Cards (No $ or SYP totals) */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => setKpiViewTab('all')}
                className={`group rounded-2xl border p-4 text-right transition-colors ${
                  kpiViewTab === 'all'
                    ? 'border-teal-700 bg-teal-50/60'
                    : 'border-slate-200 bg-white hover:border-teal-600 hover:bg-teal-50/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600">عدد الرحلات الكلي</p>
                  <span className="text-[11px] font-semibold text-teal-700">فتح التبويبة</span>
                </div>
                <p className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
                  {kpis.total}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setKpiViewTab('approved')}
                className={`group rounded-2xl border p-4 text-right transition-colors ${
                  kpiViewTab === 'approved'
                    ? 'border-emerald-700 bg-emerald-50/60'
                    : 'border-slate-200 bg-white hover:border-emerald-600 hover:bg-emerald-50/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600">عدد الرحلات المعتمدة</p>
                  <span className="text-[11px] font-semibold text-emerald-700">فتح التبويبة</span>
                </div>
                <p className="mt-2 font-mono-tabular text-2xl font-bold text-emerald-700">
                  {kpis.approved}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setKpiViewTab('pending')}
                className={`group rounded-2xl border p-4 text-right transition-colors ${
                  kpiViewTab === 'pending'
                    ? 'border-amber-600 bg-amber-50/70'
                    : 'border-slate-200 bg-white hover:border-amber-600 hover:bg-amber-50/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600">
                    عدد الرحلات التي بانتظار المراجعة
                  </p>
                  <span className="text-[11px] font-semibold text-amber-700">فتح التبويبة</span>
                </div>
                <p className="mt-2 font-mono-tabular text-2xl font-bold text-amber-700">
                  {kpis.pending}
                </p>
              </button>
            </div>

            {/* Filters Bar */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-6">
                <div className="relative xl:col-span-2">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="بحث برقم الرحلة، اسم المندوب، أو العميل..."
                    className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-10 pl-3 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
                  />
                </div>

                <select
                  value={govFilter}
                  onChange={(e) => setGovFilter(e.target.value)}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
                >
                  <option value="all">كل المحافظات</option>
                  {SYRIAN_GOVERNORATES.map((gov) => (
                    <option key={gov} value={gov}>
                      {gov}
                    </option>
                  ))}
                </select>

                {user.role !== 'accountant' && (
                  <select
                    value={supFilter}
                    onChange={(e) => {
                      const nextSup = e.target.value;
                      setSupFilter(nextSup);
                      if (repFilter !== 'all') {
                        const selectedRep = repsList.find((r) => r.uid === repFilter);
                        const matchesSup =
                          nextSup === 'all' ||
                          (nextSup === 'unassigned'
                            ? !selectedRep?.supervisorId
                            : selectedRep?.supervisorId === nextSup);
                        if (!matchesSup) setRepFilter('all');
                      }
                    }}
                    className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="all">كل مشرفي المندوبين</option>
                    {supervisorsList.map((s) => (
                      <option key={s.uid} value={s.uid}>
                        {s.fullName}
                      </option>
                    ))}
                    {user.role === 'admin' && (
                      <option value="unassigned">بدون مشرف مسؤول</option>
                    )}
                  </select>
                )}

                <select
                  value={repFilter}
                  onChange={(e) => setRepFilter(e.target.value)}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
                >
                  <option value="all">كل المندوبين</option>
                  {repsForReportFilter.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.fullName}
                    </option>
                  ))}
                </select>

                <select
                  value={dateRangeFilter}
                  onChange={(e) =>
                    setDateRangeFilter(e.target.value as 'all' | 'today' | '7d' | '30d')
                  }
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
                >
                  <option value="all">كل التواريخ</option>
                  <option value="today">اليوم</option>
                  <option value="7d">آخر ٧ أيام</option>
                  <option value="30d">آخر ٣٠ يوماً</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
                  {(
                    [
                      ['all', 'الكل'],
                      ['pending', 'بانتظار المراجعة'],
                      ['approved', 'معتمد'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setStatusFilter(val);
                        setKpiViewTab('main');
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === val && kpiViewTab === 'main'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {user.role === 'admin' && accountantsList.length > 0 && (
                  <select
                    value={accFilter}
                    onChange={(e) => {
                      const nextAcc = e.target.value;
                      setAccFilter(nextAcc);
                      if (repFilter !== 'all') {
                        const selectedRep = repsList.find((r) => r.uid === repFilter);
                        const matchesAcc =
                          nextAcc === 'all' ||
                          (nextAcc === 'unassigned'
                            ? !selectedRep?.accountantId
                            : selectedRep?.accountantId === nextAcc);
                        if (!matchesAcc) setRepFilter('all');
                      }
                    }}
                    className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="all">كل المحاسبين</option>
                    {accountantsList.map((a) => (
                      <option key={a.uid} value={a.uid}>
                        {a.fullName}
                      </option>
                    ))}
                    <option value="unassigned">بدون محاسب مسؤول</option>
                  </select>
                )}
              </div>
            </div>

            {/* Active View Tabs Strip when opened via KPI card */}
            {kpiViewTab !== 'main' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/60 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setKpiViewTab('main')}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    العرض الهرمي (التاريخ والمندوب)
                  </button>
                  <button
                    type="button"
                    onClick={() => setKpiViewTab('all')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      kpiViewTab === 'all'
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    الرحلات الكلية ({kpis.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setKpiViewTab('approved')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      kpiViewTab === 'approved'
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    المعتمدة ({kpis.approved})
                  </button>
                  <button
                    type="button"
                    onClick={() => setKpiViewTab('pending')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      kpiViewTab === 'pending'
                        ? 'bg-amber-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    بانتظار المراجعة ({kpis.pending})
                  </button>
                </div>
              </div>
            )}

            {/* Filtered KPI Tab Flat View vs Main 2-Level Collapsible Date -> Rep View */}
            {kpiViewTab !== 'main' ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-5 py-3.5">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {kpiViewTab === 'all'
                      ? `جميع الرحلات المطابقة (${kpiTabJourneys.length})`
                      : kpiViewTab === 'approved'
                      ? `الرحلات المعتمدة (${kpiTabJourneys.length})`
                      : `الرحلات بانتظار المراجعة (${kpiTabJourneys.length})`}
                  </h2>
                </div>
                {kpiTabJourneys.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    لا توجد رحلات مطابقة في هذا التصنيف حالياً.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {kpiTabJourneys.map((j, idx) => (
                      <div key={j.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}>
                        <div className="px-5 pt-2.5 text-[11px] font-medium text-slate-500">
                          {formatArabicDateLabel((j.startedAtIso || j.createdAt).slice(0, 10))}
                        </div>
                        {renderJourneyRowCard(j, true, idx)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : loadingJourneys ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                جاري تحميل الرحلات الميدانية...
              </div>
            ) : groupedByDateAndRep.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
                <p className="text-sm font-semibold text-slate-700">
                  لا توجد رحلات مطابقة حالياً
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  تصل هنا رحلات المندوبين المربوطين بحسابك فور إرسالها أو مزامنتها.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    مصنّف حسب التاريخ ثم المندوب ({groupedByDateAndRep.length} يوم ·{' '}
                    {filteredJourneys.length} رحلة)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAllJourneyGroupsExpanded(true)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      فتح الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllJourneyGroupsExpanded(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      طي الكل
                    </button>
                  </div>
                </div>

                {groupedByDateAndRep.map((dateGroup, dateIdx) => {
                  const autoExpand = Boolean(searchTerm.trim()) || repFilter !== 'all';
                  const isDateOpen =
                    autoExpand ||
                    (expandedDateKeys[dateGroup.dateKey] !== undefined
                      ? expandedDateKeys[dateGroup.dateKey]
                      : dateIdx === 0);

                  return (
                    <div
                      key={dateGroup.dateKey}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                    >
                      <button
                        type="button"
                        aria-expanded={isDateOpen}
                        onClick={() => toggleDateGroup(dateGroup.dateKey)}
                        className="flex min-h-[56px] w-full items-center justify-between gap-4 bg-slate-50/70 px-5 py-3.5 text-right transition-colors hover:bg-slate-100/70"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700 shrink-0">
                            {isDateOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronLeft className="h-4 w-4" />
                            )}
                          </span>
                          <div>
                            <p className="text-sm font-bold text-slate-900">
                              {formatArabicDateLabel(dateGroup.dateKey)}
                            </p>
                            <p className="font-mono-tabular text-[11px] text-slate-500" dir="ltr">
                              {dateGroup.dateKey}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {dateGroup.pendingCount > 0 && (
                            <span className="rounded-xl bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                              {dateGroup.pendingCount} بانتظار المراجعة
                            </span>
                          )}
                          <span className="font-mono-tabular rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                            {dateGroup.totalJourneys} رحلة
                          </span>
                        </div>
                      </button>

                      {isDateOpen && (
                        <div className="divide-y divide-slate-200 border-t border-slate-200">
                          {dateGroup.reps.map((repGroup) => {
                            const repCompoundKey = `${dateGroup.dateKey}__${repGroup.repId}`;
                            const isRepOpen =
                              autoExpand ||
                              (expandedDateRepKeys[repCompoundKey] !== undefined
                                ? expandedDateRepKeys[repCompoundKey]
                                : dateIdx === 0);

                            return (
                              <div key={repCompoundKey}>
                                <button
                                  type="button"
                                  aria-expanded={isRepOpen}
                                  onClick={() =>
                                    toggleDateRepGroup(dateGroup.dateKey, repGroup.repId)
                                  }
                                  className="flex min-h-[48px] w-full items-center justify-between gap-3 bg-white px-6 py-3 text-right transition-colors hover:bg-slate-50"
                                >
                                  <div className="flex items-center gap-2.5">
                                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600 shrink-0">
                                      {isRepOpen ? (
                                        <ChevronDown className="h-3.5 w-3.5" />
                                      ) : (
                                        <ChevronLeft className="h-3.5 w-3.5" />
                                      )}
                                    </span>
                                    <span className="text-sm font-bold text-slate-900">
                                      المندوب: {repGroup.repName}
                                    </span>
                                    {repGroup.accountantName && (
                                      <span className="text-xs text-slate-500">
                                        · المحاسب: {repGroup.accountantName}
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-mono-tabular rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                                    {repGroup.journeys.length} رحلة
                                  </span>
                                </button>

                                {isRepOpen && (
                                  <div className="divide-y divide-slate-100 border-t border-slate-100 pr-4">
                                    {repGroup.journeys.map((j, idx) =>
                                      renderJourneyRowCard(j, false, idx)
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {section === 'clients' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  عملاء المندوبين التابعين لك ({filteredClients.length})
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  {user.role === 'admin'
                    ? 'قائمة عملاء كافة المندوبين مصنّفة حسب المندوب مع قيمة الدين ($)'
                    : 'تظهر هنا حصراً معلومات عملاء المندوبين المربوطين بحسابك مصنّفين حسب كل مندوب'}
                </p>
              </div>
              <button
                type="button"
                disabled={filteredClients.length === 0}
                onClick={() => exportClientsToCsv(filteredClients, 'akbaytara_team_clients')}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 lg:hidden"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>تصدير CSV</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-2 xl:grid-cols-5">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder="بحث بالاسم، رمز الحساب، أو الهاتف..."
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-3 text-sm focus:border-teal-700 focus:bg-white focus:outline-none"
                />
              </div>

              {user.role !== 'accountant' && (
                <select
                  value={clientSupFilter}
                  onChange={(e) => {
                    const nextSup = e.target.value;
                    setClientSupFilter(nextSup);
                    if (clientRepFilter !== 'all') {
                      const selectedRep = repsList.find((r) => r.uid === clientRepFilter);
                      const matchesSup =
                        nextSup === 'all' ||
                        (nextSup === 'unassigned'
                          ? !selectedRep?.supervisorId
                          : selectedRep?.supervisorId === nextSup);
                      if (!matchesSup) setClientRepFilter('all');
                    }
                  }}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
                >
                  <option value="all">كل مشرفي المندوبين</option>
                  {supervisorsList.map((s) => (
                    <option key={s.uid} value={s.uid}>
                      {s.fullName}
                    </option>
                  ))}
                  {user.role === 'admin' && (
                    <option value="unassigned">بدون مشرف مسؤول</option>
                  )}
                </select>
              )}

              <select
                value={clientRepFilter}
                onChange={(e) => setClientRepFilter(e.target.value)}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                <option value="all">كل المندوبين</option>
                {repsForClientFilter.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.fullName}
                  </option>
                ))}
              </select>

              <select
                value={clientCatFilter}
                onChange={(e) => setClientCatFilter(e.target.value)}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                <option value="all">كل أنواع العملاء</option>
                {ACTIVE_CLIENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="other">أخرى</option>
              </select>

              <select
                value={clientGovFilter}
                onChange={(e) => setClientGovFilter(e.target.value)}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                <option value="all">كل المحافظات</option>
                {SYRIAN_GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            {groupedClientsByRep.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  مصنّف حسب المندوب ({groupedClientsByRep.length} مندوب · {filteredClients.length}{' '}
                  عميل)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAllClientGroupsExpanded(true)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    فتح الكل
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllClientGroupsExpanded(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    طي الكل
                  </button>
                </div>
              </div>
            )}

            {groupedClientsByRep.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
                لا يوجد عملاء مسجلون لدى مندوبيك حتى الآن.
              </div>
            ) : (
              <div className="space-y-3">
                {groupedClientsByRep.map((grp, idx) => {
                  const autoExpand = Boolean(clientSearch.trim()) || clientRepFilter !== 'all';
                  const isOpen =
                    autoExpand ||
                    (expandedClientRepIds[grp.repId] !== undefined
                      ? expandedClientRepIds[grp.repId]
                      : idx === 0);

                  return (
                    <div
                      key={grp.repId}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setExpandedClientRepIds((prev) => ({
                            ...prev,
                            [grp.repId]: !isOpen,
                          }))
                        }
                        className="flex min-h-[54px] w-full items-center justify-between gap-4 px-5 py-3.5 text-right transition-colors hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700 shrink-0">
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronLeft className="h-4 w-4" />
                            )}
                          </span>
                          <div>
                            <p className="text-sm font-bold text-slate-900">
                              المندوب: {grp.repName}
                            </p>
                            {(grp.supervisorName || grp.accountantName) && (
                              <p className="mt-0.5 text-xs text-slate-500">
                                {grp.supervisorName ? `المشرف: ${grp.supervisorName}` : ''}
                                {grp.supervisorName && grp.accountantName ? ' · ' : ''}
                                {grp.accountantName ? `المحاسب: ${grp.accountantName}` : ''}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className="font-mono-tabular rounded-xl border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800"
                            dir="ltr"
                          >
                            ${grp.totalDebtUsd.toLocaleString('en-US')}
                          </span>
                          <span className="font-mono-tabular rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                            {grp.clients.length} عميل
                          </span>
                        </div>
                      </button>

                      {isOpen && (
                        <div className="border-t border-slate-200 overflow-x-auto">
                          <table className="w-full min-w-[840px] text-right text-sm">
                            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                              <tr>
                                <th className="px-4 py-3">رمز الحساب</th>
                                <th className="px-4 py-3">اسم العميل</th>
                                <th className="px-4 py-3">النوع</th>
                                <th className="px-4 py-3">قيمة الدين ($)</th>
                                <th className="px-4 py-3">الهاتف</th>
                                <th className="px-4 py-3">المحافظة والعنوان</th>
                                <th className="px-4 py-3">GPS</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {grp.clients.map((c, cIdx) => (
                                <tr
                                  key={c.id}
                                  className={`${cIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'} hover:bg-teal-50/40`}
                                >
                                  <td
                                    className="px-4 py-3 font-mono-tabular text-xs font-semibold text-slate-700"
                                    dir="ltr"
                                  >
                                    {c.accountCode || '—'}
                                  </td>
                                  <td className="px-4 py-3 font-semibold text-slate-900">
                                    {c.clientName}
                                  </td>
                                  <td className="px-4 py-3 text-xs font-medium text-slate-700">
                                    {formatClientTypeLabel(c.clientType as ClientType, c.clientTypeCustom)}
                                  </td>
                                  <td
                                    className="px-4 py-3 font-mono-tabular text-xs font-bold text-amber-800"
                                    dir="ltr"
                                  >
                                    ${Number(c.debtBalanceUsd ?? 0).toLocaleString('en-US')}
                                  </td>
                                  <td
                                    className="px-4 py-3 font-mono-tabular text-xs text-slate-700"
                                    dir="ltr"
                                  >
                                    {c.clientPhone || '—'}
                                  </td>
                                  <td className="px-4 py-3 text-xs text-slate-600">
                                    {c.governorate || '—'}
                                    {c.area ? ` · ${c.area}` : ''}
                                  </td>
                                  <td className="px-4 py-3 text-xs">
                                    {c.hasGps ? (
                                      <a
                                        href={`https://maps.google.com/?q=${c.gpsLat},${c.gpsLng}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                                      >
                                        <MapPin className="h-3.5 w-3.5" />
                                        <span>خريطة</span>
                                      </a>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {section === 'geography' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                التغطية الجغرافية لفريقك
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                توزع الرحلات الميدانية وإحداثيات GPS للمندوبين التابعين لك
              </p>
            </div>

            {governorateBreakdown.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
                لا توجد بيانات جغرافية مسجلة حتى الآن.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {governorateBreakdown.map((item) => (
                  <div
                    key={item.governorate}
                    className="rounded-2xl border border-slate-200 bg-white p-5"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-bold text-slate-900">
                        {item.governorate}
                      </h3>
                      <span className="font-mono-tabular text-sm font-bold text-teal-800">
                        {item.journeyCount} رحلة
                      </span>
                    </div>
                    <div className="mt-3 space-y-1.5 text-xs text-slate-600 tabular-nums">
                      <div className="flex justify-between">
                        <span>إجمالي الحركات</span>
                        <span className="font-mono-tabular font-semibold text-slate-800">
                          {item.eventsCount}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>نقاط GPS الموثقة</span>
                        <span className="font-mono-tabular font-semibold text-teal-800">
                          {item.gpsPointsCount} نقطة
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-display text-base font-bold text-slate-900">
                  أحدث الإحداثيات الملتقطة عبر الرحلات
                </h2>
              </div>
              <div className="divide-y divide-slate-100">
                {latestGpsCheckpoints.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">
                    لم يتم التقاط إحداثيات GPS في رحلات فريقك بعد.
                  </p>
                ) : (
                  latestGpsCheckpoints.map((pt, idx) => (
                    <div
                      key={pt.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 ${
                        idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-xs font-bold text-teal-800" dir="ltr">
                            {pt.tripCode}
                          </span>
                          <span className="text-sm font-semibold text-slate-900">{pt.label}</span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {pt.repName} · {pt.governorate} ·{' '}
                          <span className="font-mono-tabular">
                            {new Date(pt.timestampIso).toLocaleString('ar-SY')}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono-tabular text-xs text-slate-700" dir="ltr">
                          {pt.lat.toFixed(5)}, {pt.lng.toFixed(5)}
                        </span>
                        <a
                          href={`https://maps.google.com/?q=${pt.lat},${pt.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-teal-700 hover:bg-slate-50"
                        >
                          <span>خريطة</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {section === 'team' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                المندوبون المربوطون بك
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                قائمة المندوبين المعينين لك من قبل مدير النظام لمتابعة عملائهم ورحلاتهم
              </p>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {repsList.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-600">
                  لم يقم مدير النظام بربط مندوبين بحسابك بعد.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {repsList.map((member, idx) => {
                    const memberJourneys = journeys.filter((j) => j.repId === member.uid).length;
                    const memberClients = clients.filter((c) => c.repId === member.uid).length;
                    return (
                      <div
                        key={member.uid}
                        className={`flex flex-wrap items-center justify-between gap-4 p-4 sm:px-6 ${
                          idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-bold text-slate-900">{member.fullName}</p>
                          <p className="mt-1 text-xs text-slate-500">
                            <span className="font-mono-tabular" dir="ltr">
                              @{member.username}
                            </span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{member.governorate}</span>
                            {member.supervisorName && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>المشرف: {member.supervisorName}</span>
                              </>
                            )}
                            {member.accountantName && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>المحاسب: {member.accountantName}</span>
                              </>
                            )}
                            {member.territory && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>{member.territory}</span>
                              </>
                            )}
                            {member.phone && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="font-mono-tabular" dir="ltr">
                                  {member.phone}
                                </span>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-4 text-xs">
                          <span className="font-mono-tabular font-semibold text-teal-800">
                            {memberClients} عميل
                          </span>
                          <span className="font-mono-tabular font-semibold text-slate-700">
                            {memberJourneys} رحلة
                          </span>
                          <span
                            className={`font-semibold ${
                              member.isActive ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {member.isActive ? 'نشط' : 'موقوف'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <JourneyDetailDrawer
        journey={selectedJourney}
        userRole={user.role}
        onClose={() => setSelectedJourney(null)}
        onUpdated={() => {
          setSelectedJourney(null);
          loadData();
        }}
      />
    </div>
  );
};
