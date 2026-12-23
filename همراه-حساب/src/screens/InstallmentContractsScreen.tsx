import React, { useEffect, useState } from 'react';
import {
  Icon,
  StatusBadge,
  LoadingState,
  EmptyState,
  Banner,
  Modal,
  TomanInput,
  JalaliDatePicker,
} from '../components/UI.tsx';
import { apiRequest, apiPost } from '../lib/api.ts';
import { formatToman } from '../shared/money.ts';
import { isoToJalaliString, todayIso, toPersianDigits } from '../shared/jalali.ts';
import { CHECK_STATUS_LABELS, type CheckStatus } from '../shared/types.ts';

interface ScheduleRow {
  id: number;
  installmentNo: number;
  dueDate: string;
  amount: string;
  paidAmount: string;
  status: string;
}

interface ContractRow {
  id: number;
  contractNumber: string;
  customerId: number;
  customerName: string | null;
  productDescription: string;
  saleAmount: string;
  downPayment: string;
  principalAmount: string;
  interestOrFee: string;
  installmentCount: number;
  paymentFrequency: string;
  installmentAmount: string;
  firstDueDate: string;
  guarantees: string | null;
  notes: string | null;
  status: string;
  schedules: ScheduleRow[];
  relatedChecks: { id: number; checkNumber: string; amount: string; maturityDate: string; status: CheckStatus }[];
}

interface CustomerOption {
  id: number;
  fullName: string;
}

interface CashAccountOption {
  id: number;
  name: string;
}

const FREQ_LABELS: Record<string, string> = {
  MONTHLY: 'ماهانه',
  BIWEEKLY: 'دو هفته یک‌بار',
  WEEKLY: 'هفتگی',
  QUARTERLY: 'سه‌ماهه',
  CUSTOM: 'سفارشی',
};

export function InstallmentContractsScreen({
  onOpenCheck,
}: {
  onOpenCheck: (checkId: number) => void;
}) {
  const [contracts, setContracts] = useState<ContractRow[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [accounts, setAccounts] = useState<CashAccountOption[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [subTab, setSubTab] = useState<'schedule' | 'payments' | 'checks'>('schedule');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create contract modal (all 14 fields from specification)
  const [createOpen, setCreateOpen] = useState(false);
  const [contractNumber, setContractNumber] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [productDescription, setProductDescription] = useState('');
  const [saleAmount, setSaleAmount] = useState('');
  const [downPayment, setDownPayment] = useState('0');
  const [principalAmount, setPrincipalAmount] = useState('');
  const [interestOrFee, setInterestOrFee] = useState('0');
  const [installmentCount, setInstallmentCount] = useState('6');
  const [paymentFrequency, setPaymentFrequency] = useState('MONTHLY');
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [firstDueDate, setFirstDueDate] = useState(todayIso());
  const [guarantees, setGuarantees] = useState('');
  const [notes, setNotes] = useState('');

  // Pay installment modal
  const [payTarget, setPayTarget] = useState<{ contract: ContractRow; schedule: ScheduleRow } | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso());
  const [payAccountId, setPayAccountId] = useState('');

  const load = async () => {
    setError(null);
    try {
      const [ctRes, cRes, aRes] = await Promise.all([
        apiRequest<{ contracts: ContractRow[] }>('/api/contracts'),
        apiRequest<{ customers: CustomerOption[] }>('/api/customers'),
        apiRequest<{ accounts: CashAccountOption[] }>('/api/cash-accounts'),
      ]);
      setContracts(ctRes.contracts);
      setCustomers(cRes.customers);
      setAccounts(aRes.accounts);
      if (!customerId && cRes.customers[0]) setCustomerId(String(cRes.customers[0].id));
      if (!payAccountId && aRes.accounts[0]) setPayAccountId(String(aRes.accounts[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت قراردادهای اقساطی.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/contracts', {
        contractNumber,
        customerId: Number(customerId),
        productDescription,
        saleAmount,
        downPayment: downPayment || '0',
        principalAmount,
        interestOrFee: interestOrFee || '0',
        installmentCount: Number(installmentCount),
        paymentFrequency,
        installmentAmount,
        firstDueDate,
        guarantees: guarantees || null,
        notes: notes || null,
      });
      setCreateOpen(false);
      setContractNumber('');
      setProductDescription('');
      setSaleAmount('');
      setDownPayment('0');
      setPrincipalAmount('');
      setInterestOrFee('0');
      setInstallmentAmount('');
      setGuarantees('');
      setNotes('');
      setNotice('قرارداد اقساطی و جدول سررسید اقساط با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت قرارداد.');
    } finally {
      setBusy(false);
    }
  };

  const handlePayInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget || !payAmount) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost(
        `/api/contracts/${payTarget.contract.id}/schedules/${payTarget.schedule.id}/pay`,
        {
          amount: payAmount,
          payDate,
          cashAccountId: payAccountId ? Number(payAccountId) : null,
        },
      );
      setPayTarget(null);
      setPayAmount('');
      setNotice('پرداخت قسط با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت پرداخت قسط.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال دریافت قراردادهای اقساطی..." />;

  return (
    <div className="flex flex-col gap-4">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-light-on-surface-variant">
          اقساط دقیقاً بر اساس مبالغ توافق‌شده در قرارداد ثبت می‌شوند.
        </p>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          disabled={customers.length === 0}
          className="px-3.5 py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold shrink-0 inline-flex items-center gap-1 disabled:opacity-50"
        >
          <Icon name="add_circle" size={18} />
          <span>قرارداد جدید</span>
        </button>
      </div>

      {contracts.length === 0 ? (
        <EmptyState
          icon="description"
          title="هنوز قرارداد اقساطی ثبت نشده است"
          description={customers.length === 0 ? 'ابتدا یک مشتری ثبت کنید.' : 'با دکمه بالا اولین قرارداد اقساطی را ثبت کنید.'}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {contracts.map((ct) => {
            const expanded = expandedId === ct.id;
            const totalDue = ct.schedules.reduce((a, s) => a + BigInt(s.amount), 0n);
            const totalPaid = ct.schedules.reduce((a, s) => a + BigInt(s.paidAmount), 0n);
            const paidRows = ct.schedules.filter((s) => BigInt(s.paidAmount) > 0n);

            return (
              <div
                key={ct.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedId(expanded ? null : ct.id);
                      setSubTab('schedule');
                    }}
                    className="text-right flex-1 min-w-0"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[15px]">
                      <span>قرارداد #{ct.contractNumber}</span>
                      <Icon name={expanded ? 'expand_less' : 'expand_more'} size={18} />
                    </div>
                    <div className="text-[12px] text-light-on-surface-variant">
                      {ct.customerName} • {ct.productDescription}
                    </div>
                  </button>
                  <StatusBadge tone={ct.status === 'COMPLETED' ? 'success' : 'info'}>
                    {ct.status === 'COMPLETED' ? 'تسویه‌شده' : 'فعال'}
                  </StatusBadge>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[12px] pt-2 border-t border-light-outline-variant/60">
                  <div>
                    <span className="text-light-on-surface-variant block">جمع اقساط</span>
                    <span className="font-semibold tabular-nums">{formatToman(totalDue)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">دریافت‌شده</span>
                    <span className="font-semibold text-success tabular-nums">{formatToman(totalPaid)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">باقیمانده</span>
                    <span className="font-bold text-warning tabular-nums">
                      {formatToman(totalDue > totalPaid ? totalDue - totalPaid : 0n)}
                    </span>
                  </div>
                </div>

                {expanded && (
                  <div className="pt-3 border-t border-light-outline-variant flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-2 text-[12px] bg-light-surface-container-low dark:bg-dark-surface-container rounded-lg p-2.5">
                      <div>مبلغ فروش: <strong className="tabular-nums">{formatToman(ct.saleAmount)}</strong></div>
                      <div>پیش‌پرداخت: <strong className="tabular-nums">{formatToman(ct.downPayment)}</strong></div>
                      <div>اصل بدهی: <strong className="tabular-nums">{formatToman(ct.principalAmount)}</strong></div>
                      <div>کارمزد/سود توافقی: <strong className="tabular-nums">{formatToman(ct.interestOrFee)}</strong></div>
                      <div>تعداد / دوره: <strong>{toPersianDigits(ct.installmentCount)} قسط ({FREQ_LABELS[ct.paymentFrequency] ?? ct.paymentFrequency})</strong></div>
                      <div>تضامین: <strong>{ct.guarantees || '—'}</strong></div>
                    </div>

                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container">
                      {(
                        [
                          ['schedule', 'جدول اقساط'],
                          ['payments', 'پرداخت‌ها'],
                          ['checks', 'چک‌های مرتبط'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setSubTab(id)}
                          className={`py-1.5 rounded-md text-[12px] font-medium ${
                            subTab === id ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {subTab === 'schedule' && (
                      <div className="flex flex-col gap-2">
                        {ct.schedules.map((s) => {
                          const rem = BigInt(s.amount) - BigInt(s.paidAmount);
                          return (
                            <div
                              key={s.id}
                              className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-light-outline-variant/60 text-[12px]"
                            >
                              <div>
                                <div className="font-semibold">
                                  قسط {toPersianDigits(s.installmentNo)} • سررسید {isoToJalaliString(s.dueDate)}
                                </div>
                                <div className="text-[11px] text-light-on-surface-variant tabular-nums">
                                  مبلغ: {formatToman(s.amount)} | پرداخت‌شده: {formatToman(s.paidAmount)}
                                </div>
                              </div>
                              {s.status === 'PAID' ? (
                                <StatusBadge tone="success">پرداخت‌شده</StatusBadge>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPayTarget({ contract: ct, schedule: s });
                                    setPayAmount((rem > 0n ? rem : 0n).toString());
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-light-primary text-light-on-primary text-[11px] font-medium shrink-0"
                                >
                                  ثبت پرداخت
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {subTab === 'payments' && (
                      <div className="flex flex-col gap-1.5">
                        {paidRows.length === 0 ? (
                          <span className="text-[12px] text-light-on-surface-variant">هنوز پرداختی ثبت نشده است.</span>
                        ) : (
                          paidRows.map((s) => (
                            <div key={s.id} className="flex items-center justify-between text-[12px] py-1.5 border-b border-light-outline-variant/40 last:border-0">
                              <span>قسط {toPersianDigits(s.installmentNo)} ({isoToJalaliString(s.dueDate)})</span>
                              <span className="font-semibold text-success tabular-nums">{formatToman(s.paidAmount)} تومان</span>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {subTab === 'checks' && (
                      <div className="flex flex-col gap-1.5">
                        {ct.relatedChecks.length === 0 ? (
                          <span className="text-[12px] text-light-on-surface-variant">چکی به این قرارداد متصل نشده است.</span>
                        ) : (
                          ct.relatedChecks.map((ch) => (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => onOpenCheck(ch.id)}
                              className="flex items-center justify-between text-[12px] p-2 rounded-lg bg-light-surface-container-low text-right"
                            >
                              <span>چک #{toPersianDigits(ch.checkNumber)} • {isoToJalaliString(ch.maturityDate)}</span>
                              <span className="font-semibold tabular-nums">{formatToman(ch.amount)} ({CHECK_STATUS_LABELS[ch.status]})</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Contract Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="ثبت قرارداد فروش اقساطی" maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">شماره قرارداد *</span>
              <input type="text" required value={contractNumber} onChange={(e) => setContractNumber(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">مشتری *</span>
              <select value={customerId} required onChange={(e) => setCustomerId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]">
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.fullName}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">شرح کالا یا خدمت *</span>
            <input type="text" required value={productDescription} onChange={(e) => setProductDescription(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">مبلغ کل فروش (تومان) *</span>
              <TomanInput value={saleAmount} required onChange={setSaleAmount} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">پیش‌پرداخت (تومان)</span>
              <TomanInput value={downPayment} onChange={setDownPayment} placeholder="0" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">اصل مبلغ اقساطی (تومان) *</span>
              <TomanInput value={principalAmount} required onChange={setPrincipalAmount} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">کارمزد / سود توافقی (تومان)</span>
              <TomanInput value={interestOrFee} onChange={setInterestOrFee} placeholder="0" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">تعداد اقساط *</span>
              <input type="number" min="1" max="120" required dir="ltr" value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">دوره پرداخت</span>
              <select value={paymentFrequency} onChange={(e) => setPaymentFrequency(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]">
                <option value="MONTHLY">ماهانه</option>
                <option value="QUARTERLY">سه‌ماهه</option>
                <option value="BIWEEKLY">دو هفته یک‌بار</option>
                <option value="WEEKLY">هفتگی</option>
                <option value="CUSTOM">سفارشی</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">مبلغ هر قسط *</span>
              <TomanInput value={installmentAmount} required onChange={setInstallmentAmount} />
            </label>
          </div>

          <JalaliDatePicker label="تاریخ اولین سررسید" value={firstDueDate} onChange={setFirstDueDate} required />

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">تضامین (سفته / چک / ضامن)</span>
            <input type="text" value={guarantees} onChange={(e) => setGuarantees(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">یادداشت</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>

          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold">
            ثبت قرارداد و ایجاد جدول اقساط
          </button>
        </form>
      </Modal>

      {/* Pay Installment Modal */}
      <Modal open={!!payTarget} onClose={() => setPayTarget(null)} title="ثبت پرداخت قسط">
        {payTarget && (
          <form onSubmit={handlePayInstallment} className="flex flex-col gap-3">
            <div className="text-[12px] text-light-on-surface-variant">
              قرارداد #{payTarget.contract.contractNumber} • قسط {toPersianDigits(payTarget.schedule.installmentNo)}
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">مبلغ پرداختی (تومان) *</span>
              <TomanInput value={payAmount} required onChange={setPayAmount} />
            </label>
            <JalaliDatePicker label="تاریخ پرداخت" value={payDate} onChange={setPayDate} required />
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">واریز به حساب</span>
              <select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-light-outline-variant text-[13px]">
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-success text-white text-[13px] font-semibold">
              ثبت پرداخت
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
}
