import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { withDatabase } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningObject,
  planningResponse,
  planningRows,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { salesCommand, follow } from '../support/sales-harness.js';

void test('business references persist; initial rejection is replayable, Sales-visible and stops production', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const demands = await Promise.all(Array.from({ length: 4 }, () => h.demand()));
      const numbers = await db.runtime.query<{ order_number: string }>(
        `SELECT order_number FROM sales.sales_order`,
      );
      assert.equal(new Set(numbers.rows.map((r) => r.order_number)).size, 4);
      assert.ok(numbers.rows.every((r) => /^SO-[0-9]{8,20}$/u.test(r.order_number)));
      const orderId = demands[0]!.orderId;
      const before = await db.runtime.query<{ order_number: string; binding: string }>(
        `SELECT order_number,binding FROM sales.sales_order WHERE order_id=$1`,
        [orderId],
      );
      const plan = h.client(),
        sale = h.client('sales.first');
      await plan.login();
      await sale.login();
      const call = (command: object) =>
        plan.call('/production/v1/commands', command, h.people.customerId);
      const reject = {
        ...salesCommand(h.people.customerId),
        command: 'RejectPlanningOrder',
        target: { kind: 'sales-order', id: orderId },
        payload: { reason: 'Initial Planning rejection' },
      };
      assert.equal(
        (await call({ ...reject, idempotency_key: randomUUID(), payload: { reason: '   ' } }))
          .status,
        422,
      );
      assert.equal(
        (await sale.call('/sales/v1/commands', reject, h.people.customerId)).status,
        400,
      );
      const foreign = h.client('sales.plan-foreign');
      await foreign.login();
      assert.equal(
        (await foreign.call('/production/v1/commands', reject, h.people.customerId)).status,
        403,
      );
      assert.equal(
        (await sale.call('/production/v1/commands', reject, h.people.customerId)).status,
        403,
      );
      const operator = await h.people.person('initial-review-operator', 'ACT-OP');
      assert.equal((await h.run(reject, operator)).status, 'admission-denied');
      const response = await call(reject);
      const result = planningObject(await response.json());
      assert.equal(response.status, 200, JSON.stringify(result));
      assert.equal(planningObject(result.result).outcome, 'accepted');
      assert.equal(planningObject(await (await call(reject)).json()).replayed, true);
      assert.equal(
        (await call({ ...reject, payload: { reason: 'Different decision' } })).status,
        409,
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM kernel.audit_event WHERE command='RejectPlanningOrder' AND idempotency_key=$1 AND event_kind='AUD-CMD-ACCEPTED'`,
            [reject.idempotency_key],
          )
        ).rows[0]!.n,
        1,
      );

      const sales = await planningResponse(
        await sale.call('/sales/v1/orders/detail', { orderId }, h.people.customerId),
      );
      assert.equal(planningObject(sales.planningRejection).reason, reject.payload.reason);
      assert.equal(sales.orderNumber, before.rows[0]!.order_number);
      assert.deepEqual(
        (
          await db.runtime.query(
            `SELECT order_number,binding FROM sales.sales_order WHERE order_id=$1`,
            [orderId],
          )
        ).rows,
        before.rows,
      );
      const draft = productionCommand('DraftProductionOrder', randomUUID(), {
        salesOrderId: orderId,
        itemId: demands[0]!.itemId,
      });
      assert.equal((await call(draft)).status, 422);
      const incoming = await planningResponse(
        await plan.call('/production/v1/demand/query', {}, h.people.customerId),
      );
      assert.ok(!planningRows(incoming.items).some((r) => r.orderId === orderId));
      const history = await planningResponse(
        await plan.call(
          '/production/v1/demand/query',
          { filters: { history: true } },
          h.people.customerId,
        ),
      );
      assert.ok(planningRows(history.items).some((r) => r.orderId === orderId));
      await assert.rejects(
        db.runtime.query(`UPDATE sales.sales_order SET business_number=DEFAULT WHERE order_id=$1`, [
          orderId,
        ]),
        /Immutable/,
      );
      await assert.rejects(
        db.runtime.query(
          `UPDATE sales.sales_order SET planning_rejection_reason='changed' WHERE order_id=$1`,
          [orderId],
        ),
        /Immutable/,
      );
      assert.equal(
        (
          await db.runtime.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM production.production_order WHERE sales_order_id=$1`,
            [orderId],
          )
        ).rows[0]!.n,
        0,
      );
    } finally {
      await h.close();
    }
  }));

void test('initial rejection protects existing production and serializes against concurrent draft', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const plan = h.client();
      await plan.login();
      const call = (command: object) =>
        plan.call('/production/v1/commands', command, h.people.customerId);
      const rejection = (id: string) => ({
        ...salesCommand(h.people.customerId),
        command: 'RejectPlanningOrder',
        target: { kind: 'sales-order', id },
        payload: { reason: 'Initial review rejection' },
      });
      const prepared = await h.prepare({ release: false, allocation: false });
      assert.equal((await call(rejection(prepared.salesOrderId))).status, 422);
      const released = await h.prepare({ allocation: false });
      assert.equal((await call(rejection(released.salesOrderId))).status, 422);
      const d = await h.demand();
      const draft = productionCommand('DraftProductionOrder', randomUUID(), {
        salesOrderId: d.orderId,
        itemId: d.itemId,
      });
      const results = await Promise.all([call(draft), call(rejection(d.orderId))]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 422]);
      const row = await db.runtime.query<{ rejected: boolean; productions: number }>(
        `SELECT o.planning_rejected_at IS NOT NULL AS rejected,(SELECT count(*)::int FROM production.production_order p WHERE p.sales_order_id=o.order_id) AS productions FROM sales.sales_order o WHERE o.order_id=$1`,
        [d.orderId],
      );
      assert.equal(row.rows[0]!.rejected, row.rows[0]!.productions === 0);
    } finally {
      await h.close();
    }
  }));

void test('technical referral enters unified queue without conferring production authorization', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first'),
        plan = h.client();
      await sale.login();
      await plan.login();
      const draft = salesCommand(h.people.customerId);
      assert.equal((await sale.call('/sales/v1/commands', draft, h.people.customerId)).status, 200);
      assert.equal(
        (
          await sale.call(
            '/sales/v1/commands',
            follow(draft, 'ReferSalesOrder', {
              category: 'TECHNICAL',
              reason: 'Check manufacturing feasibility',
            }),
            h.people.customerId,
          )
        ).status,
        200,
      );
      const incoming = await planningResponse(
        await plan.call('/production/v1/demand/query', {}, h.people.customerId),
      );
      const rows = planningRows(incoming.items).filter((r) => r.orderId === draft.target.id);
      assert.equal(rows.length, 1);
      assert.equal(rows[0]!.productionAuthorized, false);
      const detail = await planningResponse(
        await plan.call(
          '/production/v1/demand/detail',
          { orderId: draft.target.id },
          h.people.customerId,
        ),
      );
      assert.equal(planningObject(detail.review).reason, 'Check manufacturing feasibility');
      const prod = productionCommand('DraftProductionOrder', randomUUID(), {
        salesOrderId: draft.target.id,
        itemId: String(planningObject((draft.payload.items as unknown[])[0]).id),
      });
      assert.equal(
        (await plan.call('/production/v1/commands', prod, h.people.customerId)).status,
        422,
      );
      assert.equal(
        (
          await plan.call(
            '/production/v1/commands',
            follow(draft, 'RejectPlanningOrder', { reason: 'Specifications need revision' }),
            h.people.customerId,
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await sale.call(
            '/sales/v1/commands',
            follow(draft, 'SubmitSalesOrder'),
            h.people.customerId,
          )
        ).status,
        422,
      );
    } finally {
      await h.close();
    }
  }));

void test('additive business-number migration backfills historical confirmed orders without changing traceability', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      await h.demand();
      await h.prepare({ allocation: false });
      const sale = h.client('sales.first');
      await sale.login();
      for (const state of ['DRAFT', 'SUBMITTED', 'DECLINED']) {
        const draft = salesCommand(h.people.customerId);
        assert.equal(
          (await sale.call('/sales/v1/commands', draft, h.people.customerId)).status,
          200,
        );
        if (state !== 'DRAFT')
          assert.equal(
            (
              await sale.call(
                '/sales/v1/commands',
                follow(
                  draft,
                  state === 'SUBMITTED' ? 'SubmitSalesOrder' : 'DeclineSalesOrder',
                  state === 'DECLINED' ? { reason: 'Historical commercial decline' } : {},
                ),
                h.people.customerId,
              )
            ).status,
            200,
          );
      }
      const prior = (
        await db.owner.query(
          `SELECT order_id,binding,state,confirmed_at,confirmed_assessment_id FROM sales.sales_order ORDER BY order_id`,
        )
      ).rows;
      assert.deepEqual(prior.map((r) => String((r as { state: string }).state)).sort(), [
        'CONFIRMED',
        'DECLINED',
        'DRAFT',
        'IN_PRODUCTION',
        'SUBMITTED',
      ]);
      const migration = await readFile(
        resolve('database/migrations/0027_sales_business_references.sql'),
        'utf8',
      );
      const oldSource = await readFile(
        resolve('database/migrations/0023_sales_order_decisions.sql'),
        'utf8',
      );
      const client = await db.owner.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `ALTER TABLE sales.sales_order DROP COLUMN order_number,DROP COLUMN business_number,DROP COLUMN planning_rejection_reason,DROP COLUMN planning_rejected_at`,
        );
        await client.query(
          oldSource.slice(oldSource.indexOf('CREATE OR REPLACE FUNCTION sales.order_transition()')),
        );
        await client.query(migration);
        assert.deepEqual(
          (
            await client.query(
              `SELECT order_id,binding,state,confirmed_at,confirmed_assessment_id FROM sales.sales_order ORDER BY order_id`,
            )
          ).rows,
          prior,
        );
        const numbered = (
          await client.query<{ order_number: string }>(`SELECT order_number FROM sales.sales_order`)
        ).rows;
        assert.equal(new Set(numbered.map((r) => r.order_number)).size, prior.length);
        assert.ok(numbered.every((r) => /^SO-[0-9]{8,20}$/u.test(r.order_number)));
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    } finally {
      await h.close();
    }
  }));
