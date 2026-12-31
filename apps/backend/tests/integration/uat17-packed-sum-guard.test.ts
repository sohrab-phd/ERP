import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { FinalWeighingInventoryRead } from '../../src/infrastructure/postgresql/inventory-reservation-store.js';
import { PostgresFinalWeighingReadiness } from '../../src/infrastructure/postgresql/final-weighing-readiness.js';
import { FinalWeighingSalesRead } from '../../src/infrastructure/postgresql/sales-store.js';
import { FinalWeighingShippingRead } from '../../src/infrastructure/postgresql/shipping-store.js';
import { FinalWeighingProductionRead } from '../../src/infrastructure/postgresql/production-store.js';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness } from '../support/mes-browser-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import { follow, salesCommand } from '../support/sales-harness.js';
import { shippingCommand } from '../support/shipping-harness.js';

/**
 * A defensive historical-data fixture: the old Sales observation is seeded via
 * its database transitions because present-day Sales rechecks selected weight
 * on confirmation. No Inventory ledger/balance or target read is mocked.
 */
void test('all selected units packed below demand are rejected by the packed-weight sum guard', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const unitId = await h.fixture.stock('10');
      const itemId = randomUUID();
      const customerId = h.people.customerId;
      const draft = salesCommand(customerId, {
        payload: {
          customerId,
          items: [
            {
              id: itemId,
              type: 'COIL',
              description: 'Synthetic historical demand',
              demandedKg: '11',
              allowPartialShipment: true,
            },
          ],
        },
      });
      completed(await h.fixture.salesRun(draft), 'accepted');
      completed(await h.fixture.salesRun(follow(draft, 'SubmitSalesOrder')), 'accepted');
      const assessment = {
        ...follow(draft, 'DraftFulfillmentAssessment', { orderId: draft.target.id }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      completed(await h.fixture.salesRun(assessment), 'accepted');
      const recorded = await db.owner.query(
        `UPDATE sales.fulfillment_assessment SET state='RECORDED',selections=$3::jsonb,stock=$4::jsonb,observed_at=clock_timestamp()
         WHERE installation_id=$1 AND authority_scope=$1 AND assessment_id=$2 AND state='DRAFT'`,
        [
          installation,
          assessment.target.id,
          JSON.stringify([{ itemId, unitIds: [unitId] }]),
          JSON.stringify([{ unitId, kind: 'COIL', state: 'AVAILABLE', availableKg: '11' }]),
        ],
      );
      assert.equal(recorded.rowCount, 1);
      const confirmed = await db.owner.query(
        `UPDATE sales.sales_order SET state='CONFIRMED',confirmed_at=clock_timestamp(),confirmed_assessment_id=$3
         WHERE installation_id=$1 AND authority_scope=$1 AND order_id=$2 AND state='SUBMITTED'`,
        [installation, draft.target.id, assessment.target.id],
      );
      assert.equal(confirmed.rowCount, 1);
      const claim = await h.fixture.claim(draft.target.id, itemId, unitId, '10');
      const pack = shippingCommand('DraftPackage', 'package', {
        orderId: draft.target.id,
        reservationIds: [claim.target.id],
      });
      const ship = (input: object) => h.fixture.app.command(JSON.stringify(input), h.fixture.ship);
      completed(await ship(pack), 'accepted');
      completed(await ship(follow(pack, 'PackPackage')), 'accepted');

      const tx = await db.transactions.begin();
      try {
        const ctx = { actor: h.fixture.wh, transaction: tx.context };
        const sales = new FinalWeighingSalesRead();
        const shipping = new FinalWeighingShippingRead();
        const inventory = new FinalWeighingInventoryRead();
        const order = await sales.order(ctx, draft.target.id);
        assert.ok(order);
        assert.equal(order.mode, 'STOCK');
        assert.ok(order.orderNumber);
        assert.equal(order.items.length, 1);
        assert.equal(order.items[0]?.id, itemId);
        assert.equal(order.items[0]?.demandedKg, '11');
        const packed = await shipping.packed(ctx, order);
        assert.ok(packed);
        assert.equal(packed.length, 1);
        assert.equal(packed[0]?.itemId, itemId);
        assert.equal(packed[0]?.unitId, unitId);
        assert.equal(packed[0]?.kg, '10');
        assert.equal(await inventory.verify(ctx, order, packed, true), true);
        const ready = new PostgresFinalWeighingReadiness({
          sales,
          shipping,
          inventory,
          production: new FinalWeighingProductionRead(),
        });
        assert.equal(await ready.lockAndRead(ctx, draft.target.id), undefined);
        await tx.rollback();
      } finally {
        await tx.release();
      }
      const orderNumber = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [draft.target.id],
        )
      ).rows[0]!.order_number;
      const listing = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
      assert.equal(listing.status, 200);
      const rows = ((await listing.json()) as { data: { orders: { orderNumber: string }[] } }).data
        .orders;
      assert.equal(
        rows.some((row) => row.orderNumber === orderNumber),
        false,
      );
      const command = await h.wh.call(
        '/weighing/v1/commands',
        {
          command: 'RecordFinalWeight',
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'sales-order-number', id: orderNumber },
          payload: { measuredKg: '10', readinessBinding: '0'.repeat(64) },
          preconditions: {},
        },
        { 'x-erp-role': 'ACT-WH' },
      );
      assert.equal(command.status, 422);
      assert.equal(
        (
          await db.owner.query('SELECT 1 FROM sales.final_weighing WHERE order_id=$1', [
            draft.target.id,
          ])
        ).rowCount,
        0,
      );
    } finally {
      await h.close();
    }
  }));
