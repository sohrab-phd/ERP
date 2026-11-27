import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createTransactionContext } from '@navard/shared-kernel';
import {
  ProductionBrowserReads,
  parseProductionRead,
  ProductionReadError,
  type ProductionReadContext,
  type ProductionReadStore,
  type ProductionOrder,
  type ProductionReferralRead,
} from '../../src/modules/production/index.js';

function fixture() {
  const customerId = randomUUID(),
    orderId = randomUUID(),
    first = randomUUID(),
    second = randomUUID();
  const ctx: ProductionReadContext = {
    actor: {
      installationId: randomUUID(),
      authorityScopeId: randomUUID(),
      customerScope: customerId,
      requestId: randomUUID(),
      actorRole: 'ACT-PLAN',
      principal: { issuer: 'local:fixture', subject: randomUUID() },
    },
    transaction: createTransactionContext(),
  };
  const order: ProductionOrder = {
    id: orderId,
    salesOrderId: randomUUID(),
    itemId: randomUUID(),
    customerId,
    orderBinding: 'PRIVATE',
    state: 'RELEASED',
    routeVersion: 2,
    route: [
      { id: first, station: 'PUNCH' },
      { id: second, station: 'PUNCH' },
    ],
  };
  let facts: ProductionReferralRead[] = [];
  const store: ProductionReadStore = {
    list: () => Promise.resolve([order]),
    order: () => Promise.resolve(order),
    operations: () =>
      Promise.resolve(
        order.route.map((r, index) => ({
          ...r,
          productionOrderId: orderId,
          index,
          state: 'PLANNED' as const,
        })),
      ),
    allocations: () => Promise.resolve([]),
    referrals: () => Promise.resolve(facts),
  };
  const reads = new ProductionBrowserReads(
    store,
    {
      demand: () => Promise.resolve(undefined),
      demandList: () => Promise.resolve([]),
      materials: () => Promise.resolve([]),
    },
    (c) => c === ctx,
  );
  const fact = (occurredAt = '2026-11-16T00:00:00.000001Z'): ProductionReferralRead => ({
    id: randomUUID(),
    operationId: first,
    nextOperationId: second,
    actor: { issuer: 'local:fixture', subject: randomUUID(), role: 'ACT-PLAN' },
    occurredAt,
  });
  return {
    ctx,
    order,
    reads,
    fact,
    setFacts: (v: ProductionReferralRead[]) => {
      facts = v;
    },
  };
}
void test('Planning read admission rejects unsupported filters, page sizes and malformed exact selectors', () => {
  for (const [kind, input] of [
    ['demand/query', { filters: { state: 'CONFIRMED' } }],
    ['orders/query', { filters: { state: 'CANCELED' } }],
    ['orders/query', { limit: 11 }],
    ['orders/detail', {}],
    ['demand/detail', { orderId: randomUUID(), binding: 'private' }],
    ['materials/query', { productionOrderId: randomUUID(), filters: { customerId: randomUUID() } }],
  ] as const)
    assert.throws(() => parseProductionRead(kind, input), ProductionReadError);
  assert.deepEqual(parseProductionRead('orders/query', {}), { limit: 25, filters: {} });
});
void test('Planning detail returns the current ordered route including repeated Stations and never Sales binding', async () => {
  const f = fixture();
  const result = (await f.reads.query(
    f.ctx,
    'orders/detail',
    parseProductionRead('orders/detail', { productionOrderId: f.order.id }),
  )) as { order: Record<string, unknown>; operations: unknown[] };
  assert.equal(result.order.routeVersion, 2);
  assert.deepEqual(result.order.route, f.order.route);
  assert.equal(result.operations.length, 2);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  await assert.rejects(
    f.reads.query(
      { ...f.ctx },
      'orders/detail',
      parseProductionRead('orders/detail', { productionOrderId: f.order.id }),
    ),
    ProductionReadError,
  );
});
void test('Planning referral latest selection retains microsecond ordering and validates every source before disclosure', async () => {
  const f = fixture(),
    older = f.fact(),
    newer = f.fact('2026-11-16T00:00:00.000002Z');
  f.setFacts([newer, older]);
  const input = parseProductionRead('orders/detail', { productionOrderId: f.order.id });
  const result = (await f.reads.query(f.ctx, 'orders/detail', input)) as {
    referrals: ProductionReferralRead[];
  };
  assert.deepEqual(result.referrals, [newer]);
  f.setFacts([newer, { ...older, nextOperationId: randomUUID() }]);
  await assert.rejects(f.reads.query(f.ctx, 'orders/detail', input), ProductionReadError);
  f.setFacts(Array.from({ length: 1025 }, () => f.fact()));
  await assert.rejects(f.reads.query(f.ctx, 'orders/detail', input), ProductionReadError);
});

void test('Planning material selectors admit a scoped Sales review and reject ambiguous ownership or invalid history filters', () => {
  const orderId = randomUUID();
  assert.deepEqual(parseProductionRead('materials/query', { orderId }), {
    orderId,
    limit: 25,
    filters: {},
  });
  assert.deepEqual(parseProductionRead('demand/query', { filters: { history: true } }), {
    limit: 25,
    filters: { history: true },
  });
  for (const input of [{}, { orderId, productionOrderId: randomUUID() }])
    assert.throws(() => parseProductionRead('materials/query', input), ProductionReadError);
  assert.throws(
    () => parseProductionRead('demand/query', { filters: { history: 'true' } }),
    ProductionReadError,
  );
});

void test('Incoming classification uses complete item coverage and retains legitimate unplanned lines and rejected history', async () => {
  const f = fixture();
  const ids = Array.from({ length: 8 }, () => randomUUID());
  const orderId = randomUUID();
  const row = {
    orderId,
    customerId: f.ctx.actor.customerScope!,
    customerName: 'Factory customer',
    state: 'CONFIRMED',
    confirmedAt: '2026-11-27T10:00:00.000Z',
    orderNumber: 'SO-123',
    productionAuthorized: true,
    proposalCount: 0,
    items: ids.map((id) => ({ id, type: 'SHEET', demandedKg: '1', allowPartialShipment: false })),
  };
  let processed = ids.slice(0, 7);
  const reads = new ProductionBrowserReads(
    {
      list: () => Promise.resolve([]),
      order: () => Promise.resolve(undefined),
      operations: () => Promise.resolve([]),
      allocations: () => Promise.resolve([]),
      referrals: () => Promise.resolve([]),
      processedItems: () =>
        Promise.resolve(processed.map((itemId) => ({ salesOrderId: orderId, itemId }))),
    },
    {
      demand: () => Promise.resolve(row),
      demandList: () => Promise.resolve([row]),
      materials: () => Promise.resolve([]),
    },
    (ctx) => ctx === f.ctx,
  );
  const outstanding = await reads.incomingRows(f.ctx, [row], 26);
  assert.equal(outstanding.length, 1);
  assert.equal(outstanding[0]?.items[0]?.id, ids[7]);
  processed = ids;
  assert.equal((await reads.incomingRows(f.ctx, [row], 26)).length, 0);
  assert.equal((await reads.incomingRows(f.ctx, [row], 26, true)).length, 1);
});

void test('A dimensional Sales technical referral remains reviewable without manufacturing authorization', async () => {
  const f = fixture();
  const orderId = randomUUID(),
    itemId = randomUUID();
  const row = {
    orderId,
    customerId: f.ctx.actor.customerScope!,
    customerName: 'Factory customer',
    state: 'SUBMITTED',
    confirmedAt: '2026-11-27T10:00:00.000Z',
    productionAuthorized: false,
    orderNumber: 'SO-123',
    massStatus: 'REQUIRES_TECHNICAL_ASSESSMENT',
    review: {
      orderId,
      reviewId: randomUUID(),
      category: 'TECHNICAL',
      reason: 'Manufacturing review',
      referredAt: '2026-11-27T10:00:00.000Z',
    },
    items: [
      {
        id: itemId,
        type: 'SHEET',
        requestedPieces: '2',
        dimensionsMm: { thickness: '1', width: '20', length: '30' },
        allowPartialShipment: false,
      },
    ],
  };
  const reads = new ProductionBrowserReads(
    {
      list: () => Promise.resolve([]),
      order: () => Promise.resolve(undefined),
      operations: () => Promise.resolve([]),
      allocations: () => Promise.resolve([]),
      referrals: () => Promise.resolve([]),
    },
    {
      demand: () => Promise.resolve(row),
      demandList: () => Promise.resolve([row]),
      materials: () => Promise.resolve([]),
    },
    (ctx) => ctx === f.ctx,
  );
  const detail = (await reads.query(f.ctx, 'demand/detail', {
    orderId,
    limit: 25,
    filters: {},
  })) as { productionAuthorized: boolean; massStatus: string };
  assert.equal(detail.productionAuthorized, false);
  assert.equal(detail.massStatus, 'REQUIRES_TECHNICAL_ASSESSMENT');
});

void test('Only authoritative remaining pieces restore completed demand to incoming, and an active follow-up suppresses it', async () => {
  const f = fixture(),
    orderId = randomUUID(),
    itemId = randomUUID();
  const row = {
    orderId,
    customerId: f.ctx.actor.customerScope!,
    customerName: 'Customer',
    state: 'IN_PRODUCTION',
    confirmedAt: '2026-11-27T10:00:00.000Z',
    proposalCount: 0,
    massStatus: 'REQUIRES_TECHNICAL_ASSESSMENT',
    items: [
      {
        id: itemId,
        type: 'SHEET',
        requestedPieces: '12',
        dimensionsMm: { thickness: '1', width: '20', length: '30' },
        allowPartialShipment: false,
      },
    ],
  };
  let progress: {
    salesOrderId: string;
    itemId: string;
    active: boolean;
    completedPieces?: string;
  } = { salesOrderId: orderId, itemId, active: false, completedPieces: '8' };
  const reads = new ProductionBrowserReads(
    {
      list: () => Promise.resolve([]),
      order: () => Promise.resolve(undefined),
      operations: () => Promise.resolve([]),
      allocations: () => Promise.resolve([]),
      referrals: () => Promise.resolve([]),
      processedItems: () => Promise.resolve([progress]),
    },
    {
      demand: () => Promise.resolve(row),
      demandList: () => Promise.resolve([row]),
      materials: () => Promise.resolve([]),
    },
    (ctx) => ctx === f.ctx,
  );
  const incoming = await reads.incomingRows(f.ctx, [row], 26);
  assert.equal((incoming[0]?.items[0] as Record<string, unknown>).requestedPieces, '12');
  assert.equal((incoming[0]?.items[0] as Record<string, unknown>).remainingRequestedPieces, '4');
  const detail = (await reads.query(f.ctx, 'demand/detail', {
    orderId,
    limit: 25,
    filters: {},
  })) as { items: { remainingRequestedPieces?: string }[] };
  assert.equal(detail.items[0]?.remainingRequestedPieces, '4');
  progress = { ...progress, active: true };
  assert.equal((await reads.incomingRows(f.ctx, [row], 26)).length, 0);
  progress = { ...progress, active: false, completedPieces: '12' };
  assert.equal((await reads.incomingRows(f.ctx, [row], 26)).length, 0);
  delete progress.completedPieces;
  assert.equal((await reads.incomingRows(f.ctx, [row], 26)).length, 0);
});
