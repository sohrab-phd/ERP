import assert from 'node:assert/strict';
import test from 'node:test';
import type { JsonObject } from '@navard/shared-kernel';
import {
  salesDraftIssues,
  serializeSalesRegistrationLine,
  type SalesDraftLine,
} from '../../src/operator/sales.js';
import { parseSalesOrderInput } from '../../src/modules/sales/index.js';

const customerId = '11111111-1111-4111-8111-111111111111';
function line(): SalesDraftLine {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    type: 'SHEET',
    description: 'شرح فنی و شرایط تحویل سفارش',
    demandedKg: '',
    allowPartialShipment: 'false',
    pieces: {
      count: '12',
      dimensions: { thickness: '1', width: '500', length: '1000' },
      grade: '',
      delivery: '',
    },
  };
}
function admit(value: SalesDraftLine) {
  const item = serializeSalesRegistrationLine(value);
  const payload = JSON.parse(JSON.stringify({ customerId, items: [item] })) as JsonObject;
  return { item, parsed: parseSalesOrderInput(payload) };
}
void test('A registration with untouched optional fields advances through the real Sales line contract', () => {
  const value = line();
  assert.deepEqual(salesDraftIssues([value]), []);
  const { item, parsed } = admit(value);
  assert.equal(Object.hasOwn(item, 'grade'), false);
  assert.equal(Object.hasOwn(item, 'deliveryInstructions'), false);
  assert.equal(parsed.items[0]?.requestedPieces, '12');
  assert.equal(value.pieces?.delivery, '');
  assert.equal(parsed.items[0]?.allowPartialShipment, false);
});
void test('An optional empty coil length is omitted without losing entered dimensions or notes', () => {
  const value = line();
  value.type = 'COIL';
  value.pieces!.dimensions.length = '';
  value.pieces!.grade = 'ST37';
  value.pieces!.delivery = 'تحویل با بسته‌بندی مجزا';
  const { item, parsed } = admit(value);
  assert.deepEqual(item.dimensionsMm, { thickness: '1', width: '500' });
  assert.equal(parsed.items[0]?.grade, 'ST37');
  assert.equal(parsed.items[0]?.deliveryInstructions, value.pieces?.delivery);
});
void test('Whitespace input remains visible to validation rather than being silently discarded', () => {
  const value = line();
  value.pieces!.grade = ' ';
  value.pieces!.delivery = ' ';
  const item = serializeSalesRegistrationLine(value);
  assert.equal(item.grade, ' ');
  assert.equal(item.deliveryInstructions, ' ');
  assert.ok(salesDraftIssues([value]).some((issue) => issue.field.endsWith('-grade')));
  assert.ok(salesDraftIssues([value]).some((issue) => issue.field.endsWith('-delivery')));
  assert.throws(() => admit(value));
});
