import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Mic,
  Navigation,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteSyncedJourney,
  fetchJourneyMedia,
  updateJourneyReview,
} from '../lib/syncService';
import {
  ACTIVE_MOVEMENT_TX_LABELS,
  JOURNEY_EVENT_LABELS,
  REVIEW_STATUS_LABELS,
  SERVICE_CATEGORY_LABELS,
  formatClientTypeLabel,
  type JourneyEventSummary,
  type JourneyGpsPoint,
  type JourneyMediaRef,
  type JourneyReport,
  type UserRole,
} from '../types/field';

interface JourneyMediaPlayerProps {
  journeyId: string;
  mediaRef: JourneyMediaRef;
}

const JourneyMediaPlayer: React.FC<JourneyMediaPlayerProps> = ({ journeyId, mediaRef }) => {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    fetchJourneyMedia(journeyId, mediaRef.mediaId)
      .then((res) => {
        if (active) setDataUrl(res.dataUrl);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [journeyId, mediaRef.mediaId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span>جاري تحميل {mediaRef.caption || 'المرفق'}...</span>
      </div>
    );
  }

  if (error || !dataUrl) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
        تعذر تحميل المرفق ({mediaRef.caption || mediaRef.kind}).
      </div>
    );
  }

  if (mediaRef.kind === 'voice') {
    return (
      <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-teal-900">
          <Mic className="h-3.5 w-3.5 text-teal-700" />
          <span>
            {mediaRef.caption || 'تسجيل صوتي'}
            {mediaRef.durationSec > 0 ? ` · ${mediaRef.durationSec} ثانية` : ''}
          </span>
        </div>
        <audio controls src={dataUrl} className="w-full" />
      </div>
    );
  }

  if (mediaRef.kind === 'video') {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Film className="h-3.5 w-3.5 text-teal-700" />
          <span>
            {mediaRef.caption || 'فيديو قصير'}
            {mediaRef.durationSec > 0 ? ` · ${mediaRef.durationSec} ثانية` : ''}
          </span>
        </div>
        <video controls src={dataUrl} className="max-h-60 w-full rounded-lg bg-black" />
      </div>
    );
  }

  return (
    <a
      href={dataUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="group block overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      <img
        src={dataUrl}
        alt={mediaRef.caption || 'مستند مرفق'}
        className="h-44 w-full object-cover transition-transform group-hover:scale-[1.01]"
      />
      <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1">
          <ImageIcon className="h-3.5 w-3.5 text-teal-700" />
          <span>{mediaRef.caption || 'صورة مستند'}</span>
        </span>
        <ExternalLink className="h-3 w-3 text-slate-400" />
      </div>
    </a>
  );
};

function GpsBadgeRow({ point, label }: { point: JourneyGpsPoint; label: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2 text-slate-700">
        <MapPin className="h-3.5 w-3.5 text-teal-700 shrink-0" />
        <span className="font-semibold text-slate-900">{label}:</span>
        <span className="font-mono-tabular">
          {new Date(point.timestampIso).toLocaleString('ar-SY')}
        </span>
        {point.hasGps ? (
          <span className="font-mono-tabular text-slate-500" dir="ltr">
            ({point.gpsLat.toFixed(5)}, {point.gpsLng.toFixed(5)})
          </span>
        ) : (
          <span className="text-slate-400">(بدون GPS)</span>
        )}
      </div>
      {point.hasGps && (
        <a
          href={`https://maps.google.com/?q=${point.gpsLat},${point.gpsLng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
        >
          <span>خريطة</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}

interface JourneyDetailDrawerProps {
  journey: JourneyReport | null;
  userRole?: UserRole;
  onClose: () => void;
  onUpdated: () => void;
}

export const JourneyDetailDrawer: React.FC<JourneyDetailDrawerProps> = ({
  journey,
  userRole,
  onClose,
  onUpdated,
}) => {
  const [reviewStatus, setReviewStatus] = useState<'pending' | 'approved'>('pending');
  const [supervisorNotes, setSupervisorNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!journey) return;
    setReviewStatus(journey.reviewStatus === 'approved' ? 'approved' : 'pending');
    setSupervisorNotes(journey.supervisorNotes || '');
    setConfirmDelete(false);
    setError(null);
  }, [journey]);

  if (!journey) return null;

  const canReview = userRole === 'admin' || userRole === 'supervisor';

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReview) return;
    setSaving(true);
    setError(null);
    try {
      await updateJourneyReview(journey.id, reviewStatus, supervisorNotes);
      onUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المراجعة.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!canReview) return;
    setSaving(true);
    setError(null);
    try {
      await deleteSyncedJourney(journey.id);
      onUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الرحلة.');
    } finally {
      setSaving(false);
    }
  };

  const renderEventCard = (ev: JourneyEventSummary, idx: number) => {
    const label = JOURNEY_EVENT_LABELS[ev.type] || ev.type;
    return (
      <div key={ev.id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-teal-700 font-mono-tabular text-xs font-bold text-white">
              {idx + 1}
            </span>
            <h4 className="font-display text-sm font-bold text-slate-900">{label}</h4>
          </div>
          <span className="font-mono-tabular text-xs text-slate-500">
            {new Date(ev.timestampIso).toLocaleString('ar-SY')}
          </span>
        </div>

        <GpsBadgeRow
          label="موقع الحركة"
          point={{
            hasGps: ev.hasGps,
            gpsLat: ev.gpsLat,
            gpsLng: ev.gpsLng,
            gpsAccuracy: ev.gpsAccuracy,
            timestampIso: ev.timestampIso,
          }}
        />

        {ev.type === 'active_movement' && (
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold text-slate-900 text-sm">
                  {ev.clientName || 'عميل غير محدد'}
                </p>
                <p className="mt-0.5 text-slate-600">
                  {ev.clientAccountCode && (
                    <>
                      <span className="font-mono-tabular font-semibold">
                        رمز: {ev.clientAccountCode}
                      </span>
                      <span className="mx-1.5">·</span>
                    </>
                  )}
                  {ev.clientType && (
                    <span>
                      {formatClientTypeLabel(
                        ev.clientType as Parameters<typeof formatClientTypeLabel>[0],
                        ev.clientTypeCustom
                      )}
                    </span>
                  )}
                  {ev.governorate && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span>{ev.governorate}</span>
                    </>
                  )}
                  {ev.area && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span>{ev.area}</span>
                    </>
                  )}
                </p>
              </div>
              {ev.clientPhone && (
                <span className="font-mono-tabular text-slate-700" dir="ltr">
                  {ev.clientPhone}
                </span>
              )}
            </div>

            {ev.transactions && ev.transactions.length > 0 && (
              <div className="border-t border-slate-200 pt-2.5 space-y-1.5">
                <p className="font-semibold text-slate-800">الحركات المالية:</p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {ev.transactions.map((t, tIdx) => (
                    <div
                      key={`${ev.id}_tx_${tIdx}`}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2"
                    >
                      <span className="font-semibold text-slate-700">
                        {ACTIVE_MOVEMENT_TX_LABELS[t.type]}
                      </span>
                      <span className="font-mono-tabular font-bold text-teal-800" dir="ltr">
                        {t.amount.toLocaleString('en-US')} {t.currency === 'USD' ? '$' : 'ل.س'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {ev.type === 'service' && ev.serviceType && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="text-slate-500">نوع الخدمة: </span>
            <span className="font-bold text-slate-900">
              {ev.serviceType === 'other' && ev.serviceTypeCustom
                ? ev.serviceTypeCustom
                : SERVICE_CATEGORY_LABELS[ev.serviceType]}
            </span>
          </div>
        )}

        {ev.notes && (
          <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{ev.notes}</p>
        )}

        {ev.voiceMedia && <JourneyMediaPlayer journeyId={journey.id} mediaRef={ev.voiceMedia} />}

        {ev.photoMedia && ev.photoMedia.length > 0 && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {ev.photoMedia.map((pm) => (
              <JourneyMediaPlayer key={pm.mediaId} journeyId={journey.id} mediaRef={pm} />
            ))}
          </div>
        )}

        {ev.videoMedia && <JourneyMediaPlayer journeyId={journey.id} mediaRef={ev.videoMedia} />}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-2xl flex-col bg-slate-50 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-0.5 font-mono-tabular text-xs font-bold text-white">
                <Navigation className="h-3.5 w-3.5" />
                <span>{journey.tripCode}</span>
              </span>
              <h2 className="truncate font-display text-lg font-bold text-slate-900">
                رحلة المندوب: {journey.repName}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              <span>{journey.governorate || '—'}</span>
              <span className="mx-1.5">·</span>
              <span className="font-mono-tabular">
                {new Date(journey.startedAtIso).toLocaleString('ar-SY')}
              </span>
              {journey.supervisorName && (
                <>
                  <span className="mx-1.5">·</span>
                  <span>المشرف: {journey.supervisorName}</span>
                </>
              )}
              {journey.accountantName && (
                <>
                  <span className="mx-1.5">·</span>
                  <span>المحاسب: {journey.accountantName}</span>
                </>
              )}
            </p>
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

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Start Block */}
          <div className="space-y-3 rounded-2xl border border-teal-200 bg-white p-4">
            <h3 className="font-display text-sm font-bold text-teal-900">بداية الرحلة</h3>
            <GpsBadgeRow point={journey.startPoint} label="نقطة الانطلاق" />
            {journey.startVoiceMedia && (
              <JourneyMediaPlayer journeyId={journey.id} mediaRef={journey.startVoiceMedia} />
            )}
          </div>

          {/* Events Timeline */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                تفاصيل الحركات المسجلة ({journey.events.length})
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">
                صوت: {journey.audioCount} · صور: {journey.photoCount} · فيديو: {journey.videoCount}
              </span>
            </div>
            {journey.events.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                لم يتم تسجيل حركات إضافية بين بدء وإنهاء الرحلة.
              </div>
            ) : (
              journey.events.map((ev, idx) => renderEventCard(ev, idx))
            )}
          </div>

          {/* End Block */}
          {(journey.endPoint || journey.endVoiceMedia) && (
            <div className="space-y-3 rounded-2xl border border-slate-300 bg-white p-4">
              <h3 className="font-display text-sm font-bold text-slate-900">نهاية الرحلة</h3>
              {journey.endPoint && (
                <GpsBadgeRow point={journey.endPoint} label="نقطة الإنهاء" />
              )}
              {journey.endVoiceMedia && (
                <JourneyMediaPlayer journeyId={journey.id} mediaRef={journey.endVoiceMedia} />
              )}
            </div>
          )}

          {/* Review Block */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            {canReview ? (
              <form onSubmit={handleSaveReview} className="space-y-4">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  قرار وملاحظات المشرف
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  {(['pending', 'approved'] as const).map((statusKey) => {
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
                        {statusKey === 'approved' ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <Clock className="h-4 w-4" />
                        )}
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
                    placeholder="أضف ملاحظاتك حول مسار الرحلة..."
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                {error && (
                  <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {error}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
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
                      <span>حذف الرحلة</span>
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
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500">حالة اعتماد الرحلة</p>
                <p className="text-sm font-bold text-slate-900">
                  {REVIEW_STATUS_LABELS[journey.reviewStatus] || journey.reviewStatus}
                </p>
                {journey.supervisorNotes && (
                  <p className="mt-1 whitespace-pre-wrap text-xs text-slate-700">
                    ملاحظات المشرف: {journey.supervisorNotes}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
