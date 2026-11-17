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

void test('PLAN-only cookie journey discovers MAKE demand, revises route, releases, allocates, issues and reads referral without OP/Sales/WH privileges', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client(),
        self = await client.login();
      assert.equal((self.browser as unknown as Record<string, unknown>).hasCustomerPlanning, true);
      assert.equal((self.browser as unknown as Record<string, unknown>).hasCustomerSales, false);
      assert.ok(self.browser.recoveryKey);
      const call = (suffix: string, input: unknown = {}) =>
        client.call('/production/v1/' + suffix, input, h.people.customerId);
      const command = async (r: ReturnType<typeof productionCommand>) => {
        const response = await call('commands', r);
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
        const result = planningObject(await response.json());
        assert.equal(planningObject(result.result).outcome, 'accepted');
        return result;
      };
      const roster = await planningResponse(
        await client.call('/production/v1/customers/query', {}),
      );
      assert.deepEqual(
        planningRows(roster.items).map((r) => r.customerId),
        [h.people.customerId],
      );
      const d = await h.demand();
      const demands = await planningResponse(await call('demand/query'));
      assert.ok(planningRows(demands.items).some((r) => r.orderId === d.orderId));
      const detail = await planningResponse(await call('demand/detail', { orderId: d.orderId }));
      assert.equal(planningRows(detail.items)[0]?.demandedKg, '110');
      const orderId = randomUUID(),
        firstOp = randomUUID();
      await command(
        productionCommand('DraftProductionOrder', orderId, {
          salesOrderId: d.orderId,
          itemId: d.itemId,
        }),
      );
      await command(
        productionCommand('PlanProductionOrder', orderId, {
          route: [{ id: firstOp, station: 'PUNCH' }],
        }),
      );
      const ops = [randomUUID(), randomUUID()];
      await command(
        productionCommand('PlanProductionOrder', orderId, {
          route: ops.map((id) => ({ id, station: 'PUNCH' })),
        }),
      );
      await command(productionCommand('ReleaseProductionOrder', orderId));
      const unit = await h.legacy('9007199254740993', 'P5A-EXACT');
      const materials = await planningResponse(
        await call('materials/query', {
          productionOrderId: orderId,
          filters: { unitId: unit.unitId },
        }),
      );
      assert.equal(planningRows(materials.items)[0]?.kg, '9007199254740993');
      const allocationId = randomUUID();
      await command(
        productionCommand('PlanMaterialAllocation', allocationId, {
          productionOrderId: orderId,
          kg: '70',
        }),
      );
      await command(
        productionCommand('AssignMaterialAllocation', allocationId, { unitId: unit.unitId }),
      );
      const beforeLedger = (
        await db.owner.query<{ n: number }>('SELECT count(*)::int n FROM inventory.ledger')
      ).rows[0]!.n;
      const issue = productionCommand('IssueAllocatedMaterial', allocationId);
      await command(issue);
      assert.equal((await command(issue)).replayed, true);
      assert.equal(
        (await db.owner.query<{ n: number }>('SELECT count(*)::int n FROM inventory.ledger'))
          .rows[0]!.n,
        beforeLedger,
      );
      const released = randomUUID();
      await command(
        productionCommand('PlanMaterialAllocation', released, {
          productionOrderId: orderId,
          kg: '1',
        }),
      );
      await command(productionCommand('ReleaseMaterialAllocation', released));
      await command(
        productionCommand('RecordStationReferral', ops[0]!, { nextOperationId: ops[1]! }),
      );
      const order = await planningResponse(
        await call('orders/detail', { productionOrderId: orderId }),
      );
      assert.equal(planningObject(order.order).state, 'RELEASED');
      assert.equal(planningObject(order.order).routeVersion, 2);
      assert.deepEqual(
        planningRows(planningObject(order.order).route).map((r) => r.id),
        ops,
      );
      assert.ok(
        planningRows(planningObject(order.allocations).items).some(
          (r) => r.id === allocationId && r.state === 'ISSUED',
        ),
      );
      assert.equal(planningRows(order.referrals)[0]?.nextOperationId, ops[1]);
      assert.ok(!JSON.stringify(order).includes('orderBinding'));
      const issueRelease = await call(
        'commands',
        productionCommand('ReleaseMaterialAllocation', allocationId),
      );
      assert.equal(issueRelease.status, 422);
      const opStart = await call(
        'commands',
        productionCommand('StartProductionOperation', ops[0]!),
      );
      assert.equal(opStart.status, 400);
    } finally {
      await h.close();
    }
  }));
