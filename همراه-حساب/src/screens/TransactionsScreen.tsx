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
import { isoToJalaliString, todayIso } from '../shared/jalali.ts';
import { TX_TYPE_LABELS, type AuthUser, type TxType } from '../shared/types.ts';

interface TxRow {
  id: number;
  txCode: string;
  txType: TxType;
  amount: string;
  direction: 'IN' | 'OUT' | 'INTERNAL';
  txDate: string;
  description: string;
  entityName: string | null;
  cashAccountName: string | null;
  counterCashAccountName: string | null;
  isReversed: boolean;
  createdByName: string | null;
}

interface CashAccountRow {
  id: number;
  name: string;
  currentBalance: string;
}

interface EntityOption {
  id: number;
  fullName: string;
}

const QUICK_TYPES: { type: TxType; label: string; icon: string; tone: string }[] = [
  { type: 'INCOME', label: 'درآمد', icon: 'trending_up', tone: 'text-success' },
  { type: 'EXPENSE', label: 'هزینه', icon: 'trending_down', tone: 'text-light-error' },
  { type: 'CASH_RECEIPT', label: 'دریافت نقدی', icon: 'call_received', tone: 'text-success' },
  { type: 'CASH_PAYMENT', label: 'پرداخت نقدی', icon: 'call_made', tone: 'text-light-error' },
  { type: 'TRANSFER', label: 'انتقال', icon: 'swap_horiz', tone: 'text-info' },
  { type: 'CUSTOMER_PAYMENT', label: 'دریافت مشتری', icon: 'person', tone: 'text-success' },
  { type: 'COLLEAGUE_PAYMENT', label: 'پرداخت همکار', icon: 'handshake', tone: 'text-warning' },
  { type: 'COLLEAGUE_COMMISSION', label: 'کمیسیون', icon: 'percent', tone: 'text-warning' },
  { type: 'INVESTOR_CAPITAL_IN', label: 'سرمایه', icon: 'savings', tone: 'text-light-primary' },
  { type: 'INVESTOR_PAYMENT', label: 'پرداخت سرمایه‌گذار', icon: 'payments', tone: 'text-light-primary' },
];

export function TransactionsScreen({ user }: { user: AuthUser }) {
  const [txList, setTxList] = useState<TxRow[]>([]);
  const [accounts, setAccounts] = useState<CashAccountRow[]>([]);
  const [customers, setCustomers] = useState<EntityOption[]>([]);
  const [colleagues, setColleagues] = useState<EntityOption[]>([]);
  const [investors, setInvestors] = useState<EntityOption[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create transaction modal
  const [activeType, setActiveType] = useState<TxType | null>(null);
  const [amount, setAmount] = useState('');
  const [txDate, setTxDate] = useState(todayIso());
  const [cashAccountId, setCashAccountId] = useState('');
  const [counterAccountId, setCounterAccountId] = useState('');
  const [entityId, setEntityId] = useState('');
  const [description, setDescription] = useState('');

  // Reversal modal
  const [reverseTarget, setReverseTarget] = useState<TxRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Reconcile modal
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [recAccId, setRecAccId] = useState('');
  const [recStatementBal, setRecStatementBal] = useState('');

  const load = async () => {
    setError(null);
    try {
      const [tRes, aRes, cRes, colRes, iRes] = await Promise.all([
        apiRequest<{ transactions: TxRow[] }>('/api/transactions'),
        apiRequest<{ accounts: CashAccountRow[] }>('/api/cash-accounts'),
        apiRequest<{ customers: EntityOption[] }>('/api/customers'),
        apiRequest<{ colleagues: EntityOption[] }>('/api/colleagues'),
        apiRequest<{ investors: EntityOption[] }>('/api/investors'),
      ]);
      setTxList(tRes.transactions);
      setAccounts(aRes.accounts);
      setCustomers(cRes.customers);
      setColleagues(colRes.colleagues);
      setInvestors(iRes.investors);
      if (!cashAccountId && aRes.accounts[0]) setCashAccountId(String(aRes.accounts[0].id));
      if (!counterAccountId && aRes.accounts[1]) setCounterAccountId(String(aRes.accounts[1].id));
      if (!recAccId && aRes.accounts[0]) setRecAccId(String(aRes.accounts[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت دفتر تراکنش‌ها.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreateTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeType || !amount) return;
    setBusy(true);
    setError(null);
    const entityType = activeType.startsWith('INVESTOR')
      ? 'INVESTOR'
      : activeType.startsWith('COLLEAGUE')
        ? 'COLLEAGUE'
        : activeType === 'CUSTOMER_PAYMENT'
          ? 'CUSTOMER'
          : 'BUSINESS';
    try {
      await apiPost('/api/transactions', {
        txType: activeType,
        amount,
        txDate,
        cashAccountId: cashAccountId ? Number(cashAccountId) : null,
        counterCashAccountId: activeType === 'TRANSFER' && counterAccountId ? Number(counterAccountId) : null,
        entityType,
        entityId: entityType !== 'BUSINESS' && entityId ? Number(entityId) : null,
        description: description.trim() || TX_TYPE_LABELS[activeType],
        idempotencyKey: `tx-${activeType}-${Date.now()}`,
      });
      setActiveType(null);
      setAmount('');
      setDescription('');
      setEntityId('');
      setNotice('تراکنش مالی با موفقیت در دفتر کل ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تراکنش.');
    } finally {
      setBusy(false);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || !reverseReason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost<{ requiresApproval?: boolean }>(
        `/api/transactions/${reverseTarget.id}/reverse`,
        { reason: reverseReason.trim() },
      );
      setReverseTarget(null);
      setReverseReason('');
      setNotice(
        res.requiresApproval
          ? 'درخواست ثبت سند معکوس جهت تایید مدیر ارسال شد.'
          : 'سند معکوس (اصلاحی) با موفقیت صادر شد.',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در برگشت تراکنش.');
    } finally {
      setBusy(false);
    }
  };

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recAccId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost<{ difference: string; bookBalance: string; statementBalance: string }>(
        `/api/cash-accounts/${recAccId}/reconcile`,
        { statementBalance: recStatementBal || undefined },
      );
      setReconcileOpen(false);
      setRecStatementBal('');
      setNotice(
        `تطبیق ثبت شد — اختلاف مانده دفتر و صورت‌حساب: ${formatToman(res.difference)} تومان`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تطبیق حساب.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال بارگذاری دفتر تراکنش‌ها..." />;

  const entityList =
    activeType?.startsWith('INVESTOR')
      ? investors
      : activeType?.startsWith('COLLEAGUE')
        ? colleagues
        : activeType === 'CUSTOMER_PAYMENT'
          ? customers
          : [];

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {/* Quick Record Grid matching Stitch */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">ثبت سریع تراکنش</h2>
          <button
            type="button"
            onClick={() => setReconcileOpen(true)}
            className="text-[12px] font-medium text-light-primary inline-flex items-center gap-1 hover:underline"
          >
            <Icon name="balance" size={16} />
            <span>تطبیق حساب</span>
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {QUICK_TYPES.map((q) => (
            <button
              key={q.type}
              type="button"
              onClick={() => {
                setActiveType(q.type);
                setEntityId('');
              }}
              className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3 flex flex-col items-center gap-1.5 hover:border-light-primary"
            >
              <Icon name={q.icon} size={22} className={q.tone} />
              <span className="text-[11px] font-medium">{q.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Append-Only Ledger List */}
      <section className="flex flex-col gap-2.5">
        <h2 className="text-[15px] font-semibold">دفتر کل تراکنش‌ها (ثبت برگشت‌ناپذیر)</h2>
        {txList.length === 0 ? (
          <EmptyState icon="receipt_long" title="هنوز تراکنشی ثبت نشده است" />
        ) : (
          <div className="flex flex-col gap-2.5">
            {txList.map((t) => (
              <div
                key={t.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold flex items-center gap-1.5 flex-wrap">
                      <span>{TX_TYPE_LABELS[t.txType] ?? t.txType}</span>
                      {t.isReversed && <StatusBadge tone="error">معکوس‌شده</StatusBadge>}
                      {t.txType === 'REVERSAL' && <StatusBadge tone="warning">اصلاحی</StatusBadge>}
                    </div>
                    <div className="text-[12px] text-light-on-surface-variant">{t.description}</div>
                  </div>
                  <div className="text-left shrink-0">
                    <span
                      className={`text-[15px] font-bold tabular-nums ${
                        t.direction === 'IN'
                          ? 'text-success'
                          : t.direction === 'OUT'
                            ? 'text-light-error'
                            : 'text-light-on-surface dark:text-dark-on-surface'
                      }`}
                    >
                      {t.direction === 'IN' ? '+' : t.direction === 'OUT' ? '-' : ''}
                      {formatToman(t.amount)}
                    </span>
                    <span className="text-[10px] text-light-on-surface-variant block font-mono" dir="ltr">
                      {t.txCode}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-light-on-surface-variant pt-1 border-t border-light-outline-variant/50">
                  <span className="tabular-nums">
                    {isoToJalaliString(t.txDate)}
                    {t.cashAccountName ? ` • ${t.cashAccountName}` : ''}
                    {t.counterCashAccountName ? ` ← ${t.counterCashAccountName}` : ''}
                    {t.entityName ? ` • ${t.entityName}` : ''}
                  </span>
                  {!t.isReversed && t.txType !== 'REVERSAL' && (
                    <button
                      type="button"
                      onClick={() => setReverseTarget(t)}
                      className="text-light-error font-medium hover:underline"
                    >
                      {user.role === 'ADMIN' ? 'صدور سند معکوس' : 'درخواست برگشت'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Create Transaction Modal */}
      <Modal
        open={!!activeType}
        onClose={() => setActiveType(null)}
        title={activeType ? `ثبت ${TX_TYPE_LABELS[activeType]}` : ''}
      >
        {activeType && (
          <form onSubmit={handleCreateTx} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">مبلغ (تومان) *</span>
              <TomanInput value={amount} required onChange={setAmount} />
            </label>
            <JalaliDatePicker label="تاریخ تراکنش" value={txDate} onChange={setTxDate} required />
            {entityList.length > 0 && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">طرف حساب</span>
                <select value={entityId} onChange={(e) => setEntityId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]">
                  <option value="">انتخاب کنید...</option>
                  {entityList.map((e) => (
                    <option key={e.id} value={e.id}>{e.fullName}</option>
                  ))}
                </select>
              </label>
            )}
            {activeType !== 'COLLEAGUE_COMMISSION' && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">{activeType === 'TRANSFER' ? 'حساب مبدا' : 'حساب نقدی/بانکی'}</span>
                <select value={cashAccountId} onChange={(e) => setCashAccountId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]">
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({formatToman(a.currentBalance)})</option>
                  ))}
                </select>
              </label>
            )}
            {activeType === 'TRANSFER' && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">حساب مقصد</span>
                <select value={counterAccountId} onChange={(e) => setCounterAccountId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]">
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">شرح تراکنش *</span>
              <input type="text" required value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
            </label>
            <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold">
              ثبت در دفتر کل
            </button>
          </form>
        )}
      </Modal>

      {/* Reversal Modal */}
      <Modal
        open={!!reverseTarget}
        onClose={() => setReverseTarget(null)}
        title={user.role === 'ADMIN' ? 'صدور سند معکوس (اصلاحی)' : 'درخواست برگشت تراکنش'}
      >
        {reverseTarget && (
          <form onSubmit={handleReverse} className="flex flex-col gap-3">
            <p className="text-[12px] text-light-on-surface-variant">
              سوابق مالی هرگز ویرایش یا حذف نمی‌شوند؛ برای اصلاح تراکنش{' '}
              <strong className="font-mono">{reverseTarget.txCode}</strong> یک سند معکوس ثبت می‌شود.
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">دلیل برگشت تراکنش *</span>
              <input type="text" required value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
            </label>
            <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-light-error text-white text-[13px] font-semibold">
              {user.role === 'ADMIN' ? 'ثبت سند معکوس' : 'ارسال درخواست برای مدیر'}
            </button>
          </form>
        )}
      </Modal>

      {/* Reconcile Modal */}
      <Modal open={reconcileOpen} onClose={() => setReconcileOpen(false)} title="تطبیق حساب با صورت‌حساب بانکی">
        <form onSubmit={handleReconcile} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">انتخاب حساب</span>
            <select value={recAccId} onChange={(e) => setRecAccId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]">
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} — مانده دفتر: {formatToman(a.currentBalance)}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">مانده واقعی طبق صورت‌حساب بانک (تومان)</span>
            <TomanInput value={recStatementBal} onChange={setRecStatementBal} placeholder="خالی = تایید مانده دفتر" />
          </label>
          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold">
            ثبت تطبیق
          </button>
        </form>
      </Modal>
    </div>
  );
}
