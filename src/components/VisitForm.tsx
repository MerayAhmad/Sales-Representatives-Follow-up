import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crosshair,
  ExternalLink,
  ImagePlus,
  Loader2,
  MapPin,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import {
  compressImageToDataUrl,
  generateClientReportId,
  saveOutboxReport,
} from '../lib/offlineDb';
import { syncSingleOutboxReport } from '../lib/syncService';
import {
  CLIENT_TYPE_LABELS,
  STOCK_AVAILABILITY_LABELS,
  SYRIAN_GOVERNORATES,
  VET_PRODUCT_OPTIONS,
  VISIT_PURPOSE_LABELS,
  type ClientType,
  type LocalOutboxReport,
  type StockAvailability,
  type UserProfile,
  type VisitPhotoDraft,
  type VisitPurpose,
} from '../types/field';

interface VisitFormProps {
  user: UserProfile;
  isOnline: boolean;
  initialDraft?: LocalOutboxReport | null;
  onSaved: (outcome: 'draft' | 'queued' | 'synced', message: string) => void;
  onCancelEdit?: () => void;
}

export const VisitForm: React.FC<VisitFormProps> = ({
  user,
  isOnline,
  initialDraft,
  onSaved,
  onCancelEdit,
}) => {
  const [clientReportId] = useState(
    () => initialDraft?.clientReportId || generateClientReportId(user.uid)
  );
  const [governorate, setGovernorate] = useState(
    initialDraft?.governorate || user.governorate || SYRIAN_GOVERNORATES[0]
  );
  const [area, setArea] = useState(initialDraft?.area || '');
  const [clientName, setClientName] = useState(initialDraft?.clientName || '');
  const [clientType, setClientType] = useState<ClientType>(
    initialDraft?.clientType || 'vet_pharmacy'
  );
  const [clientPhone, setClientPhone] = useState(initialDraft?.clientPhone || '');
  const [visitPurpose, setVisitPurpose] = useState<VisitPurpose>(
    initialDraft?.visitPurpose || 'order'
  );
  const [selectedProducts, setSelectedProducts] = useState<string[]>(
    initialDraft?.products || []
  );
  const [customProduct, setCustomProduct] = useState('');
  const [stockAvailability, setStockAvailability] = useState<StockAvailability>(
    initialDraft?.stockAvailability || 'full'
  );
  const [orderValueSyp, setOrderValueSyp] = useState<string>(
    initialDraft && initialDraft.orderValueSyp > 0 ? String(initialDraft.orderValueSyp) : ''
  );
  const [notes, setNotes] = useState(initialDraft?.notes || '');

  const [hasGps, setHasGps] = useState(initialDraft?.hasGps || false);
  const [gpsLat, setGpsLat] = useState<number>(initialDraft?.gpsLat || 0);
  const [gpsLng, setGpsLng] = useState<number>(initialDraft?.gpsLng || 0);
  const [gpsAccuracy, setGpsAccuracy] = useState<number>(initialDraft?.gpsAccuracy || 0);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [photos, setPhotos] = useState<VisitPhotoDraft[]>(initialDraft?.photos || []);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const captureGps = () => {
    if (!navigator.geolocation) {
      setGpsError('جهازك أو المتصفح لا يدعم تحديد الموقع الجغرافي.');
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
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('يرجى السماح بصلاحية الموقع (GPS) من إعدادات المتصفح أو الهاتف.');
        } else if (err.code === err.TIMEOUT) {
          setGpsError('انتهت مهلة التقاط الإشارة. جرب في مكان مكشوف أو أعد المحاولة.');
        } else {
          setGpsError('تعذر التقاط إحداثيات GPS حالياً.');
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  };

  const toggleProduct = (product: string) => {
    setSelectedProducts((prev) => {
      if (prev.includes(product)) {
        return prev.filter((item) => item !== product);
      }
      if (prev.length >= 15) return prev;
      return [...prev, product];
    });
  };

  const addCustomProduct = () => {
    const clean = customProduct.trim().slice(0, 80);
    if (!clean) return;
    if (!selectedProducts.includes(clean) && selectedProducts.length < 15) {
      setSelectedProducts((prev) => [...prev, clean]);
    }
    setCustomProduct('');
  };

  const handlePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    if (photos.length >= 3) {
      setFormError('الحد الأقصى للصور المرفقة هو ٣ صور لكل زيارة.');
      return;
    }
    setPhotoBusy(true);
    setFormError(null);
    try {
      const remaining = 3 - photos.length;
      const toProcess = files.slice(0, remaining);
      const compressed: VisitPhotoDraft[] = [];
      for (const file of toProcess) {
        const draft = await compressImageToDataUrl(file);
        compressed.push(draft);
      }
      setPhotos((prev) => [...prev, ...compressed]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر إرفاق الصورة.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const buildReportPayload = (syncState: 'draft' | 'pending_sync'): LocalOutboxReport => ({
    clientReportId,
    repId: user.uid,
    repName: user.fullName,
    governorate,
    area: area.trim().slice(0, 100),
    clientName: clientName.trim().slice(0, 120),
    clientType,
    clientPhone: clientPhone.trim().slice(0, 30),
    visitPurpose,
    products: selectedProducts.slice(0, 15),
    stockAvailability,
    orderValueSyp: Math.max(0, Number(orderValueSyp) || 0),
    notes: notes.trim().slice(0, 1500),
    hasGps,
    gpsLat,
    gpsLng,
    gpsAccuracy,
    photos,
    visitedAtIso: initialDraft?.visitedAtIso || new Date().toISOString(),
    syncState,
    updatedAtIso: new Date().toISOString(),
  });

  const handleSave = async (mode: 'draft' | 'submit') => {
    setFormError(null);

    if (mode === 'submit' && clientName.trim().length < 2) {
      setFormError('يرجى إدخال اسم الصيدلية البيطرية أو المزرعة أو الطبيب قبل الإرسال.');
      return;
    }
    if (mode === 'draft' && clientName.trim().length < 2) {
      setFormError('اكتب اسم العميل على الأقل لحفظ المسودة.');
      return;
    }

    setSubmitting(true);
    try {
      const targetState = mode === 'draft' ? 'draft' : 'pending_sync';
      const payload = buildReportPayload(targetState);
      await saveOutboxReport(payload);

      if (mode === 'draft') {
        onSaved('draft', 'تم حفظ التقرير كمسودة محلية على الهاتف.');
        return;
      }

      if (isOnline) {
        const syncedOk = await syncSingleOutboxReport(payload, user);
        if (syncedOk) {
          onSaved('synced', 'تم إرسال التقرير ومزامنته مع لوحة المشرف بنجاح.');
          return;
        }
      }

      onSaved(
        'queued',
        'تم حفظ التقرير في صندوق الصادر المحلي، وسيتم إرساله تلقائياً فور توفر الإنترنت.'
      );
    } catch {
      setFormError('حدث خطأ أثناء الحفظ المحلي. يرجى المحاولة مجدداً.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            {initialDraft ? 'تعديل نموذج الزيارة' : 'نموذج زيارة ميدانية جديد'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            <span>المندوب: {user.fullName}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="font-mono-tabular">{clientReportId.slice(-8)}</span>
          </p>
        </div>
        {onCancelEdit && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            إلغاء التعديل
          </button>
        )}
      </div>

      {/* 01. بيانات العميل والموقع الإداري */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="font-display text-base font-bold text-slate-900">
          ٠١. بيانات العميل والمنطقة
        </h3>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-800">
              اسم الصيدلية البيطرية / المزرعة / الطبيب <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              maxLength={120}
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="مثال: صيدلية الشفاء البيطرية · مدجنة البركة"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-800">نوع العميل</label>
            <select
              value={clientType}
              onChange={(e) => setClientType(e.target.value as ClientType)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {(Object.keys(CLIENT_TYPE_LABELS) as ClientType[]).map((key) => (
                <option key={key} value={key}>
                  {CLIENT_TYPE_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-800">هاتف العميل (اختياري)</label>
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

          <div>
            <label className="block text-sm font-medium text-slate-800">المدينة / القرية / الحي</label>
            <input
              type="text"
              maxLength={100}
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="مثال: معضمية الشام / منطقة المداجن"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 02. الموقع الجغرافي GPS */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            ٠٢. تحديد الموقع الجغرافي (GPS)
          </h3>
          <span className="text-xs text-slate-500">يعمل عبر الأقمار الصناعية دون إنترنت</span>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={captureGps}
            disabled={gpsLoading}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {gpsLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Crosshair className="h-4 w-4" />
            )}
            <span>
              {gpsLoading
                ? 'جاري التقاط الإحداثيات...'
                : hasGps
                ? 'تحديث إحداثيات GPS'
                : 'التقاط الموقع الحالي (GPS)'}
            </span>
          </button>

          {hasGps && (
            <div className="flex flex-1 flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-teal-900">
                <MapPin className="h-4 w-4 text-teal-700 shrink-0" />
                <span className="font-mono-tabular font-semibold" dir="ltr">
                  {gpsLat.toFixed(6)}, {gpsLng.toFixed(6)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">دقة ±{gpsAccuracy} م</span>
              </div>
              <a
                href={`https://maps.google.com/?q=${gpsLat},${gpsLng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-teal-800 underline underline-offset-2"
              >
                <span>معاينة</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>

        {gpsError && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            {gpsError}
          </p>
        )}
      </section>

      {/* 03. تفاصيل الزيارة والأدوية البيطرية */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="font-display text-base font-bold text-slate-900">
          ٠٣. تفاصيل الزيارة والأدوية البيطرية
        </h3>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-slate-800">هدف الزيارة</label>
            <select
              value={visitPurpose}
              onChange={(e) => setVisitPurpose(e.target.value as VisitPurpose)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {(Object.keys(VISIT_PURPOSE_LABELS) as VisitPurpose[]).map((key) => (
                <option key={key} value={key}>
                  {VISIT_PURPOSE_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-800">
              توفر أصناف الشركة لدى العميل
            </label>
            <select
              value={stockAvailability}
              onChange={(e) => setStockAvailability(e.target.value as StockAvailability)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {(Object.keys(STOCK_AVAILABILITY_LABELS) as StockAvailability[]).map((key) => (
                <option key={key} value={key}>
                  {STOCK_AVAILABILITY_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-800">
              الأصناف البيطرية المطروحة أو المطلوبة
            </label>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {VET_PRODUCT_OPTIONS.map((product) => {
                const checked = selectedProducts.includes(product);
                return (
                  <button
                    key={product}
                    type="button"
                    onClick={() => toggleProduct(product)}
                    className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-right text-xs font-medium transition-colors ${
                      checked
                        ? 'border-teal-700 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="leading-snug">{product}</span>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        checked
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex gap-2">
              <input
                type="text"
                maxLength={80}
                value={customProduct}
                onChange={(e) => setCustomProduct(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomProduct();
                  }
                }}
                placeholder="إضافة صنف أو دواء محدد بالاسم..."
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={addCustomProduct}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                إضافة صنف
              </button>
            </div>

            {selectedProducts.filter((p) => !VET_PRODUCT_OPTIONS.includes(p)).length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {selectedProducts
                  .filter((p) => !VET_PRODUCT_OPTIONS.includes(p))
                  .map((custom) => (
                    <button
                      key={custom}
                      type="button"
                      onClick={() => toggleProduct(custom)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-900"
                    >
                      <span>{custom}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-800">
              قيمة الطلبية / التحصيل بالليرة السورية (اختياري)
            </label>
            <input
              type="number"
              min={0}
              max={1000000000}
              inputMode="numeric"
              value={orderValueSyp}
              onChange={(e) => setOrderValueSyp(e.target.value)}
              placeholder="0"
              dir="ltr"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-right font-mono-tabular text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-800">
              ملاحظات المندوب الميدانية
            </label>
            <textarea
              rows={3}
              maxLength={1500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="سجّل احتياجات العميل، المنافسة، أسعار السوق، أو أي ملاحظات فنية..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 04. الصور الميدانية الاختيارية */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            ٠٤. صور ميدانية اختيارية (حتى ٣ صور)
          </h3>
          <span className="text-xs text-slate-500 tabular-nums">{photos.length} / 3</span>
        </div>

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoFiles}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handlePhotoFiles}
          className="hidden"
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={photoBusy || photos.length >= 3}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <Camera className="h-4 w-4 text-teal-700" />
            <span>التقاط صورة بالكاميرا</span>
          </button>

          <button
            type="button"
            disabled={photoBusy || photos.length >= 3}
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4 text-teal-700" />
            <span>اختيار من المعرض</span>
          </button>

          {photoBusy && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              جاري ضغط الصورة...
            </span>
          )}
        </div>

        {photos.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {photos.map((photo, index) => (
              <div
                key={photo.id}
                className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
              >
                <img
                  src={photo.dataUrl}
                  alt={`صورة زيارة ${index + 1}`}
                  referrerPolicy="no-referrer"
                  className="h-36 w-full object-cover"
                />
                <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <span className="font-mono-tabular text-slate-500">{photo.sizeKb} KB</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPhotos((prev) => prev.filter((item) => item.id !== photo.id))
                    }
                    className="inline-flex min-h-[36px] items-center gap-1 text-red-600 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>حذف</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {formError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {formError}
        </div>
      )}

      {/* KoboToolbox-Style Action Footer */}
      <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row">
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSave('submit')}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span>{isOnline ? 'إرسال التقرير الآن' : 'حفظ للإرسال عند توفر الإنترنت'}</span>
        </button>

        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSave('draft')}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          <span>حفظ كمسودة</span>
        </button>
      </div>
    </div>
  );
};
