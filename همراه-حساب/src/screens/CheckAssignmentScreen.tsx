import React, { useEffect, useMemo, useState } from 'react';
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
import { formatToman, applyRateBps } from '../shared/money.ts';
import { formatJalaliTimestamp, isoToJalaliString, todayIso, toPersianDigits } from '../shared/jalali.ts';
import {
  INVESTOR_CONFIRMATION_LABELS,
  type AuthUser,
  type InvestorConfirmationStatus,
} from '../shared/types.ts';

interface CheckRow {
  id: number;
  checkNumber: string;
  sayadId: string | null;
  issuerName: string;
  bankName: string;
  amount: string;
  maturityDate: string;
  status: string;
  assignment: { id: number; investorName: string | null } | null;
}

interface InvestorRow {
  id: number;
  fullName: string;
  defaultProfitRateBps: number;
  payableBalance: string;
  totalCapital: string;
}

interface CashAccountRow {
  id: number;
  name: string;
  bankName: string | null;
}

interface AssignmentRow {
  id: number;
  checkId: number;
  checkNumber: string | null;
  bankName: string | null;
  maturityDate: string | null;
  checkStatus: string | null;
  investorId: number;
  investorName: string | null;
  assignmentDate: string;
  faceAmount: string;
  cashAdvance: string;
  investorProfit: string;
  cashAccountId: number | null;
  settlementTerms: string | null;
  notes: string | null;
  status: string;
  physicalHandedOver: boolean;
  physicalHandedOverAt: string | null;
  investorConfirmationStatus?: InvestorConfirmationStatus;
  investorConfirmedAt?: string | null;
  investorConfirmationNote?: string | null;
}

export function CheckAssignmentScreen({
  user,
  initialCheckId,
  initialInvestorId,
  onAssigned,
}: {
  user: AuthUser;
  initialCheckId?: number | null;
  initialInvestorId?: number | null;
  onAssigned: (msg: string) => void;
}) {
  const [checks, setChecks] = useState<CheckRow[]>([]);
  const [investors, setInvestors] = useState<InvestorRow[]>([]);
  const [accounts, setAccounts] = useState<CashAccountRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create form state
  const [checkId, setCheckId] = useState<string>(initialCheckId ? String(initialCheckId) : '');
  const [investorId, setInvestorId] = useState<string>(initialInvestorId ? String(initialInvestorId) : '');
  const [assignmentDate, setAssignmentDate] = useState<string>(todayIso());
  const [cashAdvance, setCashAdvance] = useState<string>('');
  const [investorProfit, setInvestorProfit] = useState<string>('');
  const [cashAccountId, setCashAccountId] = useState<string>('');
  const [settlementTerms, setSettlementTerms] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Edit modal state (before physical handover)
  const [editTarget, setEditTarget] = useState<AssignmentRow | null>(null);
  const [editInvestorId, setEditInvestorId] = useState('');
  const [editDate, setEditDate] = useState(todayIso());
  const [editAdvance, setEditAdvance] = useState('');
  const [editProfit, setEditProfit] = useState('');
  const [editAccountId, setEditAccountId] = useState('');
  const [editTerms, setEditTerms] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');

  // Cancel / delete modal state (before physical handover)
  const [deleteTarget, setDeleteTarget] = useState<AssignmentRow | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  // Handover confirmation modal state
  const [handoverTarget, setHandoverTarget] = useState<AssignmentRow | null>(null);
  const [handoverDate, setHandoverDate] = useState(todayIso());
  const [handoverNote, setHandoverNote] = useState('');

  const load = async () => {
    setError(null);
    try {
      const [cRes, iRes, aRes, asRes] = await Promise.all([
        apiRequest<{ checks: CheckRow[] }>('/api/checks'),
        apiRequest<{ investors: InvestorRow[] }>('/api/investors'),
        apiRequest<{ accounts: CashAccountRow[] }>('/api/cash-accounts'),
        apiRequest<{ assignments: AssignmentRow[] }>('/api/assignments'),
      ]);
      const assignable = cRes.checks.filter(
        (c) => !c.assignment && ['RECEIVED', 'DUE_SOON', 'OVERDUE'].includes(c.status),
      );
      setChecks(assignable);
      setInvestors(iRes.investors);
      setAccounts(aRes.accounts);
      setAssignments(asRes.assignments);

      if (!cashAccountId && aRes.accounts[0]) {
        setCashAccountId(String(aRes.accounts[0].id));
      }
      if (!checkId && initialCheckId && assignable.some((c) => c.id === initialCheckId)) {
        setCheckId(String(initialCheckId));
      } else if (!checkId && assignable[0]) {
        setCheckId(String(assignable[0].id));
      }
      if (!investorId && initialInvestorId) {
        setInvestorId(String(initialInvestorId));
      } else if (!investorId && iRes.investors[0]) {
        setInvestorId(String(iRes.investors[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت اطلاعات واگذاری.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selectedCheck = useMemo(
    () => checks.find((c) => String(c.id) === checkId) ?? null,
    [checks, checkId],
  );
  const selectedInvestor = useMemo(
    () => investors.find((i) => String(i.id) === investorId) ?? null,
    [investors, investorId],
  );

  // Suggest profit strictly from investor's default rate for THIS new assignment only
  const applySuggestedDefault = () => {
    if (!selectedCheck || !selectedInvestor) return;
    const face = BigInt(selectedCheck.amount);
    const suggestedProfit = applyRateBps(face, selectedInvestor.defaultProfitRateBps);
    const suggestedAdvance = face > suggestedProfit ? face - suggestedProfit : 0n;
    setInvestorProfit(suggestedProfit.toString());
    setCashAdvance(suggestedAdvance.toString());
  };

  const validation = useMemo(() => {
    if (!selectedCheck) return { valid: false, face: 0n, adv: 0n, prof: 0n, diff: 0n };
    const face = BigInt(selectedCheck.amount);
    const adv = cashAdvance ? BigInt(cashAdvance) : 0n;
    const prof = investorProfit ? BigInt(investorProfit) : 0n;
    const sum = adv + prof;
    return {
      valid: sum === face && adv >= 0n && prof >= 0n,
      face,
      adv,
      prof,
      diff: face - sum,
    };
  }, [selectedCheck, cashAdvance, investorProfit]);

  const editValidation = useMemo(() => {
    if (!editTarget) return { valid: false, face: 0n, adv: 0n, prof: 0n, diff: 0n };
    const face = BigInt(editTarget.faceAmount);
    const adv = editAdvance ? BigInt(editAdvance) : 0n;
    const prof = editProfit ? BigInt(editProfit) : 0n;
    const sum = adv + prof;
    return {
      valid: sum === face && adv >= 0n && prof >= 0n,
      face,
      adv,
      prof,
      diff: face - sum,
    };
  }, [editTarget, editAdvance, editProfit]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCheck || !selectedInvestor) {
      setError('لطفاً چک و سرمایه‌گذار را انتخاب کنید.');
      return;
    }
    if (!validation.valid) {
      setError('مجموع پیش‌پرداخت نقدی و سود سرمایه‌گذار باید دقیقاً برابر مبلغ چک باشد.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost('/api/assignments', {
        checkId: selectedCheck.id,
        investorId: selectedInvestor.id,
        assignmentDate,
        cashAdvance: validation.adv.toString(),
        investorProfit: validation.prof.toString(),
        cashAccountId: cashAccountId ? Number(cashAccountId) : null,
        settlementTerms: settlementTerms.trim() || null,
        notes: notes.trim() || null,
        idempotencyKey: `assign-${selectedCheck.id}-${selectedInvestor.id}-${Date.now()}`,
      });
      setNotice('واگذاری چک با موفقیت ثبت شد.');
      setCashAdvance('');
      setInvestorProfit('');
      setSettlementTerms('');
      setNotes('');
      setCheckId('');
      onAssigned(`چک #${selectedCheck.checkNumber} با موفقیت به ${selectedInvestor.fullName} واگذار شد.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت واگذاری چک.');
    } finally {
      setBusy(false);
    }
  };

  const openEditModal = (a: AssignmentRow) => {
    setEditTarget(a);
    setEditInvestorId(String(a.investorId));
    setEditDate(a.assignmentDate);
    setEditAdvance(a.cashAdvance);
    setEditProfit(a.investorProfit);
    setEditAccountId(a.cashAccountId ? String(a.cashAccountId) : accounts[0] ? String(accounts[0].id) : '');
    setEditTerms(a.settlementTerms ?? '');
    setEditNotes(a.notes ?? '');
    setEditReason('');
    setError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !editValidation.valid) return;
    if (user.role !== 'ADMIN' && !editReason.trim()) {
      setError('حسابدار باید دلیل درخواست اصلاح واگذاری را وارد کند.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiPatch<{ requiresApproval?: boolean; message?: string }>(
        `/api/assignments/${editTarget.id}`,
        {
          investorId: Number(editInvestorId),
          assignmentDate: editDate,
          cashAdvance: editValidation.adv.toString(),
          investorProfit: editValidation.prof.toString(),
          cashAccountId: editAccountId ? Number(editAccountId) : null,
          settlementTerms: editTerms.trim() || null,
          notes: editNotes.trim() || null,
          reason: editReason.trim() || undefined,
        },
      );
      setEditTarget(null);
      setNotice(
        res.message ??
          (res.requiresApproval
            ? 'درخواست اصلاح واگذاری برای تایید مدیر ارسال شد.'
            : 'واگذاری چک با موفقیت اصلاح شد.'),
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در اصلاح واگذاری چک.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    if (user.role !== 'ADMIN' && !deleteReason.trim()) {
      setError('ثبت دلیل برای درخواست لغو واگذاری الزامی است.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiDelete<{ requiresApproval?: boolean; message?: string }>(
        `/api/assignments/${deleteTarget.id}`,
        { reason: deleteReason.trim() || 'لغو واگذاری پیش از تحویل لاشه چک' },
      );
      setDeleteTarget(null);
      setDeleteReason('');
      setNotice(
        res.message ??
          (res.requiresApproval
            ? 'درخواست لغو واگذاری برای تایید مدیر ارسال شد.'
            : 'واگذاری لغو شد و چک به وضعیت دریافت‌شده بازگشت.'),
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در لغو واگذاری چک.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverTarget) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/assignments/${handoverTarget.id}/handover`, {
        handedOverDate: handoverDate,
        note: handoverNote.trim() || null,
      });
      setHandoverTarget(null);
      setHandoverNote('');
      setNotice('تحویل لاشه چک ثبت شد. از این لحظه امکان اصلاح یا حذف این واگذاری قفل است.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تحویل لاشه چک.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال بارگذاری فرم واگذاری چک..." />;

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      <section className="bg-light-primary text-light-on-primary rounded-2xl p-5 flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Icon name="swap_horiz" size={22} />
          <h2 className="text-[16px] font-semibold">واگذاری چک به سرمایه‌گذار</h2>
        </div>
        <p className="text-[12px] text-light-on-primary-container leading-relaxed">
          شرایط هر چک به‌صورت مستقل ثبت می‌شود. تا پیش از ثبت «تحویل لاشه چک»، امکان اصلاح یا حذف (لغو) واگذاری وجود دارد.
        </p>
      </section>

      {checks.length === 0 ? (
        <EmptyState
          icon="assignment_turned_in"
          title="چک آماده واگذاری موجود نیست"
          description="همه چک‌های فعال یا قبلاً واگذار شده‌اند یا هنوز چکی ثبت نشده است."
        />
      ) : (
        <form
          onSubmit={handleSubmit}
          className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-4"
        >
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">انتخاب چک *</span>
            <select
              value={checkId}
              onChange={(e) => {
                setCheckId(e.target.value);
                setCashAdvance('');
                setInvestorProfit('');
              }}
              required
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-[13px]"
            >
              <option value="">انتخاب کنید...</option>
              {checks.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.checkNumber} — {c.issuerName} ({formatToman(c.amount)} تومان | سررسید {isoToJalaliString(c.maturityDate)})
                </option>
              ))}
            </select>
          </label>

          {selectedCheck && (
            <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant p-3 flex items-center justify-between text-[13px]">
              <span className="text-light-on-surface-variant">مبلغ اسمی چک:</span>
              <span className="font-bold tabular-nums text-light-primary dark:text-dark-primary">
                {formatToman(selectedCheck.amount)} تومان
              </span>
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">انتخاب سرمایه‌گذار *</span>
            <select
              value={investorId}
              onChange={(e) => setInvestorId(e.target.value)}
              required
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-[13px]"
            >
              <option value="">انتخاب کنید...</option>
              {investors.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.fullName} (نرخ پیش‌فرض: {toPersianDigits((inv.defaultProfitRateBps / 100).toFixed(2))}٪)
                </option>
              ))}
            </select>
          </label>

          {selectedCheck && selectedInvestor && (
            <button
              type="button"
              onClick={applySuggestedDefault}
              className="self-start text-[12px] font-medium text-light-primary dark:text-dark-primary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-info-container/60 hover:bg-info-container"
            >
              <Icon name="calculate" size={16} />
              <span>محاسبه پیشنهادی با نرخ پیش‌فرض ({toPersianDigits((selectedInvestor.defaultProfitRateBps / 100).toFixed(2))}٪)</span>
            </button>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">پیش‌پرداخت نقدی (تومان) *</span>
              <TomanInput
                value={cashAdvance}
                required
                onChange={(val) => {
                  setCashAdvance(val);
                  if (selectedCheck && val) {
                    const face = BigInt(selectedCheck.amount);
                    const adv = BigInt(val);
                    if (adv <= face) setInvestorProfit((face - adv).toString());
                  }
                }}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">سود توافقی سرمایه‌گذار (تومان) *</span>
              <TomanInput
                value={investorProfit}
                required
                onChange={(val) => {
                  setInvestorProfit(val);
                  if (selectedCheck && val) {
                    const face = BigInt(selectedCheck.amount);
                    const prof = BigInt(val);
                    if (prof <= face) setCashAdvance((face - prof).toString());
                  }
                }}
              />
            </label>
          </div>

          {selectedCheck && (
            <div
              className={`rounded-lg border px-3 py-2.5 text-[12px] flex items-center justify-between gap-2 ${
                validation.valid
                  ? 'bg-success-container text-on-success-container border-success/30'
                  : 'bg-light-error-container text-light-on-error-container border-light-error/30'
              }`}
            >
              <span>
                {validation.valid
                  ? 'تراز مبلغ معتبر است: پیش‌پرداخت + سود = مبلغ اسمی چک'
                  : `اختلاف تراز: ${formatToman(validation.diff < 0n ? -validation.diff : validation.diff)} تومان ${validation.diff > 0n ? 'کمتر' : 'بیشتر'} از مبلغ چک`}
              </span>
              <Icon name={validation.valid ? 'verified' : 'warning'} size={18} />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <JalaliDatePicker label="تاریخ واگذاری" value={assignmentDate} onChange={setAssignmentDate} required />
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">حساب واریز پیش‌پرداخت</span>
              <select
                value={cashAccountId}
                onChange={(e) => setCashAccountId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-[13px]"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} {a.bankName ? `(${a.bankName})` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">شرایط تسویه (اختیاری)</span>
            <input
              type="text"
              value={settlementTerms}
              onChange={(e) => setSettlementTerms(e.target.value)}
              placeholder="مثال: تسویه پس از وصول چک در تاریخ سررسید"
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-[13px]"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">توضیحات (اختیاری)</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-[13px]"
            />
          </label>

          <button
            type="submit"
            disabled={busy || !validation.valid || !selectedInvestor}
            className="w-full py-3 rounded-xl bg-light-primary text-light-on-primary text-[14px] font-semibold hover:bg-light-primary-container disabled:opacity-50"
          >
            {busy ? 'در حال ثبت...' : 'ثبت قطعی واگذاری چک'}
          </button>
        </form>
      )}

      {/* Recent Assignments */}
      <section className="flex flex-col gap-2.5">
        <h3 className="text-[15px] font-semibold">واگذاری‌های ثبت‌شده</h3>
        {assignments.length === 0 ? (
          <EmptyState icon="history" title="هنوز واگذاری ثبت نشده است" />
        ) : (
          <div className="flex flex-col gap-2.5">
            {assignments.map((a) => {
              const canModify = a.status === 'ACTIVE' && !a.physicalHandedOver;
              return (
                <div
                  key={a.id}
                  className={`bg-light-surface-container-lowest dark:bg-dark-surface-container-low border rounded-xl p-3.5 flex flex-col gap-2.5 ${
                    a.status === 'CANCELLED'
                      ? 'border-light-outline-variant/50 opacity-75'
                      : 'border-light-outline-variant dark:border-dark-outline-variant'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-[14px]">
                      چک #{toPersianDigits(a.checkNumber ?? String(a.checkId))} • {a.investorName}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      <StatusBadge
                        tone={
                          a.status === 'COLLECTED'
                            ? 'success'
                            : a.status === 'BOUNCED'
                              ? 'error'
                              : a.status === 'CANCELLED'
                                ? 'neutral'
                                : 'info'
                        }
                      >
                        {a.status === 'COLLECTED'
                          ? 'وصول‌شده'
                          : a.status === 'BOUNCED'
                            ? 'برگشتی'
                            : a.status === 'CANCELLED'
                              ? 'لغوشده'
                              : 'فعال'}
                      </StatusBadge>
                      {a.status !== 'CANCELLED' && (
                        <>
                          <StatusBadge tone={a.physicalHandedOver ? 'success' : 'warning'}>
                            <Icon name={a.physicalHandedOver ? 'lock' : 'pending_actions'} size={12} />
                            <span>{a.physicalHandedOver ? 'لاشه تحویل شده' : 'لاشه تحویل نشده'}</span>
                          </StatusBadge>
                          {a.investorConfirmationStatus && (
                            <StatusBadge
                              tone={
                                a.investorConfirmationStatus === 'CONFIRMED'
                                  ? 'success'
                                  : a.investorConfirmationStatus === 'DISPUTED'
                                    ? 'error'
                                    : 'neutral'
                              }
                            >
                              <Icon
                                name={
                                  a.investorConfirmationStatus === 'CONFIRMED'
                                    ? 'verified'
                                    : a.investorConfirmationStatus === 'DISPUTED'
                                      ? 'report'
                                      : 'hourglass_top'
                                }
                                size={12}
                              />
                              <span>{INVESTOR_CONFIRMATION_LABELS[a.investorConfirmationStatus]}</span>
                            </StatusBadge>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[12px] pt-1 border-t border-light-outline-variant/60">
                    <div>
                      <span className="text-light-on-surface-variant block">مبلغ چک</span>
                      <span className="font-semibold tabular-nums">{formatToman(a.faceAmount)}</span>
                    </div>
                    <div>
                      <span className="text-light-on-surface-variant block">پیش‌پرداخت نقدی</span>
                      <span className="font-semibold text-success tabular-nums">{formatToman(a.cashAdvance)}</span>
                    </div>
                    <div>
                      <span className="text-light-on-surface-variant block">سود سرمایه‌گذار</span>
                      <span className="font-semibold text-warning tabular-nums">{formatToman(a.investorProfit)}</span>
                    </div>
                  </div>

                  <div className="text-[11px] text-light-on-surface-variant tabular-nums">
                    تاریخ واگذاری: {isoToJalaliString(a.assignmentDate)}
                    {a.maturityDate ? ` • سررسید چک: ${isoToJalaliString(a.maturityDate)}` : ''}
                    {a.physicalHandedOverAt
                      ? ` • تحویل لاشه: ${isoToJalaliString(a.physicalHandedOverAt)}`
                      : ''}
                    {a.investorConfirmedAt
                      ? ` • پاسخ سرمایه‌گذار: ${formatJalaliTimestamp(a.investorConfirmedAt)}`
                      : ''}
                  </div>
                  {a.investorConfirmationNote && (
                    <div
                      className={`text-[11px] rounded-lg px-2.5 py-1.5 ${
                        a.investorConfirmationStatus === 'DISPUTED'
                          ? 'bg-light-error-container/50 text-light-on-error-container'
                          : 'bg-success-container/50 text-on-success-container'
                      }`}
                    >
                      یادداشت سرمایه‌گذار: {a.investorConfirmationNote}
                    </div>
                  )}

                  {canModify && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-light-outline-variant/60">
                      <button
                        type="button"
                        onClick={() => openEditModal(a)}
                        className="flex-1 min-w-[96px] py-1.5 px-2.5 rounded-lg border border-light-primary text-light-primary text-[12px] font-medium inline-flex items-center justify-center gap-1 hover:bg-info-container/40"
                      >
                        <Icon name="edit" size={15} />
                        <span>{user.role === 'ADMIN' ? 'اصلاح واگذاری' : 'درخواست اصلاح'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget(a);
                          setDeleteReason('');
                          setError(null);
                        }}
                        className="flex-1 min-w-[96px] py-1.5 px-2.5 rounded-lg border border-light-error text-light-error text-[12px] font-medium inline-flex items-center justify-center gap-1 hover:bg-light-error-container/40"
                      >
                        <Icon name="delete" size={15} />
                        <span>{user.role === 'ADMIN' ? 'حذف / لغو' : 'درخواست لغو'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHandoverTarget(a);
                          setHandoverDate(todayIso());
                          setHandoverNote('');
                          setError(null);
                        }}
                        className="w-full sm:w-auto py-1.5 px-3 rounded-lg bg-success text-white text-[12px] font-medium inline-flex items-center justify-center gap-1"
                      >
                        <Icon name="verified" size={15} />
                        <span>ثبت تحویل لاشه چک</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Edit Assignment Modal (Only before physical check handover) */}
      <Modal
        open={!!editTarget}
        onClose={() => setEditTarget(null)}
        title={user.role === 'ADMIN' ? 'اصلاح واگذاری چک' : 'درخواست اصلاح واگذاری چک'}
      >
        {editTarget && (
          <form onSubmit={handleSaveEdit} className="flex flex-col gap-3">
            <div className="rounded-lg bg-light-surface-container-low p-2.5 text-[12px] flex items-center justify-between">
              <span>چک #{toPersianDigits(editTarget.checkNumber ?? String(editTarget.checkId))}</span>
              <span className="font-bold tabular-nums">{formatToman(editTarget.faceAmount)} تومان</span>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">سرمایه‌گذار *</span>
              <select
                value={editInvestorId}
                required
                onChange={(e) => setEditInvestorId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              >
                {investors.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.fullName}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">پیش‌پرداخت نقدی (تومان) *</span>
                <TomanInput
                  value={editAdvance}
                  required
                  onChange={(val) => {
                    setEditAdvance(val);
                    if (val) {
                      const face = BigInt(editTarget.faceAmount);
                      const adv = BigInt(val);
                      if (adv <= face) setEditProfit((face - adv).toString());
                    }
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">سود سرمایه‌گذار (تومان) *</span>
                <TomanInput
                  value={editProfit}
                  required
                  onChange={(val) => {
                    setEditProfit(val);
                    if (val) {
                      const face = BigInt(editTarget.faceAmount);
                      const prof = BigInt(val);
                      if (prof <= face) setEditAdvance((face - prof).toString());
                    }
                  }}
                />
              </label>
            </div>

            <div
              className={`rounded-lg border px-3 py-2 text-[12px] ${
                editValidation.valid
                  ? 'bg-success-container text-on-success-container border-success/30'
                  : 'bg-light-error-container text-light-on-error-container border-light-error/30'
              }`}
            >
              {editValidation.valid
                ? 'تراز معتبر است: پیش‌پرداخت + سود = مبلغ اسمی چک'
                : `اختلاف تراز: ${formatToman(editValidation.diff < 0n ? -editValidation.diff : editValidation.diff)} تومان`}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <JalaliDatePicker label="تاریخ واگذاری" value={editDate} onChange={setEditDate} required />
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">حساب واریز</span>
                <select
                  value={editAccountId}
                  onChange={(e) => setEditAccountId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">شرایط تسویه</span>
              <input
                type="text"
                value={editTerms}
                onChange={(e) => setEditTerms(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">توضیحات</span>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">
                دلیل اصلاح {user.role === 'ADMIN' ? '(اختیاری)' : '*'}
              </span>
              <input
                type="text"
                required={user.role !== 'ADMIN'}
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="مثال: تغییر نرخ توافقی پیش از تحویل لاشه چک"
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              />
            </label>

            <p className="text-[11px] text-light-on-surface-variant leading-relaxed">
              اسناد مالی قبلی این واگذاری به‌صورت خودکار معکوس (اصلاحی) شده و اسناد جدید مطابق مقادیر اصلاح‌شده ثبت می‌شوند.
            </p>

            <button
              type="submit"
              disabled={busy || !editValidation.valid}
              className="w-full py-2.5 rounded-xl bg-light-primary text-light-on-primary text-[13px] font-semibold disabled:opacity-50"
            >
              {user.role === 'ADMIN' ? 'ذخیره اصلاح واگذاری' : 'ارسال درخواست اصلاح برای مدیر'}
            </button>
          </form>
        )}
      </Modal>

      {/* Cancel / Delete Assignment Modal */}
      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title={user.role === 'ADMIN' ? 'لغو / حذف واگذاری چک' : 'درخواست لغو واگذاری چک'}
      >
        {deleteTarget && (
          <form onSubmit={handleConfirmDelete} className="flex flex-col gap-3">
            <p className="text-[13px] text-light-on-surface-variant leading-relaxed">
              با لغو واگذاری چک #{toPersianDigits(deleteTarget.checkNumber ?? String(deleteTarget.checkId))} (به{' '}
              <strong>{deleteTarget.investorName}</strong>)، تمام اسناد مالی این واگذاری معکوس شده و چک دوباره به وضعیت{' '}
              <strong>دریافت‌شده</strong> بازمی‌گردد.
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">
                دلیل حذف / لغو {user.role === 'ADMIN' ? '(اختیاری)' : '*'}
              </span>
              <input
                type="text"
                required={user.role !== 'ADMIN'}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="مثال: انصراف سرمایه‌گذار پیش از تحویل لاشه چک"
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              />
            </label>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-light-error text-white text-[13px] font-semibold disabled:opacity-50"
              >
                {user.role === 'ADMIN' ? 'تایید لغو واگذاری' : 'ارسال درخواست برای مدیر'}
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-light-outline-variant text-[13px]"
              >
                انصراف
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Physical Check Handover Confirmation Modal */}
      <Modal
        open={!!handoverTarget}
        onClose={() => setHandoverTarget(null)}
        title="ثبت تحویل لاشه چک به سرمایه‌گذار"
      >
        {handoverTarget && (
          <form onSubmit={handleConfirmHandover} className="flex flex-col gap-3">
            <Banner tone="warning">
              توجه: پس از ثبت تحویل لاشه چک به <strong>{handoverTarget.investorName}</strong>، دیگر امکان اصلاح یا حذف این واگذاری وجود نخواهد داشت.
            </Banner>
            <JalaliDatePicker
              label="تاریخ تحویل لاشه چک"
              value={handoverDate}
              onChange={setHandoverDate}
              required
            />
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">توضیحات / شماره رسید (اختیاری)</span>
              <input
                type="text"
                value={handoverNote}
                onChange={(e) => setHandoverNote(e.target.value)}
                placeholder="مثال: تحویل حضوری با امضای رسید"
                className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
              />
            </label>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-success text-white text-[13px] font-semibold disabled:opacity-50"
              >
                تایید تحویل لاشه چک
              </button>
              <button
                type="button"
                onClick={() => setHandoverTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-light-outline-variant text-[13px]"
              >
                انصراف
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
