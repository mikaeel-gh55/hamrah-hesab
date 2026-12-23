import React, { useEffect, useState } from 'react';
import { Icon, Banner } from '../components/UI.tsx';
import { apiRequest, apiPost, setMemorySessionToken, setFirebaseAuthMode } from '../lib/api.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import type { AuthUser } from '../shared/types.ts';

export function LoginScreen({ onAuthenticated }: { onAuthenticated: (user: AuthUser) => void }) {
  const [roleTab, setRoleTab] = useState<'ADMIN' | 'ACCOUNTANT' | 'INVESTOR'>('ADMIN');
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [hasEnvPasscode, setHasEnvPasscode] = useState(false);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ hasAdmin: boolean; hasEnvPasscode: boolean }>('/api/auth/bootstrap-status', {
      requireToken: false,
    })
      .then((res) => {
        setHasAdmin(res.hasAdmin);
        setHasEnvPasscode(res.hasEnvPasscode);
      })
      .catch(() => {
        setHasAdmin(true);
      });
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiPost<{ token: string; user: AuthUser }>(
        '/api/auth/login',
        { username: username.trim(), password },
        false,
      );
      setMemorySessionToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود ناموفق بود.');
    } finally {
      setLoading(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiPost<{ token: string; user: AuthUser }>(
        '/api/auth/claim-admin',
        {
          fullName: fullName.trim(),
          username: username.trim(),
          password,
          bootstrapPasscode: bootstrapPasscode || undefined,
        },
        false,
      );
      setMemorySessionToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در راه‌اندازی اولیه حساب مدیر.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
      setFirebaseAuthMode();
      const me = await apiRequest<{ user: AuthUser }>('/api/auth/me');
      onAuthenticated(me.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود با حساب گوگل انجام نشد.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const isFirstRunSetup = hasAdmin === false && roleTab === 'ADMIN';

  return (
    <div className="min-h-screen w-full bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col justify-between px-4 py-6 max-w-md mx-auto">
      {/* Brand & Header (Exact Stitch layout) */}
      <header className="flex flex-col items-center text-center gap-3 pt-6">
        <div className="w-16 h-16 rounded-2xl bg-light-primary text-light-on-primary flex items-center justify-center">
          <Icon name="account_balance" size={32} />
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="text-[24px] font-bold text-light-primary dark:text-dark-primary">
            همراه حساب
          </h1>
          <p className="text-[14px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            مدیریت یکپارچه چک‌ها، سرمایه‌گذاران و جریان نقدینگی
          </p>
        </div>
      </header>

      {/* Login Card */}
      <main className="my-6">
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-2xl p-6 flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-[18px] font-semibold text-light-on-surface dark:text-dark-on-surface">
              {isFirstRunSetup ? 'راه‌اندازی اولیه حساب مدیر' : 'ورود به حساب کاربری'}
            </h2>
            <p className="text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {isFirstRunSetup
                ? 'اولین حساب مدیر (مالک کسب‌وکار) را تعریف کنید. این فرم پس از ثبت قفل می‌شود.'
                : roleTab === 'INVESTOR'
                  ? 'ورود اختصاصی سرمایه‌گذار برای رصد و تایید چک‌های واگذارشده به خود'
                  : 'دسترسی ویژه مدیر کسب‌وکار، حسابدار و سرمایه‌گذاران'}
            </p>
          </div>

          {/* Role Indicator Tabs (Admin / Accountant / Investor) */}
          <div
            className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant"
            role="tablist"
            aria-label="انتخاب نقش کاربری"
          >
            {(
              [
                ['ADMIN', 'مدیر (مالک)'],
                ['ACCOUNTANT', 'حسابدار'],
                ['INVESTOR', 'سرمایه‌گذار'],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={roleTab === tab}
                onClick={() => {
                  setRoleTab(tab);
                  setError(null);
                }}
                className={`py-2 px-2 rounded-md text-[12px] font-medium transition-colors ${
                  roleTab === tab
                    ? 'bg-light-primary text-light-on-primary'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {error && <Banner tone="error">{error}</Banner>}

          <form
            className="flex flex-col gap-4"
            onSubmit={isFirstRunSetup ? handleClaimAdmin : handleLogin}
          >
            {isFirstRunSetup && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">نام و نام خانوادگی مدیر</span>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="مثال: مدیر کسب‌وکار"
                  className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[14px] focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </label>
            )}

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">نام کاربری یا شماره موبایل</span>
              <input
                type="text"
                required
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="09123456789"
                autoComplete="username"
                className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[13px] tabular-nums focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">
                {isFirstRunSetup ? 'رمز عبور جدید (حداقل ۸ کاراکتر)' : 'رمز عبور'}
              </span>
              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={isFirstRunSetup ? 8 : 1}
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isFirstRunSetup ? 'new-password' : 'current-password'}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[14px] focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label="نمایش رمز عبور"
                  className="absolute left-3 text-light-on-surface-variant hover:text-light-on-surface"
                >
                  <Icon name={showPassword ? 'visibility_off' : 'visibility'} size={20} />
                </button>
              </div>
            </label>

            {isFirstRunSetup && hasEnvPasscode && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">کد امنیتی راه‌اندازی اولیه</span>
                <input
                  type="password"
                  required
                  dir="ltr"
                  value={bootstrapPasscode}
                  onChange={(e) => setBootstrapPasscode(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant text-[14px]"
                />
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-light-primary text-light-on-primary text-[14px] font-semibold hover:bg-light-primary-container transition-colors disabled:opacity-60"
            >
              <Icon name={isFirstRunSetup ? 'verified_user' : 'login'} size={20} />
              <span>
                {loading
                  ? 'در حال بررسی...'
                  : isFirstRunSetup
                    ? 'ایجاد حساب مدیر و ورود'
                    : 'ورود به همراه حساب'}
              </span>
            </button>
          </form>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
            <span className="text-[11px] text-light-on-surface-variant">یا</span>
            <div className="flex-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
          </div>

          <button
            type="button"
            disabled={googleLoading}
            onClick={handleGoogleLogin}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-[13px] font-medium hover:bg-light-surface-container-low disabled:opacity-60"
          >
            <Icon name="account_circle" size={20} className="text-info" />
            <span>{googleLoading ? 'در حال اتصال...' : 'ورود با حساب گوگل'}</span>
          </button>
        </section>
      </main>

      {/* Local Image & Security Notice (Exact Stitch footer) */}
      <footer className="flex flex-col gap-2 text-center pb-2">
        <div className="flex items-center justify-center gap-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <Icon name="verified_user" size={16} />
          <span className="text-[12px]">
            اسناد مالی در سرور مرکزی و تصاویر چک روی حافظه دستگاه ذخیره می‌شوند
          </span>
        </div>
        <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
          نسخه ۱.۰.۰ • تقویم شمسی • واحد پول: تومان
        </span>
      </footer>
    </div>
  );
}
