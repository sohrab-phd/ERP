import assert from 'node:assert/strict';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesAccounts, mesFacts } from '../support/mes-browser-harness.js';
import { planningRows, planningResponse } from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';

void test('execution SQL distinguishes retained original custody from authorized predecessor WIP without posting stock', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const f = await h.released();
      const manager = h.client();
      await manager.login();
      const clients = mesAccounts.map((name) => h.client('sales.' + name));
      for (const client of clients) await client.login();
      const op = (i: number) => f.operations[i]!.id;
      async function execute(i: number, payload: Parameters<typeof productionCommand>[2]) {
        const reply = await clients[i]!.call(
          '/production-execution/v1/commands',
          productionCommand('ConfirmStationInstruction', op(i), payload),
          h.people.customerId,
          { 'x-erp-execution-role': 'ACT-OP' },
        );
        assert.equal(reply.status, 200, JSON.stringify(await reply.clone().json()));
      }
      await execute(0, { revision: 1 });
      await execute(1, {
        revision: 1,
        inputs: [{ unitId: f.source.unitId, kg: '110' }],
        output: { kg: '100' },
        remainder: [{ sourceUnitId: f.source.unitId, kg: '7' }],
        scrap: [{ sourceUnitId: f.source.unitId, kg: '3' }],
      });
      const rawWip = (await mesFacts(db, f.orderId)).find((row) => row.kind === 'OUTPUT')!.data
        .unitId;
      assert.equal(typeof rawWip, 'string');
      const wip = rawWip as string;
      const ledger = async () =>
        Number(
          (await db.runtime.query<{ n: string }>('SELECT count(*) AS n FROM inventory.ledger'))
            .rows[0]!.n,
        );
      const before = await ledger();
      const query = async (client: typeof manager, role: string, operationId?: string) =>
        planningRows(
          (
            await planningResponse(
              await client.call(
                '/production-execution/v1/materials/query',
                { productionOrderId: f.orderId, ...(operationId ? { operationId } : {}) },
                h.people.customerId,
                { 'x-erp-execution-role': role },
              ),
            )
          ).items,
        );
      const all = await query(manager, 'ACT-PLAN');
      assert.equal(all.find((row) => row.unitId === f.source.unitId)?.kg, '390');
      assert.equal(all.find((row) => row.unitId === f.source.unitId)?.remainingAuthorizedKg, '0');
      const assigned = await query(clients[2]!, 'ACT-OP', op(2));
      assert.deepEqual(
        assigned.map((row) => row.unitId),
        [wip],
      );
      assert.equal(assigned[0]?.remainingAuthorizedKg, '100');
      assert.equal(assigned[0]?.source, 'WIP');
      assert.equal(await ledger(), before, 'Projection must never post inventory');
      await execute(2, { revision: 1, inputs: [{ unitId: wip, kg: '50' }], output: { kg: '50' } });
      const after = await query(manager, 'ACT-PLAN');
      assert.equal(after.find((row) => row.unitId === wip)?.remainingAuthorizedKg, '50');
      assert.equal(after.find((row) => row.unitId === wip)?.canFinalize, false);
      const rawFinal = (await mesFacts(db, f.orderId)).find(
        (row) => row.kind === 'OUTPUT' && row.operationId === op(2),
      )!.data.unitId;
      assert.equal(typeof rawFinal, 'string');
      const final = rawFinal as string;
      assert.equal(
        after.some((row) => row.unitId === final),
        false,
        'Final available stock must not become an issued execution source',
      );
      const response = await manager.call(
        '/production-execution/v1/commands',
        productionCommand('CompleteProductionOrder', f.orderId),
        h.people.customerId,
        { 'x-erp-execution-role': 'ACT-PLAN' },
      );
      assert.equal(response.status, 422);
    } finally {
      await h.close();
    }
  }));
