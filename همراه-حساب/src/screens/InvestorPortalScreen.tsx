import React, { useEffect, useMemo, useState } from 'react';
import {
  Icon,
  StatusBadge,
  LoadingState,
  EmptyState,
  Banner,
  Modal,
} from '../components/UI.tsx';
import { apiRequest, apiPost, setMemorySessionToken } from '../lib/api.ts';
import { formatToman } from '../shared/money.ts';
import {
  isoToJalaliString,
  formatJalaliTimestamp,
  toPersianDigits,
} from '../shared/jalali.ts';
import {
  CHECK_STATUS_LABELS,
  INVESTOR_CONFIRMATION_LABELS,
  TX_TYPE_LABELS,
  type AuthUser,
  type CheckStatus,
  type InvestorConfirmationStatus,
  type TxType,
} from '../shared/types.ts';

interface PortalAssignment {
  assignmentId: number;
  checkId: number;
  assignmentDate: string;
  faceAmount: string;
  cashAdvance: string;
  investorProfit: string;
  settlementTerms: string | null;
  assignmentStatus: string;
  physicalHandedOver: boolean;
  physicalHandedOverAt: string | null;
  investorConfirmationStatus: InvestorConfirmationStatus;
  investorConfirmedAt: string | null;
  investorConfirmationNote: string | null;
  check: {
    checkNumber: string;
    sayadId: string | null;
    issuerName: string;
    bankName: string;
    bankBranch: string | null;
    amount: string;
    issueDate: string;
    maturityDate: string;
    status: CheckStatus;
    displayStatus: CheckStatus;
    collectedAt: string | null;
  };
  bounced: {
    bounceDate: string;
    bounceReason: string;
    recoursePolicy: string;
    expectedReimbursement: string;
    physicalCheckStatus: string;
    settlementStatus: string;
    paidAmount: string;
    remainingAmount: string;
    repayments: {
      id: number;
      amount: string;
      repaymentDate: string;
      description: string | null;
    }[];
  } | null;
}

interface PortalTx {
  id: number;
  txCode: string;
  txType: TxType;
  amount: string;
  direction: string;
  txDate: string;
  description: string;
  isReversed: boolean;
  checkId: number | null;
}

interface PortalDashboardData {
  businessName: string;
  currency: string;
  investor: {
    id: number;
    fullName: string;
    phone: string;
    defaultProfitRateBps: number;
    bankInfo: string | null;
    isActive: boolean;
  };
  summary: {
    totalCapital: string;
    capitalIn: string;
    withdrawals: string;
    profitEarned: string;
    totalPaidToInvestor: string;
    outstandingBouncedReimbursement: string;
    payableBalance: string;
  };
  counts: {
    total: number;
    pendingConfirmation: number;
    confirmed: number;
    disputed: number;
    collected: number;
    bounced: number;
  };
  assignments: PortalAssignment[];
  transactions: PortalTx[];
}

type CheckFilter = 'ALL' | 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'COLLECTED' | 'BOUNCED';

export function InvestorPortalScreen({
  user,
  darkMode,
  onToggleDarkMode,
  onLogout,
}: {
  user: AuthUser;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onLogout: () => void;
}) {
  const [data, setData] = useState<PortalDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [section, setSection] = useState<'checks' | 'statement'>('checks');
  const [filter, setFilter] = useState<CheckFilter>('ALL');

  // Confirmation / Dispute modal state
  const [target, setTarget] = useState<PortalAssignment | null>(null);
  const [decision, setDecision] = useState<'CONFIRMED' | 'DISPUTED'>('CONFIRMED');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  // Change password modal state
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const load = async () => {
    setError(null);
    try {
      const res = await apiRequest<PortalDashboardData>('/api/investor-portal/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت اطلاعات پنل سرمایه‌گذار.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filteredAssignments = useMemo(() => {
    if (!data) return [];
    switch (filter) {
      case 'PENDING':
        return data.assignments.filter((a) => a.investorConfirmationStatus === 'PENDING');
      case 'CONFIRMED':
        return data.assignments.filter((a) => a.investorConfirmationStatus === 'CONFIRMED');
      case 'DISPUTED':
        return data.assignments.filter((a) => a.investorConfirmationStatus === 'DISPUTED');
      case 'COLLECTED':
        return data.assignments.filter(
          (a) => a.check.status === 'COLLECTED' || a.check.status === 'SETTLED',
        );
      case 'BOUNCED':
        return data.assignments.filter((a) => a.check.status === 'BOUNCED');
      default:
        return data.assignments;
    }
  }, [data, filter]);

  const openConfirmModal = (a: PortalAssignment, nextDecision: 'CONFIRMED' | 'DISPUTED') => {
    setTarget(a);
    setDecision(nextDecision);
    setNote(nextDecision === 'DISPUTED' ? '' : '');
    setError(null);
  };

  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (decision === 'DISPUTED' && note.trim().length < 3) {
      setError('لطفاً توضیح مغایرت را حداقل در ۳ کاراکتر بنویسید.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/investor-portal/assignments/${target.assignmentId}/confirm`, {
        decision,
        note: note.trim() || undefined,
      });
      setTarget(null);
      setNote('');
      setNotice(
        decision === 'CONFIRMED'
          ? `چک #${toPersianDigits(target.check.checkNumber)} با موفقیت تایید شد.`
          : `مغایرت روی چک #${toPersianDigits(target.check.checkNumber)} ثبت و برای مدیر ارسال شد.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت وضعیت تایید.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwBusy(true);
    try {
      const res = await apiPost<{ ok: boolean; token?: string; message?: string }>(
        '/api/auth/change-password',
        { currentPassword: currentPassword || undefined, newPassword },
      );
      if (res.token) setMemorySessionToken(res.token);
      setPwOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setNotice(res.message ?? 'رمز عبور با موفقیت تغییر یافت.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور.');
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-light-background dark:bg-dark-background text-light-on-surface dark:text-dark-on-surface flex flex-col">
      {/* Dedicated Minimal Header — zero staff navigation links */}
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant px-4 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
            <Icon name="verified_user" size={20} />
          </div>
          <div className="min-w-0">
            <h1 className="text-[15px] font-bold truncate">
              {data?.businessName ?? 'همراه حساب'}
            </h1>
            <p className="text-[11px] text-light-on-surface-variant truncate">
              پنل سرمایه‌گذار • {data?.investor.fullName ?? user.fullName}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label="تغییر تم"
            className="p-2 rounded-lg hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
          >
            <Icon name={darkMode ? 'light_mode' : 'dark_mode'} size={20} />
          </button>
          <button
            type="button"
            onClick={() => {
              setPwError(null);
              setPwOpen(true);
            }}
            aria-label="تغییر رمز عبور"
            title="تغییر رمز عبور"
            className="p-2 rounded-lg hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
          >
            <Icon name="lock_reset" size={20} />
          </button>
          <button
            type="button"
            onClick={onLogout}
            aria-label="خروج"
            title="خروج از حساب"
            className="p-2 rounded-lg text-light-error hover:bg-light-error-container/40"
          >
            <Icon name="logout" size={20} />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-5 flex flex-col gap-5">
        {loading ? (
          <LoadingState text="در حال دریافت چک‌ها و صورت‌حساب شما..." />
        ) : !data ? (
          <Banner tone="error">{error ?? 'خطا در بارگذاری اطلاعات پنل.'}</Banner>
        ) : (
          <>
            {error && <Banner tone="error">{error}</Banner>}
            {notice && <Banner tone="success">{notice}</Banner>}

            {/* Navy Hero Summary Card — Strictly This Investor Only */}
            <section className="bg-light-primary text-light-on-primary rounded-2xl p-5 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[12px] text-light-on-primary-container block">
                    سرمایه فعال من
                  </span>
                  <span className="text-[26px] font-bold tabular-nums">
                    {formatToman(data.summary.totalCapital)}{' '}
                    <span className="text-[13px] font-normal">{data.currency}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={load}
                  className="p-2 rounded-xl bg-white/15 hover:bg-white/25"
                  aria-label="بروزرسانی"
                >
                  <Icon name="refresh" size={18} />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-light-primary-container text-[12px]">
                <div>
                  <span className="text-light-on-primary-container block">سود تعهدشده</span>
                  <span className="font-semibold tabular-nums">
                    {formatToman(data.summary.profitEarned)}
                  </span>
                </div>
                <div>
                  <span className="text-light-on-primary-container block">پرداخت‌شده به من</span>
                  <span className="font-semibold tabular-nums">
                    {formatToman(data.summary.totalPaidToInvestor)}
                  </span>
                </div>
                <div>
                  <span className="text-light-on-primary-container block">مانده پرداختنی</span>
                  <span className="font-bold tabular-nums">
                    {formatToman(data.summary.payableBalance)}
                  </span>
                </div>
              </div>

              {BigInt(data.summary.outstandingBouncedReimbursement || '0') > 0n && (
                <div className="rounded-xl bg-light-error/90 text-white px-3 py-2 text-[12px] flex items-center justify-between gap-2">
                  <span>مانده بازپرداخت چک‌های برگشتی (تعهد مالک):</span>
                  <span className="font-bold tabular-nums">
                    {formatToman(data.summary.outstandingBouncedReimbursement)} {data.currency}
                  </span>
                </div>
              )}
            </section>

            {/* Primary Section Tabs */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              <button
                type="button"
                onClick={() => setSection('checks')}
                className={`py-2 px-3 rounded-lg text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 ${
                  section === 'checks'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'text-light-on-surface-variant'
                }`}
              >
                <Icon name="receipt_long" size={18} />
                <span>چک‌های من ({toPersianDigits(data.counts.total)})</span>
                {data.counts.pendingConfirmation > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-warning text-white text-[10px] font-bold tabular-nums">
                    {toPersianDigits(data.counts.pendingConfirmation)}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSection('statement')}
                className={`py-2 px-3 rounded-lg text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 ${
                  section === 'statement'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'text-light-on-surface-variant'
                }`}
              >
                <Icon name="account_balance_wallet" size={18} />
                <span>صورت‌حساب من</span>
              </button>
            </div>

            {section === 'checks' ? (
              <div className="flex flex-col gap-4">
                {/* Filter Strip */}
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['ALL', `همه (${toPersianDigits(data.counts.total)})`],
                      ['PENDING', `در انتظار تایید (${toPersianDigits(data.counts.pendingConfirmation)})`],
                      ['CONFIRMED', `تاییدشده (${toPersianDigits(data.counts.confirmed)})`],
                      ['DISPUTED', `مغایرت (${toPersianDigits(data.counts.disputed)})`],
                      ['COLLECTED', `وصول‌شده (${toPersianDigits(data.counts.collected)})`],
                      ['BOUNCED', `برگشتی (${toPersianDigits(data.counts.bounced)})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFilter(id)}
                      className={`px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
                        filter === id
                          ? 'bg-light-primary text-light-on-primary border-light-primary'
                          : 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-light-outline-variant text-light-on-surface-variant hover:border-light-primary'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {filteredAssignments.length === 0 ? (
                  <EmptyState
                    icon="inventory_2"
                    title="چکی در این بخش موجود نیست"
                    description="تنها چک‌هایی که به نام شما واگذار شده‌اند در این پنل نمایش داده می‌شوند."
                  />
                ) : (
                  <div className="flex flex-col gap-3">
                    {filteredAssignments.map((a) => {
                      const confirmTone =
                        a.investorConfirmationStatus === 'CONFIRMED'
                          ? 'success'
                          : a.investorConfirmationStatus === 'DISPUTED'
                            ? 'error'
                            : 'warning';

                      return (
                        <article
                          key={a.assignmentId}
                          className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3"
                        >
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <h3 className="text-[15px] font-bold">
                                چک #{toPersianDigits(a.check.checkNumber)} • {a.check.bankName}
                                {a.check.bankBranch ? ` (${a.check.bankBranch})` : ''}
                              </h3>
                              <p className="text-[12px] text-light-on-surface-variant mt-0.5">
                                صادرکننده: {a.check.issuerName}
                                {a.check.sayadId ? (
                                  <span className="font-mono mr-2" dir="ltr">
                                    صیاد: {a.check.sayadId}
                                  </span>
                                ) : null}
                              </p>
                            </div>
                            <StatusBadge
                              tone={
                                a.check.displayStatus === 'BOUNCED' ||
                                a.check.displayStatus === 'OVERDUE'
                                  ? 'error'
                                  : a.check.displayStatus === 'COLLECTED' ||
                                      a.check.displayStatus === 'SETTLED'
                                    ? 'success'
                                    : a.check.displayStatus === 'DUE_SOON'
                                      ? 'warning'
                                      : 'info'
                              }
                            >
                              {CHECK_STATUS_LABELS[a.check.displayStatus] ?? a.check.displayStatus}
                            </StatusBadge>
                          </div>

                          {/* Status Badges Row */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge tone={confirmTone}>
                              <Icon
                                name={
                                  a.investorConfirmationStatus === 'CONFIRMED'
                                    ? 'verified'
                                    : a.investorConfirmationStatus === 'DISPUTED'
                                      ? 'report'
                                      : 'hourglass_top'
                                }
                                size={13}
                              />
                              <span>
                                {INVESTOR_CONFIRMATION_LABELS[a.investorConfirmationStatus]}
                              </span>
                            </StatusBadge>
                            <StatusBadge tone={a.physicalHandedOver ? 'success' : 'neutral'}>
                              <Icon
                                name={a.physicalHandedOver ? 'inventory' : 'pending_actions'}
                                size={13}
                              />
                              <span>
                                {a.physicalHandedOver
                                  ? `لاشه چک تحویل شده${a.physicalHandedOverAt ? ` (${isoToJalaliString(a.physicalHandedOverAt)})` : ''}`
                                  : 'لاشه چک هنوز تحویل نشده'}
                              </span>
                            </StatusBadge>
                          </div>

                          {/* Monetary Grid */}
                          <div className="grid grid-cols-3 gap-2 text-[12px] pt-2 border-t border-light-outline-variant/60">
                            <div>
                              <span className="text-light-on-surface-variant block">مبلغ اسمی چک</span>
                              <span className="font-bold tabular-nums">
                                {formatToman(a.faceAmount)}
                              </span>
                            </div>
                            <div>
                              <span className="text-light-on-surface-variant block">پیش‌پرداخت نقدی</span>
                              <span className="font-semibold text-success tabular-nums">
                                {formatToman(a.cashAdvance)}
                              </span>
                            </div>
                            <div>
                              <span className="text-light-on-surface-variant block">سود توافقی من</span>
                              <span className="font-semibold text-warning tabular-nums">
                                {formatToman(a.investorProfit)}
                              </span>
                            </div>
                          </div>

                          {/* Dates */}
                          <div className="text-[11px] text-light-on-surface-variant tabular-nums flex flex-wrap gap-x-3 gap-y-1">
                            <span>تاریخ واگذاری: {isoToJalaliString(a.assignmentDate)}</span>
                            <span>تاریخ صدور: {isoToJalaliString(a.check.issueDate)}</span>
                            <span className="font-semibold text-light-on-surface dark:text-dark-on-surface">
                              سررسید: {isoToJalaliString(a.check.maturityDate)}
                            </span>
                            {a.check.collectedAt && (
                              <span className="text-success">
                                وصول: {isoToJalaliString(a.check.collectedAt)}
                              </span>
                            )}
                          </div>

                          {a.settlementTerms && (
                            <div className="text-[12px] bg-light-surface-container-low dark:bg-dark-surface-container rounded-lg px-3 py-2">
                              <span className="text-light-on-surface-variant">شرایط تسویه: </span>
                              <span>{a.settlementTerms}</span>
                            </div>
                          )}

                          {/* Confirmation Note / History */}
                          {a.investorConfirmedAt && (
                            <div
                              className={`text-[12px] rounded-lg px-3 py-2 border ${
                                a.investorConfirmationStatus === 'CONFIRMED'
                                  ? 'bg-success-container/50 border-success/30 text-on-success-container'
                                  : 'bg-light-error-container/50 border-light-error/30 text-light-on-error-container'
                              }`}
                            >
                              <div className="font-medium tabular-nums">
                                ثبت‌شده در {formatJalaliTimestamp(a.investorConfirmedAt)}
                              </div>
                              {a.investorConfirmationNote && (
                                <p className="mt-0.5">یادداشت شما: {a.investorConfirmationNote}</p>
                              )}
                            </div>
                          )}

                          {/* Bounced Details */}
                          {a.bounced && (
                            <div className="rounded-lg border border-light-error/40 bg-light-error-container/30 p-3 flex flex-col gap-1.5 text-[12px]">
                              <div className="font-semibold text-light-error">
                                جزئیات برگشت چک ({isoToJalaliString(a.bounced.bounceDate)})
                              </div>
                              <div>دلیل: {a.bounced.bounceReason}</div>
                              <div>
                                سیاست پیگیری:{' '}
                                {a.bounced.recoursePolicy === 'OWNER_RECOURSE'
                                  ? 'بازپرداخت با تعهد مالک کسب‌وکار'
                                  : 'پیگیری توسط سرمایه‌گذار'}
                              </div>
                              {BigInt(a.bounced.expectedReimbursement || '0') > 0n && (
                                <div className="tabular-nums">
                                  بازپرداخت‌شده: {formatToman(a.bounced.paidAmount)} از{' '}
                                  {formatToman(a.bounced.expectedReimbursement)} {data.currency} •{' '}
                                  <strong>مانده: {formatToman(a.bounced.remainingAmount)}</strong>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Investor Confirmation Actions */}
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-light-outline-variant/60">
                            <button
                              type="button"
                              onClick={() => openConfirmModal(a, 'CONFIRMED')}
                              className={`flex-1 min-w-[120px] py-2 px-3 rounded-lg text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                                a.investorConfirmationStatus === 'CONFIRMED'
                                  ? 'border border-success text-success hover:bg-success-container/40'
                                  : 'bg-success text-white hover:opacity-90'
                              }`}
                            >
                              <Icon name="check_circle" size={16} />
                              <span>
                                {a.investorConfirmationStatus === 'CONFIRMED'
                                  ? 'ویرایش تایید'
                                  : 'تایید چک'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openConfirmModal(a, 'DISPUTED')}
                              className="flex-1 min-w-[120px] py-2 px-3 rounded-lg border border-light-error text-light-error text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-light-error-container/40"
                            >
                              <Icon name="report_problem" size={16} />
                              <span>اعلام مغایرت</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Investor's Own Ledger Statement */
              <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3">
                <h2 className="text-[15px] font-semibold">گردش حساب اختصاصی من</h2>
                {data.transactions.length === 0 ? (
                  <EmptyState
                    icon="receipt_long"
                    title="تراکنشی ثبت نشده است"
                    description="همه واریزی‌ها، برداشت‌ها و سودهای مربوط به حساب شما در این بخش نمایش داده می‌شوند."
                  />
                ) : (
                  <div className="flex flex-col divide-y divide-light-outline-variant/60">
                    {data.transactions.map((tx) => (
                      <div
                        key={tx.id}
                        className={`py-2.5 flex items-start justify-between gap-2 text-[12px] ${
                          tx.isReversed ? 'opacity-60 line-through' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[13px]">{tx.description}</div>
                          <div className="text-[11px] text-light-on-surface-variant tabular-nums mt-0.5">
                            {isoToJalaliString(tx.txDate)} •{' '}
                            {TX_TYPE_LABELS[tx.txType] ?? tx.txType} •{' '}
                            <span className="font-mono" dir="ltr">
                              {tx.txCode}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`font-bold tabular-nums shrink-0 ${
                            tx.direction === 'IN'
                              ? 'text-success'
                              : tx.direction === 'OUT'
                                ? 'text-light-error'
                                : ''
                          }`}
                        >
                          {formatToman(tx.amount)} {data.currency}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      <footer className="py-4 px-4 text-center text-[11px] text-light-on-surface-variant">
        اطلاعات این پنل کاملاً اختصاصی است و فقط چک‌ها و تراکنش‌های متصل به حساب شما نمایش داده می‌شوند.
      </footer>

      {/* Confirm / Dispute Modal */}
      <Modal
        open={!!target}
        onClose={() => setTarget(null)}
        title={
          decision === 'CONFIRMED'
            ? 'تایید چک واگذارشده'
            : 'اعلام مغایرت روی چک واگذارشده'
        }
      >
        {target && (
          <form onSubmit={handleSubmitDecision} className="flex flex-col gap-3">
            <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container p-3 text-[12px] flex flex-col gap-1">
              <div className="font-bold">
                چک #{toPersianDigits(target.check.checkNumber)} • {target.check.bankName}
              </div>
              <div className="tabular-nums">
                مبلغ اسمی: {formatToman(target.faceAmount)} تومان • سررسید:{' '}
                {isoToJalaliString(target.check.maturityDate)}
              </div>
              <div className="tabular-nums">
                پیش‌پرداخت: {formatToman(target.cashAdvance)} • سود من:{' '}
                {formatToman(target.investorProfit)} تومان
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">
                {decision === 'CONFIRMED' ? 'یادداشت (اختیاری)' : 'توضیح مغایرت *'}
              </span>
              <textarea
                rows={3}
                required={decision === 'DISPUTED'}
                minLength={decision === 'DISPUTED' ? 3 : 0}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  decision === 'CONFIRMED'
                    ? 'مثال: مشخصات و مبلغ چک بررسی و تایید شد.'
                    : 'مثال: مبلغ سود توافقی یا تاریخ سررسید با توافق قبلی مطابقت ندارد.'
                }
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              />
            </label>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className={`flex-1 py-2.5 rounded-xl text-white text-[13px] font-semibold disabled:opacity-50 ${
                  decision === 'CONFIRMED' ? 'bg-success' : 'bg-light-error'
                }`}
              >
                {busy
                  ? 'در حال ثبت...'
                  : decision === 'CONFIRMED'
                    ? 'ثبت تایید نهایی'
                    : 'ثبت اعلام مغایرت'}
              </button>
              <button
                type="button"
                onClick={() => setTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-light-outline-variant text-[13px]"
              >
                انصراف
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Change Password Modal */}
      <Modal
        open={pwOpen}
        onClose={() => setPwOpen(false)}
        title="تغییر رمز عبور"
      >
        <form onSubmit={handleChangePassword} className="flex flex-col gap-3">
          {pwError && <Banner tone="error">{pwError}</Banner>}
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">رمز عبور فعلی</span>
            <input
              type="password"
              dir="ltr"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">رمز عبور جدید (حداقل ۸ کاراکتر) *</span>
            <input
              type="password"
              required
              minLength={8}
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
            />
          </label>
          <button
            type="submit"
            disabled={pwBusy}
            className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold disabled:opacity-50"
          >
            {pwBusy ? 'در حال ذخیره...' : 'تغییر رمز عبور'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
