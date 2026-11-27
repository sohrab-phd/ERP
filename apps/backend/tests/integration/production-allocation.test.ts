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
import { productionCommand, productionCounts } from '../support/production-harness.js';
import { salesCommand, follow } from '../support/sales-harness.js';
import { completed } from '../support/receipt-harness.js';

void test('own approved allocation bounds actual consumption; retained original/WIP are not saleable and predecessor cannot consume the original again', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    const salesRun = (request: ReturnType<typeof salesCommand>) =>
      h.app.command(JSON.stringify(request), h.actor);
    try {
      const f = await h.released(undefined, 'MES-ALLOCATION-70', '110', '70');
      const actors = await Promise.all(
        mesAccounts.map((name) =>
          h.app.identity.context(h.people.tokens.get(name)!, 'ACT-OP', h.people.customerId),
        ),
      );
      const run = (i: number, payload: Parameters<typeof productionCommand>[2]) =>
        h.run(
          productionCommand('ConfirmStationInstruction', f.operations[i]!.id, payload),
          actors[i],
        );
      completed(await run(0, { revision: 1 }), 'accepted');
      const before = await productionCounts(db);
      completed(
        await run(1, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '71' }],
          output: { kg: '71' },
        }),
        'rejected',
        'GUARD_INVARIANT',
      );
      assert.equal((await productionCounts(db)).ledger, before.ledger);
      assert.equal((await productionCounts(db)).facts, before.facts);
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
      for (const [unitId, type] of [
        [f.source.unitId, 'COIL'],
        [wip, 'SHEET'],
      ] as const) {
        const itemId = randomUUID(),
          base = salesCommand(h.people.customerId),
          draft = {
            ...base,
            payload: {
              ...base.payload,
              items: [
                {
                  id: itemId,
                  type,
                  description: 'Restricted issued material is unavailable for sale',
                  demandedKg: '1',
                  allowPartialShipment: true,
                },
              ],
            },
          };
        completed(await salesRun(draft), 'accepted');
        completed(await salesRun(follow(draft, 'SubmitSalesOrder')), 'accepted');
        const assessment = {
          ...follow(draft, 'DraftFulfillmentAssessment', { orderId: draft.target.id }),
          target: { kind: 'fulfillment-assessment', id: randomUUID() },
        };
        completed(await salesRun(assessment), 'accepted');
        completed(
          await salesRun(
            follow(assessment, 'RecordFulfillmentStock', {
              selections: [{ itemId, unitIds: [unitId] }],
            }),
          ),
          'rejected',
          'GUARD_ACTOR',
        );
      }
      completed(
        await run(2, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '1' }],
          output: { kg: '1' },
        }),
        'rejected',
        'GUARD_ACTOR',
      );
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '40');
      completed(
        await run(2, { revision: 1, inputs: [{ unitId: wip, kg: '70' }], output: { kg: '70' } }),
        'accepted',
      );
      assert.equal((await mesInventory(db, wip))?.kg, '0');
      const final = (await mesFacts(db, f.orderId)).find(
        (row) => row.kind === 'OUTPUT' && row.operationId === f.operations[2]!.id,
      )!.data.unitId as string;
      assert.equal((await mesInventory(db, final))?.kg, '70');
      assert.equal((await mesInventory(db, final))?.state, 'AVAILABLE');
    } finally {
      await h.close();
    }
  }));
