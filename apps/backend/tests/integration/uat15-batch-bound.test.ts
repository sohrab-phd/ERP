import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesFacts } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('sixteen sources can each yield residual and scrap in one atomic bundle', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const account = await db.owner.query<{ account_id: string }>(
        'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
        [installation, 'sales.mes-punch'],
      );
      const run = async (
        command: string,
        id: string,
        payload: Parameters<typeof productionCommand>[2],
      ) => completed(await h.run(productionCommand(command, id, payload)), 'accepted');
      await run('SetStationResponsibility', randomUUID(), {
        station: 'PUNCH',
        operatorAccountId: account.rows[0]!.account_id,
        expectedAssignmentId: null,
      });
      const demand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '3200' });
      const order = randomUUID(),
        op = randomUUID();
      const sources: { unitId: string; allocation: string }[] = [];
      await run('DraftProductionOrder', order, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
      });
      await run('PlanProductionOrder', order, {
        expectedRouteVersion: 0,
        route: [{ id: op, station: 'PUNCH' }],
      });
      for (let i = 0; i < 16; i++) {
        const source = await h.legacy('200', 'UAT15-LIMIT-' + i),
          allocation = randomUUID();
        sources.push({ unitId: source.unitId, allocation });
        await run('AllocateProductionMaterial', allocation, {
          productionOrderId: order,
          unitId: source.unitId,
          kg: '200',
        });
      }
      await run('SetStationInstruction', op, {
        expectedRevision: 0,
        instruction: {
          description: 'Synthetic multi-source transform',
          mode: 'TRANSFORM',
          input: { kind: 'ISSUED', unitIds: sources.map((s) => s.unitId) },
          maxInputKg: '3200',
          output: { kind: 'SHEET', description: 'Synthetic result', locationId: randomUUID() },
        },
      });
      await run('ReleaseProductionOrder', order, { expectedRouteVersion: 1 });
      for (const source of sources)
        await run('IssueAllocatedMaterial', source.allocation, {
          expectedUnitId: source.unitId,
          expectedPhysicalKg: '200',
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
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', op, {
            revision: 1,
            inputs: sources.map((s) => ({ unitId: s.unitId, kg: '200' })),
            output: { kg: '1600' },
            remainder: sources.map((s) => ({ sourceUnitId: s.unitId, kg: '100' })),
          }),
          actor,
        ),
        'accepted',
      );
      const event = await db.owner.query<{ event_no: string }>(
        "SELECT event_no::text FROM production.station_event WHERE operation_id=$1 AND kind='RESULT_REPORTED'",
        [op],
      );
      await run('ClassifyStationMaterial', op, {
        revision: 1,
        expectedResultEventId: event.rows[0]!.event_no,
        residuals: sources.map((s) => ({ sourceUnitId: s.unitId, kg: '50' })),
        scraps: sources.map((s) => ({ sourceUnitId: s.unitId, kg: '50' })),
      });
      const facts = await mesFacts(db, order);
      assert.equal(facts.filter((f) => f.kind === 'RESIDUAL').length, 16);
      assert.equal(facts.filter((f) => f.kind === 'SCRAP').length, 16);
      assert.equal(facts.filter((f) => f.kind === 'OUTPUT').length, 1);
    } finally {
      await h.close();
    }
  }));
