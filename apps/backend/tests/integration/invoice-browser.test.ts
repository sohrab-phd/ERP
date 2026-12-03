import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import {
  invoiceBrowserHarness,
  invoiceBrowserPassword,
} from '../support/invoice-browser-harness.js';
import { invoiceCommand } from '../support/invoice-evidence-harness.js';

void test('Invoice browser admits organizational SALES evidence and FIN read-only, with current authority, immutable replay and unchanged Sales/stock', async () => {
  await withDatabase(async (db) => {
    const h = await invoiceBrowserHarness(db);
    try {
      const sales = h.client('invoice.sales.only', invoiceBrowserPassword),
        fin = h.client('invoice.finance', invoiceBrowserPassword),
        scoped = h.client('sales.second');
      const own = await sales.login(),
        finSelf = await fin.login();
      await scoped.login();
      assert.equal(own.browser.hasCustomerSales, false);
      assert.ok((own.grants as { actorRole: string }[]).some((g) => g.actorRole === 'ACT-SALES'));
      assert.ok((finSelf.grants as { actorRole: string }[]).some((g) => g.actorRole === 'ACT-FIN'));
      const roster = await sales.call('/sales/v1/customers/query', { limit: 25 });
      assert.equal(roster.status, 200);
      assert.deepEqual(((await roster.json()) as { data: { items: unknown[] } }).data.items, []);
      assert.equal(
        (await sales.call('/sales/v1/orders/detail', { orderId: h.orderId }, h.people.customerId))
          .status,
        403,
      );
      const input = invoiceCommand(h.orderId, h.people.customerId),
        path = '/finance/invoice-evidence/' + input.target.id;
      const before = (await db.owner.query('SELECT * FROM sales.sales_order ORDER BY order_id'))
        .rows;
      const ledger = (
        await db.owner.query<{ n: number }>('SELECT count(*)::int AS n FROM inventory.ledger')
      ).rows[0]!.n;
      const write = (
        c: typeof sales,
        body: unknown = input,
        headers: Record<string, string> = {},
      ) =>
        c.call('/finance/invoice-evidence', body, undefined, {
          'x-erp-role': 'ACT-SALES',
          ...headers,
        });
      const read = (c: typeof sales, role = 'ACT-SALES') =>
        c.call(path, undefined, undefined, { 'x-erp-role': role });
      assert.equal((await write(sales, input, { 'x-erp-csrf': '' })).status, 403);
      assert.equal(
        (await write(sales, input, { 'x-customer-id': h.people.customerId })).status,
        403,
      );
      assert.equal((await write(fin)).status, 403);
      assert.equal((await write(scoped)).status, 403);
      assert.equal((await write(sales)).status, 200);
      const replay = await write(sales);
      assert.equal(replay.status, 200);
      assert.equal(((await replay.json()) as { replayed: boolean }).replayed, true);
      assert.equal(
        (
          await write(sales, {
            ...input,
            payload: { ...input.payload, invoiceDocumentReference: 'changed' },
          })
        ).status,
        409,
      );
      for (const [client, role] of [
        [sales, 'ACT-SALES'],
        [fin, 'ACT-FIN'],
      ] as const) {
        const response = await read(client, role);
        assert.equal(response.status, 200);
        const body = await response.text();
        assert.equal(body.includes('binding'), false);
        assert.equal(
          (JSON.parse(body) as { data: { salesOrderId: string } }).data.salesOrderId,
          h.orderId,
        );
      }
      assert.equal((await read(scoped)).status, 403);
      assert.equal((await read(h.admin)).status, 403);
      const monetary = invoiceCommand(h.orderId, h.people.customerId);
      assert.equal(
        (await write(sales, { ...monetary, payload: { ...monetary.payload, amount: '1000' } }))
          .status,
        403,
      );
      const invalid = invoiceCommand(h.orderId, randomUUID());
      assert.equal((await write(sales, invalid)).status, 422);
      assert.equal(
        (
          await fin.call('/finance/invoice-evidence/' + randomUUID(), undefined, undefined, {
            'x-erp-role': 'ACT-FIN',
          })
        ).status,
        404,
      );
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM sales.sales_order ORDER BY order_id')).rows,
        before,
      );
      assert.equal(
        (await db.owner.query<{ n: number }>('SELECT count(*)::int AS n FROM inventory.ledger'))
          .rows[0]!.n,
        ledger,
      );
      assert.equal(
        (
          await h.admin.call('/identity/grants', {
            accountId: own.accountId,
            actorRole: 'ACT-SALES',
            enabled: false,
          })
        ).status,
        200,
      );
      assert.equal((await read(sales)).status, 403);
      assert.equal((await write(sales)).status, 403);
    } finally {
      await h.app.stop();
    }
  });
});
