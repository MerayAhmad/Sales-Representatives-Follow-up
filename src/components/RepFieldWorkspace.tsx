import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CloudUpload,
  FileText,
  FolderSync,
  Lock,
  MapPin,
  Navigation,
  PlusCircle,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { fetchClients, fetchCurrentUser, getAuthToken, loginWithUsername } from '../lib/api';
import {
  cacheSyncedClients,
  cacheSyncedJourneys,
  deleteOutboxJourney,
  deleteOutboxReport,
  getCachedSyncedJourneys,
  getCombinedRepClients,
  getOutboxClients,
  getOutboxJourneys,
  getOutboxReports,
} from '../lib/offlineDb';
import {
  fetchJourneys,
  syncAllPendingClients,
  syncAllPendingJourneys,
  syncAllPendingReports,
  syncSingleOutboxJourney,
  syncSingleOutboxReport,
} from '../lib/syncService';
import { JourneyDetailDrawer } from './JourneyDetailDrawer';
import { JourneyWorkspace } from './JourneyWorkspace';
import { RepClientsManager } from './RepClientsManager';
import {
  JOURNEY_EVENT_LABELS,
  REVIEW_STATUS_LABELS,
  type ClientRecord,
  type JourneyReport,
  type LocalOutboxJourney,
  type LocalOutboxReport,
  type UserProfile,
} from '../types/field';

interface RepFieldWorkspaceProps {
  user: UserProfile;
  isOnline: boolean;
  refreshTick?: number;
}

type RepTab = 'new' | 'clients' | 'outbox' | 'history';

export const RepFieldWorkspace: React.FC<RepFieldWorkspaceProps> = ({
  user,
  isOnline,
  refreshTick = 0,
}) => {
  const [activeTab, setActiveTab] = useState<RepTab>('new');
  const [outboxJourneys, setOutboxJourneys] = useState<LocalOutboxJourney[]>([]);
  const [legacyOutbox, setLegacyOutbox] = useState<LocalOutboxReport[]>([]);
  const [pendingClientsCount, setPendingClientsCount] = useState(0);
  const [clients, setClients] = useState<(ClientRecord & { isPendingSync?: boolean })[]>([]);
  const [syncedJourneys, setSyncedJourneys] = useState<JourneyReport[]>([]);
  const [selectedJourney, setSelectedJourney] = useState<JourneyReport | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [hasSessionToken, setHasSessionToken] = useState(() => Boolean(getAuthToken()));
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthError, setReauthError] = useState<string | null>(null);

  useEffect(() => {
    if (getAuthToken()) {
      setHasSessionToken(true);
      return;
    }
    if (isOnline) {
      fetchCurrentUser()
        .then(() => setHasSessionToken(Boolean(getAuthToken())))
        .catch(() => setHasSessionToken(false));
    }
  }, [isOnline]);

  const refreshOutbox = useCallback(async () => {
    const [journeys, legacy, pendingCli] = await Promise.all([
      getOutboxJourneys(user.uid),
      getOutboxReports(user.uid),
      getOutboxClients(user.uid),
    ]);
    setOutboxJourneys(journeys);
    setLegacyOutbox(legacy);
    setPendingClientsCount(pendingCli.length);
  }, [user.uid]);

  const loadClientsList = useCallback(async () => {
    const localCombined = await getCombinedRepClients(user.uid);
    setClients(localCombined);

    if (!isOnline || !getAuthToken()) return;
    try {
      const serverClients = await fetchClients('mine');
      await cacheSyncedClients(serverClients);
      const refreshed = await getCombinedRepClients(user.uid);
      setClients(refreshed);
    } catch {
      // Keep cached clients
    }
  }, [user.uid, isOnline]);

  const loadSyncedHistory = useCallback(async () => {
    const cached = await getCachedSyncedJourneys(user.uid);
    if (cached.length > 0) {
      setSyncedJourneys(cached);
    }
    if (!isOnline || !getAuthToken()) return;
    try {
      const list = await fetchJourneys('mine');
      setSyncedJourneys(list);
      await cacheSyncedJourneys(list);
    } catch {
      // Keep cached journeys
    }
  }, [user.uid, isOnline]);

  useEffect(() => {
    refreshOutbox();
    loadClientsList();
    loadSyncedHistory();
  }, [refreshOutbox, loadClientsList, loadSyncedHistory, refreshTick]);

  const handleSyncAll = useCallback(async () => {
    if (!isOnline || syncingAll || !getAuthToken()) return;
    setSyncingAll(true);
    try {
      const cliRes = await syncAllPendingClients(user);
      const jrRes = await syncAllPendingJourneys(user);
      const legRes = await syncAllPendingReports(user);
      await Promise.all([refreshOutbox(), loadClientsList(), loadSyncedHistory()]);

      const totalSynced = cliRes.synced + jrRes.synced + legRes.synced;
      const totalFailed = cliRes.failed + jrRes.failed + legRes.failed;
      if (totalSynced > 0 && totalFailed === 0) {
        setToastMsg(`تمت مزامنة البيانات بنجاح (${jrRes.synced + legRes.synced} رحلة).`);
      } else if (totalSynced > 0 && totalFailed > 0) {
        setToastMsg(`تمت مزامنة ${totalSynced} عنصر، وتعذر إرسال ${totalFailed}.`);
      }
    } finally {
      setSyncingAll(false);
    }
  }, [isOnline, syncingAll, user, refreshOutbox, loadClientsList, loadSyncedHistory]);

  useEffect(() => {
    if (isOnline && hasSessionToken) {
      const hasReadyJourneys = outboxJourneys.some(
        (j) =>
          j.phase === 'ready_to_sync' &&
          (j.syncState === 'pending_sync' || j.syncState === 'sync_error')
      );
      const hasLegacy = legacyOutbox.some(
        (r) => r.syncState === 'pending_sync' || r.syncState === 'sync_error'
      );
      if (hasReadyJourneys || hasLegacy || pendingClientsCount > 0) {
        void handleSyncAll();
      }
    }
  }, [
    isOnline,
    hasSessionToken,
    outboxJourneys,
    legacyOutbox,
    pendingClientsCount,
    handleSyncAll,
  ]);

  const handleReauthForSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setReauthError(null);
    try {
      await loginWithUsername({ username: user.username, password: reauthPassword });
      setHasSessionToken(true);
      setReauthPassword('');
      await handleSyncAll();
      await loadClientsList();
      await loadSyncedHistory();
    } catch (err) {
      setReauthError(err instanceof Error ? err.message : 'كلمة المرور غير صحيحة.');
    }
  };

  const queuedJourneys = outboxJourneys.filter((j) => j.phase === 'ready_to_sync');
  const totalOutboxCount = queuedJourneys.length + legacyOutbox.length;
  const totalPendingCount = totalOutboxCount + pendingClientsCount;

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-24 pt-5 sm:px-6 lg:pb-12">
      {/* Assigned Supervisor & Accountant Info Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div>
            <span className="text-slate-500">المشرف المسؤول: </span>
            <span className="font-semibold text-slate-900">
              {user.supervisorName || 'غير مربوط بعد'}
            </span>
          </div>
          <div>
            <span className="text-slate-500">المحاسب المسؤول: </span>
            <span className="font-semibold text-slate-900">
              {user.accountantName || 'غير مربوط بعد'}
            </span>
          </div>
        </div>
        <span className="text-slate-500">
          {user.fullName} · {user.governorate}
        </span>
      </div>

      {isOnline && !hasSessionToken && (
        <form
          onSubmit={handleReauthForSync}
          className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
            <Lock className="h-4 w-4 shrink-0" />
            <span>أدخل كلمة المرور لتأكيد الجلسة ومزامنة الرحلات والعملاء:</span>
          </div>
          <input
            type="password"
            required
            value={reauthPassword}
            onChange={(e) => setReauthPassword(e.target.value)}
            placeholder="كلمة المرور"
            className="min-h-[38px] flex-1 rounded-lg border border-amber-300 bg-white px-3 text-xs"
          />
          <button
            type="submit"
            className="min-h-[38px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
          >
            تأكيد ومزامنة
          </button>
          {reauthError && <p className="w-full text-xs text-red-700">{reauthError}</p>}
        </form>
      )}

      {/* Desktop / Tablet Segmented Nav */}
      <div className="mb-6 hidden items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-2 sm:flex">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('new')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'new'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <PlusCircle className="h-4 w-4" />
            <span>رحلة جديدة</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('clients')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'clients'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Users className="h-4 w-4" />
            <span>عملائي ({clients.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('outbox')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'outbox'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <FolderSync className="h-4 w-4" />
            <span>صندوق الصادر ({totalOutboxCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'history'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>رحلاتي ({syncedJourneys.length})</span>
          </button>
        </div>

        {totalPendingCount > 0 && (
          <button
            type="button"
            disabled={!isOnline || syncingAll || !hasSessionToken}
            onClick={handleSyncAll}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>مزامنة ({totalPendingCount})</span>
          </button>
        )}
      </div>

      {toastMsg && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs font-medium text-teal-900">
          <span>{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-teal-700 hover:text-teal-900"
          >
            إغلاق
          </button>
        </div>
      )}

      {activeTab === 'new' && (
        <JourneyWorkspace
          user={user}
          isOnline={isOnline && hasSessionToken}
          clients={clients}
          onClientsChanged={async () => {
            await refreshOutbox();
            await loadClientsList();
          }}
          onJourneySubmitted={async (outcome, message) => {
            await Promise.all([refreshOutbox(), loadClientsList(), loadSyncedHistory()]);
            setToastMsg(message);
            if (outcome === 'queued') {
              setActiveTab('outbox');
            } else {
              setActiveTab('history');
            }
          }}
        />
      )}

      {activeTab === 'clients' && (
        <RepClientsManager
          user={user}
          isOnline={isOnline && hasSessionToken}
          clients={clients}
          onClientsChanged={async () => {
            await refreshOutbox();
            await loadClientsList();
          }}
        />
      )}

      {activeTab === 'outbox' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                صندوق الصادر المحلي
              </h2>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                رحلات بانتظار المزامنة: {totalOutboxCount} · عملاء بانتظار المزامنة: {pendingClientsCount}
              </p>
            </div>
            <button
              type="button"
              disabled={!isOnline || totalPendingCount === 0 || syncingAll || !hasSessionToken}
              onClick={handleSyncAll}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <CloudUpload className={`h-4 w-4 ${syncingAll ? 'animate-bounce' : ''}`} />
              <span>
                {syncingAll ? 'جاري المزامنة...' : `مزامنة الكل (${totalPendingCount})`}
              </span>
            </button>
          </div>

          {totalOutboxCount === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                لا توجد رحلات معلقة في صندوق الصادر.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('new')}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <PlusCircle className="h-4 w-4" />
                <span>بدء رحلة جديدة</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {queuedJourneys.map((j, idx) => (
                <div
                  key={j.id}
                  className={`p-4 sm:p-5 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        رحلة ميدانية ({j.events.length} حركات)
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        <span className="tabular-nums">
                          {new Date(j.startPoint.timestampIso).toLocaleString('ar-SY')}
                        </span>
                        <span className="mx-1.5">·</span>
                        <span>{j.governorate}</span>
                      </p>
                    </div>

                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                      <Clock className="h-3.5 w-3.5" />
                      <span>
                        {j.syncState === 'syncing'
                          ? 'جاري الإرسال'
                          : j.syncState === 'sync_error'
                          ? 'تعذر الإرسال'
                          : 'بانتظار الإنترنت'}
                      </span>
                    </span>
                  </div>

                  {j.events.length > 0 && (
                    <p className="mt-2 text-xs text-slate-600">
                      {j.events.map((e) => JOURNEY_EVENT_LABELS[e.type]).join(' · ')}
                    </p>
                  )}

                  {j.lastError && <p className="mt-2 text-xs text-red-600">{j.lastError}</p>}

                  <div className="mt-4 flex flex-wrap gap-2">
                    {isOnline && hasSessionToken && (
                      <button
                        type="button"
                        onClick={async () => {
                          await syncAllPendingClients(user);
                          const res = await syncSingleOutboxJourney(j);
                          await refreshOutbox();
                          await loadClientsList();
                          await loadSyncedHistory();
                          if (res.ok) setToastMsg(`تم إرسال الرحلة (${res.tripCode || ''}) بنجاح.`);
                        }}
                        className="min-h-[40px] rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        إرسال الآن
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={async () => {
                        await deleteOutboxJourney(j.id);
                        await refreshOutbox();
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              ))}

              {legacyOutbox.map((item, idx) => (
                <div
                  key={item.clientReportId}
                  className={`p-4 sm:p-5 ${(queuedJourneys.length + idx) % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">{item.clientName}</h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {new Date(item.visitedAtIso).toLocaleString('ar-SY')} · {item.governorate}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isOnline && hasSessionToken && (
                        <button
                          type="button"
                          onClick={async () => {
                            await syncAllPendingClients(user);
                            await syncSingleOutboxReport(item, user);
                            await refreshOutbox();
                            await loadSyncedHistory();
                          }}
                          className="min-h-[38px] rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white"
                        >
                          إرسال
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteOutboxReport(item.clientReportId);
                          await refreshOutbox();
                        }}
                        className="min-h-[38px] rounded-xl border border-red-200 px-3 text-xs text-red-600"
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                رحلاتي المرسلة والمتزامنة
              </h2>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                مرتبة من الأحدث إلى الأقدم · الإجمالي: {syncedJourneys.length}
              </p>
            </div>
            <button
              type="button"
              disabled={!isOnline}
              onClick={loadSyncedHistory}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>تحديث</span>
            </button>
          </div>

          {syncedJourneys.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-slate-700">لم تقم بإرسال أي رحلات بعد.</p>
              <button
                type="button"
                onClick={() => setActiveTab('new')}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <PlusCircle className="h-4 w-4" />
                <span>بدء أول رحلة</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {syncedJourneys.map((journey, idx) => (
                <div
                  key={journey.id}
                  className={`p-4 sm:p-5 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-0.5 font-mono-tabular text-xs font-bold text-teal-800">
                          <Navigation className="h-3 w-3" />
                          <span>{journey.tripCode}</span>
                        </span>
                        <h3 className="text-sm font-bold text-slate-900">
                          {journey.eventCount} حركات مسجلة
                        </h3>
                        {journey.editApprovalStatus === 'requested' && (
                          <span className="rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-200">
                            بانتظار موافقة المحاسب على التعديل
                          </span>
                        )}
                        {journey.editApprovalStatus === 'approved' && (
                          <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 border border-emerald-200">
                            مسموح بالتعديل الآن
                          </span>
                        )}
                        {journey.editApprovalStatus === 'rejected' && (
                          <span className="rounded-lg bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 border border-red-200">
                            تم رفض طلب التعديل
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        <span className="font-mono-tabular">
                          {new Date(journey.startedAtIso).toLocaleString('ar-SY')}
                        </span>
                        <span className="mx-1.5">·</span>
                        <span>{journey.governorate}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          journey.reviewStatus === 'approved' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {journey.reviewStatus === 'approved' ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <Clock className="h-4 w-4" />
                        )}
                        <span>{REVIEW_STATUS_LABELS[journey.reviewStatus]}</span>
                      </span>

                      <button
                        type="button"
                        onClick={() => setSelectedJourney(journey)}
                        className="min-h-[36px] rounded-xl border border-teal-700 px-3 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                      >
                        {journey.editApprovalStatus === 'approved' ? 'فتح وتعديل' : 'إظهار التفاصيل'}
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-teal-700" />
                      <span>{journey.gpsCount} GPS</span>
                    </span>
                    <span>· {journey.audioCount} تسجيل صوتي</span>
                    <span>· {journey.photoCount} صور</span>
                    {journey.videoCount > 0 && <span>· {journey.videoCount} فيديو</span>}
                  </div>

                  {journey.supervisorNotes && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">ملاحظة المشرف: </span>
                      <span>{journey.supervisorNotes}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mobile Bottom Thumb-Zone Navigation Bar */}
      <nav
        aria-label="تنقل المندوب"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md sm:hidden pb-safe"
      >
        <div className="grid h-15 grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => setActiveTab('new')}
            className={`flex h-full flex-col items-center justify-center gap-1 ${
              activeTab === 'new' ? 'font-semibold text-teal-700' : 'text-slate-500'
            }`}
          >
            <PlusCircle className="h-5 w-5" />
            <span className="text-[11px] leading-none">رحلة جديدة</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('clients')}
            className={`flex h-full flex-col items-center justify-center gap-1 ${
              activeTab === 'clients' ? 'font-semibold text-teal-700' : 'text-slate-500'
            }`}
          >
            <Users className="h-5 w-5" />
            <span className="text-[11px] leading-none tabular-nums">
              عملائي ({clients.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('outbox')}
            className={`relative flex h-full flex-col items-center justify-center gap-1 ${
              activeTab === 'outbox' ? 'font-semibold text-teal-700' : 'text-slate-500'
            }`}
          >
            <FolderSync className="h-5 w-5" />
            <span className="text-[11px] leading-none tabular-nums">
              الصادر ({totalOutboxCount})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`flex h-full flex-col items-center justify-center gap-1 ${
              activeTab === 'history' ? 'font-semibold text-teal-700' : 'text-slate-500'
            }`}
          >
            <FileText className="h-5 w-5" />
            <span className="text-[11px] leading-none tabular-nums">
              رحلاتي ({syncedJourneys.length})
            </span>
          </button>
        </div>
      </nav>

      <JourneyDetailDrawer
        journey={selectedJourney}
        userRole={user.role}
        onClose={() => setSelectedJourney(null)}
        onUpdated={() => {
          setSelectedJourney(null);
          void loadSyncedHistory();
        }}
      />
    </div>
  );
};
