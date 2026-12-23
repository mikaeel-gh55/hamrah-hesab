// Pure TypeScript Jalali (Solar Hijri) <-> Gregorian conversion utilities
// No external dependencies, works identically in Node.js, browser, and tests.

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export const JALALI_MONTH_NAMES = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export const JALALI_WEEKDAY_NAMES = [
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
  'شنبه',
];

export function toPersianDigits(input: string | number | bigint): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function toEnglishDigits(input: string): string {
  let out = input;
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(PERSIAN_DIGITS[i], String(i)).replaceAll(ARABIC_DIGITS[i], String(i));
  }
  return out;
}

function div(a: number, b: number): number {
  return Math.trunc(a / b);
}

function mod(a: number, b: number): number {
  return a - Math.trunc(a / b) * b;
}

// Breaks and JDN conversion (standard Jalaali algorithm)
const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394,
  2456, 3178,
];

function jalCal(jy: number) {
  const bl = BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jump = 0;

  if (jy < jp || jy >= BREAKS[bl - 1]) {
    throw new Error(`Invalid Jalali year: ${jy}`);
  }

  for (let i = 1; i < bl; i++) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }

  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) {
    leapJ += 1;
  }

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  if (jump - n < 6) {
    n = n - jump + div(jump + 4, 33) * 33;
  }
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;

  return { leap, gy, march };
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn: number): { jy: number; jm: number; jd: number } {
  const { gy } = d2g(jdn);
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;

  if (k >= 0) {
    if (k <= 185) {
      return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

export function isValidJalaliDate(jy: number, jm: number, jd: number): boolean {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return false;
  if (jy < 1300 || jy > 1550) return false;
  if (jm < 1 || jm > 12) return false;
  const maxDay = getJalaliMonthLength(jy, jm);
  return jd >= 1 && jd <= maxDay;
}

export function getJalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return jalCal(jy).leap === 0 ? 30 : 29;
}

export function gregorianToJalali(gy: number, gm: number, gd: number): { jy: number; jm: number; jd: number } {
  return d2j(g2d(gy, gm, gd));
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): { gy: number; gm: number; gd: number } {
  if (!isValidJalaliDate(jy, jm, jd)) {
    throw new Error(`تاریخ شمسی نامعتبر است: ${jy}/${jm}/${jd}`);
  }
  return d2g(j2d(jy, jm, jd));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isoToJalaliString(isoDate: string | Date | null | undefined, usePersianDigits = true): string {
  if (!isoDate) return '—';
  let gy: number;
  let gm: number;
  let gd: number;

  if (isoDate instanceof Date) {
    gy = isoDate.getFullYear();
    gm = isoDate.getMonth() + 1;
    gd = isoDate.getDate();
  } else {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
    if (!m) return String(isoDate);
    gy = Number(m[1]);
    gm = Number(m[2]);
    gd = Number(m[3]);
  }

  const { jy, jm, jd } = gregorianToJalali(gy, gm, gd);
  const str = `${jy}/${pad2(jm)}/${pad2(jd)}`;
  return usePersianDigits ? toPersianDigits(str) : str;
}

export function isoToJalaliWithWeekday(isoDate: string | Date): string {
  const date = isoDate instanceof Date ? isoDate : parseIsoDate(isoDate);
  const weekday = JALALI_WEEKDAY_NAMES[date.getDay()];
  const formatted = isoToJalaliString(date, true);
  return `${weekday} ${formatted}`;
}

export function isoToJalaliMonthYear(isoDate: string | Date): string {
  const date = isoDate instanceof Date ? isoDate : parseIsoDate(isoDate);
  const { jy, jm } = gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return `${JALALI_MONTH_NAMES[jm - 1]} ${toPersianDigits(jy)}`;
}

export function jalaliStringToIso(jalaliInput: string): string {
  const cleaned = toEnglishDigits(jalaliInput.trim()).replaceAll('-', '/');
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(cleaned);
  if (!m) {
    throw new Error('فرمت تاریخ شمسی باید به صورت ۱۴۰۳/۱۰/۰۵ باشد.');
  }
  const jy = Number(m[1]);
  const jm = Number(m[2]);
  const jd = Number(m[3]);
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  return `${gy}-${pad2(gm)}-${pad2(gd)}`;
}

export function parseIsoDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return new Date(iso);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function addMonthsJalaliIso(iso: string, months: number): string {
  const d = parseIsoDate(iso);
  const j = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const totalMonths = (j.jy * 12 + (j.jm - 1)) + months;
  const targetJy = Math.floor(totalMonths / 12);
  const targetJm = (totalMonths % 12) + 1;
  const maxDay = getJalaliMonthLength(targetJy, targetJm);
  const targetJd = Math.min(j.jd, maxDay);
  const g = jalaliToGregorian(targetJy, targetJm, targetJd);
  return `${g.gy}-${pad2(g.gm)}-${pad2(g.gd)}`;
}

export function formatJalaliTimestamp(ts: string | Date | null | undefined): string {
  if (!ts) return '—';
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = isoToJalaliString(d, true);
  const timePart = toPersianDigits(`${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
  return `${datePart} — ${timePart}`;
}
