import React, { useEffect, useState } from 'react';
import { Icon, StatusBadge, LoadingState, Banner, Modal } from '../components/UI.tsx';
import { apiRequest, apiPost, apiDelete, apiPatch } from '../lib/api.ts';
import {
  getLocalCheckImages,
  saveLocalCheckImage,
  deleteLocalCheckImage,
  type LocalCheckImageRecord,
  type ImageSide,
} from '../lib/localImages.ts';
import { formatToman } from '../shared/money.ts';
import { isoToJalaliString, formatJalaliTimestamp, toPersianDigits } from '../shared/jalali.ts';
import {
  CHECK_STATUS_LABELS,
  INVESTOR_CONFIRMATION_LABELS,
  type AuthUser,
  type CheckStatus,
  type InvestorConfirmationStatus,
} from '../shared/types.ts';

interface CheckDetail {
  id: number;
  checkNumber: string;
  sayadId: string | null;
  issuerName: string;
  issuerPhone: string | null;
  bankName: string;
  bankBranch: string | null;
  accountNumber: string | null;
  amount: string;
  issueDate: string;
  maturityDate: string;
  receivedDate: string;
  purpose: string | null;
  notes: string | null;
  status: CheckStatus;
  customerName: string | null;
  colleagueName: string | null;
  assignment: {
    id: number;
    investorName: string | null;
    cashAdvance: string;
    investorProfit: string;
    assignmentDate: string;
    settlementTerms: string | null;
    status: string;
    physicalHandedOver: boolean;
    physicalHandedOverAt: string | null;
    investorConfirmationStatus?: InvestorConfirmationStatus;
    investorConfirmedAt?: string | null;
    investorConfirmationNote?: string | null;
  } | null;
  history: {
    id: number;
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    changedByName: string | null;
    createdAt: string;
  }[];
}

export function CheckDetailsScreen({
  user,
  checkId,
  onEdit,
  onAssign,
  onOpenBounced,
  onDeleted,
}: {
  user: AuthUser;
  checkId: number;
  onEdit: () => void;
  onAssign: () => void;
  onOpenBounced: () => void;
  onDeleted: (msg: string) => void;
}) {
  const [check, setCheck] = useState<CheckDetail | null>(null);
  const [frontImg, setFrontImg] = useState<LocalCheckImageRecord | null>(null);
  const [backImg, setBackImg] = useState<LocalCheckImageRecord | null>(null);
  const [side, setSide] = useState<ImageSide>('front');
  const [zoomOpen, setZoomOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');

  const load = async () => {
    setError(null);
    try {
      const [detailRes, imgs] = await Promise.all([
        apiRequest<{ check: CheckDetail }>(`/api/checks/${checkId}`),
        getLocalCheckImages(checkId).catch(() => ({ front: null, back: null })),
      ]);
      setCheck(detailRes.check);
      setFrontImg(imgs.front);
      setBackImg(imgs.back);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت جزئیات چک.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [checkId]);

  const handleImageUpload = async (targetSide: ImageSide, file: File) => {
    try {
      const rec = await saveLocalCheckImage(checkId, targetSide, file);
      await apiPatch(`/api/checks/${checkId}/image-refs`, {
        [targetSide === 'front' ? 'frontImageRef' : 'backImageRef']: rec.fileName,
      });
      if (targetSide === 'front') setFrontImg(rec);
      else setBackImg(rec);
      setNotice('تصویر با موفقیت به‌صورت محلی روی همین دستگاه ذخیره شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تصویر محلی.');
    }
  };

  const handleImageDelete = async (targetSide: ImageSide) => {
    await deleteLocalCheckImage(checkId, targetSide);
    await apiPatch(`/api/checks/${checkId}/image-refs`, {
      [targetSide === 'front' ? 'frontImageRef' : 'backImageRef']: null,
    });
    if (targetSide === 'front') setFrontImg(null);
    else setBackImg(null);
    setNotice('تصویر محلی از حافظه دستگاه حذف شد.');
  };

  const handleCollect = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/api/checks/${checkId}/collect`, {});
      setNotice('وصول چک با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت وصول.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCheck = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiDelete<{ requiresApproval?: boolean; message?: string }>(
        `/api/checks/${checkId}`,
        { reason: deleteReason.trim() || 'حذف چک' },
      );
      setDeleteOpen(false);
      onDeleted(res.requiresApproval ? res.message ?? 'درخواست حذف ارسال شد.' : 'چک با موفقیت حذف شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف چک.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="در حال دریافت جزئیات چک..." />;
  if (error && !check) return <Banner tone="error">{error}</Banner>;
  if (!check) return null;

  const activeImg = side === 'front' ? frontImg : backImg;

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {/* Summary Header Card (Exact Stitch) */}
      <section className="bg-light-primary text-light-on-primary rounded-2xl p-6 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[14px] text-light-on-primary-container">{check.issuerName}</span>
          <StatusBadge tone={check.status === 'BOUNCED' ? 'error' : check.status === 'COLLECTED' || check.status === 'SETTLED' ? 'success' : 'warning'}>
            {CHECK_STATUS_LABELS[check.status]}
          </StatusBadge>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-[28px] font-bold tabular-nums">{formatToman(check.amount)}</span>
          <span className="text-[14px] text-light-on-primary-container">تومان</span>
        </div>
        <div className="pt-3 border-t border-light-primary-container flex items-center justify-between text-[12px] text-light-on-primary-container">
          <span className="tabular-nums">سررسید: {isoToJalaliString(check.maturityDate)}</span>
          <span className="font-mono tabular-nums" dir="ltr">
            {check.sayadId || 'بدون صیاد'}
          </span>
        </div>
      </section>

      {/* Quick Actions */}
      <section className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={onAssign}
          className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-3 flex flex-col items-center gap-1 hover:border-light-primary"
        >
          <Icon name="person_add" size={22} className="text-light-primary dark:text-dark-primary" />
          <span className="text-[11px] font-medium">واگذاری</span>
        </button>
        <button
          type="button"
          disabled={busy || check.status === 'COLLECTED' || check.status === 'SETTLED'}
          onClick={handleCollect}
          className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-3 flex flex-col items-center gap-1 hover:border-success disabled:opacity-50"
        >
          <Icon name="check_circle" size={22} className="text-success" />
          <span className="text-[11px] font-medium">ثبت وصول</span>
        </button>
        <button
          type="button"
          onClick={onOpenBounced}
          className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-3 flex flex-col items-center gap-1 hover:border-light-error"
        >
          <Icon name="report" size={22} className="text-light-error" />
          <span className="text-[11px] font-medium text-light-error">برگشتی</span>
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-3 flex flex-col items-center gap-1 hover:border-light-primary"
        >
          <Icon name="edit" size={22} className="text-info" />
          <span className="text-[11px] font-medium">ویرایش</span>
        </button>
      </section>

      {/* Local Check Image Viewer (IndexedDB) */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">نمایشگر تصویر چک</h2>
          <StatusBadge tone={frontImg || backImg ? 'success' : 'neutral'}>
            <Icon name="smartphone" size={13} />
            <span>ذخیره محلی دستگاه</span>
          </StatusBadge>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
          <button
            type="button"
            onClick={() => setSide('front')}
            className={`py-1.5 rounded-md text-[12px] font-medium ${
              side === 'front' ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
            }`}
          >
            روی چک ({frontImg ? 'موجود' : 'ندارد'})
          </button>
          <button
            type="button"
            onClick={() => setSide('back')}
            className={`py-1.5 rounded-md text-[12px] font-medium ${
              side === 'back' ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
            }`}
          >
            پشت چک ({backImg ? 'موجود' : 'ندارد'})
          </button>
        </div>

        {activeImg ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              className="rounded-xl overflow-hidden border border-light-outline-variant bg-light-surface-container"
            >
              <img
                src={activeImg.dataUrl}
                alt={`تصویر ${side === 'front' ? 'روی' : 'پشت'} چک ${check.checkNumber}`}
                className="w-full max-h-56 object-contain"
              />
            </button>
            <div className="flex items-center justify-between text-[12px] text-light-on-surface-variant">
              <span>{activeImg.fileName} • {Math.round(activeImg.sizeBytes / 1024)} KB</span>
              <div className="flex items-center gap-3">
                <label className="text-light-primary cursor-pointer font-medium hover:underline">
                  جایگزینی
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleImageUpload(side, f);
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleImageDelete(side)}
                  className="text-light-error font-medium hover:underline"
                >
                  حذف تصویر
                </button>
              </div>
            </div>
          </div>
        ) : (
          <label className="bg-light-surface-container dark:bg-dark-surface-container border border-dashed border-light-outline-variant rounded-xl p-6 flex flex-col items-center justify-center gap-2 cursor-pointer text-center hover:bg-light-surface-container-high">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImageUpload(side, f);
              }}
            />
            <Icon name="add_a_photo" size={32} className="text-light-primary" />
            <span className="text-[13px] font-medium">
              افزودن تصویر {side === 'front' ? 'روی' : 'پشت'} چک
            </span>
            <span className="text-[11px] text-light-on-surface-variant">
              این تصویر فقط در حافظه این دستگاه ذخیره می‌شود.
            </span>
          </label>
        )}
      </section>

      {/* Check Metadata */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold">مشخصات کامل</h2>
        <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-[13px]">
          <div>
            <dt className="text-[11px] text-light-on-surface-variant">بانک و شعبه</dt>
            <dd className="font-medium">{check.bankName} {check.bankBranch ? `• ${check.bankBranch}` : ''}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-light-on-surface-variant">شماره چک</dt>
            <dd className="font-mono tabular-nums" dir="ltr">{check.checkNumber}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-light-on-surface-variant">تاریخ صدور / دریافت</dt>
            <dd className="tabular-nums">{isoToJalaliString(check.issueDate)} — {isoToJalaliString(check.receivedDate)}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-light-on-surface-variant">طرف حساب مرتبط</dt>
            <dd className="font-medium text-light-primary dark:text-dark-primary">
              {check.customerName ? `مشتری: ${check.customerName}` : check.colleagueName ? `همکار: ${check.colleagueName}` : '—'}
            </dd>
          </div>
          {check.assignment && (
            <div className="col-span-2 pt-2 border-t border-light-outline-variant flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <dt className="text-[11px] text-light-on-surface-variant">واگذاری به سرمایه‌گذار</dt>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <StatusBadge tone={check.assignment.physicalHandedOver ? 'success' : 'warning'}>
                    <Icon name={check.assignment.physicalHandedOver ? 'lock' : 'pending_actions'} size={12} />
                    <span>
                      {check.assignment.physicalHandedOver
                        ? `لاشه تحویل شده${check.assignment.physicalHandedOverAt ? ` (${isoToJalaliString(check.assignment.physicalHandedOverAt)})` : ''}`
                        : 'لاشه چک هنوز تحویل نشده'}
                    </span>
                  </StatusBadge>
                  {check.assignment.investorConfirmationStatus && (
                    <StatusBadge
                      tone={
                        check.assignment.investorConfirmationStatus === 'CONFIRMED'
                          ? 'success'
                          : check.assignment.investorConfirmationStatus === 'DISPUTED'
                            ? 'error'
                            : 'neutral'
                      }
                    >
                      <span>{INVESTOR_CONFIRMATION_LABELS[check.assignment.investorConfirmationStatus]}</span>
                    </StatusBadge>
                  )}
                </div>
              </div>
              <dd className="text-[13px] font-medium tabular-nums">
                {check.assignment.investorName} • نقدی: {formatToman(check.assignment.cashAdvance)} + سود: {formatToman(check.assignment.investorProfit)} تومان
              </dd>
              {check.assignment.investorConfirmationNote && (
                <div
                  className={`text-[11px] rounded-lg px-2.5 py-1.5 ${
                    check.assignment.investorConfirmationStatus === 'DISPUTED'
                      ? 'bg-light-error-container/50 text-light-on-error-container'
                      : 'bg-success-container/50 text-on-success-container'
                  }`}
                >
                  یادداشت سرمایه‌گذار: {check.assignment.investorConfirmationNote}
                </div>
              )}
              {check.assignment.status === 'ACTIVE' && !check.assignment.physicalHandedOver && (
                <button
                  type="button"
                  onClick={onAssign}
                  className="self-start text-[12px] font-medium text-light-primary dark:text-dark-primary hover:underline inline-flex items-center gap-1"
                >
                  <Icon name="edit" size={15} />
                  <span>اصلاح، لغو یا ثبت تحویل لاشه چک</span>
                </button>
              )}
            </div>
          )}
          <div className="col-span-2 pt-2 border-t border-light-outline-variant">
            <dt className="text-[11px] text-light-on-surface-variant">بابت و توضیحات</dt>
            <dd>{check.purpose || check.notes || '—'}</dd>
          </div>
        </dl>
      </section>

      {/* Status History */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold">تاریخچه وضعیت چک</h2>
        <ul className="flex flex-col gap-3">
          {check.history.map((h) => (
            <li key={h.id} className="flex items-start gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-light-primary mt-1.5 shrink-0" />
              <div className="flex flex-col">
                <span className="text-[13px] font-medium">
                  {CHECK_STATUS_LABELS[h.toStatus as CheckStatus] ?? h.toStatus}
                  {h.reason ? ` — ${h.reason}` : ''}
                </span>
                <span className="text-[11px] text-light-on-surface-variant tabular-nums">
                  {formatJalaliTimestamp(h.createdAt)} • توسط {h.changedByName || 'سیستم'}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Delete / Request Deletion */}
      <button
        type="button"
        onClick={() => setDeleteOpen(true)}
        className="w-full py-2.5 px-4 rounded-lg border border-light-error text-light-error text-[13px] font-medium hover:bg-light-error-container/50 transition-colors"
      >
        {user.role === 'ADMIN' ? 'حذف چک' : 'ارسال درخواست حذف چک (نیازمند تایید مدیر)'}
      </button>

      {/* Image Zoom Modal */}
      <Modal open={zoomOpen} onClose={() => setZoomOpen(false)} title={`تصویر چک #${toPersianDigits(check.checkNumber)}`} maxWidth="max-w-2xl">
        {activeImg && (
          <img
            src={activeImg.dataUrl}
            alt="بزرگ‌نمایی چک"
            className="w-full max-h-[75vh] object-contain rounded-lg"
          />
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title={user.role === 'ADMIN' ? 'تایید حذف چک' : 'درخواست حذف چک'}>
        <p className="text-[13px] text-light-on-surface-variant">
          {user.role === 'ADMIN'
            ? 'آیا از حذف این چک اطمینان دارید؟ سابقه عملیات در گزارش ممیزی ثبت خواهد شد.'
            : 'این درخواست جهت بررسی و تایید برای مدیر کسب‌وکار ارسال می‌شود.'}
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">دلیل حذف *</span>
          <input
            type="text"
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
            placeholder="مثال: ثبت تکراری توسط مشتری"
            className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[13px]"
          />
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy || !deleteReason.trim()}
            onClick={handleDeleteCheck}
            className="flex-1 py-2.5 rounded-lg bg-light-error text-white text-[13px] font-semibold disabled:opacity-50"
          >
            {user.role === 'ADMIN' ? 'حذف نهایی' : 'ارسال درخواست'}
          </button>
          <button
            type="button"
            onClick={() => setDeleteOpen(false)}
            className="flex-1 py-2.5 rounded-lg border border-light-outline-variant text-[13px]"
          >
            انصراف
          </button>
        </div>
      </Modal>
    </div>
  );
}
