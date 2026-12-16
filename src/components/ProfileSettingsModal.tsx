import React, { useEffect, useState } from 'react';
import { Loader2, UserCog, X } from 'lucide-react';
import { updateMyProfile } from '../lib/api';
import { cacheUserProfile } from '../lib/offlineDb';
import { ROLE_LABELS, SYRIAN_GOVERNORATES, type UserProfile } from '../types/field';

interface ProfileSettingsModalProps {
  open: boolean;
  user: UserProfile;
  isOnline: boolean;
  onClose: () => void;
  onSaved: (updated: UserProfile) => void;
}

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  open,
  user,
  isOnline,
  onClose,
  onSaved,
}) => {
  const [fullName, setFullName] = useState(user.fullName);
  const [username, setUsername] = useState(user.username);
  const [phone, setPhone] = useState(user.phone || '');
  const [email, setEmail] = useState(user.email || '');
  const [governorate, setGovernorate] = useState(user.governorate || SYRIAN_GOVERNORATES[0]);
  const [territory, setTerritory] = useState(user.territory || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(user.fullName);
    setUsername(user.username);
    setPhone(user.phone || '');
    setEmail(user.email || '');
    setGovernorate(user.governorate || SYRIAN_GOVERNORATES[0]);
    setTerritory(user.territory || '');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setSuccessMsg(null);
  }, [open, user]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setError('يتطلب تعديل معلومات الحساب اتصالاً بالإنترنت.');
      return;
    }
    setError(null);
    setSuccessMsg(null);

    if (fullName.trim().length < 2) {
      setError('يرجى إدخال الاسم الكامل.');
      return;
    }
    if (username.trim().length < 3) {
      setError('اسم المستخدم يجب أن لا يقل عن ٣ أحرف.');
      return;
    }
    if (newPassword && newPassword !== confirmPassword) {
      setError('كلمة المرور الجديدة وتأكيدها غير متطابقين.');
      return;
    }
    if (newPassword && !currentPassword) {
      setError('يرجى إدخال كلمة المرور الحالية لتأكيد تغيير كلمة المرور.');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateMyProfile({
        fullName: fullName.trim(),
        username: username.trim(),
        phone: phone.trim(),
        email: email.trim(),
        governorate,
        territory: territory.trim(),
        currentPassword: currentPassword || undefined,
        newPassword: newPassword || undefined,
      });
      await cacheUserProfile(updated);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg('تم تحديث معلومات حسابك بنجاح.');
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ تعديلات الحساب.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <UserCog className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                تعديل معلومات حسابي
              </h2>
              <p className="text-xs text-slate-500">
                {ROLE_LABELS[user.role]} · @{user.username}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-800">
                الاسم الكامل <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800">
                اسم المستخدم <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={40}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                dir="ltr"
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-right text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800">المحافظة</label>
              <select
                value={governorate}
                onChange={(e) => setGovernorate(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
              >
                {SYRIAN_GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800">المنطقة / القسم</label>
              <input
                type="text"
                maxLength={100}
                value={territory}
                onChange={(e) => setTerritory(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">رقم الهاتف</label>
              <input
                type="tel"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                dir="ltr"
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-right text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                البريد الإلكتروني
              </label>
              <input
                type="email"
                maxLength={150}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                dir="ltr"
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-right text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-xs font-bold text-slate-900">تغيير كلمة المرور (اختياري)</h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              اترك الحقول التالية فارغة إذا كنت لا ترغب بتغيير كلمة المرور الحالية.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">كلمة المرور الحالية</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">كلمة المرور الجديدة</label>
                <input
                  type="password"
                  minLength={6}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="٦ أحرف على الأقل"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">تأكيد كلمة المرور</label>
                <input
                  type="password"
                  minLength={6}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </p>
          )}
          {successMsg && (
            <p className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-800">
              {successMsg}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              إغلاق
            </button>
            <button
              type="submit"
              disabled={!isOnline || saving}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{saving ? 'جاري الحفظ...' : 'حفظ التغييرات'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
