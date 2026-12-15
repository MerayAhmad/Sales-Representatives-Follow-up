import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  Crosshair,
  ExternalLink,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Mic,
  Save,
  Send,
  Square,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  compressImageToDataUrl,
  generateClientRecordId,
  generateClientReportId,
  saveOutboxClient,
  saveOutboxReport,
} from '../lib/offlineDb';
import { syncSingleOutboxClient, syncSingleOutboxReport } from '../lib/syncService';
import {
  ACTIVE_CLIENT_TYPE_OPTIONS,
  CLIENT_TYPE_LABELS,
  CURRENCY_LABELS,
  FINANCIAL_TYPE_OPTIONS,
  NO_FINANCIAL_REASON_OPTIONS,
  SYRIAN_GOVERNORATES,
  VOICE_CATEGORY_LABELS,
  type ActiveClientType,
  type ClientRecord,
  type ClientType,
  type FinancialTransactionType,
  type InvoiceCurrency,
  type LocalOutboxClient,
  type LocalOutboxReport,
  type NoFinancialReason,
  type UserProfile,
  type VisitOutcomeType,
  type VisitPhotoDraft,
  type VoiceNoteCategory,
  type VoiceNoteDraft,
} from '../types/field';

interface VisitFormProps {
  user: UserProfile;
  isOnline: boolean;
  clients: ClientRecord[];
  preselectedClient?: ClientRecord | null;
  initialDraft?: LocalOutboxReport | null;
  onSaved: (outcome: 'draft' | 'queued' | 'synced', message: string) => void;
  onClientsChanged: () => Promise<void>;
  onCancelEdit?: () => void;
}

function normalizeToActiveClientType(t?: ClientType): ActiveClientType {
  if (t === 'doctor' || t === 'vet_clinic') return 'doctor';
  if (t === 'breeder' || t === 'poultry_farm' || t === 'livestock_farm') return 'breeder';
  return 'pharmacy';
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

export const VisitForm: React.FC<VisitFormProps> = ({
  user,
  isOnline,
  clients,
  preselectedClient,
  initialDraft,
  onSaved,
  onClientsChanged,
  onCancelEdit,
}) => {
  const [clientReportId] = useState(
    () => initialDraft?.clientReportId || generateClientReportId(user.uid)
  );

  // Determine initial client selection mode
  const initialSelectedClientId =
    initialDraft?.clientId || preselectedClient?.id || '';
  const initialSelectedClientObj =
    clients.find((c) => c.id === initialSelectedClientId) || preselectedClient || null;

  const [clientMode, setClientMode] = useState<'existing' | 'new'>(() => {
    if (initialSelectedClientObj) return 'existing';
    if (initialDraft) return 'new';
    return clients.length > 0 ? 'existing' : 'new';
  });
  const [selectedClientId, setSelectedClientId] = useState<string>(
    initialSelectedClientObj?.id || ''
  );
  const [saveNewClientToDirectory, setSaveNewClientToDirectory] = useState(true);

  // 1-5: Client basic info
  const [clientName, setClientName] = useState(
    initialSelectedClientObj?.clientName || initialDraft?.clientName || ''
  );
  const [clientType, setClientType] = useState<ActiveClientType>(() =>
    normalizeToActiveClientType(
      initialSelectedClientObj?.clientType || initialDraft?.clientType || 'doctor'
    )
  );
  const [clientPhone, setClientPhone] = useState(
    initialSelectedClientObj?.clientPhone || initialDraft?.clientPhone || ''
  );
  const [governorate, setGovernorate] = useState(
    initialSelectedClientObj?.governorate ||
      initialDraft?.governorate ||
      user.governorate ||
      SYRIAN_GOVERNORATES[0]
  );
  const [area, setArea] = useState(
    initialSelectedClientObj?.area || initialDraft?.area || ''
  );

  // 6: GPS & Visit Timestamp (captured during the visit only)
  const [hasGps, setHasGps] = useState(initialDraft?.hasGps ?? false);
  const [gpsLat, setGpsLat] = useState<number>(initialDraft?.gpsLat ?? 0);
  const [gpsLng, setGpsLng] = useState<number>(initialDraft?.gpsLng ?? 0);
  const [gpsAccuracy, setGpsAccuracy] = useState<number>(initialDraft?.gpsAccuracy ?? 0);
  const [visitedAtIso, setVisitedAtIso] = useState<string>(initialDraft?.visitedAtIso || '');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // 7-8: Combo Box Outcome (زيارة مع حركة مالية vs زيارة بدون حركة مالية)
  const [visitOutcomeType, setVisitOutcomeType] = useState<Exclude<VisitOutcomeType, ''>>(() => {
    if (initialDraft?.visitOutcomeType === 'without_financial') return 'without_financial';
    return 'with_financial';
  });

  // With Financial state
  const [financialTypes, setFinancialTypes] = useState<FinancialTransactionType[]>(
    initialDraft?.financialTypes || []
  );
  const [invoiceAmount, setInvoiceAmount] = useState<string>(
    initialDraft && initialDraft.invoiceAmount > 0 ? String(initialDraft.invoiceAmount) : ''
  );
  const [invoiceCurrency, setInvoiceCurrency] = useState<InvoiceCurrency>(
    initialDraft?.invoiceCurrency || 'SYP'
  );

  // Without Financial state
  const [noFinancialReasons, setNoFinancialReasons] = useState<NoFinancialReason[]>(
    initialDraft?.noFinancialReasons || []
  );

  // Photos (Invoice photos when with_financial, OR closed shop photo when shop_closed is checked)
  const [photos, setPhotos] = useState<VisitPhotoDraft[]>(initialDraft?.photos || []);
  const [photoBusy, setPhotoBusy] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Voice Note (Technical or Financial) + Optional text note
  const [voiceCategory, setVoiceCategory] = useState<VoiceNoteCategory>(
    initialDraft?.voiceNote?.category || 'both'
  );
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

  const isLockedRegisteredClient = clientMode === 'existing' && Boolean(selectedClientId);
  const isShopClosedChecked =
    visitOutcomeType === 'without_financial' && noFinancialReasons.includes('shop_closed');

  // Cleanup active mic stream on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleSelectExistingClient = (id: string) => {
    setSelectedClientId(id);
    const chosen = clients.find((c) => c.id === id);
    if (!chosen) return;
    setClientName(chosen.clientName);
    setClientType(normalizeToActiveClientType(chosen.clientType));
    setClientPhone(chosen.clientPhone || '');
    setGovernorate(chosen.governorate || user.governorate || SYRIAN_GOVERNORATES[0]);
    setArea(chosen.area || '');
  };

  const switchToNewClientMode = () => {
    setClientMode('new');
    setSelectedClientId('');
    setClientName('');
    setClientType('doctor');
    setClientPhone('');
    setGovernorate(user.governorate || SYRIAN_GOVERNORATES[0]);
    setArea('');
    setSaveNewClientToDirectory(true);
  };

  const switchToExistingClientMode = () => {
    setClientMode('existing');
    if (clients.length > 0 && !selectedClientId) {
      handleSelectExistingClient(clients[0].id);
    }
  };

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

  const toggleFinancialType = (type: FinancialTransactionType) => {
    setFinancialTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type]
    );
  };

  const toggleNoFinancialReason = (reason: NoFinancialReason) => {
    setNoFinancialReasons((prev) => {
      const next = prev.includes(reason)
        ? prev.filter((item) => item !== reason)
        : [...prev, reason];
      if (reason === 'shop_closed' && prev.includes('shop_closed')) {
        setPhotos([]);
      }
      return next;
    });
  };

  const handleOutcomeComboChange = (nextOutcome: Exclude<VisitOutcomeType, ''>) => {
    if (nextOutcome === visitOutcomeType) return;
    setVisitOutcomeType(nextOutcome);
    setPhotos([]);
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
      setVoiceError('المتصفح الحالي لا يدعم التسجيل الصوتي المباشر. يمكنك كتابة الملاحظات أدناه.');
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
              'حجم التسجيل الصوتي تجاوز الحد المسموح للحفظ، يرجى تسجيل رسالة أقصر (حتى ٥ دقائق).'
            );
            return;
          }
          setVoiceNote({
            dataUrl,
            mimeType: actualMime,
            durationSec: Math.max(1, elapsed),
            category: voiceCategory,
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
      setVoiceError('يرجى السماح بالوصول إلى الميكروفون من إعدادات المتصفح لتسجيل الملاحظة الصوتية.');
    }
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
    const caption = isShopClosedChecked ? 'صورة المحل المغلق' : 'صورة الفاتورة';
    try {
      const remaining = 3 - photos.length;
      const toProcess = files.slice(0, remaining);
      const compressed: VisitPhotoDraft[] = [];
      for (const file of toProcess) {
        const draft = await compressImageToDataUrl(file, caption);
        compressed.push(draft);
      }
      setPhotos((prev) => [...prev, ...compressed]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر إرفاق الصورة.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSave = async (mode: 'draft' | 'submit') => {
    setFormError(null);

    if (isRecording) {
      setFormError('يرجى إيقاف التسجيل الصوتي أولاً قبل الحفظ أو الإرسال.');
      return;
    }

    if (clientMode === 'existing' && !selectedClientId) {
      setFormError('يرجى اختيار العميل من القائمة المنسدلة أو الضغط على عميل جديد.');
      return;
    }

    if (clientName.trim().length < 2) {
      setFormError('يرجى إدخال اسم العميل (حرفان على الأقل).');
      return;
    }

    if (mode === 'submit') {
      if (visitOutcomeType === 'with_financial' && financialTypes.length === 0) {
        setFormError('يرجى اختيار نوع الحركة المالية (فاتورة نقدي / دين / من حساب).');
        return;
      }
      if (visitOutcomeType === 'without_financial' && noFinancialReasons.length === 0) {
        setFormError('يرجى اختيار أحد خيارات الزيارة بدون حركة مالية.');
        return;
      }
    }

    const effectiveFinancialTypes =
      visitOutcomeType === 'with_financial' ? financialTypes : [];
    const parsedAmount =
      visitOutcomeType === 'with_financial' ? Math.max(0, Number(invoiceAmount) || 0) : 0;
    const effectiveReasons =
      visitOutcomeType === 'without_financial' ? noFinancialReasons : [];
    const effectivePhotos =
      visitOutcomeType === 'with_financial' || isShopClosedChecked ? photos : [];

    const cleanVoiceNote: VoiceNoteDraft | null = voiceNote
      ? { ...voiceNote, category: voiceCategory }
      : null;

    setSubmitting(true);
    try {
      let effectiveClientId = selectedClientId;

      if (clientMode === 'new' && saveNewClientToDirectory && mode === 'submit') {
        const now = new Date().toISOString();
        const newClientId = generateClientRecordId(user.uid);
        effectiveClientId = newClientId;
        const newClient: LocalOutboxClient = {
          id: newClientId,
          accountCode: '',
          repId: user.uid,
          repName: user.fullName,
          supervisorId: user.supervisorId || null,
          supervisorName: user.supervisorName || '',
          accountantId: user.accountantId || null,
          accountantName: user.accountantName || '',
          clientName: clientName.trim().slice(0, 120),
          clientType,
          clientPhone: clientPhone.trim().slice(0, 30),
          governorate,
          area: area.trim().slice(0, 100),
          debtBalanceUsd: 0,
          hasGps: false,
          gpsLat: 0,
          gpsLng: 0,
          gpsAccuracy: 0,
          createdAt: now,
          updatedAt: now,
          syncState: 'pending_sync',
        };
        await saveOutboxClient(newClient);
        if (isOnline) {
          await syncSingleOutboxClient(newClient);
        }
        await onClientsChanged();
      }

      const targetState = mode === 'draft' ? 'draft' : 'pending_sync';
      const resolvedVisitTime = visitedAtIso || new Date().toISOString();
      const payload: LocalOutboxReport = {
        clientReportId,
        clientId: effectiveClientId || undefined,
        reportCategory: 'visit',
        visitOutcomeType,
        noFinancialReasons: effectiveReasons,
        repId: user.uid,
        repName: user.fullName,
        governorate,
        area: area.trim().slice(0, 100),
        clientName: clientName.trim().slice(0, 120),
        clientType,
        clientPhone: clientPhone.trim().slice(0, 30),
        financialTypes: effectiveFinancialTypes,
        invoiceAmount: parsedAmount,
        invoiceCurrency,
        voiceNote: cleanVoiceNote,
        notes: notes.trim().slice(0, 1500),
        hasGps,
        gpsLat,
        gpsLng,
        gpsAccuracy,
        photos: effectivePhotos,
        visitedAtIso: resolvedVisitTime,
        syncState: targetState,
        updatedAtIso: new Date().toISOString(),
      };

      await saveOutboxReport(payload);

      if (mode === 'draft') {
        onSaved('draft', 'تم حفظ التقرير كمسودة محلية على الهاتف.');
        return;
      }

      if (isOnline) {
        const syncedOk = await syncSingleOutboxReport(payload, user);
        if (syncedOk) {
          onSaved('synced', 'تم إرسال استمارة إثبات الزيارة ومزامنتها بنجاح.');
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

  const renderPhotoUploadBlock = (title: string, helperText: string) => (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <p className="text-xs text-slate-500">{helperText}</p>
        </div>
        <span className="text-xs font-semibold text-slate-600 tabular-nums">
          {photos.length} / 3
        </span>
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

      <div className="mt-3 flex flex-wrap gap-3">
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
              className="overflow-hidden rounded-xl border border-slate-200 bg-white"
            >
              <img
                src={photo.dataUrl}
                alt={photo.caption || `صورة مرفقة ${index + 1}`}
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
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            {initialDraft ? 'تعديل استمارة الزيارة الميدانية' : 'استمارة زيارة ميدانية جديدة'}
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-slate-900">
            ٠١. بيانات العميل والمنطقة
          </h3>

          {clients.length > 0 && (
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={switchToExistingClientMode}
                className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  clientMode === 'existing'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                اختيار من عملائي ({clients.length})
              </button>
              <button
                type="button"
                onClick={switchToNewClientMode}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  clientMode === 'new'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>عميل جديد</span>
              </button>
            </div>
          )}
        </div>

        {clientMode === 'existing' && clients.length > 0 && (
          <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/50 p-4">
            <label className="block text-sm font-semibold text-slate-900">
              اختر اسم العميل من قائمتك <span className="text-red-600">*</span>
            </label>
            <select
              value={selectedClientId}
              onChange={(e) => handleSelectExistingClient(e.target.value)}
              className="mt-2 min-h-[46px] w-full rounded-xl border border-teal-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              <option value="">-- اختر العميل --</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.clientName} — {CLIENT_TYPE_LABELS[c.clientType]} ({c.governorate}
                  {c.area ? ` / ${c.area}` : ''})
                </option>
              ))}
            </select>
            {selectedClientId && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-teal-900">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>تم جلب البيانات الأساسية الثابتة للعميل ولا يمكن تعديلها من النموذج.</span>
              </p>
            )}
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* 1- اسم العميل */}
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-800">
              ١- اسم العميل <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              maxLength={120}
              readOnly={isLockedRegisteredClient}
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="اسم الطبيب أو المربي أو الصيدلية"
              className={`mt-1.5 min-h-[44px] w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none ${
                isLockedRegisteredClient
                  ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-700'
                  : 'border-slate-300 bg-white text-slate-900 focus:border-teal-700'
              }`}
            />
          </div>

          {/* 2- نوع العميل: طبيب أو مربي أو صيدلية */}
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-800">
              ٢- نوع العميل <span className="text-red-600">*</span>
            </label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {ACTIVE_CLIENT_TYPE_OPTIONS.map((opt) => {
                const active = clientType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isLockedRegisteredClient}
                    onClick={() => setClientType(opt.value)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                      active
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    } disabled:cursor-not-allowed disabled:opacity-80`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3- هاتف العميل */}
          <div>
            <label className="block text-sm font-medium text-slate-800">٣- هاتف العميل</label>
            <input
              type="tel"
              maxLength={30}
              readOnly={isLockedRegisteredClient}
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder="09xxxxxxxx"
              dir="ltr"
              className={`mt-1.5 min-h-[44px] w-full rounded-xl border px-3.5 py-2.5 text-right text-sm focus:outline-none ${
                isLockedRegisteredClient
                  ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-700'
                  : 'border-slate-300 bg-white text-slate-900 focus:border-teal-700'
              }`}
            />
          </div>

          {/* 4- المحافظة */}
          <div>
            <label className="block text-sm font-medium text-slate-800">٤- المحافظة</label>
            <select
              disabled={isLockedRegisteredClient}
              value={governorate}
              onChange={(e) => setGovernorate(e.target.value)}
              className={`mt-1.5 min-h-[44px] w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none ${
                isLockedRegisteredClient
                  ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-700'
                  : 'border-slate-300 bg-white text-slate-900 focus:border-teal-700'
              }`}
            >
              {SYRIAN_GOVERNORATES.map((gov) => (
                <option key={gov} value={gov}>
                  {gov}
                </option>
              ))}
            </select>
          </div>

          {/* 5- المدينة / القرية / الحي */}
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-800">
              ٥- المدينة / القرية / الحي
            </label>
            <input
              type="text"
              maxLength={100}
              readOnly={isLockedRegisteredClient}
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="مثال: دوما / منطقة المزارع"
              className={`mt-1.5 min-h-[44px] w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none ${
                isLockedRegisteredClient
                  ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-700'
                  : 'border-slate-300 bg-white text-slate-900 focus:border-teal-700'
              }`}
            />
          </div>

          {clientMode === 'new' && (
            <div className="sm:col-span-2">
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={saveNewClientToDirectory}
                  onChange={(e) => setSaveNewClientToDirectory(e.target.checked)}
                  className="h-4 w-4 accent-teal-700"
                />
                <span>حفظ هذا العميل في قائمتي ليظهر في القائمة المنسدلة بالزيارات القادمة</span>
              </label>
            </div>
          )}
        </div>
      </section>

      {/* 02. الموقع الجغرافي GPS */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            ٦- تحديد الموقع الجغرافي (GPS)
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
                ? 'جاري تحديد الموقع والوقت...'
                : hasGps
                ? 'تحديث الموقع والوقت (GPS)'
                : 'تسجيل الموقع الجغرافي (GPS)'}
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
                  <span className="font-semibold">وقت وتاريخ الزيارة:</span>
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

      {/* 03. الحركة المالية وقيمة الفاتورة (كومبو بوكس) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="font-display text-base font-bold text-slate-900">
          ٧ و ٨- الحركة المالية وقيمة الفاتورة
        </h3>

        <div className="mt-4 space-y-5">
          <div>
            <label className="block text-sm font-medium text-slate-800">
              اختر طبيعة الزيارة <span className="text-red-600">*</span>
            </label>
            <select
              value={visitOutcomeType}
              onChange={(e) =>
                handleOutcomeComboChange(e.target.value as Exclude<VisitOutcomeType, ''>)
              }
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              <option value="with_financial">زيارة مع حركة مالية</option>
              <option value="without_financial">زيارة بدون حركة مالية</option>
            </select>
          </div>

          {visitOutcomeType === 'with_financial' ? (
            <div className="space-y-5 border-t border-slate-100 pt-4">
              <div>
                <label className="block text-sm font-medium text-slate-800">
                  نوع الحركة المالية <span className="text-red-600">*</span>
                </label>
                <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {FINANCIAL_TYPE_OPTIONS.map((opt) => {
                    const checked = financialTypes.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleFinancialType(opt.value)}
                        className={`flex min-h-[46px] items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
                          checked
                            ? 'border-teal-700 bg-teal-50 text-teal-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{opt.label}</span>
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
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-slate-800">قيمة الفاتورة</label>
                  <input
                    type="number"
                    min={0}
                    max={1000000000}
                    step="any"
                    inputMode="decimal"
                    value={invoiceAmount}
                    onChange={(e) => setInvoiceAmount(e.target.value)}
                    placeholder="0"
                    dir="ltr"
                    className="mt-1.5 min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-right font-mono-tabular text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-800">اختيار العملة</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {(['SYP', 'USD'] as InvoiceCurrency[]).map((curr) => {
                      const active = invoiceCurrency === curr;
                      return (
                        <button
                          key={curr}
                          type="button"
                          onClick={() => setInvoiceCurrency(curr)}
                          className={`min-h-[46px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                            active
                              ? 'border-teal-700 bg-teal-700 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {CURRENCY_LABELS[curr]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {renderPhotoUploadBlock(
                'إرفاق صورة الفاتورة',
                'يمكنك التقاط أو إرفاق حتى ٣ صور للفاتورة'
              )}
            </div>
          ) : (
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div>
                <label className="block text-sm font-medium text-slate-800">
                  اختر الحالة المناسبة <span className="text-red-600">*</span>
                </label>
                <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {NO_FINANCIAL_REASON_OPTIONS.map((opt) => {
                    const checked = noFinancialReasons.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleNoFinancialReason(opt.value)}
                        className={`flex min-h-[46px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors text-right ${
                          checked
                            ? 'border-teal-700 bg-teal-50 text-teal-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{opt.label}</span>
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
              </div>

              {isShopClosedChecked &&
                renderPhotoUploadBlock(
                  'تصوير المحل المغلق',
                  'يرجى التقاط صورة لواجهة المحل المغلق كإثبات للزيارة'
                )}
            </div>
          )}
        </div>
      </section>

      {/* 04. ملاحظات فنية أو مالية بالصوت + نص اختياري */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            ملاحظات فنية أو مالية (رسالة صوتية)
          </h3>
          <span className="text-xs text-slate-500">تُحفظ مع التقرير دون إنترنت</span>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">تصنيف الملاحظة الصوتية</label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(['technical', 'financial', 'both'] as VoiceNoteCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setVoiceCategory(cat)}
                  className={`min-h-[40px] rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    voiceCategory === cat
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {VOICE_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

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
                    <span>بدء تسجيل الملاحظة الصوتية</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    <Square className="h-4 w-4 fill-current" />
                    <span>إيقاف التسجيل وحفظ الصوت</span>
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
                    تم تسجيل ملاحظة صوتية ({VOICE_CATEGORY_LABELS[voiceCategory]} ·{' '}
                    <span className="font-mono-tabular">{formatSeconds(voiceNote.durationSec)}</span>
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
              placeholder="أي تفاصيل نصية مختصرة مرافقة للتسجيل الصوتي..."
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

      {/* Action Footer */}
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
