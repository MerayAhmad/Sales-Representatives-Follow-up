import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Mic,
  Save,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { generateClientReportId, saveOutboxReport } from '../lib/offlineDb';
import { syncSingleOutboxReport } from '../lib/syncService';
import type { LocalOutboxReport, UserProfile, VoiceNoteDraft } from '../types/field';

interface PersonalStopFormProps {
  user: UserProfile;
  isOnline: boolean;
  initialDraft?: LocalOutboxReport | null;
  onSaved: (outcome: 'draft' | 'queued' | 'synced', message: string) => void;
  onCancelEdit?: () => void;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PersonalStopForm: React.FC<PersonalStopFormProps> = ({
  user,
  isOnline,
  initialDraft,
  onSaved,
  onCancelEdit,
}) => {
  const [clientReportId] = useState(
    () => initialDraft?.clientReportId || generateClientReportId(user.uid)
  );

  const [hasGps, setHasGps] = useState(initialDraft?.hasGps ?? false);
  const [gpsLat, setGpsLat] = useState<number>(initialDraft?.gpsLat ?? 0);
  const [gpsLng, setGpsLng] = useState<number>(initialDraft?.gpsLng ?? 0);
  const [gpsAccuracy, setGpsAccuracy] = useState<number>(initialDraft?.gpsAccuracy ?? 0);
  const [visitedAtIso, setVisitedAtIso] = useState<string>(initialDraft?.visitedAtIso || '');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [voiceNote, setVoiceNote] = useState<VoiceNoteDraft | null>(
    initialDraft?.voiceNote || null
  );
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  const [notes, setNotes] = useState(initialDraft?.notes || '');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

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
        setVisitedAtIso(new Date().toISOString());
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

  const stopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setVoiceError(null);
    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError('المتصفح الحالي لا يدعم التسجيل الصوتي المباشر.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;

      const preferredMime = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, {
        ...(preferredMime ? { mimeType: preferredMime } : {}),
        audioBitsPerSecond: 16000,
      });

      audioChunksRef.current = [];
      let elapsed = 0;
      setRecordSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        audioStreamRef.current = null;

        const actualMime = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: actualMime });
        if (blob.size === 0) {
          setVoiceError('لم يتم التقاط أي صوت. يرجى المحاولة مرة أخرى.');
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          if (dataUrl.length > 890000) {
            setVoiceError(
              'حجم التسجيل الصوتي تجاوز الحد المسموح للحفظ، يرجى تسجيل تبرير أقصر (حتى ٥ دقائق).'
            );
            return;
          }
          setVoiceNote({
            dataUrl,
            mimeType: actualMime,
            durationSec: Math.max(1, elapsed),
            category: 'both',
            sizeKb: Math.round(blob.size / 1024),
          });
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setIsRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        elapsed += 1;
        setRecordSeconds(elapsed);
        if (elapsed >= 300) {
          stopRecording();
        }
      }, 1000);
    } catch {
      setVoiceError('يرجى السماح بالوصول إلى الميكروفون لتسجيل التبرير الصوتي.');
    }
  };

  const handleSave = async (mode: 'draft' | 'submit') => {
    setFormError(null);
    if (isRecording) {
      setFormError('يرجى إيقاف التسجيل الصوتي أولاً قبل الحفظ أو الإرسال.');
      return;
    }

    if (mode === 'submit' && !hasGps) {
      setFormError('يرجى تسجيل الموقع الجغرافي (GPS) مع التاريخ والوقت قبل الإرسال.');
      return;
    }

    if (mode === 'submit' && !voiceNote && notes.trim().length === 0) {
      setFormError('يرجى تسجيل تبرير صوتي للتوقف قبل الإرسال.');
      return;
    }

    setSubmitting(true);
    try {
      const targetState = mode === 'draft' ? 'draft' : 'pending_sync';
      const resolvedTime = visitedAtIso || new Date().toISOString();
      const payload: LocalOutboxReport = {
        clientReportId,
        reportCategory: 'personal_stop',
        visitOutcomeType: '',
        noFinancialReasons: [],
        repId: user.uid,
        repName: user.fullName,
        governorate: user.governorate || 'دمشق',
        area: '',
        clientName: 'توقف لأسباب خاصة',
        clientType: 'doctor',
        clientPhone: '',
        financialTypes: [],
        invoiceAmount: 0,
        invoiceCurrency: 'SYP',
        voiceNote,
        notes: notes.trim().slice(0, 1500),
        hasGps,
        gpsLat,
        gpsLng,
        gpsAccuracy,
        photos: [],
        visitedAtIso: resolvedTime,
        syncState: targetState,
        updatedAtIso: new Date().toISOString(),
      };

      await saveOutboxReport(payload);

      if (mode === 'draft') {
        onSaved('draft', 'تم حفظ إشعار التوقف كمسودة محلية.');
        return;
      }

      if (isOnline) {
        const syncedOk = await syncSingleOutboxReport(payload, user);
        if (syncedOk) {
          onSaved('synced', 'تم إرسال إشعار التوقف لأسباب خاصة ومزامنته بنجاح.');
          return;
        }
      }

      onSaved(
        'queued',
        'تم حفظ إشعار التوقف محلياً، وسيتم إرساله تلقائياً فور توفر الإنترنت.'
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
            {initialDraft ? 'تعديل إشعار توقف لأسباب خاصة' : 'توقف لأسباب خاصة'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            <span>المندوب: {user.fullName}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>التقاط الموقع الجغرافي والتاريخ والوقت وتبرير صوتي</span>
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

      {/* 1. الموقع الجغرافي والوقت والتاريخ */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            ١- الموقع الجغرافي والوقت والتاريخ (GPS) <span className="text-red-600">*</span>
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
                ? 'جاري التقاط الموقع والوقت...'
                : hasGps
                ? 'تحديث الموقع والوقت (GPS)'
                : 'تسجيل الموقع والوقت (GPS)'}
            </span>
          </button>

          {hasGps && (
            <div className="flex flex-1 flex-col gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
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
              {visitedAtIso && (
                <div className="flex items-center gap-2 border-t border-teal-200/70 pt-2 text-teal-900">
                  <Clock className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                  <span className="font-semibold">وقت وتاريخ التوقف:</span>
                  <span className="font-mono-tabular">
                    {new Date(visitedAtIso).toLocaleString('ar-SY', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {gpsError && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            {gpsError}
          </p>
        )}
      </section>

      {/* 2. التبرير الصوتي */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            ٢- تسجيل تبرير صوتي للتوقف <span className="text-red-600">*</span>
          </h3>
          <span className="text-xs text-slate-500">يصل مباشرة للمشرف والمحاسب</span>
        </div>

        <div className="mt-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            {!voiceNote ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                {!isRecording ? (
                  <button
                    type="button"
                    onClick={startRecording}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
                  >
                    <Mic className="h-4 w-4" />
                    <span>بدء تسجيل التبرير الصوتي</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    <Square className="h-4 w-4 fill-current" />
                    <span>إيقاف التسجيل وحفظ التبرير</span>
                  </button>
                )}

                <span className="font-mono-tabular text-xs font-semibold text-slate-700">
                  {isRecording
                    ? `جاري التسجيل... ${formatSeconds(recordSeconds)} / 05:00`
                    : 'الحد الأقصى للمقطع ٥ دقائق'}
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-teal-800">
                    تم تسجيل التبرير الصوتي (
                    <span className="font-mono-tabular">
                      {formatSeconds(voiceNote.durationSec)}
                    </span>
                    )
                  </span>
                  <button
                    type="button"
                    onClick={() => setVoiceNote(null)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>حذف وإعادة التسجيل</span>
                  </button>
                </div>
                <audio controls src={voiceNote.dataUrl} className="w-full" />
              </div>
            )}

            {voiceError && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {voiceError}
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-800">
              ملاحظات نصية إضافية (اختياري)
            </label>
            <textarea
              rows={2}
              maxLength={1500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظة مختصرة حول سبب التوقف..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {formError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {formError}
        </div>
      )}

      <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row">
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSave('submit')}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span>{isOnline ? 'إرسال إشعار التوقف الآن' : 'حفظ للإرسال عند توفر الإنترنت'}</span>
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
