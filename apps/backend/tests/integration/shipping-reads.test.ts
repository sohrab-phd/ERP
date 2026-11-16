import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { shippingBrowserHarness } from '../support/shipping-browser-harness.js';
import { readBarrier } from '../support/inventory-discovery-harness.js';
import { PostgresShippingReadStore } from '../../src/infrastructure/postgresql/shipping-read-store.js';
import { completed, installation } from '../support/receipt-harness.js';
import { PostgresInventoryShippingReadStore } from '../../src/infrastructure/postgresql/inventory-shipping-read-store.js';
import { shippingCommand } from '../support/shipping-harness.js';
import { follow } from '../support/sales-harness.js';
import { Kg } from '../../src/modules/inventory/index.js';

type Row = Record<string, unknown>;
void test('Shipping session, roster and reads reject Sales-only, organizational, foreign-customer and revoked grants', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db);
    try {
      const ship = h.client(),
        sales = h.client('sales.first'),
        org = h.client('sales.dispatch-org'),
        foreign = h.client('sales.dispatch-foreign');
      const self = await ship.login(),
        salesSelf = await sales.login(),
        orgSelf = await org.login();
      await foreign.login();
      assert.ok(self.browser.recoveryKey);
      assert.equal((salesSelf.browser as unknown as Row).hasCustomerShipping, false);
      assert.equal(orgSelf.browser.recoveryKey, undefined);
      for (const denied of [sales, org])
        assert.equal((await denied.call('/shipping/v1/customers/query', {})).status, 403);
      assert.equal(
        (await ship.call('/shipping/v1/orders/query', {}, h.people.otherCustomerId)).status,
        403,
      );
      assert.equal(
        (await foreign.call('/shipping/v1/orders/query', {}, h.people.customerId)).status,
        403,
      );
      assert.equal((await ship.call('/shipping/v1/orders/query', {})).status, 403);
      assert.equal(
        (await ship.call('/shipping/v1/customers/query', {}, h.people.customerId)).status,
        403,
      );
      assert.equal(
        (
          await ship.call(
            '/shipping/v1/commands',
            { command: 'ConfirmSalesOrder' },
            h.people.customerId,
          )
        ).status,
        400,
      );
      assert.equal(
        (
          await ship.call(
            '/shipping/v1/packages/query',
            { filters: { actorSubject: randomUUID() } },
            h.people.customerId,
          )
        ).status,
        400,
      );
      const invisible = await ship.call(
        '/shipping/v1/packages/detail',
        { packageId: randomUUID() },
        h.people.customerId,
      );
      assert.equal(invisible.status, 404);
      await db.owner.query(
        "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-SHIP'",
        [installation, self.accountId],
      );
      const revoked = await ship.call('/identity/session');
      assert.equal(revoked.status, 200);
      const data = (await revoked.json()) as { browser: Row };
      assert.equal(data.browser.hasCustomerShipping, false);
      assert.equal(data.browser.recoveryKey, undefined);
      assert.equal((await ship.call('/shipping/v1/customers/query', {})).status, 403);
      assert.equal(
        (
          await ship.call(
            '/shipping/v1/packages/detail',
            { packageId: randomUUID() },
            h.people.customerId,
          )
        ).status,
        403,
      );
    } finally {
      await h.close();
    }
  }));

void test('grant revocation after a real Shipping snapshot suppresses the entire read response', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db),
      barrier = readBarrier();
    // Retain the real method; apply(this, ...) preserves its receiver below.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = PostgresShippingReadStore.prototype.list;
    try {
      const ship = h.client(),
        self = await ship.login();
      PostgresShippingReadStore.prototype.list = async function (
        ...args: Parameters<typeof original>
      ) {
        const rows = await original.apply(this, args);
        await barrier.enter();
        return rows;
      };
      const pending = ship.call('/shipping/v1/packages/query', {}, h.people.customerId);
      await barrier.ready;
      await db.owner.query(
        "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-SHIP'",
        [installation, self.accountId],
      );
      barrier.release();
      const response = await pending;
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: 'forbidden' });
    } finally {
      barrier.release();
      PostgresShippingReadStore.prototype.list = original;
      await h.close();
    }
  }));

void test('order-context keeps one PostgreSQL snapshot while PackPackage commits between request and owner evidence reads', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db),
      barrier = readBarrier();
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = PostgresInventoryShippingReadStore.prototype.requests;
    try {
      const ship = h.client();
      await ship.login();
      const stock = await h.reserved();
      const pack = shippingCommand('DraftPackage', 'package', {
        orderId: stock.orderId,
        reservationIds: [stock.reservation.target.id],
      });
      completed(await h.shipRun(pack), 'accepted');
      PostgresInventoryShippingReadStore.prototype.requests = async function (...args) {
        const rows = await original.apply(this, args);
        await barrier.enter();
        return rows;
      };
      const pending = ship.call(
        '/shipping/v1/order-context',
        { orderId: stock.orderId },
        h.people.customerId,
      );
      await barrier.ready;
      completed(await h.shipRun(follow(pack, 'PackPackage')), 'accepted');
      barrier.release();
      const response = await pending;
      assert.equal(response.status, 200);
      const during = ((await response.json()) as { data: { reservations: Row[] } }).data
        .reservations[0]!;
      assert.equal(during.unitState, 'RESERVED');
      assert.equal(during.eligible, true);
      assert.equal(during.packageId, undefined);
      PostgresInventoryShippingReadStore.prototype.requests = original;
      const current = await ship.call(
        '/shipping/v1/order-context',
        { orderId: stock.orderId },
        h.people.customerId,
      );
      assert.equal(current.status, 200);
      const after = ((await current.json()) as { data: { reservations: Row[] } }).data
        .reservations[0]!;
      assert.equal(after.unitState, 'PACKED');
      assert.equal(after.eligible, false);
      assert.equal(after.reason, 'ALREADY_PACKED');
      assert.equal(after.packageId, pack.target.id);
    } finally {
      barrier.release();
      PostgresInventoryShippingReadStore.prototype.requests = original;
      await h.close();
    }
  }));

void test('shipment detail stays coherent while DispatchShipment commits between header and manifest SQL', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db),
      barrier = readBarrier();
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = PostgresShippingReadStore.prototype.document;
    try {
      const ship = h.client();
      await ship.login();
      const stock = await h.reserved(),
        ready = await h.ready(stock.orderId, [stock.reservation.target.id]);
      PostgresShippingReadStore.prototype.document = async function (...args) {
        const result = await original.apply(this, args);
        await barrier.enter();
        return result;
      };
      const input = { shipmentId: ready.shipment.target.id };
      const pending = ship.call('/shipping/v1/shipments/detail', input, h.people.customerId);
      await barrier.ready;
      completed(await h.shipRun(ready.dispatch), 'accepted');
      barrier.release();
      const response = await pending;
      assert.equal(response.status, 200);
      const before = ((await response.json()) as { data: Row }).data;
      assert.equal(before.state, 'LOADING');
      assert.equal(before.totalKg, '11');
      assert.equal(before.dispatch, undefined);
      assert.equal(before.postingVerified, undefined);
      PostgresShippingReadStore.prototype.document = original;
      const current = await ship.call('/shipping/v1/shipments/detail', input, h.people.customerId);
      assert.equal(current.status, 200);
      const after = ((await current.json()) as { data: Row }).data;
      assert.equal(after.state, 'DISPATCHED');
      assert.equal(after.postingVerified, true);
      assert.deepEqual(after.manifest, after.dispatch);
      const context = await ship.call(
        '/shipping/v1/order-context',
        { orderId: stock.orderId },
        h.people.customerId,
      );
      const demand = ((await context.json()) as { data: { items: Row[]; reservations: Row[] } })
        .data;
      assert.deepEqual(demand.reservations, []);
      assert.equal(demand.items[0]?.shippedKg, '11');
      assert.equal(demand.items[0]?.remainingKg, '0');
    } finally {
      barrier.release();
      PostgresShippingReadStore.prototype.document = original;
      await h.close();
    }
  }));

void test('owner evidence drift and a coherent Ledger cap overflow fail the whole Shipping projection', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db);
    try {
      const ship = h.client();
      await ship.login();
      const stock = await h.reserved();
      const call = () =>
        ship.call('/shipping/v1/order-context', { orderId: stock.orderId }, h.people.customerId);
      assert.equal((await call()).status, 200);
      await db.owner.query(
        'UPDATE inventory.balance SET on_hand=on_hand+1 WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2',
        [installation, stock.unitId],
      );
      const drift = await call();
      assert.equal(drift.status, 503);
      assert.deepEqual(await drift.json(), { error: 'unavailable' });
      await db.owner.query(
        'UPDATE inventory.balance SET on_hand=on_hand-1 WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2',
        [installation, stock.unitId],
      );
      assert.equal((await call()).status, 200);
      const ready = await h.ready(stock.orderId, [stock.reservation.target.id]);
      completed(await h.shipRun(ready.dispatch), 'accepted');
      const detail = () =>
        ship.call(
          '/shipping/v1/shipments/detail',
          { shipmentId: ready.shipment.target.id },
          h.people.customerId,
        );
      assert.equal((await detail()).status, 200);
      await db.owner.query(
        "UPDATE inventory.reservation SET state='RELEASED' WHERE installation_id=$1 AND authority_scope=$1 AND reservation_id=$2",
        [installation, stock.reservation.target.id],
      );
      const claimDrift = await detail();
      assert.equal(claimDrift.status, 503);
      assert.deepEqual(await claimDrift.json(), { error: 'unavailable' });
      await db.owner.query(
        "UPDATE inventory.reservation SET state='CONSUMED' WHERE installation_id=$1 AND authority_scope=$1 AND reservation_id=$2",
        [installation, stock.reservation.target.id],
      );
      await db.owner.query(
        'UPDATE inventory.balance SET on_hand=1 WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2',
        [installation, stock.unitId],
      );
      const dispatchedDrift = await detail();
      assert.equal(dispatchedDrift.status, 503);
      assert.deepEqual(await dispatchedDrift.json(), { error: 'unavailable' });
      await db.owner.query(
        'UPDATE inventory.balance SET on_hand=0 WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2',
        [installation, stock.unitId],
      );
      // Valid append-only synthetic pairs preserve exact Ledger/Balance totals.
      // No trigger, constraint, source fact or permission is changed.
      await db.owner.query(
        `INSERT INTO inventory.ledger
        (installation_id,authority_scope,ledger_id,unit_id,source_fact_id,effect_id,binding,on_hand_delta,reserved_delta,executor,issuer,subject,actor_role,request_id,command_id,command_version,idempotency_key)
        SELECT l.installation_id,l.authority_scope,gen_random_uuid(),l.unit_id,gen_random_uuid(),gen_random_uuid(),'synthetic Shipping bounded history',CASE WHEN n%2=0 THEN 0.001 ELSE -0.001 END,0,l.executor,l.issuer,l.subject,l.actor_role,gen_random_uuid(),l.command_id,l.command_version,gen_random_uuid()
        FROM (SELECT * FROM inventory.ledger WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2 ORDER BY ledger_id LIMIT 1) l CROSS JOIN generate_series(1,10000) n`,
        [installation, stock.unitId],
      );
      const totals = (
        await db.owner.query<{ n: number; onHand: string; reserved: string }>(
          'SELECT count(*)::int AS n,sum(on_hand_delta)::text AS "onHand",sum(reserved_delta)::text AS reserved FROM inventory.ledger WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2',
          [installation, stock.unitId],
        )
      ).rows[0]!;
      assert.ok(totals.n > 10000);
      assert.equal(Kg.parse(totals.onHand).toString(), '0');
      assert.equal(Kg.parse(totals.reserved).toString(), '0');
      const overflow = await detail();
      assert.equal(overflow.status, 503);
      assert.deepEqual(await overflow.json(), { error: 'unavailable' });
    } finally {
      await h.close();
    }
  }));

void test('revocation after a private not-found snapshot wins over the document error', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db),
      barrier = readBarrier();
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = PostgresShippingReadStore.prototype.document;
    try {
      const ship = h.client(),
        self = await ship.login();
      PostgresShippingReadStore.prototype.document = async function (...args) {
        const result = await original.apply(this, args);
        await barrier.enter();
        return result;
      };
      const pending = ship.call(
        '/shipping/v1/packages/detail',
        { packageId: randomUUID() },
        h.people.customerId,
      );
      await barrier.ready;
      await db.owner.query(
        "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-SHIP'",
        [installation, self.accountId],
      );
      barrier.release();
      const response = await pending;
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: 'forbidden' });
    } finally {
      barrier.release();
      PostgresShippingReadStore.prototype.document = original;
      await h.close();
    }
  }));
