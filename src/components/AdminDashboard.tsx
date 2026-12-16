import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Loader2,
  MapPin,
  Mic,
  Navigation,
  Pencil,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  deleteAdminUser,
  deleteClientRecord,
  downloadClientsExcelTemplate,
  fetchAdminUsers,
  fetchClients,
  importClientsExcel,
  linkUnlinkedClientsRep,
  updateAdminProfile,
  updateAdminUser,
  type ExcelImportResult,
} from '../lib/api';
import { cacheUserProfile } from '../lib/offlineDb';
import {
  deleteSyncedJourney,
  exportClientsToCsv,
  exportJourneysToCsv,
  fetchJourneys,
} from '../lib/syncService';
import { JourneyDetailDrawer } from './JourneyDetailDrawer';
import {
  ACTIVE_CLIENT_TYPE_OPTIONS,
  formatClientTypeLabel,
  REVIEW_STATUS_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  SYRIAN_GOVERNORATES,
  type ClientRecord,
  type ClientType,
  type JourneyReport,
  type ReviewStatus,
  type UserProfile,
} from '../types/field';

interface AdminDashboardProps {
  user: UserProfile;
  isOnline: boolean;
  refreshTick?: number;
  onProfileUpdated: (updated: UserProfile) => void;
}

type AdminSection = 'requests' | 'linking' | 'clients' | 'accounts' | 'reports' | 'profile';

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

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  isOnline,
  refreshTick = 0,
  onProfileUpdated,
}) => {
  const [section, setSection] = useState<AdminSection>('requests');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [journeys, setJourneys] = useState<JourneyReport[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingSupervisorChoice, setPendingSupervisorChoice] = useState<Record<string, string>>({});
  const [pendingAccountantChoice, setPendingAccountantChoice] = useState<Record<string, string>>({});
  const [selectedJourney, setSelectedJourney] = useState<JourneyReport | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Excel template & import state
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const [defaultImportPassword, setDefaultImportPassword] = useState('');
  const [importSummary, setImportSummary] = useState<ExcelImportResult | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  // Admin account full edit & delete state (#5, #8, #9)
  const [editingAccount, setEditingAccount] = useState<UserProfile | null>(null);
  const [editAccountForm, setEditAccountForm] = useState({
    fullName: '',
    username: '',
    role: 'rep' as UserProfile['role'],
    governorate: SYRIAN_GOVERNORATES[0],
    territory: '',
    phone: '',
    email: '',
    status: 'active' as UserProfile['status'],
    supervisorId: '',
    accountantId: '',
    newPassword: '',
  });
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountModalError, setAccountModalError] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [confirmDeleteClientId, setConfirmDeleteClientId] = useState<string | null>(null);
  const [confirmDeleteJourneyId, setConfirmDeleteJourneyId] = useState<string | null>(null);

  // Admin Clients filter state
  const [clientSearch, setClientSearch] = useState('');
  const [clientSupFilter, setClientSupFilter] = useState('all');
  const [clientRepFilter, setClientRepFilter] = useState('all');
  const [clientTypeFilter, setClientTypeFilter] = useState('all');
  const [clientGovFilter, setClientGovFilter] = useState('all');
  const [expandedRepIds, setExpandedRepIds] = useState<Record<string, boolean>>({});

  // Admin Journeys filter & 3-level hierarchy state (Supervisor -> Date -> Rep)
  const [journeySearch, setJourneySearch] = useState('');
  const [journeyStatusFilter, setJourneyStatusFilter] = useState<'all' | ReviewStatus>('all');
  const [journeyGovFilter, setJourneyGovFilter] = useState('all');
  const [expandedSupKeys, setExpandedSupKeys] = useState<Record<string, boolean>>({});
  const [expandedSupDateKeys, setExpandedSupDateKeys] = useState<Record<string, boolean>>({});
  const [expandedSupDateRepKeys, setExpandedSupDateRepKeys] = useState<Record<string, boolean>>({});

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
      const [uList, jList, cList] = await Promise.all([
        fetchAdminUsers(),
        fetchJourneys('role'),
        fetchClients('role'),
      ]);
      setUsers(uList);
      setJourneys(jList);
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

  const repById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of allReps) map.set(u.id, u);
    return map;
  }, [allReps]);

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
        const hay = `${c.accountCode || ''} ${c.clientName} ${c.clientPhone} ${repLabel} ${c.supervisorName || ''} ${c.governorate} ${c.area}`.toLowerCase();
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
        isUnlinkedRep: boolean;
        supervisorName: string;
        accountantName: string;
        totalDebtUsd: number;
        clients: ClientRecord[];
      }
    >();
    for (const c of filteredClients) {
      const hasRepAccount = Boolean(c.repId);
      const repKey = c.repId || (c.repName ? `unlinked::${c.repName}` : 'unknown');
      const repName = (hasRepAccount ? userNameById.get(c.repId) : '') || c.repName || 'مندوب غير محدد';
      const supervisorName = c.supervisorName || 'غير مربوط بمشرف';
      const accountantName = c.accountantName || 'غير مربوط بمحاسب';
      const debt = Number(c.debtBalanceUsd ?? 0);
      const existing = map.get(repKey);
      if (existing) {
        existing.clients.push(c);
        existing.totalDebtUsd += debt;
      } else {
        map.set(repKey, {
          repId: repKey,
          repName,
          isUnlinkedRep: !hasRepAccount,
          supervisorName,
          accountantName,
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
  }, [filteredClients, userNameById]);

  const filteredJourneys = useMemo(() => {
    const q = journeySearch.trim().toLowerCase();
    return journeys.filter((j) => {
      if (journeyStatusFilter !== 'all' && j.reviewStatus !== journeyStatusFilter) return false;
      if (journeyGovFilter !== 'all' && j.governorate !== journeyGovFilter) {
        if (!j.events.some((ev) => ev.governorate === journeyGovFilter)) return false;
      }
      if (q) {
        const eventsText = j.events
          .map((ev) => `${ev.clientName || ''} ${ev.clientAccountCode || ''}`)
          .join(' ');
        const hay = `${j.tripCode} ${j.repName} ${j.supervisorName || ''} ${j.accountantName || ''} ${j.governorate} ${eventsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [journeys, journeySearch, journeyStatusFilter, journeyGovFilter]);

  // 3-Level Nested Grouping: Supervisor -> Date (desc) -> Rep (with Accountant beside Rep)
  const groupedJourneysHierarchy = useMemo(() => {
    const supMap = new Map<
      string,
      {
        supKey: string;
        supName: string;
        totalJourneys: number;
        pendingCount: number;
        datesMap: Map<
          string,
          {
            dateKey: string;
            totalJourneys: number;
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
        >;
      }
    >();

    for (const j of filteredJourneys) {
      const repProfile = repById.get(j.repId);
      const supId = j.supervisorId || repProfile?.supervisorId || 'unassigned';
      const supName =
        j.supervisorName ||
        (supId !== 'unassigned' ? userNameById.get(supId) : '') ||
        repProfile?.supervisorName ||
        'بدون مشرف مسؤول';

      let supEntry = supMap.get(supId);
      if (!supEntry) {
        supEntry = {
          supKey: supId,
          supName,
          totalJourneys: 0,
          pendingCount: 0,
          datesMap: new Map(),
        };
        supMap.set(supId, supEntry);
      }
      supEntry.totalJourneys += 1;
      if (j.reviewStatus === 'pending') supEntry.pendingCount += 1;

      const dateKey = (j.startedAtIso || j.createdAt || '').slice(0, 10) || 'unknown';
      let dateEntry = supEntry.datesMap.get(dateKey);
      if (!dateEntry) {
        dateEntry = {
          dateKey,
          totalJourneys: 0,
          repsMap: new Map(),
        };
        supEntry.datesMap.set(dateKey, dateEntry);
      }
      dateEntry.totalJourneys += 1;

      const repKey = j.repId || 'unknown';
      let repEntry = dateEntry.repsMap.get(repKey);
      if (!repEntry) {
        const accountantName =
          j.accountantName ||
          (repProfile?.accountantId ? userNameById.get(repProfile.accountantId) : '') ||
          repProfile?.accountantName ||
          'غير مربوط بمحاسب';
        repEntry = {
          repId: repKey,
          repName: j.repName || userNameById.get(repKey) || 'مندوب غير محدد',
          accountantName,
          journeys: [],
        };
        dateEntry.repsMap.set(repKey, repEntry);
      }
      repEntry.journeys.push(j);
    }

    return Array.from(supMap.values())
      .sort((a, b) => {
        if (a.supKey === 'unassigned') return 1;
        if (b.supKey === 'unassigned') return -1;
        return a.supName.localeCompare(b.supName, 'ar');
      })
      .map((s) => ({
        supKey: s.supKey,
        supName: s.supName,
        totalJourneys: s.totalJourneys,
        pendingCount: s.pendingCount,
        dates: Array.from(s.datesMap.values())
          .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
          .map((d) => ({
            dateKey: d.dateKey,
            totalJourneys: d.totalJourneys,
            reps: Array.from(d.repsMap.values()).sort((a, b) =>
              a.repName.localeCompare(b.repName, 'ar')
            ),
          })),
      }));
  }, [filteredJourneys, repById, userNameById]);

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

  const setAllJourneyHierarchyExpanded = (expand: boolean) => {
    const nextSup: Record<string, boolean> = {};
    const nextDate: Record<string, boolean> = {};
    const nextRep: Record<string, boolean> = {};
    for (const sup of groupedJourneysHierarchy) {
      nextSup[sup.supKey] = expand;
      for (const dt of sup.dates) {
        const dKey = `${sup.supKey}__${dt.dateKey}`;
        nextDate[dKey] = expand;
        for (const r of dt.reps) {
          nextRep[`${dKey}__${r.repId}`] = expand;
        }
      }
    }
    setExpandedSupKeys(nextSup);
    setExpandedSupDateKeys(nextDate);
    setExpandedSupDateRepKeys(nextRep);
  };

  const handleDownloadTemplate = async () => {
    setActionError(null);
    setFeedbackMsg(null);
    setDownloadingTemplate(true);
    try {
      await downloadClientsExcelTemplate();
      setFeedbackMsg('تم توليد وتحميل قالب إكسيل للعملاء بنجاح.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تحميل قالب إكسيل.');
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const trimmedPwd = defaultImportPassword.trim();
    if (trimmedPwd && trimmedPwd.length < 6) {
      setActionError('كلمة المرور الافتراضية للحسابات الجديدة يجب أن لا تقل عن ٦ أحرف.');
      return;
    }

    setActionError(null);
    setFeedbackMsg(null);
    setImportSummary(null);
    setImportingExcel(true);
    try {
      const res = await importClientsExcel(file, trimmedPwd || undefined);
      setImportSummary(res);
      const autoCount = res.autoCreatedUsers?.length || 0;
      setFeedbackMsg(
        `تم الاستيراد بنجاح: أُضيف ${res.createdCount} عميل جديد، حُدّث ${res.updatedCount}، بدون تغيير ${
          res.unchangedCount ?? 0
        }${autoCount > 0 ? `، وتم إنشاء ${autoCount} حساب تلقائياً` : ''}.`
      );
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر استيراد ملف إكسيل.');
    } finally {
      setImportingExcel(false);
    }
  };

  const handleLinkImportedRepGroup = async (fromRepName: string, toRepId: string) => {
    if (!toRepId) return;
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(`link_${fromRepName}`);
    try {
      const res = await linkUnlinkedClientsRep(fromRepName, toRepId);
      setFeedbackMsg(`تم ربط ${res.updatedCount} عميل من "${fromRepName}" بحساب المندوب ${res.repName}.`);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر ربط العملاء بحساب المندوب.');
    } finally {
      setBusyUserId(null);
    }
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

  const openEditAccountModal = (acc: UserProfile) => {
    setEditingAccount(acc);
    setAccountModalError(null);
    setEditAccountForm({
      fullName: acc.fullName,
      username: acc.username,
      role: acc.role,
      governorate: acc.governorate || SYRIAN_GOVERNORATES[0],
      territory: acc.territory || '',
      phone: acc.phone || '',
      email: acc.email || '',
      status: acc.status,
      supervisorId: acc.supervisorId || '',
      accountantId: acc.accountantId || '',
      newPassword: '',
    });
  };

  const handleSaveEditAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setAccountModalError(null);

    if (editAccountForm.fullName.trim().length < 2) {
      setAccountModalError('يرجى إدخال الاسم الكامل.');
      return;
    }
    if (editAccountForm.username.trim().length < 3) {
      setAccountModalError('اسم المستخدم يجب أن لا يقل عن ٣ أحرف.');
      return;
    }
    if (editAccountForm.newPassword.trim() && editAccountForm.newPassword.trim().length < 6) {
      setAccountModalError('كلمة المرور الجديدة يجب أن لا تقل عن ٦ أحرف.');
      return;
    }

    setSavingAccount(true);
    try {
      await updateAdminUser(editingAccount.id, {
        fullName: editAccountForm.fullName.trim(),
        username: editAccountForm.username.trim(),
        role: editAccountForm.role === 'admin' ? undefined : editAccountForm.role,
        governorate: editAccountForm.governorate,
        territory: editAccountForm.territory.trim(),
        phone: editAccountForm.phone.trim(),
        email: editAccountForm.email.trim(),
        status: editAccountForm.status,
        supervisorId:
          editAccountForm.role === 'rep' ? editAccountForm.supervisorId || null : null,
        accountantId:
          editAccountForm.role === 'rep' ? editAccountForm.accountantId || null : null,
        newPassword: editAccountForm.newPassword.trim() || undefined,
      });
      setFeedbackMsg(`تم تحديث معلومات حساب "${editAccountForm.fullName.trim()}" بنجاح.`);
      setEditingAccount(null);
      await loadAll();
    } catch (err) {
      setAccountModalError(err instanceof Error ? err.message : 'تعذر تعديل الحساب.');
    } finally {
      setSavingAccount(false);
    }
  };

  const handleDeleteAccount = async (acc: UserProfile) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(acc.id);
    try {
      await deleteAdminUser(acc.id);
      setConfirmDeleteUserId(null);
      setFeedbackMsg(`تم حذف حساب "${acc.fullName}" نهائياً.`);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر حذف الحساب.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteClient = async (c: ClientRecord) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(c.id);
    try {
      await deleteClientRecord(c.id);
      setConfirmDeleteClientId(null);
      setFeedbackMsg(`تم حذف العميل "${c.clientName}" نهائياً.`);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر حذف العميل.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteJourney = async (j: JourneyReport) => {
    setActionError(null);
    setFeedbackMsg(null);
    setBusyUserId(j.id);
    try {
      await deleteSyncedJourney(j.id);
      setConfirmDeleteJourneyId(null);
      setFeedbackMsg(`تم حذف الرحلة "${j.tripCode}" نهائياً.`);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر حذف الرحلة.');
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
        onChange={handleExcelFileSelected}
        className="hidden"
      />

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
              <span>كل الرحلات ({journeys.length})</span>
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
                disabled={filteredJourneys.length === 0}
                onClick={() => exportJourneysToCsv(filteredJourneys)}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>تصدير الرحلات CSV</span>
              </button>
            </div>
          )}

          {section === 'clients' && (
            <div className="mt-4 hidden border-t border-slate-100 pt-4 lg:block space-y-2 px-1">
              <button
                type="button"
                disabled={!isOnline || downloadingTemplate}
                onClick={handleDownloadTemplate}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-teal-700 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-40"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>{downloadingTemplate ? 'جاري التوليد...' : 'توليد قالب إكسيل'}</span>
              </button>
              <button
                type="button"
                disabled={!isOnline || importingExcel}
                onClick={() => excelInputRef.current?.click()}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
              >
                <Upload className="h-4 w-4" />
                <span>{importingExcel ? 'جاري الاستيراد...' : 'استيراد معلومات العملاء'}</span>
              </button>
              <button
                type="button"
                disabled={filteredClients.length === 0}
                onClick={() => exportClientsToCsv(filteredClients, 'akbaytara_all_clients')}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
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
                {pendingUsers.map((reqUser, idx) => (
                  <div
                    key={reqUser.id}
                    className={`p-5 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}`}
                  >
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
                                    {r.clientCount || 0} عميل · {r.reportCount || 0} رحلة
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
                                    {r.clientCount || 0} عميل · {r.reportCount || 0} رحلة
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
                  {allReps.map((rep, idx) => (
                    <div
                      key={rep.id}
                      className={`flex flex-wrap items-center justify-between gap-4 px-5 py-4 ${
                        idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'
                      }`}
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

        {/* 3. All Clients Across All Reps & Supervisors + Excel Template / Import */}
        {section === 'clients' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  جميع عملاء المندوبين ({filteredClients.length})
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  رؤية شاملة للعملاء مع رمز الحساب ورصيد الدين ($) واستيراد بيانات العملاء من Excel
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!isOnline || downloadingTemplate}
                  onClick={handleDownloadTemplate}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-teal-700 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>{downloadingTemplate ? 'جاري التوليد...' : 'توليد قالب إكسيل'}</span>
                </button>
                <button
                  type="button"
                  disabled={!isOnline || importingExcel}
                  onClick={() => excelInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
                >
                  <Upload className="h-4 w-4" />
                  <span>{importingExcel ? 'جاري الاستيراد...' : 'استيراد معلومات العملاء'}</span>
                </button>
                <button
                  type="button"
                  disabled={filteredClients.length === 0}
                  onClick={() => exportClientsToCsv(filteredClients, 'akbaytara_all_clients')}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 lg:hidden"
                >
                  <Download className="h-4 w-4" />
                  <span>تصدير CSV</span>
                </button>
              </div>
            </div>

            {/* Optional Default Password for Auto-Created Accounts during Excel Import */}
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs">
              <label className="font-semibold text-slate-700 whitespace-nowrap">
                كلمة مرور افتراضية للحسابات المستوردة الجديدة (اختياري):
              </label>
              <input
                type="text"
                maxLength={64}
                value={defaultImportPassword}
                onChange={(e) => setDefaultImportPassword(e.target.value)}
                placeholder="اتركه فارغاً لتوليد كلمة مرور عشوائية لكل حساب (٦ أحرف فأكثر)"
                className="min-h-[38px] min-w-[260px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs focus:border-teal-700 focus:bg-white focus:outline-none"
              />
            </div>

            {importSummary && (
              <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 text-xs text-teal-950 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold">
                    ملخص الاستيراد: أُضيف {importSummary.createdCount} · حُدّث{' '}
                    {importSummary.updatedCount} · بدون تغيير {importSummary.unchangedCount ?? 0} ·
                    متجاوز {importSummary.skippedCount}
                  </p>
                  <button
                    type="button"
                    onClick={() => setImportSummary(null)}
                    className="font-semibold text-teal-800 hover:underline"
                  >
                    إخفاء
                  </button>
                </div>

                {importSummary.autoCreatedUsers && importSummary.autoCreatedUsers.length > 0 && (
                  <div className="overflow-hidden rounded-xl border border-teal-200 bg-white">
                    <div className="border-b border-teal-100 bg-teal-50 px-3.5 py-2 font-bold text-teal-900">
                      تم إنشاء {importSummary.autoCreatedUsers.length} حساب تلقائياً (يمكنك تعديل اسم
                      المستخدم وكلمة المرور من قسم «جميع الحسابات»):
                    </div>
                    <div className="max-h-56 overflow-y-auto">
                      <table className="w-full text-right text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2">الاسم</th>
                            <th className="px-3 py-2">الدور</th>
                            <th className="px-3 py-2">اسم المستخدم</th>
                            <th className="px-3 py-2">كلمة المرور المؤقتة</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importSummary.autoCreatedUsers.map((au, idx) => (
                            <tr
                              key={au.id}
                              className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}
                            >
                              <td className="px-3 py-2 font-semibold text-slate-900">
                                {au.fullName}
                              </td>
                              <td className="px-3 py-2 text-slate-700">{ROLE_LABELS[au.role]}</td>
                              <td className="px-3 py-2 font-mono-tabular" dir="ltr">
                                @{au.username}
                              </td>
                              <td
                                className="px-3 py-2 font-mono-tabular font-bold text-teal-800"
                                dir="ltr"
                              >
                                {au.tempPassword}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {Boolean(importSummary.unlinkedRepRowsCount) && (
                  <p className="text-[11px] text-amber-900">
                    تم استيراد {importSummary.unlinkedRepRowsCount} صف بدون اسم مندوب صالح
                    {importSummary.unlinkedRepNames && importSummary.unlinkedRepNames.length > 0
                      ? ` (${importSummary.unlinkedRepNames.slice(0, 6).join('، ')}${
                          importSummary.unlinkedRepNames.length > 6 ? '...' : ''
                        })`
                      : ''}
                    ؛ يمكنك ربط أي مجموعة مباشرة بحساب مندوب من القائمة أدناه.
                  </p>
                )}
                {importSummary.warnings.length > 0 && (
                  <ul className="list-disc space-y-0.5 pr-4 text-[11px] text-amber-900">
                    {importSummary.warnings.slice(0, 10).map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-2 xl:grid-cols-5">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder="بحث بالاسم، رمز الحساب، الهاتف..."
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
                  مصنّف حسب المندوبين ({groupedClientsByRep.length} مندوب · {filteredClients.length}{' '}
                  عميل) — اضغط على اسم المندوب لفتح أو طي عملائه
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
                      <div className="flex min-h-[56px] w-full flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => toggleRepGroup(group.repId)}
                          className="flex flex-1 flex-wrap items-center gap-2.5 text-right min-w-[240px]"
                        >
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700 shrink-0">
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronLeft className="h-4 w-4" />
                            )}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-bold text-slate-900">
                                المندوب: {group.repName}
                              </p>
                              {group.isUnlinkedRep && (
                                <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-200">
                                  مستورد — غير مربوط بحساب
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500">
                              المشرف المسؤول: {group.supervisorName} · المحاسب المسؤول:{' '}
                              {group.accountantName}
                            </p>
                          </div>
                        </button>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {group.isUnlinkedRep && allReps.length > 0 && (
                            <select
                              disabled={busyUserId === `link_${group.repName}`}
                              defaultValue=""
                              onChange={(e) =>
                                void handleLinkImportedRepGroup(group.repName, e.target.value)
                              }
                              className="min-h-[34px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:border-teal-700 focus:outline-none disabled:opacity-50"
                            >
                              <option value="">ربط بحساب مندوب...</option>
                              {allReps.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.fullName}
                                </option>
                              ))}
                            </select>
                          )}
                          <span
                            className="font-mono-tabular rounded-xl border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800"
                            dir="ltr"
                          >
                            ${group.totalDebtUsd.toLocaleString('en-US')}
                          </span>
                          <span className="font-mono-tabular rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800 whitespace-nowrap">
                            {group.clients.length} عميل
                          </span>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="border-t border-slate-200">
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[940px] text-right text-sm">
                              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                                <tr>
                                  <th className="px-4 py-3">رمز الحساب</th>
                                  <th className="px-4 py-3">اسم العميل والمندوب</th>
                                  <th className="px-4 py-3">النوع</th>
                                  <th className="px-4 py-3">قيمة الدين ($)</th>
                                  <th className="px-4 py-3">الهاتف</th>
                                  <th className="px-4 py-3">المحافظة والعنوان</th>
                                  <th className="px-4 py-3">المشرف والمحاسب</th>
                                  <th className="px-4 py-3">GPS</th>
                                  <th className="px-4 py-3 text-left">إجراء</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {group.clients.map((c, cIdx) => {
                                  const repLabel =
                                    c.repName || userNameById.get(c.repId) || group.repName;
                                  return (
                                    <tr
                                      key={c.id}
                                      className={`${
                                        cIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'
                                      } hover:bg-teal-50/40`}
                                    >
                                      <td
                                        className="px-4 py-3.5 font-mono-tabular text-xs font-semibold text-slate-700"
                                        dir="ltr"
                                      >
                                        {c.accountCode || '—'}
                                      </td>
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
                                        {formatClientTypeLabel(
                                          c.clientType as ClientType,
                                          c.clientTypeCustom
                                        )}
                                      </td>
                                      <td
                                        className="px-4 py-3.5 font-mono-tabular text-xs font-bold text-amber-800"
                                        dir="ltr"
                                      >
                                        ${Number(c.debtBalanceUsd ?? 0).toLocaleString('en-US')}
                                      </td>
                                      <td
                                        className="px-4 py-3.5 font-mono-tabular text-xs text-slate-700"
                                        dir="ltr"
                                      >
                                        {c.clientPhone || '—'}
                                      </td>
                                      <td className="px-4 py-3.5 text-xs text-slate-600">
                                        {c.governorate || '—'}
                                        {c.area ? ` · ${c.area}` : ''}
                                      </td>
                                      <td className="px-4 py-3.5 text-xs text-slate-600">
                                        <span>{c.supervisorName || 'غير مربوط'}</span>
                                        {c.accountantName && (
                                          <span className="mt-0.5 block text-[11px] text-slate-400">
                                            المحاسب: {c.accountantName}
                                          </span>
                                        )}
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
                                      <td className="px-4 py-3.5 text-left">
                                        {confirmDeleteClientId === c.id ? (
                                          <div className="flex items-center justify-end gap-1">
                                            <button
                                              type="button"
                                              disabled={busyUserId === c.id}
                                              onClick={() => handleDeleteClient(c)}
                                              className="min-h-[32px] rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                                            >
                                              {busyUserId === c.id ? '...' : 'تأكيد'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmDeleteClientId(null)}
                                              className="min-h-[32px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600"
                                            >
                                              إلغاء
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteClientId(c.id)}
                                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                            <span>حذف</span>
                                          </button>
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
              {users.map((acc, idx) => (
                <div
                  key={acc.id}
                  className={`flex flex-wrap items-center justify-between gap-4 p-4 sm:px-6 ${
                    idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'
                  }`}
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
                      <span>{acc.governorate}</span>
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
                          <span className="font-mono-tabular">{acc.reportCount || 0} رحلة</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditAccountModal(acc)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Pencil className="h-3.5 w-3.5 text-teal-700" />
                      <span>تعديل الحساب</span>
                    </button>

                    {acc.role !== 'admin' && (
                      <>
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
                              ? 'border-amber-300 text-amber-800 hover:bg-amber-50'
                              : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                          }`}
                        >
                          {busyUserId === acc.id
                            ? 'جاري التحديث...'
                            : acc.status === 'active'
                            ? 'إيقاف الحساب'
                            : 'تفعيل الحساب'}
                        </button>

                        {confirmDeleteUserId === acc.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busyUserId === acc.id}
                              onClick={() => handleDeleteAccount(acc)}
                              className="min-h-[38px] rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              {busyUserId === acc.id ? '...' : 'تأكيد الحذف'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUserId(null)}
                              className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUserId(acc.id)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>حذف الحساب</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. All Company Journeys (3-Level Nested Collapsible: Supervisor -> Date -> Rep) */}
        {section === 'reports' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  كل الرحلات ({filteredJourneys.length})
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  مصنّفة هرمياً حسب مشرف المندوبين ثم التاريخ ثم المندوب مع ذكر المحاسب المشرف
                </p>
              </div>
              <button
                type="button"
                disabled={filteredJourneys.length === 0}
                onClick={() => exportJourneysToCsv(filteredJourneys)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 lg:hidden"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>تصدير CSV</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-4">
              <div className="relative md:col-span-2">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={journeySearch}
                  onChange={(e) => setJourneySearch(e.target.value)}
                  placeholder="بحث برقم الرحلة، المندوب، المشرف، المحاسب، أو العميل..."
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-3 text-sm focus:border-teal-700 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={journeyStatusFilter}
                onChange={(e) => setJourneyStatusFilter(e.target.value as 'all' | ReviewStatus)}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                <option value="all">كل الحالات</option>
                <option value="pending">بانتظار المراجعة</option>
                <option value="approved">معتمد</option>
              </select>

              <select
                value={journeyGovFilter}
                onChange={(e) => setJourneyGovFilter(e.target.value)}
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

            {groupedJourneysHierarchy.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  {groupedJourneysHierarchy.length} مشرف / مجموعة · {filteredJourneys.length} رحلة
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAllJourneyHierarchyExpanded(true)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    فتح الكل
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllJourneyHierarchyExpanded(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    طي الكل
                  </button>
                </div>
              </div>
            )}

            {groupedJourneysHierarchy.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                لا توجد رحلات مرسلة مطابقة للبحث.
              </div>
            ) : (
              <div className="space-y-3">
                {groupedJourneysHierarchy.map((supGroup, supIdx) => {
                  const autoExpand = Boolean(journeySearch.trim());
                  const isSupOpen =
                    autoExpand ||
                    (expandedSupKeys[supGroup.supKey] !== undefined
                      ? expandedSupKeys[supGroup.supKey]
                      : supIdx === 0);

                  return (
                    <div
                      key={supGroup.supKey}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                    >
                      {/* Level 1: Supervisor */}
                      <button
                        type="button"
                        aria-expanded={isSupOpen}
                        onClick={() =>
                          setExpandedSupKeys((prev) => ({
                            ...prev,
                            [supGroup.supKey]: !isSupOpen,
                          }))
                        }
                        className="flex min-h-[56px] w-full items-center justify-between gap-4 bg-slate-50 px-5 py-3.5 text-right transition-colors hover:bg-slate-100"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-700 text-white shrink-0">
                            {isSupOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronLeft className="h-4 w-4" />
                            )}
                          </span>
                          <div>
                            <p className="text-sm font-bold text-slate-900">
                              مشرف المندوبين: {supGroup.supName}
                            </p>
                            <p className="text-xs text-slate-500">
                              {supGroup.dates.length} أيام مسجلة
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {supGroup.pendingCount > 0 && (
                            <span className="rounded-xl bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                              {supGroup.pendingCount} بانتظار المراجعة
                            </span>
                          )}
                          <span className="font-mono-tabular rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                            {supGroup.totalJourneys} رحلة
                          </span>
                        </div>
                      </button>

                      {/* Level 2: Date inside Supervisor */}
                      {isSupOpen && (
                        <div className="divide-y divide-slate-200 border-t border-slate-200">
                          {supGroup.dates.map((dateGroup, dateIdx) => {
                            const dateCompound = `${supGroup.supKey}__${dateGroup.dateKey}`;
                            const isDateOpen =
                              autoExpand ||
                              (expandedSupDateKeys[dateCompound] !== undefined
                                ? expandedSupDateKeys[dateCompound]
                                : supIdx === 0 && dateIdx === 0);

                            return (
                              <div key={dateCompound} className="bg-white">
                                <button
                                  type="button"
                                  aria-expanded={isDateOpen}
                                  onClick={() =>
                                    setExpandedSupDateKeys((prev) => ({
                                      ...prev,
                                      [dateCompound]: !isDateOpen,
                                    }))
                                  }
                                  className="flex min-h-[48px] w-full items-center justify-between gap-3 bg-slate-50/50 px-6 py-2.5 text-right transition-colors hover:bg-slate-50"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-teal-700 shrink-0">
                                      {isDateOpen ? (
                                        <ChevronDown className="h-3.5 w-3.5" />
                                      ) : (
                                        <ChevronLeft className="h-3.5 w-3.5" />
                                      )}
                                    </span>
                                    <span className="text-xs font-bold text-slate-800">
                                      {formatArabicDateLabel(dateGroup.dateKey)}
                                    </span>
                                    <span
                                      className="font-mono-tabular text-[11px] text-slate-400"
                                      dir="ltr"
                                    >
                                      ({dateGroup.dateKey})
                                    </span>
                                  </div>
                                  <span className="font-mono-tabular rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                                    {dateGroup.totalJourneys} رحلة
                                  </span>
                                </button>

                                {/* Level 3: Rep + Supervising Accountant inside Date */}
                                {isDateOpen && (
                                  <div className="divide-y divide-slate-100 border-t border-slate-100 pr-4">
                                    {dateGroup.reps.map((repGroup) => {
                                      const repCompound = `${dateCompound}__${repGroup.repId}`;
                                      const isRepOpen =
                                        autoExpand ||
                                        (expandedSupDateRepKeys[repCompound] !== undefined
                                          ? expandedSupDateRepKeys[repCompound]
                                          : supIdx === 0 && dateIdx === 0);

                                      return (
                                        <div key={repCompound}>
                                          <button
                                            type="button"
                                            aria-expanded={isRepOpen}
                                            onClick={() =>
                                              setExpandedSupDateRepKeys((prev) => ({
                                                ...prev,
                                                [repCompound]: !isRepOpen,
                                              }))
                                            }
                                            className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-3 px-6 py-2.5 text-right transition-colors hover:bg-slate-50"
                                          >
                                            <div className="flex flex-wrap items-center gap-2">
                                              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 text-slate-600 shrink-0">
                                                {isRepOpen ? (
                                                  <ChevronDown className="h-3.5 w-3.5" />
                                                ) : (
                                                  <ChevronLeft className="h-3.5 w-3.5" />
                                                )}
                                              </span>
                                              <span className="text-xs font-bold text-slate-900">
                                                المندوب: {repGroup.repName}
                                              </span>
                                              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                                المحاسب المشرف: {repGroup.accountantName}
                                              </span>
                                            </div>
                                            <span className="font-mono-tabular text-xs font-semibold text-teal-800">
                                              {repGroup.journeys.length} رحلة
                                            </span>
                                          </button>

                                          {isRepOpen && (
                                            <div className="divide-y divide-slate-100 border-t border-slate-100 pr-6">
                                              {repGroup.journeys.map((j, jIdx) => {
                                                const hasAnyGps =
                                                  Boolean(j.startPoint?.hasGps) ||
                                                  j.events.some((ev) => ev.hasGps);
                                                return (
                                                  <div
                                                    key={j.id}
                                                    className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3 ${
                                                      jIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'
                                                    }`}
                                                  >
                                                    <div className="min-w-0 flex-1 space-y-1">
                                                      <div className="flex flex-wrap items-center gap-2">
                                                        <span
                                                          className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-0.5 font-mono-tabular text-xs font-bold text-teal-900"
                                                          dir="ltr"
                                                        >
                                                          {j.tripCode}
                                                        </span>
                                                        <span
                                                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                                            j.reviewStatus === 'approved'
                                                              ? 'bg-emerald-50 text-emerald-700'
                                                              : 'bg-amber-50 text-amber-700'
                                                          }`}
                                                        >
                                                          {j.reviewStatus === 'approved' ? (
                                                            <CheckCircle2 className="h-3 w-3" />
                                                          ) : (
                                                            <Clock className="h-3 w-3" />
                                                          )}
                                                          <span>{REVIEW_STATUS_LABELS[j.reviewStatus]}</span>
                                                        </span>
                                                        {j.editApprovalStatus === 'requested' && (
                                                          <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                                            طلب تعديل معلق
                                                          </span>
                                                        )}
                                                        <span className="font-mono-tabular text-xs text-slate-500">
                                                          {new Date(
                                                            j.startedAtIso || j.createdAt
                                                          ).toLocaleTimeString('ar-SY', {
                                                            hour: '2-digit',
                                                            minute: '2-digit',
                                                          })}
                                                        </span>
                                                      </div>

                                                      <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600 tabular-nums">
                                                        <span className="inline-flex items-center gap-1">
                                                          <Navigation className="h-3 w-3 text-teal-700" />
                                                          <span>{hasAnyGps ? 'GPS' : 'بدون GPS'}</span>
                                                        </span>
                                                        {j.audioCount > 0 && (
                                                          <span className="inline-flex items-center gap-0.5 font-medium text-teal-700">
                                                            <Mic className="h-3 w-3" />
                                                            <span>{j.audioCount} صوت</span>
                                                          </span>
                                                        )}
                                                        {j.photoCount > 0 && (
                                                          <span className="inline-flex items-center gap-0.5">
                                                            <ImageIcon className="h-3 w-3" />
                                                            <span>{j.photoCount} صور</span>
                                                          </span>
                                                        )}
                                                        {j.videoCount > 0 && (
                                                          <span className="inline-flex items-center gap-0.5">
                                                            <Video className="h-3 w-3" />
                                                            <span>{j.videoCount} فيديو</span>
                                                          </span>
                                                        )}
                                                        <span>· {j.events.length} حركة</span>
                                                      </div>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                                      <button
                                                        type="button"
                                                        onClick={() => setSelectedJourney(j)}
                                                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
                                                      >
                                                        <Eye className="h-3.5 w-3.5" />
                                                        <span>إظهار التفاصيل</span>
                                                      </button>

                                                      {confirmDeleteJourneyId === j.id ? (
                                                        <div className="flex items-center gap-1">
                                                          <button
                                                            type="button"
                                                            disabled={busyUserId === j.id}
                                                            onClick={() => handleDeleteJourney(j)}
                                                            className="min-h-[36px] rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                                                          >
                                                            {busyUserId === j.id ? '...' : 'تأكيد'}
                                                          </button>
                                                          <button
                                                            type="button"
                                                            onClick={() => setConfirmDeleteJourneyId(null)}
                                                            className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                                                          >
                                                            إلغاء
                                                          </button>
                                                        </div>
                                                      ) : (
                                                        <button
                                                          type="button"
                                                          onClick={() => setConfirmDeleteJourneyId(j.id)}
                                                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                                                        >
                                                          <Trash2 className="h-3.5 w-3.5" />
                                                          <span>حذف</span>
                                                        </button>
                                                      )}
                                                    </div>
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

      {/* Admin Edit Account Modal (#8) */}
      {editingAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
          onClick={() => setEditingAccount(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  تعديل معلومات الحساب
                </h2>
                <p className="text-xs text-slate-500">
                  {editingAccount.fullName} · @{editingAccount.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditAccount} className="space-y-4 p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    الاسم الكامل <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={editAccountForm.fullName}
                    onChange={(e) =>
                      setEditAccountForm({ ...editAccountForm, fullName: e.target.value })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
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
                    value={editAccountForm.username}
                    onChange={(e) =>
                      setEditAccountForm({ ...editAccountForm, username: e.target.value })
                    }
                    dir="ltr"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-right text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                {editingAccount.role !== 'admin' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-800">الدور</label>
                    <select
                      value={editAccountForm.role}
                      onChange={(e) =>
                        setEditAccountForm({
                          ...editAccountForm,
                          role: e.target.value as UserProfile['role'],
                        })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                    >
                      <option value="rep">مندوب ميداني</option>
                      <option value="supervisor">مشرف المندوبين</option>
                      <option value="accountant">محاسب</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-800">المحافظة</label>
                  <select
                    value={editAccountForm.governorate}
                    onChange={(e) =>
                      setEditAccountForm({ ...editAccountForm, governorate: e.target.value })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                  >
                    {SYRIAN_GOVERNORATES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">المنطقة / القسم</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={editAccountForm.territory}
                    onChange={(e) =>
                      setEditAccountForm({ ...editAccountForm, territory: e.target.value })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">الهاتف</label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={editAccountForm.phone}
                    onChange={(e) =>
                      setEditAccountForm({ ...editAccountForm, phone: e.target.value })
                    }
                    dir="ltr"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-right text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    البريد الإلكتروني
                  </label>
                  <input
                    type="email"
                    maxLength={150}
                    value={editAccountForm.email}
                    onChange={(e) =>
                      setEditAccountForm({ ...editAccountForm, email: e.target.value })
                    }
                    dir="ltr"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-right text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                {editingAccount.role !== 'admin' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-800">الحالة</label>
                    <select
                      value={editAccountForm.status}
                      onChange={(e) =>
                        setEditAccountForm({
                          ...editAccountForm,
                          status: e.target.value as UserProfile['status'],
                        })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                    >
                      <option value="active">مفعّل</option>
                      <option value="pending">بانتظار الموافقة</option>
                      <option value="suspended">موقوف مؤقتاً</option>
                      <option value="rejected">مرفوض</option>
                    </select>
                  </div>
                )}

                {editAccountForm.role === 'rep' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-800">
                        المشرف المسؤول
                      </label>
                      <select
                        value={editAccountForm.supervisorId}
                        onChange={(e) =>
                          setEditAccountForm({ ...editAccountForm, supervisorId: e.target.value })
                        }
                        className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                      >
                        <option value="">غير مربوط بمشرف</option>
                        {activeSupervisors.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-800">
                        المحاسب المشرف
                      </label>
                      <select
                        value={editAccountForm.accountantId}
                        onChange={(e) =>
                          setEditAccountForm({ ...editAccountForm, accountantId: e.target.value })
                        }
                        className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                      >
                        <option value="">غير مربوط بمحاسب</option>
                        {activeAccountants.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    تعيين كلمة مرور جديدة (اتركه فارغاً للإبقاء على الحالية)
                  </label>
                  <input
                    type="text"
                    minLength={6}
                    maxLength={128}
                    value={editAccountForm.newPassword}
                    onChange={(e) =>
                      setEditAccountForm({ ...editAccountForm, newPassword: e.target.value })
                    }
                    placeholder="٦ أحرف على الأقل"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              {accountModalError && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  {accountModalError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAccount(null)}
                  className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingAccount}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {savingAccount && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{savingAccount ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <JourneyDetailDrawer
        journey={selectedJourney}
        userRole={user.role}
        onClose={() => setSelectedJourney(null)}
        onUpdated={() => {
          setSelectedJourney(null);
          loadAll();
        }}
      />
    </div>
  );
};
