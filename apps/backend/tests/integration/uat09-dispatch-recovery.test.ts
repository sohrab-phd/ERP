import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesAccounts, mesInventory } from '../support/mes-browser-harness.js';
import { completed } from '../support/receipt-harness.js';
import { productionCommand } from '../support/production-harness.js';

void test('historically in-progress successor requires a newly timestamped manager resumption authorization', async () =>
  withDatabase(async db => {
    const h = await mesBrowserHarness(db);
    try {
      const fixture = await h.released(['PUNCH', 'GUILLOTINE_1M'], `UAT09-RECOVERY-${randomUUID()}`, '110', '110');
      const first = fixture.operations[0]!, next = fixture.operations[1]!;
      const firstOperator = await h.app.identity.context(h.people.tokens.get(mesAccounts[0])!, 'ACT-OP', h.people.customerId);
      const nextOperator = await h.app.identity.context(h.people.tokens.get(mesAccounts[1])!, 'ACT-OP', h.people.customerId);
      completed(await h.run(productionCommand('BeginStationInstruction', first.id, { revision: 1 }), firstOperator), 'accepted');
      completed(await h.run(productionCommand('ConfirmStationInstruction', first.id, { revision: 1 }), firstOperator), 'accepted');
      // Simulate an existing pre-migration successor state using a legal lifecycle transition.
      // No dispatch fact is inserted or backdated by this setup.
      await db.owner.query("UPDATE production.operation SET state='IN_PROGRESS',record=jsonb_set(record,'{state}',to_jsonb('IN_PROGRESS'::text)) WHERE operation_id=$1", [next.id]);
      const before = await mesInventory(db, fixture.source.unitId);
      completed(await h.run(productionCommand('RecordStationEntry', next.id), nextOperator), 'rejected', 'GUARD_STATE');
      const unauthorized = await h.run(productionCommand('AuthorizeStationTaskResumption', first.id, { nextOperationId: next.id, expectedRouteVersion: 1 }), nextOperator);
      assert.equal(unauthorized.status, 'admission-denied');
      const request = productionCommand('AuthorizeStationTaskResumption', first.id, { nextOperationId: next.id, expectedRouteVersion: 1 });
      const accepted = completed(await h.run(request), 'accepted');
      const replay = completed(await h.run(request), 'accepted');
      assert.equal(replay.replayed, true);
      assert.equal(replay.executionId, accepted.executionId);
      const rows = await db.owner.query<{ authorization_kind: string; valid: boolean }>(
        `SELECT d.authorization_kind,(d.dispatched_at>=e.occurred_at) AS valid FROM production.task_dispatch d
         JOIN production.station_event e ON e.installation_id=d.installation_id AND e.order_id=d.order_id AND e.operation_id=d.predecessor_id AND e.kind='RESULT'
         WHERE d.order_id=$1 AND d.target_id=$2`, [fixture.orderId, next.id],
      );
      assert.deepEqual(rows.rows, [{ authorization_kind: 'RESUMPTION', valid: true }]);
      completed(await h.run(productionCommand('RecordStationEntry', next.id), nextOperator), 'accepted');
      assert.deepEqual(await mesInventory(db, fixture.source.unitId), before);
    } finally { await h.close(); }
  }));
