import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import { CommandRegistry, executeCommand } from '@navard/shared-kernel';
import { IdentityAuthorization } from '../../src/modules/identity/index.js';
import { PostgresTransactions } from '../../src/infrastructure/postgresql/transaction.js';
import { withDatabase } from '../support/database-fixture.js';
import { lostCommitProxy } from '../support/crash-child.js';
import {
  productionPlanningHarness,
  planningObject,
} from '../support/production-planning-browser-harness.js';
import { productionCounts } from '../support/production-harness.js';

void test('lost actual issue COMMIT acknowledgement replays original cookie envelope without another material issue or Ledger change', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db),
      proxy = await lostCommitProxy(process.env.TEST_DATABASE_URL!);
    const pool = new Pool({ connectionString: proxy.url });
    pool.on('error', () => undefined);
    try {
      const client = h.client();
      await client.login();
      const p = await h.prepare();
      const contracts = h.app.production.contracts();
      const before = await productionCounts(db);
      const result = await executeCommand(JSON.stringify(p.issue), h.planner, {
        registry: new CommandRegistry(contracts),
        transactions: new PostgresTransactions(pool),
        outcomes: db.outcomes,
        audits: db.audit,
        authorization: new IdentityAuthorization(
          h.app.identity,
          contracts.map((c) => ({
            command: c.command,
            version: 1,
            roles: ['ACT-PLAN' as const],
            canTarget: () => Promise.resolve(true),
            canDisclose: () => Promise.resolve(true),
          })),
        ),
        recoveryFence: { permitsAdmission: () => Promise.resolve(true) },
      });
      assert.equal(result.status, 'technical');
      if (result.status === 'technical') assert.equal(result.kind, 'uncertain');
      assert.equal(proxy.commitConfirmed(), true);
      const committed = await productionCounts(db);
      assert.equal(committed.ledger, before.ledger);
      assert.equal(committed.outcomes, before.outcomes + 1);
      const response = await client.call('/production/v1/commands', p.issue, h.people.customerId);
      assert.equal(response.status, 200);
      assert.equal(planningObject(await response.json()).replayed, true);
      assert.deepEqual(await productionCounts(db), { ...committed, audits: committed.audits + 1 });
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            "SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1 AND state='ACTIVE'",
            [p.source],
          )
        ).rows[0]!.n,
        1,
      );
    } finally {
      await pool.end();
      await proxy.close();
      await h.close();
    }
  }));

void test('audit/outcome failures roll back physical issue and allocation together; same envelope can safely retry', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client();
      await client.login();
      const p = await h.prepare();
      for (const table of ['kernel.audit_event', 'kernel.command_outcome'] as const) {
        const before = await productionCounts(db);
        await db.owner.query(
          "CREATE FUNCTION production.p5a_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic P5a outage' USING ERRCODE='XX000'; END $$",
        );
        await db.owner.query(
          `CREATE TRIGGER p5a_failure BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION production.p5a_failure()`,
        );
        try {
          const reply = await client.call('/production/v1/commands', p.issue, h.people.customerId);
          assert.equal(reply.status, 503);
          assert.deepEqual(await productionCounts(db), before);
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
            0,
            'failed issue must leave no historical or active issue row',
          );
        } finally {
          await db.owner.query(`DROP TRIGGER p5a_failure ON ${table}`);
          await db.owner.query('DROP FUNCTION production.p5a_failure()');
        }
      }
      assert.equal(
        (await client.call('/production/v1/commands', p.issue, h.people.customerId)).status,
        200,
      );
    } finally {
      await h.close();
    }
  }));

void test('release audit/outcome failures roll back the Sales MAKE reference, Sales state and Production state atomically', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client();
      await client.login();
      const p = await h.prepare({ release: false, allocation: false });
      for (const table of ['kernel.audit_event', 'kernel.command_outcome'] as const) {
        const before = await productionCounts(db);
        await db.owner.query(
          "CREATE FUNCTION production.p5a_release_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic P5a release outage' USING ERRCODE='XX000'; END $$",
        );
        await db.owner.query(
          `CREATE TRIGGER p5a_release_failure BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION production.p5a_release_failure()`,
        );
        try {
          const response = await client.call(
            '/production/v1/commands',
            p.release,
            h.people.customerId,
          );
          assert.equal(response.status, 503);
          assert.deepEqual(await productionCounts(db), before);
          assert.equal(
            (
              await db.owner.query<{ state: string }>(
                'SELECT state FROM production.production_order WHERE order_id=$1',
                [p.orderId],
              )
            ).rows[0]!.state,
            'PLANNED',
          );
          assert.equal(
            (
              await db.owner.query<{ state: string }>(
                'SELECT state FROM sales.sales_order WHERE order_id=$1',
                [p.salesOrderId],
              )
            ).rows[0]!.state,
            'CONFIRMED',
          );
          assert.equal(
            (
              await db.owner.query<{ n: number }>(
                'SELECT count(*)::int n FROM sales.make_reference WHERE production_order_id=$1',
                [p.orderId],
              )
            ).rows[0]!.n,
            0,
          );
        } finally {
          await db.owner.query(`DROP TRIGGER p5a_release_failure ON ${table}`);
          await db.owner.query('DROP FUNCTION production.p5a_release_failure()');
        }
      }
      assert.equal(
        (await client.call('/production/v1/commands', p.release, h.people.customerId)).status,
        200,
      );
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM production.production_order WHERE order_id=$1',
            [p.orderId],
          )
        ).rows[0]!.state,
        'RELEASED',
      );
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM sales.sales_order WHERE order_id=$1',
            [p.salesOrderId],
          )
        ).rows[0]!.state,
        'IN_PRODUCTION',
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int n FROM sales.make_reference WHERE production_order_id=$1',
            [p.orderId],
          )
        ).rows[0]!.n,
        1,
      );
    } finally {
      await h.close();
    }
  }));
