import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { salesBrowserHarness } from '../support/sales-browser-harness.js';
import { salesCommand } from '../support/sales-harness.js';

void test('multi-line registration finalizes once and leaves inventory unchanged', async () => {
  await withDatabase(async (db) => {
    const h = await salesBrowserHarness(db);
    try {
      const seller = h.client();
      const self = await seller.login();
      const initial = salesCommand(h.people.customerId, {
        command: 'InitializeSalesRegistration',
        payload: { customerId: h.people.customerId },
      });
      const before = await db.owner.query(
        'SELECT (SELECT count(*) FROM inventory.ledger)::int AS ledger, (SELECT count(*) FROM inventory.balance)::int AS balance, (SELECT count(*) FROM inventory.reservation)::int AS reservations, (SELECT count(*) FROM production.production_order)::int AS production',
      );
      const run = async (input: object) => {
        const response = await seller.call('/sales/v1/commands', input, h.people.customerId);
        const result = (await response.json()) as { replayed?: boolean; executionId?: string };
        assert.equal(response.status, 200, JSON.stringify(result));
        return result;
      };
      const next = (command: string, payload: Record<string, unknown>) => ({
        ...initial,
        command,
        idempotency_key: randomUUID(),
        payload,
      });
      const items = ['First synthetic sheet', 'Second synthetic sheet'].map((description) => ({
        id: randomUUID(),
        type: 'SHEET',
        description,
        requestedPieces: '12',
        dimensionsMm: { thickness: '1', width: '500', length: '1000' },
        grade: 'ST37',
        allowPartialShipment: false,
      }));
      await run(initial);
      await run(
        next('SaveSalesRegistration', {
          expectedRevision: 1,
          stage: 'SUPPLY',
          lines: items,
          recommendations: [],
          supplyMethod: 'MAKE',
        }),
      );
      await run(
        next('SaveSalesRegistration', {
          expectedRevision: 2,
          stage: 'REVIEW',
          lines: items,
          recommendations: [],
          supplyMethod: 'MAKE',
        }),
      );
      const final = next('FinalizeSalesRegistration', {
        expectedRevision: 3,
        assessmentId: randomUUID(),
      });
      const accepted = await run(final);
      const replay = await run(final);
      assert.equal(replay.replayed, true);
      assert.equal(replay.executionId, accepted.executionId);
      const response = await seller.call(
        '/sales/v1/orders/detail',
        { orderId: initial.target.id },
        h.people.customerId,
      );
      assert.equal(response.status, 200);
      const body = (await response.json()) as {
        data: {
          state: string;
          items: {
            id: string;
            description: string;
            requestedPieces: string;
            dimensionsMm: { thickness: string; width: string; length: string };
            grade: string;
          }[];
        };
      };
      assert.equal(body.data.state, 'CONFIRMED');
      assert.deepEqual(
        body.data.items.map((row) => [row.id, row.description]),
        items.map((row) => [row.id, row.description]),
      );
      for (const row of body.data.items) {
        assert.equal(row.requestedPieces, '12');
        assert.deepEqual(row.dimensionsMm, { thickness: '1', width: '500', length: '1000' });
        assert.equal(row.grade, 'ST37');
      }
      const audit = await db.owner.query<{
        event_kind: string;
        actor_role: string;
        principal_subject: string;
        command: string;
        occurred_at: Date;
      }>(
        "SELECT event_kind,actor_role,principal_subject,command,occurred_at FROM kernel.audit_event WHERE execution_id=$1 AND event_kind='AUD-CMD-ACCEPTED'",
        [accepted.executionId],
      );
      assert.equal(audit.rows.length, 1);
      assert.equal(audit.rows[0]!.actor_role, 'ACT-SALES');
      assert.equal(audit.rows[0]!.principal_subject, self.personId);
      assert.equal(audit.rows[0]!.command, 'FinalizeSalesRegistration');
      assert.ok(
        audit.rows[0]!.occurred_at instanceof Date &&
          Number.isFinite(audit.rows[0]!.occurred_at.getTime()),
      );
      const after = await db.owner.query(
        'SELECT (SELECT count(*) FROM inventory.ledger)::int AS ledger, (SELECT count(*) FROM inventory.balance)::int AS balance, (SELECT count(*) FROM inventory.reservation)::int AS reservations, (SELECT count(*) FROM production.production_order)::int AS production',
      );
      assert.deepEqual(after.rows, before.rows);
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM sales.sales_order WHERE order_id=$1',
            [initial.target.id],
          )
        ).rows[0]!.n,
        1,
      );
    } finally {
      await h.app.stop();
    }
  });
});
