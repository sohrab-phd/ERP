import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesFacts } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('declared cross-operation finalized WIP contributes exactly once to final weighing', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      for (const [station, username] of [
        ['PUNCH', 'sales.mes-punch'],
        ['GUILLOTINE_1M', 'sales.mes-guillotine'],
      ] as const) {
        const account = await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [installation, username],
        );
        assert.equal(account.rowCount, 1);
        completed(
          await h.run(
            productionCommand('SetStationResponsibility', randomUUID(), {
              station,
              operatorAccountId: account.rows[0]!.account_id,
              expectedAssignmentId: null,
            }),
          ),
          'accepted',
        );
      }
      const demand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '110' });
      const orderId = randomUUID(),
        first = randomUUID(),
        last = randomUUID(),
        allocation = randomUUID();
      const source = await h.legacy('110', 'UAT17-WIP-' + randomUUID());
      const destination = randomUUID();
      const run = async (command: string, target: string, payload: JsonObject = {}) =>
        completed(await h.run(productionCommand(command, target, payload)), 'accepted');
      await run('DraftProductionOrder', orderId, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
      });
      await run('PlanProductionOrder', orderId, {
        expectedRouteVersion: 0,
        route: [
          { id: first, station: 'PUNCH' },
          { id: last, station: 'GUILLOTINE_1M' },
        ],
      });
      await run('AllocateProductionMaterial', allocation, {
        productionOrderId: orderId,
        unitId: source.unitId,
        kg: '110',
      });
      await run('SetStationInstruction', first, {
        expectedRevision: 0,
        instruction: {
          description: 'Produce measured intermediate',
          mode: 'TRANSFORM',
          input: { kind: 'ISSUED', unitIds: [source.unitId] },
          maxInputKg: '110',
          output: {
            kind: 'SHEET',
            description: 'Measured intermediate sheet',
            locationId: destination,
          },
        },
      });
      await run('SetStationInstruction', last, {
        expectedRevision: 0,
        instruction: {
          description: 'Finish intermediate without changing weight',
          mode: 'PROCESS',
          input: { kind: 'PREDECESSOR' },
          output: { kind: 'SHEET', description: 'Finished sheet', locationId: destination },
        },
      });
      await run('ReleaseProductionOrder', orderId, { expectedRouteVersion: 1 });
      await run('IssueAllocatedMaterial', allocation, {
        expectedUnitId: source.unitId,
        expectedPhysicalKg: '110',
      });
      const firstOperator = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      const lastOperator = await h.app.identity.context(
        h.people.tokens.get('mes-guillotine')!,
        'ACT-OP',
        h.people.customerId,
      );
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', first, { revision: 1 }),
          firstOperator,
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', first, {
            revision: 1,
            inputs: [{ unitId: source.unitId, kg: '110' }],
            output: { kg: '110' },
          }),
          firstOperator,
        ),
        'accepted',
      );
      await run('DispatchStationTask', first, { nextOperationId: last, expectedRouteVersion: 1 });
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', last, { revision: 1 }),
          lastOperator,
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', last, { revision: 1 }),
          lastOperator,
        ),
        'accepted',
      );
      await run('CompleteProductionOrder', orderId);
      const facts = await mesFacts(db, orderId);
      const output = facts.find((fact) => fact.kind === 'OUTPUT');
      const finalized = facts.find((fact) => fact.kind === 'FINALIZED');
      assert.equal(output?.operationId, first);
      assert.equal(output?.data.disposition, 'WIP');
      assert.equal(output?.data.kg, '110');
      assert.equal(finalized?.operationId, last);
      assert.equal(finalized?.data.unitId, output?.data.unitId);
      const manager = h.client();
      await manager.login();
      const preview = await manager.call(
        '/production/v1/fulfillment/preview',
        { salesOrderId: demand.orderId },
        h.people.customerId,
      );
      const body = (await preview.json()) as {
        data: {
          lines: {
            itemId: string;
            eligible: boolean;
            evidenceBinding?: string;
            orders: { finalOutputKg?: string }[];
          }[];
        };
      };
      assert.equal(preview.status, 200, JSON.stringify(body));
      const line = body.data.lines.find((entry) => entry.itemId === demand.itemId);
      assert.ok(line?.eligible && line.evidenceBinding);
      assert.equal(line.orders[0]?.finalOutputKg, '110');
      await run('DeclareProductionFulfillment', demand.orderId, {
        lines: [{ itemId: demand.itemId, evidenceBinding: line.evidenceBinding }],
      });
      const number = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [demand.orderId],
        )
      ).rows[0]!.order_number;
      const list = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
      assert.equal(list.status, 200);
      const rows = (
        (await list.json()) as {
          data: {
            orders: { orderNumber: string; referenceKg?: string; readinessBinding: string }[];
          };
        }
      ).data.orders;
      const ready = rows.find((entry) => entry.orderNumber === number);
      assert.ok(ready);
      assert.equal(ready.referenceKg, '110');
      const ledger = (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id'))
        .rows;
      const command = {
        command: 'RecordFinalWeight',
        contract_version: 1,
        idempotency_key: randomUUID(),
        target: { kind: 'sales-order-number', id: number },
        payload: { measuredKg: '108', readinessBinding: ready.readinessBinding },
        preconditions: {},
      };
      const recorded = await h.wh.call('/weighing/v1/commands', command, {
        'x-erp-role': 'ACT-WH',
      });
      assert.equal(recorded.status, 200, await recorded.clone().text());
      const result = await db.owner.query<{ snapshot: { discrepancyKg: string } }>(
        'SELECT snapshot FROM sales.final_weighing WHERE order_id=$1',
        [demand.orderId],
      );
      assert.equal(result.rows[0]?.snapshot.discrepancyKg, '-2');
      assert.deepEqual(await mesFacts(db, orderId), facts);
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
        ledger,
      );
    } finally {
      await h.close();
    }
  }));
