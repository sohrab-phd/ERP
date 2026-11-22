import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createTransactionContext } from '@navard/shared-kernel';
import {
  ExecutionBrowserReads,
  parseExecutionRead,
  ProductionReadError,
  type ExecutionReadContext,
  type ExecutionReadStore,
  type ProductionOrder,
  type ProductionOperation,
  type ExecutionActivity,
} from '../../src/modules/production/index.js';

function fixture() {
  const orderId = randomUUID(),
    first = randomUUID(),
    second = randomUUID(),
    customerId = randomUUID();
  const ctx: ExecutionReadContext = {
    actor: {
      installationId: randomUUID(),
      authorityScopeId: randomUUID(),
      customerScope: customerId,
      requestId: randomUUID(),
      actorRole: 'ACT-OP',
      principal: { issuer: 'local:test', subject: randomUUID() },
    },
    transaction: createTransactionContext(),
  };
  const order: ProductionOrder = {
    id: orderId,
    salesOrderId: randomUUID(),
    itemId: randomUUID(),
    customerId,
    orderBinding: 'PRIVATE_BINDING',
    state: 'IN_PROGRESS',
    routeVersion: 1,
    route: [
      { id: first, station: 'PUNCH' },
      { id: second, station: 'PUNCH' },
    ],
  };
  let operations: ProductionOperation[] = [
    { id: first, productionOrderId: orderId, index: 0, station: 'PUNCH', state: 'IN_PROGRESS' },
    { id: second, productionOrderId: orderId, index: 1, station: 'PUNCH', state: 'PLANNED' },
  ];
  let facts: ExecutionActivity[] = [],
    audits: ExecutionActivity[] = [];
  const store: ExecutionReadStore = {
    work: () => Promise.resolve([]),
    order: () => Promise.resolve(order),
    operations: () => Promise.resolve(operations),
    materialAuthorization: (_c, _id, ids) =>
      Promise.resolve(
        ids.map((unitId) => ({
          unitId,
          allocatedKg: '70',
          consumedKg: '20',
          wipKg: '0',
          finalized: false,
        })),
      ),
    activity: () => Promise.resolve(facts),
  };
  const reads: ExecutionBrowserReads = new ExecutionBrowserReads(
    store,
    {
      materials: async (c, id) => {
        assert.equal(reads.materialReadAllowed(c, id), true);
        const authorization = await reads.materialAuthorization(c, id, [first]);
        return authorization;
      },
      activity: () => Promise.resolve(audits),
    },
    (c) => c === ctx,
  );
  const fact = (id = randomUUID()): ExecutionActivity => ({
    id,
    productionOrderId: orderId,
    operationId: first,
    kind: 'ENTRY',
    actor: { issuer: 'local:test', subject: randomUUID(), role: 'ACT-OP' },
    occurredAt: '2026-11-17T01:00:00.000001Z',
  });
  return {
    ctx,
    order,
    first,
    second,
    reads,
    store,
    fact,
    setOperations: (value: ProductionOperation[]) => {
      operations = value;
    },
    setActivity: (f: ExecutionActivity[], a: ExecutionActivity[]) => {
      facts = f;
      audits = a;
    },
  };
}
void test('execution read parser rejects unsupported selectors, state and pagination boundaries', () => {
  assert.deepEqual(parseExecutionRead('work/query', {}), { limit: 25, filters: {} });
  for (const raw of [
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { filters: { station: 'UNKNOWN' } },
    { filters: { state: 'DRAFT' } },
    { filters: { customerId: randomUUID() } },
    { productionOrderId: randomUUID() },
  ])
    assert.throws(() => parseExecutionRead('work/query', raw), ProductionReadError);
  assert.throws(() => parseExecutionRead('work/detail', {}), ProductionReadError);
  assert.throws(
    () =>
      parseExecutionRead('activity/query', {
        productionOrderId: randomUUID(),
        cursor: 'unsafe cursor',
      }),
    ProductionReadError,
  );
  assert.equal(
    parseExecutionRead('materials/query', { productionOrderId: randomUUID(), limit: 100 }).limit,
    100,
  );
});
void test('execution detail preserves repeated Station operation identities without private Sales bindings or invented timestamps', async () => {
  const f = fixture();
  const detail = (await f.reads.query(
    f.ctx,
    'work/detail',
    parseExecutionRead('work/detail', { productionOrderId: f.order.id, operationId: f.second }),
  )) as {
    order: Record<string, unknown>;
    operations: { id: string; predecessorComplete: boolean }[];
  };
  assert.deepEqual(
    detail.operations.map((op) => op.id),
    [f.first, f.second],
  );
  assert.deepEqual(
    detail.operations.map((op) => op.predecessorComplete),
    [true, false],
  );
  assert.equal(JSON.stringify(detail).includes('PRIVATE_BINDING'), false);
  assert.equal(Object.hasOwn(detail.operations[0]!, 'completedAt'), false);
  await assert.rejects(
    f.reads.query(
      f.ctx,
      'work/detail',
      parseExecutionRead('work/detail', {
        productionOrderId: f.order.id,
        operationId: randomUUID(),
      }),
    ),
    ProductionReadError,
  );
});
void test('execution reads require exact current admission and reject mismatched current-route evidence', async () => {
  const f = fixture(),
    input = parseExecutionRead('work/detail', { productionOrderId: f.order.id });
  await assert.rejects(f.reads.query({ ...f.ctx }, 'work/detail', input), ProductionReadError);
  f.setOperations([
    { id: f.first, productionOrderId: f.order.id, index: 0, station: 'PUNCH', state: 'COMPLETED' },
  ]);
  await assert.rejects(f.reads.query(f.ctx, 'work/detail', input), ProductionReadError);
});
void test('material owner authorization is confined to the same transaction/actor/order and closes after the query', async () => {
  const f = fixture();
  await assert.rejects(
    f.reads.materialAuthorization(f.ctx, f.order.id, [f.first]),
    ProductionReadError,
  );
  const result = (await f.reads.query(
    f.ctx,
    'materials/query',
    parseExecutionRead('materials/query', { productionOrderId: f.order.id }),
  )) as unknown[];
  assert.equal(result.length, 1);
  assert.equal(f.reads.materialReadAllowed(f.ctx, f.order.id), false);
  await assert.rejects(
    f.reads.materialAuthorization(f.ctx, f.order.id, [f.first]),
    ProductionReadError,
  );
});
void test('activity merges bounded source and original-command pages on the same UUID cursor without losing later rows', async () => {
  const f = fixture(),
    ids = Array.from({ length: 4 }, () => randomUUID()).sort();
  f.setActivity(
    [f.fact(ids[0]), f.fact(ids[2])],
    [
      { ...f.fact(ids[1]), kind: 'ProductionOperationStarted' },
      { ...f.fact(ids[3]), kind: 'ProductionOperationCompleted' },
    ],
  );
  const result = (await f.reads.query(
    f.ctx,
    'activity/query',
    parseExecutionRead('activity/query', { productionOrderId: f.order.id, limit: 1 }),
  )) as ExecutionActivity[];
  assert.deepEqual(
    result.map((row) => row.id),
    ids.slice(0, 2),
  );
  f.setActivity([f.fact(ids[2])], [f.fact(ids[3])]);
  const next = (await f.reads.query(
    f.ctx,
    'activity/query',
    parseExecutionRead('activity/query', { productionOrderId: f.order.id, limit: 1 }),
    ids[1],
  )) as ExecutionActivity[];
  assert.deepEqual(
    next.map((row) => row.id),
    ids.slice(2),
  );
  f.setActivity([f.fact(ids[2])], [f.fact(ids[2])]);
  await assert.rejects(
    f.reads.query(
      f.ctx,
      'activity/query',
      parseExecutionRead('activity/query', { productionOrderId: f.order.id }),
    ),
    ProductionReadError,
  );
});
