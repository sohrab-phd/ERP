import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesFacts, mesInventory } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('reported material requires manager classification and posts segregated scrap exactly once', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const account = await db.owner.query<{ account_id: string }>(
        'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
        [installation, 'sales.mes-punch'],
      );
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'PUNCH',
            operatorAccountId: account.rows[0]!.account_id,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const f = await h.released(['PUNCH'], 'UAT15-SOURCE', '1500', '1000');
      const op = f.operations[0]!;
      const operator = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      completed(
        await h.run(productionCommand('BeginStationInstruction', op.id, { revision: 1 }), operator),
        'accepted',
      );
      const command = productionCommand('ConfirmStationInstruction', op.id, {
        revision: 1,
        inputs: [{ unitId: f.source.unitId, kg: '1000.0' }],
        output: { kg: '850.0' },
        remainder: [{ sourceUnitId: f.source.unitId, kg: '150.0' }],
      });
      for (const payload of [
        { ...command.payload, output: { kg: '849' } },
        {
          ...command.payload,
          inputs: [{ unitId: f.source.unitId, kg: '999.5' }],
          output: { kg: '849.5' },
        },
      ]) {
        completed(
          await h.run({ ...command, idempotency_key: randomUUID(), payload }, operator),
          'rejected',
        );
        assert.deepEqual(await mesFacts(db, f.orderId), []);
      }
      completed(await h.run(command, operator), 'accepted');
      assert.deepEqual(await mesFacts(db, f.orderId), []);
      const events = await db.owner.query<{
        event_no: string;
        data: { actuals: { remainder: { kg: string }[] } };
      }>(
        "SELECT event_no::text,data FROM production.station_event WHERE operation_id=$1 AND kind='RESULT_REPORTED'",
        [op.id],
      );
      assert.equal(events.rowCount, 1);
      assert.equal(events.rows[0]?.data.actuals.remainder[0]?.kg, '150');
      const decision = productionCommand('ClassifyStationMaterial', op.id, {
        revision: 1,
        expectedResultEventId: events.rows[0].event_no,
        residuals: [{ sourceUnitId: f.source.unitId, kg: '120' }],
        scraps: [{ sourceUnitId: f.source.unitId, kg: '30' }],
      });
      assert.equal(
        (await h.run({ ...decision, idempotency_key: randomUUID() }, operator)).status,
        'admission-denied',
      );
      completed(
        await h.run({
          ...decision,
          idempotency_key: randomUUID(),
          payload: { ...decision.payload, expectedResultEventId: '999999999' },
        }),
        'rejected',
      );
      completed(
        await h.run({
          ...decision,
          idempotency_key: randomUUID(),
          payload: { ...decision.payload, scraps: [{ sourceUnitId: f.source.unitId, kg: '29' }] },
        }),
        'rejected',
      );
      const competing = { ...decision, idempotency_key: randomUUID() };
      const results = await Promise.all([h.run(decision), h.run(competing)]);
      assert.equal(
        results.filter(
          (result) => result.status === 'completed' && result.result.outcome === 'accepted',
        ).length,
        1,
      );
      assert.equal(
        results.filter(
          (result) => result.status === 'completed' && result.result.outcome === 'rejected',
        ).length,
        1,
      );
      const winning =
        results[0]?.status === 'completed' && results[0].result.outcome === 'accepted'
          ? decision
          : competing;
      completed(await h.run(winning), 'accepted');
      completed(await h.run({ ...decision, idempotency_key: randomUUID() }), 'rejected');
      const facts = await mesFacts(db, f.orderId);
      assert.deepEqual(
        new Map(facts.map(({ kind, data }) => [kind, data.kg])),
        new Map([
          ['CONSUMPTION', '1000'],
          ['OUTPUT', '850'],
          ['RESIDUAL', '120'],
          ['SCRAP', '30'],
        ]),
      );
      const residual = facts.find((f) => f.kind === 'RESIDUAL')!.data.unitId as string;
      const scrap = facts.find((f) => f.kind === 'SCRAP')!.data.unitId as string;
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '500');
      assert.equal((await mesInventory(db, residual))?.kg, '120');
      assert.equal((await mesInventory(db, residual))?.state, 'AVAILABLE');
      assert.equal((await mesInventory(db, scrap))?.kg, '30');
      assert.equal((await mesInventory(db, scrap))?.state, 'SCRAPPED');
      completed(
        await h.run(
          productionCommand('AllocateProductionMaterial', randomUUID(), {
            productionOrderId: f.orderId,
            unitId: scrap,
            kg: '30',
          }),
        ),
        'rejected',
      );
      completed(
        await h.run(
          productionCommand('AllocateProductionMaterial', randomUUID(), {
            productionOrderId: f.orderId,
            unitId: residual,
            kg: '120',
          }),
        ),
        'accepted',
      );
      const sales = h.client('sales.first');
      await sales.login();
      const response = await sales.call(
        `/genealogy/backward/unit/${scrap}`,
        undefined,
        h.people.customerId,
        { 'x-erp-role': 'ACT-SALES' },
      );
      assert.equal(response.status, 200);
      const trace = (await response.json()) as {
        data: { nodes: { id: string }[]; edges: { kind: string; kg: string }[] };
      };
      assert.ok(trace.data.nodes.some((node) => node.id === f.source.unitId));
      assert.ok(trace.data.nodes.some((node) => node.id === scrap));
      assert.ok(trace.data.edges.some((edge) => edge.kind === 'SCRAP' && edge.kg === '30'));
      const origin = await db.owner.query<{ source_unit_id: string }>(
        `SELECT data->>'sourceUnitId' AS source_unit_id FROM production.source_fact WHERE operation_id=$1 AND kind='SCRAP'`,
        [op.id],
      );
      assert.equal(origin.rows[0]?.source_unit_id, f.source.unitId);
      const rows = await db.owner.query<{ matches: boolean }>(
        `SELECT b.on_hand=sum(l.on_hand_delta) AS matches FROM inventory.balance b JOIN inventory.ledger l USING (installation_id,authority_scope,unit_id) WHERE b.unit_id=ANY($1::uuid[]) GROUP BY b.unit_id,b.on_hand`,
        [[f.source.unitId, residual, scrap]],
      );
      assert.equal(rows.rowCount, 3);
      assert.ok(rows.rows.every((row) => row.matches));
    } finally {
      await h.close();
    }
  }));

void test('non-sheet measured results require whole kg and cannot report beyond issued allocation', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const account = await db.owner.query<{ account_id: string }>(
        'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
        [installation, 'sales.mes-punch'],
      );
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'PUNCH',
            operatorAccountId: account.rows[0]!.account_id,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const demand = await h.makeOrder([], { mode: 'MAKE', type: 'OTHER', kg: '110' });
      const source = await h.legacy('500', 'UAT15-NON-SHEET');
      const order = randomUUID(),
        op = randomUUID(),
        allocation = randomUUID();
      const manager = async (
        name: string,
        target: string,
        payload: Parameters<typeof productionCommand>[2],
      ) => completed(await h.run(productionCommand(name, target, payload)), 'accepted');
      await manager('DraftProductionOrder', order, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
      });
      await manager('PlanProductionOrder', order, {
        expectedRouteVersion: 0,
        route: [{ id: op, station: 'PUNCH' }],
      });
      await manager('AllocateProductionMaterial', allocation, {
        productionOrderId: order,
        unitId: source.unitId,
        kg: '110',
      });
      await manager('SetStationInstruction', op, {
        expectedRevision: 0,
        instruction: {
          description: 'Synthetic transformation',
          mode: 'TRANSFORM',
          input: { kind: 'ISSUED', unitIds: [source.unitId] },
          maxInputKg: '120',
          output: { kind: 'OTHER', description: 'Synthetic result', locationId: randomUUID() },
        },
      });
      await manager('ReleaseProductionOrder', order, { expectedRouteVersion: 1 });
      await manager('IssueAllocatedMaterial', allocation, {
        expectedUnitId: source.unitId,
        expectedPhysicalKg: '500',
      });
      const actor = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      completed(
        await h.run(productionCommand('BeginStationInstruction', op, { revision: 1 }), actor),
        'accepted',
      );
      for (const [input, output, remainder] of [
        ['110', '109.5', '0.5'],
        ['111', '110', '1'],
      ]) {
        completed(
          await h.run(
            productionCommand('ConfirmStationInstruction', op, {
              revision: 1,
              inputs: [{ unitId: source.unitId, kg: input! }],
              output: { kg: output! },
              remainder: [{ sourceUnitId: source.unitId, kg: remainder! }],
            }),
            actor,
          ),
          'rejected',
        );
        assert.deepEqual(await mesFacts(db, order), []);
        const events = await db.owner.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM production.station_event WHERE operation_id=$1 AND kind='RESULT_REPORTED'",
          [op],
        );
        assert.equal(events.rows[0]?.n, 0);
      }
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', op, {
            revision: 1,
            inputs: [{ unitId: source.unitId, kg: '110' }],
            output: { kg: '110' },
          }),
          actor,
        ),
        'accepted',
      );
      assert.equal(
        (await mesFacts(db, order)).find((fact) => fact.kind === 'OUTPUT')?.data.kg,
        '110',
      );
    } finally {
      await h.close();
    }
  }));
