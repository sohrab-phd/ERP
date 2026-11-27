import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { DatabaseFixture } from '../support/database-fixture.js';
import { withDatabase } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningObject,
  planningResponse,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import { reservationCommand, activate, balance } from '../support/reservation-harness.js';

async function blocked<T>(
  db: DatabaseFixture,
  sql: string,
  values: unknown[],
  launch: (blockerPid: number) => readonly Promise<T>[],
  mutate?: () => Promise<void>,
) {
  const blocker = await db.owner.connect();
  let pending: readonly Promise<T>[] = [];
  try {
    await blocker.query('BEGIN');
    const pid = (await blocker.query<{ pid: number }>('SELECT pg_backend_pid() pid')).rows[0]!.pid;
    await blocker.query(sql, values);
    pending = launch(pid);
    let count = 0;
    for (let n = 0; n < 100; n++) {
      count = (
        await db.owner.query<{ n: number }>(
          'WITH RECURSIVE blocked(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid FROM pg_stat_activity a JOIN blocked b ON b.pid=ANY(pg_blocking_pids(a.pid))) SELECT count(*)::int n FROM blocked',
          [pid],
        )
      ).rows[0]!.n;
      if (count >= pending.length) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(count >= pending.length, 'all contenders must reach actual PostgreSQL contention');
    if (mutate) await mutate();
    await blocker.query('COMMIT');
    return await Promise.all(pending);
  } finally {
    await blocker.query('ROLLBACK');
    await Promise.allSettled(pending);
    blocker.release();
  }
}

void test('browser assignments are nonexclusive; physical issue races have one winner and no quantity post', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const first = h.client(),
        second = h.client();
      await first.login();
      await second.login();
      const a = await h.prepare(),
        b = await h.prepare({ source: a.source });
      const before = await balance(db, a.source);
      const replies = await blocked(
        db,
        'SELECT unit_id FROM inventory.unit WHERE unit_id=$1 FOR UPDATE',
        [a.source],
        () => [
          first.call('/production/v1/commands', a.issue, h.people.customerId),
          second.call('/production/v1/commands', b.issue, h.people.customerId),
        ],
      );
      assert.deepEqual(replies.map((r) => r.status).sort(), [200, 422]);
      assert.deepEqual(await balance(db, a.source), before);
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            "SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1 AND state='ACTIVE'",
            [a.source],
          )
        ).rows[0]!.n,
        1,
      );
    } finally {
      await h.close();
    }
  }));

void test('browser issue competes with accepted Sales activation without simultaneous active ownership', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client();
      await client.login();
      const p = await h.prepare();
      const sales = await h.makeOrder([p.source], { kg: '110' });
      const request = reservationCommand(sales.orderId, sales.itemId, p.source, '110');
      completed(await h.app.command(JSON.stringify(request), h.actor), 'accepted');
      const results = await blocked(
        db,
        'SELECT unit_id FROM inventory.unit WHERE unit_id=$1 FOR UPDATE',
        [p.source],
        () => [
          client
            .call('/production/v1/commands', p.issue, h.people.customerId)
            .then((r) => ({ accepted: r.status === 200 })),
          h.app.command(JSON.stringify(activate(request)), h.actor).then((r) => ({
            accepted: r.status === 'completed' && r.result.outcome === 'accepted',
          })),
        ],
      );
      assert.equal(results.filter((r) => r.accepted).length, 1);
      const stock = await balance(db, p.source);
      const issue = (
        await db.owner.query<{ n: number }>(
          "SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1 AND state='ACTIVE'",
          [p.source],
        )
      ).rows[0]!.n;
      assert.equal(issue + (stock.reserved === '110' ? 1 : 0), 1);
    } finally {
      await h.close();
    }
  }));

void test('release uses actual server-current route after a real blocked replan, never the stale browser preview', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const c = h.client();
      await c.login();
      const p = await h.prepare({ release: false, allocation: false });
      const fresh = [randomUUID(), randomUUID(), randomUUID()];
      const revision = productionCommand('PlanProductionOrder', p.orderId, {
        route: fresh.map((id) => ({ id, station: 'PUNCH' })),
      });
      const result = await blocked(
        db,
        'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [JSON.stringify(['sales-order', installation, installation, p.salesOrderId])],
        (blockerPid) => [
          c.call('/production/v1/commands', revision, h.people.customerId),
          (async () => {
            let revisionWaiting = false;
            for (let n = 0; n < 100; n++) {
              revisionWaiting = (
                await db.owner.query<{ waiting: boolean }>(
                  'SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) waiting',
                  [blockerPid],
                )
              ).rows[0]!.waiting;
              if (revisionWaiting) break;
              await new Promise((resolve) => setTimeout(resolve, 20));
            }
            assert.ok(
              revisionWaiting,
              'revision must reach the held real lock before release is launched',
            );
            return c.call('/production/v1/commands', p.release, h.people.customerId);
          })(),
        ],
      );
      assert.equal(result[0]?.status, 200);
      assert.equal(result[1]?.status, 422, 'New route requires its own station instructions');
      for (const [index, id] of fresh.entries())
        completed(
          await h.run(
            productionCommand('SetStationInstruction', id, {
              expectedRevision: 0,
              instruction: {
                description: 'Synthetic revised route instruction',
                mode: 'PROCESS',
                input: { kind: index === 0 ? 'ISSUED' : 'PREDECESSOR' },
              },
            }),
          ),
          'accepted',
        );
      assert.equal(
        (
          await c.call(
            '/production/v1/commands',
            productionCommand('ReleaseProductionOrder', p.orderId, { expectedRouteVersion: 2 }),
            h.people.customerId,
          )
        ).status,
        200,
      );
      const read = await planningResponse(
        await c.call(
          '/production/v1/orders/detail',
          { productionOrderId: p.orderId },
          h.people.customerId,
        ),
      );
      assert.equal(planningObject(read.order).state, 'RELEASED');
      assert.equal(planningObject(read.order).routeVersion, 2);
      assert.deepEqual(
        (planningObject(read.order).route as { id: string }[]).map((r) => r.id),
        fresh,
      );
      assert.equal(
        (
          await c.call(
            '/production/v1/commands',
            productionCommand('PlanProductionOrder', p.orderId, {
              route: fresh.map((id) => ({ id, station: 'PUNCH' })),
            }),
            h.people.customerId,
          )
        ).status,
        422,
      );
    } finally {
      await h.close();
    }
  }));

void test('PLAN revocation after an actual Unit lock wait prevents physical issue and every tentative material mutation', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client(),
        self = await client.login(),
        p = await h.prepare();
      const beforeBalance = await balance(db, p.source);
      const beforeIssueHistory = (
        await db.owner.query<{ n: number }>(
          'SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1',
          [p.source],
        )
      ).rows[0]!.n;
      const responses = await blocked(
        db,
        'SELECT unit_id FROM inventory.unit WHERE unit_id=$1 FOR UPDATE',
        [p.source],
        () => [client.call('/production/v1/commands', p.issue, h.people.customerId)],
        async () => {
          // blocked() has already proved this exact command is in the real
          // PostgreSQL wait graph; revoke with a different live connection.
          await db.owner.query(
            "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-PLAN' AND customer_scope=$3",
            [installation, self.accountId, h.people.customerId],
          );
        },
      );
      assert.equal(responses[0]!.status, 403);
      assert.deepEqual(await responses[0]!.json(), { error: 'forbidden' });
      assert.deepEqual(await balance(db, p.source), beforeBalance);
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM inventory.unit WHERE unit_id=$1',
            [p.source],
          )
        ).rows[0]!.state,
        'AVAILABLE',
      );
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM production.allocation WHERE allocation_id=$1',
            [p.allocationId],
          )
        ).rows[0]!.state,
        'ASSIGNED',
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1',
            [p.source],
          )
        ).rows[0]!.n,
        beforeIssueHistory,
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            "SELECT count(*)::int n FROM kernel.audit_event WHERE idempotency_key=$1 AND event_kind='AUD-CMD-ACCEPTED'",
            [p.issue.idempotency_key],
          )
        ).rows[0]!.n,
        0,
      );
    } finally {
      await h.close();
    }
  }));
