import React, { useEffect, useState } from 'react';
import {
  Icon,
  LoadingState,
  EmptyState,
  Banner,
  Modal,
  TomanInput,
} from '../components/UI.tsx';
import { apiRequest, apiPost } from '../lib/api.ts';
import { formatToman } from '../shared/money.ts';
import { isoToJalaliString } from '../shared/jalali.ts';
import type { AuthUser } from '../shared/types.ts';
import type { ScreenRoute } from '../components/AppShell.tsx';

interface CashAccountRow {
  id: number;
  name: string;
  bankName: string | null;
  accountNumber: string | null;
  currentBalance: string;
  reconciledBalance: string | null;
  reconciledAt: string | null;
}

interface CustomerRow {
  id: number;
  fullName: string;
  phone: string;
  receivableBalance: string;
}

interface InvestorRow {
  id: number;
  fullName: string;
  payableBalance: string;
  totalCapital: string;
}

interface ColleagueRow {
  id: number;
  fullName: string;
  netBalance: string;
  totalCashPaid: string;
}

interface BouncedRow {
  id: number;
  checkNumber: string | null;
  issuerName: string | null;
  remainingObligation: string;
  settlementStatus: string;
}

type TabId = 'customers' | 'investors' | 'colleagues' | 'settlements' | 'accounts';

export function AccountsScreen({
  user,
  onNavigate,
}: {
  user: AuthUser;
  onNavigate: (r: ScreenRoute) => void;
}) {
  const [tab, setTab] = useState<TabId>('customers');
  const [accounts, setAccounts] = useState<CashAccountRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [investors, setInvestors] = useState<InvestorRow[]>([]);
  const [colleagues, setColleagues] = useState<ColleagueRow[]>([]);
  const [bounced, setBounced] = useState<BouncedRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [addAccOpen, setAddAccOpen] = useState(false);
  const [accName, setAccName] = useState('');
  const [accBank, setAccBank] = useState('');
  const [accNum, setAccNum] = useState('');
  const [accOpening, setAccOpening] = useState('0');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError(null);
    try {
      const [aRes, cRes, iRes, colRes, bRes] = await Promise.all([
        apiRequest<{ accounts: CashAccountRow[] }>('/api/cash-accounts'),
        apiRequest<{ customers: CustomerRow[] }>('/api/customers'),
        apiRequest<{ investors: InvestorRow[] }>('/api/investors'),
        apiRequest<{ colleagues: ColleagueRow[] }>('/api/colleagues'),
        apiRequest<{ bouncedChecks: BouncedRow[] }>('/api/bounced-checks'),
      ]);
      setAccounts(aRes.accounts);
      setCustomers(cRes.customers);
      setInvestors(iRes.investors);
      setColleagues(colRes.colleagues);
      setBounced(bRes.bouncedChecks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت حساب‌ها و مطالبات.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/cash-accounts', {
        name: accName,
        bankName: accBank || undefined,
        accountNumber: accNum || undefined,
        openingBalance: accOpening || '0',
      });
      setAddAccOpen(false);
      setAccName('');
      setAccBank('');
      setAccNum('');
      setAccOpening('0');
      setNotice('حساب نقدی/بانکی جدید ایجاد شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت حساب.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال محاسبه مطالبات و بدهی‌ها..." />;

  const totalReceivable = customers.reduce((acc, c) => {
    const b = BigInt(c.receivableBalance || '0');
    return acc + (b > 0n ? b : 0n);
  }, 0n);
  const totalPayable =
    investors.reduce((acc, i) => {
      const b = BigInt(i.payableBalance || '0');
      return acc + (b > 0n ? b : 0n);
    }, 0n) +
    colleagues.reduce((acc, c) => {
      const b = BigInt(c.netBalance || '0');
      return acc + (b > 0n ? b : 0n);
    }, 0n);
  const totalCash = accounts.reduce((acc, a) => acc + BigInt(a.currentBalance || '0'), 0n);

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {/* AR / AP Summary Hero */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-light-primary text-light-on-primary rounded-2xl p-4">
          <span className="text-[12px] text-light-on-primary-container block">موجودی کل صندوق و بانک</span>
          <span className="text-[20px] font-bold tabular-nums">{formatToman(totalCash)}</span>
          <span className="text-[11px] text-light-on-primary-container block">تومان</span>
        </div>
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-2xl p-4">
          <span className="text-[12px] text-light-on-surface-variant block">مطالبات از مشتریان (AR)</span>
          <span className="text-[20px] font-bold text-success tabular-nums">{formatToman(totalReceivable)}</span>
          <span className="text-[11px] text-light-on-surface-variant block">تومان</span>
        </div>
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-2xl p-4">
          <span className="text-[12px] text-light-on-surface-variant block">بدهی به سرمایه‌گذار/همکار (AP)</span>
          <span className="text-[20px] font-bold text-light-error tabular-nums">{formatToman(totalPayable)}</span>
          <span className="text-[11px] text-light-on-surface-variant block">تومان</span>
        </div>
      </section>

      <button
        type="button"
        onClick={() => onNavigate('transactions')}
        className="w-full py-3 px-4 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary/30 text-light-primary dark:text-dark-primary text-[13px] font-semibold flex items-center justify-between hover:bg-info-container/40"
      >
        <span className="inline-flex items-center gap-2">
          <Icon name="receipt_long" size={20} />
          <span>ورود به دفتر تراکنش‌های مالی و تطبیق حساب</span>
        </span>
        <Icon name="chevron_left" size={20} />
      </button>

      {/* Tabs */}
      <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant">
        {(
          [
            ['customers', 'مشتریان'],
            ['investors', 'سرمایه‌گذار'],
            ['colleagues', 'همکاران'],
            ['settlements', 'تسویه‌ها'],
            ['accounts', 'حساب‌ها'],
          ] as [TabId, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-2 px-1 rounded-lg text-[11px] font-medium ${
              tab === id ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'customers' && (
        <section className="flex flex-col gap-2.5">
          {customers.length === 0 ? (
            <EmptyState icon="people" title="مشتری ثبت نشده است" />
          ) : (
            customers.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onNavigate('customers')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center justify-between text-right"
              >
                <div>
                  <div className="font-semibold text-[14px]">{c.fullName}</div>
                  <div className="text-[12px] text-light-on-surface-variant">{c.phone}</div>
                </div>
                <span className="font-bold text-success tabular-nums">{formatToman(c.receivableBalance)}</span>
              </button>
            ))
          )}
        </section>
      )}

      {tab === 'investors' && (
        <section className="flex flex-col gap-2.5">
          {investors.length === 0 ? (
            <EmptyState icon="group" title="سرمایه‌گذاری ثبت نشده است" />
          ) : (
            investors.map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => onNavigate('investors')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center justify-between text-right"
              >
                <div>
                  <div className="font-semibold text-[14px]">{i.fullName}</div>
                  <div className="text-[12px] text-light-on-surface-variant tabular-nums">
                    سرمایه: {formatToman(i.totalCapital)}
                  </div>
                </div>
                <span className="font-bold text-light-error tabular-nums">{formatToman(i.payableBalance)}</span>
              </button>
            ))
          )}
        </section>
      )}

      {tab === 'colleagues' && (
        <section className="flex flex-col gap-2.5">
          {colleagues.length === 0 ? (
            <EmptyState icon="handshake" title="همکاری ثبت نشده است" />
          ) : (
            colleagues.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onNavigate('colleagues')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center justify-between text-right"
              >
                <div>
                  <div className="font-semibold text-[14px]">{c.fullName}</div>
                  <div className="text-[12px] text-light-on-surface-variant tabular-nums">
                    پرداخت نقدی: {formatToman(c.totalCashPaid)}
                  </div>
                </div>
                <span className="font-bold tabular-nums">{formatToman(c.netBalance)}</span>
              </button>
            ))
          )}
        </section>
      )}

      {tab === 'settlements' && (
        <section className="flex flex-col gap-2.5">
          {bounced.filter((b) => b.settlementStatus !== 'SETTLED').length === 0 ? (
            <EmptyState icon="verified" title="تعهد تسویه‌نشده‌ای وجود ندارد" />
          ) : (
            bounced
              .filter((b) => b.settlementStatus !== 'SETTLED')
              .map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onNavigate('collection-bounced')}
                  className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center justify-between text-right"
                >
                  <div>
                    <div className="font-semibold text-[14px]">چک برگشتی #{b.checkNumber}</div>
                    <div className="text-[12px] text-light-on-surface-variant">{b.issuerName}</div>
                  </div>
                  <span className="font-bold text-light-error tabular-nums">{formatToman(b.remainingObligation)}</span>
                </button>
              ))
          )}
        </section>
      )}

      {tab === 'accounts' && (
        <section className="flex flex-col gap-3">
          {user.role === 'ADMIN' && (
            <button
              type="button"
              onClick={() => setAddAccOpen(true)}
              className="self-start px-3.5 py-2 rounded-xl bg-light-primary text-light-on-primary text-[12px] font-semibold inline-flex items-center gap-1"
            >
              <Icon name="add" size={18} />
              <span>افزودن حساب بانکی / صندوق</span>
            </button>
          )}
          {accounts.map((a) => (
            <div
              key={a.id}
              className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex items-center justify-between gap-3"
            >
              <div>
                <div className="font-semibold text-[14px]">{a.name}</div>
                <div className="text-[12px] text-light-on-surface-variant">
                  {a.bankName || 'صندوق نقدی'} {a.accountNumber ? `• ${a.accountNumber}` : ''}
                </div>
                {a.reconciledAt && (
                  <div className="text-[11px] text-success tabular-nums mt-0.5">
                    آخرین تطبیق: {isoToJalaliString(a.reconciledAt)}
                  </div>
                )}
              </div>
              <div className="text-left">
                <span className="text-[15px] font-bold tabular-nums">{formatToman(a.currentBalance)}</span>
                <span className="text-[11px] text-light-on-surface-variant block">تومان</span>
              </div>
            </div>
          ))}
        </section>
      )}

      <Modal open={addAccOpen} onClose={() => setAddAccOpen(false)} title="افزودن حساب نقدی یا بانکی">
        <form onSubmit={handleAddAccount} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام حساب *</span>
            <input type="text" required value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="مثال: حساب جاری بانک ملت" className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام بانک</span>
            <input type="text" value={accBank} onChange={(e) => setAccBank(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">شماره حساب / کارت</span>
            <input type="text" dir="ltr" value={accNum} onChange={(e) => setAccNum(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">موجودی افتتاحیه (تومان)</span>
            <TomanInput value={accOpening} onChange={setAccOpening} />
          </label>
          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold">
            ذخیره حساب
          </button>
        </form>
      </Modal>
    </div>
  );
}
