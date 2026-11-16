import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { shippingBrowserHarness } from '../support/shipping-browser-harness.js';
import { shippingCommand, shippingCounts } from '../support/shipping-harness.js';
import { follow } from '../support/sales-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

type Row = Record<string, unknown>;
void test('Shipping-only cookie journey uses all eight unchanged commands, seven scoped reads and owner-verified dispatch', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db);
    try {
      const client = h.client(),
        self = await client.login();
      assert.equal((self.browser as unknown as Row).hasCustomerShipping, true);
      assert.equal((self.browser as unknown as Row).hasCustomerSales, false);
      assert.ok(self.browser.recoveryKey);
      const stock = await h.reserved('9007199254740993');
      const call = (suffix: string, body: unknown = {}) =>
        client.call('/shipping/v1/' + suffix, body, h.people.customerId);
      const read = async (suffix: string, body: unknown = {}, roster = false) => {
        const response = roster
          ? await client.call('/shipping/v1/' + suffix, body)
          : await call(suffix, body);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        return (await response.json()) as Row;
      };
      const roster = await read('customers/query', {}, true);
      assert.deepEqual(
        (roster.items as Row[]).map((r) => r.customerId),
        [h.people.customerId],
      );
      const orders = await read('orders/query');
      assert.ok((orders.items as Row[]).some((r) => r.orderId === stock.orderId));
      const context = await read('order-context', { orderId: stock.orderId });
      assert.equal(((context.data as Row).reservations as Row[])[0]?.kg, '9007199254740993');
      const command = async (input: ReturnType<typeof shippingCommand>) => {
        const response = await call('commands', input);
        assert.equal(response.status, 200);
        const result = (await response.json()) as Row;
        assert.equal((result.result as Row).outcome, 'accepted');
        return result;
      };
      const pack = shippingCommand('DraftPackage', 'package', {
        orderId: stock.orderId,
        reservationIds: [stock.reservation.target.id],
      });
      await command(pack);
      await command(follow(pack, 'PackPackage'));
      await command(follow(pack, 'UnpackPackage'));
      // Unpacked package contents remain auditable; a fresh DraftPackage reuses the now-free reservation.
      const replacement = shippingCommand('DraftPackage', 'package', pack.payload);
      await command(replacement);
      await command(follow(replacement, 'PackPackage'));
      const shipment = shippingCommand('DraftShipment', 'shipment', { orderId: stock.orderId });
      await command(shipment);
      await command(
        follow(replacement, 'AssignPackageToShipment', { shipmentId: shipment.target.id }),
      );
      const packages = await read('packages/query', {
        filters: { shipmentId: shipment.target.id },
      });
      assert.equal((packages.items as Row[]).length, 1);
      await read('packages/detail', { packageId: replacement.target.id });
      await read('shipments/query', { filters: { orderId: stock.orderId } });
      const before = (await read('shipments/detail', { shipmentId: shipment.target.id }))
        .data as Row;
      assert.equal(before.totalKg, '9007199254740993');
      assert.equal((before.manifest as Row[]).length, 1);
      assert.equal(before.postingVerified, undefined);
      await command(follow(shipment, 'MarkShipmentReady'));
      await command(follow(shipment, 'StartLoading'));
      const dispatch = follow(shipment, 'DispatchShipment');
      await command(dispatch);
      const counts = await shippingCounts(db);
      const replay = await command(dispatch);
      assert.equal(replay.replayed, true);
      assert.deepEqual(await shippingCounts(db), { ...counts, audits: counts.audits + 1 });
      assert.deepEqual(
        (
          await db.owner.query<{ event_kind: string; n: number }>(
            "SELECT event_kind,count(*)::int AS n FROM kernel.audit_event WHERE idempotency_key=$1 AND command='DispatchShipment' GROUP BY event_kind ORDER BY event_kind",
            [dispatch.idempotency_key],
          )
        ).rows,
        [
          { event_kind: 'AUD-CMD-ACCEPTED', n: 1 },
          { event_kind: 'AUD-CMD-REPLAYED', n: 1 },
        ],
      );
      const after = (await read('shipments/detail', { shipmentId: shipment.target.id }))
        .data as Row;
      assert.equal(after.state, 'DISPATCHED');
      assert.equal(after.postingVerified, true);
      assert.equal((after.dispatch as Row[])[0]?.unitId, stock.unitId);
      assert.equal(counts.onHand, '0');
      assert.equal(counts.reserved, '0');
      assert.equal(counts.active, 0);
      const missing = await call('shipments/detail', { shipmentId: randomUUID() });
      assert.equal(missing.status, 404);
    } finally {
      await h.close();
    }
  }));

void test('Shipping UUID keysets scope before lookahead and signed cursors cannot cross session, customer, route or filters', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db);
    try {
      const ship = h.client(),
        self = await ship.login(),
        stock = await h.reserved();
      const foreignStock = await h.legacy(),
        foreignOrder = await h.makeOrder([foreignStock.unitId], {
          context: h.other,
          customerId: h.people.otherCustomerId,
        });
      const foreign = await h.app.identity.context(
        h.people.tokens.get('dispatch-foreign')!,
        'ACT-SHIP',
        h.people.otherCustomerId,
      );
      const ids: string[] = [];
      for (let n = 1; n <= 12; n++) {
        const suffix = String(n).padStart(12, '0');
        const own = shippingCommand(
          'DraftShipment',
          'shipment',
          { orderId: stock.orderId },
          `20000000-0000-4000-8000-${suffix}`,
        );
        completed(await h.shipRun(own), 'accepted');
        ids.push(own.target.id);
        const other = shippingCommand(
          'DraftShipment',
          'shipment',
          { orderId: foreignOrder.orderId },
          `10000000-0000-4000-8000-${suffix}`,
        );
        completed(await h.app.command(JSON.stringify(other), foreign), 'accepted');
      }
      const body = { limit: 10, filters: { orderId: stock.orderId } };
      const query = (value: unknown, customer = h.people.customerId) =>
        ship.call('/shipping/v1/shipments/query', value, customer);
      const response = await query(body);
      assert.equal(response.status, 200);
      const page = (await response.json()) as { items: Row[]; nextCursor: string };
      assert.deepEqual(
        page.items.map((r) => r.shipmentId),
        ids.slice(0, 10),
      );
      assert.ok(page.nextCursor);
      const next = await query({ ...body, cursor: page.nextCursor });
      assert.equal(next.status, 200);
      const tail = (await next.json()) as { items: Row[]; nextCursor?: string };
      assert.deepEqual(
        tail.items.map((r) => r.shipmentId),
        ids.slice(10),
      );
      assert.equal(tail.nextCursor, undefined);
      const otherSession = h.client();
      await otherSession.login();
      assert.equal(
        (
          await otherSession.call(
            '/shipping/v1/shipments/query',
            { ...body, cursor: page.nextCursor },
            h.people.customerId,
          )
        ).status,
        400,
      );
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-SHIP',$3)",
        [installation, self.accountId, h.people.otherCustomerId],
      );
      assert.equal(
        (await query({ ...body, cursor: page.nextCursor }, h.people.otherCustomerId)).status,
        400,
      );
      assert.equal((await query({ limit: 10, filters: {}, cursor: page.nextCursor })).status, 400);
      assert.equal(
        (
          await ship.call(
            '/shipping/v1/packages/query',
            { ...body, cursor: page.nextCursor },
            h.people.customerId,
          )
        ).status,
        400,
      );
      assert.equal((await query({ ...body, cursor: page.nextCursor + 'x' })).status, 400);
      const missing = await ship.call(
        '/shipping/v1/shipments/detail',
        { shipmentId: randomUUID() },
        h.people.customerId,
      );
      const hidden = await ship.call(
        '/shipping/v1/shipments/detail',
        { shipmentId: '10000000-0000-4000-8000-000000000001' },
        h.people.customerId,
      );
      assert.equal(missing.status, 404);
      assert.equal(hidden.status, 404);
      assert.deepEqual(await missing.json(), await hidden.json());
      for (let n = 1; n <= 12; n++) {
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-SHIP',$3)",
          [installation, self.accountId, '30000000-0000-4000-8000-' + String(n).padStart(12, '0')],
        );
      }
      const roster: Row[] = [];
      let cursor: string | undefined;
      do {
        const read = await ship.call('/shipping/v1/customers/query', {
          limit: 10,
          ...(cursor ? { cursor } : {}),
        });
        assert.equal(read.status, 200);
        const data = (await read.json()) as { items: Row[]; nextCursor?: string };
        roster.push(...data.items);
        cursor = data.nextCursor;
      } while (cursor);
      assert.equal(roster.length, 14);
      const rosterIds = roster.map((r) => r.customerId);
      assert.equal(new Set(rosterIds).size, 14);
      assert.deepEqual(rosterIds, [...rosterIds].sort());
      for (const row of roster.filter((r) => String(r.customerId).startsWith('30000000-')))
        assert.equal(row.displayName, row.customerId);
      const own = await h.reservedUnits(16);
      const reservationIds: unknown[] = [];
      let reservationCursor: string | undefined;
      do {
        const response = await ship.call(
          '/shipping/v1/order-context',
          {
            orderId: own.orderId,
            limit: 10,
            ...(reservationCursor ? { cursor: reservationCursor } : {}),
          },
          h.people.customerId,
        );
        assert.equal(response.status, 200);
        const body = (await response.json()) as {
          data: { items: Row[]; reservations: Row[] };
          nextCursor?: string;
        };
        assert.equal(body.data.items[0]?.demandedKg, '16');
        assert.equal(body.data.items[0]?.shippedKg, '0');
        assert.equal(body.data.items[0]?.remainingKg, '16');
        reservationIds.push(...body.data.reservations.map((r) => r.reservationId));
        reservationCursor = body.nextCursor;
      } while (reservationCursor);
      assert.equal(reservationIds.length, 16);
      assert.equal(new Set(reservationIds).size, 16);
      assert.deepEqual(reservationIds, [...reservationIds].sort());
    } finally {
      await h.close();
    }
  }));

void test('33rd assigned Unit or package gives bounded blockers without actionable totals while package investigation remains paged', async () =>
  withDatabase(async (db) => {
    const h = await shippingBrowserHarness(db);
    try {
      const ship = h.client();
      await ship.login();
      for (const source of ['UNIT_LIMIT', 'PACKAGE_LIMIT', 'PACKAGE_ENTRY_LIMIT'] as const) {
        const blocker = source === 'PACKAGE_ENTRY_LIMIT' ? 'UNIT_LIMIT' : source;
        const { shipment, packageCount } = await h.oversizedShipment(source);
        const detail = await ship.call(
          '/shipping/v1/shipments/detail',
          { shipmentId: shipment.target.id },
          h.people.customerId,
        );
        assert.equal(detail.status, 200);
        const data = ((await detail.json()) as { data: Row }).data;
        assert.equal(data.shipmentId, shipment.target.id);
        assert.equal(data.state, 'DRAFT');
        assert.equal(data.blocked, true);
        assert.equal(data.blocker, blocker);
        assert.equal(data.atLeast, 33);
        for (const key of ['totalKg', 'manifest', 'dispatch', 'packages'])
          assert.equal(data[key], undefined);
        const list = await ship.call(
          '/shipping/v1/shipments/query',
          { filters: { shipmentId: shipment.target.id } },
          h.people.customerId,
        );
        assert.equal(list.status, 200);
        const summary = ((await list.json()) as { items: Row[] }).items[0]!;
        assert.equal(summary.blocker, blocker);
        assert.equal(summary.totalKg, undefined);
        assert.equal(summary.unitCount, undefined);
        const all: Row[] = [];
        let cursor: string | undefined;
        do {
          const page = await ship.call(
            '/shipping/v1/packages/query',
            {
              limit: 10,
              filters: { shipmentId: shipment.target.id },
              ...(cursor ? { cursor } : {}),
            },
            h.people.customerId,
          );
          assert.equal(page.status, 200);
          const body = (await page.json()) as { items: Row[]; nextCursor?: string };
          all.push(...body.items);
          cursor = body.nextCursor;
        } while (cursor);
        assert.equal(all.length, packageCount);
        assert.equal(new Set(all.map((r) => r.packageId)).size, packageCount);
        if (source === 'PACKAGE_ENTRY_LIMIT') {
          assert.equal(all[0]?.blocked, true);
          assert.equal(all[0]?.blocker, 'UNIT_LIMIT');
          assert.equal(all[0]?.totalKg, undefined);
          const invalidPackage = await ship.call(
            '/shipping/v1/packages/detail',
            { packageId: all[0]?.packageId },
            h.people.customerId,
          );
          assert.equal(invalidPackage.status, 200);
          const content = ((await invalidPackage.json()) as { data: Row }).data;
          assert.equal(content.blocker, 'UNIT_LIMIT');
          assert.equal(content.manifest, undefined);
          assert.equal(content.totalKg, undefined);
        } else assert.ok(all.every((r) => r.blocked === false && typeof r.totalKg === 'string'));
        completed(
          await h.shipRun(follow(shipment, 'MarkShipmentReady')),
          'rejected',
          'GUARD_INVARIANT',
        );
      }
    } finally {
      await h.close();
    }
  }));
