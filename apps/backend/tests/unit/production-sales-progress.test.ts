import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  ProductionSalesProgressReads,
  type SalesProductionProgressStore,
  type ProductionReadContext,
} from '../../src/modules/production/index.js';

void test('Sales lifecycle summaries distinguish planning, release, active blocking, completion and final closure', async () => {
  const orderId = randomUUID(),
    itemId = randomUUID(),
    id = randomUUID();
  let state = 'DRAFT',
    blocked = false;
  let otherState: string | undefined;
  const store: SalesProductionProgressStore = {
    salesOrders: () =>
      Promise.resolve([
        { id, salesOrderId: orderId, itemId, state },
        ...(otherState
          ? [{ id: randomUUID(), salesOrderId: orderId, itemId, state: otherState }]
          : []),
      ]),
    blockedOrders: () => Promise.resolve(blocked ? [id] : []),
    processedItems: () =>
      Promise.resolve([
        {
          salesOrderId: orderId,
          itemId,
          active: !['COMPLETED', 'CLOSED'].includes(state),
          completedPieces: '12',
        },
      ]),
  };
  const ctx = {
    actor: { actorRole: 'ACT-SALES', customerScope: randomUUID() },
    transaction: {},
  } as ProductionReadContext;
  const reads = new ProductionSalesProgressReads(store, () => true);
  for (const [next, expected] of [
    ['DRAFT', 'PLANNING'],
    ['PLANNED', 'PLANNING'],
    ['RELEASED', 'READY'],
    ['IN_PROGRESS', 'PRODUCING'],
    ['PARTIALLY_COMPLETED', 'PRODUCING'],
    ['COMPLETED', 'COMPLETED'],
    ['CLOSED', 'CLOSED'],
  ]) {
    state = next!;
    assert.equal((await reads.query(ctx, [orderId]))[0]?.status, expected);
  }
  state = 'RELEASED';
  otherState = 'DRAFT';
  assert.equal((await reads.query(ctx, [orderId]))[0]?.status, 'READY');
  otherState = undefined;
  blocked = true;
  assert.equal((await reads.query(ctx, [orderId]))[0]?.status, 'BLOCKED');
  state = 'CLOSED';
  const closed = (await reads.query(ctx, [orderId]))[0]!;
  assert.equal(closed.status, 'CLOSED');
  assert.deepEqual(closed.coveredItemIds, [itemId]);
  assert.deepEqual(closed.completedItems, [{ itemId, completedPieces: '12' }]);
});

void test('Sales production progress requires the current admitted individual customer scope and bounded parent identities', async () => {
  let accesses = 0;
  const store: SalesProductionProgressStore = {
    salesOrders: () => {
      accesses++;
      return Promise.resolve([]);
    },
    blockedOrders: () => Promise.resolve([]),
    processedItems: () => Promise.resolve([]),
  };
  const ctx = {
    actor: { actorRole: 'ACT-SALES', customerScope: randomUUID() },
    transaction: {},
  } as ProductionReadContext;
  const reads = new ProductionSalesProgressReads(store, () => false);
  await assert.rejects(reads.query(ctx, [randomUUID()]));
  assert.equal(accesses, 0);
  const admitted = new ProductionSalesProgressReads(store, () => true);
  await assert.rejects(
    admitted.query({ ...ctx, actor: { ...ctx.actor, temporary: true } }, [randomUUID()]),
  );
  await assert.rejects(admitted.query(ctx, ['not-an-order']));
  const id = randomUUID();
  await assert.rejects(admitted.query(ctx, [id, id]));
  await assert.rejects(
    admitted.query(
      ctx,
      Array.from({ length: 52 }, () => randomUUID()),
    ),
  );
  assert.equal(accesses, 0);
  assert.deepEqual(await admitted.query(ctx, [id]), []);
});
