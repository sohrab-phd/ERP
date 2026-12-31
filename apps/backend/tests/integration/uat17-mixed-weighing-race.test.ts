import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesFacts } from '../support/mes-browser-harness.js';
import { salesCommand, follow } from '../support/sales-harness.js';
import { shippingCommand } from '../support/shipping-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('mixed final weighing serializes with concurrent unpack at the readiness boundary', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    const blocker = await db.owner.connect();
    let locked = false;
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
      const orderId = randomUUID(),
        operation = randomUUID(),
        allocation = randomUUID();
      const plan = async (name: string, id: string, payload: JsonObject = {}) =>
        completed(await h.run(productionCommand(name, id, payload)), 'accepted');
      await plan('DraftProductionOrder', orderId, {
        salesOrderId: draft.target.id,
        itemId: makeItem,
      });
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
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM inventory.unit WHERE unit_id=$1 FOR UPDATE', [stockId]);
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
          payload: { measuredKg: '108', readinessBinding: ready.readinessBinding },
          preconditions: {},
        },
        { 'x-erp-role': 'ACT-WH' },
      );
      let weighingPid: number | undefined;
      for (let i = 0; i < 100; i++) {
        const waiters = await db.owner.query<{ pid: number }>(
          'SELECT pid FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))',
          [blockerPid],
        );
        if (waiters.rows[0]) {
          weighingPid = waiters.rows[0].pid;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.ok(
        weighingPid,
        'mixed weighing must hold the order boundary and reach the locked stock unit',
      );
      const unpack = ship(follow(pack, 'UnpackPackage'));
      let waitsOnWeighing = false;
      for (let i = 0; i < 100; i++) {
        const waiters = await db.owner.query<{ found: boolean }>(
          "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND $1::int=ANY(pg_blocking_pids(pid))) AS found",
          [weighingPid],
        );
        if (waiters.rows[0]!.found) {
          waitsOnWeighing = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.ok(
        waitsOnWeighing,
        'unpack must contend on the order lock held by the weighing transaction',
      );
      await blocker.query('ROLLBACK');
      locked = false;
      const weight = await weighing;
      assert.equal(weight.status, 200, await weight.clone().text());
      completed(await unpack, 'accepted');
      const saved = await db.owner.query<{ kg: string }>(
        'SELECT measured_kg::text AS kg FROM sales.final_weighing WHERE order_id=$1',
        [draft.target.id],
      );
      assert.deepEqual(
        saved.rows.map((row) => row.kg),
        ['108'],
      );
      assert.deepEqual(await mesFacts(db, orderId), facts);
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
        ledger,
      );
      assert.equal(
        (await list()).some(
          (row) => row.orderNumber === number && row.readinessBinding === ready.readinessBinding,
        ),
        false,
        'unpacking after accepted weighing invalidates the old physical-readiness binding',
      );
    } finally {
      if (locked) await blocker.query('ROLLBACK');
      blocker.release();
      await h.close();
    }
  }));
