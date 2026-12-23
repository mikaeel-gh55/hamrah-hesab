import React, { useEffect, useState } from 'react';
import {
  Icon,
  LoadingState,
  EmptyState,
  Banner,
  JalaliDatePicker,
} from '../components/UI.tsx';
import { apiRequest } from '../lib/api.ts';
import { exportRowsToExcel } from '../lib/exportUtils.ts';
import { formatToman } from '../shared/money.ts';
import { isoToJalaliString, toPersianDigits } from '../shared/jalali.ts';
import { CHECK_STATUS_LABELS, TX_TYPE_LABELS, type CheckStatus, type TxType } from '../shared/types.ts';

interface ReportsPayload {
  filters: { fromDate: string | null; toDate: string | null };
  checks: {
    id: number;
    checkNumber: string;
    sayadId: string | null;
    issuerName: string;
    bankName: string;
    amount: string;
    maturityDate: string;
    status: CheckStatus;
  }[];
  assignments: {
    id: number;
    checkId: number;
    investorId: number;
    assignmentDate: string;
    faceAmount: string;
    cashAdvance: string;
    investorProfit: string;
    status: string;
  }[];
  investorBalances: {
    id: number;
    fullName: string;
    totalCapital: string;
    profitEarned: string;
    totalPaidToInvestor: string;
    payableBalance: string;
  }[];
  customerBalances: {
    id: number;
    fullName: string;
    totalObligations: string;
    totalPayments: string;
    receivableBalance: string;
  }[];
  colleagueBalances: {
    id: number;
    fullName: string;
    totalChecksFaceValue: string;
    totalCashPaid: string;
    totalCommissions: string;
    netBalance: string;
  }[];
  contracts: {
    id: number;
    contractNumber: string;
    productDescription: string;
    saleAmount: string;
    principalAmount: string;
    installmentCount: number;
    status: string;
  }[];
  bouncedSummary: {
    id: number;
    checkNumber: string | null;
    issuerName: string | null;
    investorName: string | null;
    bounceDate: string;
    recoursePolicy: string;
    expectedReimbursement: string;
    paidTotal: string;
    remainingObligation: string;
  }[];
  cashAccountsBalances: {
    id: number;
    name: string;
    bankName: string | null;
    balance: string;
  }[];
  cashFlow: {
    totalInflows: string;
    totalOutflows: string;
    netCashFlow: string;
    advancesReceived: string;
    paymentsToColleagues: string;
    receiptsFromCustomers: string;
    paymentsToInvestors: string;
    recordedCommissions: string;
    totalIncome: string;
    totalExpenses: string;
    colleagueReconciliationDifference: string;
  };
  transactions: {
    id: number;
    txCode: string;
    txType: TxType;
    amount: string;
    direction: string;
    txDate: string;
    description: string;
  }[];
}

type ReportKey =
  | 'pnl'
  | 'checks'
  | 'maturity'
  | 'bounced'
  | 'investors'
  | 'assignments'
  | 'customers'
  | 'colleagues'
  | 'contracts'
  | 'cashflow'
  | 'accounts';

const REPORT_LIST: { id: ReportKey; label: string; icon: string }[] = [
  { id: 'pnl', label: 'سود و زیان و خلاصه', icon: 'analytics' },
  { id: 'checks', label: 'دفتر کل چک‌ها', icon: 'receipt_long' },
  { id: 'maturity', label: 'تقویم سررسید', icon: 'event' },
  { id: 'bounced', label: 'چک‌های برگشتی', icon: 'report' },
  { id: 'investors', label: 'حساب سرمایه‌گذاران', icon: 'group' },
  { id: 'assignments', label: 'واگذاری چک‌ها', icon: 'swap_horiz' },
  { id: 'customers', label: 'مطالبات مشتریان', icon: 'people' },
  { id: 'colleagues', label: 'حساب همکاران', icon: 'handshake' },
  { id: 'contracts', label: 'قراردادهای اقساطی', icon: 'description' },
  { id: 'cashflow', label: 'جریان نقدی و تراکنش‌ها', icon: 'payments' },
  { id: 'accounts', label: 'موجودی صندوق و بانک', icon: 'account_balance' },
];

export function ReportsScreen() {
  const [report, setReport] = useState<ReportKey>('pnl');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (f = fromDate, t = toDate) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (f) qs.set('from', f);
      if (t) qs.set('to', t);
      const res = await apiRequest<ReportsPayload>(`/api/reports${qs.toString() ? `?${qs}` : ''}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تهیه گزارش.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleExportExcel = () => {
    if (!data) return;
    const todayTag = new Date().toISOString().slice(0, 10);
    if (report === 'checks' || report === 'maturity') {
      exportRowsToExcel(
        data.checks.map((c) => ({
          شماره_چک: c.checkNumber,
          صیاد: c.sayadId ?? '',
          صادرکننده: c.issuerName,
          بانک: c.bankName,
          مبلغ_تومان: c.amount,
          سررسید_شمسی: isoToJalaliString(c.maturityDate),
          وضعیت: CHECK_STATUS_LABELS[c.status] ?? c.status,
        })),
        'چک‌ها',
        `hamrah_hesab_checks_${todayTag}.xlsx`,
      );
    } else if (report === 'investors') {
      exportRowsToExcel(
        data.investorBalances.map((i) => ({
          نام: i.fullName,
          کل_سرمایه: i.totalCapital,
          سود_تعهدشده: i.profitEarned,
          پرداخت‌شده: i.totalPaidToInvestor,
          مانده_پرداختنی: i.payableBalance,
        })),
        'سرمایه‌گذاران',
        `hamrah_hesab_investors_${todayTag}.xlsx`,
      );
    } else if (report === 'customers') {
      exportRowsToExcel(
        data.customerBalances.map((c) => ({
          نام_مشتری: c.fullName,
          کل_تعهدات: c.totalObligations,
          دریافت‌شده: c.totalPayments,
          مانده_بدهی: c.receivableBalance,
        })),
        'مشتریان',
        `hamrah_hesab_customers_${todayTag}.xlsx`,
      );
    } else if (report === 'colleagues') {
      exportRowsToExcel(
        data.colleagueBalances.map((c) => ({
          نام_همکار: c.fullName,
          ارزش_اسمی_چک: c.totalChecksFaceValue,
          پرداخت_نقدی: c.totalCashPaid,
          کمیسیون: c.totalCommissions,
          مانده_خالص: c.netBalance,
        })),
        'همکاران',
        `hamrah_hesab_colleagues_${todayTag}.xlsx`,
      );
    } else if (report === 'bounced') {
      exportRowsToExcel(
        data.bouncedSummary.map((b) => ({
          شماره_چک: b.checkNumber ?? '',
          صادرکننده: b.issuerName ?? '',
          سرمایه‌گذار: b.investorName ?? '',
          تاریخ_برگشت: isoToJalaliString(b.bounceDate),
          سیاست: b.recoursePolicy,
          تعهد_بازپرداخت: b.expectedReimbursement,
          پرداخت‌شده: b.paidTotal,
          مانده: b.remainingObligation,
        })),
        'چک‌های_برگشتی',
        `hamrah_hesab_bounced_${todayTag}.xlsx`,
      );
    } else if (report === 'assignments') {
      exportRowsToExcel(
        data.assignments.map((a) => ({
          شناسه_چک: a.checkId,
          تاریخ_واگذاری: isoToJalaliString(a.assignmentDate),
          مبلغ_چک: a.faceAmount,
          پیش‌پرداخت_نقدی: a.cashAdvance,
          سود_سرمایه‌گذار: a.investorProfit,
          وضعیت: a.status,
        })),
        'واگذاری‌ها',
        `hamrah_hesab_assignments_${todayTag}.xlsx`,
      );
    } else if (report === 'contracts') {
      exportRowsToExcel(
        data.contracts.map((ct) => ({
          شماره_قرارداد: ct.contractNumber,
          شرح: ct.productDescription,
          مبلغ_فروش: ct.saleAmount,
          اصل_اقساطی: ct.principalAmount,
          تعداد_اقساط: ct.installmentCount,
          وضعیت: ct.status,
        })),
        'قراردادها',
        `hamrah_hesab_contracts_${todayTag}.xlsx`,
      );
    } else if (report === 'accounts') {
      exportRowsToExcel(
        data.cashAccountsBalances.map((a) => ({
          نام_حساب: a.name,
          بانک: a.bankName ?? 'صندوق',
          موجودی_تومان: a.balance,
        })),
        'موجودی_حساب‌ها',
        `hamrah_hesab_accounts_${todayTag}.xlsx`,
      );
    } else {
      exportRowsToExcel(
        data.transactions.map((t) => ({
          کد_سند: t.txCode,
          نوع: TX_TYPE_LABELS[t.txType] ?? t.txType,
          جهت: t.direction,
          مبلغ_تومان: t.amount,
          تاریخ_شمسی: isoToJalaliString(t.txDate),
          شرح: t.description,
        })),
        'تراکنش‌ها',
        `hamrah_hesab_transactions_${todayTag}.xlsx`,
      );
    }
  };

  if (loading && !data) return <LoadingState text="در حال تهیه گزارش‌ها..." />;

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}

      {/* P&L Highlight Card matching Stitch */}
      {data && (
        <section className="bg-light-primary text-light-on-primary rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <span className="text-[12px] text-light-on-primary-container block">تفاضل درآمد و هزینه ثبت‌شده</span>
              <span className="text-[26px] font-bold tabular-nums">
                {formatToman(BigInt(data.cashFlow.totalIncome || '0') - BigInt(data.cashFlow.totalExpenses || '0'))}{' '}
                <span className="text-[13px] font-normal">تومان</span>
              </span>
            </div>
            <div className="no-print flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-[12px] font-medium inline-flex items-center gap-1"
              >
                <Icon name="table_view" size={16} />
                <span>خروجی Excel</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-[12px] font-medium inline-flex items-center gap-1"
              >
                <Icon name="print" size={16} />
                <span>چاپ / PDF</span>
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-light-primary-container text-[12px]">
            <div>
              <span className="text-light-on-primary-container block">درآمدها</span>
              <span className="font-semibold tabular-nums">{formatToman(data.cashFlow.totalIncome)}</span>
            </div>
            <div>
              <span className="text-light-on-primary-container block">هزینه‌ها</span>
              <span className="font-semibold tabular-nums">{formatToman(data.cashFlow.totalExpenses)}</span>
            </div>
            <div>
              <span className="text-light-on-primary-container block">خالص جریان نقدی</span>
              <span className="font-semibold tabular-nums">{formatToman(data.cashFlow.netCashFlow)}</span>
            </div>
          </div>
        </section>
      )}

      {/* Jalali Date Range Filter */}
      <section className="no-print bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <JalaliDatePicker label="از تاریخ (اختیاری)" value={fromDate} onChange={setFromDate} />
        <JalaliDatePicker label="تا تاریخ (اختیاری)" value={toDate} onChange={setToDate} />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => load(fromDate, toDate)}
            className="flex-1 py-2.5 rounded-lg bg-light-primary text-light-on-primary text-[12px] font-semibold"
          >
            اعمال فیلتر
          </button>
          <button
            type="button"
            onClick={() => {
              setFromDate('');
              setToDate('');
              load('', '');
            }}
            className="px-3 py-2.5 rounded-lg border border-light-outline-variant text-[12px]"
          >
            همه
          </button>
        </div>
      </section>

      {/* Report Selector Grid */}
      <section className="no-print flex gap-2 overflow-x-auto pb-1">
        {REPORT_LIST.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setReport(r.id)}
            className={`px-3 py-2 rounded-xl border text-[12px] font-medium whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 ${
              report === r.id
                ? 'bg-light-primary text-light-on-primary border-light-primary'
                : 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-light-outline-variant text-light-on-surface'
            }`}
          >
            <Icon name={r.icon} size={16} />
            <span>{r.label}</span>
          </button>
        ))}
      </section>

      {/* Report Body */}
      {data && (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 overflow-x-auto">
          <h3 className="text-[15px] font-semibold mb-3">
            {REPORT_LIST.find((r) => r.id === report)?.label}
          </h3>

          {report === 'pnl' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
              <div className="p-3 rounded-lg bg-light-surface-container-low flex justify-between">
                <span>مجموع ورودی نقدی:</span>
                <strong className="text-success tabular-nums">{formatToman(data.cashFlow.totalInflows)}</strong>
              </div>
              <div className="p-3 rounded-lg bg-light-surface-container-low flex justify-between">
                <span>مجموع خروجی نقدی:</span>
                <strong className="text-light-error tabular-nums">{formatToman(data.cashFlow.totalOutflows)}</strong>
              </div>
              <div className="p-3 rounded-lg bg-light-surface-container-low flex justify-between">
                <span>اختلاف تطبیقی همکاران (غیرسودی):</span>
                <strong className="tabular-nums">{formatToman(data.cashFlow.colleagueReconciliationDifference)}</strong>
              </div>
              <div className="p-3 rounded-lg bg-light-surface-container-low flex justify-between">
                <span>پیش‌پرداخت‌های دریافتی واگذاری:</span>
                <strong className="tabular-nums">{formatToman(data.cashFlow.advancesReceived)}</strong>
              </div>
              <div className="p-3 rounded-lg bg-light-surface-container-low flex justify-between">
                <span>تعداد چک‌های دوره:</span>
                <strong className="tabular-nums">{toPersianDigits(data.checks.length)}</strong>
              </div>
              <div className="p-3 rounded-lg bg-light-surface-container-low flex justify-between">
                <span>تعداد تراکنش‌های دوره:</span>
                <strong className="tabular-nums">{toPersianDigits(data.transactions.length)}</strong>
              </div>
            </div>
          )}

          {(report === 'checks' || report === 'maturity') && (
            data.checks.length === 0 ? <EmptyState icon="receipt_long" title="چکی در این بازه یافت نشد" /> : (
              <table className="w-full text-[12px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-2 px-2">شماره چک</th>
                    <th className="py-2 px-2">صادرکننده</th>
                    <th className="py-2 px-2">بانک</th>
                    <th className="py-2 px-2">سررسید</th>
                    <th className="py-2 px-2">مبلغ</th>
                    <th className="py-2 px-2">وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {data.checks.map((c) => (
                    <tr key={c.id} className="border-b border-light-outline-variant/40">
                      <td className="py-2 px-2 font-mono">{c.checkNumber}</td>
                      <td className="py-2 px-2">{c.issuerName}</td>
                      <td className="py-2 px-2">{c.bankName}</td>
                      <td className="py-2 px-2 tabular-nums">{isoToJalaliString(c.maturityDate)}</td>
                      <td className="py-2 px-2 font-semibold tabular-nums">{formatToman(c.amount)}</td>
                      <td className="py-2 px-2">{CHECK_STATUS_LABELS[c.status] ?? c.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {report === 'investors' && (
            data.investorBalances.length === 0 ? <EmptyState icon="group" title="سرمایه‌گذاری ثبت نشده است" /> : (
              <table className="w-full text-[12px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-2 px-2">سرمایه‌گذار</th>
                    <th className="py-2 px-2">سرمایه</th>
                    <th className="py-2 px-2">سود تعهدشده</th>
                    <th className="py-2 px-2">پرداختی</th>
                    <th className="py-2 px-2">مانده پرداختنی</th>
                  </tr>
                </thead>
                <tbody>
                  {data.investorBalances.map((i) => (
                    <tr key={i.id} className="border-b border-light-outline-variant/40">
                      <td className="py-2 px-2 font-semibold">{i.fullName}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(i.totalCapital)}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(i.profitEarned)}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(i.totalPaidToInvestor)}</td>
                      <td className="py-2 px-2 font-bold tabular-nums">{formatToman(i.payableBalance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {report === 'customers' && (
            data.customerBalances.length === 0 ? <EmptyState icon="people" title="مشتری ثبت نشده است" /> : (
              <table className="w-full text-[12px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-2 px-2">مشتری</th>
                    <th className="py-2 px-2">تعهدات</th>
                    <th className="py-2 px-2">پرداختی</th>
                    <th className="py-2 px-2">مانده مطالبات</th>
                  </tr>
                </thead>
                <tbody>
                  {data.customerBalances.map((c) => (
                    <tr key={c.id} className="border-b border-light-outline-variant/40">
                      <td className="py-2 px-2 font-semibold">{c.fullName}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(c.totalObligations)}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(c.totalPayments)}</td>
                      <td className="py-2 px-2 font-bold tabular-nums">{formatToman(c.receivableBalance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {report === 'colleagues' && (
            data.colleagueBalances.length === 0 ? <EmptyState icon="handshake" title="همکاری ثبت نشده است" /> : (
              <table className="w-full text-[12px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-2 px-2">همکار</th>
                    <th className="py-2 px-2">ارزش چک‌ها</th>
                    <th className="py-2 px-2">پرداخت نقدی</th>
                    <th className="py-2 px-2">کمیسیون</th>
                    <th className="py-2 px-2">مانده خالص</th>
                  </tr>
                </thead>
                <tbody>
                  {data.colleagueBalances.map((c) => (
                    <tr key={c.id} className="border-b border-light-outline-variant/40">
                      <td className="py-2 px-2 font-semibold">{c.fullName}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(c.totalChecksFaceValue)}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(c.totalCashPaid)}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(c.totalCommissions)}</td>
                      <td className="py-2 px-2 font-bold tabular-nums">{formatToman(c.netBalance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {report === 'bounced' && (
            data.bouncedSummary.length === 0 ? <EmptyState icon="verified" title="چک برگشتی ثبت نشده است" /> : (
              <table className="w-full text-[12px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-2 px-2">شماره چک</th>
                    <th className="py-2 px-2">صادرکننده</th>
                    <th className="py-2 px-2">سیاست</th>
                    <th className="py-2 px-2">تعهد</th>
                    <th className="py-2 px-2">مانده</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bouncedSummary.map((b) => (
                    <tr key={b.id} className="border-b border-light-outline-variant/40">
                      <td className="py-2 px-2 font-mono">{b.checkNumber}</td>
                      <td className="py-2 px-2">{b.issuerName}</td>
                      <td className="py-2 px-2">{b.recoursePolicy === 'INVESTOR_COLLECTS' ? 'پیگیری سرمایه‌گذار' : 'بازپرداخت با ما'}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(b.expectedReimbursement)}</td>
                      <td className="py-2 px-2 font-bold text-light-error tabular-nums">{formatToman(b.remainingObligation)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {report === 'assignments' && (
            data.assignments.length === 0 ? <EmptyState icon="swap_horiz" title="واگذاری ثبت نشده است" /> : (
              <table className="w-full text-[12px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-2 px-2">تاریخ</th>
                    <th className="py-2 px-2">مبلغ چک</th>
                    <th className="py-2 px-2">پیش‌پرداخت</th>
                    <th className="py-2 px-2">سود سرمایه‌گذار</th>
                  </tr>
                </thead>
                <tbody>
                  {data.assignments.map((a) => (
                    <tr key={a.id} className="border-b border-light-outline-variant/40">
                      <td className="py-2 px-2 tabular-nums">{isoToJalaliString(a.assignmentDate)}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(a.faceAmount)}</td>
                      <td className="py-2 px-2 tabular-nums text-success">{formatToman(a.cashAdvance)}</td>
                      <td className="py-2 px-2 tabular-nums text-warning">{formatToman(a.investorProfit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {report === 'contracts' && (
            data.contracts.length === 0 ? <EmptyState icon="description" title="قراردادی ثبت نشده است" /> : (
              <table className="w-full text-[12px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-2 px-2">شماره قرارداد</th>
                    <th className="py-2 px-2">شرح</th>
                    <th className="py-2 px-2">مبلغ فروش</th>
                    <th className="py-2 px-2">اقساط</th>
                  </tr>
                </thead>
                <tbody>
                  {data.contracts.map((ct) => (
                    <tr key={ct.id} className="border-b border-light-outline-variant/40">
                      <td className="py-2 px-2 font-mono">{ct.contractNumber}</td>
                      <td className="py-2 px-2">{ct.productDescription}</td>
                      <td className="py-2 px-2 tabular-nums">{formatToman(ct.saleAmount)}</td>
                      <td className="py-2 px-2 tabular-nums">{toPersianDigits(ct.installmentCount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {report === 'cashflow' && (
            data.transactions.length === 0 ? <EmptyState icon="payments" title="تراکنشی یافت نشد" /> : (
              <table className="w-full text-[12px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-2 px-2">کد</th>
                    <th className="py-2 px-2">تاریخ</th>
                    <th className="py-2 px-2">شرح</th>
                    <th className="py-2 px-2">مبلغ</th>
                  </tr>
                </thead>
                <tbody>
                  {data.transactions.map((t) => (
                    <tr key={t.id} className="border-b border-light-outline-variant/40">
                      <td className="py-2 px-2 font-mono">{t.txCode}</td>
                      <td className="py-2 px-2 tabular-nums">{isoToJalaliString(t.txDate)}</td>
                      <td className="py-2 px-2">{t.description}</td>
                      <td className={`py-2 px-2 font-semibold tabular-nums ${t.direction === 'IN' ? 'text-success' : t.direction === 'OUT' ? 'text-light-error' : ''}`}>
                        {formatToman(t.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {report === 'accounts' && (
            <div className="flex flex-col gap-2">
              {data.cashAccountsBalances.map((a) => (
                <div key={a.id} className="flex items-center justify-between p-3 rounded-lg bg-light-surface-container-low text-[13px]">
                  <span>{a.name} {a.bankName ? `(${a.bankName})` : ''}</span>
                  <strong className="tabular-nums">{formatToman(a.balance)} تومان</strong>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
