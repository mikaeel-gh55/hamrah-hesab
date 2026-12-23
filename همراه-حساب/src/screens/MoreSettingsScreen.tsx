import React, { useEffect, useState } from 'react';
import {
  Icon,
  StatusBadge,
  Banner,
  Modal,
  EmptyState,
} from '../components/UI.tsx';
import { apiRequest, apiPost, apiPatch } from '../lib/api.ts';
import {
  exportLocalImagesBackup,
  restoreLocalImagesBackup,
  listAllLocalCheckImages,
} from '../lib/localImages.ts';
import { downloadJsonFile } from '../lib/exportUtils.ts';
import { formatJalaliTimestamp, toPersianDigits } from '../shared/jalali.ts';
import { USER_ROLE_LABELS, type AuthUser, type UserRole } from '../shared/types.ts';
import type { ScreenRoute } from '../components/AppShell.tsx';

interface UserRow {
  id: number;
  fullName: string;
  username: string | null;
  phone: string | null;
  email: string | null;
  role: UserRole;
  investorId: number | null;
  investorName: string | null;
  isActive: boolean;
}

interface InvestorOption {
  id: number;
  fullName: string;
  phone: string;
}

interface AuditLogRow {
  id: number;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  summary: string;
  createdAt: string;
}

interface SettingsRow {
  businessName: string;
  defaultDueSoonDays: number;
  notes: string | null;
}

export function MoreSettingsScreen({
  user,
  pendingApprovalsCount,
  onNavigate,
  onSettingsUpdated,
}: {
  user: AuthUser;
  pendingApprovalsCount: number;
  onNavigate: (r: ScreenRoute) => void;
  onSettingsUpdated: (businessName: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [localImagesCount, setLocalImagesCount] = useState<number>(0);

  // Admin panels
  const [usersOpen, setUsersOpen] = useState(false);
  const [usersList, setUsersList] = useState<UserRow[]>([]);
  const [investorsList, setInvestorsList] = useState<InvestorOption[]>([]);
  const [newRole, setNewRole] = useState<'ACCOUNTANT' | 'INVESTOR'>('ACCOUNTANT');
  const [newInvestorId, setNewInvestorId] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [businessName, setBusinessName] = useState('همراه حساب');
  const [dueSoonDays, setDueSoonDays] = useState('7');
  const [settingsNotes, setSettingsNotes] = useState('');

  const [validationResult, setValidationResult] = useState<{
    valid: boolean;
    message: string;
    counts?: Record<string, number>;
    duplicatesDetected?: Record<string, number>;
  } | null>(null);

  useEffect(() => {
    listAllLocalCheckImages()
      .then((list) => setLocalImagesCount(list.length))
      .catch(() => setLocalImagesCount(0));
  }, []);

  const openUsers = async () => {
    setError(null);
    try {
      const [uRes, iRes] = await Promise.all([
        apiRequest<{ users: UserRow[] }>('/api/auth/users'),
        apiRequest<{ investors: InvestorOption[] }>('/api/investors'),
      ]);
      setUsersList(uRes.users);
      setInvestorsList(iRes.investors);
      if (!newInvestorId && iRes.investors[0]) setNewInvestorId(String(iRes.investors[0].id));
      setUsersOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت کاربران.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newRole === 'INVESTOR' && !newInvestorId) {
      setError('لطفاً پرونده سرمایه‌گذار مرتبط را انتخاب کنید.');
      return;
    }
    try {
      await apiPost('/api/auth/users', {
        fullName: newFullName,
        username: newUsername,
        email: newEmail || undefined,
        password: newPassword,
        role: newRole,
        investorId: newRole === 'INVESTOR' ? Number(newInvestorId) : undefined,
      });
      setNewFullName('');
      setNewUsername('');
      setNewEmail('');
      setNewPassword('');
      const res = await apiRequest<{ users: UserRow[] }>('/api/auth/users');
      setUsersList(res.users);
      setNotice(
        newRole === 'INVESTOR'
          ? 'دسترسی ورود سرمایه‌گذار با موفقیت ایجاد شد.'
          : 'حساب حسابدار جدید با موفقیت ایجاد شد.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ایجاد حساب کاربری.');
    }
  };

  const handleToggleActive = async (u: UserRow) => {
    try {
      await apiPatch(`/api/auth/users/${u.id}`, { isActive: !u.isActive });
      const res = await apiRequest<{ users: UserRow[] }>('/api/auth/users');
      setUsersList(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر وضعیت کاربر.');
    }
  };

  const openAudit = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ logs: AuditLogRow[] }>('/api/audit-logs');
      setAuditLogs(res.logs);
      setAuditOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت گزارش ممیزی.');
    }
  };

  const openSettings = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ settings: SettingsRow | null }>('/api/settings');
      if (res.settings) {
        setBusinessName(res.settings.businessName);
        setDueSoonDays(String(res.settings.defaultDueSoonDays));
        setSettingsNotes(res.settings.notes ?? '');
      }
      setSettingsOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت تنظیمات.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiPatch<{ settings: SettingsRow }>('/api/settings', {
        businessName,
        defaultDueSoonDays: Number(dueSoonDays),
        notes: settingsNotes || null,
      });
      onSettingsUpdated(res.settings.businessName);
      setSettingsOpen(false);
      setNotice('تنظیمات کسب‌وکار ذخیره شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات.');
    }
  };

  const handleExportDbBackup = async () => {
    setError(null);
    try {
      const backup = await apiRequest<unknown>('/api/backup/export');
      downloadJsonFile(backup, `hamrah_hesab_db_${new Date().toISOString().slice(0, 10)}.json`);
      setNotice('نسخه پشتیبان پایگاه داده دانلود شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تهیه نسخه پشتیبان.');
    }
  };

  const handleValidateDbBackup = async (file: File) => {
    setError(null);
    setValidationResult(null);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await apiPost<NonNullable<typeof validationResult>>('/api/backup/validate', json);
      setValidationResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فایل پشتیبان نامعتبر است.');
    }
  };

  const handleExportLocalImages = async () => {
    const backup = await exportLocalImagesBackup();
    downloadJsonFile(backup, `hamrah_hesab_local_images_${new Date().toISOString().slice(0, 10)}.json`);
    setNotice(`پشتیبان ${toPersianDigits(backup.count)} تصویر محلی دانلود شد.`);
  };

  const handleRestoreLocalImages = async (file: File) => {
    setError(null);
    try {
      const text = await file.text();
      const res = await restoreLocalImagesBackup(JSON.parse(text));
      const all = await listAllLocalCheckImages();
      setLocalImagesCount(all.length);
      setNotice(
        `${toPersianDigits(res.restored)} تصویر بازیابی شد (${toPersianDigits(res.skippedDuplicates)} تصویر تکراری رد شد).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بازیابی تصاویر محلی.');
    }
  };

  const quickLinks: { route: ScreenRoute; title: string; subtitle: string; icon: string; badge?: number }[] = [
    { route: 'customers', title: 'مشتریان', subtitle: 'فهرست، صورت‌حساب و دریافت وجه', icon: 'people' },
    { route: 'colleagues', title: 'همکاران تجاری', subtitle: 'تفکیک چک، پرداخت نقدی و کمیسیون', icon: 'handshake' },
    { route: 'contracts', title: 'قراردادهای فروش اقساطی', subtitle: 'تعریف قرارداد، جدول اقساط و پرداخت جزئی', icon: 'description' },
    { route: 'check-assignment', title: 'واگذاری چک به سرمایه‌گذار', subtitle: 'پیش‌پرداخت نقدی + سود = مبلغ اسمی چک', icon: 'swap_horiz' },
    { route: 'collection-bounced', title: 'وصول و چک‌های برگشتی', subtitle: 'سررسید نزدیک، معوق، سیاست برگشتی و بازپرداخت', icon: 'report' },
    { route: 'transactions', title: 'دفتر تراکنش‌های مالی', subtitle: 'ثبت برگشت‌ناپذیر، سند معکوس و تطبیق حساب', icon: 'receipt_long' },
    { route: 'approvals', title: 'مرکز تاییدها', subtitle: 'بررسی درخواست‌های تغییرات حساس', icon: 'fact_check', badge: pendingApprovalsCount },
    { route: 'profile', title: 'پروفایل کاربری', subtitle: 'مشخصات حساب، تغییر رمز عبور و خروج', icon: 'person' },
  ];

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {/* Primary Modules Hub */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {quickLinks.map((item) => (
          <button
            key={item.route}
            type="button"
            onClick={() => onNavigate(item.route)}
            className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center gap-3 text-right hover:border-light-primary transition-colors"
          >
            <div className="w-10 h-10 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container flex items-center justify-center text-light-primary dark:text-dark-primary shrink-0">
              <Icon name={item.icon} size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-semibold flex items-center gap-2">
                <span className="truncate">{item.title}</span>
                {item.badge && item.badge > 0 ? (
                  <StatusBadge tone="error">{toPersianDigits(item.badge)}</StatusBadge>
                ) : null}
              </div>
              <span className="text-[11px] text-light-on-surface-variant block truncate">{item.subtitle}</span>
            </div>
            <Icon name="chevron_left" size={20} className="text-light-on-surface-variant" />
          </button>
        ))}
      </section>

      {/* Admin Controls */}
      {user.role === 'ADMIN' && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[15px] font-semibold">مدیریت و تنظیمات (ویژه مدیر)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={openUsers}
              className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center gap-2.5 text-right hover:border-light-primary"
            >
              <Icon name="manage_accounts" size={22} className="text-light-primary" />
              <span className="text-[13px] font-semibold">مدیریت کاربران و دسترسی‌ها</span>
            </button>
            <button
              type="button"
              onClick={openAudit}
              className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center gap-2.5 text-right hover:border-light-primary"
            >
              <Icon name="history_edu" size={22} className="text-light-primary" />
              <span className="text-[13px] font-semibold">گزارش ممیزی</span>
            </button>
            <button
              type="button"
              onClick={openSettings}
              className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center gap-2.5 text-right hover:border-light-primary"
            >
              <Icon name="settings" size={22} className="text-light-primary" />
              <span className="text-[13px] font-semibold">تنظیمات کسب‌وکار</span>
            </button>
          </div>

          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3">
            <h3 className="text-[14px] font-semibold">پشتیبان‌گیری و اعتبارسنجی پایگاه داده مرکزی</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportDbBackup}
                className="px-3.5 py-2 rounded-lg bg-light-primary text-light-on-primary text-[12px] font-medium inline-flex items-center gap-1"
              >
                <Icon name="download" size={16} />
                <span>خروجی پشتیبان دیتابیس</span>
              </button>
              <label className="px-3.5 py-2 rounded-lg border border-light-outline-variant text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer hover:bg-light-surface-container-low">
                <Icon name="upload_file" size={16} />
                <span>اعتبارسنجی فایل پشتیبان</span>
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleValidateDbBackup(f);
                  }}
                />
              </label>
            </div>
            {validationResult && (
              <Banner tone={validationResult.valid ? 'info' : 'error'}>
                <div className="font-semibold">{validationResult.message}</div>
                {validationResult.duplicatesDetected && (
                  <div className="text-[11px] mt-1 tabular-nums">
                    چک تکراری: {toPersianDigits(validationResult.duplicatesDetected.checks ?? 0)} • تراکنش تکراری:{' '}
                    {toPersianDigits(validationResult.duplicatesDetected.transactions ?? 0)}
                  </div>
                )}
              </Banner>
            )}
          </div>
        </section>
      )}

      {/* Local Check Images Backup (Device-Specific) */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold">پشتیبان تصاویر محلی چک‌ها (روی همین دستگاه)</h3>
          <StatusBadge tone="neutral">{toPersianDigits(localImagesCount)} تصویر</StatusBadge>
        </div>
        <p className="text-[12px] text-light-on-surface-variant leading-relaxed">
          تصاویر چک‌ها تنها در حافظه این دستگاه (IndexedDB) نگهداری می‌شوند و به‌صورت خودکار به سرور ارسال نمی‌گردند.
          برای انتقال بین دستگاه‌ها از این بخش پشتیبان جداگانه بگیرید.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportLocalImages}
            className="px-3.5 py-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant text-[12px] font-medium inline-flex items-center gap-1"
          >
            <Icon name="save" size={16} />
            <span>خروجی تصاویر محلی</span>
          </button>
          <label className="px-3.5 py-2 rounded-lg border border-light-outline-variant text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer hover:bg-light-surface-container-low">
            <Icon name="restore" size={16} />
            <span>بازیابی تصاویر محلی</span>
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleRestoreLocalImages(f);
              }}
            />
          </label>
        </div>
      </section>

      {/* Android Packaging Status */}
      <section className="bg-light-surface-container-low dark:bg-dark-surface-container rounded-xl p-4 text-[12px] text-light-on-surface-variant flex items-start gap-2.5">
        <Icon name="android" size={20} className="text-success mt-0.5" />
        <div>
          <strong className="text-light-on-surface dark:text-dark-on-surface block mb-0.5">
            پیکربندی بسته‌بندی اندروید (Capacitor)
          </strong>
          فایل پیکربندی اندروید آماده است. تولید فایل APK نهایی نیازمند اجرای دستورهای Capacitor در محیط دارای Android SDK / Android Studio است.
        </div>
      </section>

      {/* Admin Users Modal */}
      <Modal open={usersOpen} onClose={() => setUsersOpen(false)} title="مدیریت حساب‌های حسابدار و سرمایه‌گذار" maxWidth="max-w-lg">
        <form onSubmit={handleCreateUser} className="flex flex-col gap-2.5 pb-4 border-b border-light-outline-variant">
          <h4 className="text-[13px] font-semibold">ایجاد حساب کاربری جدید</h4>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-light-surface-container-low border border-light-outline-variant">
            <button
              type="button"
              onClick={() => setNewRole('ACCOUNTANT')}
              className={`py-1.5 rounded-md text-[12px] font-medium ${
                newRole === 'ACCOUNTANT' ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
              }`}
            >
              حسابدار
            </button>
            <button
              type="button"
              onClick={() => setNewRole('INVESTOR')}
              className={`py-1.5 rounded-md text-[12px] font-medium ${
                newRole === 'INVESTOR' ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
              }`}
            >
              سرمایه‌گذار (دسترسی ایزوله)
            </button>
          </div>
          {newRole === 'INVESTOR' && (
            <select
              required
              value={newInvestorId}
              onChange={(e) => {
                setNewInvestorId(e.target.value);
                const found = investorsList.find((i) => String(i.id) === e.target.value);
                if (found) {
                  setNewFullName(found.fullName);
                  if (!newUsername) setNewUsername(found.phone);
                }
              }}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[12px]"
            >
              <option value="">انتخاب پرونده سرمایه‌گذار...</option>
              {investorsList.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.fullName} ({inv.phone})
                </option>
              ))}
            </select>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input type="text" required placeholder="نام و نام خانوادگی" value={newFullName} onChange={(e) => setNewFullName(e.target.value)} className="px-3 py-2 rounded-lg border border-light-outline-variant text-[12px]" />
            <input type="text" required dir="ltr" placeholder="نام کاربری / موبایل" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} className="px-3 py-2 rounded-lg border border-light-outline-variant text-[12px] font-mono" />
            <input type="email" dir="ltr" placeholder="ایمیل گوگل (اختیاری)" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="px-3 py-2 rounded-lg border border-light-outline-variant text-[12px] font-mono" />
            <input type="password" required minLength={8} dir="ltr" placeholder="رمز عبور (حداقل ۸ کاراکتر)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="px-3 py-2 rounded-lg border border-light-outline-variant text-[12px]" />
          </div>
          <button type="submit" className="py-2 rounded-lg bg-light-primary text-light-on-primary text-[12px] font-semibold">
            {newRole === 'INVESTOR' ? 'افزودن دسترسی سرمایه‌گذار' : 'افزودن حسابدار'}
          </button>
        </form>
        <div className="flex flex-col gap-2">
          {usersList.map((u) => (
            <div key={u.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-light-surface-container-low text-[12px]">
              <div>
                <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                  <span>{u.fullName}</span>
                  <StatusBadge tone={u.role === 'ADMIN' ? 'success' : u.role === 'INVESTOR' ? 'warning' : 'info'}>
                    {USER_ROLE_LABELS[u.role] ?? u.role}
                  </StatusBadge>
                </div>
                <div className="text-[11px] text-light-on-surface-variant" dir="ltr">
                  {u.username || u.email || '—'}
                </div>
                {u.role === 'INVESTOR' && u.investorName && (
                  <div className="text-[11px] text-light-on-surface-variant">
                    متصل به پرونده: {u.investorName}
                  </div>
                )}
              </div>
              {u.id !== user.id && (
                <button
                  type="button"
                  onClick={() => handleToggleActive(u)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                    u.isActive ? 'border border-light-error text-light-error' : 'bg-success text-white'
                  }`}
                >
                  {u.isActive ? 'غیرفعال‌سازی' : 'فعال‌سازی'}
                </button>
              )}
            </div>
          ))}
        </div>
      </Modal>

      {/* Immutable Audit Log Modal */}
      <Modal open={auditOpen} onClose={() => setAuditOpen(false)} title="گزارش ممیزی غیرقابل تغییر" maxWidth="max-w-lg">
        {auditLogs.length === 0 ? (
          <EmptyState icon="history" title="هنوز رویدادی ثبت نشده است" />
        ) : (
          <div className="flex flex-col gap-2 max-h-[65vh] overflow-y-auto">
            {auditLogs.map((l) => (
              <div key={l.id} className="p-2.5 rounded-lg border border-light-outline-variant/60 text-[12px]">
                <div className="font-medium">{l.summary}</div>
                <div className="text-[11px] text-light-on-surface-variant tabular-nums mt-0.5">
                  {l.actorName} ({USER_ROLE_LABELS[l.actorRole as UserRole] ?? l.actorRole}) • {formatJalaliTimestamp(l.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Business Settings Modal */}
      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title="تنظیمات کسب‌وکار">
        <form onSubmit={handleSaveSettings} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام کسب‌وکار *</span>
            <input type="text" required value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">بازه هشدار «نزدیک سررسید» (روز)</span>
            <input type="number" min="1" max="60" required dir="ltr" value={dueSoonDays} onChange={(e) => setDueSoonDays(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">توضیحات</span>
            <textarea rows={2} value={settingsNotes} onChange={(e) => setSettingsNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold">
            ذخیره تنظیمات
          </button>
        </form>
      </Modal>
    </div>
  );
}
