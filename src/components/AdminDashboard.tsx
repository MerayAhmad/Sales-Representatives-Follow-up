import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  LayoutGrid,
  Link2,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { fetchAdminUsers, updateAdminProfile, updateAdminUser } from '../lib/api';
import { cacheUserProfile } from '../lib/offlineDb';
import { exportReportsToCsv, exportReportsToJson, fetchReports } from '../lib/syncService';
import { ReportDetailDrawer } from './ReportDetailDrawer';
import {
  CLIENT_TYPE_LABELS,
  REVIEW_STATUS_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  SYRIAN_GOVERNORATES,
  VISIT_PURPOSE_LABELS,
  type UserProfile,
  type VisitReport,
} from '../types/field';

interface AdminDashboardProps {
  user: UserProfile;
  isOnline: boolean;
  onProfileUpdated: (updated: UserProfile) => void;
}

type AdminSection = 'requests' | 'linking' | 'accounts' | 'reports' | 'profile';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  isOnline,
  onProfileUpdated,
}) => {
  const [section, setSection] = useState<AdminSection>('requests');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [reports, setReports] = useState<VisitReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingSupervisorChoice, setPendingSupervisorChoice] = useState<Record<string, string>>({});
  const [selectedReport, setSelectedReport] = useState<VisitReport | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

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
      const [uList, rList] = await Promise.all([fetchAdminUsers(), fetchReports('role')]);
      setUsers(uList);
      setReports(rList);
    } finally {
      setLoading(false);
    }
  }, [isOnline]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const pendingUsers = useMemo(
    () => users.filter((u) => u.status === 'pending'),
    [users]
  );
  const activeSupervisors = useMemo(
    () => users.filter((u) => u.role === 'supervisor' && u.status === 'active'),
    [users]
  );
  const allReps = useMemo(() => users.filter((u) => u.role === 'rep'), [users]);

  const handleApprovePending = async (target: UserProfile) => {
    const chosenSup =
      target.role === 'rep' ? pendingSupervisorChoice[target.id] || null : null;
    await updateAdminUser(target.id, {
      status: 'active',
      supervisorId: chosenSup,
    });
    setFeedbackMsg(
      `تم تفعيل حساب ${target.fullName} وإرسال إشعار الموافقة إليه بنجاح.`
    );
    await loadAll();
  };

  const handleRejectPending = async (target: UserProfile) => {
    await updateAdminUser(target.id, { status: 'rejected' });
    setFeedbackMsg(`تم رفض طلب ${target.fullName}.`);
    await loadAll();
  };

  const handleLinkSupervisor = async (repId: string, supervisorId: string | null) => {
    await updateAdminUser(repId, { supervisorId });
    setFeedbackMsg('تم تحديث ربط المندوب بالمشرف المسؤول بنجاح.');
    await loadAll();
  };

  const handleToggleAccountStatus = async (target: UserProfile) => {
    const nextStatus = target.status === 'active' ? 'suspended' : 'active';
    await updateAdminUser(target.id, { status: nextStatus });
    setFeedbackMsg(
      nextStatus === 'active'
        ? `تم تفعيل حساب ${target.fullName}.`
        : `تم إيقاف حساب ${target.fullName} مؤقتاً.`
    );
    await loadAll();
  };

  const handleChangeGovernorate = async (targetId: string, governorate: string) => {
    await updateAdminUser(targetId, { governorate });
    await loadAll();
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
              <span>ربط المندوبين بالمشرفين</span>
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
        </div>
      </aside>

      <main className="min-w-0 flex-1 space-y-6">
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
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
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
            <p className="text-xs text-slate-500">المندوبون المفعّلون</p>
            <p className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
              {allReps.filter((r) => r.status === 'active').length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">إجمالي تقارير الشركة</p>
            <p className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
              {reports.length}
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
                مراجعة طلبات المندوبين ومشرفي المندوبين وتعيين المشرف المسؤول عند القبول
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
                  عند قيام أي مندوب أو مشرف بإنشاء حساب جديد سيظهر طلبه هنا للموافقة.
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
                      )}

                      <button
                        type="button"
                        onClick={() => handleApprovePending(reqUser)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        <Check className="h-4 w-4" />
                        <span>موافقة وتفعيل الحساب</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRejectPending(reqUser)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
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

        {/* 2. Supervisor-Rep Linking */}
        {section === 'linking' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                ربط المندوبين بمشرفيهم المسؤولين
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                كل مشرف يرى فقط المندوبين المربوطين به وتصله تقاريرهم الميدانية حصراً
              </p>
            </div>

            {activeSupervisors.length === 0 ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
                لا يوجد مشرفو مندوبين مفعّلون بعد. قم بالموافقة على حساب مشرف من تبويب «طلبات التفعيل» أولاً لتتمكن من ربط المندوبين به.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {activeSupervisors.map((sup) => {
                  const assignedReps = allReps.filter(
                    (r) => r.supervisorId === sup.id && r.status === 'active'
                  );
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
                            @{sup.username} · {sup.governorate}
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
                          <ul className="space-y-1.5 text-xs text-slate-700">
                            {assignedReps.map((r) => (
                              <li key={r.id} className="flex items-center justify-between">
                                <span>{r.fullName}</span>
                                <span className="text-slate-400">{r.governorate}</span>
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

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-display text-base font-bold text-slate-900">
                  جدول تعيين المشرف لكل مندوب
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
                          @{rep.username} · {rep.governorate} · {STATUS_LABELS[rep.status]}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="text-xs text-slate-500">المشرف:</label>
                        <select
                          value={rep.supervisorId || ''}
                          onChange={(e) =>
                            handleLinkSupervisor(rep.id, e.target.value || null)
                          }
                          className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
                        >
                          <option value="">غير مربوط بمشرف</option>
                          {activeSupervisors.map((sup) => (
                            <option key={sup.id} value={sup.id}>
                              {sup.fullName} ({sup.governorate})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. All Accounts */}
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
                      {acc.reportCount !== undefined && acc.role === 'rep' && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{acc.reportCount} تقرير</span>
                        </>
                      )}
                    </p>
                  </div>

                  {acc.role !== 'admin' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={acc.governorate}
                        onChange={(e) => handleChangeGovernorate(acc.id, e.target.value)}
                        className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
                      >
                        {SYRIAN_GOVERNORATES.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => handleToggleAccountStatus(acc)}
                        className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold ${
                          acc.status === 'active'
                            ? 'border-red-200 text-red-600 hover:bg-red-50'
                            : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                        }`}
                      >
                        {acc.status === 'active' ? 'إيقاف الحساب' : 'تفعيل الحساب'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. All Company Reports */}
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
                  <table className="w-full min-w-[820px] text-right text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">العميل</th>
                        <th className="px-4 py-3">المندوب</th>
                        <th className="px-4 py-3">المشرف المسؤول</th>
                        <th className="px-4 py-3">الهدف</th>
                        <th className="px-4 py-3 text-left">الطلبية (ل.س)</th>
                        <th className="px-4 py-3">الحالة</th>
                        <th className="px-4 py-3">التاريخ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reports.map((r) => (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedReport(r)}
                          className="cursor-pointer transition-colors hover:bg-slate-50"
                        >
                          <td className="px-4 py-3.5">
                            <p className="font-semibold text-slate-900">{r.clientName}</p>
                            <p className="text-xs text-slate-500">
                              {r.governorate} · {CLIENT_TYPE_LABELS[r.clientType]}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-xs font-medium text-slate-800">
                            {r.repName}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600">
                            {r.supervisorName || 'غير مربوط'}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-700">
                            {VISIT_PURPOSE_LABELS[r.visitPurpose]}
                          </td>
                          <td
                            className="px-4 py-3.5 text-left font-mono-tabular text-xs font-semibold text-slate-900"
                            dir="ltr"
                          >
                            {r.orderValueSyp > 0
                              ? r.orderValueSyp.toLocaleString('en-US')
                              : '—'}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-semibold text-slate-700">
                            {REVIEW_STATUS_LABELS[r.reviewStatus]}
                          </td>
                          <td className="px-4 py-3.5 font-mono-tabular text-xs text-slate-500">
                            {new Date(r.visitedAtIso).toLocaleDateString('ar-SY')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5. System Admin Own Account Settings */}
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
        onClose={() => setSelectedReport(null)}
        onUpdated={() => {
          setSelectedReport(null);
          loadAll();
        }}
      />
    </div>
  );
};
