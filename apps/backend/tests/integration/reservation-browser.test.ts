import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { withDatabase } from '../support/database-fixture.js';
import { reservationBrowserHarness } from '../support/reservation-browser-harness.js';
import { reservationCommand, activate } from '../support/reservation-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import { PostgresReservationReadStore } from '../../src/infrastructure/postgresql/inventory-reservation-read-store.js';
import { readBarrier } from '../support/inventory-discovery-harness.js';

type Row = Record<string, unknown>;
void test('P4c cookie adapter enforces exact Sales/customer scope, framing, pagination, replay and post-snapshot revocation', async (t) =>
  withDatabase(async (db) => {
    const h = await reservationBrowserHarness(db);
    try {
      const a = h.client(),
        b = h.client('sales.foreign'),
        wh = h.client('receipt.act-wh', 'synthetic receipt individual password');
      const self = await a.login();
      await b.login();
      const call = (
        kind: string,
        input: unknown = {},
        customer = h.people.customerId,
        headers: Record<string, string> = {},
      ) => a.call('/reservations/v1/' + kind, input, customer, headers);
      const stock = await h.legacy('50', 'P4C-' + randomUUID());
      const order = await h.makeOrder([stock.unitId], { kg: '50' });
      const first = reservationCommand(order.orderId, order.itemId, stock.unitId, '1');
      await t.test(
        'Request and Activate are separate unchanged durable commands; exact replay never duplicates quantity',
        async () => {
          const response = await call('commands', first);
          assert.equal(response.status, 200);
          const body = (await response.json()) as Row;
          assert.equal((body.result as Row).target_state, 'REQUESTED');
          const before = await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM inventory.reservation',
          );
          assert.equal(before.rows[0]?.n, 0);
          const replay = await call('commands', first);
          assert.equal(replay.status, 200);
          assert.equal(((await replay.json()) as Row).replayed, true);
          const activation = activate(first);
          assert.equal((await call('commands', activation)).status, 200);
          assert.equal((await call('commands', activation)).status, 200);
          assert.equal(
            (
              await db.owner.query<{ n: number }>(
                'SELECT count(*)::int AS n FROM inventory.reservation',
              )
            ).rows[0]?.n,
            1,
          );
          assert.equal(
            (
              await call('commands', {
                ...first,
                idempotency_key: randomUUID(),
                command: 'ReleaseReservation',
              })
            ).status,
            400,
          );
        },
      );
      await t.test(
        'foreign/missing identities are indistinguishable; WH has no Reservation browser read authority',
        async () => {
          const missing = await call('detail', { reservationId: randomUUID() });
          const foreign = await b.call(
            '/reservations/v1/detail',
            { reservationId: first.target.id },
            h.people.otherCustomerId,
          );
          assert.equal(missing.status, 404);
          assert.equal(foreign.status, 404);
          assert.deepEqual(await foreign.json(), await missing.json());
          assert.equal((await call('query', {}, h.people.otherCustomerId)).status, 403);
          assert.equal((await a.call('/reservations/v1/query', {})).status, 403);
          // Warehouse credentials are personal, but their existing organizational grant is no Reservation read grant.
          await wh.login();
          assert.equal(
            (await wh.call('/reservations/v1/query', {}, h.people.customerId)).status,
            403,
          );
          assert.equal(
            (await call('query', {}, h.people.customerId, { 'x-erp-role': 'ACT-WH' })).status,
            403,
          );
        },
      );
      await t.test(
        'duplicate JSON, unknown fields, bearer, CSRF and route/verb ambiguity fail closed',
        async () => {
          assert.equal((await call('query', '{"limit":10,"limit":25}')).status, 400);
          assert.equal(
            (await call('query', { filters: { customerId: h.people.otherCustomerId } })).status,
            400,
          );
          assert.equal(
            (
              await call('query', {}, h.people.customerId, {
                authorization: 'Bearer ' + h.people.tokens.get('first')!,
              })
            ).status,
            403,
          );
          assert.equal(
            (await call('query', {}, h.people.customerId, { 'x-erp-csrf': 'x'.repeat(43) })).status,
            403,
          );
          assert.equal(
            (await a.call('/reservations/v1/query', undefined, h.people.customerId)).status,
            405,
          );
          assert.equal((await call('other', {})).status, 404);
          const encoded = JSON.stringify({});
          const status = await new Promise<number>((resolve, reject) => {
            const req = httpRequest(
              h.origin + '/ui-api/reservations/v1/query',
              {
                method: 'POST',
                headers: {
                  host: new URL(h.origin).host,
                  origin: h.origin,
                  'x-erp-browser': '1',
                  'sec-fetch-site': 'same-origin',
                  cookie: a.cookie,
                  'x-erp-csrf': a.csrf,
                  'x-customer-id': [h.people.customerId, h.people.customerId],
                  'content-type': 'application/json',
                  'content-length': Buffer.byteLength(encoded),
                },
              },
              (response) => {
                response.resume();
                response.on('end', () => resolve(response.statusCode!));
              },
            );
            req.on('error', reject);
            req.end(encoded);
          });
          assert.equal(status, 403);
        },
      );
      await t.test(
        'bounded UUID pagination includes REQUESTED/ACTIVE and cursor cannot cross filters, customer or cookie',
        async () => {
          for (let i = 0; i < 25; i++)
            completed(
              await h.run(reservationCommand(order.orderId, order.itemId, stock.unitId, '1')),
              'accepted',
            );
          const request = { filters: { orderId: order.orderId }, limit: 10 };
          const page = (await (await call('query', request)).json()) as {
            items: Row[];
            nextCursor: string;
          };
          assert.equal(page.items.length, 10);
          assert.ok(page.nextCursor);
          const all = [...page.items];
          let cursor: string | undefined = page.nextCursor;
          while (cursor) {
            const response = await call('query', { ...request, cursor });
            assert.equal(response.status, 200);
            const next = (await response.json()) as { items: Row[]; nextCursor?: string };
            all.push(...next.items);
            cursor = next.nextCursor;
          }
          assert.equal(all.length, 26);
          assert.equal(new Set(all.map((r) => r.reservationId)).size, 26);
          assert.deepEqual(
            all.map((r) => r.reservationId),
            all.map((r) => r.reservationId).sort(),
          );
          assert.equal(
            (
              await call('query', {
                ...request,
                filters: { state: 'ACTIVE' },
                cursor: page.nextCursor,
              })
            ).status,
            400,
          );
          const otherSession = h.client();
          await otherSession.login();
          assert.equal(
            (
              await otherSession.call(
                '/reservations/v1/query',
                { ...request, cursor: page.nextCursor },
                h.people.customerId,
              )
            ).status,
            400,
          );
          assert.equal(JSON.stringify(all).includes('binding'), false);
          assert.equal(Object.hasOwn(all[0]!, 'customerId'), false);
        },
      );
      await t.test(
        'revocation after actual SQL snapshot but before disclosure wins even with another current customer grant',
        async () => {
          await db.owner.query(
            "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-SALES',$3)",
            [installation, self.accountId, h.people.otherCustomerId],
          );
          const barrier = readBarrier(),
            original = Object.getOwnPropertyDescriptor(
              PostgresReservationReadStore.prototype,
              'list',
            )!.value as PostgresReservationReadStore['list'];
          PostgresReservationReadStore.prototype.list = async function (...args) {
            const result = await original.apply(this, args);
            await barrier.enter();
            return result;
          };
          try {
            const response = call('query', {});
            await barrier.ready;
            await db.owner.query(
              "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-SALES' AND customer_scope=$3",
              [installation, self.accountId, h.people.customerId],
            );
            barrier.release();
            const denied = await response;
            assert.equal(denied.status, 403);
            assert.deepEqual(await denied.json(), { error: 'forbidden' });
          } finally {
            barrier.release();
            PostgresReservationReadStore.prototype.list = original;
          }
        },
      );
    } finally {
      await h.close();
    }
  }));
