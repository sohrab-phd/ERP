import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness } from '../support/mes-browser-harness.js';
import { salesCommand, follow } from '../support/sales-harness.js';
import { shippingCommand } from '../support/shipping-harness.js';
import { completed } from '../support/receipt-harness.js';

void test('two independently measured stock lines retain their own values when aggregate differs', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const units = [await h.fixture.stock('11'), await h.fixture.stock('11')];
      const itemIds = [randomUUID(), randomUUID()];
      const draft = salesCommand(h.people.customerId, {
        payload: {
          customerId: h.people.customerId,
          items: itemIds.map((id, index) => ({
            id,
            type: 'COIL',
            description: `Measured product ${index + 1}`,
            demandedKg: '11',
            allowPartialShipment: false,
          })),
        },
      });
      completed(await h.fixture.salesRun(draft), 'accepted');
      completed(await h.fixture.salesRun(follow(draft, 'SubmitSalesOrder')), 'accepted');
      const assessment = {
        ...follow(draft, 'DraftFulfillmentAssessment', { orderId: draft.target.id }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      completed(await h.fixture.salesRun(assessment), 'accepted');
      completed(
        await h.fixture.salesRun(
          follow(assessment, 'RecordFulfillmentStock', {
            selections: itemIds.map((itemId, index) => ({ itemId, unitIds: [units[index]!] })),
          }),
        ),
        'accepted',
      );
      completed(
        await h.fixture.salesRun(
          follow(draft, 'ConfirmSalesOrder', { assessmentId: assessment.target.id }),
        ),
        'accepted',
      );
      const claims = [];
      for (let index = 0; index < 2; index++)
        claims.push(await h.fixture.claim(draft.target.id, itemIds[index]!, units[index]!, '11'));
      const pack = shippingCommand('DraftPackage', 'package', {
        orderId: draft.target.id,
        reservationIds: claims.map((claim) => claim.target.id),
      });
      const ship = (input: object) => h.fixture.app.command(JSON.stringify(input), h.fixture.ship);
      completed(await ship(pack), 'accepted');
      completed(await ship(follow(pack, 'PackPackage')), 'accepted');
      const number = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [draft.target.id],
        )
      ).rows[0]!.order_number;
      const query = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
      assert.equal(query.status, 200);
      const rows = (
        (await query.json()) as {
          data: { orders: { orderNumber: string; readinessBinding: string }[] };
        }
      ).data.orders;
      const ready = rows.find((row) => row.orderNumber === number);
      assert.ok(ready);
      const ledger = (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id'))
        .rows;
      const command = {
        command: 'RecordFinalWeight',
        contract_version: 1,
        idempotency_key: randomUUID(),
        target: { kind: 'sales-order-number', id: number },
        preconditions: {},
        payload: {
          measuredKg: '20',
          readinessBinding: ready.readinessBinding,
          lineMeasurements: [
            { lineNumber: 1, measuredKg: '9', evidenceReference: 'SCALE-LINE-1' },
            { lineNumber: 2, measuredKg: '7', evidenceReference: 'SCALE-LINE-2' },
          ],
        },
      };
      const submit = () => h.wh.call('/weighing/v1/commands', command, { 'x-erp-role': 'ACT-WH' });
      const first = await submit();
      assert.equal(first.status, 200, await first.clone().text());
      const replay = await submit();
      assert.equal(replay.status, 200);
      assert.equal(((await replay.json()) as { replayed: boolean }).replayed, true);
      const result = (
        await db.owner.query<{
          kg: string;
          snapshot: {
            discrepancyKg: string;
            products: {
              itemId: string;
              measuredKg: string;
              evidenceReference: string;
              measuredDiscrepancyKg: string;
            }[];
          };
        }>('SELECT measured_kg::text AS kg,snapshot FROM sales.final_weighing WHERE order_id=$1', [
          draft.target.id,
        ])
      ).rows[0]!;
      assert.equal(result.kg, '20');
      assert.equal(result.snapshot.discrepancyKg, '-2');
      assert.deepEqual(
        result.snapshot.products.map((line) => ({
          itemId: line.itemId,
          kg: line.measuredKg,
          evidence: line.evidenceReference,
          difference: line.measuredDiscrepancyKg,
        })),
        [
          { itemId: itemIds[0], kg: '9', evidence: 'SCALE-LINE-1', difference: '-2' },
          { itemId: itemIds[1], kg: '7', evidence: 'SCALE-LINE-2', difference: '-4' },
        ],
      );
      assert.notEqual(
        BigInt(result.kg),
        result.snapshot.products.reduce((sum, line) => sum + BigInt(line.measuredKg), 0n),
      );
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
        ledger,
      );
    } finally {
      await h.close();
    }
  }));
