import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardEdit,
  Clock,
  CloudUpload,
  FileText,
  FolderSync,
  Lock,
  MapPin,
  Mic,
  PauseCircle,
  PlusCircle,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { fetchClients, fetchCurrentUser, getAuthToken, loginWithUsername } from '../lib/api';
import {
  cacheSyncedClients,
  cacheSyncedReports,
  deleteOutboxReport,
  getCachedSyncedReports,
  getCombinedRepClients,
  getOutboxClients,
  getOutboxReports,
  saveOutboxReport,
} from '../lib/offlineDb';
import {
  fetchReports,
  syncAllPendingClients,
  syncAllPendingReports,
  syncSingleOutboxReport,
} from '../lib/syncService';
import { PersonalStopForm } from './PersonalStopForm';
import { RepClientsManager } from './RepClientsManager';
import { VisitForm } from './VisitForm';
import {
  CLIENT_TYPE_LABELS,
  CURRENCY_SHORT_LABELS,
  FINANCIAL_TYPE_LABELS,
  NO_FINANCIAL_REASON_LABELS,
  REVIEW_STATUS_LABELS,
  type ClientRecord,
  type LocalOutboxReport,
  type ReportCategory,
  type UserProfile,
  type VisitReport,
} from '../types/field';

interface RepFieldWorkspaceProps {
  user: UserProfile;
  isOnline: boolean;
}

type RepTab = 'new' | 'clients' | 'outbox' | 'history';

export const RepFieldWorkspace: React.FC<RepFieldWorkspaceProps> = ({ user, isOnline }) => {
  const [activeTab, setActiveTab] = useState<RepTab>('new');
  const [newEntryCategory, setNewEntryCategory] = useState<ReportCategory>('visit');
  const [outbox, setOutbox] = useState<LocalOutboxReport[]>([]);
  const [pendingClientsCount, setPendingClientsCount] = useState(0);
  const [clients, setClients] = useState<(ClientRecord & { isPendingSync?: boolean })[]>([]);
  const [preselectedClient, setPreselectedClient] = useState<ClientRecord | null>(null);
  const [syncedReports, setSyncedReports] = useState<VisitReport[]>([]);
  const [editingDraft, setEditingDraft] = useState<LocalOutboxReport | null>(null);
  const [formKey, setFormKey] = useState(1);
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
        .then(() => {
          setHasSessionToken(Boolean(getAuthToken()));
        })
        .catch(() => {
          setHasSessionToken(false);
        });
    }
  }, [isOnline]);

  const refreshOutbox = useCallback(async () => {
    const [items, pendingCli] = await Promise.all([
      getOutboxReports(user.uid),
      getOutboxClients(user.uid),
    ]);
    setOutbox(items);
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
      // Keep local/cached clients on transient failure
    }
  }, [user.uid, isOnline]);

  useEffect(() => {
    refreshOutbox();
    loadClientsList();
  }, [refreshOutbox, loadClientsList]);

  const loadSyncedHistory = useCallback(async () => {
    const cached = await getCachedSyncedReports(user.uid);
    if (cached.length > 0) {
      setSyncedReports(cached);
    }
    if (!isOnline || !getAuthToken()) return;
    try {
      const list = await fetchReports('mine');
      setSyncedReports(list);
      await cacheSyncedReports(list);
    } catch {
      // Keep cached reports on transient failure
    }
  }, [user.uid, isOnline]);

  useEffect(() => {
    loadSyncedHistory();
  }, [loadSyncedHistory]);

  const handleSyncAll = useCallback(async () => {
    if (!isOnline || syncingAll || !getAuthToken()) return;
    setSyncingAll(true);
    try {
      const cliResult = await syncAllPendingClients(user);
      const repResult = await syncAllPendingReports(user);
      await Promise.all([refreshOutbox(), loadClientsList(), loadSyncedHistory()]);

      const totalSynced = cliResult.synced + repResult.synced;
      const totalFailed = cliResult.failed + repResult.failed;
      if (totalSynced > 0 && totalFailed === 0) {
        const recipients: string[] = [];
        if (user.supervisorName) recipients.push(`مشرفك (${user.supervisorName})`);
        if (user.accountantName) recipients.push(`المحاسب (${user.accountantName})`);
        setToastMsg(
          recipients.length > 0
            ? `تمت مزامنة البيانات (${repResult.synced} تقرير، ${cliResult.synced} عميل) وإرسالها إلى ${recipients.join(' و ')}.`
            : `تمت مزامنة البيانات بنجاح.`
        );
      } else if (totalSynced > 0 && totalFailed > 0) {
        setToastMsg(`تمت مزامنة ${totalSynced} عنصر، وتعذر إرسال ${totalFailed}.`);
      }
    } finally {
      setSyncingAll(false);
    }
  }, [isOnline, syncingAll, user, refreshOutbox, loadClientsList, loadSyncedHistory]);

  useEffect(() => {
    if (isOnline && hasSessionToken) {
      const hasPendingReports = outbox.some(
        (item) => item.syncState === 'pending_sync' || item.syncState === 'sync_error'
      );
      if (hasPendingReports || pendingClientsCount > 0) {
        handleSyncAll();
      }
    }
  }, [isOnline, hasSessionToken, outbox, pendingClientsCount, handleSyncAll]);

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

  const pendingReportsCount = outbox.filter((r) => r.syncState !== 'draft').length;
  const totalPendingCount = pendingReportsCount + pendingClientsCount;
  const draftCount = outbox.filter((r) => r.syncState === 'draft').length;

  const activeCategory: ReportCategory = editingDraft
    ? editingDraft.reportCategory || 'visit'
    : newEntryCategory;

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

      {/* Inline session unlock only if HttpOnly cookie was absent/expired after offline start */}
      {isOnline && !hasSessionToken && (
        <form
          onSubmit={handleReauthForSync}
          className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
            <Lock className="h-4 w-4 shrink-0" />
            <span>أدخل كلمة المرور لتأكيد الجلسة ومزامنة العملاء والتقارير:</span>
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
            onClick={() => {
              setEditingDraft(null);
              setActiveTab('new');
            }}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'new'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <PlusCircle className="h-4 w-4" />
            <span>نموذج جديد</span>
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
            <span>صندوق الصادر ({outbox.length})</span>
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
            <span>تقاريري ({syncedReports.length})</span>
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
        <div className="space-y-6">
          {!editingDraft && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setNewEntryCategory('visit')}
                className={`flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-bold transition-colors ${
                  activeCategory === 'visit'
                    ? 'border-teal-700 bg-teal-700 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <PlusCircle className="h-5 w-5 shrink-0" />
                <span>زيارة ميدانية جديدة</span>
              </button>

              <button
                type="button"
                onClick={() => setNewEntryCategory('personal_stop')}
                className={`flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-bold transition-colors ${
                  activeCategory === 'personal_stop'
                    ? 'border-amber-700 bg-amber-700 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <PauseCircle className="h-5 w-5 shrink-0" />
                <span>توقف لأسباب خاصة</span>
              </button>
            </div>
          )}

          {activeCategory === 'personal_stop' ? (
            <PersonalStopForm
              key={`stop-${formKey}-${editingDraft?.clientReportId || 'fresh'}`}
              user={user}
              isOnline={isOnline && hasSessionToken}
              initialDraft={editingDraft}
              onCancelEdit={
                editingDraft
                  ? () => {
                      setEditingDraft(null);
                      setActiveTab('outbox');
                    }
                  : undefined
              }
              onSaved={async (outcome, message) => {
                await Promise.all([refreshOutbox(), loadSyncedHistory()]);
                setEditingDraft(null);
                setFormKey((k) => k + 1);
                setToastMsg(message);
                if (outcome === 'draft' || outcome === 'queued') {
                  setActiveTab('outbox');
                } else {
                  setActiveTab('history');
                }
              }}
            />
          ) : (
            <VisitForm
              key={`${formKey}-${editingDraft?.clientReportId || preselectedClient?.id || 'fresh'}`}
              user={user}
              isOnline={isOnline && hasSessionToken}
              clients={clients}
              preselectedClient={preselectedClient}
              initialDraft={editingDraft}
              onClientsChanged={async () => {
                await refreshOutbox();
                await loadClientsList();
              }}
              onCancelEdit={
                editingDraft
                  ? () => {
                      setEditingDraft(null);
                      setActiveTab('outbox');
                    }
                  : undefined
              }
              onSaved={async (outcome, message) => {
                await Promise.all([refreshOutbox(), loadClientsList(), loadSyncedHistory()]);
                setEditingDraft(null);
                setPreselectedClient(null);
                setFormKey((k) => k + 1);
                setToastMsg(message);
                if (outcome === 'draft' || outcome === 'queued') {
                  setActiveTab('outbox');
                } else {
                  setActiveTab('history');
                }
              }}
            />
          )}
        </div>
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
          onStartVisitForClient={(client) => {
            setEditingDraft(null);
            setPreselectedClient(client);
            setNewEntryCategory('visit');
            setFormKey((k) => k + 1);
            setActiveTab('new');
          }}
        />
      )}

      {activeTab === 'outbox' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                صندوق الصادر والمسودات المحلية
              </h2>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                مسودات: {draftCount} · تقارير بانتظار المزامنة: {pendingReportsCount} · عملاء بانتظار المزامنة: {pendingClientsCount}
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

          {outbox.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                لا توجد تقارير محفوظة محلياً في صندوق الصادر.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('new')}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <PlusCircle className="h-4 w-4" />
                <span>تسجيل زيارة جديدة</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {outbox.map((item) => {
                const isPersonalStop = item.reportCategory === 'personal_stop';
                return (
                  <div key={item.clientReportId} className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {isPersonalStop ? 'توقف لأسباب خاصة' : item.clientName}
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                          {!isPersonalStop && (
                            <>
                              <span>{CLIENT_TYPE_LABELS[item.clientType]}</span>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                            </>
                          )}
                          <span>{item.governorate}</span>
                          {item.area && (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span>{item.area}</span>
                            </>
                          )}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {new Date(item.visitedAtIso).toLocaleString('ar-SY')}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        {item.syncState === 'draft' && (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <ClipboardEdit className="h-3.5 w-3.5" />
                            <span>مسودة</span>
                          </span>
                        )}
                        {item.syncState === 'pending_sync' && (
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <Clock className="h-3.5 w-3.5" />
                            <span>بانتظار الإنترنت</span>
                          </span>
                        )}
                        {item.syncState === 'syncing' && (
                          <span className="inline-flex items-center gap-1 text-teal-700">
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            <span>جاري الإرسال</span>
                          </span>
                        )}
                        {item.syncState === 'sync_error' && (
                          <span className="inline-flex items-center gap-1 text-red-700">
                            <AlertCircle className="h-3.5 w-3.5" />
                            <span>تعذر الإرسال</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      {item.visitOutcomeType === 'without_financial' &&
                        item.noFinancialReasons &&
                        item.noFinancialReasons.length > 0 && (
                          <span>
                            {item.noFinancialReasons
                              .map((r) => NO_FINANCIAL_REASON_LABELS[r] || r)
                              .join(' + ')}
                          </span>
                        )}
                      {item.financialTypes.length > 0 && (
                        <span>
                          {item.financialTypes.map((ft) => FINANCIAL_TYPE_LABELS[ft]).join(' + ')}
                        </span>
                      )}
                      {item.invoiceAmount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular font-semibold text-slate-800">
                            {item.invoiceAmount.toLocaleString('en-US')}{' '}
                            {CURRENCY_SHORT_LABELS[item.invoiceCurrency]}
                          </span>
                        </>
                      )}
                      {item.voiceNote && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-teal-700">
                            <Mic className="h-3.5 w-3.5" />
                            <span>رسالة صوتية ({item.voiceNote.durationSec}ث)</span>
                          </span>
                        </>
                      )}
                      {item.hasGps && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-teal-700">
                            <MapPin className="h-3.5 w-3.5" />
                            <span>GPS موثق</span>
                          </span>
                        </>
                      )}
                      {item.photos.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{item.photos.length} صور مرفقة</span>
                        </>
                      )}
                    </div>

                    {item.lastError && (
                      <p className="mt-2 text-xs text-red-600">{item.lastError}</p>
                    )}

                    <div className="mt-4 flex flex-wrap gap-2">
                      {item.syncState === 'draft' && (
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = { ...item, syncState: 'pending_sync' as const };
                            await saveOutboxReport(updated);
                            await refreshOutbox();
                            if (isOnline && hasSessionToken) {
                              await syncAllPendingClients(user);
                              await syncSingleOutboxReport(updated, user);
                              await refreshOutbox();
                              await loadClientsList();
                              await loadSyncedHistory();
                            }
                          }}
                          className="min-h-[40px] rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                        >
                          تجهيز للإرسال
                        </button>
                      )}

                      {(item.syncState === 'pending_sync' || item.syncState === 'sync_error') &&
                        isOnline &&
                        hasSessionToken && (
                          <button
                            type="button"
                            onClick={async () => {
                              await syncAllPendingClients(user);
                              const ok = await syncSingleOutboxReport(item, user);
                              await refreshOutbox();
                              await loadClientsList();
                              await loadSyncedHistory();
                              if (ok) setToastMsg('تم إرسال التقرير بنجاح.');
                            }}
                            className="min-h-[40px] rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                          >
                            إرسال الآن
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={() => {
                          setEditingDraft(item);
                          setActiveTab('new');
                        }}
                        className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        تعديل
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          await deleteOutboxReport(item.clientReportId);
                          await refreshOutbox();
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>حذف</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="border-b border-slate-200 pb-4">
            <h2 className="font-display text-xl font-bold text-slate-900">
              تقاريري المرسلة والمتزامنة
            </h2>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              إجمالي التقارير المتزامنة: {syncedReports.length}
            </p>
          </div>

          {syncedReports.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-slate-700">لم تقم بإرسال أي تقارير بعد.</p>
              <button
                type="button"
                onClick={() => setActiveTab('new')}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <PlusCircle className="h-4 w-4" />
                <span>تسجيل أول زيارة</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {syncedReports.map((report) => {
                const amount = report.invoiceAmount ?? report.orderValueSyp ?? 0;
                const currency = report.invoiceCurrency || 'SYP';
                const isPersonalStop = report.reportCategory === 'personal_stop';
                return (
                  <div key={report.id} className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {isPersonalStop ? 'توقف لأسباب خاصة' : report.clientName}
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                          {!isPersonalStop && (
                            <>
                              <span>{CLIENT_TYPE_LABELS[report.clientType]}</span>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                            </>
                          )}
                          <span>{report.governorate}</span>
                          {report.area && (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span>{report.area}</span>
                            </>
                          )}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {new Date(report.visitedAtIso).toLocaleString('ar-SY')}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        {report.reviewStatus === 'approved' && (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="h-4 w-4" />
                            <span>{REVIEW_STATUS_LABELS.approved}</span>
                          </span>
                        )}
                        {report.reviewStatus === 'pending' && (
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <Clock className="h-4 w-4" />
                            <span>{REVIEW_STATUS_LABELS.pending}</span>
                          </span>
                        )}
                        {report.reviewStatus === 'follow_up' && (
                          <span className="inline-flex items-center gap-1 text-red-700">
                            <AlertCircle className="h-4 w-4" />
                            <span>{REVIEW_STATUS_LABELS.follow_up}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      {report.visitOutcomeType === 'without_financial' &&
                        report.noFinancialReasons &&
                        report.noFinancialReasons.length > 0 && (
                          <span>
                            {report.noFinancialReasons
                              .map((r) => NO_FINANCIAL_REASON_LABELS[r] || r)
                              .join(' + ')}
                          </span>
                        )}
                      {report.financialTypes && report.financialTypes.length > 0 && (
                        <span>
                          {report.financialTypes
                            .map((ft) => FINANCIAL_TYPE_LABELS[ft] || ft)
                            .join(' + ')}
                        </span>
                      )}
                      {amount > 0 && (
                        <>
                          {report.financialTypes && report.financialTypes.length > 0 && (
                            <span aria-hidden="true">·</span>
                          )}
                          <span className="font-mono-tabular font-semibold text-slate-800">
                            {amount.toLocaleString('en-US')} {CURRENCY_SHORT_LABELS[currency]}
                          </span>
                        </>
                      )}
                      {report.hasVoiceNote && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-teal-700">
                            <Mic className="h-3.5 w-3.5" />
                            <span>{isPersonalStop ? 'تبرير صوتي' : 'ملاحظة صوتية'}</span>
                          </span>
                        </>
                      )}
                      {report.hasGps && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-teal-700">
                            <MapPin className="h-3.5 w-3.5" />
                            <span>GPS</span>
                          </span>
                        </>
                      )}
                    </div>

                    {report.supervisorNotes && (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">ملاحظة المشرف: </span>
                        <span>{report.supervisorNotes}</span>
                      </div>
                    )}
                  </div>
                );
              })}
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
            onClick={() => {
              setEditingDraft(null);
              setActiveTab('new');
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 ${
              activeTab === 'new' ? 'font-semibold text-teal-700' : 'text-slate-500'
            }`}
          >
            <PlusCircle className="h-5 w-5" />
            <span className="text-[11px] leading-none">نموذج جديد</span>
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
              الصادر ({outbox.length})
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
              تقاريري ({syncedReports.length})
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
};
