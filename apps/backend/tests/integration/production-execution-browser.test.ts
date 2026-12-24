import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import {
  mesBrowserHarness,
  mesAccounts,
  mesFacts,
  mesInventory,
} from '../support/mes-browser-harness.js';
import {
  planningObject,
  planningRows,
  planningResponse,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { installation } from '../support/receipt-harness.js';

void test('personal station instructions complete a fully measured 110 kg route and permit only managerial order closure', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const f = await h.released(['PUNCH', 'ANGLE_SHEAR'], 'MES-CLOSURE-110', '110');
      const punch = h.client('sales.' + mesAccounts[0]),
        angle = h.client('sales.' + mesAccounts[2]),
        manager = h.client();
      await punch.login();
      await angle.login();
      await manager.login();
      for (const [station, username] of [
        ['PUNCH', 'sales.' + mesAccounts[0]],
        ['ANGLE_SHEAR', 'sales.' + mesAccounts[2]],
      ] as const) {
        const accountId = (
          await db.owner.query<{ account_id: string }>(
            'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
            [installation, username],
          )
        ).rows[0]!.account_id;
        const assigned = await manager.call(
          '/production/v1/commands',
          productionCommand('SetStationResponsibility', randomUUID(), {
            station,
            operatorAccountId: accountId,
            expectedAssignmentId: null,
          }),
        );
        assert.equal(assigned.status, 200);
      }
      async function execute(
        client: typeof punch,
        role: string,
        name: string,
        id: string,
        payload: Record<string, unknown> = {},
      ) {
        const response = await client.call(
          '/production-execution/v1/commands',
          productionCommand(name, id, payload as Parameters<typeof productionCommand>[2]),
          h.people.customerId,
          { 'x-erp-execution-role': role },
        );
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
        return planningObject(await response.json());
      }
      const first = f.operations[0]!,
        last = f.operations[1]!;
      await execute(punch, 'ACT-OP', 'BeginStationInstruction', first.id, { revision: 1 });
      const duplicate = await punch.call(
        '/production-execution/v1/commands',
        productionCommand('BeginStationInstruction', first.id, { revision: 1 }),
        h.people.customerId,
        { 'x-erp-execution-role': 'ACT-OP' },
      );
      assert.equal(duplicate.status, 422);
      await execute(punch, 'ACT-OP', 'ConfirmStationInstruction', first.id, { revision: 1 });
      const beforeDispatch = await angle.call(
        '/production-execution/v1/commands',
        productionCommand('ConfirmStationInstruction', last.id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          output: { kg: '110' },
        }),
        h.people.customerId,
        { 'x-erp-execution-role': 'ACT-OP' },
      );
      assert.equal(beforeDispatch.status, 422);
      assert.equal(
        planningObject(planningObject(await beforeDispatch.json()).result).family,
        'GUARD_STATE',
      );
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM production.operation WHERE operation_id=$1',
            [last.id],
          )
        ).rows[0]?.state,
        'PLANNED',
      );
      const dispatch = await manager.call(
        '/production/v1/commands',
        productionCommand('DispatchStationTask', first.id, {
          nextOperationId: last.id,
          expectedRouteVersion: 1,
        }),
        h.people.customerId,
      );
      assert.equal(dispatch.status, 200);
      await execute(angle, 'ACT-OP', 'ConfirmStationInstruction', last.id, {
        revision: 1,
        inputs: [{ unitId: f.source.unitId, kg: '110' }],
        output: { kg: '110' },
      });
      const facts = await mesFacts(db, f.orderId),
        output = facts.find((row) => row.kind === 'OUTPUT')!.data;
      assert.equal(output.disposition, 'FINAL');
      assert.equal(output.kg, '110');
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '0');
      assert.equal(typeof output.unitId, 'string');
      assert.equal((await mesInventory(db, output.unitId as string))?.state, 'AVAILABLE');
      assert.equal(
        (
          await angle.call(
            '/production-execution/v1/commands',
            productionCommand('CompleteProductionOrder', f.orderId),
            h.people.customerId,
            { 'x-erp-execution-role': 'ACT-OP' },
          )
        ).status,
        400,
      );
      await execute(manager, 'ACT-PLAN', 'CompleteProductionOrder', f.orderId);
      await execute(manager, 'ACT-PLAN', 'CloseProductionOrder', f.orderId);
      const detail = await planningResponse(
        await manager.call(
          '/production-execution/v1/work/detail',
          { productionOrderId: f.orderId },
          h.people.customerId,
          { 'x-erp-execution-role': 'ACT-PLAN' },
        ),
      );
      assert.equal(planningObject(detail.order).state, 'CLOSED');
      const activity = await planningResponse(
        await manager.call(
          '/production-execution/v1/activity/query',
          { productionOrderId: f.orderId },
          h.people.customerId,
          { 'x-erp-execution-role': 'ACT-PLAN' },
        ),
      );
      assert.ok(
        planningRows(activity.items).some((row) => row.kind === 'ConfirmStationInstruction'),
      );
    } finally {
      await h.close();
    }
  }));

void test('execution binds cursors to the station/customer/role context and revokes reads and replay with current grants', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const first = await h.released(['PUNCH'], 'MES-CURSOR-A'),
        second = await h.released(['PUNCH'], 'MES-CURSOR-B');
      const client = h.client('sales.' + mesAccounts[0]);
      const self = await client.login();
      const manager = h.client();
      await manager.login();
      const assigned = await manager.call(
        '/production/v1/commands',
        productionCommand('SetStationResponsibility', randomUUID(), {
          station: 'PUNCH',
          operatorAccountId: self.accountId,
          expectedAssignmentId: null,
        }),
      );
      assert.equal(assigned.status, 200);
      const call = (
        suffix: string,
        input: unknown = {},
        customer: string | undefined = h.people.customerId,
      ) =>
        client.call('/production-execution/v1/' + suffix, input, customer, {
          'x-erp-execution-role': 'ACT-OP',
        });
      const page = await planningResponse(await call('work/query', { limit: 1 }, undefined));
      assert.equal(planningRows(page.items).length, 1);
      assert.equal(typeof page.nextCursor, 'string');
      assert.equal(
        (
          await call(
            'work/query',
            { limit: 1, cursor: page.nextCursor, filters: { state: 'IN_PROGRESS' } },
            undefined,
          )
        ).status,
        400,
      );
      assert.equal(
        (
          await call(
            'work/detail',
            { productionOrderId: first.orderId, operationId: first.operations[0]!.id },
            h.people.otherCustomerId,
          )
        ).status,
        404,
      );
      assert.equal(
        (await call('work/detail', { productionOrderId: randomUUID(), operationId: randomUUID() }))
          .status,
        404,
      );
      const command = productionCommand('BeginStationInstruction', second.operations[0]!.id, {
        revision: 1,
      });
      assert.equal((await call('commands', command)).status, 200);
      const replay = await call('commands', command);
      assert.equal(replay.status, 200);
      assert.equal(planningObject(await replay.json()).replayed, true);
      await db.owner.query(
        'DELETE FROM identity.operator_station_grant WHERE installation_id=$1 AND account_id=$2',
        [installation, self.accountId],
      );
      assert.equal(
        planningRows((await planningResponse(await call('work/query', {}, undefined))).items)
          .length,
        0,
      );
      assert.equal(
        (
          await call('work/detail', {
            productionOrderId: second.orderId,
            operationId: second.operations[0]!.id,
          })
        ).status,
        404,
      );
      assert.ok([403, 422].includes((await call('commands', command)).status));
    } finally {
      await h.close();
    }
  }));
