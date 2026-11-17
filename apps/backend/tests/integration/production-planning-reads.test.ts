import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningObject,
  planningRows,
  planningResponse,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed } from '../support/receipt-harness.js';

void test('Production keyset scopes foreign rows before limit; allocation pages and signed cursors retain exact filters/session', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client();
      await client.login();
      const own = await h.prepare({ allocation: false }),
        foreign = await h.prepare({ foreign: true, allocation: false });
      for (let n = 1; n <= 12; n++)
        for (const [p, prefix] of [
          [own, '2'],
          [foreign, '1'],
        ] as const) {
          const id = prefix + '0000000-0000-4000-8000-' + String(n).padStart(12, '0');
          completed(
            await h.run(
              productionCommand('PlanMaterialAllocation', id, {
                productionOrderId: p.orderId,
                kg: '0.123456789012345678',
              }),
              p.actor,
            ),
            'accepted',
          );
        }
      const body = { productionOrderId: own.orderId, limit: 10 };
      const read = (value: unknown) =>
        client.call('/production/v1/orders/detail', value, h.people.customerId);
      const first = await planningResponse(await read(body));
      const page = planningObject(first.allocations);
      assert.equal(planningRows(page.items).length, 10);
      assert.ok(planningRows(page.items).every((r) => r.productionOrderId === own.orderId));
      assert.equal(typeof page.nextCursor, 'string');
      const second = await planningResponse(await read({ ...body, cursor: page.nextCursor }));
      assert.equal(planningRows(planningObject(second.allocations).items).length, 2);
      assert.equal(
        (await read({ ...body, productionOrderId: foreign.orderId, cursor: page.nextCursor }))
          .status,
        400,
      );
      assert.equal((await read({ ...body, cursor: String(page.nextCursor) + 'x' })).status, 400);
      const secondSession = h.client();
      await secondSession.login();
      assert.equal(
        (
          await secondSession.call(
            '/production/v1/orders/detail',
            { ...body, cursor: page.nextCursor },
            h.people.customerId,
          )
        ).status,
        400,
      );
      const missing = await read({ productionOrderId: randomUUID() }),
        other = await read({ productionOrderId: foreign.orderId });
      assert.equal(missing.status, 404);
      assert.equal(other.status, 404);
      assert.deepEqual(await missing.json(), await other.json());
    } finally {
      await h.close();
    }
  }));

void test('eligible material excludes active physical issues; coherent exact readback never mutates Ledger and returns bounded current referrals', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client();
      await client.login();
      const p = await h.prepare({ issue: true, steps: 16 });
      const before = (
        await db.owner.query<{ n: number }>('SELECT count(*)::int n FROM inventory.ledger')
      ).rows[0]!.n;
      const response = await planningResponse(
        await client.call(
          '/production/v1/materials/query',
          { productionOrderId: p.orderId, filters: { unitId: p.source } },
          h.people.customerId,
        ),
      );
      assert.equal(planningRows(response.items).length, 0);
      for (let n = 0; n < 15; n++)
        completed(
          await h.run(
            productionCommand('RecordStationReferral', p.ops[n]!, {
              nextOperationId: p.ops[n + 1]!,
            }),
          ),
          'accepted',
        );
      const detail = await planningResponse(
        await client.call(
          '/production/v1/orders/detail',
          { productionOrderId: p.orderId },
          h.people.customerId,
        ),
      );
      assert.equal(planningRows(detail.referrals).length, 15);
      assert.equal(
        (await db.owner.query<{ n: number }>('SELECT count(*)::int n FROM inventory.ledger'))
          .rows[0]!.n,
        before,
      );
      assert.ok(
        planningRows(detail.referrals).every(
          (r) =>
            Object.keys(r).sort().join(',') === 'actor,id,nextOperationId,occurredAt,operationId',
        ),
      );
    } finally {
      await h.close();
    }
  }));
