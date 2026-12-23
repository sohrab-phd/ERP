import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningObject,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { installation } from '../support/receipt-harness.js';
import type { TransactionContext } from '@navard/shared-kernel';
import {
  PostgresTransactions,
  transactionClient,
} from '../../src/infrastructure/postgresql/transaction.js';
import { PostgresProductionReadStore } from '../../src/infrastructure/postgresql/production-read-store.js';
import { readBarrier } from '../support/inventory-discovery-harness.js';

void test('Planning browser denies role/org/customer/CSRF spoofing and invalid DTOs without disclosing foreign objects', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client();
      await client.login();
      const own = await h.prepare(),
        foreign = await h.prepare({ foreign: true });
      for (const username of ['sales.first', 'sales.operator']) {
        const c = h.client(username);
        await c.login();
        assert.equal((await c.call('/production/v1/customers/query', {})).status, 403, username);
      }
      const orgPlanner = h.client('sales.plan-org');
      await orgPlanner.login();
      assert.equal((await orgPlanner.call('/production/v1/customers/query', {})).status, 200);
      for (const [suffix, input, customer, headers, status] of [
        ['orders/query', {}, undefined, {}, 403],
        ['orders/detail', { productionOrderId: own.orderId }, undefined, {}, 403],
        [
          'materials/query',
          { productionOrderId: own.orderId, filters: { unitIds: [randomUUID()] } },
          undefined,
          {},
          403,
        ],
        ['demand/query', {}, undefined, { 'x-erp-role': 'ACT-PLAN' }, 403],
        ['demand/query', {}, undefined, { 'x-customer-id': '*' }, 403],
        ['orders/detail', { productionOrderId: own.orderId }, h.people.otherCustomerId, {}, 404],
        ['orders/detail', { productionOrderId: foreign.orderId }, h.people.customerId, {}, 404],
        ['orders/detail', { productionOrderId: randomUUID() }, h.people.customerId, {}, 404],
        ['orders/query', {}, h.people.customerId, { 'x-erp-role': 'ACT-PLAN' }, 403],
        ['orders/query', {}, h.people.customerId, { 'x-erp-csrf': 'bad' }, 403],
        ['orders/query', { limit: 999 }, h.people.customerId, {}, 400],
        [
          'orders/query',
          { filters: { state: 'DRAFT', sql: 'OR 1=1' } },
          h.people.customerId,
          {},
          400,
        ],
        ['orders/query', '{"limit":10,"limit":25}', h.people.customerId, {}, 400],
        [
          'commands',
          productionCommand('StartProductionOperation', own.ops[0]!),
          h.people.customerId,
          {},
          400,
        ],
      ] as const) {
        const response = await client.call('/production/v1/' + suffix, input, customer, headers);
        assert.equal(response.status, status, suffix);
        assert.ok(!JSON.stringify(await response.json()).includes('orderBinding'));
      }
      const bearer = await fetch(h.origin + '/production/commands', {
        method: 'POST',
        headers: {
          origin: h.origin,
          authorization: 'Bearer ' + h.people.tokens.get('plan')!,
          'x-customer-id': h.people.customerId,
          'content-type': 'application/json',
        },
        body: JSON.stringify(own.release),
      });
      assert.equal(bearer.status, 403);
      const forged = { ...h.planner, principal: { ...h.planner.principal } };
      assert.equal(await h.app.identity.isCurrent(forged), false);
    } finally {
      await h.close();
    }
  }));

for (const branch of ['success', 'private-not-found'] as const) {
  void test(`PLAN revocation after the ${branch} RR snapshot is actually released overrides every private response`, async () =>
    withDatabase(async (db) => {
      const h = await productionPlanningHarness(db),
        barrier = readBarrier();
      // Test instrumentation observes the real owner SQL and actual transaction
      // release; it changes no query result, authorization result or DB behavior.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const originalOrder = PostgresProductionReadStore.prototype.order;
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const originalBegin = PostgresTransactions.prototype.begin;
      let targetSnapshot: TransactionContext | undefined;
      let pending: Promise<Response> | undefined;
      try {
        const client = h.client(),
          self = await client.login(),
          own = await h.prepare();
        const id = branch === 'success' ? own.orderId : randomUUID();
        PostgresProductionReadStore.prototype.order = async function (...args) {
          const actual = await originalOrder.apply(this, args);
          if (args[1] === id) {
            targetSnapshot = args[0].transaction;
            assert.equal(actual === undefined, branch === 'private-not-found');
          }
          return actual;
        };
        PostgresTransactions.prototype.begin = async function (...args) {
          const actual = await originalBegin.apply(this, args);
          if (args[0] !== 'read-snapshot') return actual;
          return {
            ...actual,
            async release(discard?: boolean) {
              await actual.release(discard);
              if (actual.context === targetSnapshot) {
                assert.throws(
                  () => transactionClient(actual.context),
                  'the data snapshot must already be released',
                );
                await barrier.enter();
              }
            },
          };
        };
        pending = client.call(
          '/production/v1/orders/detail',
          { productionOrderId: id },
          h.people.customerId,
        );
        await barrier.ready;
        await db.owner.query(
          "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-PLAN' AND customer_scope=$3",
          [installation, self.accountId, h.people.customerId],
        );
        barrier.release();
        const response = await pending;
        assert.equal(response.status, 403);
        assert.deepEqual(await response.json(), { error: 'forbidden' });
      } finally {
        barrier.release();
        await Promise.allSettled(pending ? [pending] : []);
        PostgresProductionReadStore.prototype.order = originalOrder;
        PostgresTransactions.prototype.begin = originalBegin;
        await h.close();
      }
    }));
}

void test('current grant revocation and idle expiry prevent read and durable replay disclosures', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const c = h.client();
      await c.login();
      const p = await h.prepare();
      assert.equal(
        (await c.call('/production/v1/commands', p.issue, h.people.customerId)).status,
        200,
      );
      await db.owner.query(
        "DELETE FROM identity.role_grant WHERE installation_id=$1 AND actor_role='ACT-PLAN' AND account_id IN(SELECT account_id FROM identity.account WHERE username='sales.plan')",
        [installation],
      );
      for (const suffix of ['orders/detail', 'commands']) {
        const r = await c.call(
          '/production/v1/' + suffix,
          suffix === 'commands' ? p.issue : { productionOrderId: p.orderId },
          h.people.customerId,
        );
        assert.equal(r.status, 403);
        const body = planningObject(await r.json());
        assert.equal(body.data, undefined);
      }
      await db.owner.query(
        "UPDATE identity.session SET created_at=clock_timestamp()-interval '32 minutes',last_seen_at=clock_timestamp()-interval '31 minutes' WHERE account_id IN(SELECT account_id FROM identity.account WHERE username='sales.plan')",
      );
      assert.equal((await c.call('/production/v1/customers/query', {})).status, 401);
    } finally {
      await h.close();
    }
  }));
