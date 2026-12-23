import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gregorianToJalali,
  jalaliToGregorian,
  isoToJalaliString,
  getJalaliMonthLength,
  addMonthsJalaliIso,
  toPersianDigits,
  toEnglishDigits,
} from '../src/shared/jalali.ts';

test('Jalali <-> Gregorian Nowruz roundtrip conversions', () => {
  const j = gregorianToJalali(2025, 3, 21);
  assert.deepEqual(j, { jy: 1404, jm: 1, jd: 1 });
  const g = jalaliToGregorian(1404, 1, 1);
  assert.deepEqual(g, { gy: 2025, gm: 3, gd: 21 });
  assert.equal(isoToJalaliString('2025-03-21'), '۱۴۰۴/۰۱/۰۱');
});

test('Jalali leap year Esfand length and month addition', () => {
  // 1403 is a leap year in the Iranian calendar
  assert.equal(getJalaliMonthLength(1403, 12), 30);
  assert.equal(getJalaliMonthLength(1404, 12), 29);
  const nextMonth = addMonthsJalaliIso('2025-03-21', 1); // 1404-01-01 + 1 month = 1404-02-01
  assert.equal(isoToJalaliString(nextMonth), '۱۴۰۴/۰۲/۰۱');
});

test('Persian and English digit normalization', () => {
  assert.equal(toPersianDigits('1404/01/01'), '۱۴۰۴/۰۱/۰۱');
  assert.equal(toEnglishDigits('۱۴۰۴/۰۱/۰۱'), '1404/01/01');
});
