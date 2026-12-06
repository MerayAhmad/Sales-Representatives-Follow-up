import React, { useEffect, useState } from 'react';
import { Lock, MapPin, ShieldCheck, UserPlus, WifiOff } from 'lucide-react';
import {
  bootstrapAdminAccount,
  fetchBootstrapStatus,
  loginWithUsername,
  registerUserAccount,
} from '../lib/api';
import { cacheUserProfile } from '../lib/offlineDb';
import { SYRIAN_GOVERNORATES, type UserProfile } from '../types/field';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  isOnline: boolean;
  initialNotice?: string | null;
  onAuthenticated: (user: UserProfile) => void;
}

type AuthTab = 'login' | 'register' | 'bootstrap';

export const AuthGate: React.FC<AuthGateProps> = ({ isOnline, initialNotice, onAuthenticated }) => {
  const [tab, setTab] = useState<AuthTab>('login');
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  // Login state
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register state (Rep, Supervisor, or Accountant)
  const [regRole, setRegRole] = useState<'rep' | 'supervisor' | 'accountant'>('rep');
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regGovernorate, setRegGovernorate] = useState(SYRIAN_GOVERNORATES[0]);
  const [regTerritory, setRegTerritory] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');

  // Admin bootstrap state
  const [admFullName, setAdmFullName] = useState('مدير النظام');
  const [admUsername, setAdmUsername] = useState('admin');
  const [admPassword, setAdmPassword] = useState('');
  const [admPhone, setAdmPhone] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialNotice || null);

  useEffect(() => {
    if (initialNotice) {
      setErrorMsg(initialNotice);
    }
  }, [initialNotice]);

  useEffect(() => {
    if (!isOnline) return;
    fetchBootstrapStatus()
      .then((res) => {
        const shouldShow = !res.adminExists && !res.envAdminConfigured;
        setNeedsBootstrap(shouldShow);
      })
      .catch(() => {
        // Ignore when offline
      });
  }, [isOnline]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setErrorMsg('يتطلب تسجيل الدخول لأول مرة اتصالاً بالإنترنت.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const { user } = await loginWithUsername({
        username: loginUsername,
        password: loginPassword,
      });
      await cacheUserProfile(user);
      onAuthenticated(user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setErrorMsg('يتطلب تقديم طلب إنشاء الحساب اتصالاً بالإنترنت.');
      return;
    }
    const cleanFullName = regFullName.trim();
    const cleanUsername = regUsername.trim().toLowerCase();
    if (cleanFullName.length < 2) {
      setErrorMsg('يرجى إدخال الاسم الكامل (حرفان على الأقل).');
      return;
    }
    if (!/^[a-z0-9._\u0600-\u06ff-]{3,40}$/.test(cleanUsername)) {
      setErrorMsg('اسم المستخدم يجب أن يكون بين ٣ و٤٠ حرفاً بدون مسافات.');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('كلمة المرور يجب أن تتكون من ٦ أحرف على الأقل.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const { user } = await registerUserAccount({
        fullName: cleanFullName,
        username: cleanUsername,
        password: regPassword,
        governorate: regGovernorate,
        territory: regTerritory.trim(),
        phone: regPhone.trim(),
        email: regEmail.trim(),
        role: regRole,
      });
      await cacheUserProfile(user);
      onAuthenticated(user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إنشاء الحساب.');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setErrorMsg('يرجى الاتصال بالإنترنت لإعداد حساب مدير النظام.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const { user } = await bootstrapAdminAccount({
        fullName: admFullName,
        username: admUsername,
        password: admPassword,
        phone: admPhone,
      });
      await cacheUserProfile(user);
      onAuthenticated(user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إعداد حساب مدير النظام.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <div className="flex items-center gap-3 shrink-0">
            <img
              src="/assets/aistudio/_______7d4fc6a7.JPG"
              alt="ACDIVET"
              className="h-8 w-auto object-contain"
            />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
              أكبيطرة الميداني
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-8 sm:px-6 lg:py-12">
        <div className="grid w-full grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="flex flex-col justify-center lg:col-span-6 lg:pt-6">
            <p className="text-xs font-semibold text-teal-700">
              إنتاج وتوزيع الأدوية البيطرية · سوريا
            </p>
            <h1 className="mt-3 font-display text-3xl font-bold leading-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
              أكبيطرة الميداني لتقارير المندوبين والإشراف الميداني
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
              نظام متكامل لجمع تقارير زيارات الصيدليات والمزارع البيطرية مع GPS والصور والعمل دون إنترنت، وإدارة تفعيل حسابات المندوبين والمشرفين وربط كل فريق بمسؤوله المباشر.
            </p>

            <div className="mt-8 grid grid-cols-1 gap-6 border-t border-slate-200 pt-8 sm:grid-cols-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <WifiOff className="h-4 w-4 text-teal-700 shrink-0" />
                  <span>عمل دون إنترنت</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  حفظ المسودات والتقارير محلياً في الهاتف ومزامنتها فور توفر الاتصال.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <MapPin className="h-4 w-4 text-teal-700 shrink-0" />
                  <span>توجيه للمشرف</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  كل مندوب مرتبط بمشرفه المباشر، وتصل تقاريره إليه فقط للمراجعة.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                  <span>اعتماد مدير النظام</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  تفعيل الحسابات الجديدة من مدير النظام مع إشعار فوري عند القبول.
                </p>
              </div>
            </div>

            {needsBootstrap && (
              <div className="mt-6 rounded-2xl border border-teal-200 bg-teal-50 p-4">
                <p className="text-xs font-semibold text-teal-900">
                  تشغيل أول مرة: لم يتم إعداد حساب مدير النظام بعد.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setTab('bootstrap');
                  }}
                  className="mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>إعداد حساب مدير النظام الآن</span>
                </button>
              </div>
            )}
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setTab('login');
                  }}
                  className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    tab === 'login'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  تسجيل الدخول
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setTab('register');
                  }}
                  className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    tab === 'register'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  إنشاء حساب جديد
                </button>
                {needsBootstrap && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setTab('bootstrap');
                    }}
                    className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      tab === 'bootstrap'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    مدير النظام
                  </button>
                )}
              </div>

              {tab === 'login' && (
                <form onSubmit={handleLogin} className="mt-6 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                      <Lock className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        الدخول إلى حسابك
                      </h2>
                      <p className="text-xs text-slate-500">
                        للمندوبين ومشرفي المندوبين والمحاسبين ومدير النظام
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-800">
                      اسم المستخدم <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                      placeholder="أدخل اسم المستخدم"
                      className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-800">
                      كلمة المرور <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  {errorMsg && (
                    <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
                      {errorMsg}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="min-h-[48px] w-full rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    {loading ? 'جاري التحقق...' : 'دخول'}
                  </button>
                </form>
              )}

              {tab === 'register' && (
                <form onSubmit={handleRegister} className="mt-6 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                      <UserPlus className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        طلب إنشاء حساب جديد
                      </h2>
                      <p className="text-xs text-slate-500">
                        يصل الطلب إلى مدير النظام لتفعيل الحساب وربطه
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">نوع الحساب</label>
                    <div className="mt-1.5 grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setRegRole('rep')}
                        className={`min-h-[44px] rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                          regRole === 'rep'
                            ? 'border-teal-700 bg-teal-50 text-teal-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        مندوب ميداني
                      </button>
                      <button
                        type="button"
                        onClick={() => setRegRole('supervisor')}
                        className={`min-h-[44px] rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                          regRole === 'supervisor'
                            ? 'border-teal-700 bg-teal-50 text-teal-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        مشرف مندوبين
                      </button>
                      <button
                        type="button"
                        onClick={() => setRegRole('accountant')}
                        className={`min-h-[44px] rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                          regRole === 'accountant'
                            ? 'border-teal-700 bg-teal-50 text-teal-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        محاسب
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800">
                      الاسم الكامل <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={regFullName}
                      onChange={(e) => setRegFullName(e.target.value)}
                      placeholder="مثال: د. أحمد العلي"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800">
                        اسم المستخدم <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={40}
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        placeholder="ahmad_vet"
                        dir="ltr"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-right text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-800">
                        كلمة المرور <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        maxLength={128}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="٦ أحرف على الأقل"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800">المحافظة</label>
                      <select
                        value={regGovernorate}
                        onChange={(e) => setRegGovernorate(e.target.value)}
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-teal-700 focus:outline-none"
                      >
                        {SYRIAN_GOVERNORATES.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-800">
                        المنطقة / خط السير (اختياري)
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={regTerritory}
                        onChange={(e) => setRegTerritory(e.target.value)}
                        placeholder="مثال: الريف الغربي"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        رقم الهاتف (اختياري)
                      </label>
                      <input
                        type="tel"
                        maxLength={30}
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="09xxxxxxxx"
                        dir="ltr"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-right text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        البريد الإلكتروني (اختياري)
                      </label>
                      <input
                        type="email"
                        maxLength={150}
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="name@example.com"
                        dir="ltr"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-right text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  {errorMsg && (
                    <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
                      {errorMsg}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="min-h-[48px] w-full rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    {loading ? 'جاري إرسال الطلب...' : 'إنشاء الحساب وإرساله للموافقة'}
                  </button>
                </form>
              )}

              {tab === 'bootstrap' && needsBootstrap && (
                <form onSubmit={handleBootstrapAdmin} className="mt-6 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        إعداد مدير النظام الأول
                      </h2>
                      <p className="text-xs text-slate-500">
                        صلاحية تفعيل المندوبين والمشرفين وربط الفرق
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800">الاسم الكامل</label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={admFullName}
                      onChange={(e) => setAdmFullName(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800">
                        اسم مستخدم المدير
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={40}
                        value={admUsername}
                        onChange={(e) => setAdmUsername(e.target.value)}
                        dir="ltr"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-right text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-800">
                        كلمة المرور
                      </label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        maxLength={128}
                        value={admPassword}
                        onChange={(e) => setAdmPassword(e.target.value)}
                        placeholder="٦ أحرف على الأقل"
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      رقم الهاتف (اختياري)
                    </label>
                    <input
                      type="tel"
                      maxLength={30}
                      value={admPhone}
                      onChange={(e) => setAdmPhone(e.target.value)}
                      dir="ltr"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 text-right text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  {errorMsg && (
                    <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
                      {errorMsg}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="min-h-[48px] w-full rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    {loading ? 'جاري الإنشاء...' : 'تأكيد وإنشاء حساب مدير النظام'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
