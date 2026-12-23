import React, { useEffect, useState } from 'react';
import { Icon, JalaliDatePicker, TomanInput, Banner } from '../components/UI.tsx';
import { apiRequest, apiPost, apiPatch } from '../lib/api.ts';
import { saveLocalCheckImage } from '../lib/localImages.ts';
import { todayIso } from '../shared/jalali.ts';
import type { AuthUser } from '../shared/types.ts';

interface EntityOption {
  id: number;
  fullName: string;
}

interface ContractOption {
  id: number;
  contractNumber: string;
  productDescription: string;
}

const BANKS = [
  'بانک ملت',
  'بانک ملی',
  'بانک صادرات',
  'بانک تجارت',
  'بانک سپه',
  'بانک پاسارگاد',
  'بانک سامان',
  'بانک پارسیان',
  'بانک کشاورزی',
  'بانک مسکن',
  'بانک آینده',
  'سایر بانک‌ها',
];

export function RegisterCheckScreen({
  user,
  editCheckId,
  onSaved,
  onCancel,
}: {
  user: AuthUser;
  editCheckId?: number | null;
  onSaved: (checkId: number, notice?: string) => void;
  onCancel: () => void;
}) {
  const [customers, setCustomers] = useState<EntityOption[]>([]);
  const [colleagues, setColleagues] = useState<EntityOption[]>([]);
  const [contracts, setContracts] = useState<ContractOption[]>([]);

  const [checkNumber, setCheckNumber] = useState('');
  const [sayadId, setSayadId] = useState('');
  const [amount, setAmount] = useState('');
  const [bankName, setBankName] = useState('بانک ملت');
  const [bankBranch, setBankBranch] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [issuerName, setIssuerName] = useState('');
  const [issuerPhone, setIssuerPhone] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso());
  const [receivedDate, setReceivedDate] = useState(todayIso());
  const [maturityDate, setMaturityDate] = useState(todayIso());
  const [purpose, setPurpose] = useState('');
  const [relatedType, setRelatedType] = useState<'NONE' | 'CUSTOMER' | 'COLLEAGUE'>('CUSTOMER');
  const [customerId, setCustomerId] = useState<string>('');
  const [colleagueId, setColleagueId] = useState<string>('');
  const [contractId, setContractId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');

  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ customers: EntityOption[] }>('/api/customers'),
      apiRequest<{ colleagues: EntityOption[] }>('/api/colleagues'),
      apiRequest<{ contracts: ContractOption[] }>('/api/contracts'),
    ])
      .then(([cu, co, ct]) => {
        setCustomers(cu.customers);
        setColleagues(co.colleagues);
        setContracts(ct.contracts);
      })
      .catch(() => {});

    if (editCheckId) {
      apiRequest<{
        check: {
          checkNumber: string;
          sayadId: string | null;
          amount: string;
          bankName: string;
          bankBranch: string | null;
          accountNumber: string | null;
          issuerName: string;
          issuerPhone: string | null;
          issueDate: string;
          receivedDate: string;
          maturityDate: string;
          purpose: string | null;
          notes: string | null;
        };
      }>(`/api/checks/${editCheckId}`)
        .then(({ check }) => {
          setCheckNumber(check.checkNumber);
          setSayadId(check.sayadId ?? '');
          setAmount(check.amount);
          setBankName(check.bankName);
          setBankBranch(check.bankBranch ?? '');
          setAccountNumber(check.accountNumber ?? '');
          setIssuerName(check.issuerName);
          setIssuerPhone(check.issuerPhone ?? '');
          setIssueDate(check.issueDate);
          setReceivedDate(check.receivedDate);
          setMaturityDate(check.maturityDate);
          setPurpose(check.purpose ?? '');
          setNotes(check.notes ?? '');
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'خطا در بارگذاری چک.'));
    }
  }, [editCheckId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      if (editCheckId) {
        const res = await apiPatch<{ requiresApproval?: boolean; message?: string }>(
          `/api/checks/${editCheckId}`,
          {
            checkNumber,
            sayadId: sayadId || null,
            amount,
            bankName,
            bankBranch: bankBranch || null,
            accountNumber: accountNumber || null,
            issuerName,
            issuerPhone: issuerPhone || null,
            issueDate,
            maturityDate,
            purpose: purpose || null,
            notes: notes || null,
            reason: reason || undefined,
          },
        );
        if (frontFile) {
          const rec = await saveLocalCheckImage(editCheckId, 'front', frontFile);
          await apiPatch(`/api/checks/${editCheckId}/image-refs`, { frontImageRef: rec.fileName });
        }
        if (backFile) {
          const rec = await saveLocalCheckImage(editCheckId, 'back', backFile);
          await apiPatch(`/api/checks/${editCheckId}/image-refs`, { backImageRef: rec.fileName });
        }
        onSaved(editCheckId, res.requiresApproval ? res.message : 'تغییرات چک ذخیره شد.');
        return;
      }

      const idempotencyKey = `chk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiPost<{ check: { id: number } }>('/api/checks', {
        checkNumber: checkNumber.trim(),
        sayadId: sayadId.trim() || null,
        issuerName: issuerName.trim(),
        issuerPhone: issuerPhone.trim() || null,
        bankName,
        bankBranch: bankBranch.trim() || null,
        accountNumber: accountNumber.trim() || null,
        amount,
        issueDate,
        maturityDate,
        receivedDate,
        purpose: purpose.trim() || null,
        relatedEntityType: relatedType === 'NONE' ? null : relatedType,
        customerId: relatedType === 'CUSTOMER' && customerId ? Number(customerId) : null,
        colleagueId: relatedType === 'COLLEAGUE' && colleagueId ? Number(colleagueId) : null,
        contractId: contractId ? Number(contractId) : null,
        notes: notes.trim() || null,
        idempotencyKey,
      });

      const newId = res.check.id;
      const refs: { frontImageRef?: string; backImageRef?: string } = {};
      if (frontFile) {
        const rec = await saveLocalCheckImage(newId, 'front', frontFile);
        refs.frontImageRef = rec.fileName;
      }
      if (backFile) {
        const rec = await saveLocalCheckImage(newId, 'back', backFile);
        refs.backImageRef = rec.fileName;
      }
      if (refs.frontImageRef || refs.backImageRef) {
        await apiPatch(`/api/checks/${newId}/image-refs`, refs);
      }

      onSaved(newId, 'چک با موفقیت ثبت شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره چک.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="flex flex-col gap-5" onSubmit={handleSubmit}>
      {error && <Banner tone="error">{error}</Banner>}

      {editCheckId && user.role === 'ACCOUNTANT' && (
        <Banner tone="warning">
          به عنوان حسابدار، تغییر اطلاعات مالی چک مستقیماً اعمال نمی‌شود و به‌صورت درخواست تایید برای مدیر ارسال می‌گردد.
        </Banner>
      )}

      {/* Section 1: Check Identity */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold text-light-primary dark:text-dark-primary">
          مشخصات چک و صیاد
        </h2>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">شماره چک *</span>
            <input
              type="text"
              required
              dir="ltr"
              value={checkNumber}
              onChange={(e) => setCheckNumber(e.target.value)}
              placeholder="482910"
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[13px] tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">مبلغ چک (تومان) *</span>
            <TomanInput required value={amount} onChange={setAmount} />
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">شناسه صیاد (۱۶ رقمی)</span>
          <input
            type="text"
            inputMode="numeric"
            dir="ltr"
            maxLength={16}
            value={sayadId}
            onChange={(e) => setSayadId(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="1024859301948271"
            className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[13px] tabular-nums"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام بانک *</span>
            <select
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
            >
              {BANKS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">شعبه بانک</span>
            <input
              type="text"
              value={bankBranch}
              onChange={(e) => setBankBranch(e.target.value)}
              placeholder="مرکزی کد ۲۱۴"
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">شماره حساب (اختیاری)</span>
          <input
            type="text"
            dir="ltr"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            placeholder="1029384756"
            className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[13px] tabular-nums"
          />
        </label>
      </section>

      {/* Section 2: Issuer & Dates */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold text-light-primary dark:text-dark-primary">
          صادرکننده و تاریخ‌های شمسی
        </h2>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">نام صادرکننده *</span>
            <input
              type="text"
              required
              value={issuerName}
              onChange={(e) => setIssuerName(e.target.value)}
              placeholder="نام شخص یا شرکت"
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">تماس صادرکننده</span>
            <input
              type="tel"
              dir="ltr"
              value={issuerPhone}
              onChange={(e) => setIssuerPhone(e.target.value)}
              placeholder="09121112233"
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[13px] tabular-nums"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <JalaliDatePicker label="تاریخ صدور" value={issueDate} onChange={setIssueDate} required />
          <JalaliDatePicker label="تاریخ دریافت" value={receivedDate} onChange={setReceivedDate} required />
          <JalaliDatePicker label="تاریخ سررسید" value={maturityDate} onChange={setMaturityDate} required />
        </div>

        {!editCheckId && (
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">طرف حساب مرتبط</span>
              <select
                value={relatedType}
                onChange={(e) => setRelatedType(e.target.value as 'NONE' | 'CUSTOMER' | 'COLLEAGUE')}
                className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
              >
                <option value="CUSTOMER">مشتری</option>
                <option value="COLLEAGUE">همکار تجاری</option>
                <option value="NONE">نامشخص / متفرقه</option>
              </select>
            </label>

            {relatedType === 'CUSTOMER' && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">انتخاب مشتری</span>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
                >
                  <option value="">انتخاب کنید...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {relatedType === 'COLLEAGUE' && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium">انتخاب همکار</span>
                <select
                  value={colleagueId}
                  onChange={(e) => setColleagueId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
                >
                  <option value="">انتخاب کنید...</option>
                  {colleagues.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">بابت / هدف چک</span>
            <input
              type="text"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="مثال: قسط قرارداد فروش"
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
            />
          </label>
          {!editCheckId && (
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium">قرارداد اقساطی مرتبط</span>
              <select
                value={contractId}
                onChange={(e) => setContractId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
              >
                <option value="">ندارد</option>
                {contracts.map((ct) => (
                  <option key={ct.id} value={ct.id}>
                    #{ct.contractNumber} — {ct.productDescription}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">توضیحات</span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="یادداشت‌های مربوط به چک..."
            className="w-full px-3 py-2 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px]"
          />
        </label>

        {editCheckId && user.role === 'ACCOUNTANT' && (
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-warning">دلیل درخواست ویرایش (الزامی برای حسابدار) *</span>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="مثال: اصلاح مبلغ بر اساس تصویر واقعی چک"
              className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest border border-warning text-[13px]"
            />
          </label>
        )}
      </section>

      {/* Section 3: Local Device Check Image Storage (IndexedDB) */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-light-primary dark:text-dark-primary">
            تصاویر چک (ذخیره محلی)
          </h2>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-info-container text-on-info-container text-[11px] font-medium">
            <Icon name="smartphone" size={14} />
            <span>فقط روی این دستگاه</span>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="border border-dashed border-light-outline rounded-xl p-4 flex flex-col items-center justify-center gap-2 bg-light-surface-container-low dark:bg-dark-surface-container cursor-pointer hover:bg-light-surface-container">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => setFrontFile(e.target.files?.[0] ?? null)}
            />
            <Icon
              name="add_a_photo"
              size={28}
              className={frontFile ? 'text-success' : 'text-light-primary dark:text-dark-primary'}
            />
            <span className="text-[12px] font-medium">تصویر روی چک</span>
            <span className={`text-[11px] ${frontFile ? 'text-success' : 'text-light-on-surface-variant'}`}>
              {frontFile ? 'انتخاب‌شده (آماده ذخیره)' : 'افزودن یا عکس‌برداری'}
            </span>
          </label>

          <label className="border border-dashed border-light-outline rounded-xl p-4 flex flex-col items-center justify-center gap-2 bg-light-surface-container-low dark:bg-dark-surface-container cursor-pointer hover:bg-light-surface-container">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => setBackFile(e.target.files?.[0] ?? null)}
            />
            <Icon
              name="flip_to_back"
              size={28}
              className={backFile ? 'text-success' : 'text-light-on-surface-variant'}
            />
            <span className="text-[12px] font-medium">تصویر پشت چک</span>
            <span className={`text-[11px] ${backFile ? 'text-success' : 'text-light-on-surface-variant'}`}>
              {backFile ? 'انتخاب‌شده (آماده ذخیره)' : 'افزودن یا عکس‌برداری'}
            </span>
          </label>
        </div>

        <p className="text-[12px] text-light-on-surface-variant">
          تصاویر چک‌ها روی حافظه همین دستگاه (IndexedDB) نگهداری می‌شوند و به‌صورت خودکار به سرور یا سایر دستگاه‌ها ارسال نمی‌گردند.
        </p>
      </section>

      {/* Submit Actions */}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="flex-1 py-3 px-6 rounded-lg bg-light-primary text-light-on-primary text-[14px] font-semibold hover:bg-light-primary-container transition-colors disabled:opacity-60"
        >
          {saving ? 'در حال ذخیره...' : editCheckId ? 'ذخیره تغییرات' : 'ثبت و ذخیره چک'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="py-3 px-5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[14px] font-medium"
        >
          انصراف
        </button>
      </div>
    </form>
  );
}
