import React, { useEffect, useMemo, useState } from 'react';
import { Icon, StatusBadge, LoadingState, EmptyState, Banner, type BadgeTone } from '../components/UI.tsx';
import { apiRequest } from '../lib/api.ts';
import { getLocalImagePresenceMap } from '../lib/localImages.ts';
import { formatToman } from '../shared/money.ts';
import { isoToJalaliString, toPersianDigits } from '../shared/jalali.ts';
import { CHECK_STATUS_LABELS, type CheckStatus } from '../shared/types.ts';

export interface CheckListItem {
  id: number;
  checkNumber: string;
  sayadId: string | null;
  issuerName: string;
  bankName: string;
  amount: string;
  maturityDate: string;
  receivedDate: string;
  status: CheckStatus;
  customerName: string | null;
  colleagueName: string | null;
  assignment: { investorName: string | null } | null;
  isDueSoon: boolean;
  isOverdue: boolean;
}

const STATUS_TONES: Record<CheckStatus, BadgeTone> = {
  RECEIVED: 'info',
  ASSIGNED: 'info',
  DUE_SOON: 'warning',
  OVERDUE: 'error',
  COLLECTED: 'success',
  BOUNCED: 'error',
  RETURNED: 'neutral',
  SETTLED: 'success',
};

type FilterTab = 'all' | 'dueSoon' | 'overdue' | 'assigned' | 'collected' | 'bounced';

export function CheckListScreen({
  onNewCheck,
  onSelectCheck,
}: {
  onNewCheck: () => void;
  onSelectCheck: (checkId: number) => void;
}) {
  const [checks, setChecks] = useState<CheckListItem[]>([]);
  const [imageMap, setImageMap] = useState<Record<number, { front: boolean; back: boolean }>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [bankFilter, setBankFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ checks: CheckListItem[] }>('/api/checks'),
      getLocalImagePresenceMap().catch(() => ({})),
    ])
      .then(([res, imgMap]) => {
        setChecks(res.checks);
        setImageMap(imgMap);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'خطا در دریافت لیست چک‌ها.'))
      .finally(() => setLoading(false));
  }, []);

  const banks = useMemo(() => {
    return Array.from(new Set(checks.map((c) => c.bankName)));
  }, [checks]);

  const filtered = useMemo(() => {
    return checks.filter((ch) => {
      if (filter === 'dueSoon' && !ch.isDueSoon) return false;
      if (filter === 'overdue' && !ch.isOverdue) return false;
      if (filter === 'assigned' && !ch.assignment) return false;
      if (filter === 'collected' && ch.status !== 'COLLECTED' && ch.status !== 'SETTLED') return false;
      if (filter === 'bounced' && ch.status !== 'BOUNCED') return false;
      if (bankFilter !== 'all' && ch.bankName !== bankFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${ch.checkNumber} ${ch.sayadId ?? ''} ${ch.issuerName} ${ch.bankName} ${ch.customerName ?? ''} ${ch.colleagueName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [checks, filter, bankFilter, search]);

  if (loading) return <LoadingState text="در حال دریافت فهرست چک‌ها..." />;
  if (error) return <Banner tone="error">{error}</Banner>;

  return (
    <div className="flex flex-col gap-4">
      {/* Page Title & Primary CTA (Exact Stitch layout) */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <h2 className="text-[20px] font-bold">مدیریت چک‌ها</h2>
          <span className="text-[12px] text-light-on-surface-variant tabular-nums">
            {toPersianDigits(checks.length)} فقره چک ثبت‌شده
          </span>
        </div>
        <button
          type="button"
          onClick={onNewCheck}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-light-primary text-light-on-primary text-[13px] font-semibold hover:bg-light-primary-container transition-colors whitespace-nowrap shrink-0"
        >
          <Icon name="add" size={18} />
          <span>ثبت چک جدید</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 flex items-center">
          <Icon
            name="search"
            size={20}
            className="text-light-on-surface-variant absolute right-3 pointer-events-none"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="جستجوی چک"
            placeholder="شماره چک، شناسه صیاد یا صادرکننده..."
            className="w-full pr-10 pl-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[13px] focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
          />
        </div>
        {banks.length > 0 && (
          <select
            value={bankFilter}
            onChange={(e) => setBankFilter(e.target.value)}
            aria-label="فیلتر بانک"
            className="px-2.5 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[12px]"
          >
            <option value="all">همه بانک‌ها</option>
            {banks.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1" role="region" aria-label="فیلترهای چک">
        {(
          [
            ['all', `همه (${toPersianDigits(checks.length)})`],
            ['dueSoon', 'نزدیک سررسید'],
            ['overdue', 'معوق'],
            ['assigned', 'واگذارشده'],
            ['collected', 'وصول‌شده'],
            ['bounced', 'برگشتی'],
          ] as [FilterTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap ${
              filter === key
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Check List Cards */}
      {filtered.length === 0 ? (
        <EmptyState
          icon="receipt_long"
          title="چکی یافت نشد"
          description={
            checks.length === 0
              ? 'اولین چک خود را ثبت کنید تا در داشبورد و گزارش‌ها محاسبه شود.'
              : 'با تغییر جستجو یا فیلتر دوباره امتحان کنید.'
          }
          action={
            checks.length === 0 ? (
              <button
                type="button"
                onClick={onNewCheck}
                className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary text-[13px] font-medium"
              >
                ثبت اولین چک
              </button>
            ) : undefined
          }
        />
      ) : (
        <section className="flex flex-col gap-3" aria-label="فهرست چک‌ها">
          {filtered.map((ch) => {
            const img = imageMap[ch.id];
            const hasFront = Boolean(img?.front);
            const hasBack = Boolean(img?.back);
            const displayLabel = ch.isOverdue && ch.status !== 'BOUNCED' ? 'سررسید گذشته' : ch.isDueSoon && ch.status !== 'BOUNCED' ? 'نزدیک سررسید' : CHECK_STATUS_LABELS[ch.status];
            const displayTone: BadgeTone = ch.isOverdue && ch.status !== 'BOUNCED' ? 'error' : ch.isDueSoon && ch.status !== 'BOUNCED' ? 'warning' : STATUS_TONES[ch.status];

            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onSelectCheck(ch.id)}
                className="text-right bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-4 flex flex-col gap-3 hover:border-light-primary transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <h3 className="text-[15px] font-semibold truncate">{ch.issuerName}</h3>
                    <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                      {ch.bankName} • شماره {toPersianDigits(ch.checkNumber)}
                    </span>
                  </div>
                  <StatusBadge tone={displayTone}>{displayLabel}</StatusBadge>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="text-[11px] text-light-on-surface-variant">شناسه صیاد</span>
                    <span className="font-mono text-[12px] tabular-nums" dir="ltr">
                      {ch.sayadId || '—'}
                    </span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span
                      className={`text-[15px] font-semibold tabular-nums ${
                        ch.status === 'COLLECTED' || ch.status === 'SETTLED'
                          ? 'text-success'
                          : ch.status === 'BOUNCED' || ch.isOverdue
                            ? 'text-light-error'
                            : 'text-light-primary dark:text-dark-primary'
                      }`}
                    >
                      {formatToman(ch.amount, { withUnit: true })}
                    </span>
                    <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                      سررسید: {isoToJalaliString(ch.maturityDate)}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2 text-[12px]">
                  <span className={ch.assignment ? 'text-info inline-flex items-center gap-1' : 'text-light-on-surface-variant'}>
                    {ch.assignment ? (
                      <>
                        <Icon name="person" size={16} />
                        <span>واگذارشده به: {ch.assignment.investorName}</span>
                      </>
                    ) : ch.customerName ? (
                      `مشتری: ${ch.customerName}`
                    ) : ch.colleagueName ? (
                      `همکار: ${ch.colleagueName}`
                    ) : (
                      'بدون واگذاری'
                    )}
                  </span>

                  <span
                    className={`inline-flex items-center gap-1 ${
                      hasFront || hasBack ? 'text-success' : 'text-light-on-surface-variant'
                    }`}
                  >
                    <Icon name={hasFront || hasBack ? 'smartphone' : 'image_not_supported'} size={15} />
                    <span>
                      {hasFront && hasBack
                        ? 'تصویر رو و پشت محلی'
                        : hasFront
                          ? 'فقط تصویر رو'
                          : hasBack
                            ? 'فقط تصویر پشت'
                            : 'بدون تصویر محلی'}
                    </span>
                  </span>
                </div>
              </button>
            );
          })}
        </section>
      )}
    </div>
  );
}
