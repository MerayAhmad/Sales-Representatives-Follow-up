import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crosshair,
  Loader2,
  MapPin,
  Plus,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  generateClientRecordId,
  saveOutboxClient,
} from '../lib/offlineDb';
import { syncSingleOutboxClient } from '../lib/syncService';
import {
  ACTIVE_CLIENT_TYPE_OPTIONS,
  CLIENT_TYPE_LABELS,
  SYRIAN_GOVERNORATES,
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
  onStartVisitForClient: (client: ClientRecord) => void;
}

export const RepClientsManager: React.FC<RepClientsManagerProps> = ({
  user,
  isOnline,
  clients,
  onClientsChanged,
  onStartVisitForClient,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | ActiveClientType>('all');

  const [clientName, setClientName] = useState('');
  const [clientType, setClientType] = useState<ActiveClientType>('doctor');
  const [clientPhone, setClientPhone] = useState('');
  const [governorate, setGovernorate] = useState(user.governorate || SYRIAN_GOVERNORATES[0]);
  const [area, setArea] = useState('');
  const [hasGps, setHasGps] = useState(false);
  const [gpsLat, setGpsLat] = useState(0);
  const [gpsLng, setGpsLng] = useState(0);
  const [gpsAccuracy, setGpsAccuracy] = useState(0);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (typeFilter !== 'all' && c.clientType !== typeFilter) return false;
      if (q) {
        const hay = `${c.clientName} ${c.clientPhone} ${c.governorate} ${c.area}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clients, search, typeFilter]);

  const captureGps = () => {
    if (!navigator.geolocation) {
      setGpsError('الجهاز لا يدعم تحديد الموقع الجغرافي.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setHasGps(true);
        setGpsLat(Number(pos.coords.latitude.toFixed(6)));
        setGpsLng(Number(pos.coords.longitude.toFixed(6)));
        setGpsAccuracy(Math.round(pos.coords.accuracy || 0));
        setGpsLoading(false);
      },
      () => {
        setGpsLoading(false);
        setGpsError('تعذر التقاط إحداثيات GPS حالياً. يمكنك المتابعة وحفظ العميل بدونها.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  };

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuccessMsg(null);

    if (clientName.trim().length < 2) {
      setFormError('يرجى إدخال اسم العميل (حرفان على الأقل).');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const newClient: LocalOutboxClient = {
        id: generateClientRecordId(user.uid),
        repId: user.uid,
        repName: user.fullName,
        supervisorId: user.supervisorId || null,
        supervisorName: user.supervisorName || '',
        clientName: clientName.trim().slice(0, 120),
        clientType,
        clientPhone: clientPhone.trim().slice(0, 30),
        governorate,
        area: area.trim().slice(0, 100),
        hasGps,
        gpsLat,
        gpsLng,
        gpsAccuracy,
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

      setClientName('');
      setClientPhone('');
      setArea('');
      setHasGps(false);
      setGpsLat(0);
      setGpsLng(0);
      setGpsAccuracy(0);
      setShowAddForm(false);

      setSuccessMsg(
        syncedNow
          ? `تم حفظ العميل "${newClient.clientName}" ومزامنته بنجاح. ستظهر بياناته تلقائياً في نموذج الزيارة.`
          : `تم حفظ العميل "${newClient.clientName}" محلياً دون إنترنت، وسيُرسل للخادم تلقائياً عند توفر الشبكة.`
      );
    } catch {
      setFormError('تعذر حفظ بيانات العميل محلياً.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">دليل عملائي</h2>
          <p className="mt-1 text-xs text-slate-500">
            أضف البيانات الأساسية الثابتة لعملائك مرة واحدة (تعمل دون إنترنت وتظهر في قائمة النموذج مباشرة)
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
              تسجيل البيانات الأساسية لعميل جديد
            </h3>
            <span className="text-xs text-slate-500">تصبح ثابتة بعد الحفظ</span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-800">
                اسم العميل <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="مثال: د. سامر الحسن / صيدلية الشفاء / مزرعة النور"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-800">
                نوع العميل <span className="text-red-600">*</span>
              </label>
              <div className="mt-2 grid grid-cols-3 gap-2">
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
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800">هاتف العميل</label>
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
              <label className="block text-sm font-medium text-slate-800">المحافظة</label>
              <select
                value={governorate}
                onChange={(e) => setGovernorate(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {SYRIAN_GOVERNORATES.map((gov) => (
                  <option key={gov} value={gov}>
                    {gov}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-800">
                المدينة / القرية / الحي
              </label>
              <input
                type="text"
                maxLength={100}
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="مثال: دوما / منطقة المزارع"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={captureGps}
                  disabled={gpsLoading}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  {gpsLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Crosshair className="h-4 w-4 text-teal-700" />
                  )}
                  <span>
                    {hasGps ? 'تحديث موقع العميل (GPS)' : 'حفظ موقع العميل (GPS - اختياري)'}
                  </span>
                </button>
                {hasGps && (
                  <span className="font-mono-tabular text-xs font-medium text-teal-800" dir="ltr">
                    {gpsLat.toFixed(5)}, {gpsLng.toFixed(5)}
                  </span>
                )}
              </div>
              {gpsError && <p className="mt-2 text-xs text-amber-700">{gpsError}</p>}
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
              <span>{saving ? 'جاري الحفظ...' : 'حفظ العميل في قائمتي'}</span>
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

      {/* Search and Type Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث باسم العميل، الهاتف، أو المنطقة..."
            className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-3 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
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

      {/* Clients List */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {filteredClients.length === 0 ? (
          <div className="p-10 text-center">
            <Users className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-700">
              {clients.length === 0
                ? 'لم تقم بإضافة عملاء في قائمتك بعد'
                : 'لا توجد نتائج مطابقة للبحث'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {clients.length === 0
                ? 'أضف عملاءك الآن لتختارهم مباشرة من القائمة المنسدلة عند كل زيارة.'
                : 'جرّب البحث باسم آخر أو تغيير الفلتر.'}
            </p>
            {clients.length === 0 && (
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <UserPlus className="h-4 w-4" />
                <span>إضافة أول عميل</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredClients.map((client) => (
              <div
                key={client.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">{client.clientName}</h3>
                    {client.isPendingSync ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                        <Clock className="h-3.5 w-3.5" />
                        <span>بانتظار المزامنة</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>محفوظ</span>
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">
                      {CLIENT_TYPE_LABELS[client.clientType]}
                    </span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>{client.governorate}</span>
                    {client.area && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span>{client.area}</span>
                      </>
                    )}
                    {client.clientPhone && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono-tabular" dir="ltr">
                          {client.clientPhone}
                        </span>
                      </>
                    )}
                    {client.hasGps && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 text-teal-700">
                          <MapPin className="h-3 w-3" />
                          <span>GPS</span>
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onStartVisitForClient(client)}
                  className="min-h-[40px] rounded-xl border border-teal-700 bg-white px-4 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50 whitespace-nowrap shrink-0"
                >
                  تسجيل زيارة لهذا العميل
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
