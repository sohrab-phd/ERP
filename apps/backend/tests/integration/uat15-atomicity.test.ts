import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesFacts, mesInventory } from '../support/mes-browser-harness.js';
import { productionCommand, productionCounts } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('scrap origin failure rolls back the complete manager classification bundle and permits retry', async () =>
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
      const f = await h.released(['PUNCH'], 'UAT15-ATOMIC', '1500', '1000');
      const op = f.operations[0]!;
      const actor = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      completed(
        await h.run(productionCommand('BeginStationInstruction', op.id, { revision: 1 }), actor),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', op.id, {
            revision: 1,
            inputs: [{ unitId: f.source.unitId, kg: '1000' }],
            output: { kg: '850' },
            remainder: [{ sourceUnitId: f.source.unitId, kg: '150' }],
          }),
          actor,
        ),
        'accepted',
      );
      const events = await db.owner.query<{ event_no: string }>(
        "SELECT event_no::text FROM production.station_event WHERE operation_id=$1 AND kind='RESULT_REPORTED'",
        [op.id],
      );
      const decision = productionCommand('ClassifyStationMaterial', op.id, {
        revision: 1,
        expectedResultEventId: events.rows[0]!.event_no,
        residuals: [{ sourceUnitId: f.source.unitId, kg: '120' }],
        scraps: [{ sourceUnitId: f.source.unitId, kg: '30' }],
      });
      const counts = await productionCounts(db);
      const stock = await mesInventory(db, f.source.unitId);
      const bundleSnapshot = async () => ({
        members: (
          await db.owner.query(
            `SELECT (SELECT count(*)::int FROM inventory.unit) AS units,
           (SELECT count(*)::int FROM inventory.balance) AS balances,
           (SELECT count(*)::int FROM inventory.production_origin) AS origins,
           (SELECT count(*)::int FROM inventory.production_issue) AS issues,
           (SELECT count(*)::int FROM production.product_batch) AS batches`,
          )
        ).rows,
        operation: (
          await db.owner.query<{ state: string; record: unknown }>(
            'SELECT state,record FROM production.operation WHERE operation_id=$1',
            [op.id],
          )
        ).rows,
      });
      const bundleBefore = await bundleSnapshot();
      assert.equal(bundleBefore.operation[0]?.state, 'IN_PROGRESS');
      await db.owner
        .query(`CREATE FUNCTION inventory.uat15_failure() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.disposition='SCRAP' THEN RAISE EXCEPTION 'Synthetic scrap origin failure' USING ERRCODE='XX000'; END IF; RETURN NEW; END $$`);
      await db.owner.query(
        'CREATE TRIGGER uat15_failure BEFORE INSERT ON inventory.production_origin FOR EACH ROW EXECUTE FUNCTION inventory.uat15_failure()',
      );
      try {
        assert.equal((await h.run(decision)).status, 'technical');
        assert.deepEqual(await productionCounts(db), counts);
        assert.deepEqual(await mesFacts(db, f.orderId), []);
        assert.deepEqual(await mesInventory(db, f.source.unitId), stock);
        assert.deepEqual(await bundleSnapshot(), bundleBefore);
        const current = await db.owner.query<{ kind: string }>(
          'SELECT kind FROM production.station_event WHERE operation_id=$1 ORDER BY event_no DESC LIMIT 1',
          [op.id],
        );
        assert.equal(current.rows[0]?.kind, 'RESULT_REPORTED');
      } finally {
        await db.owner.query('DROP TRIGGER uat15_failure ON inventory.production_origin');
        await db.owner.query('DROP FUNCTION inventory.uat15_failure()');
      }
      completed(await h.run(decision), 'accepted');
      assert.deepEqual((await mesFacts(db, f.orderId)).map((row) => row.kind).sort(), [
        'CONSUMPTION',
        'OUTPUT',
        'RESIDUAL',
        'SCRAP',
      ]);
    } finally {
      await h.close();
    }
  }));
