import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  LayoutGrid,
  MapPin,
  Mic,
  PauseCircle,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { fetchClients, fetchSupervisorTeam } from '../lib/api';
import {
  exportClientsToCsv,
  exportReportsToCsv,
  exportReportsToJson,
  fetchReports,
} from '../lib/syncService';
import { ReportDetailDrawer } from './ReportDetailDrawer';
import {
  ACTIVE_CLIENT_TYPE_OPTIONS,
  CLIENT_TYPE_LABELS,
  CURRENCY_SHORT_LABELS,
  FINANCIAL_TYPE_LABELS,
  NO_FINANCIAL_REASON_LABELS,
  REVIEW_STATUS_LABELS,
  SYRIAN_GOVERNORATES,
  type ClientRecord,
  type ClientType,
  type ReviewStatus,
  type UserProfile,
  type VisitReport,
} from '../types/field';

interface SupervisorDashboardProps {
  user: UserProfile;
  isOnline: boolean;
  refreshTick?: number;
}

type SupSection = 'reports' | 'clients' | 'geography' | 'team';

export const SupervisorDashboard: React.FC<SupervisorDashboardProps> = ({
  user,
  isOnline,
  refreshTick = 0,
}) => {
  const [section, setSection] = useState<SupSection>('reports');
  const [reports, setReports] = useState<VisitReport[]>([]);
  const [team, setTeam] = useState<UserProfile[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [loadingReports, setLoadingReports] = useState(true);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ReviewStatus>('all');
  const [govFilter, setGovFilter] = useState<string>('all');
  const [supFilter, setSupFilter] = useState<string>('all');
  const [accFilter, setAccFilter] = useState<string>('all');
  const [repFilter, setRepFilter] = useState<string>('all');
  const [clientTypeFilter, setClientTypeFilter] = useState<'all' | ClientType>('all');
  const [dateRangeFilter, setDateRangeFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');

  const [clientSearch, setClientSearch] = useState('');
  const [clientSupFilter, setClientSupFilter] = useState<string>('all');
  const [clientRepFilter, setClientRepFilter] = useState<string>('all');
  const [clientCatFilter, setClientCatFilter] = useState<string>('all');
  const [clientGovFilter, setClientGovFilter] = useState<string>('all');

  const [selectedReport, setSelectedReport] = useState<VisitReport | null>(null);
  const [kpiModalMode, setKpiModalMode] = useState<'matching' | 'pending' | null>(null);

  const loadData = useCallback(async () => {
    if (!isOnline) {
      setLoadingReports(false);
      return;
    }
    setLoadingReports(true);
    try {
      const [repRows, teamRows, clientRows] = await Promise.all([
        fetchReports('role'),
        fetchSupervisorTeam(),
        fetchClients('role'),
      ]);
      setReports(repRows);
      setTeam(teamRows);
      setClients(clientRows);
    } finally {
      setLoadingReports(false);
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

  const filteredReports = useMemo(() => {
    const now = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);
    const q = searchTerm.trim().toLowerCase();

    return reports.filter((r) => {
      if (statusFilter !== 'all' && r.reviewStatus !== statusFilter) return false;
      if (govFilter !== 'all' && r.governorate !== govFilter) return false;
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
      if (repFilter !== 'all' && r.repId !== repFilter) return false;
      if (clientTypeFilter !== 'all' && r.clientType !== clientTypeFilter) return false;

      if (dateRangeFilter === 'today') {
        if (!r.visitedAtIso.startsWith(todayStr)) return false;
      } else if (dateRangeFilter === '7d') {
        if (now - new Date(r.visitedAtIso).getTime() > 7 * 86400000) return false;
      } else if (dateRangeFilter === '30d') {
        if (now - new Date(r.visitedAtIso).getTime() > 30 * 86400000) return false;
      }

      if (q) {
        const hay = `${r.clientName} ${r.repName} ${r.governorate} ${r.area} ${r.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    reports,
    statusFilter,
    govFilter,
    supFilter,
    accFilter,
    repFilter,
    clientTypeFilter,
    dateRangeFilter,
    searchTerm,
  ]);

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
        const hay = `${c.clientName} ${c.clientPhone} ${repLabel} ${c.governorate} ${c.area}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clients, clientSupFilter, clientRepFilter, clientCatFilter, clientGovFilter, clientSearch, repNameById]);

  const pendingMatchingReports = useMemo(
    () => filteredReports.filter((r) => r.reviewStatus === 'pending'),
    [filteredReports]
  );

  const kpis = useMemo(() => {
    const total = filteredReports.length;
    const pending = pendingMatchingReports.length;
    let totalSyp = 0;
    let totalUsd = 0;
    for (const r of filteredReports) {
      const amount = r.invoiceAmount ?? r.orderValueSyp ?? 0;
      if (r.invoiceCurrency === 'USD') totalUsd += amount;
      else totalSyp += amount;
    }
    return { total, pending, totalSyp, totalUsd };
  }, [filteredReports, pendingMatchingReports]);

  const kpiModalReports = useMemo(() => {
    if (kpiModalMode === 'matching') return filteredReports;
    if (kpiModalMode === 'pending') return pendingMatchingReports;
    return [];
  }, [kpiModalMode, filteredReports, pendingMatchingReports]);

  const governorateBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { governorate: string; count: number; gpsCount: number; totalSyp: number; totalUsd: number }
    >();
    for (const r of reports) {
      const curr = map.get(r.governorate) || {
        governorate: r.governorate,
        count: 0,
        gpsCount: 0,
        totalSyp: 0,
        totalUsd: 0,
      };
      curr.count += 1;
      if (r.hasGps) curr.gpsCount += 1;
      const amt = r.invoiceAmount ?? r.orderValueSyp ?? 0;
      if (r.invoiceCurrency === 'USD') curr.totalUsd += amt;
      else curr.totalSyp += amt;
      map.set(r.governorate, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [reports]);

  const renderOutcomeSummary = (report: VisitReport) => {
    if (report.reportCategory === 'personal_stop') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
          <PauseCircle className="h-3.5 w-3.5" />
          <span>توقف لأسباب خاصة</span>
        </span>
      );
    }
    if (report.visitOutcomeType === 'without_financial') {
      return (
        <div>
          <span className="font-semibold text-slate-800">بدون حركة مالية</span>
          {report.noFinancialReasons && report.noFinancialReasons.length > 0 && (
            <span className="mt-0.5 block text-[11px] text-slate-500">
              {report.noFinancialReasons
                .map((rs) => NO_FINANCIAL_REASON_LABELS[rs] || rs)
                .join(' · ')}
            </span>
          )}
        </div>
      );
    }
    if (report.financialTypes && report.financialTypes.length > 0) {
      return report.financialTypes
        .map((ft) => FINANCIAL_TYPE_LABELS[ft] || ft)
        .join(' + ');
    }
    return '—';
  };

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
              <span>تقارير مندوبيّ ({reports.length})</span>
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
                <>
                  <button
                    type="button"
                    disabled={filteredReports.length === 0}
                    onClick={() => exportReportsToCsv(filteredReports)}
                    className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    <span>تصدير CSV لـ Excel</span>
                  </button>
                  <button
                    type="button"
                    disabled={filteredReports.length === 0}
                    onClick={() => exportReportsToJson(filteredReports)}
                    className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Download className="h-4 w-4" />
                    <span>تصدير JSON</span>
                  </button>
                </>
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
                  مراجعة تقارير المندوبين
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  {user.role === 'admin'
                    ? 'عرض كافة التقارير عبر الشركة'
                    : 'تظهر هنا حصراً تقارير المندوبين المربوطين بحسابك'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={loadData}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingReports ? 'animate-spin' : ''}`} />
                  <span>تحديث</span>
                </button>
                <button
                  type="button"
                  disabled={filteredReports.length === 0}
                  onClick={() => exportReportsToCsv(filteredReports)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 lg:hidden whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>تصدير CSV</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => setKpiModalMode('matching')}
                className="group rounded-2xl border border-slate-200 bg-white p-4 text-right transition-colors hover:border-teal-600 hover:bg-teal-50/30"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">التقارير المطابقة</p>
                  <span className="text-[11px] font-semibold text-teal-700 opacity-80 group-hover:opacity-100">
                    عرض القائمة
                  </span>
                </div>
                <p className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
                  {kpis.total}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setKpiModalMode('pending')}
                className="group rounded-2xl border border-slate-200 bg-white p-4 text-right transition-colors hover:border-amber-600 hover:bg-amber-50/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">بانتظار المراجعة</p>
                  <span className="text-[11px] font-semibold text-amber-700 opacity-80 group-hover:opacity-100">
                    عرض القائمة
                  </span>
                </div>
                <p className="mt-2 font-mono-tabular text-2xl font-bold text-amber-700">
                  {kpis.pending}
                </p>
              </button>

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">إجمالي الفواتير (ل.س)</p>
                <p className="mt-2 font-mono-tabular text-xl font-bold text-teal-800 sm:text-2xl">
                  {kpis.totalSyp.toLocaleString('en-US')}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">إجمالي الفواتير ($)</p>
                <p className="mt-2 font-mono-tabular text-xl font-bold text-emerald-700 sm:text-2xl">
                  ${kpis.totalUsd.toLocaleString('en-US')}
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-6">
                <div className="relative xl:col-span-2">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="بحث باسم العميل، المندوب، أو المنطقة..."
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
                      onClick={() => setStatusFilter(val)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === val
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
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

                  <select
                    value={clientTypeFilter}
                    onChange={(e) => setClientTypeFilter(e.target.value as 'all' | ClientType)}
                    className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="all">كل أنواع العملاء</option>
                    {ACTIVE_CLIENT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {loadingReports ? (
                <div className="divide-y divide-slate-100 p-4">
                  {[1, 2, 3, 4].map((row) => (
                    <div key={row} className="flex items-center justify-between py-4">
                      <div className="h-4 w-48 animate-pulse rounded bg-slate-100" />
                      <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
                    </div>
                  ))}
                </div>
              ) : filteredReports.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-semibold text-slate-700">
                    لا توجد تقارير مطابقة حالياً
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    تصل هنا تقارير المندوبين المربوطين بحسابك فور إرسالها أو مزامنتها.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-right text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">العميل والمنطقة</th>
                        <th className="px-4 py-3">المندوب</th>
                        <th className="px-4 py-3">النتيجة والحركة المالية</th>
                        <th className="px-4 py-3">المرفقات</th>
                        <th className="px-4 py-3 text-left">قيمة الفاتورة</th>
                        <th className="px-4 py-3">الحالة</th>
                        <th className="px-4 py-3">التاريخ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredReports.map((report) => {
                        const amount = report.invoiceAmount ?? report.orderValueSyp ?? 0;
                        const currency = report.invoiceCurrency || 'SYP';
                        const isPersonalStop = report.reportCategory === 'personal_stop';
                        return (
                          <tr
                            key={report.id}
                            onClick={() => setSelectedReport(report)}
                            className="cursor-pointer transition-colors hover:bg-slate-50"
                          >
                            <td className="px-4 py-3.5">
                              <p className="font-semibold text-slate-900">
                                {isPersonalStop ? 'توقف لأسباب خاصة' : report.clientName}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {!isPersonalStop && (
                                  <>
                                    <span>
                                      {CLIENT_TYPE_LABELS[report.clientType] || report.clientType}
                                    </span>
                                    <span className="mx-1" aria-hidden="true">·</span>
                                  </>
                                )}
                                <span>{report.governorate}</span>
                                {!isPersonalStop && report.area && (
                                  <>
                                    <span className="mx-1" aria-hidden="true">·</span>
                                    <span>{report.area}</span>
                                  </>
                                )}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-xs font-medium text-slate-800">
                              {report.repName}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-700">
                              {renderOutcomeSummary(report)}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                              <div className="flex flex-wrap items-center gap-2">
                                <span>{report.hasGps ? 'GPS' : 'بدون GPS'}</span>
                                {report.hasVoiceNote && (
                                  <span className="inline-flex items-center gap-0.5 text-teal-700 font-medium">
                                    <Mic className="h-3.5 w-3.5" />
                                    <span>صوت</span>
                                  </span>
                                )}
                                {report.photoCount > 0 && <span>· {report.photoCount} صور</span>}
                              </div>
                            </td>
                            <td
                              className="px-4 py-3.5 text-left font-mono-tabular text-xs font-semibold text-slate-900"
                              dir="ltr"
                            >
                              {amount > 0
                                ? `${amount.toLocaleString('en-US')} ${CURRENCY_SHORT_LABELS[currency]}`
                                : '—'}
                            </td>
                            <td className="px-4 py-3.5 text-xs font-semibold">
                              {report.reviewStatus === 'approved' && (
                                <span className="inline-flex items-center gap-1 text-emerald-700">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>{REVIEW_STATUS_LABELS.approved}</span>
                                </span>
                              )}
                              {report.reviewStatus === 'pending' && (
                                <span className="inline-flex items-center gap-1 text-amber-700">
                                  <Clock className="h-3.5 w-3.5" />
                                  <span>{REVIEW_STATUS_LABELS.pending}</span>
                                </span>
                              )}
                              {report.reviewStatus === 'follow_up' && (
                                <span className="inline-flex items-center gap-1 text-red-700">
                                  <AlertCircle className="h-3.5 w-3.5" />
                                  <span>{REVIEW_STATUS_LABELS.follow_up}</span>
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 font-mono-tabular text-xs text-slate-500">
                              {new Date(report.visitedAtIso).toLocaleDateString('ar-SY')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {section === 'clients' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  عملاء المندوبين التابعين لك
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  {user.role === 'admin'
                    ? 'قائمة عملاء كافة المندوبين في النظام'
                    : 'تظهر هنا حصراً معلومات عملاء المندوبين المربوطين بحسابك'}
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
                  placeholder="بحث باسم العميل أو الهاتف..."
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

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {filteredClients.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-600">
                  لا يوجد عملاء مسجلون لدى مندوبيك حتى الآن.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-right text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">اسم العميل</th>
                        <th className="px-4 py-3">المندوب الخاص بالعميل</th>
                        <th className="px-4 py-3">النوع</th>
                        <th className="px-4 py-3">الهاتف</th>
                        <th className="px-4 py-3">المحافظة والمنطقة</th>
                        <th className="px-4 py-3">GPS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredClients.map((c) => {
                        const repLabel = c.repName || repNameById.get(c.repId) || 'غير محدد';
                        return (
                          <tr key={c.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3.5 font-semibold text-slate-900">
                              {c.clientName}
                            </td>
                            <td className="px-4 py-3.5 text-xs font-semibold text-teal-800">
                              {repLabel}
                              {(c.supervisorName || c.accountantName) && (
                                <span className="mt-0.5 block font-normal text-slate-500">
                                  {c.supervisorName ? `المشرف: ${c.supervisorName}` : ''}
                                  {c.supervisorName && c.accountantName ? ' · ' : ''}
                                  {c.accountantName ? `المحاسب: ${c.accountantName}` : ''}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-xs font-medium text-slate-700">
                              {CLIENT_TYPE_LABELS[c.clientType] || c.clientType}
                            </td>
                            <td className="px-4 py-3.5 font-mono-tabular text-xs text-slate-700" dir="ltr">
                              {c.clientPhone || '—'}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-600">
                              {c.governorate}
                              {c.area ? ` · ${c.area}` : ''}
                            </td>
                            <td className="px-4 py-3.5 text-xs">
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
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {section === 'geography' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                التغطية الجغرافية لفريقك
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                توزع الزيارات الميدانية وإحداثيات GPS للمندوبين التابعين لك
              </p>
            </div>

            {governorateBreakdown.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
                لا توجد بيانات جغرافية مسجلة حتى الآن.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {governorateBreakdown.map((item) => {
                  const gpsPct = Math.round((item.gpsCount / item.count) * 100);
                  return (
                    <div
                      key={item.governorate}
                      className="rounded-2xl border border-slate-200 bg-white p-5"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-base font-bold text-slate-900">
                          {item.governorate}
                        </h3>
                        <span className="font-mono-tabular text-sm font-bold text-teal-800">
                          {item.count} زيارة
                        </span>
                      </div>
                      <div className="mt-3 space-y-1.5 text-xs text-slate-600 tabular-nums">
                        <div className="flex justify-between">
                          <span>توثيق GPS</span>
                          <span className="font-mono-tabular font-semibold text-slate-800">
                            {item.gpsCount} / {item.count} ({gpsPct}%)
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>فواتير ل.س</span>
                          <span className="font-mono-tabular font-semibold text-slate-800">
                            {item.totalSyp.toLocaleString('en-US')} ل.س
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>فواتير دولار</span>
                          <span className="font-mono-tabular font-semibold text-emerald-700">
                            ${item.totalUsd.toLocaleString('en-US')}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-display text-base font-bold text-slate-900">
                  أحدث الإحداثيات الملتقطة
                </h2>
              </div>
              <div className="divide-y divide-slate-100">
                {reports.filter((r) => r.hasGps).length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">
                    لم يتم التقاط إحداثيات GPS في تقارير فريقك بعد.
                  </p>
                ) : (
                  reports
                    .filter((r) => r.hasGps)
                    .slice(0, 20)
                    .map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                      >
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {r.reportCategory === 'personal_stop'
                              ? `توقف لأسباب خاصة (${r.repName})`
                              : r.clientName}
                          </p>
                          <p className="text-xs text-slate-500">
                            {r.repName} · {r.governorate}
                            {r.area ? ` · ${r.area}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono-tabular text-xs text-slate-700" dir="ltr">
                            {r.gpsLat.toFixed(5)}, {r.gpsLng.toFixed(5)}
                          </span>
                          <a
                            href={`https://maps.google.com/?q=${r.gpsLat},${r.gpsLng}`}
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
                قائمة المندوبين المعينين لك من قبل مدير النظام لمتابعة عملائهم وتقاريرهم
              </p>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {repsList.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-600">
                  لم يقم مدير النظام بربط مندوبين بحسابك بعد.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {repsList.map((member) => {
                    const memberReports = reports.filter((r) => r.repId === member.uid).length;
                    const memberClients = clients.filter((c) => c.repId === member.uid).length;
                    return (
                      <div
                        key={member.uid}
                        className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-6"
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
                            {memberReports} تقرير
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

      {/* Interactive KPI List Modal (التقارير المطابقة / بانتظار المراجعة) */}
      {kpiModalMode && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
          onClick={() => setKpiModalMode(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {kpiModalMode === 'pending'
                    ? `التقارير بانتظار المراجعة (${kpiModalReports.length})`
                    : `التقارير المطابقة (${kpiModalReports.length})`}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  اضغط على أي تقرير لفتح كافة التفاصيل والمرفقات الصوتية والصور
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKpiModalMode(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق القائمة"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {kpiModalReports.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  لا توجد تقارير في هذه القائمة حالياً.
                </div>
              ) : (
                kpiModalReports.map((report) => {
                  const amount = report.invoiceAmount ?? report.orderValueSyp ?? 0;
                  const currency = report.invoiceCurrency || 'SYP';
                  const isPersonalStop = report.reportCategory === 'personal_stop';
                  return (
                    <button
                      key={report.id}
                      type="button"
                      onClick={() => {
                        setKpiModalMode(null);
                        setSelectedReport(report);
                      }}
                      className="flex w-full items-center justify-between gap-4 px-6 py-4 text-right transition-colors hover:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {isPersonalStop ? 'توقف لأسباب خاصة' : report.clientName}
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              report.reviewStatus === 'approved'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {REVIEW_STATUS_LABELS[report.reviewStatus]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          <span>المندوب: {report.repName}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{report.governorate}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono-tabular">
                            {new Date(report.visitedAtIso).toLocaleString('ar-SY')}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {amount > 0 && (
                          <span
                            className="font-mono-tabular text-xs font-bold text-teal-800"
                            dir="ltr"
                          >
                            {amount.toLocaleString('en-US')} {CURRENCY_SHORT_LABELS[currency]}
                          </span>
                        )}
                        <ChevronLeft className="h-4 w-4 text-slate-400" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <ReportDetailDrawer
        report={selectedReport}
        userRole={user.role}
        onClose={() => setSelectedReport(null)}
        onUpdated={() => {
          setSelectedReport(null);
          loadData();
        }}
      />
    </div>
  );
};
