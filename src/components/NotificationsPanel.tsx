import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck, ChevronLeft, X } from 'lucide-react';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../lib/api';
import type { AppNotification } from '../types/field';

interface NotificationsPanelProps {
  unreadCount: number;
  isOnline: boolean;
  onClearedUnread: () => void;
  onDecrementUnread?: () => void;
  onOpenReport?: (reportId: string) => void;
}

export const NotificationsPanel: React.FC<NotificationsPanelProps> = ({
  unreadCount,
  isOnline,
  onClearedUnread,
  onDecrementUnread,
  onOpenReport,
}) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);

  const loadList = async () => {
    if (!isOnline) return;
    setLoading(true);
    try {
      const list = await fetchNotifications();
      setItems(list);
    } catch {
      // Ignore offline errors
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadList();
    }
  }, [open]);

  const handleMarkAllRead = async () => {
    if (!isOnline) return;
    await markAllNotificationsRead();
    setItems((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    onClearedUnread();
  };

  const handleNotificationClick = async (n: AppNotification) => {
    if (n.is_read === 0 && isOnline) {
      setItems((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, is_read: 1 } : item))
      );
      onDecrementUnread?.();
      markNotificationRead(n.id).catch(() => {
        // Non-fatal
      });
    }
    if (n.report_id && onOpenReport) {
      setOpen(false);
      onOpenReport(n.report_id);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        aria-label="الإشعارات"
      >
        <Bell className="h-4 w-4 text-slate-600" />
        {unreadCount > 0 && (
          <span className="mr-1.5 font-mono-tabular text-xs font-bold text-teal-700">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-12 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <span className="font-display text-sm font-bold text-slate-900">الإشعارات</span>
              <div className="flex items-center gap-2">
                {items.some((n) => n.is_read === 0) && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>قراءة الكل</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-slate-400 hover:text-slate-600"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {loading ? (
                <p className="p-4 text-center text-xs text-slate-500">جاري التحميل...</p>
              ) : items.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">لا توجد إشعارات حالياً.</p>
              ) : (
                items.map((n) => {
                  const hasReport = Boolean(n.report_id && onOpenReport);
                  const rowClass = `w-full p-3.5 text-right transition-colors ${
                    n.is_read === 0 ? 'bg-teal-50/40' : 'bg-white'
                  } ${hasReport ? 'cursor-pointer hover:bg-teal-50/80' : ''}`;

                  if (hasReport) {
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => handleNotificationClick(n)}
                        className={`block ${rowClass}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900">{n.title}</p>
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-700 shrink-0">
                            <span>فتح</span>
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">{n.body}</p>
                        <p className="mt-1.5 font-mono-tabular text-[11px] text-slate-400">
                          {new Date(n.created_at).toLocaleString('ar-SY')}
                        </p>
                      </button>
                    );
                  }

                  return (
                    <div key={n.id} className={rowClass}>
                      <p className="text-xs font-bold text-slate-900">{n.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{n.body}</p>
                      <p className="mt-1.5 font-mono-tabular text-[11px] text-slate-400">
                        {new Date(n.created_at).toLocaleString('ar-SY')}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
