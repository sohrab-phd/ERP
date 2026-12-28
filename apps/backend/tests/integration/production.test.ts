import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import {
  mesBrowserHarness,
  mesAccounts,
  mesStations,
  mesFacts,
  mesInventory,
} from '../support/mes-browser-harness.js';
import { productionCommand, productionCounts } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

// Station grants do not confer operational responsibility. Exercise the current
// manager-issued assignment instead of bypassing authorizeStation's custody guard.
async function assignStations(
  db: Parameters<typeof mesBrowserHarness>[0],
  h: Awaited<ReturnType<typeof mesBrowserHarness>>,
) {
  for (const [index, station] of mesStations.entries()) {
    const account = await db.owner.query<{ account_id: string }>(
      'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
      [installation, 'sales.' + mesAccounts[index]],
    );
    completed(
      await h.run(
        productionCommand('SetStationResponsibility', randomUUID(), {
          station,
          operatorAccountId: account.rows[0]!.account_id,
          expectedAssignmentId: null,
        }),
      ),
      'accepted',
    );
  }
}

void test('instruction result consumes source once and commits measured final/offcut/scrap with IPS, audit and exact replay', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      await assignStations(db, h);
      const f = await h.released(['PUNCH'], 'MES-EXACT-110', '110'),
        op = f.operations[0]!.id;
      const actor = await h.app.identity.context(
        h.people.tokens.get(mesAccounts[0])!,
        'ACT-OP',
        h.people.customerId,
      );
      const grants = await db.owner.query<{ actor_role: string }>(
        'SELECT actor_role FROM identity.role_grant WHERE installation_id=$1 AND account_id=(SELECT account_id FROM identity.account WHERE installation_id=$1 AND person_id=$2)',
        [actor.installationId, actor.principal.subject],
      );
      assert.deepEqual(
        grants.rows.map((row) => row.actor_role),
        ['ACT-OP'],
      );
      const allocation = await h.run(
        productionCommand('AllocateProductionMaterial', randomUUID(), {
          productionOrderId: f.orderId,
          unitId: f.source.unitId,
          kg: '1',
        }),
        actor,
      );
      assert.notEqual(allocation.status, 'completed', 'Operator cannot allocate material');
      const request = productionCommand('ConfirmStationInstruction', op, {
        revision: 1,
        inputs: [{ unitId: f.source.unitId, kg: '110' }],
        output: { kg: '70' },
        remainder: [{ sourceUnitId: f.source.unitId, kg: '40' }],
      });
      const accepted = completed(await h.run(request, actor), 'accepted');
      assert.deepEqual(await mesFacts(db, f.orderId), []);
      const event = await db.owner.query<{ event_no: string }>(
        "SELECT event_no::text FROM production.station_event WHERE operation_id=$1 AND kind='RESULT_REPORTED'",
        [op],
      );
      // UAT-15 moved residual/scrap classification from the operator to the manager.
      completed(
        await h.run(
          productionCommand('ClassifyStationMaterial', op, {
            revision: 1,
            expectedResultEventId: event.rows[0]!.event_no,
            residuals: [{ sourceUnitId: f.source.unitId, kg: '20' }],
            scraps: [{ sourceUnitId: f.source.unitId, kg: '20' }],
          }),
        ),
        'accepted',
      );
      const before = await productionCounts(db);
      const facts = await mesFacts(db, f.orderId);
      assert.equal(facts.length, 4);
      assert.ok(facts.every((row) => row.operationId === op));
      const output = facts.find((row) => row.kind === 'OUTPUT')!.data,
        offcut = facts.find((row) => row.kind === 'RESIDUAL')!.data;
      assert.equal(output.kg, '70');
      assert.equal(output.disposition, 'FINAL');
      assert.deepEqual(output.sourceUnitIds, [f.source.unitId]);
      assert.equal(offcut.kg, '20');
      assert.equal(offcut.sourceUnitId, f.source.unitId);
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '0');
      assert.equal((await mesInventory(db, output.unitId as string))?.kg, '70');
      assert.equal((await mesInventory(db, offcut.unitId as string))?.kg, '20');
      const replay = completed(await h.run(request, actor), 'accepted');
      assert.equal(replay.replayed, true);
      assert.equal(replay.executionId, accepted.executionId);
      assert.deepEqual(await productionCounts(db), { ...before, audits: before.audits + 1 });
    } finally {
      await h.close();
    }
  }));

void test('processing passes original identity; actual WIP lineage and final kg do not double count retained source', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      await assignStations(db, h);
      const f = await h.released(undefined, 'MES-PARTIAL-110', '110', '70');
      const actors = await Promise.all(
        mesAccounts.map((name) =>
          h.app.identity.context(h.people.tokens.get(name)!, 'ACT-OP', h.people.customerId),
        ),
      );
      const run = (i: number, payload: JsonObject) =>
        h.run(
          productionCommand('ConfirmStationInstruction', f.operations[i]!.id, payload),
          actors[i],
        );
      const before = (await productionCounts(db)).ledger;
      completed(await run(0, { revision: 1 }), 'accepted');
      assert.equal((await productionCounts(db)).ledger, before);
      completed(
        await h.run(
          productionCommand('DispatchStationTask', f.operations[0]!.id, {
            nextOperationId: f.operations[1]!.id,
            expectedRouteVersion: 1,
          }),
        ),
        'accepted',
      );
      completed(
        await run(1, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '70' }],
          output: { kg: '70' },
        }),
        'accepted',
      );
      const wip = (await mesFacts(db, f.orderId)).find((row) => row.kind === 'OUTPUT')!.data
        .unitId as string;
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '40');
      assert.equal((await mesInventory(db, wip))?.state, 'ISSUED_TO_PRODUCTION');
      completed(
        await h.run(
          productionCommand('DispatchStationTask', f.operations[1]!.id, {
            nextOperationId: f.operations[2]!.id,
            expectedRouteVersion: 1,
          }),
        ),
        'accepted',
      );
      completed(
        await run(2, { revision: 1, inputs: [{ unitId: wip, kg: '70' }], output: { kg: '70' } }),
        'accepted',
      );
      const final = (await mesFacts(db, f.orderId)).find(
        (row) => row.kind === 'OUTPUT' && row.operationId === f.operations[2]!.id,
      )!.data;
      assert.deepEqual(final.sourceUnitIds, [wip]);
      assert.equal(final.kg, '70');
      assert.equal(final.disposition, 'FINAL');
      assert.equal((await mesInventory(db, wip))?.kg, '0');
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '40');
    } finally {
      await h.close();
    }
  }));

void test('unexplained mass rejection is durable and payload/manager claims cannot change its identity or authorize free-form output', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      await assignStations(db, h);
      const f = await h.released(['PUNCH'], 'MES-INVALID-110', '110'),
        actor = await h.app.identity.context(
          h.people.tokens.get(mesAccounts[0])!,
          'ACT-OP',
          h.people.customerId,
        ),
        op = f.operations[0]!.id;
      const request = productionCommand('ConfirmStationInstruction', op, {
        revision: 1,
        inputs: [{ unitId: f.source.unitId, kg: '110' }],
        output: { kg: '109' },
      });
      completed(await h.run(request, actor), 'rejected', 'GUARD_INVARIANT');
      const before = await productionCounts(db);
      assert.equal(completed(await h.run(request, actor), 'rejected').replayed, true);
      assert.deepEqual(await productionCounts(db), { ...before, audits: before.audits + 1 });
      assert.deepEqual(await mesFacts(db, f.orderId), []);
      assert.equal(
        (await h.run({ ...request, payload: { ...request.payload, output: { kg: '110' } } }, actor))
          .status,
        'conflict',
      );
      assert.ok(
        ['admission-denied', 'completed'].includes(
          (
            await h.run(
              productionCommand('ConfirmStationInstruction', op, {
                ...request.payload,
                managerId: actor.principal.subject,
              }),
              actor,
            )
          ).status,
        ),
      );
      completed(
        await h.run(
          productionCommand('CompleteProductionOperation', op, {
            inputs: [],
            outputs: [],
            residuals: [],
            scraps: [],
            finalizeUnitIds: [],
          }),
          actor,
        ),
        'rejected',
        'GUARD_ACTOR',
      );
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '110');
      assert.deepEqual(await mesFacts(db, f.orderId), []);
    } finally {
      await h.close();
    }
  }));

void test('Coil to Sheet actual kg rejects fractions without rounding and normalizes accepted trailing zeroes', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      await assignStations(db, h);
      const f = await h.released(['PUNCH'], 'MES-WHOLE-110', '110'),
        actor = await h.app.identity.context(
          h.people.tokens.get(mesAccounts[0])!,
          'ACT-OP',
          h.people.customerId,
        ),
        op = f.operations[0]!.id;
      for (const payload of [
        {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '109.5' }],
          output: { kg: '109.5' },
        },
        {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          output: { kg: '109.5' },
          remainder: [{ sourceUnitId: f.source.unitId, kg: '0.5' }],
        },
      ] as JsonObject[]) {
        const command = productionCommand('ConfirmStationInstruction', op, payload);
        completed(await h.run(command, actor), 'rejected', 'GUARD_INVARIANT');
        assert.equal(completed(await h.run(command, actor), 'rejected').replayed, true);
      }
      // Operators cannot submit a scrap classification, even for fractional kg;
      // the public payload guard rejects it before durable material validation.
      assert.equal(
        (
          await h.run(
            productionCommand('ConfirmStationInstruction', op, {
              revision: 1,
              inputs: [{ unitId: f.source.unitId, kg: '110' }],
              output: { kg: '109.5' },
              scrap: [{ sourceUnitId: f.source.unitId, kg: '0.5' }],
            }),
            actor,
          )
        ).status,
        'admission-denied',
      );
      assert.deepEqual(await mesFacts(db, f.orderId), []);
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', op, {
            revision: 1,
            inputs: [{ unitId: f.source.unitId, kg: '110.0' }],
            output: { kg: '110.00' },
          }),
          actor,
        ),
        'accepted',
      );
      assert.ok((await mesFacts(db, f.orderId)).every((row) => row.data.kg === '110'));
    } finally {
      await h.close();
    }
  }));
void test('draft revisions retain snapshots, release requires current instructions, and obsolete/runtime routes cannot execute', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      await assignStations(db, h);
      const demand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '110' }),
        orderId = randomUUID(),
        old = randomUUID(),
        first = randomUUID(),
        last = randomUUID();
      const run = async (name: string, id: string, payload: JsonObject = {}) =>
        completed(await h.run(productionCommand(name, id, payload)), 'accepted');
      await run('DraftProductionOrder', orderId, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
      });
      await run('PlanProductionOrder', orderId, {
        expectedRouteVersion: 0,
        route: [{ id: old, station: 'PUNCH' }],
      });
      await run('PlanProductionOrder', orderId, {
        expectedRouteVersion: 1,
        route: [
          { id: first, station: 'PUNCH' },
          { id: last, station: 'ANGLE_SHEAR' },
        ],
      });
      assert.equal(
        (
          await db.runtime.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM production.route_snapshot WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]?.n,
        2,
      );
      completed(
        await h.run(
          productionCommand('ReleaseProductionOrder', orderId, { expectedRouteVersion: 2 }),
        ),
        'rejected',
        'GUARD_STATE',
      );
      await run('SetStationInstruction', first, {
        expectedRevision: 0,
        instruction: {
          description: 'Synthetic original preparation',
          mode: 'PROCESS',
          input: { kind: 'ISSUED' },
        },
      });
      await run('SetStationInstruction', last, {
        expectedRevision: 0,
        instruction: {
          description: 'Synthetic final conversion',
          mode: 'TRANSFORM',
          input: { kind: 'PREDECESSOR' },
          maxInputKg: '110',
          output: { kind: 'SHEET', description: 'Synthetic final sheet' },
        },
      });
      const source = await h.legacy('110', 'MES-ROUTE-110'),
        allocation = randomUUID();
      await run('AllocateProductionMaterial', allocation, {
        productionOrderId: orderId,
        unitId: source.unitId,
        kg: '110',
      });
      await run('ReleaseProductionOrder', orderId, { expectedRouteVersion: 2 });
      await run('IssueAllocatedMaterial', allocation, {
        expectedUnitId: source.unitId,
        expectedPhysicalKg: '110',
      });
      const punch = await h.app.identity.context(
          h.people.tokens.get(mesAccounts[0])!,
          'ACT-OP',
          h.people.customerId,
        ),
        angle = await h.app.identity.context(
          h.people.tokens.get(mesAccounts[2])!,
          'ACT-OP',
          h.people.customerId,
        );
      completed(
        await h.run(productionCommand('BeginStationInstruction', old, { revision: 1 }), punch),
        'rejected',
        'GUARD_STATE',
      );
      completed(
        await h.run(productionCommand('BeginStationInstruction', last, { revision: 1 }), angle),
        'rejected',
        'GUARD_STATE',
      );
      completed(
        await h.run(
          productionCommand('PlanProductionOrder', orderId, {
            route: [{ id: randomUUID(), station: 'PLASMA' }],
          }),
        ),
        'rejected',
        'GUARD_STATE',
      );
      const before = (await productionCounts(db)).ledger;
      completed(
        await h.run(productionCommand('BeginStationInstruction', first, { revision: 1 }), punch),
        'accepted',
      );
      completed(
        await h.run(productionCommand('ConfirmStationInstruction', first, { revision: 1 }), punch),
        'accepted',
      );
      assert.equal((await productionCounts(db)).ledger, before);
      await run('DispatchStationTask', first, { nextOperationId: last, expectedRouteVersion: 2 });
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', last, {
            revision: 1,
            inputs: [{ unitId: source.unitId, kg: '110' }],
            output: { kg: '110' },
          }),
          angle,
        ),
        'accepted',
      );
      await run('CompleteProductionOrder', orderId);
      await run('CloseProductionOrder', orderId);
      assert.equal(
        (await h.app.productionQuery('GetProductionOrder', orderId, h.planner))?.routeVersion,
        2,
      );
      assert.equal(
        (await h.app.productionQuery('GetProductionOrder', orderId, h.planner))?.state,
        'CLOSED',
      );
    } finally {
      await h.close();
    }
  }));
