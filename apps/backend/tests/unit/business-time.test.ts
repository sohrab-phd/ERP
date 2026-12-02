import assert from 'node:assert/strict';
import test from 'node:test';
import { formatBusinessTime } from '../../src/operator/business-time.js';

void test('Business dates cross the Tehran day boundary using the Persian calendar without technical disclosures', () => {
  assert.equal(formatBusinessTime('2026-11-27T21:00:00Z'), '۷ آذر ۱۴۰۵، ۰:۳۰');
  assert.equal(formatBusinessTime(), 'ثبت نشده');
  assert.equal(formatBusinessTime('invalid'), 'ثبت نشده');
  assert.doesNotMatch(formatBusinessTime('2026-11-27T21:00:00Z'), /UTC|تهران|2026/);
});
