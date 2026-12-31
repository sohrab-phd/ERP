import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { mesFacts, mesBrowserHarness } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import { salesCommand, follow } from '../support/sales-harness.js';
import { shippingCommand } from '../support/shipping-harness.js';
import { uat17Production } from '../support/uat17-fixture.js';

type Preview = {
  data: {
    lines: {
      itemId: string;
      eligible: boolean;
      evidenceBinding?: string;
      orders: {
        finalOutputKg?: string;
        materialResolved: boolean;
        completedOperations: number;
        operationCount: number;
      }[];
    }[];
  };
};
async function preview(h: Awaited<ReturnType<typeof uat17Production>>['h'], orderId: string) {
  const client = h.client();
  await client.login();
  const response = await client.call(
    '/production/v1/fulfillment/preview',
    { salesOrderId: orderId },
    h.people.customerId,
  );
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()) as Preview;
}

void test('manager-declared production retains measured facts and accepts independently measured final values', async () =>
  withDatabase(async (db) => {
    const { h, f } = await uat17Production(db);
    try {
      const beforeFacts = await mesFacts(db, f.orderId);
      const beforeLedger = (
        await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')
      ).rows;
      const first = await preview(h, f.demand.orderId);
      assert.equal(first.data.lines[0]?.eligible, true);
      const item = first.data.lines[0];
      assert.ok(item.evidenceBinding);
      assert.equal(item.orders[0]?.finalOutputKg, '990');
      assert.equal(item.orders[0]?.materialResolved, true);
      assert.equal(item.orders[0]?.completedOperations, item.orders[0]?.operationCount);
      const declaration = productionCommand('DeclareProductionFulfillment', f.demand.orderId, {
        lines: [{ itemId: item.itemId, evidenceBinding: item.evidenceBinding }],
      });
      const wrongActor = await h.run(declaration, h.actor);
      assert.equal(wrongActor.status, 'admission-denied');
      const accepted = completed(await h.run(declaration), 'accepted');
      const replay = completed(await h.run(declaration), 'accepted');
      assert.equal(replay.replayed, true);
      assert.deepEqual(replay.result, accepted.result);
      const declarationFact = (
        await db.owner.query<{ issuer: string; subject: string; declared_at: Date }>(
          'SELECT issuer,subject,declared_at FROM production.fulfillment_declaration WHERE sales_order_id=$1 AND item_id=$2',
          [f.demand.orderId, f.demand.itemId],
        )
      ).rows[0];
      assert.ok(
        declarationFact?.issuer &&
          declarationFact.subject &&
          declarationFact.declared_at instanceof Date,
      );
      const declarationAudit = await db.owner.query<{
        principal_issuer: string;
        principal_subject: string;
        actor_role: string;
      }>(
        "SELECT principal_issuer,principal_subject,actor_role FROM kernel.audit_event WHERE idempotency_key=$1 AND event_kind='AUD-CMD-ACCEPTED'",
        [declaration.idempotency_key],
      );
      assert.equal(declarationAudit.rowCount, 1);
      assert.equal(declarationAudit.rows[0]?.principal_issuer, declarationFact.issuer);
      assert.equal(declarationAudit.rows[0]?.principal_subject, declarationFact.subject);
      assert.equal(declarationAudit.rows[0]?.actor_role, 'ACT-PLAN');
      completed(
        await h.run(
          productionCommand('DraftProductionOrder', randomUUID(), {
            salesOrderId: f.demand.orderId,
            itemId: f.demand.itemId,
          }),
        ),
        'rejected',
        'GUARD_STATE',
      );
      const operator = await h.app.identity.context(
        h.people.tokens.get('mes-punch')!,
        'ACT-OP',
        h.people.customerId,
      );
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', f.operations[0]!.id, { revision: 1 }),
          operator,
        ),
        'rejected',
        'GUARD_STATE',
      );
      const afterDeclaration = await h.wh.call(
        '/weighing/v1/orders/query',
        {},
        { 'x-erp-role': 'ACT-WH' },
      );
      assert.equal(afterDeclaration.status, 200);
      const orderNumber = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [f.demand.orderId],
        )
      ).rows[0]!.order_number;
      const rows = (
        (await afterDeclaration.json()) as {
          data: {
            orders: { orderNumber: string; referenceKg?: string; readinessBinding: string }[];
          };
        }
      ).data.orders;
      const ready = rows.find((row) => row.orderNumber === orderNumber);
      assert.ok(ready, JSON.stringify(rows));
      assert.equal(ready.referenceKg, '990');
      const makeCommand = (
        key = randomUUID(),
        lineMeasurements: unknown[] = [
          { lineNumber: 1, measuredKg: '987', evidenceReference: 'LINE-SCALE' },
        ],
      ) => ({
        command: 'RecordFinalWeight',
        contract_version: 1,
        idempotency_key: key,
        target: { kind: 'sales-order-number', id: orderNumber },
        payload: { measuredKg: '988', readinessBinding: ready.readinessBinding, lineMeasurements },
        preconditions: {},
      });
      const invalid = await h.wh.call(
        '/weighing/v1/commands',
        makeCommand(randomUUID(), [
          { lineNumber: 1, measuredKg: '987' },
          { lineNumber: 1, measuredKg: '1' },
        ]),
        { 'x-erp-role': 'ACT-WH' },
      );
      assert.equal(invalid.status, 422);
      const command = makeCommand();
      const result = await h.wh.call('/weighing/v1/commands', command, { 'x-erp-role': 'ACT-WH' });
      assert.equal(result.status, 200, await result.clone().text());
      const retry = await h.wh.call('/weighing/v1/commands', command, { 'x-erp-role': 'ACT-WH' });
      assert.equal(retry.status, 200);
      assert.equal(((await retry.json()) as { replayed: boolean }).replayed, true);
      const saved = (
        await db.owner.query<{
          measured_kg: string;
          snapshot: {
            discrepancyKg: string;
            orderedDiscrepancyKg: string;
            products: {
              measuredKg?: string;
              measuredDiscrepancyKg?: string;
              evidenceReference?: string;
            }[];
          };
        }>('SELECT measured_kg::text,snapshot FROM sales.final_weighing WHERE order_id=$1', [
          f.demand.orderId,
        ])
      ).rows[0]!;
      assert.equal(saved.measured_kg, '988');
      assert.equal(saved.snapshot.discrepancyKg, '-2');
      assert.equal(saved.snapshot.orderedDiscrepancyKg, '-12');
      assert.equal(saved.snapshot.products[0]?.measuredKg, '987');
      assert.equal(saved.snapshot.products[0]?.measuredDiscrepancyKg, '-3');
      assert.equal(saved.snapshot.products[0]?.evidenceReference, 'LINE-SCALE');
      assert.deepEqual(await mesFacts(db, f.orderId), beforeFacts);
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
        beforeLedger,
      );
    } finally {
      await h.close();
    }
  }));

void test('unlinked finalization evidence prevents production fulfillment declaration', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const account = (
        await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [installation, 'sales.mes-punch'],
        )
      ).rows[0]!.account_id;
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'PUNCH',
            operatorAccountId: account,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const f = await h.released(['PUNCH'], 'UAT17-UNLINKED-' + randomUUID(), '100', '100', '1000');
      const operation = f.operations[0]!.id;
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
      // Test-owner fixture simulates a corrupt historical finalization while the real operation is active.
      await db.owner.query(
        `INSERT INTO production.source_fact(installation_id,authority_scope,customer_id,fact_id,order_id,operation_id,kind,data,issuer,subject,command_key,actor_role)
         VALUES($1,$1,$2,$3,$4,$5,'FINALIZED',$6::jsonb,'fixture','fixture',$7,'ACT-PLAN')`,
        [
          installation,
          h.people.customerId,
          randomUUID(),
          f.orderId,
          operation,
          JSON.stringify({ unitId: randomUUID() }),
          randomUUID(),
        ],
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', operation, {
            revision: 1,
            inputs: [{ unitId: f.source.unitId, kg: '100' }],
            output: { kg: '100' },
          }),
          operator,
        ),
        'accepted',
      );
      completed(await h.run(productionCommand('CompleteProductionOrder', f.orderId)), 'accepted');
      const p = (await preview(h, f.demand.orderId)).data.lines[0]!;
      assert.equal(p.eligible, false);
      const declaration = productionCommand('DeclareProductionFulfillment', f.demand.orderId, {
        lines: [{ itemId: f.demand.itemId, evidenceBinding: '0'.repeat(64) }],
      });
      completed(await h.run(declaration), 'rejected', 'GUARD_STATE');
      assert.equal(
        (
          await db.owner.query(
            'SELECT 1 FROM production.fulfillment_declaration WHERE sales_order_id=$1',
            [f.demand.orderId],
          )
        ).rowCount,
        0,
      );
    } finally {
      await h.close();
    }
  }));

void test('independent measurement records only the explicitly measured stock line', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const units = [await h.fixture.stock('11'), await h.fixture.stock('11')];
      const itemIds = [randomUUID(), randomUUID()];
      const draft = salesCommand(h.people.customerId, {
        payload: {
          customerId: h.people.customerId,
          items: itemIds.map((id, i) => ({
            id,
            type: 'COIL',
            description: `Independent line ${i + 1}`,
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
            selections: itemIds.map((itemId, i) => ({ itemId, unitIds: [units[i]!] })),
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
      for (let i = 0; i < 2; i++)
        claims.push(await h.fixture.claim(draft.target.id, itemIds[i]!, units[i]!, '11'));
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
      const response = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
      assert.equal(response.status, 200);
      const orders = (
        (await response.json()) as {
          data: { orders: { orderNumber: string; readinessBinding: string }[] };
        }
      ).data.orders;
      const ready = orders.find((order) => order.orderNumber === number);
      assert.ok(ready);
      const command = (lines: object[]) => ({
        command: 'RecordFinalWeight',
        contract_version: 1,
        idempotency_key: randomUUID(),
        target: { kind: 'sales-order-number', id: number },
        payload: {
          measuredKg: '20',
          readinessBinding: ready.readinessBinding,
          lineMeasurements: lines,
        },
        preconditions: {},
      });
      const post = (body: object) =>
        h.wh.call('/weighing/v1/commands', body, { 'x-erp-role': 'ACT-WH' });
      assert.equal(
        (
          await post(
            command([
              { lineNumber: 2, measuredKg: '8' },
              { lineNumber: 2, measuredKg: '8' },
            ]),
          )
        ).status,
        422,
      );
      assert.equal((await post(command([{ lineNumber: 3, measuredKg: '8' }]))).status, 422);
      assert.equal(
        (await post(command([{ lineNumber: 2, measuredKg: '8', evidenceReference: 'LINE-SCALE' }])))
          .status,
        200,
      );
      const saved = (
        await db.owner.query<{
          measured_kg: string;
          snapshot: {
            products: { itemId: string; measuredKg?: string; evidenceReference?: string }[];
          };
        }>('SELECT measured_kg::text,snapshot FROM sales.final_weighing WHERE order_id=$1', [
          draft.target.id,
        ])
      ).rows[0]!;
      assert.equal(saved.measured_kg, '20');
      assert.equal(saved.snapshot.products[0]?.itemId, itemIds[0]);
      assert.equal(saved.snapshot.products[0]?.measuredKg, undefined);
      assert.equal(saved.snapshot.products[1]?.itemId, itemIds[1]);
      assert.equal(saved.snapshot.products[1]?.measuredKg, '8');
      assert.equal(saved.snapshot.products[1]?.evidenceReference, 'LINE-SCALE');
    } finally {
      await h.close();
    }
  }));

void test('all related routes must complete and declaration races safely with a new production order', async () =>
  withDatabase(async (db) => {
    const { h, f } = await uat17Production(db, true);
    try {
      const draft = productionCommand('DraftProductionOrder', randomUUID(), {
        salesOrderId: f.demand.orderId,
        itemId: f.demand.itemId,
      });
      completed(await h.run(draft), 'accepted');
      const blocked = await preview(h, f.demand.orderId);
      assert.equal(blocked.data.lines[0]?.eligible, false);
      assert.equal(blocked.data.lines[0]?.orders.length, 2);
      const attempt = productionCommand('DeclareProductionFulfillment', f.demand.orderId, {
        lines: [{ itemId: f.demand.itemId, evidenceBinding: '0'.repeat(64) }],
      });
      completed(await h.run(attempt), 'rejected', 'GUARD_STATE');
    } finally {
      await h.close();
    }
  }));

void test('concurrent declaration and production draft cannot both succeed', async () =>
  withDatabase(async (db) => {
    const { h, f } = await uat17Production(db, true);
    try {
      const p = (await preview(h, f.demand.orderId)).data.lines[0]!;
      assert.ok(p.eligible && p.evidenceBinding);
      const declaration = productionCommand('DeclareProductionFulfillment', f.demand.orderId, {
        lines: [{ itemId: p.itemId, evidenceBinding: p.evidenceBinding }],
      });
      const draft = productionCommand('DraftProductionOrder', randomUUID(), {
        salesOrderId: f.demand.orderId,
        itemId: f.demand.itemId,
      });
      const results = await Promise.all([h.run(declaration), h.run(draft)]);
      assert.equal(
        results.filter((r) => r.status === 'completed' && r.result.outcome === 'accepted').length,
        1,
        JSON.stringify(results),
      );
      const rows = await db.owner.query(
        'SELECT 1 FROM production.fulfillment_declaration WHERE sales_order_id=$1',
        [f.demand.orderId],
      );
      const orders = await db.owner.query(
        'SELECT 1 FROM production.production_order WHERE sales_order_id=$1',
        [f.demand.orderId],
      );
      assert.ok(
        (rows.rowCount === 1 && orders.rowCount === 1) ||
          (rows.rowCount === 0 && orders.rowCount === 2),
      );
    } finally {
      await h.close();
    }
  }));

void test('declaration covers two separately completed Production Orders for one Sales line', async () =>
  withDatabase(async (db) => {
    const { h, f } = await uat17Production(db, true);
    try {
      const secondOrder = randomUUID(),
        operation = randomUUID(),
        allocation = randomUUID();
      const source = await h.legacy('100', 'UAT17-SECOND-' + randomUUID());
      const destination = randomUUID();
      completed(
        await h.run(
          productionCommand('DraftProductionOrder', secondOrder, {
            salesOrderId: f.demand.orderId,
            itemId: f.demand.itemId,
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('PlanProductionOrder', secondOrder, {
            expectedRouteVersion: 0,
            route: [{ id: operation, station: 'PUNCH' }],
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('AllocateProductionMaterial', allocation, {
            productionOrderId: secondOrder,
            unitId: source.unitId,
            kg: '100',
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('SetStationInstruction', operation, {
            expectedRevision: 0,
            instruction: {
              description: 'Second independent production run',
              mode: 'TRANSFORM',
              input: { kind: 'ISSUED', unitIds: [source.unitId] },
              maxInputKg: '100',
              output: {
                kind: 'SHEET',
                description: 'Second output',
                dimensionsMm: { thickness: '1', width: '500', length: '1000' },
                locationId: destination,
              },
            },
          }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ReleaseProductionOrder', secondOrder, { expectedRouteVersion: 1 }),
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('IssueAllocatedMaterial', allocation, {
            expectedUnitId: source.unitId,
            expectedPhysicalKg: '100',
          }),
        ),
        'accepted',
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
      completed(await h.run(productionCommand('CompleteProductionOrder', secondOrder)), 'accepted');
      const p = (await preview(h, f.demand.orderId)).data.lines[0]!;
      assert.equal(p.orders.length, 2);
      assert.ok(p.eligible && p.evidenceBinding);
      const command = productionCommand('DeclareProductionFulfillment', f.demand.orderId, {
        lines: [{ itemId: p.itemId, evidenceBinding: p.evidenceBinding }],
      });
      completed(await h.run(command), 'accepted');
      const record = (
        await db.owner.query<{ evidence: { orders: { orderId: string }[] } }>(
          'SELECT evidence FROM production.fulfillment_declaration WHERE sales_order_id=$1 AND item_id=$2',
          [f.demand.orderId, f.demand.itemId],
        )
      ).rows[0];
      assert.ok(record);
      assert.deepEqual(
        new Set(record.evidence.orders.map((order) => order.orderId)),
        new Set([f.orderId, secondOrder]),
      );
      const number = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [f.demand.orderId],
        )
      ).rows[0]!.order_number;
      const response = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
      assert.equal(response.status, 200);
      const orders = (
        (await response.json()) as {
          data: { orders: { orderNumber: string; referenceKg?: string }[] };
        }
      ).data.orders;
      assert.equal(orders.find((order) => order.orderNumber === number)?.referenceKg, '200');
    } finally {
      await h.close();
    }
  }));
