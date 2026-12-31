import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesFacts } from '../support/mes-browser-harness.js';
import { salesCommand, follow } from '../support/sales-harness.js';
import { shippingCommand } from '../support/shipping-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { activate, reservationCommand } from '../support/reservation-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('mixed migration rejects incomplete recorded assessment shapes', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const draft = salesCommand(h.people.customerId);
      const sales = (input: object) => h.app.command(JSON.stringify(input), h.actor);
      completed(await sales(draft), 'accepted');
      completed(await sales(follow(draft, 'SubmitSalesOrder')), 'accepted');
      const assessment = {
        ...follow(draft, 'DraftFulfillmentAssessment', { orderId: draft.target.id }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      completed(await sales(assessment), 'accepted');
      const violation = (error: unknown) =>
        typeof error === 'object' && error !== null && 'code' in error && error.code === '23514';
      await assert.rejects(
        db.owner.query(
          "UPDATE sales.fulfillment_assessment SET state='RECORDED',fulfillment_mode='STOCK',observed_at=clock_timestamp() WHERE installation_id=$1 AND assessment_id=$2",
          [installation, assessment.target.id],
        ),
        violation,
      );
      await assert.rejects(
        db.owner.query(
          "UPDATE sales.fulfillment_assessment SET state='RECORDED',fulfillment_mode='MIXED',observed_at=clock_timestamp() WHERE installation_id=$1 AND assessment_id=$2",
          [installation, assessment.target.id],
        ),
        violation,
      );
      assert.equal(
        (
          await db.owner.query(
            "SELECT 1 FROM sales.fulfillment_assessment WHERE installation_id=$1 AND assessment_id=$2 AND state='DRAFT'",
            [installation, assessment.target.id],
          )
        ).rowCount,
        1,
      );
      const ids = [randomUUID(), randomUUID(), randomUUID()];
      const multi = salesCommand(h.people.customerId, {
        payload: {
          customerId: h.people.customerId,
          items: ids.map((id) => ({
            id,
            type: 'COIL',
            description: 'Mixed constraint fixture',
            demandedKg: '10',
            allowPartialShipment: false,
          })),
        },
      });
      completed(await sales(multi), 'accepted');
      completed(await sales(follow(multi, 'SubmitSalesOrder')), 'accepted');
      const multiAssessment = {
        ...follow(multi, 'DraftFulfillmentAssessment', { orderId: multi.target.id }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      completed(await sales(multiAssessment), 'accepted');
      const methods = ids.map((itemId, index) => ({
        itemId,
        method: index === 0 ? 'MAKE' : 'STOCK',
      }));
      const duplicate = [
        { itemId: ids[1], unitIds: [randomUUID()] },
        { itemId: ids[1], unitIds: [randomUUID()] },
      ];
      await assert.rejects(
        db.owner.query(
          "UPDATE sales.fulfillment_assessment SET state='RECORDED',fulfillment_mode='MIXED',line_methods=$3::jsonb,selections=$4::jsonb,stock=$5::jsonb,observed_at=clock_timestamp() WHERE installation_id=$1 AND assessment_id=$2",
          [
            installation,
            multiAssessment.target.id,
            JSON.stringify(methods),
            JSON.stringify(duplicate),
            JSON.stringify([{ unitId: randomUUID() }]),
          ],
        ),
        violation,
      );
    } finally {
      await h.close();
    }
  }));

void test('mixed Sales lines require their own stock and declared production readiness before weighing', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const stockId = await h.fixture.stock('10');
      const source = await h.legacy('100', 'UAT17-MIXED-' + randomUUID());
      const makeItem = randomUUID(),
        stockItem = randomUUID();
      const draft = salesCommand(h.people.customerId, {
        payload: {
          customerId: h.people.customerId,
          items: [
            {
              id: makeItem,
              type: 'SHEET',
              description: 'Mixed production item',
              demandedKg: '100',
              allowPartialShipment: false,
            },
            {
              id: stockItem,
              type: 'COIL',
              description: 'Mixed stock item',
              demandedKg: '10',
              allowPartialShipment: false,
            },
          ],
        },
      });
      const sales = (input: object) => h.app.command(JSON.stringify(input), h.actor);
      completed(await sales(draft), 'accepted');
      completed(await sales(follow(draft, 'SubmitSalesOrder')), 'accepted');
      const assessment = {
        ...follow(draft, 'DraftFulfillmentAssessment', { orderId: draft.target.id }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      completed(await sales(assessment), 'accepted');
      const badMethods = [
        [
          { itemId: makeItem, method: 'MAKE' },
          { itemId: makeItem, method: 'STOCK' },
        ],
        [
          { itemId: makeItem, method: 'MAKE' },
          { itemId: stockItem, unexpected: 'STOCK' },
        ],
        [
          { itemId: makeItem, method: 'MAKE' },
          { itemId: randomUUID(), method: 'STOCK' },
        ],
      ];
      for (const lineMethods of badMethods) {
        await assert.rejects(
          db.owner.query(
            "UPDATE sales.fulfillment_assessment SET state='RECORDED',fulfillment_mode='MIXED',line_methods=$3::jsonb,selections=$4::jsonb,stock=$5::jsonb,observed_at=clock_timestamp() WHERE installation_id=$1 AND assessment_id=$2",
            [
              installation,
              assessment.target.id,
              JSON.stringify(lineMethods),
              JSON.stringify([{ itemId: stockItem, unitIds: [stockId] }]),
              JSON.stringify([{ unitId: stockId }]),
            ],
          ),
          (error: unknown) =>
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === '23514',
        );
      }
      const mixed = follow(assessment, 'RecordFulfillmentMixed', {
        lineMethods: [
          { itemId: makeItem, method: 'MAKE' },
          { itemId: stockItem, method: 'STOCK' },
        ],
        selections: [{ itemId: stockItem, unitIds: [stockId] }],
      });
      completed(await sales(mixed), 'accepted');
      const replay = completed(await sales(mixed), 'accepted');
      assert.equal(replay.replayed, true);
      completed(
        await sales(follow(draft, 'ConfirmSalesOrder', { assessmentId: assessment.target.id })),
        'accepted',
      );
      const later = await h.makeOrder([stockId], { kg: '10' });
      const laterRequest = reservationCommand(later.orderId, later.itemId, stockId, '10');
      completed(await sales(laterRequest), 'accepted');
      const foreignRequest = reservationCommand(draft.target.id, stockItem, stockId, '10');
      const foreignResult = await h.run(foreignRequest, h.other);
      assert.ok(
        foreignResult.status === 'admission-denied' ||
          (foreignResult.status === 'completed' && foreignResult.result.outcome === 'rejected'),
      );
      completed(
        await sales(reservationCommand(draft.target.id, makeItem, stockId, '10')),
        'rejected',
      );
      const list = async () => {
        const response = await h.wh.call(
          '/weighing/v1/orders/query',
          {},
          { 'x-erp-role': 'ACT-WH' },
        );
        assert.equal(response.status, 200);
        return (
          (await response.json()) as {
            data: {
              orders: { orderNumber: string; referenceKg?: string; readinessBinding: string }[];
            };
          }
        ).data.orders;
      };
      const number = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [draft.target.id],
        )
      ).rows[0]!.order_number;
      assert.equal(
        (await list()).some((row) => row.orderNumber === number),
        false,
      );
      const operatorId = (
        await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [installation, 'sales.mes-punch'],
        )
      ).rows[0]!.account_id;
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'PUNCH',
            operatorAccountId: operatorId,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('DraftProductionOrder', randomUUID(), {
            salesOrderId: draft.target.id,
            itemId: stockItem,
          }),
        ),
        'rejected',
      );
      const orderId = randomUUID(),
        operation = randomUUID(),
        allocation = randomUUID();
      const plan = async (name: string, id: string, payload: JsonObject = {}) =>
        completed(await h.run(productionCommand(name, id, payload)), 'accepted');
      await plan('DraftProductionOrder', orderId, {
        salesOrderId: draft.target.id,
        itemId: makeItem,
      });
      completed(await sales(activate(laterRequest)), 'rejected', 'GUARD_CONFLICT');
      await plan('PlanProductionOrder', orderId, {
        expectedRouteVersion: 0,
        route: [{ id: operation, station: 'PUNCH' }],
      });
      await plan('AllocateProductionMaterial', allocation, {
        productionOrderId: orderId,
        unitId: source.unitId,
        kg: '100',
      });
      await plan('SetStationInstruction', operation, {
        expectedRevision: 0,
        instruction: {
          description: 'Mixed-order measured production',
          mode: 'TRANSFORM',
          input: { kind: 'ISSUED', unitIds: [source.unitId] },
          maxInputKg: '100',
          output: {
            kind: 'SHEET',
            description: 'Produced sheet',
            dimensionsMm: { thickness: '1', width: '500', length: '1000' },
            locationId: randomUUID(),
          },
        },
      });
      await plan('ReleaseProductionOrder', orderId, { expectedRouteVersion: 1 });
      await plan('IssueAllocatedMaterial', allocation, {
        expectedUnitId: source.unitId,
        expectedPhysicalKg: '100',
      });
      const claim = await h.fixture.claim(draft.target.id, stockItem, stockId, '10');
      const pack = shippingCommand('DraftPackage', 'package', {
        orderId: draft.target.id,
        reservationIds: [claim.target.id],
      });
      const ship = (input: object) => h.fixture.app.command(JSON.stringify(input), h.fixture.ship);
      completed(await ship(pack), 'accepted');
      completed(await ship(follow(pack, 'PackPackage')), 'accepted');
      assert.equal(
        (await list()).some((row) => row.orderNumber === number),
        false,
        'stock alone is insufficient',
      );
      const operator = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', operation, { revision: 1 }),
          operator,
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', operation, {
            revision: 1,
            inputs: [{ unitId: source.unitId, kg: '100' }],
            output: { kg: '100' },
          }),
          operator,
        ),
        'accepted',
      );
      await plan('CompleteProductionOrder', orderId);
      const manager = h.client('sales.plan');
      await manager.login();
      const detailResponse = await manager.call(
        '/production/v1/demand/detail',
        { orderId: draft.target.id },
        h.people.customerId,
      );
      assert.equal(detailResponse.status, 200, await detailResponse.clone().text());
      const detail = (await detailResponse.json()) as {
        data: { productionAuthorized: boolean; items: { id: string }[] };
      };
      assert.equal(detail.data.productionAuthorized, true);
      assert.deepEqual(
        detail.data.items.map((item) => item.id),
        [makeItem],
      );
      const productionDetailResponse = await manager.call(
        '/production/v1/orders/detail',
        { productionOrderId: orderId },
        h.people.customerId,
      );
      assert.equal(
        productionDetailResponse.status,
        200,
        await productionDetailResponse.clone().text(),
      );
      const productionDetail = (await productionDetailResponse.json()) as {
        data: { order: { item: { id: string } } };
      };
      assert.equal(productionDetail.data.order.item.id, makeItem);
      const preview = await manager.call(
        '/production/v1/fulfillment/preview',
        { salesOrderId: draft.target.id },
        h.people.customerId,
      );
      assert.equal(preview.status, 200, await preview.clone().text());
      const previewLines = (
        (await preview.json()) as {
          data: { lines: { itemId: string; eligible: boolean; evidenceBinding?: string }[] };
        }
      ).data.lines;
      const eligible = previewLines.find((line) => line.itemId === makeItem);
      assert.ok(eligible?.eligible && eligible.evidenceBinding);
      assert.equal(
        previewLines.some((line) => line.itemId === stockItem),
        false,
      );
      await plan('DeclareProductionFulfillment', draft.target.id, {
        lines: [{ itemId: makeItem, evidenceBinding: eligible.evidenceBinding }],
      });
      const ready = (await list()).find((row) => row.orderNumber === number);
      assert.ok(ready);
      assert.equal(ready.referenceKg, '110');
      const facts = await mesFacts(db, orderId);
      const ledger = (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id'))
        .rows;
      const weight = await h.wh.call(
        '/weighing/v1/commands',
        {
          command: 'RecordFinalWeight',
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'sales-order-number', id: number },
          payload: {
            measuredKg: '108',
            readinessBinding: ready.readinessBinding,
            lineMeasurements: [
              { lineNumber: 1, measuredKg: '99' },
              { lineNumber: 2, measuredKg: '9' },
            ],
          },
          preconditions: {},
        },
        { 'x-erp-role': 'ACT-WH' },
      );
      assert.equal(weight.status, 200, await weight.clone().text());
      assert.deepEqual(await mesFacts(db, orderId), facts);
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
        ledger,
      );
      const shipment = await ship(
        shippingCommand('DraftShipment', 'shipment', { orderId: draft.target.id }),
      );
      completed(shipment, 'rejected');
    } finally {
      await h.close();
    }
  }));
