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
import { installation } from '../support/receipt-harness.js';

void test('personal OP cookie execution posts issued input -> own WIP -> final output with original actor/time receipts and managerial closure', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      await h.people.person('op', 'ACT-OP', h.people.customerId);
      await db.owner.query(
        'UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1',
        [installation],
      );
      const prepared = await h.prepare({ steps: 2, issue: true, kg: '110' });
      const client = h.client('sales.op');
      const self = await client.login();
      assert.equal((self.browser as unknown as Record<string, unknown>).hasCustomerExecution, true);
      assert.ok(self.browser.recoveryKey);
      const call = (
        suffix: string,
        input: unknown = {},
        customer = h.people.customerId,
        role = 'ACT-OP',
      ) =>
        client.call('/production-execution/v1/' + suffix, input, customer, {
          'x-erp-execution-role': role,
        });
      const execute = async (command: ReturnType<typeof productionCommand>) => {
        const response = await call('commands', command);
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
        return planningObject(await response.json());
      };
      const roster = await planningResponse(
        await client.call('/production-execution/v1/customers/query', {}, undefined, {
          'x-erp-execution-role': 'ACT-OP',
        }),
      );
      assert.deepEqual(
        planningRows(roster.items).map((r) => r.customerId),
        [h.people.customerId],
      );
      const work = await planningResponse(
        await call('work/query', {
          filters: { station: 'PUNCH', productionOrderId: prepared.orderId },
        }),
      );
      assert.equal(planningRows(work.items).length, 2);
      assert.equal(
        planningRows(work.items).find((r) => r.operationId === prepared.ops[1])
          ?.predecessorComplete,
        false,
      );
      const initialMaterials = await planningResponse(
        await call('materials/query', { productionOrderId: prepared.orderId }),
      );
      const source = planningRows(initialMaterials.items).find(
        (r) => r.unitId === prepared.source,
      )!;
      assert.equal(source.kg, '110');
      assert.equal(source.remainingAuthorizedKg, '110');
      await execute(productionCommand('StartProductionOrder', prepared.orderId));
      const wip = randomUUID(),
        final = randomUUID(),
        location = randomUUID();
      await execute(productionCommand('RecordStationEntry', prepared.ops[0]!));
      await execute(productionCommand('StartProductionOperation', prepared.ops[0]!));
      await execute(productionCommand('DeclareStationCompletion', prepared.ops[0]!));
      const completion = productionCommand('CompleteProductionOperation', prepared.ops[0]!, {
        inputs: [{ unitId: prepared.source, kg: '110' }],
        outputs: [
          {
            unitId: wip,
            kg: '110',
            kind: 'SHEET',
            locationId: location,
            sourceUnitIds: [prepared.source],
          },
        ],
        residuals: [],
        scraps: [],
        finalizeUnitIds: [],
      });
      await execute(completion);
      const replay = await execute(completion);
      assert.equal(replay.replayed, true);
      const materials = await planningResponse(
        await call('materials/query', { productionOrderId: prepared.orderId }),
      );
      assert.equal(planningRows(materials.items).find((r) => r.unitId === wip)?.source, 'WIP');
      await execute(productionCommand('CompleteOperationPartial', prepared.orderId));
      await execute(productionCommand('StartProductionOperation', prepared.ops[1]!));
      await execute(
        productionCommand('CompleteProductionOperation', prepared.ops[1]!, {
          inputs: [{ unitId: wip, kg: '110' }],
          outputs: [
            { unitId: final, kg: '110', kind: 'SHEET', locationId: location, sourceUnitIds: [wip] },
          ],
          residuals: [],
          scraps: [],
          finalizeUnitIds: [],
        }),
      );
      await execute(productionCommand('CompleteProductionOrder', prepared.orderId));
      const activity = await planningResponse(
        await call('activity/query', { productionOrderId: prepared.orderId, limit: 100 }),
      );
      const receipts = planningRows(activity.items).filter(
        (r) => r.kind === 'CompleteProductionOperation',
      );
      assert.equal(receipts.length, 2);
      for (const receipt of receipts) {
        assert.equal(planningObject(receipt.actor).subject, self.personId);
        assert.ok(Number.isFinite(Date.parse(receipt.occurredAt as string)));
      }
      const planner = h.client();
      await planner.login();
      const close = await planner.call(
        '/production-execution/v1/commands',
        productionCommand('CloseProductionOrder', prepared.orderId),
        h.people.customerId,
        { 'x-erp-execution-role': 'ACT-PLAN' },
      );
      assert.equal(close.status, 200, JSON.stringify(await close.clone().json()));
      const detail = await planningResponse(
        await call('work/detail', { productionOrderId: prepared.orderId }),
      );
      assert.equal(planningObject(detail.order).state, 'CLOSED');
      assert.equal(JSON.stringify(detail).includes('orderBinding'), false);
      const {
        rows: [balance],
      } = await db.runtime.query<{ state: string; kg: string }>(
        'SELECT u.state,b.on_hand::text AS kg FROM inventory.unit u JOIN inventory.balance b USING(installation_id,authority_scope,unit_id) WHERE u.unit_id=$1',
        [final],
      );
      assert.ok(balance);
      assert.equal(balance.state, 'AVAILABLE');
      assert.equal(balance.kg, '110');
    } finally {
      await h.close();
    }
  }));

void test('execution enforces OP/PLAN split, exact customer scope, same-key replay, empty completion audit and cursor context', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      await h.people.person('op', 'ACT-OP', h.people.customerId);
      await db.owner.query(
        'UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1',
        [installation],
      );
      const a = await h.prepare({ steps: 2, allocation: false });
      const client = h.client('sales.op');
      const operator = await client.login();
      const call = (
        suffix: string,
        input: unknown = {},
        customer = h.people.customerId,
        role = 'ACT-OP',
      ) =>
        client.call('/production-execution/v1/' + suffix, input, customer, {
          'x-erp-execution-role': role,
        });
      assert.equal(
        (await client.call('/production/v1/orders/query', {}, h.people.customerId)).status,
        403,
      );
      assert.equal(
        (await call('commands', productionCommand('CloseProductionOrder', a.orderId))).status,
        400,
      );
      assert.equal(
        (await call('work/detail', { productionOrderId: a.orderId }, h.people.otherCustomerId))
          .status,
        403,
      );
      const planner = h.client();
      await planner.login();
      assert.equal(
        (
          await planner.call(
            '/production-execution/v1/commands',
            productionCommand('StartProductionOperation', a.ops[0]!),
            h.people.customerId,
            { 'x-erp-execution-role': 'ACT-PLAN' },
          )
        ).status,
        400,
      );
      const completion = productionCommand('CompleteProductionOperation', a.ops[0]!, {
        inputs: [],
        outputs: [],
        residuals: [],
        scraps: [],
        finalizeUnitIds: [],
      });
      for (const c of [
        productionCommand('StartProductionOrder', a.orderId),
        productionCommand('StartProductionOperation', a.ops[0]!),
        completion,
      ]) {
        const response = await call('commands', c);
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
      }
      const history = await planningResponse(
        await call('activity/query', { productionOrderId: a.orderId, operationId: a.ops[0] }),
      );
      assert.ok(planningRows(history.items).some((r) => r.kind === 'CompleteProductionOperation'));
      const page = await planningResponse(await call('work/query', { limit: 1 }));
      assert.equal(typeof page.nextCursor, 'string');
      const changed = await call('work/query', {
        limit: 1,
        cursor: page.nextCursor,
        filters: { state: 'IN_PROGRESS' },
      });
      assert.equal(changed.status, 400);
      const missing = await call('work/detail', { productionOrderId: randomUUID() });
      assert.equal(missing.status, 404);
      const foreign = h.client('sales.foreign-op');
      await foreign.login();
      const hidden = await foreign.call(
        '/production-execution/v1/work/detail',
        { productionOrderId: a.orderId },
        h.people.otherCustomerId,
        { 'x-erp-execution-role': 'ACT-OP' },
      );
      assert.equal(hidden.status, 404);
      await db.owner.query(
        "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-OP'",
        [installation, operator.accountId],
      );
      assert.equal((await call('work/detail', { productionOrderId: a.orderId })).status, 403);
      assert.equal((await call('commands', completion)).status, 403);
    } finally {
      await h.close();
    }
  }));
