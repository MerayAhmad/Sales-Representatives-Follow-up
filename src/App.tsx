import { useEffect, useState } from 'react';
import { CheckCircle2, LogOut, WifiOff } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NotificationsPanel } from './components/NotificationsPanel';
import { PendingApprovalScreen } from './components/PendingApprovalScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RepFieldWorkspace } from './components/RepFieldWorkspace';
import { ReportDetailDrawer } from './components/ReportDetailDrawer';
import { SupervisorDashboard } from './components/SupervisorDashboard';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  ApiError,
  fetchCurrentUser,
  fetchReportById,
  getAuthToken,
  logoutSession,
  setUnauthorizedHandler,
} from './lib/api';
import {
  cacheUserProfile,
  clearCachedUserProfile,
  getCachedUserProfile,
} from './lib/offlineDb';
import { ROLE_LABELS, type UserProfile, type VisitReport } from './types/field';

function AppShell() {
  const isOnline = useOnlineStatus();
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [approvalBanner, setApprovalBanner] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [adminViewMode, setAdminViewMode] = useState<'admin' | 'supervisor' | 'rep'>('admin');
  const [supViewMode, setSupViewMode] = useState<'supervisor' | 'rep'>('supervisor');
  const [notificationReport, setNotificationReport] = useState<VisitReport | null>(null);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      setSessionNotice(msg);
      setProfile(null);
      setApprovalBanner(null);
      void clearCachedUserProfile();
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, []);

  // Restore session cleanly across app close/reopen using server-side HttpOnly session cookie (or cached profile when offline)
  useEffect(() => {
    let active = true;
    (async () => {
      if (navigator.onLine) {
        try {
          const fresh = await fetchCurrentUser();
          if (active) {
            setProfile(fresh);
            if (fresh.role === 'admin') setAdminViewMode('admin');
            if (fresh.role === 'supervisor') setSupViewMode('supervisor');
            await cacheUserProfile(fresh);
          }
          if (active) setReady(true);
          return;
        } catch (err) {
          // If 401/403 (never logged in, signed out, or expired), clear cached profile and show AuthGate cleanly
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            await clearCachedUserProfile();
            if (active) setReady(true);
            return;
          }
        }
      }

      // Offline startup or transient server error: restore cached profile for offline field entry
      const cached = await getCachedUserProfile();
      if (cached && active) {
        setProfile(cached);
        if (cached.role === 'admin') setAdminViewMode('admin');
        if (cached.role === 'supervisor') setSupViewMode('supervisor');
      }
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Unlock session token automatically from HttpOnly cookie when reconnecting online
  useEffect(() => {
    if (!profile || !isOnline || getAuthToken()) return;
    fetchCurrentUser()
      .then(async (fresh) => {
        setProfile(fresh);
        await cacheUserProfile(fresh);
      })
      .catch(() => {
        // Handled by unauthorized handler if session expired
      });
  }, [profile, isOnline]);

  // Poll notifications / user status periodically while online
  useEffect(() => {
    if (!profile || !isOnline) return;
    const timer = window.setInterval(async () => {
      try {
        const fresh = await fetchCurrentUser();
        setProfile(fresh);
        await cacheUserProfile(fresh);
      } catch {
        // Ignore transient poll failure
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [profile?.id, isOnline]);

  const handleSignOut = async () => {
    await logoutSession();
    await clearCachedUserProfile();
    setProfile(null);
    setApprovalBanner(null);
    setNotificationReport(null);
  };

  const handleOpenReportFromNotification = async (reportId: string) => {
    setNotificationError(null);
    try {
      const report = await fetchReportById(reportId);
      setNotificationReport(report);
    } catch (err) {
      setNotificationError(
        err instanceof Error ? err.message : 'تعذر فتح تفاصيل الاستمارة المطلوبة.'
      );
    }
  };

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" />
          <p className="mt-3 text-sm font-medium text-slate-600">جاري تجهيز أكبيطرة الميداني...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <AuthGate
        isOnline={isOnline}
        initialNotice={sessionNotice}
        onAuthenticated={(user) => {
          setSessionNotice(null);
          setProfile(user);
          if (user.role === 'admin') setAdminViewMode('admin');
          if (user.role === 'supervisor') setSupViewMode('supervisor');
        }}
      />
    );
  }

  if (profile.status !== 'active') {
    return (
      <PendingApprovalScreen
        user={profile}
        isOnline={isOnline}
        onApproved={async (updated) => {
          setProfile(updated);
          await cacheUserProfile(updated);
          if (updated.status === 'active') {
            const linkedParts: string[] = [];
            if (updated.supervisorName) linkedParts.push(`المشرف: ${updated.supervisorName}`);
            if (updated.accountantName) linkedParts.push(`المحاسب: ${updated.accountantName}`);
            setApprovalBanner(
              linkedParts.length > 0
                ? `تم قبول طلبك وتفعيل حسابك! تم ربطك بـ ${linkedParts.join(' و ')}.`
                : 'تم قبول طلبك وتفعيل حسابك من قبل مدير النظام! يمكنك الآن استخدام التطبيق.'
            );
          }
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src="/assets/aistudio/_______7d4fc6a7.JPG"
              alt="ACDIVET"
              className="h-7 w-auto object-contain sm:h-8"
            />
            <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap sm:text-lg">
              أكبيطرة الميداني
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <NotificationsPanel
              unreadCount={profile.unreadNotifications}
              isOnline={isOnline}
              onClearedUnread={() =>
                setProfile((prev) => (prev ? { ...prev, unreadNotifications: 0 } : prev))
              }
              onDecrementUnread={() =>
                setProfile((prev) =>
                  prev
                    ? { ...prev, unreadNotifications: Math.max(0, prev.unreadNotifications - 1) }
                    : prev
                )
              }
              onOpenReport={handleOpenReportFromNotification}
            />
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              title="تسجيل الخروج"
            >
              <LogOut className="h-4 w-4 text-slate-500" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>
      </header>

      {!isOnline && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900">
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>وضع العمل دون إنترنت — تُحفظ بيانات العملاء والتقارير محلياً وتُزامن تلقائياً عند توفر الشبكة</span>
          </span>
        </div>
      )}

      {approvalBanner && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-2">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
              <span>{approvalBanner}</span>
            </span>
            <button
              type="button"
              onClick={() => setApprovalBanner(null)}
              className="text-emerald-700 hover:text-emerald-900"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {notificationError && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-2">
            <span>{notificationError}</span>
            <button
              type="button"
              onClick={() => setNotificationError(null)}
              className="text-red-700 hover:text-red-900"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* Role Context & Switch Bar */}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {profile.role === 'admin' ? (
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setAdminViewMode('admin')}
                className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  adminViewMode === 'admin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                إدارة النظام والموافقات
              </button>
              <button
                type="button"
                onClick={() => setAdminViewMode('supervisor')}
                className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  adminViewMode === 'supervisor'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                لوحة التقارير
              </button>
              <button
                type="button"
                onClick={() => setAdminViewMode('rep')}
                className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  adminViewMode === 'rep'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                نموذج المندوب
              </button>
            </div>
          ) : profile.role === 'supervisor' ? (
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setSupViewMode('supervisor')}
                className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  supViewMode === 'supervisor'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                لوحة مشرف المندوبين
              </button>
              <button
                type="button"
                onClick={() => setSupViewMode('rep')}
                className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  supViewMode === 'rep'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                تسجيل زيارة ميدانية
              </button>
            </div>
          ) : (
            <span className="text-xs font-semibold text-teal-800">
              {profile.role === 'accountant' ? 'لوحة المحاسب' : ROLE_LABELS[profile.role]}
            </span>
          )}

          <p className="text-xs text-slate-500">
            <span className="font-semibold text-slate-800">{profile.fullName}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{ROLE_LABELS[profile.role]}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{profile.governorate}</span>
          </p>
        </div>
      </div>

      {profile.role === 'admin' ? (
        adminViewMode === 'admin' ? (
          <AdminDashboard
            user={profile}
            isOnline={isOnline}
            refreshTick={refreshTick}
            onProfileUpdated={(updated) => setProfile(updated)}
          />
        ) : adminViewMode === 'supervisor' ? (
          <SupervisorDashboard user={profile} isOnline={isOnline} refreshTick={refreshTick} />
        ) : (
          <RepFieldWorkspace user={profile} isOnline={isOnline} />
        )
      ) : profile.role === 'supervisor' ? (
        supViewMode === 'supervisor' ? (
          <SupervisorDashboard user={profile} isOnline={isOnline} refreshTick={refreshTick} />
        ) : (
          <RepFieldWorkspace user={profile} isOnline={isOnline} />
        )
      ) : profile.role === 'accountant' ? (
        <SupervisorDashboard user={profile} isOnline={isOnline} refreshTick={refreshTick} />
      ) : (
        <RepFieldWorkspace user={profile} isOnline={isOnline} />
      )}

      <ReportDetailDrawer
        report={notificationReport}
        userRole={profile.role}
        onClose={() => setNotificationReport(null)}
        onUpdated={() => {
          setNotificationReport(null);
          setRefreshTick((t) => t + 1);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
