import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesInventory } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('UAT16: explicit opening, successive independent conversions, individual measured sheets and exact stock', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const account = (
        await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [installation, 'sales.mes-punch'],
        )
      ).rows[0]!.account_id;
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'PUNCH',
            operatorAccountId: account,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const f = await h.released(['PUNCH'], 'UAT16-5000', '5000', '3200');
      const op = f.operations[0]!.id;
      const operator = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      const manager = await h.app.identity.context(h.people.tokens.get('plan-org')!, 'ACT-PLAN');
      const command = (name: string, id: string, payload: JsonObject) => ({
        command: name,
        contract_version: 1,
        idempotency_key: randomUUID(),
        payload,
        preconditions: {},
        target: { kind: 'inventory-conversion', id },
      });
      const opening = command('ConfirmCoilOpening', f.source.unitId, {
        productionOrderId: f.orderId,
      });
      completed(
        await h.run(
          command('IssueCoilConversion', randomUUID(), {
            coilId: f.source.unitId,
            stationId: 'PUNCH',
            inputKg: '1800',
            locationId: f.destination,
          }),
          manager,
        ),
        'rejected',
      );
      completed(
        await h.run({
          ...opening,
          idempotency_key: randomUUID(),
          payload: { productionOrderId: randomUUID() },
        }),
        'rejected',
      );
      assert.equal((await h.run(opening, operator)).status, 'admission-denied');
      completed(await h.run(opening), 'accepted');
      completed(await h.run({ ...opening, idempotency_key: randomUUID() }), 'rejected');
      await assert.rejects(
        db.runtime.query("UPDATE inventory.unit SET state='AVAILABLE' WHERE unit_id=$1", [
          f.source.unitId,
        ]),
      );
      completed(
        await h.run(productionCommand('BeginStationInstruction', op, { revision: 1 }), operator),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', op, {
            revision: 1,
            inputs: [{ unitId: f.source.unitId, kg: '3200' }],
            output: { kg: '3200' },
          }),
          operator,
        ),
        'accepted',
      );
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '1800');
      assert.equal((await mesInventory(db, f.source.unitId))?.state, 'PARTIALLY_CONSUMED');
      // The fixture uses an existing organizational ACT-OP grant for internal inventory work.
      await db.owner.query(
        "UPDATE identity.role_grant SET customer_scope='' WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-OP'",
        [installation, account],
      );
      const internalOperator = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
      );
      const measured = [
        {
          kg: '400',
          dimensionsMm: { length: '6000', width: '1000', thickness: '1' },
          cuttingDate: '2026-12-28',
        },
        {
          kg: '475',
          dimensionsMm: { length: '7125', width: '1000', thickness: '1' },
          cuttingDate: '2026-12-28',
        },
      ];
      for (let turn = 0; turn < 2; turn++) {
        const id = randomUUID();
        const issue = command('IssueCoilConversion', id, {
          coilId: f.source.unitId,
          stationId: 'PUNCH',
          inputKg: '900',
          locationId: f.destination,
        });
        assert.equal((await h.run(issue, internalOperator)).status, 'admission-denied');
        completed(await h.run(issue, manager), 'accepted');
        completed(
          await h.run(command('IssueCoilConversion', randomUUID(), issue.payload), manager),
          'rejected',
        );
        const report = command('ReportCoilConversion', id, {
          revision: 1,
          sheets: measured,
          remainderKg: '25',
        });
        for (const invalid of [
          [{ ...measured[0]!, kg: '400.5' }, measured[1]!],
          [{ ...measured[0]!, cuttingDate: '2026-99-99' }, measured[1]!],
        ])
          completed(
            await h.run(
              {
                ...report,
                idempotency_key: randomUUID(),
                payload: { ...report.payload, sheets: invalid },
              },
              internalOperator,
            ),
            'rejected',
          );
        completed(
          await h.run(
            {
              ...report,
              idempotency_key: randomUUID(),
              payload: { ...report.payload, remainderKg: '24' },
            },
            internalOperator,
          ),
          'rejected',
        );
        completed(await h.run(report, internalOperator), 'accepted');
        assert.equal((await mesInventory(db, f.source.unitId))?.kg, turn === 0 ? '1800' : '900');
        const classify = command('ClassifyCoilConversion', id, {
          revision: 2,
          residualKg: '15',
          scrapKg: '10',
        });
        if (turn === 0) {
          await db.owner.query(
            `CREATE FUNCTION inventory.uat16_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.command_id='ClassifyCoilConversion' AND NEW.on_hand_delta=10 THEN RAISE EXCEPTION 'Synthetic conversion failure' USING ERRCODE='XX000'; END IF; RETURN NEW; END $$`,
          );
          await db.owner.query(
            'CREATE TRIGGER uat16_failure BEFORE INSERT ON inventory.ledger FOR EACH ROW EXECUTE FUNCTION inventory.uat16_failure()',
          );
          try {
            assert.equal((await h.run(classify, manager)).status, 'technical');
            assert.equal((await mesInventory(db, f.source.unitId))?.kg, '1800');
            assert.equal(
              (
                await db.owner.query<{ n: number }>(
                  'SELECT count(*)::int AS n FROM inventory.conversion_fact WHERE instruction_id=$1',
                  [id],
                )
              ).rows[0]!.n,
              0,
            );
            assert.equal(
              (
                await db.owner.query<{ next_sequence: number }>(
                  'SELECT next_sequence FROM inventory.opened_coil WHERE coil_id=$1',
                  [f.source.unitId],
                )
              ).rows[0]!.next_sequence,
              1,
            );
          } finally {
            await db.owner.query('DROP TRIGGER uat16_failure ON inventory.ledger');
            await db.owner.query('DROP FUNCTION inventory.uat16_failure()');
          }
        }
        completed(
          await h.run(
            {
              ...classify,
              idempotency_key: randomUUID(),
              payload: { ...classify.payload, revision: 1 },
            },
            manager,
          ),
          'rejected',
        );
        const competing = { ...classify, idempotency_key: randomUUID() };
        const race = await Promise.all([h.run(classify, manager), h.run(competing, manager)]);
        assert.equal(
          race.filter((r) => r.status === 'completed' && r.result.outcome === 'accepted').length,
          1,
        );
        const winner =
          race[0].status === 'completed' && race[0].result.outcome === 'accepted'
            ? classify
            : competing;
        assert.equal(completed(await h.run(winner, manager), 'accepted').replayed, true);
      }
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '0');
      assert.equal((await mesInventory(db, f.source.unitId))?.state, 'CONSUMED');
      const sheetRows = (
        await db.runtime.query<{ unit_id: string; sequence: number; kg: string }>(
          'SELECT unit_id,sequence,kg::text AS kg FROM inventory.conversion_sheet WHERE coil_id=$1 ORDER BY sequence',
          [f.source.unitId],
        )
      ).rows;
      assert.deepEqual(
        sheetRows.map((s) => s.sequence),
        [1, 2, 3, 4],
      );
      assert.equal(new Set(sheetRows.map((s) => s.unit_id)).size, 4);
      assert.equal(
        sheetRows.reduce((n, s) => n + BigInt(s.kg), 0n),
        1750n,
      );
      const totals = (
        await db.runtime.query<{ kind: string; kg: string }>(
          'SELECT kind,sum(kg)::text AS kg FROM inventory.conversion_fact WHERE coil_id=$1 GROUP BY kind ORDER BY kind',
          [f.source.unitId],
        )
      ).rows;
      assert.deepEqual(
        new Map(totals.map((r) => [r.kind, r.kg])),
        new Map([
          ['CONSUMPTION', '1800'],
          ['SHEET', '1750'],
          ['RESIDUAL', '30'],
          ['SCRAP', '20'],
        ]),
      );
      const stock = (
        await db.runtime.query<{ kind: string; state: string; kg: string; truth: string }>(
          `SELECT f.kind,u.state,b.on_hand::text AS kg,(SELECT sum(l.on_hand_delta)::text FROM inventory.ledger l WHERE l.unit_id=u.unit_id) AS truth
         FROM inventory.conversion_fact f JOIN inventory.unit u USING(installation_id,authority_scope,unit_id)
         JOIN inventory.balance b USING(installation_id,authority_scope,unit_id) WHERE f.coil_id=$1 AND f.kind<>'CONSUMPTION'`,
          [f.source.unitId],
        )
      ).rows;
      for (const row of stock) {
        assert.equal(row.kg, row.truth);
        assert.equal(row.state, row.kind === 'SCRAP' ? 'SCRAPPED' : 'AVAILABLE');
      }
      const detail = await h.wh.call('/inventory/v1/units/detail', {
        unitId: sheetRows[0]!.unit_id,
      });
      assert.equal(detail.status, 200);
      const exposed = JSON.stringify(await detail.json());
      assert.ok(exposed.includes('INTERNAL_CONVERSION'));
      for (const protectedId of [f.source.unitId, f.orderId, h.people.customerId])
        assert.ok(!exposed.includes(protectedId));
      await h.makeOrder([sheetRows[1]!.unit_id], { mode: 'STOCK', type: 'SHEET', kg: '475' });
      const allocationOrder = randomUUID(),
        demand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '400' });
      completed(
        await h.run(
          productionCommand('DraftProductionOrder', allocationOrder, {
            salesOrderId: demand.orderId,
            itemId: demand.itemId,
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('PlanProductionOrder', allocationOrder, {
            expectedRouteVersion: 0,
            route: [{ id: randomUUID(), station: 'PUNCH' }],
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('AllocateProductionMaterial', randomUUID(), {
            productionOrderId: allocationOrder,
            unitId: sheetRows[0]!.unit_id,
            kg: '400',
          }),
        ),
        'accepted',
      );
      const traceActor = await h.app.identity.context(
        h.people.tokens.get('first')!,
        'ACT-SALES',
        h.people.customerId,
      );
      const trace = await h.app.genealogyQuery(
        'TraceBackward',
        { kind: 'UNIT', id: sheetRows[0]!.unit_id },
        traceActor,
      );
      assert.ok(JSON.stringify(trace).includes(f.source.unitId));
    } finally {
      await h.close();
    }
  }));
