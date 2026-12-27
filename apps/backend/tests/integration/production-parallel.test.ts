import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { ExecutionContext, JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import {
  mesBrowserHarness,
  mesInventory,
  mesFacts,
  mesAccounts,
} from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { salesCommand } from '../support/sales-harness.js';
import { completed } from '../support/receipt-harness.js';
import {
  planningResponse,
  planningRows,
  planningObject,
} from '../support/production-planning-browser-harness.js';

void test('independent dimensional branches conserve demand and physical custody through concurrent starts, blocked work, measured handoff and aggregate closure', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const customerId = h.people.customerId;
      const itemId = randomUUID();
      const sale = salesCommand(customerId, {
        command: 'ApproveMakeDemand',
        payload: {
          customerId,
          assessmentId: randomUUID(),
          candidates: [],
          items: [
            {
              id: itemId,
              type: 'SHEET',
              description: 'Parallel synthetic split demand',
              requestedPieces: '10',
              dimensionsMm: { thickness: '2', width: '500', length: '1000' },
              allowPartialShipment: false,
            },
          ],
        },
      });
      completed(await h.app.command(JSON.stringify(sale), h.actor), 'accepted');
      const orderId = randomUUID();
      const branchA = { id: randomUUID(), name: 'مسیر الف', requestedPieces: '4' };
      const branchB = { id: randomUUID(), name: 'مسیر ب', requestedPieces: '6' };
      const route = [
        { id: randomUUID(), station: 'PUNCH', branchId: branchA.id },
        { id: randomUUID(), station: 'GUILLOTINE_1M', branchId: branchA.id },
        { id: randomUUID(), station: 'ANGLE_SHEAR', branchId: branchB.id },
        { id: randomUUID(), station: 'PUNCH', branchId: branchB.id },
      ];
      const [a0, a1, b0, b1] = route;
      assert.ok(a0 && a1 && b0 && b1);
      async function run(
        command: string,
        target: string,
        payload: JsonObject = {},
        actor?: ExecutionContext,
        accept = true,
      ) {
        return completed(
          await h.run(productionCommand(command, target, payload), actor),
          accept ? 'accepted' : 'rejected',
        );
      }
      await run('DraftProductionOrder', orderId, {
        salesOrderId: sale.target.id,
        itemId,
        materialBasis: {
          plannedInputKg: '110',
          basis: 'Independent measured raw units, 50 kg and 60 kg',
        },
      });
      await run(
        'PlanProductionOrder',
        orderId,
        {
          expectedRouteVersion: 0,
          route,
          branches: [branchA, { ...branchB, requestedPieces: '10' }],
        },
        undefined,
        false,
      );
      await run(
        'PlanProductionOrder',
        orderId,
        {
          expectedRouteVersion: 0,
          route: route.map((row, index) =>
            index === 2 ? { ...row, branchId: randomUUID() } : row,
          ),
          branches: [branchA, branchB],
        },
        undefined,
        false,
      );
      await run('PlanProductionOrder', orderId, {
        expectedRouteVersion: 0,
        route,
        branches: [branchA, branchB],
      });
      const sourceA = await h.legacy('50', 'PARALLEL-A-' + randomUUID());
      const sourceB = await h.legacy('60', 'PARALLEL-B-' + randomUUID());
      const allocationA = randomUUID(),
        allocationB = randomUUID();
      await run('AllocateProductionMaterial', allocationA, {
        productionOrderId: orderId,
        unitId: sourceA.unitId,
        kg: '50',
      });
      await run('AllocateProductionMaterial', allocationB, {
        productionOrderId: orderId,
        unitId: sourceB.unitId,
        kg: '60',
      });
      const output = (pieces: string) => ({
        kind: 'SHEET',
        description: 'Branch sheet product',
        pieces,
        locationId: randomUUID(),
        dimensionsMm: { thickness: '2', width: '500', length: '1000' },
      });
      const issueInstruction = (unitId: string, pieces = '6') => ({
        description: 'Approved branch transformation',
        mode: 'TRANSFORM',
        input: { kind: 'ISSUED', unitIds: [unitId] },
        maxInputKg: '60',
        output: output(pieces),
      });
      await run('SetStationInstruction', a0.id, {
        expectedRevision: 0,
        instruction: {
          description: 'Inspect and prepare assigned branch material',
          mode: 'PROCESS',
          input: { kind: 'ISSUED', unitIds: [sourceA.unitId] },
        },
      });
      await run(
        'SetStationInstruction',
        b0.id,
        { expectedRevision: 0, instruction: issueInstruction(sourceA.unitId) },
        undefined,
        false,
      );
      await run(
        'SetStationInstruction',
        b0.id,
        {
          expectedRevision: 0,
          instruction: { ...issueInstruction(sourceB.unitId), input: { kind: 'ISSUED' } },
        },
        undefined,
        false,
      );
      await run('SetStationInstruction', b0.id, {
        expectedRevision: 0,
        instruction: issueInstruction(sourceB.unitId),
      });
      await run(
        'SetStationInstruction',
        a1.id,
        {
          expectedRevision: 0,
          instruction: {
            description: 'Cut measured branch share',
            mode: 'TRANSFORM',
            input: { kind: 'PREDECESSOR' },
            maxInputKg: '50',
            output: output('10'),
          },
        },
        undefined,
        false,
      );
      await run('SetStationInstruction', a1.id, {
        expectedRevision: 0,
        instruction: {
          description: 'Cut measured branch share',
          mode: 'TRANSFORM',
          input: { kind: 'PREDECESSOR' },
          maxInputKg: '50',
          output: output('4'),
        },
      });
      await run('SetStationInstruction', b1.id, {
        expectedRevision: 0,
        instruction: {
          description: 'Finish existing measured branch sheets',
          mode: 'PROCESS',
          input: { kind: 'PREDECESSOR' },
          output: output('6'),
        },
      });
      await run('ReleaseProductionOrder', orderId, { expectedRouteVersion: 1 });
      for (const [id, unitId, kg] of [
        [allocationA, sourceA.unitId, '50'],
        [allocationB, sourceB.unitId, '60'],
      ] as const)
        await run('IssueAllocatedMaterial', id, { expectedUnitId: unitId, expectedPhysicalKg: kg });
      const actors = await Promise.all(
        mesAccounts.map((name) =>
          h.app.identity.context(h.people.tokens.get(name)!, 'ACT-OP', customerId),
        ),
      );
      const punch = actors[0]!,
        guillotine = actors[1]!,
        angle = actors[2]!;
      for (const [index, account] of mesAccounts.entries()) {
        const operator = await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [h.actor.installationId, 'sales.' + account],
        );
        await run('SetStationResponsibility', randomUUID(), {
          station: ['PUNCH', 'GUILLOTINE_1M', 'ANGLE_SHEAR'][index]!,
          operatorAccountId: operator.rows[0]!.account_id,
          expectedAssignmentId: null,
        });
      }
      const manager = h.client();
      await manager.login();
      const read = async (kind: string, input: unknown) =>
        planningResponse(
          await manager.call('/production-execution/v1/' + kind, input, customerId, {
            'x-erp-execution-role': 'ACT-PLAN',
          }),
        );
      const ready = async () =>
        planningRows(
          (await read('work/query', { filters: { productionOrderId: orderId, view: 'READY' } }))
            .items,
        )
          .map((row) => row.operationId)
          .sort();
      assert.deepEqual(await ready(), [a0.id, b0.id].sort());
      const planning = await planningResponse(
        await manager.call(
          '/production/v1/orders/detail',
          { productionOrderId: orderId },
          customerId,
        ),
      );
      assert.deepEqual(planningObject(planning.order).branches, [branchA, branchB]);
      const unauthorizedStation = await h.run(
        productionCommand('BeginStationInstruction', b0.id, { revision: 1 }),
        punch,
      );
      assert.equal(unauthorizedStation.status, 'admission-denied');
      if (unauthorizedStation.status === 'admission-denied')
        assert.equal(unauthorizedStation.family, 'GUARD_ACTOR');
      await run(
        'ConfirmStationInstruction',
        a1.id,
        {
          revision: 1,
          inputs: [{ unitId: sourceA.unitId, kg: '50' }],
          output: { kg: '50', pieces: '4' },
        },
        guillotine,
        false,
      );
      const unauthorizedLegacy = await h.run(
        productionCommand('StartProductionOperation', a0.id),
        punch,
      );
      completed(unauthorizedLegacy, 'rejected', 'GUARD_ACTOR');
      await Promise.all([
        run('BeginStationInstruction', a0.id, { revision: 1 }, punch),
        run('BeginStationInstruction', b0.id, { revision: 1 }, angle),
      ]);
      await run(
        'BlockStationInstruction',
        a0.id,
        {
          revision: 1,
          reasonCode: 'MACHINE_FAILURE',
          reason: 'Synthetic isolated A machine unavailable',
        },
        punch,
      );
      await run(
        'ConfirmStationInstruction',
        b0.id,
        {
          revision: 1,
          inputs: [{ unitId: sourceA.unitId, kg: '50' }],
          output: { kg: '50', pieces: '6' },
        },
        angle,
        false,
      );
      await run(
        'ConfirmStationInstruction',
        b0.id,
        {
          revision: 1,
          inputs: [{ unitId: sourceB.unitId, kg: '60' }],
          output: { kg: '60', pieces: '6' },
        },
        angle,
      );
      assert.deepEqual(await ready(), []);
      await run('DispatchStationTask', b0.id, { nextOperationId: b1.id, expectedRouteVersion: 1 });
      assert.deepEqual(await ready(), [b1.id]);
      const bResult = await read('work/detail', { productionOrderId: orderId });
      const bMeasured = planningRows(bResult.operations).find((row) => row.id === b0.id)!;
      assert.equal(bMeasured.branchId, branchB.id);
      const aBlocked = planningRows(bResult.operations).find((row) => row.id === a0.id);
      const blockedEventId = planningObject(aBlocked?.latestEvent).eventId;
      assert.equal(typeof blockedEventId, 'string');
      await run('ConfirmStationInstruction', b1.id, { revision: 1 }, punch);
      await run('CompleteProductionOrder', orderId, {}, undefined, false);
      assert.deepEqual(await mesInventory(db, sourceA.unitId), {
        state: 'ISSUED_TO_PRODUCTION',
        kg: '50',
        reserved: '0',
        ledger: 1,
      });
      await run('ResolveStationInstruction', a0.id, {
        revision: 1,
        expectedBlockedEventId: blockedEventId as string,
        reason: 'Approved continuation after synthetic repair',
      });
      await run('ConfirmStationInstruction', a0.id, { revision: 1 }, punch);
      assert.deepEqual(await ready(), []);
      await run('DispatchStationTask', a0.id, { nextOperationId: a1.id, expectedRouteVersion: 1 });
      assert.deepEqual(await ready(), [a1.id]);
      const completeA = productionCommand('ConfirmStationInstruction', a1.id, {
        revision: 1,
        inputs: [{ unitId: sourceA.unitId, kg: '50' }],
        output: { kg: '50', pieces: '4' },
      });
      completed(await h.run(completeA, guillotine), 'accepted');
      const beforeReplay = await mesFacts(db, orderId);
      const replay = completed(await h.run(completeA, guillotine), 'accepted');
      assert.equal(replay.replayed, true);
      assert.deepEqual(await mesFacts(db, orderId), beforeReplay);
      await run('CompleteProductionOrder', orderId);
      await run('CloseProductionOrder', orderId);
      const final = await read('work/detail', { productionOrderId: orderId });
      assert.equal(planningObject(final.order).state, 'CLOSED');
      assert.equal(planningObject(final.closure).ready, true);
      assert.deepEqual(await mesInventory(db, sourceA.unitId), {
        state: 'CONSUMED',
        kg: '0',
        reserved: '0',
        ledger: 2,
      });
      assert.deepEqual(await mesInventory(db, sourceB.unitId), {
        state: 'CONSUMED',
        kg: '0',
        reserved: '0',
        ledger: 2,
      });
      const facts = await mesFacts(db, orderId);
      assert.equal(facts.filter((row) => row.kind === 'CONSUMPTION').length, 2);
      assert.equal(facts.filter((row) => row.kind === 'OUTPUT').length, 2);
      assert.equal(facts.filter((row) => row.kind === 'FINALIZED').length, 1);
      const leafResults = (
        await db.runtime.query<{ pieces: string }>(
          "SELECT data->>'actualPieces' AS pieces FROM production.station_event WHERE order_id=$1 AND operation_id=ANY($2::uuid[]) AND kind='RESULT' ORDER BY operation_id",
          [orderId, [a1.id, b1.id]],
        )
      ).rows;
      assert.equal(
        leafResults.reduce((sum, row) => sum + BigInt(row.pieces), 0n),
        10n,
      );
    } finally {
      await h.close();
    }
  }));
