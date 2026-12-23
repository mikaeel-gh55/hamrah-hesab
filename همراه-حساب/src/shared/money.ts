import { toEnglishDigits, toPersianDigits } from './jalali.ts';

// Strict integer BigInt arithmetic for Toman monetary values (no floating-point math)

export function parseTomanBigInt(value: string | number | bigint | null | undefined): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      throw new Error('مبلغ تومان باید عدد صحیح باشد.');
    }
    return BigInt(value);
  }
  const cleaned = toEnglishDigits(value.trim()).replaceAll(',', '').replaceAll(' ', '');
  if (!/^-?\d+$/.test(cleaned)) {
    throw new Error('فرمت مبلغ نامعتبر است.');
  }
  return BigInt(cleaned);
}

export function formatTomanRaw(value: string | number | bigint | null | undefined): string {
  const n = parseTomanBigInt(value);
  const isNeg = n < 0n;
  const abs = isNeg ? -n : n;
  const withCommas = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return isNeg ? `-${withCommas}` : withCommas;
}

export function formatToman(
  value: string | number | bigint | null | undefined,
  options?: { withUnit?: boolean; persianDigits?: boolean; showPlus?: boolean },
): string {
  const n = parseTomanBigInt(value);
  const isNeg = n < 0n;
  const abs = isNeg ? -n : n;
  const grouped = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = isNeg ? '-' : options?.showPlus && n > 0n ? '+' : '';
  const numStr = options?.persianDigits === false ? `${sign}${grouped}` : toPersianDigits(`${sign}${grouped}`);
  return options?.withUnit ? `${numStr} تومان` : numStr;
}

export function formatCompactToman(value: string | number | bigint | null | undefined): string {
  const n = parseTomanBigInt(value);
  const isNeg = n < 0n;
  const abs = isNeg ? -n : n;
  const sign = isNeg ? '-' : '';
  if (abs >= 1_000_000_000n) {
    const whole = abs / 1_000_000_000n;
    const dec = (abs % 1_000_000_000n) / 100_000_000n;
    return toPersianDigits(dec > 0n ? `${sign}${whole}.${dec} میلیارد` : `${sign}${whole} میلیارد`);
  }
  if (abs >= 1_000_000n) {
    const whole = abs / 1_000_000n;
    const dec = (abs % 1_000_000n) / 100_000n;
    return toPersianDigits(dec > 0n ? `${sign}${whole}.${dec} م` : `${sign}${whole} م`);
  }
  return formatToman(n, { persianDigits: true });
}

// Compute basis-point suggestion using integer arithmetic only (rounds half up)
export function applyRateBps(amount: bigint, rateBps: number): bigint {
  const bps = BigInt(Math.round(rateBps));
  return (amount * bps + 5000n) / 10000n;
}

export function bigintToString(v: bigint | null | undefined): string {
  return (v ?? 0n).toString();
}
