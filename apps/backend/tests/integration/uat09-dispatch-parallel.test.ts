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
import { IdentityService } from '../../src/modules/identity/index.js';
import { PostgresIdentityStore } from '../../src/infrastructure/postgresql/identity-store.js';
import { salesCommand } from '../support/sales-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import {
  planningResponse,
  planningRows,
  planningObject,
} from '../support/production-planning-browser-harness.js';

void test('branch dispatch requires manager authorization after task completion and preserves independent material custody', async () =>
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
      const responsibilityIds = mesAccounts.map(() => randomUUID());
      for (const [index, station] of ['PUNCH', 'GUILLOTINE_1M', 'ANGLE_SHEAR'].entries()) {
        const accountId = (
          await db.owner.query<{ account_id: string }>(
            'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
            [installation, 'sales.' + mesAccounts[index]],
          )
        ).rows[0]!.account_id;
        await run('SetStationResponsibility', responsibilityIds[index]!, {
          station,
          operatorAccountId: accountId,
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
      await run('BeginStationInstruction', b1.id, { revision: 1 }, punch, false);
      await run('RecordStationEntry', b1.id, {}, punch, false);
      await Promise.all([
        run('BeginStationInstruction', a0.id, { revision: 1 }, punch),
        run('BeginStationInstruction', b0.id, { revision: 1 }, angle),
      ]);
      const early = productionCommand('DispatchStationTask', b0.id, {
        nextOperationId: b1.id,
        expectedRouteVersion: 1,
      });
      completed(await h.run(early), 'rejected', 'GUARD_STATE');
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM production.task_dispatch WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]?.n,
        0,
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
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM production.operation WHERE operation_id=$1',
            [a0.id],
          )
        ).rows[0]?.state,
        'IN_PROGRESS',
      );
      const queued = await planningResponse(
        await manager.call('/production/v1/dispatches/query', { limit: 10 }),
      );
      const queuedBranch = planningRows(queued.items).find((row) => row.id === b1.id);
      assert.ok(queuedBranch);
      assert.equal(queuedBranch.productionOrderId, orderId);
      assert.equal(queuedBranch.branchId, branchB.id);
      assert.equal(queuedBranch.predecessorId, b0.id);
      assert.equal(queuedBranch.destinationStation, b1.station);
      assert.ok(typeof queuedBranch.completedAt === 'string');
      assert.equal(
        planningRows(queued.items).some((row) => row.id === a1.id),
        false,
      );
      assert.deepEqual(await ready(), []);
      await run('BeginStationInstruction', b1.id, { revision: 1 }, punch, false);
      await run('ConfirmStationInstruction', b1.id, { revision: 1 }, punch, false);
      const forged = await h.run(
        productionCommand('DispatchStationTask', b0.id, {
          nextOperationId: b1.id,
          expectedRouteVersion: 1,
        }),
        punch,
      );
      assert.equal(forged.status, 'admission-denied');
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM production.task_dispatch WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]?.n,
        0,
      );
      const foreignInstallation = randomUUID(),
        foreignAccount = randomUUID(),
        foreignUsername = `uat09-${randomUUID()}`;
      await db.owner.query(
        "INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) SELECT $1,$2,$3,$4,password_hash FROM identity.account WHERE username='sales.plan' LIMIT 1",
        [foreignInstallation, foreignAccount, randomUUID(), foreignUsername],
      );
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-PLAN','')",
        [foreignInstallation, foreignAccount],
      );
      const foreignIdentity = new IdentityService(
        new PostgresIdentityStore(db.runtime),
        db.transactions,
        foreignInstallation,
        foreignInstallation,
      );
      const foreignLogin = await foreignIdentity.login(
        foreignUsername,
        'synthetic sales individual password',
      );
      const foreignActor = await foreignIdentity.context(
        foreignLogin.token,
        'ACT-PLAN',
        customerId,
      );
      const foreignAttempt = await h.run(
        productionCommand('DispatchStationTask', b0.id, {
          nextOperationId: b1.id,
          expectedRouteVersion: 1,
        }),
        foreignActor,
      );
      assert.equal(foreignAttempt.status, 'admission-denied');
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM production.task_dispatch WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]?.n,
        0,
      );
      await run(
        'DispatchStationTask',
        b0.id,
        { nextOperationId: a1.id, expectedRouteVersion: 1 },
        undefined,
        false,
      );
      await run(
        'DispatchStationTask',
        b0.id,
        { nextOperationId: b1.id, expectedRouteVersion: 99 },
        undefined,
        false,
      );
      const dispatchB = productionCommand('DispatchStationTask', b0.id, {
        nextOperationId: b1.id,
        expectedRouteVersion: 1,
      });
      const concurrent = await Promise.all([h.run(dispatchB), h.run(dispatchB)]);
      const dispatchResults = concurrent.map((result) => completed(result, 'accepted'));
      assert.equal(dispatchResults.filter((result) => result.replayed).length, 1);
      assert.equal(dispatchResults[0]!.executionId, dispatchResults[1]!.executionId);
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM production.task_dispatch WHERE order_id=$1 AND target_id=$2',
            [orderId, b1.id],
          )
        ).rows[0]?.n,
        1,
      );
      const afterDispatch = await planningResponse(
        await manager.call('/production/v1/dispatches/query', { limit: 10 }),
      );
      assert.equal(
        planningRows(afterDispatch.items).some((row) => row.id === b1.id),
        false,
      );
      const dispatchTime = await db.owner.query<{ valid: boolean }>(
        `SELECT (d.dispatched_at >= e.occurred_at) AS valid FROM production.task_dispatch d
         JOIN production.station_event e ON e.installation_id=d.installation_id AND e.order_id=d.order_id
          AND e.operation_id=d.predecessor_id AND e.kind='RESULT'
         WHERE d.order_id=$1 AND d.predecessor_id=$2 AND d.target_id=$3`,
        [orderId, b0.id, b1.id],
      );
      assert.deepEqual(dispatchTime.rows, [{ valid: true }]);
      await assert.rejects(
        db.owner.query(
          'UPDATE production.task_dispatch SET dispatched_at=clock_timestamp() WHERE order_id=$1 AND target_id=$2',
          [orderId, b1.id],
        ),
      );
      await assert.rejects(
        db.owner.query('DELETE FROM production.task_dispatch WHERE order_id=$1 AND target_id=$2', [
          orderId,
          b1.id,
        ]),
      );
      assert.deepEqual(await ready(), [b1.id]);
      await run('RecordStationEntry', b1.id, {}, punch);
      const arrival = await db.owner.query<{ valid: boolean }>(
        `SELECT (f.occurred_at >= d.dispatched_at) AS valid FROM production.source_fact f
         JOIN production.task_dispatch d ON d.installation_id=f.installation_id AND d.order_id=f.order_id AND d.target_id=f.operation_id
         WHERE f.order_id=$1 AND f.operation_id=$2 AND f.kind='ENTRY'`,
        [orderId, b1.id],
      );
      assert.deepEqual(arrival.rows, [{ valid: true }]);
      const bResult = await read('work/detail', { productionOrderId: orderId });
      const bMeasured = planningRows(bResult.operations).find((row) => row.id === b0.id)!;
      assert.equal(bMeasured.branchId, branchB.id);
      await run('ConfirmStationInstruction', b1.id, { revision: 1 }, punch);
      await run('CompleteProductionOrder', orderId, {}, undefined, false);
      assert.deepEqual(await mesInventory(db, sourceA.unitId), {
        state: 'ISSUED_TO_PRODUCTION',
        kg: '50',
        reserved: '0',
        ledger: 1,
      });
      await run('ConfirmStationInstruction', a0.id, { revision: 1 }, punch);
      assert.deepEqual(await ready(), []);
      await run('BeginStationInstruction', a1.id, { revision: 1 }, guillotine, false);
      const dispatchA = productionCommand('DispatchStationTask', a0.id, {
        nextOperationId: a1.id,
        expectedRouteVersion: 1,
      });
      // Station-owned work and dispatch remain valid without an assigned operator.
      await run('EndStationResponsibility', responsibilityIds[1]!);
      await db.owner.query(
        "CREATE FUNCTION envelope_test.uat09_dispatch_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.command='DispatchStationTask' THEN RAISE EXCEPTION 'synthetic dispatch audit failure'; END IF; RETURN NEW; END $$",
      );
      await db.owner.query(
        'CREATE TRIGGER uat09_dispatch_audit_failure BEFORE INSERT ON kernel.audit_event FOR EACH ROW EXECUTE FUNCTION envelope_test.uat09_dispatch_audit_failure()',
      );
      try {
        assert.equal((await h.run(dispatchA)).status, 'technical');
        assert.equal(
          (
            await db.owner.query<{ n: number }>(
              'SELECT count(*)::int AS n FROM production.task_dispatch WHERE order_id=$1 AND target_id=$2',
              [orderId, a1.id],
            )
          ).rows[0]?.n,
          0,
        );
        assert.deepEqual(await ready(), []);
      } finally {
        await db.owner.query('DROP TRIGGER uat09_dispatch_audit_failure ON kernel.audit_event');
        await db.owner.query('DROP FUNCTION envelope_test.uat09_dispatch_audit_failure()');
      }
      completed(await h.run(dispatchA), 'accepted');
      assert.deepEqual(await ready(), [a1.id]);
      const unassignedAttempt = await h.run(
        productionCommand('BeginStationInstruction', a1.id, { revision: 1 }),
        guillotine,
      );
      assert.equal(unassignedAttempt.status, 'admission-denied');
      if (unassignedAttempt.status === 'admission-denied')
        assert.equal(unassignedAttempt.family, 'GUARD_ACTOR');
      const stations = await planningResponse(
        await manager.call('/production/v1/stations/query', { limit: 25 }),
      );
      const unassigned = planningRows(stations.items).find(
        (row) => row.station === 'GUILLOTINE_1M',
      )!;
      assert.equal(unassigned.assignmentId, null);
      assert.equal(unassigned.pendingTaskCount, 1);
      const accountId = (
        await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [installation, 'sales.' + mesAccounts[1]],
        )
      ).rows[0]!.account_id;
      await run('SetStationResponsibility', randomUUID(), {
        station: 'GUILLOTINE_1M',
        operatorAccountId: accountId,
        expectedAssignmentId: null,
      });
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
