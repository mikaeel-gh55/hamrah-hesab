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
import { apiRequest, apiPost, apiPatch } from '../lib/api.ts';
import { formatToman } from '../shared/money.ts';
import { isoToJalaliString, todayIso, toPersianDigits } from '../shared/jalali.ts';
import {
  INVESTOR_CONFIRMATION_LABELS,
  TX_TYPE_LABELS,
  type AuthUser,
  type InvestorConfirmationStatus,
  type TxType,
} from '../shared/types.ts';

interface InvestorRow {
  id: number;
  fullName: string;
  phone: string;
  defaultProfitRateBps: number;
  initialCapital: string;
  bankInfo: string | null;
  notes: string | null;
  totalCapital: string;
  capitalIn: string;
  withdrawals: string;
  profitEarned: string;
  totalPaidToInvestor: string;
  outstandingBouncedReimbursement: string;
  payableBalance: string;
  assignedChecksCount: number;
  assignments: {
    id: number;
    checkId: number;
    assignmentDate: string;
    faceAmount: string;
    cashAdvance: string;
    investorProfit: string;
    status: string;
    investorConfirmationStatus?: InvestorConfirmationStatus;
    check: { checkNumber: string; bankName: string; maturityDate: string } | null;
  }[];
  statement: {
    id: number;
    txCode: string;
    txType: TxType;
    amount: string;
    direction: string;
    txDate: string;
    description: string;
  }[];
}

interface CashAccountRow {
  id: number;
  name: string;
}

interface InvestorLoginUser {
  id: number;
  username: string | null;
  email: string | null;
  fullName: string;
  role: string;
  investorId: number | null;
  isActive: boolean;
}

export function InvestorsScreen({
  user,
  onAssignForInvestor,
}: {
  user: AuthUser;
  onAssignForInvestor: (investorId: number) => void;
}) {
  const [investors, setInvestors] = useState<InvestorRow[]>([]);
  const [accounts, setAccounts] = useState<CashAccountRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [subTab, setSubTab] = useState<'statement' | 'checks' | 'deposits' | 'withdrawals'>('statement');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Add/Edit investor modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<InvestorRow | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [ratePercent, setRatePercent] = useState('0');
  const [initialCapital, setInitialCapital] = useState('');
  const [bankInfo, setBankInfo] = useState('');
  const [notes, setNotes] = useState('');

  // Quick investor transaction modal
  const [txModalType, setTxModalType] = useState<'INVESTOR_CAPITAL_IN' | 'INVESTOR_PAYMENT' | 'INVESTOR_WITHDRAWAL' | null>(null);
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(todayIso());
  const [txAccountId, setTxAccountId] = useState('');
  const [txDesc, setTxDesc] = useState('');

  // Admin-only Investor Login Access modal
  const [loginUsers, setLoginUsers] = useState<InvestorLoginUser[]>([]);
  const [accessTarget, setAccessTarget] = useState<InvestorRow | null>(null);
  const [accessUsername, setAccessUsername] = useState('');
  const [accessEmail, setAccessEmail] = useState('');
  const [accessPassword, setAccessPassword] = useState('');
  const [resetPassword, setResetPassword] = useState('');

  const load = async () => {
    setError(null);
    try {
      const promises: Promise<unknown>[] = [
        apiRequest<{ investors: InvestorRow[] }>('/api/investors'),
        apiRequest<{ accounts: CashAccountRow[] }>('/api/cash-accounts'),
      ];
      if (user.role === 'ADMIN') {
        promises.push(apiRequest<{ users: InvestorLoginUser[] }>('/api/auth/users'));
      }
      const results = await Promise.all(promises);
      const iRes = results[0] as { investors: InvestorRow[] };
      const aRes = results[1] as { accounts: CashAccountRow[] };
      setInvestors(iRes.investors);
      setAccounts(aRes.accounts);
      if (user.role === 'ADMIN' && results[2]) {
        const uRes = results[2] as { users: InvestorLoginUser[] };
        setLoginUsers(uRes.users.filter((u) => u.role === 'INVESTOR'));
      }
      if (!txAccountId && aRes.accounts[0]) setTxAccountId(String(aRes.accounts[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت فهرست سرمایه‌گذاران.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openAdd = () => {
    setEditing(null);
    setFullName('');
    setPhone('');
    setRatePercent('0');
    setInitialCapital('');
    setBankInfo('');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (inv: InvestorRow) => {
    setEditing(inv);
    setFullName(inv.fullName);
    setPhone(inv.phone);
    setRatePercent((inv.defaultProfitRateBps / 100).toString());
    setInitialCapital(inv.initialCapital);
    setBankInfo(inv.bankInfo ?? '');
    setNotes(inv.notes ?? '');
    setFormOpen(true);
  };

  const handleSaveInvestor = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const bps = Math.round(Number(ratePercent.replace(/[^\d.]/g, '') || '0') * 100);
    try {
      if (editing) {
        await apiPatch(`/api/investors/${editing.id}`, {
          fullName,
          phone,
          defaultProfitRateBps: Math.max(0, Math.min(5000, bps)),
          bankInfo: bankInfo || null,
          notes: notes || null,
        });
        setNotice('مشخصات سرمایه‌گذار به‌روزرسانی شد (نرخ پیش‌فرض فقط برای واگذاری‌های جدید اعمال می‌شود).');
      } else {
        await apiPost('/api/investors', {
          fullName,
          phone,
          defaultProfitRateBps: Math.max(0, Math.min(5000, bps)),
          initialCapital: initialCapital || '0',
          bankInfo: bankInfo || null,
          notes: notes || null,
        });
        setNotice('سرمایه‌گذار جدید ثبت شد.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره سرمایه‌گذار.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !txModalType || !txAmount) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/transactions', {
        txType: txModalType,
        amount: txAmount,
        txDate,
        cashAccountId: txAccountId ? Number(txAccountId) : null,
        entityType: 'INVESTOR',
        entityId: selectedId,
        description: txDesc.trim() || TX_TYPE_LABELS[txModalType],
        idempotencyKey: `invtx-${selectedId}-${Date.now()}`,
      });
      setTxModalType(null);
      setTxAmount('');
      setTxDesc('');
      setNotice('تراکنش سرمایه‌گذار با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تراکنش.');
    } finally {
      setBusy(false);
    }
  };

  const openAccessModal = (inv: InvestorRow) => {
    setAccessTarget(inv);
    setAccessUsername(inv.phone || '');
    setAccessEmail('');
    setAccessPassword('');
    setResetPassword('');
    setError(null);
  };

  const handleCreateInvestorAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessTarget) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/auth/users', {
        fullName: accessTarget.fullName,
        username: accessUsername.trim(),
        phone: accessTarget.phone,
        email: accessEmail.trim() || undefined,
        password: accessPassword,
        role: 'INVESTOR',
        investorId: accessTarget.id,
      });
      setAccessPassword('');
      setNotice(`دسترسی ورود اختصاصی برای «${accessTarget.fullName}» ایجاد شد.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ایجاد دسترسی ورود سرمایه‌گذار.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleInvestorAccess = async (loginUser: InvestorLoginUser) => {
    setBusy(true);
    setError(null);
    try {
      await apiPatch(`/api/auth/users/${loginUser.id}`, { isActive: !loginUser.isActive });
      setNotice(
        loginUser.isActive
          ? `دسترسی ورود «${loginUser.username}» غیرفعال شد.`
          : `دسترسی ورود «${loginUser.username}» دوباره فعال شد.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر وضعیت دسترسی.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetInvestorPassword = async (loginUser: InvestorLoginUser) => {
    if (resetPassword.length < 8) {
      setError('رمز عبور جدید باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiPatch(`/api/auth/users/${loginUser.id}`, { newPassword: resetPassword });
      setResetPassword('');
      setNotice(`رمز عبور «${loginUser.username}» بازنشانی شد.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بازنشانی رمز عبور.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال دریافت حساب سرمایه‌گذاران..." />;

  const totalCapital = investors.reduce((acc, i) => acc + BigInt(i.totalCapital || '0'), 0n);
  const totalPayable = investors.reduce((acc, i) => acc + BigInt(i.payableBalance || '0'), 0n);

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {/* Navy Hero Card matching Stitch */}
      <section className="bg-light-primary text-light-on-primary rounded-2xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-[12px] text-light-on-primary-container block">کل سرمایه فعال سرمایه‌گذاران</span>
            <span className="text-[26px] font-bold tabular-nums">
              {formatToman(totalCapital)} <span className="text-[13px] font-normal">تومان</span>
            </span>
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-[12px] font-semibold inline-flex items-center gap-1"
          >
            <Icon name="person_add" size={18} />
            <span>سرمایه‌گذار جدید</span>
          </button>
        </div>
        <div className="pt-3 border-t border-light-primary-container flex items-center justify-between text-[13px]">
          <span className="text-light-on-primary-container">جمع مانده پرداختنی به سرمایه‌گذاران:</span>
          <span className="font-bold tabular-nums">{formatToman(totalPayable)} تومان</span>
        </div>
      </section>

      {investors.length === 0 ? (
        <EmptyState
          icon="group"
          title="هنوز سرمایه‌گذاری ثبت نشده است"
          description="سرمایه‌گذار را ثبت کنید؛ در صورت نیاز، مدیر می‌تواند برای هر سرمایه‌گذار حساب ورود اختصاصی بسازد."
          action={
            <button
              type="button"
              onClick={openAdd}
              className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary text-[13px] font-medium"
            >
              ثبت اولین سرمایه‌گذار
            </button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {investors.map((inv) => {
            const expanded = selectedId === inv.id;
            const deposits = inv.statement.filter((t) =>
              ['INVESTOR_CAPITAL_IN', 'CHECK_ASSIGNMENT_ADVANCE'].includes(t.txType),
            );
            const withdrawals = inv.statement.filter((t) =>
              ['INVESTOR_WITHDRAWAL', 'INVESTOR_PAYMENT', 'BOUNCED_REIMBURSEMENT'].includes(t.txType),
            );

            return (
              <div
                key={inv.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(expanded ? null : inv.id);
                      setSubTab('statement');
                    }}
                    className="text-right flex-1 min-w-0"
                  >
                    <div className="text-[15px] font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-1.5 flex-wrap">
                      <span>{inv.fullName}</span>
                      {user.role === 'ADMIN' &&
                        loginUsers.some((u) => u.investorId === inv.id && u.isActive) && (
                          <StatusBadge tone="success">دارای دسترسی ورود</StatusBadge>
                        )}
                      <Icon name={expanded ? 'expand_less' : 'expand_more'} size={18} />
                    </div>
                    <div className="text-[12px] text-light-on-surface-variant tabular-nums">
                      {inv.phone} • نرخ پیش‌فرض: {toPersianDigits((inv.defaultProfitRateBps / 100).toFixed(2))}٪ •{' '}
                      {toPersianDigits(inv.assignedChecksCount)} چک واگذارشده
                    </div>
                  </button>
                  <div className="flex items-center gap-1">
                    {user.role === 'ADMIN' && (
                      <button
                        type="button"
                        onClick={() => openAccessModal(inv)}
                        title="مدیریت دسترسی ورود سرمایه‌گذار"
                        aria-label="مدیریت دسترسی ورود سرمایه‌گذار"
                        className="p-2 rounded-lg hover:bg-light-surface-container-low text-light-primary dark:text-dark-primary"
                      >
                        <Icon name="key" size={18} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(inv)}
                      aria-label="ویرایش سرمایه‌گذار"
                      className="p-2 rounded-lg hover:bg-light-surface-container-low text-light-on-surface-variant"
                    >
                      <Icon name="edit" size={18} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[12px] pt-2 border-t border-light-outline-variant/60">
                  <div>
                    <span className="text-light-on-surface-variant block">سرمایه</span>
                    <span className="font-semibold tabular-nums">{formatToman(inv.totalCapital)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">سود تعهدشده</span>
                    <span className="font-semibold text-warning tabular-nums">{formatToman(inv.profitEarned)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">مانده پرداختنی</span>
                    <span className="font-bold text-light-primary dark:text-dark-primary tabular-nums">
                      {formatToman(inv.payableBalance)}
                    </span>
                  </div>
                </div>

                {expanded && (
                  <div className="pt-3 border-t border-light-outline-variant flex flex-col gap-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => onAssignForInvestor(inv.id)}
                        className="py-2 px-2 rounded-lg bg-light-primary text-light-on-primary text-[11px] font-medium"
                      >
                        واگذاری چک
                      </button>
                      <button
                        type="button"
                        onClick={() => setTxModalType('INVESTOR_CAPITAL_IN')}
                        className="py-2 px-2 rounded-lg bg-success text-white text-[11px] font-medium"
                      >
                        افزایش سرمایه
                      </button>
                      <button
                        type="button"
                        onClick={() => setTxModalType('INVESTOR_PAYMENT')}
                        className="py-2 px-2 rounded-lg border border-light-primary text-light-primary text-[11px] font-medium"
                      >
                        پرداخت سود/تسویه
                      </button>
                      <button
                        type="button"
                        onClick={() => setTxModalType('INVESTOR_WITHDRAWAL')}
                        className="py-2 px-2 rounded-lg border border-light-error text-light-error text-[11px] font-medium"
                      >
                        برداشت سرمایه
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container">
                      {(
                        [
                          ['statement', 'صورت‌حساب'],
                          ['checks', 'چک‌ها'],
                          ['deposits', 'واریزی‌ها'],
                          ['withdrawals', 'برداشت‌ها'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setSubTab(id)}
                          className={`py-1.5 rounded-md text-[11px] font-medium ${
                            subTab === id ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {subTab === 'checks' ? (
                      inv.assignments.length === 0 ? (
                        <div className="text-[12px] text-light-on-surface-variant py-2">چکی واگذار نشده است.</div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {inv.assignments.map((a) => (
                            <div
                              key={a.id}
                              className="flex items-center justify-between text-[12px] p-2 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container"
                            >
                              <div>
                                <span className="font-semibold">چک #{toPersianDigits(a.check?.checkNumber ?? String(a.checkId))}</span>
                                <span className="block text-[11px] text-light-on-surface-variant tabular-nums">
                                  {isoToJalaliString(a.assignmentDate)} • نقدی: {formatToman(a.cashAdvance)} + سود: {formatToman(a.investorProfit)}
                                </span>
                              </div>
                              <div className="flex flex-col items-end gap-1">
                                <StatusBadge tone={a.status === 'COLLECTED' ? 'success' : a.status === 'BOUNCED' ? 'error' : 'info'}>
                                  {a.status === 'COLLECTED' ? 'وصول' : a.status === 'BOUNCED' ? 'برگشتی' : 'فعال'}
                                </StatusBadge>
                                {a.investorConfirmationStatus && (
                                  <StatusBadge
                                    tone={
                                      a.investorConfirmationStatus === 'CONFIRMED'
                                        ? 'success'
                                        : a.investorConfirmationStatus === 'DISPUTED'
                                          ? 'error'
                                          : 'warning'
                                    }
                                  >
                                    {INVESTOR_CONFIRMATION_LABELS[a.investorConfirmationStatus]}
                                  </StatusBadge>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )
                    ) : (
                      <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
                        {(subTab === 'deposits' ? deposits : subTab === 'withdrawals' ? withdrawals : inv.statement).length === 0 ? (
                          <div className="text-[12px] text-light-on-surface-variant py-2">تراکنشی یافت نشد.</div>
                        ) : (
                          (subTab === 'deposits' ? deposits : subTab === 'withdrawals' ? withdrawals : inv.statement).map((t) => (
                            <div
                              key={t.id}
                              className="flex items-center justify-between text-[12px] py-1.5 border-b border-light-outline-variant/50 last:border-0"
                            >
                              <div className="min-w-0">
                                <span className="font-medium block truncate">{t.description}</span>
                                <span className="text-[11px] text-light-on-surface-variant tabular-nums">
                                  {isoToJalaliString(t.txDate)} • {TX_TYPE_LABELS[t.txType] ?? t.txType}
                                </span>
                              </div>
                              <span
                                className={`font-semibold tabular-nums shrink-0 ${
                                  t.direction === 'IN' ? 'text-success' : t.direction === 'OUT' ? 'text-light-error' : ''
                                }`}
                              >
                                {formatToman(t.amount)}
                              </span>
                            </div>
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

      {/* Add/Edit Investor Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'ویرایش سرمایه‌گذار' : 'ثبت سرمایه‌گذار جدید'}
      >
        <form onSubmit={handleSaveInvestor} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام و نام خانوادگی *</span>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">شماره تماس *</span>
            <input
              type="tel"
              required
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نرخ سود پیش‌فرض (درصد) — فقط برای واگذاری‌های جدید</span>
            <input
              type="number"
              step="0.1"
              min="0"
              max="50"
              dir="ltr"
              value={ratePercent}
              onChange={(e) => setRatePercent(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono"
            />
          </label>
          {!editing && (
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">سرمایه اولیه (تومان)</span>
              <TomanInput value={initialCapital} onChange={setInitialCapital} placeholder="0" />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">اطلاعات بانکی / شبا</span>
            <input
              type="text"
              value={bankInfo}
              onChange={(e) => setBankInfo(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">یادداشت</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold"
          >
            {editing ? 'ذخیره تغییرات' : 'ثبت سرمایه‌گذار'}
          </button>
        </form>
      </Modal>

      {/* Investor Transaction Modal */}
      <Modal
        open={!!txModalType}
        onClose={() => setTxModalType(null)}
        title={txModalType ? TX_TYPE_LABELS[txModalType] : ''}
      >
        <form onSubmit={handleRecordTx} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">مبلغ (تومان) *</span>
            <TomanInput value={txAmount} onChange={setTxAmount} required />
          </label>
          <JalaliDatePicker label="تاریخ تراکنش" value={txDate} onChange={setTxDate} required />
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">حساب نقدی/بانکی</span>
            <select
              value={txAccountId}
              onChange={(e) => setTxAccountId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-light-outline-variant text-[13px]"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">توضیحات</span>
            <input
              type="text"
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold"
          >
            ثبت تراکنش
          </button>
        </form>
      </Modal>

      {/* Admin Investor Portal Access Modal */}
      <Modal
        open={!!accessTarget}
        onClose={() => setAccessTarget(null)}
        title={accessTarget ? `دسترسی ورود اختصاصی: ${accessTarget.fullName}` : 'دسترسی ورود'}
      >
        {accessTarget && (() => {
          const existingLogins = loginUsers.filter((u) => u.investorId === accessTarget.id);
          return (
            <div className="flex flex-col gap-4">
              <p className="text-[12px] text-light-on-surface-variant leading-relaxed">
                این سرمایه‌گذار پس از ورود فقط چک‌ها، سودها و صورت‌حساب مربوط به <strong>{accessTarget.fullName}</strong> را می‌بیند و هیچ دسترسی به اطلاعات سایر سرمایه‌گذاران، مشتریان یا بخش مدیریت ندارد.
              </p>

              {existingLogins.length > 0 && (
                <div className="flex flex-col gap-2 pb-3 border-b border-light-outline-variant">
                  <h4 className="text-[13px] font-semibold">حساب‌های فعال متصل به این سرمایه‌گذار</h4>
                  {existingLogins.map((lu) => (
                    <div
                      key={lu.id}
                      className="rounded-lg bg-light-surface-container-low p-3 flex flex-col gap-2 text-[12px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-mono font-semibold" dir="ltr">
                            {lu.username || lu.email}
                          </div>
                          {lu.email && (
                            <div className="text-[11px] text-light-on-surface-variant font-mono" dir="ltr">
                              {lu.email}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge tone={lu.isActive ? 'success' : 'error'}>
                            {lu.isActive ? 'فعال' : 'غیرفعال'}
                          </StatusBadge>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleInvestorAccess(lu)}
                            className="px-2.5 py-1 rounded-lg border border-light-outline-variant text-[11px]"
                          >
                            {lu.isActive ? 'غیرفعال‌سازی' : 'فعال‌سازی'}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          dir="ltr"
                          minLength={8}
                          value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          placeholder="رمز عبور جدید (حداقل ۸ کاراکتر)"
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-light-outline-variant text-[12px]"
                        />
                        <button
                          type="button"
                          disabled={busy || resetPassword.length < 8}
                          onClick={() => handleResetInvestorPassword(lu)}
                          className="px-3 py-1.5 rounded-lg bg-light-primary text-light-on-primary text-[11px] font-medium disabled:opacity-50"
                        >
                          تغییر رمز
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleCreateInvestorAccess} className="flex flex-col gap-3">
                <h4 className="text-[13px] font-semibold">
                  {existingLogins.length > 0 ? 'افزودن نام کاربری جدید' : 'ایجاد حساب ورود سرمایه‌گذار'}
                </h4>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium">نام کاربری یا شماره موبایل *</span>
                  <input
                    type="text"
                    required
                    minLength={4}
                    dir="ltr"
                    value={accessUsername}
                    onChange={(e) => setAccessUsername(e.target.value)}
                    placeholder="09123456789"
                    className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium">ایمیل گوگل (اختیاری)</span>
                  <input
                    type="email"
                    dir="ltr"
                    value={accessEmail}
                    onChange={(e) => setAccessEmail(e.target.value)}
                    placeholder="investor@gmail.com"
                    className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium">رمز عبور اولیه (حداقل ۸ کاراکتر) *</span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    dir="ltr"
                    value={accessPassword}
                    onChange={(e) => setAccessPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold disabled:opacity-50"
                >
                  ایجاد دسترسی ورود
                </button>
              </form>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
