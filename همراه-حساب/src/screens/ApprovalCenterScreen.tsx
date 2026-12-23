import React, { useEffect, useState } from 'react';
import {
  Icon,
  StatusBadge,
  LoadingState,
  EmptyState,
  Banner,
} from '../components/UI.tsx';
import { apiRequest, apiPost } from '../lib/api.ts';
import { formatJalaliTimestamp, toPersianDigits } from '../shared/jalali.ts';
import { OPERATION_TYPE_LABELS, type ApprovalStatus, type AuthUser } from '../shared/types.ts';

interface ApprovalRow {
  id: number;
  requestedByName: string;
  operationType: string;
  targetTable: string;
  targetId: number | null;
  summary: string;
  originalData: Record<string, unknown> | null;
  proposedData: Record<string, unknown> | null;
  reason: string;
  status: ApprovalStatus;
  decidedByName: string | null;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export function ApprovalCenterScreen({
  user,
  onCountChanged,
}: {
  user: AuthUser;
  onCountChanged?: (pending: number) => void;
}) {
  const [tab, setTab] = useState<ApprovalStatus>('PENDING');
  const [items, setItems] = useState<ApprovalRow[]>([]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ approvals: ApprovalRow[] }>('/api/approvals');
      setItems(res.approvals);
      const pendingCount = res.approvals.filter((a) => a.status === 'PENDING').length;
      onCountChanged?.(pendingCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت مرکز تاییدها.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleDecide = async (id: number, decision: 'APPROVED' | 'REJECTED') => {
    setBusyId(id);
    setError(null);
    try {
      await apiPost(`/api/approvals/${id}/decide`, {
        decision,
        decisionNote: (notes[id] ?? '').trim(),
      });
      setNotice(
        decision === 'APPROVED'
          ? 'درخواست تایید و با موفقیت به‌صورت تراکنشی اعمال شد.'
          : 'درخواست رد شد و رکورد مالی اصلی دست‌نخورده باقی ماند.',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تصمیم.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <LoadingState text="در حال دریافت درخواست‌های تایید..." />;

  const filtered = items.filter((i) => i.status === tab);

  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant">
        {(
          [
            ['PENDING', `در انتظار (${toPersianDigits(items.filter((i) => i.status === 'PENDING').length)})`],
            ['APPROVED', `تایید شده (${toPersianDigits(items.filter((i) => i.status === 'APPROVED').length)})`],
            ['REJECTED', `رد شده (${toPersianDigits(items.filter((i) => i.status === 'REJECTED').length)})`],
          ] as [ApprovalStatus, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-2 rounded-lg text-[12px] font-medium ${
              tab === id ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon="verified_user" title="درخواستی در این بخش وجود ندارد" />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((a) => (
            <div
              key={a.id}
              className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[15px] font-semibold">
                    {OPERATION_TYPE_LABELS[a.operationType] ?? a.operationType}
                  </div>
                  <div className="text-[13px] text-light-on-surface-variant">{a.summary}</div>
                  <div className="text-[11px] text-light-on-surface-variant mt-0.5 tabular-nums">
                    درخواست‌دهنده: {a.requestedByName} • {formatJalaliTimestamp(a.createdAt)}
                  </div>
                </div>
                <StatusBadge
                  tone={a.status === 'APPROVED' ? 'success' : a.status === 'REJECTED' ? 'error' : 'warning'}
                >
                  {a.status === 'APPROVED' ? 'تاییدشده' : a.status === 'REJECTED' ? 'ردشده' : 'در انتظار'}
                </StatusBadge>
              </div>

              <div className="text-[12px] bg-light-surface-container-low dark:bg-dark-surface-container rounded-lg p-2.5">
                <span className="font-semibold">دلیل درخواست:</span> {a.reason}
              </div>

              {/* Original vs Proposed Visual Comparison */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg border border-light-outline-variant p-2.5">
                  <span className="font-semibold text-light-on-surface-variant block mb-1">مقادیر فعلی (اصلی)</span>
                  <pre dir="ltr" className="font-mono whitespace-pre-wrap break-all text-[11px] text-light-on-surface-variant">
                    {a.originalData ? JSON.stringify(a.originalData, null, 2) : '—'}
                  </pre>
                </div>
                <div className="rounded-lg border border-info/40 bg-info-container/25 p-2.5">
                  <span className="font-semibold text-info block mb-1">تغییرات پیشنهادی</span>
                  <pre dir="ltr" className="font-mono whitespace-pre-wrap break-all text-[11px]">
                    {a.proposedData ? JSON.stringify(a.proposedData, null, 2) : '—'}
                  </pre>
                </div>
              </div>

              {a.status === 'PENDING' && user.role === 'ADMIN' && (
                <div className="flex flex-col gap-2 pt-2 border-t border-light-outline-variant">
                  <input
                    type="text"
                    value={notes[a.id] ?? ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [a.id]: e.target.value }))}
                    placeholder="یادداشت تصمیم مدیر (اختیاری)..."
                    className="w-full px-3 py-2 rounded-lg border border-light-outline-variant text-[12px]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => handleDecide(a.id, 'APPROVED')}
                      className="flex-1 py-2.5 rounded-lg bg-success text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-50"
                    >
                      <Icon name="check" size={18} />
                      <span>تایید و اجرا</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => handleDecide(a.id, 'REJECTED')}
                      className="flex-1 py-2.5 rounded-lg border border-light-error text-light-error text-[13px] font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-50"
                    >
                      <Icon name="close" size={18} />
                      <span>رد درخواست</span>
                    </button>
                  </div>
                </div>
              )}

              {a.status !== 'PENDING' && (
                <div className="text-[11px] text-light-on-surface-variant border-t border-light-outline-variant pt-2 tabular-nums">
                  بررسی توسط: {a.decidedByName || '—'}
                  {a.decidedAt ? ` • ${formatJalaliTimestamp(a.decidedAt)}` : ''}
                  {a.decisionNote ? ` • یادداشت: ${a.decisionNote}` : ''}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
