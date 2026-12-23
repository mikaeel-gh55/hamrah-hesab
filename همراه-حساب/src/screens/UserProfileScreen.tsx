import React, { useState } from 'react';
import { Icon, StatusBadge, Banner } from '../components/UI.tsx';
import { apiPost, setMemorySessionToken } from '../lib/api.ts';
import { formatJalaliTimestamp } from '../shared/jalali.ts';
import type { AuthUser } from '../shared/types.ts';

export function UserProfileScreen({
  user,
  onLogout,
}: {
  user: AuthUser;
  onLogout: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('رمز عبور جدید و تکرار آن مطابقت ندارند.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiPost<{ token?: string; message?: string }>('/api/auth/change-password', {
        currentPassword: currentPassword || undefined,
        newPassword,
      });
      if (res.token) setMemorySessionToken(res.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(res.message ?? 'رمز عبور با موفقیت تغییر یافت.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      <section className="bg-light-primary text-light-on-primary rounded-2xl p-6 flex items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
          <Icon name="person" size={32} />
        </div>
        <div className="flex flex-col gap-1 min-w-0">
          <h2 className="text-[18px] font-bold truncate">{user.fullName}</h2>
          <div className="flex items-center gap-2 flex-wrap">
            <StatusBadge tone={user.role === 'ADMIN' ? 'success' : 'info'}>
              {user.role === 'ADMIN' ? 'مدیر کسب‌وکار (ADMIN)' : 'حسابدار (ACCOUNTANT)'}
            </StatusBadge>
          </div>
          <span className="text-[12px] text-light-on-primary-container tabular-nums">
            {user.email || user.phone || user.username || '—'}
          </span>
        </div>
      </section>

      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex flex-col gap-2 text-[13px]">
        <h3 className="text-[15px] font-semibold mb-1">اطلاعات دسترسی</h3>
        <div className="flex justify-between py-1.5 border-b border-light-outline-variant/50">
          <span className="text-light-on-surface-variant">وضعیت حساب</span>
          <span className="font-medium text-success">{user.isActive ? 'فعال' : 'غیرفعال'}</span>
        </div>
        <div className="flex justify-between py-1.5">
          <span className="text-light-on-surface-variant">آخرین ورود</span>
          <span className="tabular-nums">{user.lastLoginAt ? formatJalaliTimestamp(user.lastLoginAt) : '—'}</span>
        </div>
      </section>

      <form
        onSubmit={handleChangePassword}
        className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3"
      >
        <h3 className="text-[15px] font-semibold">تغییر رمز عبور</h3>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">رمز عبور فعلی (در صورت داشتن رمز)</span>
          <input
            type="password"
            dir="ltr"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">رمز عبور جدید (حداقل ۸ کاراکتر) *</span>
          <input
            type="password"
            dir="ltr"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">تکرار رمز عبور جدید *</span>
          <input
            type="password"
            dir="ltr"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold disabled:opacity-50"
        >
          به‌روزرسانی رمز عبور
        </button>
      </form>

      <button
        type="button"
        onClick={onLogout}
        className="w-full py-3 rounded-xl border border-light-error text-light-error text-[14px] font-semibold inline-flex items-center justify-center gap-2 hover:bg-light-error-container/40"
      >
        <Icon name="logout" size={20} />
        <span>خروج از حساب کاربری</span>
      </button>
    </div>
  );
}
