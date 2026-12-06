import React, { useEffect, useState } from 'react';
import { Clock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { fetchCurrentUser } from '../lib/api';
import { ROLE_LABELS, type UserProfile } from '../types/field';

interface PendingApprovalScreenProps {
  user: UserProfile;
  isOnline: boolean;
  onApproved: (updated: UserProfile) => void;
  onSignOut: () => void;
}

export const PendingApprovalScreen: React.FC<PendingApprovalScreenProps> = ({
  user,
  isOnline,
  onApproved,
  onSignOut,
}) => {
  const [checking, setChecking] = useState(false);

  const checkStatus = async () => {
    if (!isOnline) return;
    setChecking(true);
    try {
      const fresh = await fetchCurrentUser();
      if (fresh.status === 'active') {
        onApproved(fresh);
      } else if (fresh.status !== user.status) {
        onApproved(fresh);
      }
    } catch {
      // Ignore transient network failures
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!isOnline || user.status !== 'pending') return;
    const timer = window.setInterval(checkStatus, 8000);
    return () => window.clearInterval(timer);
  });

  const isPending = user.status === 'pending';

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
        <img
          src="/assets/aistudio/_______7d4fc6a7.JPG"
          alt="ACDIVET"
          className="mx-auto mb-4 h-10 w-auto object-contain"
        />
        <div
          className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
            isPending ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'
          }`}
        >
          {isPending ? <Clock className="h-7 w-7" /> : <ShieldAlert className="h-7 w-7" />}
        </div>

        <h1 className="mt-4 font-display text-xl font-bold text-slate-900">
          {isPending
            ? 'طلبك قيد مراجعة مدير النظام'
            : user.status === 'rejected'
            ? 'لم يتم قبول طلب التفعيل'
            : 'الحساب موقوف مؤقتاً'}
        </h1>

        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {isPending
            ? `مرحباً ${user.fullName}، تم إرسال طلب تفعيل حسابك (${ROLE_LABELS[user.role]}) إلى مدير النظام. سيصلك إشعار فور تفعيل الحساب وربطه لتتمكن من استخدام أكبيطرة الميداني.`
            : 'يرجى التواصل مع مدير النظام لمراجعة حالة حسابك.'}
        </p>

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-right text-xs text-slate-600 space-y-1">
          <div>
            <span className="font-semibold text-slate-800">اسم المستخدم: </span>
            <span className="font-mono-tabular" dir="ltr">
              @{user.username}
            </span>
          </div>
          <div>
            <span className="font-semibold text-slate-800">نوع الحساب: </span>
            <span>{ROLE_LABELS[user.role]}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{user.governorate}</span>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {isPending && (
            <button
              type="button"
              disabled={!isOnline || checking}
              onClick={checkStatus}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'جاري التحقق...' : 'تحديث حالة الطلب'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    </div>
  );
};
