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
import { CHECK_STATUS_LABELS, type AuthUser, type CheckStatus, type RecoursePolicy } from '../shared/types.ts';

interface CheckRow {
  id: number;
  checkNumber: string;
  bankName: string;
  issuerName: string;
  amount: string;
  maturityDate: string;
  status: CheckStatus;
  isDueSoon: boolean;
  isOverdue: boolean;
}

interface BouncedRow {
  id: number;
  checkId: number;
  checkNumber: string | null;
  bankName: string | null;
  issuerName: string | null;
  faceAmount: string;
  investorName: string | null;
  bounceDate: string;
  bounceReason: string;
  recoursePolicy: RecoursePolicy;
  expectedReimbursement: string;
  paidTotal: string;
  remainingObligation: string;
  physicalCheckStatus: string;
  settlementStatus: string;
  repayments: {
    id: number;
    amount: string;
    repaymentDate: string;
    description: string | null;
  }[];
}

interface CashAccountRow {
  id: number;
  name: string;
}

type TabId = 'bounced' | 'due_soon' | 'overdue' | 'collected';

const PHYSICAL_STATUS_LABELS: Record<string, string> = {
  AT_BANK: 'نزد بانک',
  WITH_INVESTOR: 'نزد سرمایه‌گذار',
  WITH_OWNER: 'نزد صاحب کسب‌وکار',
  RETURNED_TO_ISSUER: 'عودت به صادرکننده',
};

export function CollectionBouncedScreen({
  user,
  initialTab = 'bounced',
  onOpenCheck,
}: {
  user: AuthUser;
  initialTab?: TabId;
  onOpenCheck: (checkId: number) => void;
}) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const [checks, setChecks] = useState<CheckRow[]>([]);
  const [bouncedList, setBouncedList] = useState<BouncedRow[]>([]);
  const [accounts, setAccounts] = useState<CashAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Register bounced modal
  const [bounceOpen, setBounceOpen] = useState(false);
  const [bounceCheckId, setBounceCheckId] = useState('');
  const [bounceDate, setBounceDate] = useState(todayIso());
  const [bounceReason, setBounceReason] = useState('کسری موجودی');
  const [recoursePolicy, setRecoursePolicy] = useState<RecoursePolicy>('OWNER_RECOURSE');
  const [expectedReimb, setExpectedReimb] = useState('');
  const [physicalStatus, setPhysicalStatus] = useState('WITH_OWNER');

  // Repayment modal
  const [repayTarget, setRepayTarget] = useState<BouncedRow | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayDate, setRepayDate] = useState(todayIso());
  const [repayAccountId, setRepayAccountId] = useState('');
  const [repayDesc, setRepayDesc] = useState('');

  // Policy change modal
  const [policyTarget, setPolicyTarget] = useState<BouncedRow | null>(null);
  const [newPolicy, setNewPolicy] = useState<RecoursePolicy>('OWNER_RECOURSE');
  const [newExpected, setNewExpected] = useState('');
  const [policyReason, setPolicyReason] = useState('');

  const load = async () => {
    setError(null);
    try {
      const [cRes, bRes, aRes] = await Promise.all([
        apiRequest<{ checks: CheckRow[] }>('/api/checks'),
        apiRequest<{ bouncedChecks: BouncedRow[] }>('/api/bounced-checks'),
        apiRequest<{ accounts: CashAccountRow[] }>('/api/cash-accounts'),
      ]);
      setChecks(cRes.checks);
      setBouncedList(bRes.bouncedChecks);
      setAccounts(aRes.accounts);
      if (!repayAccountId && aRes.accounts[0]) setRepayAccountId(String(aRes.accounts[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت اطلاعات وصول و برگشتی.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCollect = async (id: number) => {
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/api/checks/${id}/collect`, { collectedDate: todayIso() });
      setNotice('وصول چک با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت وصول.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterBounce = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bounceCheckId) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/api/checks/${bounceCheckId}/bounce`, {
        bounceDate,
        bounceReason,
        recoursePolicy,
        expectedReimbursement: expectedReimb || undefined,
        physicalCheckStatus: physicalStatus,
      });
      setBounceOpen(false);
      setNotice('برگشت چک و سیاست پیگیری با موفقیت ثبت شد.');
      setTab('bounced');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت برگشت چک.');
    } finally {
      setBusy(false);
    }
  };

  const handleRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget || !repayAmount) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/api/bounced-checks/${repayTarget.id}/repayments`, {
        amount: repayAmount,
        repaymentDate: repayDate,
        cashAccountId: repayAccountId ? Number(repayAccountId) : null,
        description: repayDesc.trim() || undefined,
        idempotencyKey: `repay-${repayTarget.id}-${Date.now()}`,
      });
      setRepayTarget(null);
      setRepayAmount('');
      setRepayDesc('');
      setNotice('بازپرداخت چک برگشتی با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت بازپرداخت.');
    } finally {
      setBusy(false);
    }
  };

  const handlePolicySave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiPatch<{ requiresApproval?: boolean }>(
        `/api/bounced-checks/${policyTarget.id}`,
        {
          recoursePolicy: newPolicy,
          expectedReimbursement: newExpected || '0',
          reason: policyReason.trim() || 'تغییر سیاست بازپرداخت',
        },
      );
      setPolicyTarget(null);
      setPolicyReason('');
      setNotice(
        res.requiresApproval
          ? 'درخواست تغییر سیاست پیگیری جهت تایید مدیر ثبت شد.'
          : 'سیاست پیگیری چک برگشتی با موفقیت به‌روزرسانی شد.',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر سیاست.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال بارگذاری وضعیت وصول و برگشتی..." />;

  const bounceableChecks = checks.filter(
    (c) => !['BOUNCED', 'COLLECTED', 'SETTLED', 'RETURNED'].includes(c.status),
  );
  const dueSoonChecks = checks.filter((c) => c.isDueSoon && c.status !== 'BOUNCED');
  const overdueChecks = checks.filter((c) => c.isOverdue && c.status !== 'BOUNCED');
  const collectedChecks = checks.filter((c) => c.status === 'COLLECTED' || c.status === 'SETTLED');

  const totalRemainingObligation = bouncedList.reduce(
    (acc, b) => acc + BigInt(b.remainingObligation || '0'),
    0n,
  );

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {/* Summary & Action */}
      <section className="bg-light-error-container/50 border border-light-error/25 rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-[12px] text-light-on-error-container">مانده تعهد بازپرداخت برگشتی‌ها</span>
          <span className="text-[22px] font-bold text-light-error tabular-nums">
            {formatToman(totalRemainingObligation)} <span className="text-[13px] font-normal">تومان</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            if (bounceableChecks[0]) {
              setBounceCheckId(String(bounceableChecks[0].id));
              setExpectedReimb(bounceableChecks[0].amount);
            }
            setBounceOpen(true);
          }}
          disabled={bounceableChecks.length === 0}
          className="px-3.5 py-2.5 rounded-xl bg-light-error text-white text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <Icon name="report" size={18} />
          <span>ثبت چک برگشتی</span>
        </button>
      </section>

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant">
        {(
          [
            ['bounced', `برگشتی (${toPersianDigits(bouncedList.length)})`],
            ['due_soon', `نزدیک (${toPersianDigits(dueSoonChecks.length)})`],
            ['overdue', `معوق (${toPersianDigits(overdueChecks.length)})`],
            ['collected', `وصول (${toPersianDigits(collectedChecks.length)})`],
          ] as [TabId, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-2 px-1 rounded-lg text-[11px] sm:text-[12px] font-medium transition-colors ${
              tab === id
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant hover:text-light-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Bounced Checks List */}
      {tab === 'bounced' && (
        <section className="flex flex-col gap-3">
          {bouncedList.length === 0 ? (
            <EmptyState icon="verified" title="هیچ چک برگشتی ثبت نشده است" />
          ) : (
            bouncedList.map((b) => (
              <div
                key={b.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenCheck(b.checkId)}
                      className="text-[15px] font-semibold text-light-primary dark:text-dark-primary hover:underline"
                    >
                      چک #{toPersianDigits(b.checkNumber ?? String(b.checkId))} — {b.issuerName}
                    </button>
                    <div className="text-[12px] text-light-on-surface-variant mt-0.5 tabular-nums">
                      تاریخ برگشت: {isoToJalaliString(b.bounceDate)} • علت: {b.bounceReason}
                    </div>
                  </div>
                  <StatusBadge tone={b.settlementStatus === 'SETTLED' ? 'success' : 'error'}>
                    {b.settlementStatus === 'SETTLED'
                      ? 'تسویه‌شده'
                      : b.recoursePolicy === 'INVESTOR_COLLECTS'
                        ? 'پیگیری سرمایه‌گذار'
                        : 'بازپرداخت با ما'}
                  </StatusBadge>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[12px] bg-light-surface-container-low dark:bg-dark-surface-container rounded-lg p-2.5">
                  <div>
                    <span className="text-light-on-surface-variant block">تعهد بازپرداخت</span>
                    <span className="font-semibold tabular-nums">{formatToman(b.expectedReimbursement)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">پرداخت‌شده</span>
                    <span className="font-semibold text-success tabular-nums">{formatToman(b.paidTotal)}</span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">مانده تعهد</span>
                    <span className="font-semibold text-light-error tabular-nums">{formatToman(b.remainingObligation)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-light-on-surface-variant">
                  <span>وضعیت فیزیکی: {PHYSICAL_STATUS_LABELS[b.physicalCheckStatus] ?? b.physicalCheckStatus}</span>
                  {b.investorName && <span>سرمایه‌گذار: {b.investorName}</span>}
                </div>

                {b.repayments.length > 0 && (
                  <div className="border-t border-light-outline-variant pt-2 flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-light-on-surface-variant">سوابق بازپرداخت:</span>
                    {b.repayments.map((r) => (
                      <div key={r.id} className="flex items-center justify-between text-[12px] tabular-nums">
                        <span>{isoToJalaliString(r.repaymentDate)} {r.description ? `• ${r.description}` : ''}</span>
                        <span className="font-semibold text-success">{formatToman(r.amount)} تومان</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setRepayTarget(b);
                      setRepayAmount(b.remainingObligation !== '0' ? b.remainingObligation : '');
                    }}
                    className="flex-1 py-2 rounded-lg bg-light-primary text-light-on-primary text-[12px] font-medium"
                  >
                    ثبت بازپرداخت جزئی/کامل
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPolicyTarget(b);
                      setNewPolicy(b.recoursePolicy);
                      setNewExpected(b.expectedReimbursement);
                    }}
                    className="px-3 py-2 rounded-lg border border-light-outline-variant text-[12px] font-medium hover:bg-light-surface-container-low"
                  >
                    {user.role === 'ADMIN' ? 'تغییر سیاست' : 'درخواست تغییر'}
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* Due Soon / Overdue / Collected Lists */}
      {tab !== 'bounced' && (
        <section className="flex flex-col gap-2.5">
          {(tab === 'due_soon' ? dueSoonChecks : tab === 'overdue' ? overdueChecks : collectedChecks).length === 0 ? (
            <EmptyState icon="fact_check" title="موردی در این بخش وجود ندارد" />
          ) : (
            (tab === 'due_soon' ? dueSoonChecks : tab === 'overdue' ? overdueChecks : collectedChecks).map((c) => (
              <div
                key={c.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenCheck(c.id)}
                    className="font-semibold text-[14px] text-light-primary dark:text-dark-primary hover:underline truncate block"
                  >
                    {c.issuerName} • #{toPersianDigits(c.checkNumber)}
                  </button>
                  <div className="text-[12px] text-light-on-surface-variant tabular-nums">
                    {c.bankName} • سررسید {isoToJalaliString(c.maturityDate)} • {CHECK_STATUS_LABELS[c.status]}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <span className="text-[14px] font-bold tabular-nums">{formatToman(c.amount)}</span>
                  {tab !== 'collected' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCollect(c.id)}
                      className="px-2.5 py-1 rounded-lg bg-success text-white text-[11px] font-medium"
                    >
                      ثبت وصول
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* Register Bounced Modal */}
      <Modal open={bounceOpen} onClose={() => setBounceOpen(false)} title="ثبت چک برگشتی">
        <form onSubmit={handleRegisterBounce} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">انتخاب چک *</span>
            <select
              value={bounceCheckId}
              required
              onChange={(e) => {
                setBounceCheckId(e.target.value);
                const found = bounceableChecks.find((c) => String(c.id) === e.target.value);
                if (found && recoursePolicy === 'OWNER_RECOURSE') setExpectedReimb(found.amount);
              }}
              className="w-full px-3 py-2.5 rounded-lg border border-light-outline-variant text-[13px]"
            >
              {bounceableChecks.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.checkNumber} — {c.issuerName} ({formatToman(c.amount)} تومان)
                </option>
              ))}
            </select>
          </label>
          <JalaliDatePicker label="تاریخ برگشت" value={bounceDate} onChange={setBounceDate} required />
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">علت برگشت *</span>
            <input
              type="text"
              required
              value={bounceReason}
              onChange={(e) => setBounceReason(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">سیاست بازپرداخت</span>
            <select
              value={recoursePolicy}
              onChange={(e) => {
                const p = e.target.value as RecoursePolicy;
                setRecoursePolicy(p);
                const found = bounceableChecks.find((c) => String(c.id) === bounceCheckId);
                setExpectedReimb(p === 'OWNER_RECOURSE' && found ? found.amount : '0');
              }}
              className="w-full px-3 py-2.5 rounded-lg border border-light-outline-variant text-[13px]"
            >
              <option value="OWNER_RECOURSE">بازپرداخت بر عهده ما (OWNER_RECOURSE)</option>
              <option value="INVESTOR_COLLECTS">پیگیری مستقیم توسط سرمایه‌گذار (INVESTOR_COLLECTS)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">مبلغ تعهد بازپرداخت (تومان)</span>
            <TomanInput value={expectedReimb} onChange={setExpectedReimb} placeholder="0" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">وضعیت فیزیکی برگه چک</span>
            <select
              value={physicalStatus}
              onChange={(e) => setPhysicalStatus(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-light-outline-variant text-[13px]"
            >
              <option value="WITH_OWNER">نزد صاحب کسب‌وکار</option>
              <option value="WITH_INVESTOR">نزد سرمایه‌گذار</option>
              <option value="AT_BANK">نزد بانک</option>
              <option value="RETURNED_TO_ISSUER">عودت به صادرکننده</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-light-error text-white text-[13px] font-semibold"
          >
            ثبت قطعی برگشت چک
          </button>
        </form>
      </Modal>

      {/* Repayment Modal */}
      <Modal open={!!repayTarget} onClose={() => setRepayTarget(null)} title="ثبت بازپرداخت چک برگشتی">
        {repayTarget && (
          <form onSubmit={handleRepay} className="flex flex-col gap-3">
            <div className="text-[12px] text-light-on-surface-variant">
              چک #{toPersianDigits(repayTarget.checkNumber ?? '')} • مانده تعهد:{' '}
              <strong className="text-light-error tabular-nums">{formatToman(repayTarget.remainingObligation)} تومان</strong>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">مبلغ بازپرداخت (تومان) *</span>
              <TomanInput value={repayAmount} onChange={setRepayAmount} required />
            </label>
            <JalaliDatePicker label="تاریخ پرداخت" value={repayDate} onChange={setRepayDate} required />
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">برداشت از حساب</span>
              <select
                value={repayAccountId}
                onChange={(e) => setRepayAccountId(e.target.value)}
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
                value={repayDesc}
                onChange={(e) => setRepayDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold"
            >
              ثبت بازپرداخت
            </button>
          </form>
        )}
      </Modal>

      {/* Recourse Policy Change Modal */}
      <Modal
        open={!!policyTarget}
        onClose={() => setPolicyTarget(null)}
        title={user.role === 'ADMIN' ? 'تغییر سیاست پیگیری' : 'درخواست تغییر سیاست پیگیری'}
      >
        {policyTarget && (
          <form onSubmit={handlePolicySave} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">سیاست جدید</span>
              <select
                value={newPolicy}
                onChange={(e) => setNewPolicy(e.target.value as RecoursePolicy)}
                className="w-full px-3 py-2.5 rounded-lg border border-light-outline-variant text-[13px]"
              >
                <option value="OWNER_RECOURSE">بازپرداخت بر عهده ما</option>
                <option value="INVESTOR_COLLECTS">پیگیری مستقیم توسط سرمایه‌گذار</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">مبلغ تعهد جدید (تومان)</span>
              <TomanInput value={newExpected} onChange={setNewExpected} placeholder="0" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">دلیل تغییر *</span>
              <input
                type="text"
                required
                value={policyReason}
                onChange={(e) => setPolicyReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold"
            >
              {user.role === 'ADMIN' ? 'ذخیره تغییر' : 'ارسال جهت تایید مدیر'}
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
}
