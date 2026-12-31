import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatSalesKg,
  salesMetresToMillimetres,
  salesCommandBody,
  salesDraftIssues,
  type SalesDraftLine,
} from '../../src/operator/sales.js';

const target = '11111111-1111-4111-8111-111111111111';
const key = '22222222-2222-4222-8222-222222222222';
const customer = '33333333-3333-4333-8333-333333333333';
const draft = (overrides: Partial<SalesDraftLine> = {}): SalesDraftLine => ({
  id: target,
  type: 'SHEET',
  description: 'ورق مناسب طبق مشخصات ثبت‌شده',
  demandedKg: '9007199254740993',
  allowPartialShipment: 'false',
  ...overrides,
});
void test('Sales Inventory dimensions convert to millimetres without losing decimal digits', () => {
  assert.equal(salesMetresToMillimetres('0.5'), '500');
  assert.equal(salesMetresToMillimetres('1.234567'), '1234.567');
  assert.equal(
    salesMetresToMillimetres('9007199254740993.123456789012345678'),
    '9007199254740993123.456789012345678',
  );
  assert.equal(salesMetresToMillimetres('0.000000000000000001'), '0.000000000000001');
  for (const value of ['NaN', '1e3', '-1', '01', '۱', '1\n'])
    assert.throws(() => salesMetresToMillimetres(value));
});

void test('Sales display preserves whole demand and all fractional Inventory digits without numeric coercion', () => {
  assert.equal(formatSalesKg('9007199254740993'), '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳');
  assert.equal(formatSalesKg('0.000000000000000001'), '۰٫۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۱');
  assert.equal(
    formatSalesKg('99999999999999999999.123456789012345678'),
    '۹۹٬۹۹۹٬۹۹۹٬۹۹۹٬۹۹۹٬۹۹۹٬۹۹۹٫۱۲۳۴۵۶۷۸۹۰۱۲۳۴۵۶۷۸',
  );
  assert.equal(formatSalesKg('70.500'), '۷۰٫۵۰۰');
  for (const invalid of [
    '01',
    '-1',
    '1e2',
    '1\n',
    '100000000000000000000',
    '0.0000000000000000001',
    '۱',
  ])
    assert.throws(() => formatSalesKg(invalid));
});

void test('Sales draft lexical review rejects decimals and localized demand, keeps exact valid original text', () => {
  const valid = draft({ description: '  شرح بدون تغییر  ', demandedKg: '99999999999999999999' });
  assert.deepEqual(salesDraftIssues([valid]), []);
  assert.equal(valid.description, '  شرح بدون تغییر  ');
  for (const invalid of ['0', '01', '1.5', '۱۰۰', '١٠٠', '1,000', '1٬000', '1e3', ' 1', '1\n'])
    assert.ok(
      salesDraftIssues([draft({ demandedKg: invalid })]).some((issue) =>
        issue.field.endsWith('-kg'),
      ),
    );
  assert.ok(
    salesDraftIssues([draft({ allowPartialShipment: '' })]).some((issue) =>
      issue.field.endsWith('-partial'),
    ),
  );
});

void test('Sales piece orders validate category dimensions without a weight input', () => {
  const pieces = {
    count: '12',
    dimensions: { thickness: '1.25', width: '500', length: '1000' },
    grade: 'ST37',
    delivery: 'تحویل مرحله‌ای',
  };
  const sheet = draft({ demandedKg: '', pieces });
  assert.deepEqual(salesDraftIssues([sheet]), []);
  assert.deepEqual(
    salesDraftIssues([
      { ...sheet, pieces: { ...pieces, count: '0', dimensions: { thickness: '0', width: '500' } } },
    ]).map((issue) => issue.field),
    ['pieces', 'thickness', 'length'].map((field) => 'sales-line-' + target + '-' + field),
  );
  const coil = {
    ...sheet,
    type: 'COIL',
    pieces: { ...pieces, dimensions: { thickness: '1', width: '500' } },
  };
  assert.deepEqual(salesDraftIssues([coil]), []);
  assert.deepEqual(
    salesDraftIssues([{ ...sheet, type: 'OTHER', pieces: { ...pieces, dimensions: {} } }]),
    [],
  );
});

void test('Sales descriptions accept 2000 Unicode scalars and multiline text; line identities remain bounded and distinct', () => {
  assert.deepEqual(salesDraftIssues([draft({ description: 'ر'.repeat(2000) })]), []);
  assert.deepEqual(salesDraftIssues([draft({ description: '😀'.repeat(2000) })]), []);
  assert.deepEqual(salesDraftIssues([draft({ description: 'ردیف اول\r\nردیف دوم\tالف' })]), []);
  for (const invalid of ['ر'.repeat(2001), '😀'.repeat(2001), '\ud800', 'line\u0000line', ' \n\t '])
    assert.ok(
      salesDraftIssues([draft({ description: invalid })]).some((issue) =>
        issue.field.endsWith('-description'),
      ),
    );
  assert.ok(salesDraftIssues([]).length);
  assert.ok(salesDraftIssues([draft(), draft()]).some((issue) => issue.field === 'sales-lines'));
  const eight = Array.from({ length: 8 }, () => draft({ id: crypto.randomUUID() }));
  assert.deepEqual(salesDraftIssues(eight), []);
  assert.ok(salesDraftIssues([...eight, draft({ id: crypto.randomUUID() })]).length);
});

void test('Sales transition envelopes preserve existing targets and explicit stable retry keys', () => {
  const expected = {
    command: 'ConfirmSalesOrder',
    contract_version: 1,
    idempotency_key: key,
    target: { kind: 'sales-order', id: target },
    payload: { assessmentId: customer },
    preconditions: {},
  };
  const body = salesCommandBody('ConfirmSalesOrder', target, { assessmentId: customer }, key);
  assert.deepEqual(JSON.parse(body), expected);
  assert.equal(
    salesCommandBody('ConfirmSalesOrder', target, { assessmentId: customer }, key),
    body,
  );
  const record = JSON.parse(salesCommandBody('RecordFulfillmentMake', target, {}, key)) as {
    target: { kind: string; id: string };
  };
  assert.deepEqual(record.target, { kind: 'fulfillment-assessment', id: target });
  assert.throws(() => salesCommandBody('SubmitSalesOrder', '', {}, key));
});

void test('Sales draft accepts a longer envelope while other Sales commands retain their UTF-8 limit', () => {
  assert.throws(
    () => salesCommandBody('SubmitSalesOrder', target, { description: 'ر'.repeat(2000) }, key),
    /۴۰۹۶/u,
  );
  assert.throws(() =>
    salesCommandBody('DraftSalesOrder', target, { description: '😀'.repeat(40000) }, key),
  );
  const items = Array.from({ length: 8 }, () => ({
    id: crypto.randomUUID(),
    type: 'SHEET',
    description: 'ر😀\n\t'.repeat(500),
    demandedKg: '99999999999999999999',
    allowPartialShipment: false,
  }));
  const body = salesCommandBody('DraftSalesOrder', target, { customerId: customer, items }, key);
  assert.ok(Buffer.byteLength(body, 'utf8') > 4096);
  assert.deepEqual((JSON.parse(body) as { payload: { items: typeof items } }).payload.items, items);
});

void test('Mixed Sales assessment preserves exact line methods, selected units and retry key', () => {
  const payload = {
    lineMethods: [
      { itemId: target, method: 'MAKE' },
      { itemId: customer, method: 'STOCK' },
    ],
    selections: [{ itemId: customer, unitIds: [key] }],
  };
  const serialized = salesCommandBody('RecordFulfillmentMixed', target, payload, key);
  assert.deepEqual(JSON.parse(serialized), {
    command: 'RecordFulfillmentMixed',
    contract_version: 1,
    idempotency_key: key,
    target: { kind: 'fulfillment-assessment', id: target },
    payload,
    preconditions: {},
  });
});
