import assert from 'node:assert/strict';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { historicalProductionApp } from '../support/historical-production-harness.js';
import { completed } from '../support/receipt-harness.js';
import { PostgresProductionReadStore } from '../../src/infrastructure/postgresql/production-read-store.js';

void test('legacy completed operation appears in manager queue using its real accepted outcome time', async () =>
  withDatabase(async db => {
    const h = await historicalProductionApp(db);
    try {
      const fixture = await h.prepare({ steps: 2 });
      const predecessor = fixture.ops[0]!, successor = fixture.ops[1]!;
      const command = h.complete(predecessor, fixture.source).input;
      completed(await h.run(command, h.manager), 'accepted');
      assert.equal((await db.owner.query("SELECT count(*)::int AS n FROM production.station_event WHERE operation_id=$1 AND kind='RESULT'", [predecessor])).rows[0]?.n, 0);
      const evidence = await db.owner.query<{ completed_at: Date }>(
        "SELECT completed_at FROM kernel.command_outcome WHERE command='CompleteProductionOperation' AND target_id=$1 AND outcome_kind='ACCEPTED'", [predecessor],
      );
      assert.equal(evidence.rowCount, 1);
      const principal = await h.app.identity.planningReader(h.people.tokens.get('plan')!);
      const tx = await db.transactions.begin('read-snapshot');
      try {
        const rows = await new PostgresProductionReadStore().pendingDispatches(principal, tx.context, undefined, 26);
        const task = rows.find(row => row.id === successor);
        assert.ok(task, 'Legacy completed task must appear in the queue');
        assert.equal(task.predecessorId, predecessor);
        assert.equal(task.productionOrderId, fixture.orderId);
        assert.equal(task.completedAt, evidence.rows[0]!.completed_at.toISOString());
        await tx.commit();
      } catch (error) { await tx.rollback(); throw error; }
      finally { await tx.release(); }
    } finally { await h.app.stop(); }
  }));
