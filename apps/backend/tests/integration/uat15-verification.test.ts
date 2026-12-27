import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesFacts, mesInventory } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('discrepancy evidence and exact blocked-instruction correction preserve history before classification', async () =>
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
      const f = await h.released(['PUNCH'], 'UAT15-DISCREPANCY', '1500', '1000'),
        op = f.operations[0]!;
      const actor = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      const measured = {
        revision: 1,
        inputs: [{ unitId: f.source.unitId, kg: '1000' }],
        output: { kg: '850' },
        remainder: [{ sourceUnitId: f.source.unitId, kg: '149' }],
      };
      const before = await mesInventory(db, f.source.unitId);
      const rejected = productionCommand('ConfirmStationInstruction', op.id, measured);
      completed(await h.run(rejected, actor), 'rejected');
      assert.deepEqual(await mesFacts(db, f.orderId), []);
      assert.deepEqual(await mesInventory(db, f.source.unitId), before);
      const observations =
        'Expected instruction input 1000 kg; actual scale input 1000 kg, output 850 kg, observed remainder 149 kg; exact reconciliation needs remeasurement.';
      completed(
        await h.run(
          productionCommand('BlockStationInstruction', op.id, {
            revision: 1,
            reasonCode: 'MATERIAL_MISMATCH',
            reason: 'Weight discrepancy requires verification',
            observations,
          }),
          actor,
        ),
        'accepted',
      );
      const event = await db.owner.query<{ event_no: string; data: unknown }>(
        "SELECT event_no::text,data FROM production.station_event WHERE operation_id=$1 AND kind='BLOCKED'",
        [op.id],
      );
      const original = await db.owner.query<{ instruction: Record<string, never> }>(
        'SELECT instruction FROM production.station_instruction WHERE operation_id=$1 AND revision=1',
        [op.id],
      );
      const correction = productionCommand('SetStationInstruction', op.id, {
        expectedRevision: 1,
        expectedBlockedEventId: event.rows[0]!.event_no,
        instruction: {
          ...original.rows[0]!.instruction,
          description: 'Remeasure remainder; keep actual scale values and exact reconciliation',
        },
      });
      assert.equal((await h.run(correction, actor)).status, 'admission-denied');
      completed(await h.run(correction), 'accepted');
      completed(
        await h.run(
          productionCommand('ResolveStationInstruction', op.id, {
            revision: 2,
            expectedBlockedEventId: event.rows[0]!.event_no,
            reason: 'Measurement reviewed; operator must report verified actual values',
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', op.id, {
            ...measured,
            revision: 2,
            remainder: [{ sourceUnitId: f.source.unitId, kg: '150' }],
          }),
          actor,
        ),
        'accepted',
      );
      const reported = await db.owner.query<{ event_no: string }>(
        "SELECT event_no::text FROM production.station_event WHERE operation_id=$1 AND kind='RESULT_REPORTED'",
        [op.id],
      );
      completed(
        await h.run(
          productionCommand('ClassifyStationMaterial', op.id, {
            revision: 2,
            expectedResultEventId: reported.rows[0]!.event_no,
            residuals: [{ sourceUnitId: f.source.unitId, kg: '120' }],
            scraps: [{ sourceUnitId: f.source.unitId, kg: '30' }],
          }),
        ),
        'accepted',
      );
      assert.equal((await mesInventory(db, f.source.unitId))?.kg, '500');
      assert.equal(
        (await mesFacts(db, f.orderId)).find((f) => f.kind === 'OUTPUT')?.data.kg,
        '850',
      );
      const historical = await db.owner.query(
        'SELECT instruction FROM production.station_instruction WHERE operation_id=$1 AND revision=1',
        [op.id],
      );
      assert.deepEqual(historical.rows, original.rows);
      const retained = await db.owner.query(
        "SELECT event_no::text,data FROM production.station_event WHERE operation_id=$1 AND kind='BLOCKED'",
        [op.id],
      );
      assert.deepEqual(retained.rows, event.rows);
      const audit = await db.owner.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM kernel.audit_event WHERE idempotency_key=$1',
        [rejected.idempotency_key],
      );
      assert.ok((audit.rows[0]?.n ?? 0) > 0);
    } finally {
      await h.close();
    }
  }));

void test('ACTIVE queue pages contain every pending report and deny a disabled manager', async () =>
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
      const actor = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      const ids = [];
      for (let i = 0; i < 2; i++) {
        const f = await h.released(['PUNCH'], 'UAT15-PAGE-' + i, '1500', '1000');
        ids.push(f.operations[0]!.id);
        completed(
          await h.run(
            productionCommand('ConfirmStationInstruction', f.operations[0]!.id, {
              revision: 1,
              inputs: [{ unitId: f.source.unitId, kg: '1000' }],
              output: { kg: '850' },
              remainder: [{ sourceUnitId: f.source.unitId, kg: '150' }],
            }),
            actor,
          ),
          'accepted',
        );
      }
      const manager = h.client();
      await manager.login();
      const found: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        assert.ok(++pages <= 2, 'Queue cursor did not terminate');
        const response = await manager.call(
          '/production-execution/v1/work/query',
          { limit: 1, filters: { view: 'ACTIVE' }, ...(cursor ? { cursor } : {}) },
          undefined,
          { 'x-erp-execution-role': 'ACT-PLAN' },
        );
        assert.equal(response.status, 200);
        const body = (await response.json()) as {
          data: {
            items: { operationId: string; pendingClassification: boolean }[];
            nextCursor?: string;
          };
        };
        for (const row of body.data.items) {
          assert.equal(row.pendingClassification, true);
          found.push(row.operationId);
        }
        cursor = body.data.nextCursor;
      } while (cursor);
      assert.deepEqual(found.sort(), ids.sort());
      assert.equal(new Set(found).size, 2);
      await db.owner.query(
        "UPDATE identity.account SET enabled=false WHERE installation_id=$1 AND username='sales.plan'",
        [installation],
      );
      const denied = await manager.call(
        '/production-execution/v1/work/query',
        { limit: 1, filters: { view: 'ACTIVE' } },
        undefined,
        { 'x-erp-execution-role': 'ACT-PLAN' },
      );
      assert.ok([401, 403, 404].includes(denied.status));
    } finally {
      await h.close();
    }
  }));
