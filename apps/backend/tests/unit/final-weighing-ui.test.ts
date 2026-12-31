import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finalReferenceLabel } from '../../src/operator/final-weighing.js';

void test('Weighing displays the correct source for mixed production and stock references', () => {
  assert.equal(finalReferenceLabel('MIXED'), 'مجموع وزن خروجی تولید و کالای بسته‌بندی‌شده');
  assert.equal(finalReferenceLabel('PRODUCTION_OUTPUT'), 'وزن خروجی تولید');
  assert.equal(finalReferenceLabel('PACKED_STOCK'), 'وزن کالای بسته‌بندی‌شده');
});
