import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  Clock,
  DollarSign,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { deleteClientRecord, updateClientRecord } from '../lib/api';
import {
  deleteCachedClient,
  deleteOutboxClient,
  generateClientRecordId,
  saveOutboxClient,
  updateCachedClient,
} from '../lib/offlineDb';
import { syncSingleOutboxClient } from '../lib/syncService';
import {
  ACTIVE_CLIENT_TYPE_OPTIONS,
  SYRIAN_GOVERNORATES,
  formatClientTypeLabel,
  type ActiveClientType,
  type ClientRecord,
  type LocalOutboxClient,
  type UserProfile,
} from '../types/field';

interface RepClientsManagerProps {
  user: UserProfile;
  isOnline: boolean;
  clients: (ClientRecord & { isPendingSync?: boolean })[];
  onClientsChanged: () => Promise<void>;
}

export const RepClientsManager: React.FC<RepClientsManagerProps> = ({
  user,
  isOnline,
  clients,
  onClientsChanged,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [listExpanded, setListExpanded] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | ActiveClientType>('all');

  const [accountCode, setAccountCode] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientType, setClientType] = useState<ActiveClientType>('doctor');
  const [clientTypeCustom, setClientTypeCustom] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [governorate, setGovernorate] = useState('');
  const [area, setArea] = useState('');
  const [debtBalanceUsd, setDebtBalanceUsd] = useState('0');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Edit / Delete existing client state
  const [editingClient, setEditingClient] = useState<(ClientRecord & { isPendingSync?: boolean }) | null>(
    null
  );
  const [editForm, setEditForm] = useState({
    accountCode: '',
    clientName: '',
    clientType: 'doctor' as ActiveClientType,
    clientTypeCustom: '',
    clientPhone: '',
    governorate: '',
    area: '',
    debtBalanceUsd: '0',
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (typeFilter !== 'all' && c.clientType !== typeFilter) return false;
      if (q) {
        const hay = `${c.accountCode || ''} ${c.clientName} ${c.clientPhone} ${c.governorate} ${c.area}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clients, search, typeFilter]);

  const totalDebtUsd = useMemo(
    () =>
      Math.round(
        filteredClients.reduce((sum, c) => sum + (Number(c.debtBalanceUsd) || 0), 0) * 100
      ) / 100,
    [filteredClients]
  );

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuccessMsg(null);

    if (clientName.trim().length < 2) {
      setFormError('يرجى إدخال اسم العميل (حرفان على الأقل).');
      return;
    }
    if (clientType === 'other' && clientTypeCustom.trim().length < 2) {
      setFormError('يرجى كتابة نوع العميل عند اختيار "أخرى".');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const parsedDebt = Number(debtBalanceUsd) || 0;
      const newClient: LocalOutboxClient = {
        id: generateClientRecordId(user.uid),
        accountCode: accountCode.trim().slice(0, 60),
        repId: user.uid,
        repName: user.fullName,
        supervisorId: user.supervisorId || null,
        supervisorName: user.supervisorName || '',
        accountantId: user.accountantId || null,
        accountantName: user.accountantName || '',
        clientName: clientName.trim().slice(0, 120),
        clientType,
        ...(clientType === 'other' ? { clientTypeCustom: clientTypeCustom.trim().slice(0, 60) } : {}),
        clientPhone: clientPhone.trim().slice(0, 30),
        governorate: governorate.trim().slice(0, 40),
        area: area.trim().slice(0, 140),
        debtBalanceUsd: Math.round(parsedDebt * 100) / 100,
        hasGps: false,
        gpsLat: 0,
        gpsLng: 0,
        gpsAccuracy: 0,
        createdAt: now,
        updatedAt: now,
        syncState: 'pending_sync',
      };

      await saveOutboxClient(newClient);

      let syncedNow = false;
      if (isOnline) {
        syncedNow = await syncSingleOutboxClient(newClient);
      }

      await onClientsChanged();

      setAccountCode('');
      setClientName('');
      setClientTypeCustom('');
      setClientPhone('');
      setGovernorate('');
      setArea('');
      setDebtBalanceUsd('0');
      setShowAddForm(false);
      setListExpanded(true);

      setSuccessMsg(
        syncedNow
          ? `تم حفظ العميل "${newClient.clientName}" ومزامنته بنجاح.`
          : `تم حفظ العميل "${newClient.clientName}" محلياً دون إنترنت، وسيُرسل عند توفر الشبكة.`
      );
    } catch {
      setFormError('تعذر حفظ بيانات العميل محلياً.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (c: ClientRecord & { isPendingSync?: boolean }) => {
    setEditingClient(c);
    setEditError(null);
    setEditForm({
      accountCode: c.accountCode || '',
      clientName: c.clientName,
      clientType: (ACTIVE_CLIENT_TYPE_OPTIONS.some((o) => o.value === c.clientType)
        ? c.clientType
        : 'other') as ActiveClientType,
      clientTypeCustom: c.clientTypeCustom || '',
      clientPhone: c.clientPhone || '',
      governorate: c.governorate || '',
      area: c.area || '',
      debtBalanceUsd: String(Number(c.debtBalanceUsd) || 0),
    });
  };

  const handleSaveEditClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient) return;
    setEditError(null);

    if (editForm.clientName.trim().length < 2) {
      setEditError('يرجى إدخال اسم العميل (حرفان على الأقل).');
      return;
    }
    if (editForm.clientType === 'other' && editForm.clientTypeCustom.trim().length < 2) {
      setEditError('يرجى كتابة نوع العميل عند اختيار "أخرى".');
      return;
    }

    const parsedDebt = Math.round((Number(editForm.debtBalanceUsd) || 0) * 100) / 100;
    const now = new Date().toISOString();

    setSavingEdit(true);
    try {
      if (editingClient.isPendingSync) {
        const updatedOutbox: LocalOutboxClient = {
          ...editingClient,
          accountCode: editForm.accountCode.trim().slice(0, 60),
          clientName: editForm.clientName.trim().slice(0, 120),
          clientType: editForm.clientType,
          clientTypeCustom:
            editForm.clientType === 'other' ? editForm.clientTypeCustom.trim().slice(0, 60) : '',
          clientPhone: editForm.clientPhone.trim().slice(0, 30),
          governorate: editForm.governorate.trim().slice(0, 40),
          area: editForm.area.trim().slice(0, 140),
          debtBalanceUsd: parsedDebt,
          updatedAt: now,
          syncState: 'pending_sync',
        };
        await saveOutboxClient(updatedOutbox);
        if (isOnline) {
          await syncSingleOutboxClient(updatedOutbox);
        }
      } else {
        if (!isOnline) {
          setEditError('تعديل بيانات عميل متزامن يتطلب اتصالاً بالإنترنت.');
          return;
        }
        const updated = await updateClientRecord(editingClient.id, {
          accountCode: editForm.accountCode.trim().slice(0, 60),
          clientName: editForm.clientName.trim().slice(0, 120),
          clientType: editForm.clientType,
          clientTypeCustom:
            editForm.clientType === 'other' ? editForm.clientTypeCustom.trim().slice(0, 60) : '',
          clientPhone: editForm.clientPhone.trim().slice(0, 30),
          governorate: editForm.governorate.trim().slice(0, 40),
          area: editForm.area.trim().slice(0, 140),
          debtBalanceUsd: parsedDebt,
        });
        await updateCachedClient(updated);
      }
      await onClientsChanged();
      setSuccessMsg(`تم تحديث بيانات العميل "${editForm.clientName.trim()}" بنجاح.`);
      setEditingClient(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'تعذر تعديل بيانات العميل.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteClient = async (c: ClientRecord & { isPendingSync?: boolean }) => {
    setFormError(null);
    setSuccessMsg(null);
    setDeletingId(c.id);
    try {
      if (c.isPendingSync) {
        await deleteOutboxClient(c.id);
        await deleteCachedClient(c.id);
      } else {
        if (!isOnline) {
          setFormError('حذف عميل متزامن يتطلب اتصالاً بالإنترنت.');
          return;
        }
        await deleteClientRecord(c.id);
        await deleteCachedClient(c.id);
      }
      setConfirmDeleteId(null);
      await onClientsChanged();
      setSuccessMsg(`تم حذف العميل "${c.clientName}" بنجاح.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حذف العميل.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">عملائي</h2>
          <p className="mt-1 text-xs text-slate-500">
            قائمة العملاء المسجلين وديونهم وتفاصيل حساباتهم (تعمل دون إنترنت وتظهر عند اختيار الحركة الفعالة)
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowAddForm((prev) => !prev);
            setFormError(null);
          }}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <UserPlus className="h-4 w-4" />
          <span>{showAddForm ? 'إخفاء نموذج الإضافة' : 'إضافة عميل جديد'}</span>
        </button>
      </div>

      {successMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs font-medium text-teal-900">
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-teal-700 hover:text-teal-900"
          >
            إغلاق
          </button>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddClient}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h3 className="font-display text-base font-bold text-slate-900">
              تسجيل عميل جديد
            </h3>
            <span className="text-xs text-slate-500">يظهر تلقائياً في نموذج الحركة الفعالة</span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-800">
                رمز حساب العميل
              </label>
              <input
                type="text"
                maxLength={60}
                value={accountCode}
                onChange={(e) => setAccountCode(e.target.value)}
                placeholder="مثال: 102045"
                dir="ltr"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-right font-mono-tabular text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800">
                اسم العميل <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="مثال: د. سامر الحسن / صيدلية الشفاء"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-800">
                نوع العميل <span className="text-red-600">*</span>
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ACTIVE_CLIENT_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setClientType(opt.value)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                      clientType === opt.value
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {clientType === 'other' && (
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={clientTypeCustom}
                  onChange={(e) => setClientTypeCustom(e.target.value)}
                  placeholder="أدخل نوع العميل كتابةً..."
                  className="mt-2.5 min-h-[44px] w-full rounded-xl border border-teal-300 bg-teal-50/30 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800">
                هاتف العميل (اختياري)
              </label>
              <input
                type="tel"
                maxLength={30}
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                placeholder="09xxxxxxxx"
                dir="ltr"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-right text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800">
                المحافظة (اختياري)
              </label>
              <select
                value={governorate}
                onChange={(e) => setGovernorate(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="">-- غير محدد --</option>
                {SYRIAN_GOVERNORATES.map((gov) => (
                  <option key={gov} value={gov}>
                    {gov}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800">
                العنوان (اختياري)
              </label>
              <input
                type="text"
                maxLength={140}
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="المدينة / القرية / الحي أو العنوان التفصيلي"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800">
                رصيد الدين الحالي ($)
              </label>
              <input
                type="number"
                step="0.01"
                value={debtBalanceUsd}
                onChange={(e) => setDebtBalanceUsd(e.target.value)}
                dir="ltr"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-right font-mono-tabular text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          {formError && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              <span>{saving ? 'جاري الحفظ...' : 'حفظ العميل'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث برمز الحساب، اسم العميل، الهاتف، أو العنوان..."
            className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-3 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              typeFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            الكل ({clients.length})
          </button>
          {ACTIVE_CLIENT_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTypeFilter(opt.value)}
              className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                typeFilter === opt.value
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Collapsible Clients List with Debt Column */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <button
          type="button"
          aria-expanded={listExpanded}
          onClick={() => setListExpanded((v) => !v)}
          className="flex min-h-[56px] w-full items-center justify-between gap-4 bg-slate-50/70 px-5 py-3.5 text-right transition-colors hover:bg-slate-100/70"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              {listExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">
                لائحة العملاء وقيمة ديونهم ({filteredClients.length})
              </p>
              <p className="text-[11px] text-slate-500">اضغط لفتح أو طي لائحة العملاء</p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
            <DollarSign className="h-3.5 w-3.5" />
            <span className="font-mono-tabular" dir="ltr">
              ${totalDebtUsd.toLocaleString('en-US')}
            </span>
          </div>
        </button>

        {listExpanded && (
          <div className="border-t border-slate-200">
            {filteredClients.length === 0 ? (
              <div className="p-10 text-center">
                <Users className="mx-auto h-10 w-10 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-700">
                  {clients.length === 0
                    ? 'لم تقم بإضافة عملاء في قائمتك بعد'
                    : 'لا توجد نتائج مطابقة للبحث'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-right text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">رمز الحساب</th>
                      <th className="px-4 py-3">اسم العميل</th>
                      <th className="px-4 py-3">نوع العميل</th>
                      <th className="px-4 py-3">الهاتف والعنوان</th>
                      <th className="px-4 py-3 text-left">قيمة ديون العملاء ($)</th>
                      <th className="px-4 py-3 text-left">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredClients.map((client, idx) => (
                      <tr
                        key={client.id}
                        className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'} hover:bg-teal-50/40`}
                      >
                        <td className="px-4 py-3.5 font-mono-tabular text-xs font-semibold text-slate-600">
                          {client.accountCode || '—'}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{client.clientName}</span>
                            {client.isPendingSync && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                                <Clock className="h-3 w-3" />
                                <span>بانتظار المزامنة</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-medium text-slate-700">
                          {formatClientTypeLabel(client.clientType, client.clientTypeCustom)}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">
                          {client.clientPhone && (
                            <span className="font-mono-tabular block" dir="ltr">
                              {client.clientPhone}
                            </span>
                          )}
                          <span>
                            {client.governorate || ''}
                            {client.governorate && client.area ? ' · ' : ''}
                            {client.area || (!client.clientPhone ? '—' : '')}
                          </span>
                        </td>
                        <td
                          className="px-4 py-3.5 text-left font-mono-tabular text-sm font-bold text-emerald-800"
                          dir="ltr"
                        >
                          ${(Number(client.debtBalanceUsd) || 0).toLocaleString('en-US')}
                        </td>
                        <td className="px-4 py-3.5 text-left">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(client)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5 text-teal-700" />
                              <span>تعديل</span>
                            </button>

                            {confirmDeleteId === client.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingId === client.id}
                                  onClick={() => handleDeleteClient(client)}
                                  className="min-h-[34px] rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                                >
                                  {deletingId === client.id ? '...' : 'تأكيد'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(client.id)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>حذف</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Edit Client Modal */}
      {editingClient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
          onClick={() => setEditingClient(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">
                تعديل بيانات العميل
              </h3>
              <button
                type="button"
                onClick={() => setEditingClient(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditClient} className="space-y-4 p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    رمز حساب العميل
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={editForm.accountCode}
                    onChange={(e) => setEditForm({ ...editForm, accountCode: e.target.value })}
                    dir="ltr"
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-right font-mono-tabular text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    اسم العميل <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={editForm.clientName}
                    onChange={(e) => setEditForm({ ...editForm, clientName: e.target.value })}
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    نوع العميل <span className="text-red-600">*</span>
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {ACTIVE_CLIENT_TYPE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setEditForm({ ...editForm, clientType: opt.value })}
                        className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                          editForm.clientType === opt.value
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {editForm.clientType === 'other' && (
                    <input
                      type="text"
                      required
                      maxLength={60}
                      value={editForm.clientTypeCustom}
                      onChange={(e) =>
                        setEditForm({ ...editForm, clientTypeCustom: e.target.value })
                      }
                      placeholder="أدخل نوع العميل..."
                      className="mt-2 min-h-[40px] w-full rounded-xl border border-teal-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">الهاتف</label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={editForm.clientPhone}
                    onChange={(e) => setEditForm({ ...editForm, clientPhone: e.target.value })}
                    dir="ltr"
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-right text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">المحافظة</label>
                  <select
                    value={editForm.governorate}
                    onChange={(e) => setEditForm({ ...editForm, governorate: e.target.value })}
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                  >
                    <option value="">-- غير محدد --</option>
                    {SYRIAN_GOVERNORATES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">العنوان</label>
                  <input
                    type="text"
                    maxLength={140}
                    value={editForm.area}
                    onChange={(e) => setEditForm({ ...editForm, area: e.target.value })}
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    قيمة الدين ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={editForm.debtBalanceUsd}
                    onChange={(e) => setEditForm({ ...editForm, debtBalanceUsd: e.target.value })}
                    dir="ltr"
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-right font-mono-tabular text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              {editError && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  {editError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingClient(null)}
                  className="min-h-[42px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{savingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
