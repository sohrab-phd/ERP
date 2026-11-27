import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatJalaliDate,
  jalaliMonthLength,
  jalaliWeekday,
  parseJalaliDate,
  shiftJalaliDays,
  shiftJalaliMonths,
} from '../../src/operator/jalali-picker.js';
import { parseJalaliDate as serverDate } from '../../src/modules/procurement/index.js';

await test('browser calendar admits the same month boundaries as Procurement for the full profile', () => {
  for (let year = 1206; year <= 1498; year++) {
    for (let month = 1; month <= 12; month++) {
      const length = jalaliMonthLength(year, month);
      const last = formatJalaliDate({ year, month, day: length });
      const after = formatJalaliDate({ year, month, day: length + 1 });
      assert.deepEqual(parseJalaliDate(last), serverDate(last));
      assert.equal(parseJalaliDate(after), undefined);
      assert.throws(() => serverDate(after));
    }
  }
  for (const invalid of [
    '1205-12-29',
    '1499-01-01',
    '1405-00-01',
    '1405-08-00',
    '۱۴۰۵-۰۸-۱۴',
    '1405-8-14',
    '1405-08-14\n',
    '1405-08-14T00:00:00Z',
  ]) {
    assert.equal(parseJalaliDate(invalid), undefined);
    assert.throws(() => serverDate(invalid));
  }
});

await test('the demo date round-trips as the original Jalali lexeme and aligns to Thursday', () => {
  const nowruz = parseJalaliDate('1405-01-01')!;
  const firstAban = parseJalaliDate('1405-08-01')!;
  const demo = parseJalaliDate('1405-08-14')!;
  assert.equal(jalaliWeekday(nowruz), 0);
  assert.equal(jalaliWeekday(firstAban), 6);
  assert.equal(jalaliWeekday(demo), 5);
  assert.equal(formatJalaliDate(demo), '1405-08-14');
  assert.equal(formatJalaliDate(shiftJalaliDays(demo, 7)!), '1405-08-21');
});

await test('calendar day movement crosses leap Esfand and 30/31 day month boundaries', () => {
  for (const [from, to] of [
    ['1403-12-29', '1403-12-30'],
    ['1403-12-30', '1404-01-01'],
    ['1404-12-29', '1405-01-01'],
    ['1405-06-31', '1405-07-01'],
    ['1405-07-30', '1405-08-01'],
  ] as const) {
    const date = parseJalaliDate(from)!;
    const next = shiftJalaliDays(date, 1)!;
    assert.equal(formatJalaliDate(next), to);
    assert.deepEqual(shiftJalaliDays(next, -1), date);
    assert.equal(jalaliWeekday(next), (jalaliWeekday(date) + 1) % 7);
  }
  assert.equal(shiftJalaliDays(parseJalaliDate('1206-01-01')!, -1), undefined);
  assert.equal(shiftJalaliDays(parseJalaliDate('1498-12-30')!, 1), undefined);
});

await test('month and year movement keeps the view inside the profile and available day range', () => {
  assert.equal(
    formatJalaliDate(shiftJalaliMonths(parseJalaliDate('1405-06-31')!, 1)!),
    '1405-07-30',
  );
  assert.equal(
    formatJalaliDate(shiftJalaliMonths(parseJalaliDate('1403-12-30')!, 12)!),
    '1404-12-29',
  );
  assert.equal(shiftJalaliMonths(parseJalaliDate('1206-01-01')!, -1), undefined);
  assert.equal(shiftJalaliMonths(parseJalaliDate('1498-12-30')!, 1), undefined);
});
