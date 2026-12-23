import React, { useEffect, useState } from 'react';
import {
  Icon,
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
import { CHECK_STATUS_LABELS, TX_TYPE_LABELS, type CheckStatus, type TxType } from '../shared/types.ts';

interface ColleagueRow {
  id: number;
  fullName: string;
  companyName: string | null;
  phone: string;
  defaultCommissionRateBps: number;
  notes: string | null;
  totalChecksFaceValue: string;
  totalCashPaid: string;
  totalCommissions: string;
  netBalance: string;
  checksCount: number;
  relatedChecks: { id: number; checkNumber: string; bankName: string; amount: string; maturityDate: string; status: CheckStatus }[];
  statement: { id: number; txType: TxType; amount: string; direction: string; txDate: string; description: string }[];
}

interface CashAccountRow {
  id: number;
  name: string;
}

export function ColleaguesScreen({
  onOpenCheck,
}: {
  onOpenCheck: (checkId: number) => void;
}) {
  const [colleagues, setColleagues] = useState<ColleagueRow[]>([]);
  const [accounts, setAccounts] = useState<CashAccountRow[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [subTab, setSubTab] = useState<'statement' | 'checks' | 'cash' | 'commission'>('statement');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ColleagueRow | null>(null);
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [commRate, setCommRate] = useState('0');
  const [notes, setNotes] = useState('');

  const [txTarget, setTxTarget] = useState<ColleagueRow | null>(null);
  const [txType, setTxType] = useState<'COLLEAGUE_PAYMENT' | 'COLLEAGUE_COMMISSION'>('COLLEAGUE_PAYMENT');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(todayIso());
  const [txAccountId, setTxAccountId] = useState('');
  const [txDesc, setTxDesc] = useState('');

  const load = async () => {
    setError(null);
    try {
      const [colRes, aRes] = await Promise.all([
        apiRequest<{ colleagues: ColleagueRow[] }>('/api/colleagues'),
        apiRequest<{ accounts: CashAccountRow[] }>('/api/cash-accounts'),
      ]);
      setColleagues(colRes.colleagues);
      setAccounts(aRes.accounts);
      if (!txAccountId && aRes.accounts[0]) setTxAccountId(String(aRes.accounts[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت فهرست همکاران.');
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
    setCompanyName('');
    setPhone('');
    setCommRate('0');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (col: ColleagueRow) => {
    setEditing(col);
    setFullName(col.fullName);
    setCompanyName(col.companyName ?? '');
    setPhone(col.phone);
    setCommRate((col.defaultCommissionRateBps / 100).toString());
    setNotes(col.notes ?? '');
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const bps = Math.round(Number(commRate.replace(/[^\d.]/g, '') || '0') * 100);
    try {
      if (editing) {
        await apiPatch(`/api/colleagues/${editing.id}`, {
          fullName,
          companyName: companyName || null,
          phone,
          defaultCommissionRateBps: Math.max(0, Math.min(5000, bps)),
          notes: notes || null,
        });
        setNotice('مشخصات همکار به‌روزرسانی شد.');
      } else {
        await apiPost('/api/colleagues', {
          fullName,
          companyName: companyName || null,
          phone,
          defaultCommissionRateBps: Math.max(0, Math.min(5000, bps)),
          notes: notes || null,
        });
        setNotice('همکار تجاری جدید ثبت شد.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره همکار.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txTarget || !txAmount) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/transactions', {
        txType,
        amount: txAmount,
        txDate,
        cashAccountId: txType === 'COLLEAGUE_PAYMENT' && txAccountId ? Number(txAccountId) : null,
        entityType: 'COLLEAGUE',
        entityId: txTarget.id,
        description: txDesc.trim() || TX_TYPE_LABELS[txType],
        idempotencyKey: `coltx-${txTarget.id}-${Date.now()}`,
      });
      setTxTarget(null);
      setTxAmount('');
      setTxDesc('');
      setNotice('سند همکار با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تراکنش همکار.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال دریافت حساب همکاران..." />;

  return (
    <div className="flex flex-col gap-4">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-light-on-surface-variant">
          ارزش اسمی چک‌های دریافتی، پرداخت نقدی و کمیسیون‌های توافقی همکاران کاملاً تفکیک می‌شوند.
        </p>
        <button
          type="button"
          onClick={openAdd}
          className="px-3.5 py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold shrink-0 inline-flex items-center gap-1"
        >
          <Icon name="person_add" size={18} />
          <span>همکار جدید</span>
        </button>
      </div>

      {colleagues.length === 0 ? (
        <EmptyState icon="handshake" title="هنوز همکاری ثبت نشده است" />
      ) : (
        <div className="flex flex-col gap-3">
          {colleagues.map((col) => {
            const expanded = expandedId === col.id;
            const cashRows = col.statement.filter((t) => t.txType === 'COLLEAGUE_PAYMENT');
            const commRows = col.statement.filter((t) => t.txType === 'COLLEAGUE_COMMISSION');
            return (
              <div
                key={col.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedId(expanded ? null : col.id);
                      setSubTab('statement');
                    }}
                    className="text-right flex-1 min-w-0"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[15px]">
                      <span>{col.fullName}</span>
                      {col.companyName && <span className="text-[12px] text-light-on-surface-variant">({col.companyName})</span>}
                      <Icon name={expanded ? 'expand_less' : 'expand_more'} size={18} />
                    </div>
                    <div className="text-[12px] text-light-on-surface-variant tabular-nums">
                      {col.phone} • {toPersianDigits(col.checksCount)} چک • کمیسیون پیش‌فرض:{' '}
                      {toPersianDigits((col.defaultCommissionRateBps / 100).toFixed(2))}٪
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(col)}
                    className="p-2 rounded-lg hover:bg-light-surface-container-low text-light-on-surface-variant"
                    aria-label="ویرایش همکار"
                  >
                    <Icon name="edit" size={18} />
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px] pt-2 border-t border-light-outline-variant/60">
                  <div>
                    <span className="text-light-on-surface-variant block">ارزش اسمی چک‌ها</span>
                    <span className="font-semibold tabular-nums">{formatToman(col.totalChecksFaceValue)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">پرداخت نقدی</span>
                    <span className="font-semibold text-light-error tabular-nums">{formatToman(col.totalCashPaid)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">کمیسیون توافقی</span>
                    <span className="font-semibold text-warning tabular-nums">{formatToman(col.totalCommissions)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">مانده خالص</span>
                    <span className="font-bold text-light-primary dark:text-dark-primary tabular-nums">
                      {formatToman(col.netBalance)}
                    </span>
                  </div>
                </div>

                {expanded && (
                  <div className="pt-3 border-t border-light-outline-variant flex flex-col gap-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTxTarget(col);
                          setTxType('COLLEAGUE_PAYMENT');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-light-primary text-light-on-primary text-[12px] font-medium"
                      >
                        ثبت پرداخت نقدی
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTxTarget(col);
                          setTxType('COLLEAGUE_COMMISSION');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-warning text-warning text-[12px] font-medium"
                      >
                        ثبت کمیسیون توافقی
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container">
                      {(
                        [
                          ['statement', 'صورت‌حساب'],
                          ['checks', 'چک‌ها'],
                          ['cash', 'نقدی'],
                          ['commission', 'کمیسیون'],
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
                      <div className="flex flex-col gap-1.5">
                        {col.relatedChecks.length === 0 ? (
                          <span className="text-[12px] text-light-on-surface-variant">چکی ثبت نشده است.</span>
                        ) : (
                          col.relatedChecks.map((ch) => (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => onOpenCheck(ch.id)}
                              className="flex items-center justify-between text-[12px] p-2 rounded-lg bg-light-surface-container-low text-right"
                            >
                              <span>#{toPersianDigits(ch.checkNumber)} • {ch.bankName}</span>
                              <span className="font-semibold tabular-nums">
                                {formatToman(ch.amount)} ({CHECK_STATUS_LABELS[ch.status]})
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
                        {(subTab === 'cash' ? cashRows : subTab === 'commission' ? commRows : col.statement).length === 0 ? (
                          <span className="text-[12px] text-light-on-surface-variant">موردی یافت نشد.</span>
                        ) : (
                          (subTab === 'cash' ? cashRows : subTab === 'commission' ? commRows : col.statement).map((t) => (
                            <div key={t.id} className="flex items-center justify-between text-[12px] py-1.5 border-b border-light-outline-variant/40 last:border-0">
                              <div>
                                <div className="font-medium">{t.description}</div>
                                <div className="text-[11px] text-light-on-surface-variant tabular-nums">
                                  {isoToJalaliString(t.txDate)} • {TX_TYPE_LABELS[t.txType] ?? t.txType}
                                </div>
                              </div>
                              <span className="font-semibold tabular-nums">{formatToman(t.amount)}</span>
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

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'ویرایش همکار' : 'ثبت همکار تجاری'}>
        <form onSubmit={handleSave} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام همکار *</span>
            <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام شرکت / فروشگاه</span>
            <input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">شماره تماس *</span>
            <input type="tel" required dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">درصد کمیسیون پیش‌فرض</span>
            <input type="number" step="0.1" min="0" max="50" dir="ltr" value={commRate} onChange={(e) => setCommRate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px] font-mono" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">توضیحات</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold">
            ذخیره همکار
          </button>
        </form>
      </Modal>

      <Modal open={!!txTarget} onClose={() => setTxTarget(null)} title={TX_TYPE_LABELS[txType]}>
        <form onSubmit={handleRecordTx} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">مبلغ (تومان) *</span>
            <TomanInput value={txAmount} onChange={setTxAmount} required />
          </label>
          <JalaliDatePicker label="تاریخ" value={txDate} onChange={setTxDate} required />
          {txType === 'COLLEAGUE_PAYMENT' && (
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">برداشت از حساب</span>
              <select value={txAccountId} onChange={(e) => setTxAccountId(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-light-outline-variant text-[13px]">
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">توضیحات</span>
            <input type="text" value={txDesc} onChange={(e) => setTxDesc(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]" />
          </label>
          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold">
            ثبت سند
          </button>
        </form>
      </Modal>
    </div>
  );
}
