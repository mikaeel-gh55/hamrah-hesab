import React from 'react';
import { Icon } from './UI.tsx';
import { isoToJalaliWithWeekday, todayIso, toPersianDigits } from '../shared/jalali.ts';
import type { AuthUser } from '../shared/types.ts';

export type ScreenRoute =
  | 'dashboard'
  | 'checks'
  | 'check-new'
  | 'check-edit'
  | 'check-detail'
  | 'check-assignment'
  | 'collection-bounced'
  | 'accounts'
  | 'transactions'
  | 'investors'
  | 'customers'
  | 'colleagues'
  | 'contracts'
  | 'reports'
  | 'approvals'
  | 'profile'
  | 'more';

const NAV_ITEMS: { id: ScreenRoute; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'داشبورد', icon: 'dashboard' },
  { id: 'checks', label: 'چک‌ها', icon: 'receipt_long' },
  { id: 'accounts', label: 'حساب‌ها', icon: 'account_balance_wallet' },
  { id: 'investors', label: 'سرمایه‌گذار', icon: 'group' },
  { id: 'reports', label: 'گزارش‌ها', icon: 'bar_chart' },
  { id: 'more', label: 'بیشتر', icon: 'menu' },
];

export function AppShell({
  user,
  route,
  onNavigate,
  pendingApprovalsCount,
  businessName,
  darkMode,
  onToggleDarkMode,
  contextualTitle,
  contextualBack,
  contextualRight,
  showBottomNav = true,
  children,
}: {
  user: AuthUser;
  route: ScreenRoute;
  onNavigate: (r: ScreenRoute) => void;
  pendingApprovalsCount: number;
  businessName: string;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  contextualTitle?: string;
  contextualBack?: () => void;
  contextualRight?: React.ReactNode;
  showBottomNav?: boolean;
  children: React.ReactNode;
}) {
  const roleLabel = user.role === 'ADMIN' ? 'مدیر کسب‌وکار' : 'حسابدار';
  const todayJalali = isoToJalaliWithWeekday(todayIso());

  const activeNavTab: ScreenRoute =
    ['check-new', 'check-edit', 'check-detail', 'check-assignment', 'collection-bounced'].includes(route)
      ? 'checks'
      : ['transactions'].includes(route)
        ? 'accounts'
        : ['customers', 'colleagues', 'contracts', 'approvals', 'profile', 'more'].includes(route)
          ? 'more'
          : route;

  return (
    <div className="min-h-screen w-full bg-light-surface-container-low dark:bg-dark-background flex justify-center">
      {/* Mobile-first Stitch canvas on mobile; clean centered responsive shell up to lg desktop */}
      <div className="min-h-screen w-full max-w-md lg:max-w-4xl flex flex-col bg-light-surface dark:bg-dark-surface lg:border-x lg:border-light-outline-variant/60 dark:lg:border-dark-outline-variant">
        {/* Shared App Shell Header (Contextual vs Main) */}
        <header className="no-print sticky top-0 z-20 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant px-4 py-3 flex items-center justify-between gap-3">
          {contextualTitle ? (
            <>
              <div className="flex items-center gap-2 min-w-0">
                {contextualBack && (
                  <button
                    type="button"
                    onClick={contextualBack}
                    aria-label="بازگشت"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high shrink-0"
                  >
                    <Icon name="arrow_forward" size={22} />
                  </button>
                )}
                <h1 className="text-[17px] font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
                  {contextualTitle}
                </h1>
              </div>
              <div className="flex items-center gap-2 shrink-0">{contextualRight}</div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary flex items-center justify-center shrink-0">
                  <Icon name="account_balance" size={22} />
                </div>
                <div className="flex flex-col min-w-0">
                  <h1 className="text-[16px] font-semibold text-light-primary dark:text-dark-primary truncate">
                    {businessName}
                  </h1>
                  <span className="text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums truncate">
                    {todayJalali} • {roleLabel}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  aria-label="تغییر تم روشن/تاریک"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                >
                  <Icon name={darkMode ? 'light_mode' : 'dark_mode'} size={20} />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('approvals')}
                  aria-label={`درخواست‌های در انتظار تایید (${toPersianDigits(pendingApprovalsCount)} مورد)`}
                  className="relative inline-flex items-center justify-center w-10 h-10 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                >
                  <Icon name="notifications" size={20} />
                  {pendingApprovalsCount > 0 && (
                    <span className="absolute -top-1 -left-1 inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-light-error text-light-on-error text-[11px] font-semibold tabular-nums">
                      {toPersianDigits(pendingApprovalsCount)}
                    </span>
                  )}
                </button>
              </div>
            </>
          )}
        </header>

        {/* Main Scrollable Viewport */}
        <main className={`flex-1 px-4 py-4 ${showBottomNav ? 'pb-24' : 'pb-10'} flex flex-col gap-5`}>
          {children}
        </main>

        {/* Shared Bottom Navigation (Exact 6 Stitch items) */}
        {showBottomNav && (
          <nav
            aria-label="منوی اصلی"
            className="no-print fixed bottom-0 inset-x-0 z-20 max-w-md lg:max-w-4xl mx-auto bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-t border-light-outline-variant dark:border-dark-outline-variant px-1 py-2 grid grid-cols-6 gap-1"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeNavTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'text-light-primary dark:text-dark-primary font-semibold'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary'
                  }`}
                >
                  <Icon name={item.icon} size={22} filled={active} />
                  <span className="text-[11px] leading-4">{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
