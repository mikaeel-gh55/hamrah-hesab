import React, { useEffect, useState } from 'react';
import { Icon, StatusBadge, LoadingState, Banner, EmptyState } from '../components/UI.tsx';
import { apiRequest, apiPost } from '../lib/api.ts';
import { formatToman } from '../shared/money.ts';
import { isoToJalaliString, toPersianDigits } from '../shared/jalali.ts';
import { TX_TYPE_LABELS, type AuthUser, type TxType } from '../shared/types.ts';
import type { ScreenRoute } from '../components/AppShell.tsx';

interface DashboardData {
  activeChecksCount: number;
  totalActiveFaceValue: string;
  dueSoonCount: number;
  dueSoonAmount: string;
  overdueCount: number;
  overdueAmount: string;
  collectedCount: number;
  collectedAmount: string;
  bouncedCount: number;
  bouncedAmount: string;
  bouncedObligationRemaining: string;
  totalInvestorCapital: string;
  totalInvestorPayable: string;
  customerReceivables: string;
  colleaguePayables: string;
  availableCashBalance: string;
  cashFlow: {
    totalInflows: string;
    totalOutflows: string;
  };
  pendingApprovalsCount: number;
  recentTransactions: {
    id: number;
    txCode: string;
    txType: TxType;
    amount: string;
    direction: string;
    txDate: string;
    description: string;
  }[];
  businessName: string;
}

interface ApprovalItem {
  id: number;
  requestedByName: string;
  operationType: string;
  summary: string;
  reason: string;
  status: string;
  createdAt: string;
}

export function DashboardScreen({
  user,
  onNavigate,
  onPendingCountChange,
  onBusinessNameChange,
}: {
  user: AuthUser;
  onNavigate: (r: ScreenRoute) => void;
  onPendingCountChange: (count: number) => void;
  onBusinessNameChange: (name: string) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [pending, setPending] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async () => {
    setError(null);
    try {
      const [dash, apr] = await Promise.all([
        apiRequest<DashboardData>('/api/dashboard'),
        apiRequest<{ approvals: ApprovalItem[] }>('/api/approvals'),
      ]);
      setData(dash);
      setPending(apr.approvals.filter((a) => a.status === 'PENDING'));
      onPendingCountChange(dash.pendingApprovalsCount);
      onBusinessNameChange(dash.businessName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت اطلاعات داشبورد.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleQuickDecision = async (id: number, decision: 'APPROVED' | 'REJECTED') => {
    setBusyId(id);
    try {
      await apiPost(`/api/approvals/${id}/decide`, { decision });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تصمیم.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <LoadingState text="در حال محاسبه آمار مالی از پایگاه داده..." />;
  if (error) return <Banner tone="error">{error}</Banner>;
  if (!data) return null;

  return (
    <div className="flex flex-col gap-5">
      {/* Hero Summary: Total Active Checks & Face Value (Exact Stitch Card) */}
      <section
        aria-label="خلاصه کل چک‌های فعال"
        className="bg-light-primary text-light-on-primary rounded-2xl p-6 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-light-on-primary-container">
            مبلغ کل چک‌های فعال
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container text-[12px] font-medium tabular-nums">
            {toPersianDigits(data.activeChecksCount)} فقره چک فعال
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-[28px] font-bold text-light-on-primary tabular-nums leading-tight">
            {formatToman(data.totalActiveFaceValue)}
          </span>
          <span className="text-[14px] text-light-on-primary-container">تومان</span>
        </div>
        <div className="pt-4 border-t border-light-primary-container flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-[12px] text-light-on-primary-container">
              سرمایه کل سرمایه‌گذاران
            </span>
            <span className="text-[16px] font-semibold text-light-on-primary tabular-nums">
              {formatToman(data.totalInvestorCapital, { withUnit: true })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('check-new')}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-light-on-primary text-light-primary text-[13px] font-semibold hover:bg-light-on-primary-container transition-colors whitespace-nowrap shrink-0"
          >
            <Icon name="add" size={18} />
            <span>ثبت چک</span>
          </button>
        </div>
      </section>

      {/* Check Status Metrics (2x2 Grid, 4-col on desktop) */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">وضعیت چک‌ها</h2>
          <button
            type="button"
            onClick={() => onNavigate('checks')}
            className="text-[12px] font-medium text-light-primary dark:text-dark-primary hover:underline"
          >
            مشاهده همه
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('checks')}
            className="text-right bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col justify-between gap-2 hover:border-warning transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                نزدیک سررسید
              </span>
              <Icon name="schedule" size={18} className="text-warning" />
            </div>
            <div className="flex flex-col">
              <span className="text-[18px] font-semibold tabular-nums">
                {toPersianDigits(data.dueSoonCount)} فقره
              </span>
              <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                {formatToman(data.dueSoonAmount, { withUnit: true })}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('collection-bounced')}
            className="text-right bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col justify-between gap-2 hover:border-light-error transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                سررسید گذشته
              </span>
              <Icon name="warning" size={18} className="text-light-error" />
            </div>
            <div className="flex flex-col">
              <span className="text-[18px] font-semibold text-light-error tabular-nums">
                {toPersianDigits(data.overdueCount)} فقره
              </span>
              <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                {formatToman(data.overdueAmount, { withUnit: true })}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('checks')}
            className="text-right bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col justify-between gap-2 hover:border-success transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                وصول‌شده
              </span>
              <Icon name="check_circle" size={18} className="text-success" />
            </div>
            <div className="flex flex-col">
              <span className="text-[18px] font-semibold text-success tabular-nums">
                {toPersianDigits(data.collectedCount)} فقره
              </span>
              <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                {formatToman(data.collectedAmount, { withUnit: true })}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('collection-bounced')}
            className="text-right bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col justify-between gap-2 hover:border-light-error transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                چک‌های برگشتی
              </span>
              <Icon name="report" size={18} className="text-light-error" />
            </div>
            <div className="flex flex-col">
              <span className="text-[18px] font-semibold text-light-error tabular-nums">
                {toPersianDigits(data.bouncedCount)} فقره
              </span>
              <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                {formatToman(data.bouncedAmount, { withUnit: true })}
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* Cash Flow & Accounts Receivable / Payable */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">خلاصه حساب‌ها و جریان نقدینگی</h2>
          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className="text-[12px] font-medium text-light-primary dark:text-dark-primary hover:underline"
          >
            جزئیات حساب‌ها
          </button>
        </div>

        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl overflow-hidden divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
          <div className="grid grid-cols-2 divide-x divide-x-reverse divide-light-outline-variant dark:divide-dark-outline-variant">
            <div className="p-4 flex flex-col gap-1">
              <span className="text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                دریافتنی از مشتریان
              </span>
              <span className="text-[15px] font-semibold tabular-nums">
                {formatToman(data.customerReceivables, { withUnit: true })}
              </span>
            </div>
            <div className="p-4 flex flex-col gap-1">
              <span className="text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                مانده قابل پرداخت به همکاران
              </span>
              <span className="text-[15px] font-semibold tabular-nums">
                {formatToman(data.colleaguePayables, { withUnit: true })}
              </span>
            </div>
          </div>

          <div className="p-4 flex items-center justify-between gap-2">
            <span className="text-[14px]">قابل پرداخت به سرمایه‌گذاران</span>
            <span className="text-[14px] font-semibold text-light-primary dark:text-dark-primary tabular-nums">
              {formatToman(data.totalInvestorPayable, { withUnit: true })}
            </span>
          </div>

          <div className="p-4 flex items-center justify-between gap-2">
            <span className="text-[14px]">موجودی نقدی در دسترس (حساب‌ها)</span>
            <span className="text-[14px] font-semibold tabular-nums">
              {formatToman(data.availableCashBalance, { withUnit: true })}
            </span>
          </div>

          <div className="grid grid-cols-2 divide-x divide-x-reverse divide-light-outline-variant dark:divide-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container">
            <div className="p-3 flex items-center gap-2">
              <Icon name="south_west" size={18} className="text-success" />
              <div className="flex flex-col">
                <span className="text-[11px] text-light-on-surface-variant">کل ورودی نقدی</span>
                <span className="text-[13px] font-semibold text-success tabular-nums">
                  {formatToman(data.cashFlow.totalInflows, { showPlus: true })}
                </span>
              </div>
            </div>
            <div className="p-3 flex items-center gap-2">
              <Icon name="north_east" size={18} className="text-light-error" />
              <div className="flex flex-col">
                <span className="text-[11px] text-light-on-surface-variant">کل خروجی نقدی</span>
                <span className="text-[13px] font-semibold text-light-error tabular-nums">
                  -{formatToman(data.cashFlow.totalOutflows)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Pending Approval Requests (Live Admin Queue) */}
      {pending.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold">درخواست‌های در انتظار تایید</h2>
              <StatusBadge tone="warning">{toPersianDigits(pending.length)} مورد</StatusBadge>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('approvals')}
              className="text-[12px] font-medium text-light-primary dark:text-dark-primary hover:underline"
            >
              مرکز تایید
            </button>
          </div>

          <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <h3 className="text-[15px] font-semibold">{pending[0].summary}</h3>
                <span className="text-[12px] text-light-on-surface-variant">
                  درخواست‌دهنده: {pending[0].requestedByName} • {isoToJalaliString(pending[0].createdAt)}
                </span>
              </div>
              <StatusBadge tone="warning">در انتظار</StatusBadge>
            </div>
            <p className="text-[13px] text-light-on-surface dark:text-dark-on-surface">
              دلیل: {pending[0].reason}
            </p>
            {user.role === 'ADMIN' && (
              <div className="flex items-center gap-2 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
                <button
                  type="button"
                  disabled={busyId === pending[0].id}
                  onClick={() => handleQuickDecision(pending[0].id, 'APPROVED')}
                  className="flex-1 py-2 px-3 rounded-lg bg-light-primary text-light-on-primary text-[13px] font-medium disabled:opacity-60"
                >
                  تایید و اجرا
                </button>
                <button
                  type="button"
                  disabled={busyId === pending[0].id}
                  onClick={() => handleQuickDecision(pending[0].id, 'REJECTED')}
                  className="flex-1 py-2 px-3 rounded-lg bg-light-surface-container-low text-light-error text-[13px] font-medium disabled:opacity-60"
                >
                  رد درخواست
                </button>
              </div>
            )}
          </article>
        </section>
      )}

      {/* Recent Transactions */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">تراکنش‌های اخیر</h2>
          <button
            type="button"
            onClick={() => onNavigate('transactions')}
            className="text-[12px] font-medium text-light-primary dark:text-dark-primary hover:underline"
          >
            همه تراکنش‌ها
          </button>
        </div>

        {data.recentTransactions.length === 0 ? (
          <EmptyState
            icon="receipt_long"
            title="هنوز تراکنشی ثبت نشده است"
            description="با ثبت چک، واگذاری به سرمایه‌گذار یا ثبت دریافت/پرداخت، تراکنش‌ها اینجا نمایش داده می‌شوند."
          />
        ) : (
          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl overflow-hidden">
            <ul className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {data.recentTransactions.map((tx) => {
                const isIn = tx.direction === 'IN';
                const isOut = tx.direction === 'OUT';
                return (
                  <li key={tx.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                          isIn
                            ? 'bg-success-container text-on-success-container'
                            : isOut
                              ? 'bg-light-error-container text-light-on-error-container'
                              : 'bg-info-container text-on-info-container'
                        }`}
                      >
                        <Icon name={isIn ? 'south_west' : isOut ? 'north_east' : 'swap_horiz'} size={18} />
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="text-[13px] font-medium truncate">
                          {tx.description || TX_TYPE_LABELS[tx.txType]}
                        </span>
                        <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                          {TX_TYPE_LABELS[tx.txType]} • {isoToJalaliString(tx.txDate)}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`text-[13px] font-semibold tabular-nums shrink-0 ${
                        isIn ? 'text-success' : isOut ? 'text-light-error' : 'text-info'
                      }`}
                    >
                      {isIn ? '+' : isOut ? '-' : ''}
                      {formatToman(tx.amount)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
