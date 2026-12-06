import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  Download,
  FileSpreadsheet,
  LayoutGrid,
  Link2,
  MapPin,
  Mic,
  PauseCircle,
  Search,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { fetchAdminUsers, fetchClients, updateAdminProfile, updateAdminUser } from '../lib/api';
import { cacheUserProfile } from '../lib/offlineDb';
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
  ROLE_LABELS,
  STATUS_LABELS,
  SYRIAN_GOVERNORATES,
  type ClientRecord,
  type UserProfile,
  type VisitReport,
} from '../types/field';

interface AdminDashboardProps {
  user: UserProfile;
  isOnline: boolean;
  refreshTick?: number;
  onProfileUpdated: (updated: UserProfile) => void;
}

type AdminSection = 'requests' | 'linking' | 'clients' | 'accounts' | 'reports' | 'profile';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  isOnline,
  refreshTick = 0,
  onProfileUpdated,
}) => {
  const [section, setSection] = useState<AdminSection>('requests');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [reports, setReports] = useState<VisitReport[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingSupervisorChoice, setPendingSupervisorChoice] = useState<Record<string, string>>({});
  const [pendingAccountantChoice, setPendingAccountantChoice] = useState<Record<string, string>>({});
  const [selectedReport, setSelectedReport] = useState<VisitReport | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Admin Clients filter state
  const [clientSearch, setClientSearch] = useState('');
  const [clientSupFilter, setClientSupFilter] = useState('all');
  const [clientRepFilter, setClientRepFilter] = useState('all');
  const [clientTypeFilter, setClientTypeFilter] = useState('all');
  const [clientGovFilter, setClientGovFilter] = useState('all');
  const [expandedRepIds, setExpandedRepIds] = useState<Record<string, boolean>>({});

  // Admin own profile edit form state
  const [adminForm, setAdminForm] = useState({
    fullName: user.fullName,
    username: user.username,
    phone: user.phone || '',
    email: user.email || '',
    governorate: user.governorate || SYRIAN_GOVERNORATES[0],
    territory: user.territory || '',
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    setAdminForm((prev) => ({
      ...prev,
      fullName: user.fullName,
      username: user.username,
      phone: user.phone || '',
      email: user.email || '',
      governorate: user.governorate || SYRIAN_GOVERNORATES[0],
      territory: user.territory || '',
    }));
  }, [user]);

  const loadAll = useCallback(async () => {
    if (!isOnline) return;
    setLoading(true);
    try {
      const [uList, rList, cList] = await Promise.all([
        fetchAdminUsers(),
        fetchReports('role'),
        fetchClients('role'),
      ]);
      setUsers(uList);
      setReports(rList);
      setClients(cList);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تحميل بيانات النظام.');
    } finally {
      setLoading(false);
    }
  }, [isOnline]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const pendingUsers = useMemo(
    () => users.filter((u) => u.status === 'pending'),
    [users]
  );
  const activeSupervisors = useMemo(
    () => users.filter((u) => u.role === 'supervisor' && u.status === 'active'),
    [users]
  );
  const allSupervisors = useMemo(
    () => users.filter((u) => u.role === 'supervisor'),
    [users]
  );
  const activeAccountants = useMemo(
    () => users.filter((u) => u.role === 'accountant' && u.status === 'active'),
    [users]
  );
  const allAccountants = useMemo(
    () => users.filter((u) => u.role === 'accountant'),
    [users]
  );
  const allReps = useMemo(() => users.filter((u) => u.role === 'rep'), [users]);

  const userNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) map.set(u.id, u.fullName);
    return map;
  }, [users]);

  const repsForClientFilter = useMemo(() => {
    if (clientSupFilter === 'all') return allReps;
    if (clientSupFilter === 'unassigned') return allReps.filter((r) => !r.supervisorId);
    return allReps.filter((r) => r.supervisorId === clientSupFilter);
  }, [allReps, clientSupFilter]);

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    return clients.filter((c) => {
      if (clientSupFilter !== 'all' && (c.supervisorId || 'unassigned') !== clientSupFilter) {
        return false;
      }
      if (clientRepFilter !== 'all' && c.repId !== clientRepFilter) return false;
      if (clientTypeFilter !== 'all' && c.clientType !== clientTypeFilter) return false;
      if (clientGovFilter !== 'all' && c.governorate !== clientGovFilter) return false;
      if (q) {
        const repLabel = c.repName || userNameById.get(c.repId) || '';
        const hay = `${c.clientName} ${c.clientPhone} ${repLabel} ${c.supervisorName || ''} ${c.governorate} ${c.area}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clients, clientSupFilter, clientRepFilter, clientTypeFilter, clientGovFilter, clientSearch, userNameById]);

  const groupedClientsByRep = useMemo(() => {
    const map = new Map<
      string,
      {
        repId: string;
        repName: string;
        supervisorName: string;
        accountantName: string;
        clients: ClientRecord[];
      }
    >();
    for (const c of filteredClients) {
      const repId = c.repId || 'unknown';
      const repName = c.repName || userNameById.get(repId) || 'مندوب غير محدد';
      const supervisorName = c.supervisorName || 'غير مربوط بمشرف';
      const accountantName = c.accountantName || 'غير مربوط بمحاسب';
      const existing = map.get(repId);
      if (existing) {
        existing.clients.push(c);
      } else {
        map.set(repId, {
          repId,
          repName,
          supervisorName,
          accountantName,
          clients: [c],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.repName.localeCompare(b.repName, 'ar'));
  }, [filteredClients, userNameById]);

  const toggleRepGroup = (repId: string) => {
    setExpandedRepIds((prev) => ({ ...prev, [repId]: !prev[repId] }));
  };

  const setAllRepGroupsExpanded = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    for (const grp of groupedClientsByRep) {
      next[grp.repId] = expand;
    }
    setExpandedRepIds(next);
  };

  const handleApprovePending = async (target: UserProfile) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(target.id);
    try {
      const chosenSup =
        target.role === 'rep' ? pendingSupervisorChoice[target.id] || null : null;
      const chosenAcc =
        target.role === 'rep' ? pendingAccountantChoice[target.id] || null : null;
      await updateAdminUser(target.id, {
        status: 'active',
        supervisorId: chosenSup,
        accountantId: chosenAcc,
      });
      setFeedbackMsg(
        `تم تفعيل حساب ${target.fullName} وإرسال إشعار الموافقة إليه بنجاح.`
      );
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تفعيل الحساب.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRejectPending = async (target: UserProfile) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(target.id);
    try {
      await updateAdminUser(target.id, { status: 'rejected' });
      setFeedbackMsg(`تم رفض طلب ${target.fullName}.`);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر رفض الطلب.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleLinkSupervisor = async (repId: string, supervisorId: string | null) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(repId);
    try {
      await updateAdminUser(repId, { supervisorId });
      setFeedbackMsg('تم تحديث ربط المندوب بالمشرف المسؤول بنجاح.');
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تحديث ربط المندوب.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleLinkAccountant = async (repId: string, accountantId: string | null) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(repId);
    try {
      await updateAdminUser(repId, { accountantId });
      setFeedbackMsg('تم تحديث ربط المندوب بالمحاسب المسؤول بنجاح.');
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تحديث ربط المحاسب.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleAccountStatus = async (target: UserProfile) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(target.id);
    try {
      const nextStatus = target.status === 'active' ? 'suspended' : 'active';
      await updateAdminUser(target.id, { status: nextStatus });
      setFeedbackMsg(
        nextStatus === 'active'
          ? `تم تفعيل حساب ${target.fullName}.`
          : `تم إيقاف حساب ${target.fullName} مؤقتاً.`
      );
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تحديث حالة الحساب.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleChangeGovernorate = async (targetId: string, governorate: string) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(targetId);
    try {
      await updateAdminUser(targetId, { governorate });
      setFeedbackMsg('تم تحديث المحافظة بنجاح.');
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تحديث المحافظة.');
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
      {/* Admin Sidebar */}
      <aside className="w-full shrink-0 lg:w-64">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="px-3 pb-2 pt-1 text-xs font-semibold text-slate-500">
            إدارة النظام المركزية
          </p>
          <nav className="flex flex-row gap-1 overflow-x-auto lg:flex-col">
            <button
              type="button"
              onClick={() => setSection('requests')}
              className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'requests'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 shrink-0" />
                <span>طلبات التفعيل</span>
              </span>
              <span className="font-mono-tabular text-xs font-bold">
                {pendingUsers.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSection('linking')}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'linking'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Link2 className="h-4 w-4 shrink-0" />
              <span>المشرفون والمحاسبون</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('clients')}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'clients'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Building2 className="h-4 w-4 shrink-0" />
              <span>جميع العملاء ({clients.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('accounts')}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'accounts'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              <span>جميع الحسابات ({users.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('reports')}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'reports'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <LayoutGrid className="h-4 w-4 shrink-0" />
              <span>كل التقارير ({reports.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setProfileError(null);
                setSection('profile');
              }}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === 'profile'
                  ? 'bg-teal-700 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span>حسابي وإعداداتي</span>
            </button>
          </nav>

          {section === 'reports' && (
            <div className="mt-4 hidden border-t border-slate-100 pt-4 lg:block space-y-2 px-1">
              <button
                type="button"
                disabled={reports.length === 0}
                onClick={() => exportReportsToCsv(reports)}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>تصدير CSV لـ Excel</span>
              </button>
              <button
                type="button"
                disabled={reports.length === 0}
                onClick={() => exportReportsToJson(reports)}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
                <span>تصدير JSON</span>
              </button>
            </div>
          )}

          {section === 'clients' && (
            <div className="mt-4 hidden border-t border-slate-100 pt-4 lg:block px-1">
              <button
                type="button"
                disabled={filteredClients.length === 0}
                onClick={() => exportClientsToCsv(filteredClients, 'akbaytara_all_clients')}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>تصدير العملاء CSV</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 space-y-6">
        {actionError && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-red-700 hover:text-red-900"
            >
              إغلاق
            </button>
          </div>
        )}

        {feedbackMsg && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs font-medium text-teal-900">
            <span>{feedbackMsg}</span>
            <button
              type="button"
              onClick={() => setFeedbackMsg(null)}
              className="text-teal-700 hover:text-teal-900"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">طلبات بانتظار الموافقة</p>
            <p className="mt-2 font-mono-tabular text-2xl font-bold text-amber-700">
              {pendingUsers.length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">المشرفون المفعّلون</p>
            <p className="mt-2 font-mono-tabular text-2xl font-bold text-teal-800">
              {activeSupervisors.length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">المحاسبون المفعّلون</p>
            <p className="mt-2 font-mono-tabular text-2xl font-bold text-teal-800">
              {activeAccountants.length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">المندوبون المفعّلون</p>
            <p className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
              {allReps.filter((r) => r.status === 'active').length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">إجمالي عملاء الشركة</p>
            <p className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
              {clients.length}
            </p>
          </div>
        </div>

        {/* 1. Pending Account Approvals */}
        {section === 'requests' && (
          <div className="space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                طلبات إنشاء وتفعيل الحسابات
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                مراجعة طلبات المندوبين ومشرفي المندوبين والمحاسبين وتعيين المشرف والمحاسب المسؤول عند القبول
              </p>
            </div>

            {loading ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                جاري تحميل الطلبات...
              </div>
            ) : pendingUsers.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
                <ShieldCheck className="mx-auto h-10 w-10 text-teal-700" />
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  لا توجد طلبات معلقة حالياً
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  عند قيام أي مندوب أو مشرف أو محاسب بإنشاء حساب جديد سيظهر طلبه هنا للموافقة.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {pendingUsers.map((reqUser) => (
                  <div key={reqUser.id} className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {reqUser.fullName}
                        </h3>
                        <p className="mt-1 text-xs text-slate-600">
                          <span className="font-semibold text-teal-800">
                            {ROLE_LABELS[reqUser.role]}
                          </span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono-tabular" dir="ltr">
                            @{reqUser.username}
                          </span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{reqUser.governorate}</span>
                          {reqUser.territory && (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span>{reqUser.territory}</span>
                            </>
                          )}
                        </p>
                        {(reqUser.phone || reqUser.email) && (
                          <p className="mt-1 text-xs text-slate-500">
                            {reqUser.phone && (
                              <span className="font-mono-tabular" dir="ltr">
                                {reqUser.phone}
                              </span>
                            )}
                            {reqUser.phone && reqUser.email && (
                              <span className="mx-1.5" aria-hidden="true">·</span>
                            )}
                            {reqUser.email && <span>{reqUser.email}</span>}
                          </p>
                        )}
                      </div>

                      <span className="font-mono-tabular text-xs text-slate-400">
                        {reqUser.createdAt
                          ? new Date(reqUser.createdAt).toLocaleString('ar-SY')
                          : ''}
                      </span>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      {reqUser.role === 'rep' && (
                        <>
                          <select
                            value={pendingSupervisorChoice[reqUser.id] || ''}
                            onChange={(e) =>
                              setPendingSupervisorChoice((prev) => ({
                                ...prev,
                                [reqUser.id]: e.target.value,
                              }))
                            }
                            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
                          >
                            <option value="">تعيين المشرف المسؤول (اختياري الآن)</option>
                            {activeSupervisors.map((sup) => (
                              <option key={sup.id} value={sup.id}>
                                {sup.fullName} ({sup.governorate})
                              </option>
                            ))}
                          </select>

                          <select
                            value={pendingAccountantChoice[reqUser.id] || ''}
                            onChange={(e) =>
                              setPendingAccountantChoice((prev) => ({
                                ...prev,
                                [reqUser.id]: e.target.value,
                              }))
                            }
                            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
                          >
                            <option value="">تعيين المحاسب المسؤول (اختياري الآن)</option>
                            {activeAccountants.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.fullName} ({acc.governorate})
                              </option>
                            ))}
                          </select>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={busyUserId === reqUser.id}
                        onClick={() => handleApprovePending(reqUser)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                      >
                        <Check className="h-4 w-4" />
                        <span>
                          {busyUserId === reqUser.id ? 'جاري التفعيل...' : 'موافقة وتفعيل الحساب'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={busyUserId === reqUser.id}
                        onClick={() => handleRejectPending(reqUser)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
                      >
                        <X className="h-4 w-4" />
                        <span>رفض الطلب</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 2. Supervisors, Accountants & Assigned Reps Hierarchy */}
        {section === 'linking' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                المشرفون والمحاسبون والمندوبون المرتبطون بهم
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                كل مندوب يرتبط بمشرف مندوبين واحد ومحاسب واحد كحد أقصى، ويمكن لكل مشرف أو محاسب متابعة أكثر من مندوب
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="font-display text-sm font-bold text-slate-800">مشرفو المندوبين</h2>
              {allSupervisors.length === 0 ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
                  لا يوجد مشرفو مندوبين مسجلون بعد.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {allSupervisors.map((sup) => {
                    const assignedReps = allReps.filter((r) => r.supervisorId === sup.id);
                    return (
                      <div
                        key={sup.id}
                        className="rounded-2xl border border-slate-200 bg-white p-5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-display text-base font-bold text-slate-900">
                              {sup.fullName}
                            </h3>
                            <p className="text-xs text-slate-500">
                              @{sup.username} · {sup.governorate} · {STATUS_LABELS[sup.status]}
                            </p>
                          </div>
                          <span className="font-mono-tabular text-xs font-bold text-teal-800">
                            {assignedReps.length} مندوب
                          </span>
                        </div>

                        <div className="mt-4 border-t border-slate-100 pt-3">
                          {assignedReps.length === 0 ? (
                            <p className="text-xs text-slate-400">لم يُربط به مندوبون بعد.</p>
                          ) : (
                            <ul className="space-y-2 text-xs text-slate-700">
                              {assignedReps.map((r) => (
                                <li key={r.id} className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-slate-800">
                                    {r.fullName} ({r.governorate})
                                  </span>
                                  <span className="font-mono-tabular text-slate-500 shrink-0">
                                    {r.clientCount || 0} عميل · {r.reportCount || 0} تقرير
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h2 className="font-display text-sm font-bold text-slate-800">المحاسبون</h2>
              {allAccountants.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
                  لا يوجد محاسبون مسجلون في النظام بعد.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {allAccountants.map((acc) => {
                    const assignedReps = allReps.filter((r) => r.accountantId === acc.id);
                    return (
                      <div
                        key={acc.id}
                        className="rounded-2xl border border-slate-200 bg-white p-5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-display text-base font-bold text-slate-900">
                              {acc.fullName}
                            </h3>
                            <p className="text-xs text-slate-500">
                              @{acc.username} · {acc.governorate} · {STATUS_LABELS[acc.status]}
                            </p>
                          </div>
                          <span className="font-mono-tabular text-xs font-bold text-teal-800">
                            {assignedReps.length} مندوب
                          </span>
                        </div>

                        <div className="mt-4 border-t border-slate-100 pt-3">
                          {assignedReps.length === 0 ? (
                            <p className="text-xs text-slate-400">لم يُربط به مندوبون بعد.</p>
                          ) : (
                            <ul className="space-y-2 text-xs text-slate-700">
                              {assignedReps.map((r) => (
                                <li key={r.id} className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-slate-800">
                                    {r.fullName} ({r.governorate})
                                  </span>
                                  <span className="font-mono-tabular text-slate-500 shrink-0">
                                    {r.clientCount || 0} عميل · {r.reportCount || 0} تقرير
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-display text-base font-bold text-slate-900">
                  جدول تعيين المشرف والمحاسب لكل مندوب
                </h2>
              </div>
              {allReps.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  لا يوجد مندوبون مسجلون بعد.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {allReps.map((rep) => (
                    <div
                      key={rep.id}
                      className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">{rep.fullName}</p>
                        <p className="text-xs text-slate-500">
                          @{rep.username} · {rep.governorate} · {STATUS_LABELS[rep.status]} ·{' '}
                          <span className="font-mono-tabular">{rep.clientCount || 0} عميل</span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                          <label className="text-xs text-slate-500">المشرف:</label>
                          <select
                            disabled={busyUserId === rep.id}
                            value={rep.supervisorId || ''}
                            onChange={(e) =>
                              handleLinkSupervisor(rep.id, e.target.value || null)
                            }
                            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-teal-700 focus:outline-none disabled:opacity-60"
                          >
                            <option value="">غير مربوط بمشرف</option>
                            {activeSupervisors.map((sup) => (
                              <option key={sup.id} value={sup.id}>
                                {sup.fullName} ({sup.governorate})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <label className="text-xs text-slate-500">المحاسب:</label>
                          <select
                            disabled={busyUserId === rep.id}
                            value={rep.accountantId || ''}
                            onChange={(e) =>
                              handleLinkAccountant(rep.id, e.target.value || null)
                            }
                            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-teal-700 focus:outline-none disabled:opacity-60"
                          >
                            <option value="">غير مربوط بمحاسب</option>
                            {activeAccountants.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.fullName} ({acc.governorate})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. All Clients Across All Reps & Supervisors */}
        {section === 'clients' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  جميع عملاء المندوبين ({filteredClients.length})
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  رؤية شاملة لجميع العملاء المسجلين لدى كل مندوب والمشرف المسؤول عنهم
                </p>
              </div>
              <button
                type="button"
                disabled={filteredClients.length === 0}
                onClick={() => exportClientsToCsv(filteredClients, 'akbaytara_all_clients')}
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
                  placeholder="بحث بالاسم، الهاتف، المنطقة..."
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-3 text-sm focus:border-teal-700 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={clientSupFilter}
                onChange={(e) => {
                  const nextSup = e.target.value;
                  setClientSupFilter(nextSup);
                  if (clientRepFilter !== 'all') {
                    const selectedRep = allReps.find((r) => r.id === clientRepFilter);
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
                <option value="all">كل المشرفين</option>
                {allSupervisors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
                <option value="unassigned">مندوبون غير مربوطين بمشرف</option>
              </select>

              <select
                value={clientRepFilter}
                onChange={(e) => setClientRepFilter(e.target.value)}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                <option value="all">كل المندوبين</option>
                {repsForClientFilter.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fullName}
                  </option>
                ))}
              </select>

              <select
                value={clientTypeFilter}
                onChange={(e) => setClientTypeFilter(e.target.value)}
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

            {groupedClientsByRep.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  مصنّف حسب المندوبين ({groupedClientsByRep.length} مندوب · {filteredClients.length} عميل) — اضغط على اسم المندوب لفتح أو طي عملائه
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAllRepGroupsExpanded(true)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    فتح الكل
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllRepGroupsExpanded(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    طي الكل
                  </button>
                </div>
              </div>
            )}

            {groupedClientsByRep.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                لا يوجد عملاء مطابقون للتصفية الحالية.
              </div>
            ) : (
              <div className="space-y-3">
                {groupedClientsByRep.map((group) => {
                  const isAutoExpanded =
                    Boolean(clientSearch.trim()) || clientRepFilter !== 'all';
                  const isOpen = isAutoExpanded || Boolean(expandedRepIds[group.repId]);

                  return (
                    <div
                      key={group.repId}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => toggleRepGroup(group.repId)}
                        className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-3.5 text-right transition-colors hover:bg-slate-50"
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700 shrink-0">
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronLeft className="h-4 w-4" />
                            )}
                          </span>
                          <div>
                            <p className="text-sm font-bold text-slate-900">
                              المندوب: {group.repName}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              المشرف المسؤول: {group.supervisorName} · المحاسب المسؤول: {group.accountantName}
                            </p>
                          </div>
                        </div>

                        <span className="font-mono-tabular rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800 whitespace-nowrap shrink-0">
                          {group.clients.length} عميل
                        </span>
                      </button>

                      {isOpen && (
                        <div className="border-t border-slate-200">
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[780px] text-right text-sm">
                              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                                <tr>
                                  <th className="px-4 py-3">اسم العميل والمندوب</th>
                                  <th className="px-4 py-3">النوع</th>
                                  <th className="px-4 py-3">الهاتف</th>
                                  <th className="px-4 py-3">المحافظة والمنطقة</th>
                                  <th className="px-4 py-3">المشرف المسؤول</th>
                                  <th className="px-4 py-3">GPS</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {group.clients.map((c) => {
                                  const repLabel =
                                    c.repName || userNameById.get(c.repId) || group.repName;
                                  return (
                                    <tr key={c.id} className="hover:bg-slate-50">
                                      <td className="px-4 py-3.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-semibold text-slate-900">
                                            {c.clientName}
                                          </span>
                                          <span className="rounded-lg bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800">
                                            المندوب: {repLabel}
                                          </span>
                                        </div>
                                      </td>
                                      <td className="px-4 py-3.5 text-xs font-medium text-slate-700">
                                        {CLIENT_TYPE_LABELS[c.clientType] || c.clientType}
                                      </td>
                                      <td
                                        className="px-4 py-3.5 font-mono-tabular text-xs text-slate-700"
                                        dir="ltr"
                                      >
                                        {c.clientPhone || '—'}
                                      </td>
                                      <td className="px-4 py-3.5 text-xs text-slate-600">
                                        {c.governorate}
                                        {c.area ? ` · ${c.area}` : ''}
                                      </td>
                                      <td className="px-4 py-3.5 text-xs text-slate-600">
                                        {c.supervisorName || 'غير مربوط'}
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
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 4. All Accounts */}
        {section === 'accounts' && (
          <div className="space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                إدارة جميع حسابات النظام
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                تعديل المحافظة، تفعيل أو إيقاف الحسابات، ومراجعة نشاط المندوبين والمشرفين
              </p>
            </div>

            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {users.map((acc) => (
                <div
                  key={acc.id}
                  className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-6"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">{acc.fullName}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700">
                        {ROLE_LABELS[acc.role]}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-mono-tabular" dir="ltr">
                        @{acc.username}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{STATUS_LABELS[acc.status]}</span>
                      {acc.supervisorName && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>المشرف: {acc.supervisorName}</span>
                        </>
                      )}
                      {acc.accountantName && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>المحاسب: {acc.accountantName}</span>
                        </>
                      )}
                      {acc.role === 'rep' && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{acc.clientCount || 0} عميل</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{acc.reportCount || 0} تقرير</span>
                        </>
                      )}
                    </p>
                  </div>

                  {acc.role !== 'admin' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        disabled={busyUserId === acc.id}
                        value={acc.governorate}
                        onChange={(e) => handleChangeGovernorate(acc.id, e.target.value)}
                        className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 disabled:opacity-60"
                      >
                        {SYRIAN_GOVERNORATES.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={busyUserId === acc.id}
                        onClick={() => handleToggleAccountStatus(acc)}
                        className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold disabled:opacity-60 ${
                          acc.status === 'active'
                            ? 'border-red-200 text-red-600 hover:bg-red-50'
                            : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                        }`}
                      >
                        {busyUserId === acc.id
                          ? 'جاري التحديث...'
                          : acc.status === 'active'
                          ? 'إيقاف الحساب'
                          : 'تفعيل الحساب'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. All Company Reports */}
        {section === 'reports' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  كافة تقارير الزيارات الميدانية
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  عرض شامل لجميع التقارير المرسلة عبر كافة المشرفين والمندوبين
                </p>
              </div>
              <button
                type="button"
                disabled={reports.length === 0}
                onClick={() => exportReportsToCsv(reports)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 lg:hidden"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>تصدير CSV</span>
              </button>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {reports.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500">
                  لا توجد تقارير مرسلة بعد.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-right text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">العميل</th>
                        <th className="px-4 py-3">المندوب</th>
                        <th className="px-4 py-3">المشرف المسؤول</th>
                        <th className="px-4 py-3">الحركة المالية</th>
                        <th className="px-4 py-3">المرفقات</th>
                        <th className="px-4 py-3 text-left">قيمة الفاتورة</th>
                        <th className="px-4 py-3">الحالة</th>
                        <th className="px-4 py-3">التاريخ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reports.map((r) => {
                        const amount = r.invoiceAmount ?? r.orderValueSyp ?? 0;
                        const currency = r.invoiceCurrency || 'SYP';
                        const isPersonalStop = r.reportCategory === 'personal_stop';
                        return (
                          <tr
                            key={r.id}
                            onClick={() => setSelectedReport(r)}
                            className="cursor-pointer transition-colors hover:bg-slate-50"
                          >
                            <td className="px-4 py-3.5">
                              <p className="font-semibold text-slate-900">
                                {isPersonalStop ? 'توقف لأسباب خاصة' : r.clientName}
                              </p>
                              <p className="text-xs text-slate-500">
                                {isPersonalStop
                                  ? r.governorate
                                  : `${CLIENT_TYPE_LABELS[r.clientType] || r.clientType} · ${r.governorate}`}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-xs font-medium text-slate-800">
                              {r.repName}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-600">
                              <span>{r.supervisorName || 'غير مربوط'}</span>
                              {r.accountantName && (
                                <span className="mt-0.5 block text-[11px] text-slate-400">
                                  المحاسب: {r.accountantName}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-700">
                              {isPersonalStop ? (
                                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                                  <PauseCircle className="h-3.5 w-3.5" />
                                  <span>توقف لأسباب خاصة</span>
                                </span>
                              ) : r.visitOutcomeType === 'without_financial' ? (
                                <span>
                                  بدون حركة مالية
                                  {r.noFinancialReasons && r.noFinancialReasons.length > 0
                                    ? ` (${r.noFinancialReasons
                                        .map((rs) => NO_FINANCIAL_REASON_LABELS[rs] || rs)
                                        .join('، ')})`
                                    : ''}
                                </span>
                              ) : r.financialTypes && r.financialTypes.length > 0 ? (
                                r.financialTypes
                                  .map((ft) => FINANCIAL_TYPE_LABELS[ft] || ft)
                                  .join(' + ')
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-600">
                              <div className="flex items-center gap-2">
                                {r.hasVoiceNote && (
                                  <span className="inline-flex items-center gap-0.5 text-teal-700 font-medium">
                                    <Mic className="h-3.5 w-3.5" />
                                    <span>صوت</span>
                                  </span>
                                )}
                                {r.photoCount > 0 && <span>{r.photoCount} صور</span>}
                                {!r.hasVoiceNote && r.photoCount === 0 && <span>—</span>}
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
                            <td className="px-4 py-3.5 text-xs font-semibold text-slate-700">
                              {REVIEW_STATUS_LABELS[r.reviewStatus]}
                            </td>
                            <td className="px-4 py-3.5 font-mono-tabular text-xs text-slate-500">
                              {new Date(r.visitedAtIso).toLocaleDateString('ar-SY')}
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

        {/* 6. System Admin Own Account Settings */}
        {section === 'profile' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                معلومات حساب مدير النظام
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                تعديل الاسم، اسم المستخدم، بيانات التواصل، أو تغيير كلمة المرور الخاصة بحسابك
              </p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setProfileError(null);
                if (adminForm.newPassword && adminForm.newPassword !== adminForm.confirmPassword) {
                  setProfileError('كلمة المرور الجديدة وتأكيدها غير متطابقين.');
                  return;
                }
                setSavingProfile(true);
                try {
                  const updated = await updateAdminProfile({
                    fullName: adminForm.fullName,
                    username: adminForm.username,
                    phone: adminForm.phone,
                    email: adminForm.email,
                    governorate: adminForm.governorate,
                    territory: adminForm.territory,
                    currentPassword: adminForm.currentPassword || undefined,
                    newPassword: adminForm.newPassword || undefined,
                  });
                  await cacheUserProfile(updated);
                  onProfileUpdated(updated);
                  setAdminForm((prev) => ({
                    ...prev,
                    currentPassword: '',
                    newPassword: '',
                    confirmPassword: '',
                  }));
                  setFeedbackMsg('تم تحديث معلومات حساب مدير النظام بنجاح.');
                  await loadAll();
                } catch (err) {
                  setProfileError(
                    err instanceof Error ? err.message : 'تعذر حفظ تعديلات الحساب.'
                  );
                } finally {
                  setSavingProfile(false);
                }
              }}
              className="max-w-2xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    الاسم الكامل <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={adminForm.fullName}
                    onChange={(e) => setAdminForm({ ...adminForm, fullName: e.target.value })}
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    اسم المستخدم <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={adminForm.username}
                    onChange={(e) => setAdminForm({ ...adminForm, username: e.target.value })}
                    dir="ltr"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-right text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">المحافظة</label>
                  <select
                    value={adminForm.governorate}
                    onChange={(e) => setAdminForm({ ...adminForm, governorate: e.target.value })}
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                  >
                    {SYRIAN_GOVERNORATES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    المسمى / القسم الإداري
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={adminForm.territory}
                    onChange={(e) => setAdminForm({ ...adminForm, territory: e.target.value })}
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    رقم الهاتف (اختياري)
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={adminForm.phone}
                    onChange={(e) => setAdminForm({ ...adminForm, phone: e.target.value })}
                    dir="ltr"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-right text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    البريد الإلكتروني (اختياري)
                  </label>
                  <input
                    type="email"
                    maxLength={150}
                    value={adminForm.email}
                    onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
                    dir="ltr"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-right text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  تغيير كلمة المرور (اختياري)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  اترك الحقول التالية فارغة إذا كنت لا ترغب بتغيير كلمة المرور الحالية.
                </p>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      كلمة المرور الحالية
                    </label>
                    <input
                      type="password"
                      value={adminForm.currentPassword}
                      onChange={(e) =>
                        setAdminForm({ ...adminForm, currentPassword: e.target.value })
                      }
                      className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      كلمة المرور الجديدة
                    </label>
                    <input
                      type="password"
                      minLength={6}
                      maxLength={128}
                      value={adminForm.newPassword}
                      onChange={(e) => setAdminForm({ ...adminForm, newPassword: e.target.value })}
                      placeholder="٦ أحرف على الأقل"
                      className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      تأكيد كلمة المرور
                    </label>
                    <input
                      type="password"
                      minLength={6}
                      maxLength={128}
                      value={adminForm.confirmPassword}
                      onChange={(e) =>
                        setAdminForm({ ...adminForm, confirmPassword: e.target.value })
                      }
                      className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {profileError && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
                  {profileError}
                </p>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={!isOnline || savingProfile}
                  className="min-h-[46px] rounded-xl bg-teal-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {savingProfile ? 'جاري الحفظ...' : 'حفظ تعديلات الحساب'}
                </button>
              </div>
            </form>
          </div>
        )}
      </main>

      <ReportDetailDrawer
        report={selectedReport}
        userRole={user.role}
        onClose={() => setSelectedReport(null)}
        onUpdated={() => {
          setSelectedReport(null);
          loadAll();
        }}
      />
    </div>
  );
};
