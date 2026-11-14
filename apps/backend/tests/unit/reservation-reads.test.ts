import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createTransactionContext } from '@navard/shared-kernel';
import {
  parseReservationRead,
  ReservationBrowserReads,
  type ReservationReadContext,
  type ReservationReadDemand,
  type ReservationReadRow,
  type ReservationReadStore,
} from '../../src/modules/inventory/index.js';

void test('Reservation reads admit only exact shapes, canonical identities, states and finite page sizes', () => {
  for (const [kind, body] of [
    ['query', { customerId: randomUUID() }],
    ['query', { limit: '25' }],
    ['query', { limit: 11 }],
    ['query', { filters: { state: 'CANCELED' } }],
    ['query', { filters: { unitId: randomUUID() } }],
    ['query', { cursor: 'x'.repeat(2049) }],
    ['detail', {}],
    ['detail', { reservationId: randomUUID(), binding: 'private' }],
    ['order-context', { orderId: randomUUID(), customerId: randomUUID() }],
    ['stock/query', { orderId: randomUUID() }],
    ['stock/query', { orderId: randomUUID(), itemId: randomUUID(), kg: '1' }],
  ] as const)
    assert.throws(() => parseReservationRead(kind, body));
  assert.deepEqual(parseReservationRead('query', {}), { limit: 25, filters: {} });
  for (const limit of [10, 25, 50])
    assert.equal(parseReservationRead('query', { limit }).limit, limit);
});
void test('Reservation projection is admitted separately, uses all-intent exact totals and excludes private bindings', async () => {
  const customerId = randomUUID(),
    orderId = randomUUID(),
    itemId = randomUUID(),
    unitId = randomUUID(),
    reservationId = randomUUID();
  const ctx: ReservationReadContext = {
    actor: {
      installationId: randomUUID(),
      authorityScopeId: randomUUID(),
      requestId: randomUUID(),
      principal: { issuer: 'identity', subject: randomUUID() },
      actorRole: 'ACT-SALES',
      customerScope: customerId,
    },
    transaction: createTransactionContext(),
  };
  const row: ReservationReadRow & { binding: string } = {
    reservationId,
    customerId,
    orderId,
    itemId,
    unitId,
    kg: '9007199254740993',
    state: 'REQUESTED',
    confirmedAt: '2026-11-08T00:00:00.000Z',
    requestedAt: '2026-11-08T01:00:00.000Z',
    binding: 'PRIVATE',
  };
  let admitted = true,
    total = '9007199254740993';
  const demand: ReservationReadDemand = {
    orderId,
    customerId,
    confirmedAssessmentId: randomUUID(),
    confirmedAt: row.confirmedAt,
    items: [
      {
        id: itemId,
        type: 'COIL',
        description: 'Synthetic demand',
        demandedKg: '9007199254740994',
        allowPartialShipment: false,
      },
    ],
    selections: [{ itemId, unitIds: [unitId] }],
  };
  const store: ReservationReadStore = {
    list: () => Promise.resolve([row]),
    detail: () => Promise.resolve(row),
    totals: () => Promise.resolve([{ itemId, requestedTotalKg: total }]),
  };
  const reads = new ReservationBrowserReads(
    store,
    () => Promise.resolve(demand),
    {
      candidates: () => Promise.resolve([]),
      ledger: () => Promise.resolve([]),
      links: () => Promise.resolve([]),
    },
    () => admitted,
  );
  const list = await reads.query(ctx, 'query', parseReservationRead('query', {}));
  assert.equal(JSON.stringify(list).includes('PRIVATE'), false);
  assert.equal(JSON.stringify(list).includes('customerId'), false);
  const context = (await reads.query(
    ctx,
    'order-context',
    parseReservationRead('order-context', { orderId }),
  )) as { items: { requestedTotalKg: string; remainingRequestKg: string }[] };
  assert.equal(context.items[0]?.requestedTotalKg, '9007199254740993');
  assert.equal(context.items[0]?.remainingRequestKg, '1');
  assert.deepEqual(
    await reads.query(ctx, 'stock/query', parseReservationRead('stock/query', { orderId, itemId })),
    [{ unitId, internalCode: null, availability: 'UNAVAILABLE' }],
  );
  total = '9007199254740995';
  await assert.rejects(
    reads.query(ctx, 'order-context', parseReservationRead('order-context', { orderId })),
  );
  admitted = false;
  await assert.rejects(reads.query(ctx, 'query', parseReservationRead('query', {})));
});
