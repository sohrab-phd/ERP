import assert from 'node:assert/strict';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { shippingBrowserHarness } from '../support/shipping-browser-harness.js';
import { shippingCommand, shippingCounts } from '../support/shipping-harness.js';
import { follow } from '../support/sales-harness.js';
import { Pool } from 'pg';
import {
  CommandRegistry,
  executeCommand,
  advisoryLockWords,
  outcomeKey,
} from '@navard/shared-kernel';
import { setTimeout as pause } from 'node:timers/promises';
import { IdentityAuthorization } from '../../src/modules/identity/index.js';
import { PostgresTransactions } from '../../src/infrastructure/postgresql/transaction.js';
import { lostCommitProxy } from '../support/crash-child.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('simultaneous browser dispatch retries retain one durable inventory/audit effect and exact key', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db);
    try {
      const first = h.client(),
        second = h.client();
      await first.login();
      await second.login();
      const stock = await h.reserved();
      const send = async (input: ReturnType<typeof shippingCommand>) => {
        const response = await first.call('/shipping/v1/commands', input, h.people.customerId);
        assert.equal(response.status, 200);
        return response.json() as Promise<Record<string, unknown>>;
      };
      const pack = shippingCommand('DraftPackage', 'package', {
        orderId: stock.orderId,
        reservationIds: [stock.reservation.target.id],
      });
      await send(pack);
      await send(follow(pack, 'PackPackage'));
      const shipment = shippingCommand('DraftShipment', 'shipment', { orderId: stock.orderId });
      await send(shipment);
      await send(follow(pack, 'AssignPackageToShipment', { shipmentId: shipment.target.id }));
      await send(follow(shipment, 'MarkShipmentReady'));
      await send(follow(shipment, 'StartLoading'));
      const dispatch = follow(shipment, 'DispatchShipment'),
        before = await shippingCounts(db);
      const replies = await Promise.all(
        [first, second].map((c) => c.call('/shipping/v1/commands', dispatch, h.people.customerId)),
      );
      for (const response of replies) assert.equal(response.status, 200);
      const outcomes = await Promise.all(
        replies.map((r) => r.json() as Promise<{ replayed: boolean }>),
      );
      assert.equal(outcomes.filter((r) => r.replayed).length, 1);
      const after = await shippingCounts(db);
      assert.equal(after.movements, before.movements + 2);
      assert.equal(after.outcomes, before.outcomes + 1);
      assert.equal(after.audits, before.audits + 2);
      assert.equal(after.onHand, '0');
      assert.equal(after.reserved, '0');
      assert.equal(after.active, 0);
      await send(dispatch);
      assert.deepEqual(await shippingCounts(db), { ...after, audits: after.audits + 1 });
      assert.deepEqual(
        (
          await db.owner.query<{ event_kind: string; n: number }>(
            "SELECT event_kind,count(*)::int AS n FROM kernel.audit_event WHERE idempotency_key=$1 AND command='DispatchShipment' GROUP BY event_kind ORDER BY event_kind",
            [dispatch.idempotency_key],
          )
        ).rows,
        [
          { event_kind: 'AUD-CMD-ACCEPTED', n: 1 },
          { event_kind: 'AUD-CMD-REPLAYED', n: 2 },
        ],
      );
      const readback = await first.call(
        '/shipping/v1/shipments/detail',
        { shipmentId: shipment.target.id },
        h.people.customerId,
      );
      assert.equal(readback.status, 200);
      assert.equal(
        ((await readback.json()) as { data: { postingVerified: boolean } }).data.postingVerified,
        true,
      );
    } finally {
      await h.close();
    }
  }));

void test('real lost PostgreSQL COMMIT acknowledgement is resolved by the original cookie command without another stock exit', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db),
      proxy = await lostCommitProxy(process.env.TEST_DATABASE_URL!);
    const pool = new Pool({ connectionString: proxy.url });
    pool.on('error', () => undefined);
    try {
      const ship = h.client();
      await ship.login();
      const stock = await h.reserved(),
        ready = await h.ready(stock.orderId, [stock.reservation.target.id]);
      const before = await shippingCounts(db),
        contracts = h.app.shipping.contracts();
      // Actual owner handlers, authorization, outcome/audit stores and PostgreSQL
      // transport; only the confirmed COMMIT acknowledgement is deliberately lost.
      const result = await executeCommand(JSON.stringify(ready.dispatch), h.ship, {
        registry: new CommandRegistry(contracts),
        transactions: new PostgresTransactions(pool),
        outcomes: db.outcomes,
        audits: db.audit,
        authorization: new IdentityAuthorization(
          h.app.identity,
          contracts.map((c) => ({
            command: c.command,
            version: 1,
            roles: ['ACT-SHIP' as const],
            canTarget: () => Promise.resolve(true),
            canDisclose: () => Promise.resolve(true),
          })),
        ),
        recoveryFence: { permitsAdmission: () => Promise.resolve(true) },
      });
      assert.equal(result.status, 'technical');
      if (result.status === 'technical') assert.equal(result.kind, 'uncertain');
      assert.equal(proxy.commitConfirmed(), true);
      const committed = await shippingCounts(db);
      assert.equal(committed.movements, before.movements + 2);
      assert.equal(committed.outcomes, before.outcomes + 1);
      const response = await ship.call(
        '/shipping/v1/commands',
        ready.dispatch,
        h.people.customerId,
      );
      assert.equal(response.status, 200);
      const replay = (await response.json()) as { replayed: boolean };
      assert.equal(replay.replayed, true);
      assert.deepEqual(await shippingCounts(db), { ...committed, audits: committed.audits + 1 });
      const readback = await ship.call(
        '/shipping/v1/shipments/detail',
        { shipmentId: ready.shipment.target.id },
        h.people.customerId,
      );
      assert.equal(readback.status, 200);
      assert.equal(
        ((await readback.json()) as { data: { postingVerified: boolean } }).data.postingVerified,
        true,
      );
      const effects = (
        await db.owner.query<{ command_id: string; n: number; kg: string }>(
          "SELECT command_id,count(*)::int AS n,sum(-on_hand_delta)::text AS kg FROM inventory.ledger WHERE command_id='DispatchShipment' AND on_hand_delta<0 GROUP BY command_id",
        )
      ).rows;
      assert.deepEqual(effects, [{ command_id: 'DispatchShipment', n: 1, kg: '11' }]);
    } finally {
      await pool.end();
      await proxy.close();
      await h.close();
    }
  }));

void test('grant revocation while cookie command admission waits denies both new dispatch and accepted replay disclosure', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db),
      blocker = await db.owner.connect();
    let pending: Promise<Response> | undefined;
    try {
      const ship = h.client(),
        self = await ship.login();
      const stock = await h.reserved(),
        ready = await h.ready(stock.orderId, [stock.reservation.target.id]);
      for (const replay of [false, true]) {
        if (replay) completed(await h.shipRun(ready.dispatch), 'accepted');
        const before = await shippingCounts(db);
        const words = advisoryLockWords(outcomeKey(ready.dispatch, h.ship));
        await blocker.query('BEGIN');
        await blocker.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)', [...words]);
        pending = ship.call('/shipping/v1/commands', ready.dispatch, h.people.customerId);
        let waited = false;
        const until = Date.now() + 2500;
        while (Date.now() < until) {
          const activity = await db.runtime.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND usename=$1 AND wait_event_type='Lock' AND wait_event='advisory'",
            [db.runtimeRole],
          );
          if ((activity.rows[0]?.n ?? 0) > 0) {
            waited = true;
            break;
          }
          await pause(15);
        }
        assert.equal(
          waited,
          true,
          'cookie command must reach real PostgreSQL idempotency-lock wait',
        );
        await db.owner.query(
          "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-SHIP' AND customer_scope=$3",
          [installation, self.accountId, h.people.customerId],
        );
        await blocker.query('COMMIT');
        const response = await pending;
        pending = undefined;
        assert.equal(response.status, 403);
        assert.deepEqual(await response.json(), { error: 'forbidden' });
        const after = await shippingCounts(db);
        assert.equal(after.movements, before.movements);
        assert.equal(after.outcomes, before.outcomes);
        assert.equal(after.onHand, replay ? '0' : '11');
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-SHIP',$3)",
          [installation, self.accountId, h.people.customerId],
        );
      }
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      if (pending) await pending;
      await h.close();
    }
  }));
