import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import { productionPlanningHarness } from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('a configured non-PUNCH station executes work when no PUNCH exists', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db, undefined, []);
    try {
      // Remove the unrelated synthetic production-harness fixtures before the
      // scenario; no production orders or responsibilities exist yet.
      await db.owner.query(
        'TRUNCATE production.station_catalog,production.station_responsibility,identity.operator_station_grant',
      );
      await h.people.person('no-punch-admin', 'ACT-SEC');
      await db.owner.query(
        "UPDATE identity.role_grant SET authority_scope_id=installation_id WHERE actor_role='ACT-SEC'",
      );
      const admin = h.people.tokens.get('no-punch-admin')!;
      const adminActor = await h.app.identity.context(admin, 'ACT-SEC');
      const station = randomUUID();
      completed(
        await h.app.command(
          JSON.stringify({
            command: 'SavePhysicalStation',
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'physical-station', id: station },
            payload: {
              displayName: 'Synthetic plasma',
              operationType: 'PLASMA',
              active: true,
              expectedRevision: null,
            },
            preconditions: {},
          }),
          adminActor,
        ),
        'accepted',
      );
      const account = await h.app.identity.createAccount(admin, {
        username: 'no.punch.operator',
        displayName: 'Synthetic operator',
        password: 'synthetic initial passphrase',
      });
      await h.app.identity.setGrant(admin, {
        accountId: account.accountId,
        actorRole: 'ACT-OP',
        enabled: true,
      });
      const initial = (
        await h.app.identity.login('no.punch.operator', 'synthetic initial passphrase')
      ).token;
      await h.app.identity.changePassword(initial, {
        currentPassword: 'synthetic initial passphrase',
        newPassword: 'synthetic personal passphrase',
      });
      const token = (
        await h.app.identity.login('no.punch.operator', 'synthetic personal passphrase')
      ).token;
      await h.app.identity.setOperatorStation(admin, {
        accountId: account.accountId,
        station,
        enabled: true,
      });
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station,
            operatorAccountId: account.accountId,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const operator = await h.app.identity.context(token, 'ACT-OP', h.people.customerId);
      const demand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '110' });
      const order = randomUUID(),
        operation = randomUUID(),
        allocation = randomUUID();
      const source = await h.legacy('110', 'NO-PUNCH-' + randomUUID());
      const run = async (command: string, id: string, payload: JsonObject = {}) =>
        completed(await h.run(productionCommand(command, id, payload)), 'accepted');
      await run('DraftProductionOrder', order, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
      });
      await run('PlanProductionOrder', order, {
        expectedRouteVersion: 0,
        route: [{ id: operation, station }],
      });
      await run('AllocateProductionMaterial', allocation, {
        productionOrderId: order,
        unitId: source.unitId,
        kg: '110',
      });
      await run('SetStationInstruction', operation, {
        expectedRevision: 0,
        instruction: {
          description: 'Synthetic preparation',
          mode: 'PROCESS',
          input: { kind: 'ISSUED', unitIds: [source.unitId] },
        },
      });
      await run('ReleaseProductionOrder', order, { expectedRouteVersion: 1 });
      await run('IssueAllocatedMaterial', allocation, {
        expectedUnitId: source.unitId,
        expectedPhysicalKg: '110',
      });
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', operation, { revision: 1 }),
          operator,
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', operation, { revision: 1 }),
          operator,
        ),
        'accepted',
      );
      const catalog = await db.owner.query<{ operation_type: string }>(
        'SELECT operation_type FROM production.station_catalog WHERE installation_id=$1',
        [installation],
      );
      assert.deepEqual(
        catalog.rows.map((row) => row.operation_type),
        ['PLASMA'],
      );
    } finally {
      await h.close();
    }
  }));
