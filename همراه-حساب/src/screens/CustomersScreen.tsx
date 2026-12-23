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
import { apiRequest, apiPost, apiPatch, apiDelete } from '../lib/api.ts';
import { formatToman } from '../shared/money.ts';
import { isoToJalaliString, todayIso, toPersianDigits } from '../shared/jalali.ts';
import { CHECK_STATUS_LABELS, TX_TYPE_LABELS, type AuthUser, type CheckStatus, type TxType } from '../shared/types.ts';

interface CustomerRow {
  id: number;
  fullName: string;
  phone: string;
  nationalId: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  totalObligations: string;
  totalPayments: string;
  receivableBalance: string;
  checksCount: number;
  activeChecksCount: number;
  contractsCount: number;
  relatedChecks: { id: number; checkNumber: string; bankName: string; amount: string; maturityDate: string; status: CheckStatus }[];
  relatedContracts: { id: number; contractNumber: string; productDescription: string; saleAmount: string; status: string }[];
  statement: { id: number; txType: TxType; amount: string; direction: string; txDate: string; description: string }[];
}

interface CashAccountRow {
  id: number;
  name: string;
}

export function CustomersScreen({
  user,
  onOpenCheck,
}: {
  user: AuthUser;
  onOpenCheck: (checkId: number) => void;
}) {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [accounts, setAccounts] = useState<CashAccountRow[]>([]);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [subTab, setSubTab] = useState<'statement' | 'checks' | 'contracts'>('statement');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const [payCustomer, setPayCustomer] = useState<CustomerRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso());
  const [payAccountId, setPayAccountId] = useState('');
  const [payDesc, setPayDesc] = useState('');

  const load = async () => {
    setError(null);
    try {
      const [cRes, aRes] = await Promise.all([
        apiRequest<{ customers: CustomerRow[] }>('/api/customers'),
        apiRequest<{ accounts: CashAccountRow[] }>('/api/cash-accounts'),
      ]);
      setCustomers(cRes.customers);
      setAccounts(aRes.accounts);
      if (!payAccountId && aRes.accounts[0]) setPayAccountId(String(aRes.accounts[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت مشتریان.');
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
    setNationalId('');
    setAddress('');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (c: CustomerRow) => {
    setEditing(c);
    setFullName(c.fullName);
    setPhone(c.phone);
    setNationalId(c.nationalId ?? '');
    setAddress(c.address ?? '');
    setNotes(c.notes ?? '');
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        await apiPatch(`/api/customers/${editing.id}`, { fullName, phone, nationalId, address, notes });
        setNotice('مشخصات مشتری به‌روزرسانی شد.');
      } else {
        await apiPost('/api/customers', { fullName, phone, nationalId, address, notes });
        setNotice('مشتری جدید با موفقیت ثبت شد.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره مشتری.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivate = async (c: CustomerRow) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiDelete<{ requiresApproval?: boolean }>(`/api/customers/${c.id}`, {
        reason: 'درخواست غیرفعال‌سازی مشتری از فهرست مشتریان',
      });
      setNotice(
        res.requiresApproval
          ? 'درخواست غیرفعال‌سازی مشتری برای مدیر ارسال شد.'
          : 'مشتری با موفقیت غیرفعال شد.',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در غیرفعال‌سازی مشتری.');
    } finally {
      setBusy(false);
    }
  };

  const handlePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCustomer || !payAmount) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/transactions', {
        txType: 'CUSTOMER_PAYMENT',
        amount: payAmount,
        txDate: payDate,
        cashAccountId: payAccountId ? Number(payAccountId) : null,
        entityType: 'CUSTOMER',
        entityId: payCustomer.id,
        description: payDesc.trim() || `دریافت وجه از مشتری ${payCustomer.fullName}`,
        idempotencyKey: `custpay-${payCustomer.id}-${Date.now()}`,
      });
      setPayCustomer(null);
      setPayAmount('');
      setPayDesc('');
      setNotice('دریافت وجه از مشتری با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت دریافت وجه.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال دریافت فهرست مشتریان..." />;

  const filtered = customers.filter(
    (c) =>
      c.fullName.includes(search.trim()) ||
      c.phone.includes(search.trim()) ||
      (c.nationalId ?? '').includes(search.trim()),
  );

  return (
    <div className="flex flex-col gap-4">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Icon name="search" size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجوی نام، موبایل یا کد ملی..."
            className="w-full pr-9 pl-3 py-2.5 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-[13px]"
          />
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="px-3.5 py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold shrink-0 inline-flex items-center gap-1"
        >
          <Icon name="person_add" size={18} />
          <span>مشتری جدید</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon="people" title="مشتری یافت نشد" description="برای شروع اولین مشتری را ثبت کنید." />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((c) => {
            const expanded = expandedId === c.id;
            const bal = BigInt(c.receivableBalance || '0');
            return (
              <div
                key={c.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedId(expanded ? null : c.id);
                      setSubTab('statement');
                    }}
                    className="text-right flex-1 min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[15px] font-semibold truncate">{c.fullName}</span>
                      {!c.isActive && <StatusBadge tone="neutral">غیرفعال</StatusBadge>}
                      <Icon name={expanded ? 'expand_less' : 'expand_more'} size={18} />
                    </div>
                    <div className="text-[12px] text-light-on-surface-variant tabular-nums">
                      {c.phone} • {toPersianDigits(c.checksCount)} چک • {toPersianDigits(c.contractsCount)} قرارداد
                    </div>
                  </button>
                  <div className="text-left shrink-0">
                    <span className="text-[11px] text-light-on-surface-variant block">مانده حساب</span>
                    <span className={`text-[14px] font-bold tabular-nums ${bal > 0n ? 'text-warning' : 'text-success'}`}>
                      {formatToman(bal)}
                    </span>
                  </div>
                </div>

                {expanded && (
                  <div className="pt-3 border-t border-light-outline-variant flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPayCustomer(c)}
                        className="px-3 py-1.5 rounded-lg bg-success text-white text-[12px] font-medium"
                      >
                        ثبت دریافت وجه
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        className="px-3 py-1.5 rounded-lg border border-light-outline-variant text-[12px] font-medium"
                      >
                        ویرایش
                      </button>
                      {c.isActive && (
                        <button
                          type="button"
                          onClick={() => handleDeactivate(c)}
                          className="px-3 py-1.5 rounded-lg border border-light-error text-light-error text-[12px] font-medium"
                        >
                          {user.role === 'ADMIN' ? 'غیرفعال‌سازی' : 'درخواست غیرفعال‌سازی'}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container">
                      {(
                        [
                          ['statement', 'صورت‌حساب'],
                          ['checks', 'چک‌ها'],
                          ['contracts', 'قراردادها'],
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

                    {subTab === 'statement' && (
                      <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
                        {c.statement.length === 0 ? (
                          <span className="text-[12px] text-light-on-surface-variant">تراکنشی ثبت نشده است.</span>
                        ) : (
                          c.statement.map((t) => (
                            <div key={t.id} className="flex items-center justify-between text-[12px] py-1.5 border-b border-light-outline-variant/40 last:border-0">
                              <div>
                                <div className="font-medium">{t.description}</div>
                                <div className="text-[11px] text-light-on-surface-variant tabular-nums">
                                  {isoToJalaliString(t.txDate)} • {TX_TYPE_LABELS[t.txType] ?? t.txType}
                                </div>
                              </div>
                              <span className={`font-semibold tabular-nums ${t.direction === 'IN' ? 'text-success' : ''}`}>
                                {formatToman(t.amount)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {subTab === 'checks' && (
                      <div className="flex flex-col gap-1.5">
                        {c.relatedChecks.length === 0 ? (
                          <span className="text-[12px] text-light-on-surface-variant">چکی ثبت نشده است.</span>
                        ) : (
                          c.relatedChecks.map((ch) => (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => onOpenCheck(ch.id)}
                              className="flex items-center justify-between text-[12px] p-2 rounded-lg bg-light-surface-container-low text-right hover:bg-light-surface-container"
                            >
                              <span>
                                #{toPersianDigits(ch.checkNumber)} • {ch.bankName} • {isoToJalaliString(ch.maturityDate)}
                              </span>
                              <span className="font-semibold tabular-nums">
                                {formatToman(ch.amount)} ({CHECK_STATUS_LABELS[ch.status]})
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}

                    {subTab === 'contracts' && (
                      <div className="flex flex-col gap-1.5">
                        {c.relatedContracts.length === 0 ? (
                          <span className="text-[12px] text-light-on-surface-variant">قراردادی ثبت نشده است.</span>
                        ) : (
                          c.relatedContracts.map((ct) => (
                            <div key={ct.id} className="flex items-center justify-between text-[12px] p-2 rounded-lg bg-light-surface-container-low">
                              <span>#{ct.contractNumber} — {ct.productDescription}</span>
                              <span className="font-semibold tabular-nums">{formatToman(ct.saleAmount)}</span>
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

      {/* Add/Edit Customer Modal */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'ویرایش مشتری' : 'ثبت مشتری جدید'}>
        <form onSubmit={handleSave} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام و نام خانوادگی *</span>
            <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">شماره تماس *</span>
            <input type="tel" required dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">کد ملی (اختیاری)</span>
            <input type="text" dir="ltr" value={nationalId} onChange={(e) => setNationalId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نشانی</span>
            <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">یادداشت</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold">
            ذخیره مشتری
          </button>
        </form>
      </Modal>

      {/* Customer Payment Modal */}
      <Modal open={!!payCustomer} onClose={() => setPayCustomer(null)} title={`دریافت وجه از ${payCustomer?.fullName ?? ''}`}>
        <form onSubmit={handlePayment} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">مبلغ دریافتی (تومان) *</span>
            <TomanInput value={payAmount} onChange={setPayAmount} required />
          </label>
          <JalaliDatePicker label="تاریخ دریافت" value={payDate} onChange={setPayDate} required />
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">واریز به حساب</span>
            <select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-light-outline-variant text-[13px]">
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">توضیحات</span>
            <input type="text" value={payDesc} onChange={(e) => setPayDesc(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-success text-white text-[13px] font-semibold">
            ثبت دریافت وجه
          </button>
        </form>
      </Modal>
    </div>
  );
}
