import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  Flag,
  ImagePlus,
  Loader2,
  MapPin,
  Megaphone,
  Mic,
  Navigation,
  PauseCircle,
  Play,
  Plus,
  ScanLine,
  Trash2,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { captureInstantGpsPoint, readFileAsDataUrl } from '../lib/mediaUtils';
import {
  compressImageToDataUrl,
  deleteOutboxJourney,
  generateClientRecordId,
  generateJourneyEventId,
  generateJourneyId,
  getOutboxJourneys,
  saveOutboxClient,
  saveOutboxJourney,
} from '../lib/offlineDb';
import { syncSingleOutboxClient, syncSingleOutboxJourney } from '../lib/syncService';
import { AudioCaptureBox } from './AudioCaptureBox';
import { CamScannerModal } from './CamScannerModal';
import { ShortVideoRecorder } from './ShortVideoRecorder';
import {
  ACTIVE_CLIENT_TYPE_OPTIONS,
  ACTIVE_MOVEMENT_TX_LABELS,
  ACTIVE_MOVEMENT_TX_OPTIONS,
  JOURNEY_EVENT_LABELS,
  SERVICE_CATEGORY_LABELS,
  SERVICE_CATEGORY_OPTIONS,
  SYRIAN_GOVERNORATES,
  formatClientTypeLabel,
  type ActiveClientType,
  type ActiveMovementTransaction,
  type ActiveMovementTxType,
  type ClientRecord,
  type InvoiceCurrency,
  type JourneyEventType,
  type JourneyGpsPoint,
  type LocalJourneyEvent,
  type LocalOutboxClient,
  type LocalOutboxJourney,
  type ServiceCategoryType,
  type UserProfile,
  type VideoDraft,
  type VisitPhotoDraft,
  type VoiceNoteDraft,
} from '../types/field';

interface JourneyWorkspaceProps {
  user: UserProfile;
  isOnline: boolean;
  clients: ClientRecord[];
  onClientsChanged: () => Promise<void>;
  onJourneySubmitted: (outcome: 'synced' | 'queued', message: string) => Promise<void>;
}

type ActiveSubPanel =
  | null
  | { type: 'idle_stop'; gps: JourneyGpsPoint }
  | { type: 'active_movement'; gps: JourneyGpsPoint }
  | { type: 'marketing_task'; gps: JourneyGpsPoint; voiceSaved: boolean }
  | { type: 'service'; gps: JourneyGpsPoint; voiceSaved: boolean }
  | { type: 'personal_movement'; gps: JourneyGpsPoint };

export const JourneyWorkspace: React.FC<JourneyWorkspaceProps> = ({
  user,
  isOnline,
  clients,
  onClientsChanged,
  onJourneySubmitted,
}) => {
  const [activeJourney, setActiveJourney] = useState<LocalOutboxJourney | null>(null);
  const [loadingDraft, setLoadingDraft] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [gpsStatusNotice, setGpsStatusNotice] = useState<string | null>(null);
  const [subPanel, setSubPanel] = useState<ActiveSubPanel>(null);

  // Sub-panel shared audio / photos / video states
  const [panelVoice, setPanelVoice] = useState<VoiceNoteDraft | null>(null);
  const [panelPhotos, setPanelPhotos] = useState<VisitPhotoDraft[]>([]);
  const [panelVideo, setPanelVideo] = useState<VideoDraft | null>(null);
  const [camScanSource, setCamScanSource] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Active movement form fields
  const [clientMode, setClientMode] = useState<'existing' | 'new'>(
    clients.length > 0 ? 'existing' : 'new'
  );
  const [selectedClientId, setSelectedClientId] = useState('');
  const [clientAccountCode, setClientAccountCode] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientType, setClientType] = useState<ActiveClientType>('doctor');
  const [clientTypeCustom, setClientTypeCustom] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [governorate, setGovernorate] = useState('');
  const [area, setArea] = useState('');
  const [selectedTxMap, setSelectedTxMap] = useState<
    Partial<Record<ActiveMovementTxType, { amount: string; currency: InvoiceCurrency }>>
  >({});

  // Service form fields
  const [serviceType, setServiceType] = useState<ServiceCategoryType>('transfer');
  const [serviceTypeCustom, setServiceTypeCustom] = useState('');

  // Restore any in-progress journey on mount
  useEffect(() => {
    let active = true;
    getOutboxJourneys(user.uid)
      .then((list) => {
        if (!active) return;
        const inProgress = list.find((j) => j.phase !== 'ready_to_sync') || null;
        setActiveJourney(inProgress);
      })
      .finally(() => {
        if (active) setLoadingDraft(false);
      });
    return () => {
      active = false;
    };
  }, [user.uid]);

  const resetSubPanelFields = () => {
    setPanelVoice(null);
    setPanelPhotos([]);
    setPanelVideo(null);
    setCamScanSource(null);
    setPanelError(null);
    setClientMode(clients.length > 0 ? 'existing' : 'new');
    setSelectedClientId('');
    setClientAccountCode('');
    setClientName('');
    setClientType('doctor');
    setClientTypeCustom('');
    setClientPhone('');
    setGovernorate('');
    setArea('');
    setSelectedTxMap({});
    setServiceType('transfer');
    setServiceTypeCustom('');
  };

  const persistJourney = async (next: LocalOutboxJourney) => {
    setActiveJourney(next);
    await saveOutboxJourney(next);
  };

  const handleStartNewJourney = async () => {
    setBusyAction(true);
    setGpsStatusNotice(null);
    try {
      const { point, error } = await captureInstantGpsPoint();
      if (error) setGpsStatusNotice(error);
      const now = new Date().toISOString();
      const draft: LocalOutboxJourney = {
        id: generateJourneyId(user.uid),
        tripCode: '',
        repId: user.uid,
        repName: user.fullName,
        governorate: user.governorate || 'دمشق',
        phase: 'awaiting_start_voice',
        startPoint: point,
        startVoiceNote: null,
        events: [],
        endPoint: null,
        endVoiceNote: null,
        syncState: 'draft',
        createdAtIso: now,
        updatedAtIso: now,
      };
      await persistJourney(draft);
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartVoiceFinished = async (voice: VoiceNoteDraft | null) => {
    if (!activeJourney) return;
    await persistJourney({
      ...activeJourney,
      startVoiceNote: voice,
      phase: 'in_progress',
      updatedAtIso: new Date().toISOString(),
    });
  };

  const handleOpenAction = async (type: JourneyEventType) => {
    if (!activeJourney || busyAction) return;
    setBusyAction(true);
    setGpsStatusNotice(null);
    resetSubPanelFields();
    try {
      const { point, error } = await captureInstantGpsPoint();
      if (error) setGpsStatusNotice(error);
      if (type === 'idle_stop') {
        setSubPanel({ type: 'idle_stop', gps: point });
      } else if (type === 'active_movement') {
        setSubPanel({ type: 'active_movement', gps: point });
      } else if (type === 'marketing_task') {
        setSubPanel({ type: 'marketing_task', gps: point, voiceSaved: false });
      } else if (type === 'service') {
        setSubPanel({ type: 'service', gps: point, voiceSaved: false });
      } else {
        setSubPanel({ type: 'personal_movement', gps: point });
      }
    } finally {
      setBusyAction(false);
    }
  };

  const appendEventToJourney = async (event: LocalJourneyEvent) => {
    if (!activeJourney) return;
    const updated: LocalOutboxJourney = {
      ...activeJourney,
      events: [...activeJourney.events, event],
      updatedAtIso: new Date().toISOString(),
    };
    await persistJourney(updated);
    setSubPanel(null);
    resetSubPanelFields();
  };

  const handleRemoveEvent = async (eventId: string) => {
    if (!activeJourney) return;
    await persistJourney({
      ...activeJourney,
      events: activeJourney.events.filter((e) => e.id !== eventId),
      updatedAtIso: new Date().toISOString(),
    });
  };

  const handleEndJourneyTrigger = async () => {
    if (!activeJourney || busyAction) return;
    setBusyAction(true);
    setGpsStatusNotice(null);
    setSubPanel(null);
    try {
      const { point, error } = await captureInstantGpsPoint();
      if (error) setGpsStatusNotice(error);
      await persistJourney({
        ...activeJourney,
        phase: 'awaiting_end_voice',
        endPoint: point,
        updatedAtIso: new Date().toISOString(),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const finalizeAndSendJourney = async (endVoice: VoiceNoteDraft | null) => {
    if (!activeJourney) return;
    setBusyAction(true);
    try {
      const finalJourney: LocalOutboxJourney = {
        ...activeJourney,
        endVoiceNote: endVoice,
        phase: 'ready_to_sync',
        syncState: 'pending_sync',
        updatedAtIso: new Date().toISOString(),
      };
      await saveOutboxJourney(finalJourney);
      setActiveJourney(null);

      if (isOnline) {
        await syncSingleOutboxClientIfAny();
        const res = await syncSingleOutboxJourney(finalJourney);
        if (res.ok) {
          const recipients: string[] = [];
          if (user.supervisorName) recipients.push(`المشرف (${user.supervisorName})`);
          if (user.accountantName) recipients.push(`المحاسب (${user.accountantName})`);
          await onJourneySubmitted(
            'synced',
            `تم إنهاء الرحلة (${res.tripCode || ''}) وإرسال كافة بياناتها بنجاح${
              recipients.length > 0 ? ` إلى ${recipients.join(' و ')}` : ''
            }.`
          );
          return;
        }
      }

      await onJourneySubmitted(
        'queued',
        'تم إنهاء الرحلة وحفظها في صندوق الصادر المحلي، وسيتم إرسالها تلقائياً عند توفر الإنترنت.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const syncSingleOutboxClientIfAny = async () => {
    const { syncAllPendingClients } = await import('../lib/syncService');
    await syncAllPendingClients(user);
  };

  const handleSaveActiveMovement = async () => {
    if (!subPanel || subPanel.type !== 'active_movement') return;
    setPanelError(null);

    let resolvedClientId = selectedClientId;
    let resolvedCode = clientAccountCode.trim();
    let resolvedName = clientName.trim();
    let resolvedType: ClientRecord['clientType'] = clientType;
    let resolvedCustom = clientType === 'other' ? clientTypeCustom.trim() : '';
    let resolvedPhone = clientPhone.trim();
    let resolvedGov = governorate.trim();
    let resolvedArea = area.trim();

    if (clientMode === 'existing') {
      const chosen = clients.find((c) => c.id === selectedClientId);
      if (!chosen) {
        setPanelError('يرجى اختيار العميل من القائمة أو التبديل إلى عميل جديد.');
        return;
      }
      resolvedClientId = chosen.id;
      resolvedCode = chosen.accountCode || '';
      resolvedName = chosen.clientName;
      resolvedType = chosen.clientType;
      resolvedCustom = chosen.clientTypeCustom || '';
      resolvedPhone = chosen.clientPhone || '';
      resolvedGov = chosen.governorate || '';
      resolvedArea = chosen.area || '';
    } else {
      if (resolvedName.length < 2) {
        setPanelError('يرجى إدخال اسم العميل (حرفان على الأقل).');
        return;
      }
      if (clientType === 'other' && resolvedCustom.length < 2) {
        setPanelError('يرجى كتابة نوع العميل عند اختيار "أخرى".');
        return;
      }
    }

    const transactions: ActiveMovementTransaction[] = [];
    for (const opt of ACTIVE_MOVEMENT_TX_OPTIONS) {
      const entry = selectedTxMap[opt.value];
      if (entry) {
        const amt = Math.max(0, Number(entry.amount) || 0);
        if (amt <= 0) {
          setPanelError(`يرجى إدخال ${opt.amountLabel} لخيار "${opt.label}".`);
          return;
        }
        transactions.push({
          type: opt.value,
          amount: entry.currency === 'USD' ? Math.round(amt * 100) / 100 : Math.round(amt),
          currency: entry.currency,
        });
      }
    }

    setBusyAction(true);
    try {
      if (clientMode === 'new') {
        const newCid = generateClientRecordId(user.uid);
        resolvedClientId = newCid;
        const now = new Date().toISOString();
        const newClient: LocalOutboxClient = {
          id: newCid,
          accountCode: resolvedCode.slice(0, 60),
          repId: user.uid,
          repName: user.fullName,
          supervisorId: user.supervisorId || null,
          supervisorName: user.supervisorName || '',
          accountantId: user.accountantId || null,
          accountantName: user.accountantName || '',
          clientName: resolvedName.slice(0, 120),
          clientType: resolvedType,
          ...(resolvedCustom ? { clientTypeCustom: resolvedCustom.slice(0, 60) } : {}),
          clientPhone: resolvedPhone.slice(0, 30),
          governorate: resolvedGov.slice(0, 40),
          area: resolvedArea.slice(0, 140),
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

      await appendEventToJourney({
        id: generateJourneyEventId(),
        type: 'active_movement',
        timestampIso: subPanel.gps.timestampIso,
        hasGps: subPanel.gps.hasGps,
        gpsLat: subPanel.gps.gpsLat,
        gpsLng: subPanel.gps.gpsLng,
        gpsAccuracy: subPanel.gps.gpsAccuracy,
        clientId: resolvedClientId || undefined,
        clientAccountCode: resolvedCode,
        clientName: resolvedName,
        clientType: resolvedType,
        ...(resolvedCustom ? { clientTypeCustom: resolvedCustom } : {}),
        clientPhone: resolvedPhone,
        governorate: resolvedGov,
        area: resolvedArea,
        transactions,
        voiceNote: panelVoice,
        photos: panelPhotos,
        video: panelVideo,
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveMarketingTask = async () => {
    if (!subPanel || subPanel.type !== 'marketing_task') return;
    await appendEventToJourney({
      id: generateJourneyEventId(),
      type: 'marketing_task',
      timestampIso: subPanel.gps.timestampIso,
      hasGps: subPanel.gps.hasGps,
      gpsLat: subPanel.gps.gpsLat,
      gpsLng: subPanel.gps.gpsLng,
      gpsAccuracy: subPanel.gps.gpsAccuracy,
      voiceNote: panelVoice,
      photos: panelPhotos,
      video: panelVideo,
    });
  };

  const handleSaveService = async () => {
    if (!subPanel || subPanel.type !== 'service') return;
    setPanelError(null);
    if (serviceType === 'other' && serviceTypeCustom.trim().length < 2) {
      setPanelError('يرجى إدخال نوع الخدمة كتابةً عند اختيار "أخرى".');
      return;
    }
    await appendEventToJourney({
      id: generateJourneyEventId(),
      type: 'service',
      timestampIso: subPanel.gps.timestampIso,
      hasGps: subPanel.gps.hasGps,
      gpsLat: subPanel.gps.gpsLat,
      gpsLng: subPanel.gps.gpsLng,
      gpsAccuracy: subPanel.gps.gpsAccuracy,
      serviceType,
      ...(serviceType === 'other' ? { serviceTypeCustom: serviceTypeCustom.trim() } : {}),
      voiceNote: panelVoice,
      photos: panelPhotos,
      video: null,
    });
  };

  const handleCamScanFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const url = await readFileAsDataUrl(file);
      setCamScanSource(url);
    } catch {
      setPanelError('تعذر قراءة الصورة للماسح الضوئي.');
    }
  };

  const handleStandardPhotosSelect = async (e: React.ChangeEvent<HTMLInputElement>, caption: string) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setPhotoBusy(true);
    try {
      const remaining = Math.max(0, 5 - panelPhotos.length);
      const next: VisitPhotoDraft[] = [];
      for (const f of files.slice(0, remaining)) {
        next.push(await compressImageToDataUrl(f, caption));
      }
      setPanelPhotos((prev) => [...prev, ...next]);
    } catch {
      setPanelError('تعذر ضغط وإرفاق الصور.');
    } finally {
      setPhotoBusy(false);
    }
  };

  if (loadingDraft) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
        جاري التحقق من حالة الرحلة الحالية...
      </div>
    );
  }

  // 1. Initial Landing View -> Big "رحلة جديدة" Launch Button
  if (!activeJourney) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
          <Navigation className="h-8 w-8" />
        </div>
        <h2 className="mt-4 font-display text-2xl font-bold text-slate-900">
          بدء رحلة ميدانية جديدة
        </h2>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-500">
          عند الضغط على "رحلة جديدة" سيتم مباشرة تسجيل الموقع الجغرافي (GPS) والوقت والتاريخ بشكل آني، وفتح التسجيل الصوتي لتوثيق انطلاق الرحلة.
        </p>
        <button
          type="button"
          disabled={busyAction}
          onClick={handleStartNewJourney}
          className="mt-6 inline-flex min-h-[54px] items-center gap-2.5 rounded-2xl bg-teal-700 px-8 py-3.5 text-base font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-60"
        >
          {busyAction ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Play className="h-5 w-5 fill-current" />
          )}
          <span>{busyAction ? 'جاري تسجيل نقطة البداية...' : 'رحلة جديدة'}</span>
        </button>
      </div>
    );
  }

  // 2. Phase: Awaiting Start Voice Recording
  if (activeJourney.phase === 'awaiting_start_voice') {
    return (
      <div className="space-y-4 rounded-2xl border border-teal-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              بدء الرحلة — توثيق الانطلاق بالصوت
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              <span>تم تسجيل الوقت: </span>
              <span className="font-mono-tabular font-semibold">
                {new Date(activeJourney.startPoint.timestampIso).toLocaleString('ar-SY')}
              </span>
              <span className="mx-1.5">·</span>
              <span>
                {activeJourney.startPoint.hasGps
                  ? `GPS (${activeJourney.startPoint.gpsLat.toFixed(5)}, ${activeJourney.startPoint.gpsLng.toFixed(5)})`
                  : 'بدون إحداثيات GPS'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await deleteOutboxJourney(activeJourney.id);
              setActiveJourney(null);
            }}
            className="text-xs font-medium text-red-600 hover:underline"
          >
            إلغاء الرحلة
          </button>
        </div>

        {gpsStatusNotice && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {gpsStatusNotice}
          </p>
        )}

        <AudioCaptureBox
          title="التسجيل الصوتي لبدء الرحلة"
          subtitle="عند إيقاف التسجيل سيتم حفظ بيانات البدء وإظهار أزرار الحركات الميدانية مباشرة"
          autoStart
          optional
          value={null}
          onRecorded={(draft) => void handleStartVoiceFinished(draft)}
          onSkip={() => void handleStartVoiceFinished(null)}
          skipLabel="متابعة بدون صوت (في حال تعذر الميكروفون)"
        />
      </div>
    );
  }

  // 3. Phase: Awaiting End Voice Recording -> Auto-send on stop
  if (activeJourney.phase === 'awaiting_end_voice') {
    return (
      <div className="space-y-4 rounded-2xl border border-slate-300 bg-white p-5">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="font-display text-lg font-bold text-slate-900">
            إنهاء الرحلة — التسجيل الصوتي الختامي
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            <span>تم تسجيل نقطة النهاية: </span>
            <span className="font-mono-tabular font-semibold">
              {activeJourney.endPoint
                ? new Date(activeJourney.endPoint.timestampIso).toLocaleString('ar-SY')
                : ''}
            </span>
            {activeJourney.endPoint?.hasGps && (
              <span>
                {' '}
                · GPS ({activeJourney.endPoint.gpsLat.toFixed(5)},{' '}
                {activeJourney.endPoint.gpsLng.toFixed(5)})
              </span>
            )}
          </p>
        </div>

        <AudioCaptureBox
          title="التسجيل الصوتي لإنهاء الرحلة"
          subtitle="عند إيقاف التسجيل سيتم إغلاق الرحلة وإرسال كافة بياناتها تلقائياً إلى المشرف والمحاسب"
          autoStart
          optional
          value={null}
          onRecorded={(draft) => void finalizeAndSendJourney(draft)}
          onSkip={() => void finalizeAndSendJourney(null)}
          skipLabel="إغلاق وإرسال الرحلة بدون صوت ختامي"
        />
      </div>
    );
  }

  // 4. Phase: In Progress (5 Action Buttons + Active Sub-Panel + End Journey Button)
  return (
    <div className="space-y-5">
      {/* Live Active Journey Banner */}
      <div className="rounded-2xl border border-teal-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-600" />
              <h2 className="font-display text-base font-bold text-slate-900">
                رحلة ميدانية قيد التنفيذ
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              <span>وقت الانطلاق: </span>
              <span className="font-mono-tabular font-semibold">
                {new Date(activeJourney.startPoint.timestampIso).toLocaleString('ar-SY')}
              </span>
              <span className="mx-1.5">·</span>
              <span className="font-mono-tabular font-semibold text-teal-800">
                {activeJourney.events.length} حركات مسجلة
              </span>
            </p>
          </div>

          <span className="inline-flex items-center gap-1 rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800">
            <MapPin className="h-3.5 w-3.5" />
            <span>{activeJourney.startPoint.hasGps ? 'GPS موثق' : 'تم تسجيل الوقت'}</span>
          </span>
        </div>

        {gpsStatusNotice && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {gpsStatusNotice}
          </p>
        )}
      </div>

      {/* Active Sub-Panel (opened immediately on same page when one of the 5 buttons is clicked) */}
      {subPanel && (
        <div className="space-y-4 rounded-2xl border-2 border-teal-700 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                {JOURNEY_EVENT_LABELS[subPanel.type]}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                <span className="font-mono-tabular">
                  {new Date(subPanel.gps.timestampIso).toLocaleString('ar-SY')}
                </span>
                <span className="mx-1.5">·</span>
                <span>
                  {subPanel.gps.hasGps
                    ? `GPS (${subPanel.gps.gpsLat.toFixed(5)}, ${subPanel.gps.gpsLng.toFixed(5)})`
                    : 'بدون إحداثيات GPS'}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSubPanel(null);
                resetSubPanelFields();
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              إلغاء الحركة
            </button>
          </div>

          {/* a- توقف جديد بدون حركة فعالة */}
          {subPanel.type === 'idle_stop' && (
            <AudioCaptureBox
              title="تسجيل صوتي للتوقف بدون حركة فعالة"
              subtitle="بمجرد إيقاف التسجيل سيتم تخزين هذا التوقف مباشرة ضمن بيانات الرحلة"
              autoStart
              optional
              value={null}
              onRecorded={(voice) =>
                void appendEventToJourney({
                  id: generateJourneyEventId(),
                  type: 'idle_stop',
                  timestampIso: subPanel.gps.timestampIso,
                  hasGps: subPanel.gps.hasGps,
                  gpsLat: subPanel.gps.gpsLat,
                  gpsLng: subPanel.gps.gpsLng,
                  gpsAccuracy: subPanel.gps.gpsAccuracy,
                  voiceNote: voice,
                  photos: [],
                  video: null,
                })
              }
              onSkip={() =>
                void appendEventToJourney({
                  id: generateJourneyEventId(),
                  type: 'idle_stop',
                  timestampIso: subPanel.gps.timestampIso,
                  hasGps: subPanel.gps.hasGps,
                  gpsLat: subPanel.gps.gpsLat,
                  gpsLng: subPanel.gps.gpsLng,
                  gpsAccuracy: subPanel.gps.gpsAccuracy,
                  voiceNote: null,
                  photos: [],
                  video: null,
                })
              }
              skipLabel="حفظ التوقف بدون صوت"
            />
          )}

          {/* e- حركة خاصة (شخصية) جديدة */}
          {subPanel.type === 'personal_movement' && (
            <AudioCaptureBox
              title="تسجيل صوتي للحركة الخاصة (الشخصية)"
              subtitle="بمجرد إيقاف التسجيل سيتم تخزين هذه الحركة مباشرة ضمن بيانات الرحلة"
              autoStart
              optional
              value={null}
              onRecorded={(voice) =>
                void appendEventToJourney({
                  id: generateJourneyEventId(),
                  type: 'personal_movement',
                  timestampIso: subPanel.gps.timestampIso,
                  hasGps: subPanel.gps.hasGps,
                  gpsLat: subPanel.gps.gpsLat,
                  gpsLng: subPanel.gps.gpsLng,
                  gpsAccuracy: subPanel.gps.gpsAccuracy,
                  voiceNote: voice,
                  photos: [],
                  video: null,
                })
              }
              onSkip={() =>
                void appendEventToJourney({
                  id: generateJourneyEventId(),
                  type: 'personal_movement',
                  timestampIso: subPanel.gps.timestampIso,
                  hasGps: subPanel.gps.hasGps,
                  gpsLat: subPanel.gps.gpsLat,
                  gpsLng: subPanel.gps.gpsLng,
                  gpsAccuracy: subPanel.gps.gpsAccuracy,
                  voiceNote: null,
                  photos: [],
                  video: null,
                })
              }
              skipLabel="حفظ الحركة الخاصة بدون صوت"
            />
          )}

          {/* c- مهمة تسويقية جديدة */}
          {subPanel.type === 'marketing_task' && (
            <div className="space-y-4">
              {!subPanel.voiceSaved ? (
                <AudioCaptureBox
                  title="١- التسجيل الصوتي للمهمة التسويقية"
                  subtitle="أوقف التسجيل لإظهار حقول صور المقترحات ومكان العمل والفيديو القصير"
                  autoStart
                  optional
                  value={panelVoice}
                  onRecorded={(voice) => {
                    setPanelVoice(voice);
                    setSubPanel({ ...subPanel, voiceSaved: true });
                  }}
                  onSkip={() => setSubPanel({ ...subPanel, voiceSaved: true })}
                  skipLabel="المتابعة لإرفاق الصور والفيديو"
                />
              ) : (
                <>
                  {panelVoice && (
                    <AudioCaptureBox
                      title="التسجيل الصوتي المحفوظ"
                      value={panelVoice}
                      onChange={setPanelVoice}
                    />
                  )}

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-slate-900">
                        صور المقترحات وأماكن العمل ({panelPhotos.length} / 5)
                      </p>
                      {photoBusy && <Loader2 className="h-4 w-4 animate-spin text-teal-700" />}
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                        <Camera className="h-4 w-4 text-teal-700" />
                        <span>تصوير بالكاميرا</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(e) => void handleStandardPhotosSelect(e, 'صورة مهمة تسويقية')}
                        />
                      </label>
                      <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                        <ImagePlus className="h-4 w-4 text-teal-700" />
                        <span>اختيار من المعرض</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => void handleStandardPhotosSelect(e, 'صورة مهمة تسويقية')}
                        />
                      </label>
                    </div>
                    {panelPhotos.length > 0 && (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {panelPhotos.map((p) => (
                          <div
                            key={p.id}
                            className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                          >
                            <img src={p.dataUrl} alt={p.caption} className="h-28 w-full object-cover" />
                            <button
                              type="button"
                              onClick={() =>
                                setPanelPhotos((prev) => prev.filter((item) => item.id !== p.id))
                              }
                              className="flex w-full items-center justify-center gap-1 py-1.5 text-xs text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <ShortVideoRecorder
                    title="فيديو قصير للمهمة التسويقية (اختياري)"
                    value={panelVideo}
                    onChange={setPanelVideo}
                  />

                  <button
                    type="button"
                    onClick={handleSaveMarketingTask}
                    className="min-h-[46px] w-full rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
                  >
                    حفظ المهمة التسويقية ضمن الرحلة
                  </button>
                </>
              )}
            </div>
          )}

          {/* d- خدمة جديدة */}
          {subPanel.type === 'service' && (
            <div className="space-y-4">
              {!subPanel.voiceSaved ? (
                <AudioCaptureBox
                  title="١- التسجيل الصوتي للخدمة"
                  subtitle="أوقف التسجيل لاختيار نوع الخدمة وإرفاق الصور الاختيارية"
                  autoStart
                  optional
                  value={panelVoice}
                  onRecorded={(voice) => {
                    setPanelVoice(voice);
                    setSubPanel({ ...subPanel, voiceSaved: true });
                  }}
                  onSkip={() => setSubPanel({ ...subPanel, voiceSaved: true })}
                  skipLabel="المتابعة لاختيار نوع الخدمة"
                />
              ) : (
                <>
                  {panelVoice && (
                    <AudioCaptureBox
                      title="التسجيل الصوتي المحفوظ"
                      value={panelVoice}
                      onChange={setPanelVoice}
                    />
                  )}

                  <div>
                    <label className="block text-sm font-semibold text-slate-800">
                      نوع الخدمة <span className="text-red-600">*</span>
                    </label>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {SERVICE_CATEGORY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setServiceType(opt.value)}
                          className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                            serviceType === opt.value
                              ? 'border-teal-700 bg-teal-700 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {serviceType === 'other' && (
                      <input
                        type="text"
                        maxLength={100}
                        value={serviceTypeCustom}
                        onChange={(e) => setServiceTypeCustom(e.target.value)}
                        placeholder="أدخل نوع الخدمة كتابةً..."
                        className="mt-2.5 min-h-[44px] w-full rounded-xl border border-teal-300 bg-teal-50/30 px-3.5 py-2 text-sm focus:border-teal-700 focus:outline-none"
                      />
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-slate-900">
                        صور الخدمة (اختياري) ({panelPhotos.length} / 5)
                      </p>
                      {photoBusy && <Loader2 className="h-4 w-4 animate-spin text-teal-700" />}
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                        <Camera className="h-4 w-4 text-teal-700" />
                        <span>تصوير بالكاميرا</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(e) => void handleStandardPhotosSelect(e, 'صورة خدمة')}
                        />
                      </label>
                      <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                        <ImagePlus className="h-4 w-4 text-teal-700" />
                        <span>اختيار من المعرض</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => void handleStandardPhotosSelect(e, 'صورة خدمة')}
                        />
                      </label>
                    </div>
                    {panelPhotos.length > 0 && (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {panelPhotos.map((p) => (
                          <div
                            key={p.id}
                            className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                          >
                            <img src={p.dataUrl} alt={p.caption} className="h-28 w-full object-cover" />
                            <button
                              type="button"
                              onClick={() =>
                                setPanelPhotos((prev) => prev.filter((item) => item.id !== p.id))
                              }
                              className="flex w-full items-center justify-center gap-1 py-1.5 text-xs text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {panelError && (
                    <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                      {panelError}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleSaveService}
                    className="min-h-[46px] w-full rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
                  >
                    حفظ الخدمة ضمن الرحلة
                  </button>
                </>
              )}
            </div>
          )}

          {/* b- حركة فعالة */}
          {subPanel.type === 'active_movement' && (
            <div className="space-y-5">
              {/* Client Selection Mode */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">بيانات العميل</span>
                  <div className="flex items-center gap-1 rounded-xl bg-slate-200/70 p-1">
                    {clients.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setClientMode('existing')}
                        className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                          clientMode === 'existing'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        عميل مخزن ({clients.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setClientMode('new')}
                      className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                        clientMode === 'new'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      عميل جديد
                    </button>
                  </div>
                </div>

                {clientMode === 'existing' && clients.length > 0 ? (
                  <div>
                    <select
                      value={selectedClientId}
                      onChange={(e) => setSelectedClientId(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-teal-300 bg-white px-3.5 text-sm font-medium text-slate-900 focus:border-teal-700 focus:outline-none"
                    >
                      <option value="">-- اختر العميل من قائمتك --</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.accountCode ? `[${c.accountCode}] ` : ''}
                          {c.clientName} — {formatClientTypeLabel(c.clientType, c.clientTypeCustom)}
                          {c.debtBalanceUsd ? ` (رصيد: $${c.debtBalanceUsd})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        رمز حساب العميل
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={clientAccountCode}
                        onChange={(e) => setClientAccountCode(e.target.value)}
                        placeholder="مثال: 102045"
                        dir="ltr"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-right font-mono-tabular text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        اسم العميل <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        placeholder="اسم الطبيب / المربي / الصيدلية"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        نوع العميل <span className="text-red-600">*</span>
                      </label>
                      <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {ACTIVE_CLIENT_TYPE_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setClientType(opt.value)}
                            className={`min-h-[42px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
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
                          maxLength={60}
                          value={clientTypeCustom}
                          onChange={(e) => setClientTypeCustom(e.target.value)}
                          placeholder="أدخل نوع العميل كتابةً..."
                          className="mt-2 min-h-[42px] w-full rounded-xl border border-teal-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        هاتف العميل (اختياري)
                      </label>
                      <input
                        type="tel"
                        maxLength={30}
                        value={clientPhone}
                        onChange={(e) => setClientPhone(e.target.value)}
                        dir="ltr"
                        placeholder="09xxxxxxxx"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-right text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        المحافظة (اختياري)
                      </label>
                      <select
                        value={governorate}
                        onChange={(e) => setGovernorate(e.target.value)}
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                      >
                        <option value="">-- اختياري --</option>
                        {SYRIAN_GOVERNORATES.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        العنوان (اختياري)
                      </label>
                      <input
                        type="text"
                        maxLength={140}
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        placeholder="المدينة / القرية / الحي"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Financial Movement Checkboxes */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm font-bold text-slate-900">نوع الحركة المالية</p>
                <div className="space-y-2.5">
                  {ACTIVE_MOVEMENT_TX_OPTIONS.map((opt) => {
                    const checked = Boolean(selectedTxMap[opt.value]);
                    const val = selectedTxMap[opt.value];
                    return (
                      <div
                        key={opt.value}
                        className={`rounded-xl border p-3 transition-colors ${
                          checked ? 'border-teal-700 bg-teal-50/40' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() =>
                            setSelectedTxMap((prev) => {
                              const next = { ...prev };
                              if (next[opt.value]) delete next[opt.value];
                              else next[opt.value] = { amount: '', currency: 'USD' };
                              return next;
                            })
                          }
                          className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-slate-900"
                        >
                          <span>{opt.label}</span>
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                              checked
                                ? 'border-teal-700 bg-teal-700 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="h-3.5 w-3.5" />}
                          </span>
                        </button>

                        {checked && val && (
                          <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-teal-200/70 pt-3 sm:grid-cols-2">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                {opt.amountLabel}
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                inputMode="decimal"
                                value={val.amount}
                                onChange={(e) =>
                                  setSelectedTxMap((prev) => ({
                                    ...prev,
                                    [opt.value]: { ...val, amount: e.target.value },
                                  }))
                                }
                                placeholder="0"
                                dir="ltr"
                                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-right font-mono-tabular text-sm focus:border-teal-700 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                العملة
                              </label>
                              <div className="mt-1 grid grid-cols-2 gap-2">
                                {(
                                  [
                                    ['USD', 'دولار ($)'],
                                    ['SYP', 'ل.س'],
                                  ] as const
                                ).map(([curr, label]) => (
                                  <button
                                    key={curr}
                                    type="button"
                                    onClick={() =>
                                      setSelectedTxMap((prev) => ({
                                        ...prev,
                                        [opt.value]: { ...val, currency: curr },
                                      }))
                                    }
                                    className={`min-h-[42px] rounded-xl border text-xs font-semibold ${
                                      val.currency === curr
                                        ? 'border-teal-700 bg-teal-700 text-white'
                                        : 'border-slate-200 bg-white text-slate-700'
                                    }`}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Document Photo via CamScanner */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      صورة المستندات (فاتورة / سند قبض)
                    </p>
                    <p className="text-xs text-slate-500">
                      يدعم المسح الضوئي وتحسين الوضوح (CamScan) حتى ٥ مستندات
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-slate-600">
                    {panelPhotos.length} / 5
                  </span>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-teal-700 bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">
                    <ScanLine className="h-4 w-4" />
                    <span>مسح مستند بالكاميرا (CamScan)</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={handleCamScanFileSelect}
                    />
                  </label>

                  <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                    <ImagePlus className="h-4 w-4 text-teal-700" />
                    <span>اختيار مستند من المعرض (CamScan)</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleCamScanFileSelect}
                    />
                  </label>
                </div>

                {panelPhotos.length > 0 && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {panelPhotos.map((p) => (
                      <div
                        key={p.id}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                      >
                        <img src={p.dataUrl} alt={p.caption} className="h-28 w-full object-cover" />
                        <div className="flex items-center justify-between px-2.5 py-1.5 text-xs">
                          <span className="font-mono-tabular text-slate-500">{p.sizeKb} KB</span>
                          <button
                            type="button"
                            onClick={() =>
                              setPanelPhotos((prev) => prev.filter((item) => item.id !== p.id))
                            }
                            className="inline-flex items-center gap-1 text-red-600 hover:text-red-700"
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

              {/* Short Video (Complaints / Suggestions) */}
              <ShortVideoRecorder
                title="إرسال فيديو قصير (اختياري) شكاوى أو اقتراحات"
                value={panelVideo}
                onChange={setPanelVideo}
              />

              {/* Optional Voice Note */}
              <AudioCaptureBox
                title="تسجيل صوتي (اختياري)"
                subtitle="ملاحظات صوتية إضافية خاصة بهذه الحركة"
                autoStart={false}
                optional={false}
                value={panelVoice}
                onChange={setPanelVoice}
              />

              {panelError && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {panelError}
                </p>
              )}

              <button
                type="button"
                disabled={busyAction}
                onClick={handleSaveActiveMovement}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {busyAction ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                <span>حفظ الحركة الفعالة ضمن الرحلة</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* The 5 Journey Action Buttons */}
      {!subPanel && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <p className="text-xs font-bold text-slate-500">
            اختر الإجراء التالي لتسجيله في رحلتك (يُلتقط الموقع والوقت والتاريخ آنياً عند الضغط)
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleOpenAction('idle_stop')}
              className="flex min-h-[54px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-right text-sm font-bold text-slate-800 transition-colors hover:border-teal-600 hover:bg-teal-50/40 disabled:opacity-50"
            >
              <PauseCircle className="h-5 w-5 text-amber-700 shrink-0" />
              <span>توقف جديد بدون حركة فعالة</span>
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleOpenAction('active_movement')}
              className="flex min-h-[54px] items-center gap-3 rounded-xl border border-teal-700 bg-teal-700 px-4 py-3 text-right text-sm font-bold text-white transition-colors hover:bg-teal-800 disabled:opacity-50"
            >
              <UserCheck className="h-5 w-5 shrink-0" />
              <span>حركة فعالة</span>
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleOpenAction('marketing_task')}
              className="flex min-h-[54px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-right text-sm font-bold text-slate-800 transition-colors hover:border-teal-600 hover:bg-teal-50/40 disabled:opacity-50"
            >
              <Megaphone className="h-5 w-5 text-teal-700 shrink-0" />
              <span>مهمة تسويقية جديدة</span>
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleOpenAction('service')}
              className="flex min-h-[54px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-right text-sm font-bold text-slate-800 transition-colors hover:border-teal-600 hover:bg-teal-50/40 disabled:opacity-50"
            >
              <Wrench className="h-5 w-5 text-teal-700 shrink-0" />
              <span>خدمة جديدة</span>
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleOpenAction('personal_movement')}
              className="flex min-h-[54px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-right text-sm font-bold text-slate-800 transition-colors hover:border-amber-600 hover:bg-amber-50/40 sm:col-span-2 disabled:opacity-50"
            >
              <Coffee className="h-5 w-5 text-slate-600 shrink-0" />
              <span>حركة خاصة (شخصية) جديدة</span>
            </button>
          </div>
        </div>
      )}

      {/* Recorded Journey Events List */}
      {activeJourney.events.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
            <h3 className="font-display text-sm font-bold text-slate-900">
              الحركات المخزنة في الرحلة الحالية ({activeJourney.events.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {activeJourney.events.map((ev, i) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">
                    {i + 1}. {JOURNEY_EVENT_LABELS[ev.type]}
                    {ev.clientName ? ` — ${ev.clientName}` : ''}
                    {ev.serviceType
                      ? ` — ${
                          ev.serviceType === 'other' && ev.serviceTypeCustom
                            ? ev.serviceTypeCustom
                            : SERVICE_CATEGORY_LABELS[ev.serviceType]
                        }`
                      : ''}
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    <span className="font-mono-tabular">
                      {new Date(ev.timestampIso).toLocaleTimeString('ar-SY', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {ev.transactions && ev.transactions.length > 0 && (
                      <>
                        <span className="mx-1.5">·</span>
                        <span className="font-semibold text-teal-800">
                          {ev.transactions
                            .map(
                              (t) =>
                                `${ACTIVE_MOVEMENT_TX_LABELS[t.type]}: ${t.amount.toLocaleString('en-US')} ${
                                  t.currency === 'USD' ? '$' : 'ل.س'
                                }`
                            )
                            .join(' | ')}
                        </span>
                      </>
                    )}
                    {ev.voiceNote ? ' · صوت' : ''}
                    {ev.photos.length > 0 ? ` · ${ev.photos.length} صور` : ''}
                    {ev.video ? ' · فيديو' : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRemoveEvent(ev.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>حذف</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom End Journey Button */}
      {!subPanel && (
        <div className="pt-2">
          <button
            type="button"
            disabled={busyAction}
            onClick={handleEndJourneyTrigger}
            className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-slate-900 px-6 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
          >
            {busyAction ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Flag className="h-5 w-5" />
            )}
            <span>إنهاء الرحلة وإرسال كافة البيانات</span>
          </button>
        </div>
      )}

      {/* CamScanner Modal */}
      <CamScannerModal
        sourceDataUrl={camScanSource}
        caption="صورة مستند (CamScan)"
        onCancel={() => setCamScanSource(null)}
        onConfirm={(scanned) => {
          setPanelPhotos((prev) => [...prev.slice(0, 4), scanned]);
          setCamScanSource(null);
        }}
      />
    </div>
  );
};
