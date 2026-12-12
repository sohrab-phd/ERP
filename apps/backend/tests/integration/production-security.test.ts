import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { BusinessRejection, isJsonObject, type ExecutionContext } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import { completed, installation } from '../support/receipt-harness.js';
import { balance } from '../support/reservation-harness.js';
import { salesCommand, follow } from '../support/sales-harness.js';
import { productionCommand, productionCounts } from '../support/production-harness.js';
import { productionMesRegressionApp } from '../support/production-mes-regression-harness.js';
const actorDenied = (error: unknown) =>
  error instanceof BusinessRejection && error.rejection.family === 'GUARD_ACTOR';

void test('Production rejects copied or caller-fabricated contexts before command/query/replay disclosure', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const p = await h.prepare(),
        c = h.confirm(p.ops[0]!, p.source),
        before = await productionCounts(db);
      for (const actor of [
        Object.freeze({ ...h.operator }),
        Object.freeze({
          ...h.operator,
          principal: Object.freeze({ ...h.operator.principal, subject: randomUUID() }),
        }),
        Object.freeze({ ...h.foreign, customerScope: h.people.customerId }),
      ] as ExecutionContext[]) {
        assert.equal((await h.run(c, actor)).status, 'admission-denied');
        await assert.rejects(
          h.app.productionQuery('GetProductionOrder', p.orderId, actor),
          actorDenied,
        );
      }
      assert.deepEqual(await productionCounts(db), { ...before, audits: before.audits + 3 });
      assert.deepEqual(await balance(db, p.source), { on_hand: '110', reserved: '0' });
      completed(await h.run(c), 'accepted');
      const accepted = await productionCounts(db);
      assert.equal((await h.run(c, Object.freeze({ ...h.operator }))).status, 'admission-denied');
      assert.deepEqual(await productionCounts(db), { ...accepted, audits: accepted.audits + 1 });
    } finally {
      await h.app.stop();
    }
  }));

void test('current individual cannot directly post IPS effects or start MAKE outside the private owner release/completion admission', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const p = await h.prepare(),
        before = await productionCounts(db);
      const tx = await db.transactions.begin();
      try {
        await assert.rejects(
          h.app.inventory.post(
            {
              actor: h.operator,
              request: h.complete(p.ops[0]!, p.source).input,
              transaction: tx.context,
            },
            [
              {
                type: 'STOCK_OUT',
                unitId: p.source,
                kg: '110',
                nextState: 'CONSUMED',
                source: { factId: randomUUID(), effectId: randomUUID() },
              },
            ],
          ),
          actorDenied,
        );
      } finally {
        await tx.rollback();
        await tx.release();
      }
      assert.deepEqual(await productionCounts(db), before);
      assert.deepEqual(await balance(db, p.source), { on_hand: '110', reserved: '0' });
      const demand = await h.demand(),
        orderId = randomUUID(),
        release = productionCommand('ReleaseProductionOrder', orderId);
      const salesTx = await db.transactions.begin();
      try {
        await assert.rejects(
          h.app.sales.startMake(
            { actor: h.planner, request: release, transaction: salesTx.context },
            demand.salesOrderId,
            orderId,
            demand.itemId,
          ),
          actorDenied,
        );
      } finally {
        await salesTx.rollback();
        await salesTx.release();
      }
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM sales.sales_order WHERE order_id=$1',
            [demand.salesOrderId],
          )
        ).rows[0]?.state,
        'CONFIRMED',
      );
      assert.equal(
        (
          await db.owner.query('SELECT 1 FROM sales.make_reference WHERE production_order_id=$1', [
            orderId,
          ])
        ).rowCount,
        0,
      );
    } finally {
      await h.app.stop();
    }
  }));

void test('mismatched customer context cannot read Production resources, change operations, or disclose accepted outcomes by replay', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const p = await h.prepare(),
        c = h.confirm(p.ops[0]!, p.source),
        before = await productionCounts(db);
      for (const [kind, id] of [
        ['GetProductionOrder', p.orderId],
        ['GetOperation', p.ops[0]!],
        ['GetAllocation', p.allocationId],
      ] as const)
        await assert.rejects(h.app.productionQuery(kind, id, h.foreign), actorDenied);
      assert.equal(
        (await h.run({ ...c, idempotency_key: randomUUID() }, h.foreign)).status,
        'admission-denied',
      );
      assert.equal((await productionCounts(db)).facts, before.facts);
      assert.equal((await productionCounts(db)).ledger, before.ledger);
      completed(await h.run(c), 'accepted');
      const accepted = await productionCounts(db);
      assert.equal((await h.run(c, h.foreign)).status, 'admission-denied');
      assert.equal((await h.run(c, h.other)).status, 'conflict');
      assert.deepEqual(await productionCounts(db), { ...accepted, audits: accepted.audits + 2 });
    } finally {
      await h.app.stop();
    }
  }));

void test('station withdrawal prevents result and replay at that station while another assigned station remains usable', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const first = await h.prepare({ handoff: true });
      const accepted = h.confirm(first.ops[0]!, first.source, '110', '100', '10');
      completed(await h.run(accepted, h.operator), 'accepted');
      const next = await h.prepare();
      const refused = h.confirm(next.ops[0]!, next.source, '110', '100', '10');
      await h.revokeStation(h.operator);
      const before = await productionCounts(db);
      assert.equal((await h.run(accepted, h.operator)).status, 'admission-denied');
      assert.equal((await h.run(refused, h.operator)).status, 'admission-denied');
      assert.deepEqual(await productionCounts(db), { ...before, audits: before.audits + 2 });
      assert.deepEqual(await balance(db, next.source), { on_hand: '110', reserved: '0' });
      completed(await h.run(h.confirm(first.ops[1]!), h.operator), 'accepted');
      completed(await h.run(refused, h.other), 'accepted');
    } finally {
      await h.app.stop();
    }
  }));

void test('Production HTTP uses current staff role with exact resource customer context and rejects IDOR, browser origin, role claims and unsafe payloads', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const p = await h.prepare(),
        c = h.confirm(p.ops[0]!, p.source),
        before = await productionCounts(db);
      await h.app.start();
      const address = h.app.server.address();
      assert.ok(address && typeof address !== 'string');
      const base = 'http://127.0.0.1:' + address.port;
      const headers = {
        authorization: 'Bearer ' + h.people.tokens.get('operator')!,
        'x-customer-id': h.people.customerId,
      };
      const call = (path: string, body?: unknown, extra: Record<string, string> = {}) =>
        fetch(base + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            ...headers,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            ...extra,
          },
          ...(body === undefined
            ? {}
            : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
        });
      assert.equal((await call('/production/orders/' + p.orderId)).status, 403);
      const read = await call('/production/orders/' + p.orderId, undefined, {
        authorization: 'Bearer ' + h.people.tokens.get('plan')!,
      });
      assert.equal(read.status, 200);
      const readBody = (await read.json()) as { data: Record<string, unknown> };
      assert.ok(!('orderBinding' in readBody.data));
      assert.equal(read.headers.get('cache-control'), 'no-store');
      assert.equal(read.headers.get('x-content-type-options'), 'nosniff');
      const foreign = {
        authorization: 'Bearer ' + h.people.tokens.get('foreign-op')!,
        'x-customer-id': h.people.otherCustomerId,
      };
      assert.equal((await call('/production/orders/' + p.orderId, undefined, foreign)).status, 403);
      await h.people.person('foreign-plan', 'ACT-PLAN', h.people.otherCustomerId);
      await db.owner.query(
        `INSERT INTO identity.role_grant
          (installation_id,account_id,authority_scope_id,actor_role,customer_scope)
         SELECT installation_id,account_id,installation_id,'ACT-PLAN',''
         FROM identity.account WHERE installation_id=$1 AND username='sales.foreign-plan'`,
        [installation],
      );
      assert.equal(
        (
          await call('/production/orders/' + p.orderId, undefined, {
            ...foreign,
            authorization: 'Bearer ' + h.people.tokens.get('foreign-plan')!,
          })
        ).status,
        404,
      );
      const legacyDenied = await call(
        '/production/commands',
        h.complete(p.ops[0]!, p.source).input,
      );
      assert.equal(legacyDenied.status, 422);
      const legacyOutcome = (await legacyDenied.json()) as {
        result: { outcome: string; family: string };
      };
      assert.equal(legacyOutcome.result.outcome, 'rejected');
      assert.equal(legacyOutcome.result.family, 'GUARD_ACTOR');
      assert.equal(
        (await call('/production/commands', { ...c, idempotency_key: randomUUID() }, foreign))
          .status,
        403,
      );
      assert.equal(
        (await call('/production/commands', c, { origin: 'https://untrusted.invalid' })).status,
        403,
      );
      assert.equal(
        (await call('/production/commands', c, { 'x-erp-role': 'ACT-PLAN' })).status,
        403,
      );
      assert.equal(
        (await call('/production/commands', c, { authorization: 'Bearer invalid' })).status,
        401,
      );
      assert.equal((await call('/production/commands', 'x'.repeat(4097))).status, 400);
      assert.equal(
        (
          await call('/production/commands', {
            ...c,
            payload: { ...c.payload, managerApproved: true },
          })
        ).status,
        400,
      );
      const duplicate = JSON.stringify(c).replace('"inputs":', '"inputs":[],"inputs":');
      assert.equal((await call('/production/commands', duplicate)).status, 400);
      assert.equal((await productionCounts(db)).facts, before.facts);
      assert.equal((await productionCounts(db)).ledger, before.ledger);
      assert.equal((await call('/production/commands', c)).status, 200);
      const replay = await call('/production/commands', c);
      assert.equal(replay.status, 200);
      assert.equal(((await replay.json()) as { replayed: boolean }).replayed, true);
    } finally {
      await h.app.stop();
    }
  }));

void test('public Production order results, queries and replay omit internal Sales binding and unrelated line descriptions', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const itemId = randomUUID(),
        secret = 'Unrelated commercial line must stay within Sales';
      const draft = salesCommand(h.people.customerId);
      const sales = {
        ...draft,
        payload: {
          ...draft.payload,
          items: [
            {
              id: itemId,
              type: 'SHEET',
              description: 'Factory selected line',
              demandedKg: '110',
              allowPartialShipment: true,
            },
            {
              id: randomUUID(),
              type: 'COIL',
              description: secret,
              demandedKg: '7',
              allowPartialShipment: false,
            },
          ],
        },
      };
      completed(await h.salesRun(sales), 'accepted');
      completed(await h.salesRun(follow(sales, 'SubmitSalesOrder')), 'accepted');
      const assessment = {
        ...follow(sales, 'DraftFulfillmentAssessment', { orderId: sales.target.id }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      completed(await h.salesRun(assessment), 'accepted');
      completed(await h.salesRun(follow(assessment, 'RecordFulfillmentMake')), 'accepted');
      completed(
        await h.salesRun(
          follow(sales, 'ConfirmSalesOrder', { assessmentId: assessment.target.id }),
        ),
        'accepted',
      );
      const orderId = randomUUID(),
        input = productionCommand('DraftProductionOrder', orderId, {
          salesOrderId: sales.target.id,
          itemId,
        });
      const accepted = completed(await h.run(input), 'accepted');
      assert.ok(accepted.result.data && isJsonObject(accepted.result.data));
      assert.ok(!('orderBinding' in accepted.result.data));
      assert.ok(!JSON.stringify(accepted.result).includes(secret));
      const stored = (
        await db.owner.query<{ binding: string }>(
          "SELECT record->>'orderBinding' AS binding FROM production.production_order WHERE order_id=$1",
          [orderId],
        )
      ).rows[0];
      assert.ok(stored?.binding.includes(secret));
      await assert.rejects(
        h.app.productionQuery('GetProductionOrder', orderId, h.operator),
        actorDenied,
      );
      const query = await h.app.productionQuery('GetProductionOrder', orderId, h.planner);
      assert.ok(query);
      assert.ok(!('orderBinding' in query));
      assert.ok(!JSON.stringify(query).includes(secret));
      const replay = completed(await h.run(input), 'accepted');
      assert.equal(replay.replayed, true);
      assert.deepEqual(replay.result, accepted.result);
    } finally {
      await h.app.stop();
    }
  }));
