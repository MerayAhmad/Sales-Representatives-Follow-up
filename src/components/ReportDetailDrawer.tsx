import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Mic,
  PauseCircle,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteSyncedReport,
  fetchReportPhotos,
  fetchReportVoiceNote,
  updateReportReview,
} from '../lib/syncService';
import {
  CLIENT_TYPE_LABELS,
  CURRENCY_LABELS,
  FINANCIAL_TYPE_LABELS,
  NO_FINANCIAL_REASON_LABELS,
  REVIEW_STATUS_LABELS,
  VISIT_OUTCOME_LABELS,
  VOICE_CATEGORY_LABELS,
  type ReviewStatus,
  type UserRole,
  type VisitReport,
  type VoiceNoteCategory,
} from '../types/field';

interface ReportPhotoDoc {
  id: string;
  dataUrl: string;
  caption: string;
}

interface ReportVoiceDoc {
  dataUrl: string;
  mimeType: string;
  durationSec: number;
  category: VoiceNoteCategory;
}

interface ReportDetailDrawerProps {
  report: VisitReport | null;
  userRole?: UserRole;
  onClose: () => void;
  onUpdated: () => void;
}

export const ReportDetailDrawer: React.FC<ReportDetailDrawerProps> = ({
  report,
  userRole,
  onClose,
  onUpdated,
}) => {
  const [photos, setPhotos] = useState<ReportPhotoDoc[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [voiceNote, setVoiceNote] = useState<ReportVoiceDoc | null>(null);
  const [loadingVoice, setLoadingVoice] = useState(false);
  const [reviewStatus, setReviewStatus] = useState<ReviewStatus>('pending');
  const [supervisorNotes, setSupervisorNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!report) return;
    setReviewStatus(report.reviewStatus === 'approved' ? 'approved' : 'pending');
    setSupervisorNotes(report.supervisorNotes || '');
    setConfirmDelete(false);

    let cancelled = false;

    if (report.photoCount > 0) {
      setLoadingPhotos(true);
      fetchReportPhotos(report.id)
        .then((list) => {
          if (!cancelled) setPhotos(list);
        })
        .catch(() => {
          if (!cancelled) setPhotos([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingPhotos(false);
        });
    } else {
      setPhotos([]);
    }

    if (report.hasVoiceNote) {
      setLoadingVoice(true);
      fetchReportVoiceNote(report.id)
        .then((v) => {
          if (!cancelled) setVoiceNote(v);
        })
        .catch(() => {
          if (!cancelled) setVoiceNote(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingVoice(false);
        });
    } else {
      setVoiceNote(null);
    }

    return () => {
      cancelled = true;
    };
  }, [report]);

  if (!report) return null;

  const isPersonalStop = report.reportCategory === 'personal_stop';
  const isWithoutFinancial = report.visitOutcomeType === 'without_financial';
  const isShopClosed =
    isWithoutFinancial &&
    Array.isArray(report.noFinancialReasons) &&
    report.noFinancialReasons.includes('shop_closed');

  const amount = report.invoiceAmount ?? report.orderValueSyp ?? 0;
  const currency = report.invoiceCurrency || 'SYP';
  const canReview = !userRole || userRole === 'admin' || userRole === 'supervisor';

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReview) return;
    setSaving(true);
    try {
      await updateReportReview(report.id, reviewStatus, supervisorNotes);
      onUpdated();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!canReview) return;
    setSaving(true);
    try {
      await deleteSyncedReport(report.id);
      onUpdated();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {isPersonalStop && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800">
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>توقف لأسباب خاصة</span>
                </span>
              )}
              <h2 className="truncate font-display text-lg font-bold text-slate-900">
                {isPersonalStop ? 'تقرير توقف لأسباب خاصة' : report.clientName}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              <span>{report.repName}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{report.governorate}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="tabular-nums">
                {new Date(report.visitedAtIso).toLocaleString('ar-SY')}
              </span>
            </p>
            {(report.supervisorName || report.accountantName) && (
              <p className="mt-1 text-[11px] text-slate-500">
                {report.supervisorName && <span>المشرف: {report.supervisorName}</span>}
                {report.supervisorName && report.accountantName && (
                  <span className="mx-1.5" aria-hidden="true">·</span>
                )}
                {report.accountantName && <span>المحاسب: {report.accountantName}</span>}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {isPersonalStop ? (
            <div className="grid grid-cols-1 gap-4 border-b border-slate-200 pb-6 sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-500">نوع النموذج</p>
                <p className="mt-1 text-sm font-semibold text-amber-800">توقف لأسباب خاصة</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">المندوب</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">{report.repName}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">المحافظة</p>
                <p className="mt-1 text-sm font-medium text-slate-900">{report.governorate}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">تاريخ ووقت التوقف</p>
                <p className="mt-1 font-mono-tabular text-sm font-medium text-slate-900">
                  {new Date(report.visitedAtIso).toLocaleString('ar-SY')}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 border-b border-slate-200 pb-6 sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-500">نوع العميل</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {CLIENT_TYPE_LABELS[report.clientType] || report.clientType}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">هاتف العميل</p>
                <p className="mt-1 font-mono-tabular text-sm font-medium text-slate-900" dir="ltr">
                  {report.clientPhone || '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">المحافظة</p>
                <p className="mt-1 text-sm font-medium text-slate-900">{report.governorate}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">المدينة / القرية / الحي</p>
                <p className="mt-1 text-sm font-medium text-slate-900">{report.area || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">نتيجة الزيارة</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {report.visitOutcomeType
                    ? VISIT_OUTCOME_LABELS[report.visitOutcomeType]
                    : 'زيارة مع حركة مالية'}
                </p>
              </div>

              {isWithoutFinancial ? (
                <div>
                  <p className="text-xs text-slate-500">تفاصيل عدم وجود حركة مالية</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {report.noFinancialReasons && report.noFinancialReasons.length > 0
                      ? report.noFinancialReasons
                          .map((r) => NO_FINANCIAL_REASON_LABELS[r] || r)
                          .join(' · ')
                      : 'غير محدد'}
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <p className="text-xs text-slate-500">نوع الحركة المالية</p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {report.financialTypes && report.financialTypes.length > 0
                        ? report.financialTypes
                            .map((ft) => FINANCIAL_TYPE_LABELS[ft] || ft)
                            .join(' · ')
                        : 'غير محدد'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">قيمة الفاتورة والعملة</p>
                    <p className="mt-1 font-mono-tabular text-sm font-bold text-teal-800">
                      {amount > 0
                        ? `${amount.toLocaleString('en-US')} ${CURRENCY_LABELS[currency]}`
                        : 'غير محدد'}
                    </p>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="border-b border-slate-200 pb-6">
            <h3 className="font-display text-sm font-bold text-slate-900">
              الموقع الجغرافي (GPS)
            </h3>
            {report.hasGps ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-slate-800">
                  <MapPin className="h-4 w-4 text-teal-700 shrink-0" />
                  <span className="font-mono-tabular font-semibold" dir="ltr">
                    {report.gpsLat.toFixed(6)}, {report.gpsLng.toFixed(6)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums text-slate-500">
                    دقة ±{Math.round(report.gpsAccuracy)} م
                  </span>
                </div>
                <a
                  href={`https://maps.google.com/?q=${report.gpsLat},${report.gpsLng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-slate-100"
                >
                  <span>فتح على الخريطة</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500">
                لم يلتقط المندوب إحداثيات GPS لهذا النموذج.
              </p>
            )}
          </div>

          <div className="border-b border-slate-200 pb-6 space-y-3">
            <h3 className="font-display text-sm font-bold text-slate-900">
              {isPersonalStop
                ? 'التبرير الصوتي والملاحظات'
                : 'الملاحظات الفنية والمالية (الصوتية والنصية)'}
            </h3>

            {report.hasVoiceNote && (
              <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-teal-900">
                  <Mic className="h-4 w-4 text-teal-700" />
                  <span>
                    {isPersonalStop
                      ? 'التبرير الصوتي للتوقف'
                      : VOICE_CATEGORY_LABELS[
                          (report.voiceNoteCategory as VoiceNoteCategory) || 'both'
                        ]}
                    {report.voiceNoteDurationSec > 0
                      ? ` · ${report.voiceNoteDurationSec} ثانية`
                      : ''}
                  </span>
                </div>
                {loadingVoice ? (
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>جاري تحميل التسجيل الصوتي...</span>
                  </div>
                ) : voiceNote?.dataUrl ? (
                  <audio controls src={voiceNote.dataUrl} className="w-full" />
                ) : (
                  <p className="text-xs text-slate-500">تعذر تشغيل المقطع الصوتي.</p>
                )}
              </div>
            )}

            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
              {report.notes || (!report.hasVoiceNote ? 'لا توجد ملاحظات مسجلة.' : '')}
            </p>
          </div>

          {(!isPersonalStop || report.photoCount > 0) && (
            <div className="border-b border-slate-200 pb-6">
              <h3 className="font-display text-sm font-bold text-slate-900">
                {isShopClosed
                  ? `صور المحل المغلق (${report.photoCount})`
                  : `صور الفاتورة (${report.photoCount})`}
              </h3>
              {loadingPhotos ? (
                <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري تحميل الصور...</span>
                </div>
              ) : photos.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  {isShopClosed
                    ? 'لا توجد صور مرفقة للمحل المغلق.'
                    : 'لا توجد صور فواتير مرفقة.'}
                </p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {photos.map((p, i) => (
                    <a
                      key={p.id}
                      href={p.dataUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                    >
                      <img
                        src={p.dataUrl}
                        alt={
                          p.caption ||
                          (isShopClosed ? `صورة المحل المغلق ${i + 1}` : `صورة فاتورة ${i + 1}`)
                        }
                        referrerPolicy="no-referrer"
                        className="h-48 w-full object-cover"
                      />
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {canReview ? (
            <form onSubmit={handleSaveReview} className="space-y-4">
              <h3 className="font-display text-sm font-bold text-slate-900">
                قرار وملاحظات المشرف
              </h3>

              <div className="grid grid-cols-2 gap-3">
                {(['pending', 'approved'] as ReviewStatus[]).map((statusKey) => {
                  const active = reviewStatus === statusKey;
                  return (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setReviewStatus(statusKey)}
                      className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? statusKey === 'approved'
                            ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                            : 'border-amber-700 bg-amber-50 text-amber-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {statusKey === 'approved' && <CheckCircle2 className="h-4 w-4" />}
                      {statusKey === 'pending' && <Clock className="h-4 w-4" />}
                      <span>{REVIEW_STATUS_LABELS[statusKey]}</span>
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  توجيهات أو ملاحظات المشرف للمندوب
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={supervisorNotes}
                  onChange={(e) => setSupervisorNotes(e.target.value)}
                  placeholder="مثال: تم اعتماد التقرير ومراجعة البيانات..."
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] flex-1 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ المراجعة'}
                </button>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>حذف التقرير</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDelete}
                      className="min-h-[44px] rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      تأكيد الحذف
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[44px] rounded-xl border border-slate-200 px-3 py-2.5 text-xs text-slate-600"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>
            </form>
          ) : (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-500">حالة الاعتماد الحالية</p>
              <p className="text-sm font-bold text-slate-900">
                {REVIEW_STATUS_LABELS[report.reviewStatus] || report.reviewStatus}
              </p>
              {report.supervisorNotes && (
                <p className="mt-1 whitespace-pre-wrap text-xs text-slate-700">
                  ملاحظات المشرف: {report.supervisorNotes}
                </p>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
