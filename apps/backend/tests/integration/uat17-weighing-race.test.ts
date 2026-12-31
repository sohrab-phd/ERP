import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { uat17Stock } from '../support/uat17-fixture.js';
import { follow } from '../support/sales-harness.js';
import { completed } from '../support/receipt-harness.js';
import { shippingCommand } from '../support/shipping-harness.js';

for (const action of ['unpack', 'dispatch'] as const) {
  void test(`weighing holds the order boundary while concurrent ${action} waits`, async () =>
    withDatabase(async (db) => {
      const { h, order, unit, pack } = await uat17Stock(db);
      const blocker = await db.owner.connect();
      let locked = false;
      try {
        const ship = (input: object) =>
          h.fixture.app.command(JSON.stringify(input), h.fixture.ship);
        let competing = follow(pack, 'UnpackPackage');
        if (action === 'dispatch') {
          const shipment = shippingCommand('DraftShipment', 'shipment', { orderId: order.orderId });
          completed(await ship(shipment), 'accepted');
          completed(
            await ship(follow(pack, 'AssignPackageToShipment', { shipmentId: shipment.target.id })),
            'accepted',
          );
          completed(await ship(follow(shipment, 'MarkShipmentReady')), 'accepted');
          completed(await ship(follow(shipment, 'StartLoading')), 'accepted');
          competing = follow(shipment, 'DispatchShipment');
        }
        const number = (
          await db.owner.query<{ order_number: string }>(
            'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
            [order.orderId],
          )
        ).rows[0]!.order_number;
        const listing = await h.wh.call(
          '/weighing/v1/orders/query',
          {},
          { 'x-erp-role': 'ACT-WH' },
        );
        assert.equal(listing.status, 200);
        const rows = (
          (await listing.json()) as {
            data: { orders: { orderNumber: string; readinessBinding: string }[] };
          }
        ).data.orders;
        const row = rows.find((value) => value.orderNumber === number);
        assert.ok(row);
        await blocker.query('BEGIN');
        await blocker.query('SELECT 1 FROM inventory.unit WHERE unit_id=$1 FOR UPDATE', [unit]);
        locked = true;
        const blockerPid = (await blocker.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
          .rows[0]!.pid;
        const weighing = h.wh.call(
          '/weighing/v1/commands',
          {
            command: 'RecordFinalWeight',
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'sales-order-number', id: number },
            payload: { measuredKg: '988', readinessBinding: row.readinessBinding },
            preconditions: {},
          },
          { 'x-erp-role': 'ACT-WH' },
        );
        let blocked = false;
        for (let i = 0; i < 100; i++) {
          const found = await db.owner.query<{ found: boolean }>(
            'SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) AS found',
            [blockerPid],
          );
          if (found.rows[0]!.found) {
            blocked = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.ok(blocked, 'weighing must reach locked Inventory row before unpack starts');
        const pending = ship(competing);
        let waiting = false;
        for (let i = 0; i < 100; i++) {
          const found = await db.owner.query<{ found: boolean }>(
            "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted) AS found",
          );
          if (found.rows[0]!.found) {
            waiting = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.ok(waiting, `${action} must wait on the order lock before weighing continues`);
        await blocker.query('ROLLBACK');
        locked = false;
        assert.equal((await weighing).status, 200);
        completed(await pending, 'accepted');
        const saved = await db.owner.query<{ kg: string }>(
          'SELECT measured_kg::text AS kg FROM sales.final_weighing WHERE order_id=$1',
          [order.orderId],
        );
        assert.equal(saved.rows[0]?.kg, '988');
      } finally {
        if (locked) await blocker.query('ROLLBACK');
        blocker.release();
        await h.close();
      }
    }));
}
