import React, { useMemo, useState } from 'react';
import {
  gregorianToJalali,
  jalaliToGregorian,
  getJalaliMonthLength,
  JALALI_MONTH_NAMES,
  toPersianDigits,
  toEnglishDigits,
} from '../shared/jalali.ts';

// ── Material Symbols Outlined Icon (exact match to Stitch exports) ──────────
export function Icon({
  name,
  className = '',
  filled = false,
  size = 20,
}: {
  name: string;
  className?: string;
  filled?: boolean;
  size?: number;
}) {
  return (
    <span
      className={`material-symbols-outlined shrink-0 select-none ${className}`}
      style={{
        fontSize: `${size}px`,
        fontVariationSettings: filled ? "'FILL' 1" : "'FILL' 0",
      }}
      aria-hidden="true"
    >
      {name}
    </span>
  );
}

// ── Status Badge ────────────────────────────────────────────────────────────
export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export function StatusBadge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
}) {
  const toneClass: Record<BadgeTone, string> = {
    success: 'bg-success-container text-on-success-container',
    warning: 'bg-warning-container text-on-warning-container',
    error: 'bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container',
    info: 'bg-info-container text-on-info-container',
    neutral: 'bg-light-surface-container text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 ${toneClass[tone]}`}
    >
      {children}
    </span>
  );
}

// ── Modal / Bottom Sheet ────────────────────────────────────────────────────
export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-t-2xl sm:rounded-xl p-5 flex flex-col gap-4`}
      >
        <div className="flex items-center justify-between border-b border-light-outline-variant dark:border-dark-outline-variant pb-3">
          <h3 className="text-[16px] font-semibold text-light-on-surface dark:text-dark-on-surface">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
          >
            <Icon name="close" size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ── Loading & Empty States ──────────────────────────────────────────────────
export function LoadingState({ text = 'در حال دریافت اطلاعات...' }: { text?: string }) {
  return (
    <div className="py-10 flex flex-col items-center justify-center gap-3 text-light-on-surface-variant dark:text-dark-on-surface-variant">
      <div className="w-7 h-7 rounded-full border-2 border-light-primary/25 border-t-light-primary animate-spin" />
      <span className="text-[13px]">{text}</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-6 flex flex-col items-center justify-center text-center gap-2.5">
      <Icon name={icon} size={36} className="text-light-on-surface-variant/60" />
      <div className="text-[15px] font-semibold text-light-on-surface dark:text-dark-on-surface">
        {title}
      </div>
      {description && (
        <p className="text-[13px] text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xs">
          {description}
        </p>
      )}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

// ── Inline Notice / Error Banner ────────────────────────────────────────────
export function Banner({
  tone,
  children,
}: {
  tone: 'error' | 'success' | 'info' | 'warning';
  children: React.ReactNode;
}) {
  const styles = {
    error: 'bg-light-error-container text-light-on-error-container border-light-error/30',
    success: 'bg-success-container text-on-success-container border-success/30',
    info: 'bg-info-container text-on-info-container border-info/30',
    warning: 'bg-warning-container text-on-warning-container border-warning/30',
  };
  return (
    <div className={`px-3.5 py-2.5 rounded-lg border text-[13px] leading-relaxed ${styles[tone]}`}>
      {children}
    </div>
  );
}

// ── Toman Formatted Integer Input (never floats) ────────────────────────────
export function TomanInput({
  value,
  onChange,
  placeholder = 'مثال: 250,000,000',
  className = '',
  id,
  required,
}: {
  value: string;
  onChange: (digitsOnly: string) => void;
  placeholder?: string;
  className?: string;
  id?: string;
  required?: boolean;
}) {
  const digits = toEnglishDigits(value).replace(/[^\d]/g, '');
  const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      dir="ltr"
      required={required}
      value={formatted}
      placeholder={placeholder}
      onChange={(e) => {
        const clean = toEnglishDigits(e.target.value).replace(/[^\d]/g, '');
        onChange(clean);
      }}
      className={`w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-mono text-[13px] tabular-nums focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary ${className}`}
    />
  );
}

// ── Jalali (Persian) Date Picker storing ISO YYYY-MM-DD internally ──────────
export function JalaliDatePicker({
  label,
  value,
  onChange,
  required,
}: {
  label?: string;
  value: string; // ISO YYYY-MM-DD
  onChange: (iso: string) => void;
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);

  const initialJ = useMemo(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
    if (m) {
      return gregorianToJalali(Number(m[1]), Number(m[2]), Number(m[3]));
    }
    const now = new Date();
    return gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }, [value]);

  const [viewYear, setViewYear] = useState(initialJ.jy);
  const [viewMonth, setViewMonth] = useState(initialJ.jm);

  const daysInMonth = getJalaliMonthLength(viewYear, viewMonth);
  const displayValue = `${toPersianDigits(initialJ.jy)}/${toPersianDigits(String(initialJ.jm).padStart(2, '0'))}/${toPersianDigits(String(initialJ.jd).padStart(2, '0'))}`;

  const selectDay = (day: number) => {
    const g = jalaliToGregorian(viewYear, viewMonth, day);
    const iso = `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
    onChange(iso);
    setOpen(false);
  };

  const prevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      {label && (
        <span className="text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface">
          {label}
          {required && <span className="text-light-error mr-0.5">*</span>}
        </span>
      )}
      <button
        type="button"
        onClick={() => {
          setViewYear(initialJ.jy);
          setViewMonth(initialJ.jm);
          setOpen(true);
        }}
        className="w-full px-3 py-2.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-[13px] tabular-nums flex items-center justify-between gap-2 hover:border-light-primary focus:outline-none focus:border-light-primary"
      >
        <span>{displayValue}</span>
        <Icon name="calendar_month" size={18} className="text-light-primary dark:text-dark-primary" />
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="انتخاب تاریخ شمسی" maxWidth="max-w-xs">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={prevMonth}
            className="w-9 h-9 rounded-lg border border-light-outline-variant flex items-center justify-center hover:bg-light-surface-container"
            aria-label="ماه قبل"
          >
            <Icon name="chevron_right" size={20} />
          </button>
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <span>{JALALI_MONTH_NAMES[viewMonth - 1]}</span>
            <select
              value={viewYear}
              onChange={(e) => setViewYear(Number(e.target.value))}
              className="bg-transparent border border-light-outline-variant rounded px-1.5 py-0.5 text-[13px] tabular-nums"
            >
              {Array.from({ length: 16 }, (_, idx) => 1398 + idx).map((y) => (
                <option key={y} value={y}>
                  {toPersianDigits(y)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={nextMonth}
            className="w-9 h-9 rounded-lg border border-light-outline-variant flex items-center justify-center hover:bg-light-surface-container"
            aria-label="ماه بعد"
          >
            <Icon name="chevron_left" size={20} />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1.5 pt-2">
          {Array.from({ length: daysInMonth }, (_, idx) => {
            const d = idx + 1;
            const isSelected = viewYear === initialJ.jy && viewMonth === initialJ.jm && d === initialJ.jd;
            return (
              <button
                key={d}
                type="button"
                onClick={() => selectDay(d)}
                className={`h-9 rounded-lg text-[13px] tabular-nums transition-colors ${
                  isSelected
                    ? 'bg-light-primary text-light-on-primary font-semibold'
                    : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:bg-light-primary/15'
                }`}
              >
                {toPersianDigits(d)}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            const now = new Date();
            const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            onChange(iso);
            setOpen(false);
          }}
          className="w-full py-2 rounded-lg bg-light-surface-container-low text-light-primary text-[13px] font-medium hover:bg-light-surface-container"
        >
          انتخاب امروز
        </button>
      </Modal>
    </div>
  );
}
