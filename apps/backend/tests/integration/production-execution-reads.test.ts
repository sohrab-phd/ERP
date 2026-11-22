import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { ExecutionContext, JsonObject } from '@navard/shared-kernel';
import { withDatabase, type DatabaseFixture } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningObject,
  planningRows,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import type { ExecutionBrowserReadKind } from '../../src/transport/production-execution-browser-http.js';

async function executionFixture(db: DatabaseFixture) {
  const h = await productionPlanningHarness(db);
  await h.people.person('execution-op', 'ACT-OP', h.people.customerId);
  await db.owner.query(
    'UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1',
    [installation],
  );
  const token = h.people.tokens.get('execution-op')!;
  const principal = await h.app.identity.executionReader(token, 'ACT-OP');
  const actor = await h.app.identity.executionContext(principal, h.people.customerId);
  const query = async (
    kind: ExecutionBrowserReadKind,
    input: unknown,
    customerId = h.people.customerId,
  ) =>
    planningObject(
      planningObject(
        await h.app.executionReadQuery(
          kind,
          input,
          principal,
          customerId,
          new AbortController().signal,
        ),
      ).data,
    );
  const run = (
    command: string,
    target: string,
    payload: JsonObject = {},
    who: ExecutionContext = actor,
  ) => h.run(productionCommand(command, target, payload), who);
  return { ...h, principal, actor, query, execute: run };
}

void test('execution SQL discovery keeps current route/customer before keyset paging and excludes obsolete route operations', async () =>
  withDatabase(async (db) => {
    const h = await executionFixture(db);
    try {
      const p = await h.prepare({ allocation: false }),
        foreign = await h.prepare({ allocation: false, foreign: true });
      const first = await h.query('work/query', {
        limit: 1,
        filters: { station: 'PUNCH', productionOrderId: p.orderId },
      });
      const rows = planningRows(first.items);
      assert.equal(rows.length, 1);
      assert.equal(rows[0]!.productionOrderId, p.orderId);
      assert.equal(rows[0]!.station, 'PUNCH');
      assert.equal(typeof first.nextCursor, 'string');
      const next = await h.query('work/query', {
        limit: 1,
        filters: { station: 'PUNCH', productionOrderId: p.orderId },
        cursor: first.nextCursor,
      });
      assert.equal(planningRows(next.items).length, 1);
      assert.notEqual(planningRows(next.items)[0]!.operationId, rows[0]!.operationId);
      assert.ok(planningRows(next.items).every((r) => r.productionOrderId !== foreign.orderId));
      await assert.rejects(
        h.query('work/query', {
          limit: 1,
          filters: { station: 'PLASMA', productionOrderId: p.orderId },
          cursor: first.nextCursor,
        }),
      );
      await assert.rejects(
        h.query('work/detail', { productionOrderId: foreign.orderId }),
        (e) => e instanceof Error && 'status' in e && e.status === 404,
      );
      await assert.rejects(
        h.query('work/detail', { productionOrderId: p.orderId }, h.people.otherCustomerId),
      );
      const revised = await h.prepare({ allocation: false, release: false });
      const current = randomUUID();
      completed(
        await h.run(
          productionCommand('PlanProductionOrder', revised.orderId, {
            route: [{ id: current, station: 'PLASMA' }],
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(productionCommand('ReleaseProductionOrder', revised.orderId)),
        'accepted',
      );
      const currentWork = planningRows(
        (await h.query('work/query', { filters: { productionOrderId: revised.orderId } })).items,
      );
      assert.deepEqual(
        currentWork.map((r) => r.operationId),
        [current],
      );
      assert.equal(currentWork[0]!.station, 'PLASMA');
      const detail = await h.query('work/detail', { productionOrderId: revised.orderId });
      assert.deepEqual(
        planningRows(detail.operations).map((r) => r.id),
        [current],
      );
      assert.equal(Object.hasOwn(planningObject(detail.order), 'orderBinding'), false);
    } finally {
      await h.close();
    }
  }));

void test('execution SQL distinguishes remaining allocation from physical original remainder and own partially consumed WIP', async () =>
  withDatabase(async (db) => {
    const h = await executionFixture(db);
    try {
      const p = await h.prepare({ issue: true }),
        wip = randomUUID(),
        final = randomUUID(),
        location = randomUUID();
      completed(await h.execute('StartProductionOrder', p.orderId), 'accepted');
      completed(await h.execute('StartProductionOperation', p.ops[0]!), 'accepted');
      completed(await h.execute('RecordStationEntry', p.ops[0]!), 'accepted');
      completed(
        await h.execute('CompleteProductionOperation', p.ops[0]!, {
          inputs: [{ unitId: p.source, kg: '20' }],
          outputs: [
            {
              unitId: wip,
              kg: '20',
              kind: 'SHEET',
              locationId: location,
              sourceUnitIds: [p.source],
            },
          ],
          residuals: [],
          scraps: [],
          finalizeUnitIds: [],
        }),
        'accepted',
      );
      const count = () =>
        db.owner.query<{ n: number }>('SELECT count(*)::int n FROM inventory.ledger');
      const before = (await count()).rows[0]!.n;
      const materials = planningRows(
        (await h.query('materials/query', { productionOrderId: p.orderId })).items,
      );
      const source = materials.find((r) => r.unitId === p.source)!,
        intermediate = materials.find((r) => r.unitId === wip)!;
      assert.equal(source.kg, '90');
      assert.equal(source.remainingAuthorizedKg, '50');
      assert.equal(source.source, 'ISSUED');
      assert.equal(intermediate.kg, '20');
      assert.equal(intermediate.remainingAuthorizedKg, '20');
      assert.equal(intermediate.source, 'WIP');
      assert.equal(intermediate.canFinalize, true);
      const activities = planningRows(
        (await h.query('activity/query', { productionOrderId: p.orderId })).items,
      );
      assert.ok(activities.some((r) => r.kind === 'StartProductionOrder'));
      assert.ok(
        activities.some((r) => r.kind === 'StartProductionOperation' && r.operationId === p.ops[0]),
      );
      assert.ok(
        activities.some(
          (r) => r.kind === 'CompleteProductionOperation' && r.operationId === p.ops[0],
        ),
      );
      assert.ok(activities.some((r) => r.kind === 'CONSUMPTION'));
      assert.ok(activities.every((r) => Number.isFinite(Date.parse(String(r.occurredAt)))));
      assert.ok(
        activities.every((r) => planningObject(r.actor).subject === h.actor.principal.subject),
      );
      assert.equal((await count()).rows[0]!.n, before, 'owner reads never post stock');
      completed(await h.execute('StartProductionOperation', p.ops[1]!), 'accepted');
      completed(
        await h.execute('CompleteProductionOperation', p.ops[1]!, {
          inputs: [
            { unitId: p.source, kg: '10' },
            { unitId: wip, kg: '10' },
          ],
          outputs: [
            {
              unitId: final,
              kg: '20',
              kind: 'SHEET',
              locationId: location,
              sourceUnitIds: [p.source, wip],
            },
          ],
          residuals: [],
          scraps: [],
          finalizeUnitIds: [],
        }),
        'accepted',
      );
      const after = planningRows(
        (await h.query('materials/query', { productionOrderId: p.orderId })).items,
      );
      const partial = after.find((r) => r.unitId === wip)!;
      assert.equal(partial.kg, '10');
      assert.equal(partial.remainingAuthorizedKg, '10');
      assert.equal(partial.canFinalize, false);
      assert.equal(after.find((r) => r.unitId === p.source)!.remainingAuthorizedKg, '40');
      assert.equal(
        after.some((r) => r.unitId === final),
        false,
        'final AVAILABLE stock is not an issued execution source',
      );
    } finally {
      await h.close();
    }
  }));
