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
