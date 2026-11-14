import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { reservationBrowserHarness } from '../support/reservation-browser-harness.js';
import { reservationCommand, activate } from '../support/reservation-harness.js';
import { completed } from '../support/receipt-harness.js';
import { installation } from '../support/receipt-harness.js';
import { PostgresInventoryDiscoveryStore } from '../../src/infrastructure/postgresql/inventory-discovery-store.js';
import { readBarrier } from '../support/inventory-discovery-harness.js';
import { Kg } from '../../src/modules/inventory/index.js';

type Row = Record<string, unknown>;
const object = (value: unknown): Row => {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  return value as Row;
};
async function read(response: Response) {
  const body = object(await response.json());
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.ok(Date.parse(String(body.respondedAt)) >= Date.parse(String(body.observedAt)));
  return body;
}

void test('P4c real PostgreSQL owner reads preserve exact stock, immutable intent capacity and consumed history', async (t) =>
  withDatabase(async (db) => {
    const h = await reservationBrowserHarness(db);
    try {
      const client = h.client();
      await client.login();
      const call = (kind: string, input: unknown) =>
        client.call('/reservations/v1/' + kind, input, h.people.customerId);
      const stock = await h.legacy('11', 'PRIVATE-CONTRACT-' + randomUUID());
      const order = await h.makeOrder([stock.unitId]);
      const partial = reservationCommand(order.orderId, order.itemId, stock.unitId, '5');
      completed(await h.run(partial), 'accepted');
      await t.test(
        'REQUESTED leaves exact stock available and all-intent quantity consumes capacity',
        async () => {
          const context = object(
            (await read(await call('order-context', { orderId: order.orderId }))).data,
          );
          const item = object((context.items as unknown[])[0]);
          assert.equal(item.requestedTotalKg, '5');
          assert.equal(item.remainingRequestKg, '6');
          const candidate = object(
            (
              (
                await read(
                  await call('stock/query', { orderId: order.orderId, itemId: order.itemId }),
                )
              ).items as unknown[]
            )[0],
          );
          assert.deepEqual(candidate, {
            unitId: stock.unitId,
            kind: 'COIL',
            internalCode: null,
            availability: 'AVAILABLE',
            availableKg: '11',
          });
          assert.equal(JSON.stringify(context).includes('binding'), false);
        },
      );
      await t.test(
        'partial ACTIVE retains exact quantity and hides allocation reasons from candidate projection',
        async () => {
          completed(await h.run(activate(partial)), 'accepted');
          const detail = object(
            (await read(await call('detail', { reservationId: partial.target.id }))).data,
          );
          assert.equal(detail.state, 'ACTIVE');
          assert.equal(detail.kg, '5');
          assert.equal(Object.hasOwn(detail, 'binding'), false);
          assert.equal(Object.hasOwn(detail, 'orderBinding'), false);
          assert.deepEqual(
            (
              await read(
                await call('stock/query', { orderId: order.orderId, itemId: order.itemId }),
              )
            ).items,
            [{ unitId: stock.unitId, internalCode: null, availability: 'UNAVAILABLE' }],
          );
        },
      );
      await t.test(
        'new request can persist against unavailable stock; rejected activation does not free capacity',
        async () => {
          const blocked = reservationCommand(order.orderId, order.itemId, stock.unitId, '6');
          completed(await h.run(blocked), 'accepted');
          completed(await h.run(activate(blocked)), 'rejected');
          const detail = object(
            (await read(await call('detail', { reservationId: blocked.target.id }))).data,
          );
          assert.equal(detail.state, 'REQUESTED');
          const context = object(
            (await read(await call('order-context', { orderId: order.orderId }))).data,
          );
          const item = object((context.items as unknown[])[0]);
          assert.equal(item.requestedTotalKg, '11');
          assert.equal(item.remainingRequestKg, '0');
          completed(
            await h.run(reservationCommand(order.orderId, order.itemId, stock.unitId, '1')),
            'rejected',
            'GUARD_INVARIANT',
          );
          const requested = await read(
            await call('query', { filters: { orderId: order.orderId, state: 'REQUESTED' } }),
          );
          assert.equal((requested.items as unknown[]).length, 1);
        },
      );
      await t.test(
        'CONSUMED remains truthful lifecycle evidence and continues to count requested capacity',
        async () => {
          const full = await h.legacy('2', 'WHOLE-' + randomUUID());
          const own = await h.makeOrder([full.unitId], { kg: '2' });
          const claim = await h.fixture.claim(own.orderId, own.itemId, full.unitId, '2');
          const ready = await h.fixture.ready(own.orderId, [claim.target.id]);
          completed(await h.fixture.run(ready.dispatch, h.fixture.ship), 'accepted');
          const detail = object(
            (await read(await call('detail', { reservationId: claim.target.id }))).data,
          );
          assert.equal(detail.state, 'CONSUMED');
          assert.equal(typeof detail.dispatchId, 'string');
          assert.equal(typeof detail.consumedAt, 'string');
          const context = object(
            (await read(await call('order-context', { orderId: own.orderId }))).data,
          );
          const item = object((context.items as unknown[])[0]);
          assert.equal(item.requestedTotalKg, '2');
          assert.equal(item.remainingRequestKg, '0');
        },
      );
      await t.test(
        'original confirmed selected Units only, including exact fractional and greater-than-safe-integer kg',
        async () => {
          const huge = await h.legacy('9007199254740993', 'HUGE-' + randomUUID());
          const largeOrder = await h.makeOrder([huge.unitId], { kg: '9007199254740993' });
          const largeRows = (
            await read(
              await call('stock/query', { orderId: largeOrder.orderId, itemId: largeOrder.itemId }),
            )
          ).items as Row[];
          assert.equal(largeRows[0]?.availableKg, '9007199254740993');
          const beam = await h.legacy('110', 'BEAM-' + randomUUID(), 'BEAM');
          const plan = await h.fixture.prepare({ source: beam.unitId });
          const final = h.fixture.complete(plan.ops[0]!, plan.source, '70.5', '70.500');
          completed(await h.fixture.run(final.input), 'accepted');
          const sheet = await h.legacy('1', 'SHEET-' + randomUUID(), 'SHEET');
          const fractional = await h.makeOrder([final.outId, sheet.unitId], {
            kg: '71',
            type: 'SHEET',
          });
          const rows = (
            await read(
              await call('stock/query', { orderId: fractional.orderId, itemId: fractional.itemId }),
            )
          ).items as Row[];
          assert.equal(rows.length, 2);
          assert.equal(rows.find((r) => r.unitId === final.outId)?.availableKg, '70.5');
          assert.equal(
            rows.some((r) => r.unitId === huge.unitId),
            false,
          );
          assert.equal(
            (await call('stock/query', { orderId: fractional.orderId, itemId: randomUUID() }))
              .status,
            404,
          );
        },
      );
      await t.test(
        'MAKE and unconfirmed STOCK order contexts remain ineligible without exposing other-customer resources',
        async () => {
          const make = await h.makeOrder([], { mode: 'MAKE' });
          assert.equal((await call('order-context', { orderId: make.orderId })).status, 404);
          const unit = await h.legacy('3', 'DRAFT-' + randomUUID());
          const submitted = await h.makeOrder([unit.unitId], { kg: '3', confirmed: false });
          assert.equal((await call('order-context', { orderId: submitted.orderId })).status, 404);
          const foreign = await h.makeOrder([unit.unitId], {
            kg: '3',
            customerId: h.people.otherCustomerId,
            context: h.other,
          });
          assert.equal((await call('order-context', { orderId: foreign.orderId })).status, 404);
          assert.deepEqual(await (await call('detail', { reservationId: randomUUID() })).json(), {
            error: 'not-found',
          });
        },
      );
      await t.test(
        'stock read keeps one real RR snapshot when activation commits after candidate SELECT',
        async () => {
          const unit = await h.legacy('4', 'RR-' + randomUUID());
          const own = await h.makeOrder([unit.unitId], { kg: '4' });
          const request = reservationCommand(own.orderId, own.itemId, unit.unitId, '4');
          completed(await h.run(request), 'accepted');
          const barrier = readBarrier();
          const original = Object.getOwnPropertyDescriptor(
            PostgresInventoryDiscoveryStore.prototype,
            'reservationCandidates',
          )!.value as PostgresInventoryDiscoveryStore['reservationCandidates'];
          PostgresInventoryDiscoveryStore.prototype.reservationCandidates = async function (
            ...args
          ) {
            const rows = await original.apply(this, args);
            await barrier.enter();
            return rows;
          };
          try {
            const pending = call('stock/query', { orderId: own.orderId, itemId: own.itemId });
            await barrier.ready;
            completed(await h.run(activate(request)), 'accepted');
            barrier.release();
            assert.deepEqual((await read(await pending)).items, [
              {
                unitId: unit.unitId,
                kind: 'COIL',
                internalCode: null,
                availability: 'AVAILABLE',
                availableKg: '4',
              },
            ]);
          } finally {
            barrier.release();
            PostgresInventoryDiscoveryStore.prototype.reservationCandidates = original;
          }
          assert.deepEqual(
            (await read(await call('stock/query', { orderId: own.orderId, itemId: own.itemId })))
              .items,
            [{ unitId: unit.unitId, internalCode: null, availability: 'UNAVAILABLE' }],
          );
        },
      );
      await t.test(
        'actual Balance drift rejects the entire selected-stock response rather than disclosing a healthy subset',
        async () => {
          const bad = await h.legacy('7', 'DRIFT-' + randomUUID());
          const good = await h.legacy('1', 'HEALTHY-' + randomUUID());
          const own = await h.makeOrder([bad.unitId, good.unitId], { kg: '8' });
          const input = { orderId: own.orderId, itemId: own.itemId };
          assert.equal(
            ((await read(await call('stock/query', input))).items as unknown[]).length,
            2,
          );
          await db.owner.query(
            'UPDATE inventory.balance SET on_hand=on_hand-1 WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2',
            [installation, bad.unitId],
          );
          try {
            const response = await call('stock/query', input);
            assert.equal(response.status, 503);
            assert.deepEqual(await response.json(), { error: 'unavailable' });
          } finally {
            await db.owner.query(
              'UPDATE inventory.balance SET on_hand=on_hand+1 WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2',
              [installation, bad.unitId],
            );
          }
          assert.equal(
            ((await read(await call('stock/query', input))).items as unknown[]).length,
            2,
          );
        },
      );
      await t.test(
        'Ledger evidence cap alone rejects coherent history above10000rows after the same projection passes below the cap',
        async () => {
          const unit = await h.legacy('11', 'CAP-' + randomUUID());
          const own = await h.makeOrder([unit.unitId]);
          const input = { orderId: own.orderId, itemId: own.itemId };
          const insertPairs = async (count: number) => {
            // Synthetic append-only history in the verified disposable database.
            // Every row satisfies real Ledger checks and each adjacent +/- pair has
            // zero net quantity. No trigger, constraint, Balance or source is disabled.
            await db.owner.query(
              `INSERT INTO inventory.ledger
              (installation_id,authority_scope,ledger_id,unit_id,source_fact_id,effect_id,binding,on_hand_delta,reserved_delta,executor,issuer,subject,actor_role,request_id,command_id,command_version,idempotency_key)
              SELECT l.installation_id,l.authority_scope,gen_random_uuid(),l.unit_id,gen_random_uuid(),gen_random_uuid(),'synthetic bounded cap-history pair',CASE WHEN n%2=0 THEN 0.001 ELSE -0.001 END,0,l.executor,l.issuer,l.subject,l.actor_role,gen_random_uuid(),l.command_id,l.command_version,gen_random_uuid()
              FROM (SELECT * FROM inventory.ledger WHERE installation_id=$1 AND authority_scope=$1 AND unit_id=$2 ORDER BY occurred_at,ledger_id LIMIT 1) l CROSS JOIN generate_series(1,$3::integer) n`,
              [installation, unit.unitId, count],
            );
          };
          await insertPairs(9998);
          assert.deepEqual((await read(await call('stock/query', input))).items, [
            {
              unitId: unit.unitId,
              kind: 'COIL',
              internalCode: null,
              availability: 'AVAILABLE',
              availableKg: '11',
            },
          ]);
          await insertPairs(2);
          const quantities = await db.owner.query<{
            n: number;
            ledgerOnHand: string;
            ledgerReserved: string;
            balanceOnHand: string;
            balanceReserved: string;
          }>(
            `SELECT count(*)::int AS n,sum(l.on_hand_delta)::text AS "ledgerOnHand",sum(l.reserved_delta)::text AS "ledgerReserved",min(b.on_hand)::text AS "balanceOnHand",min(b.reserved)::text AS "balanceReserved" FROM inventory.ledger l JOIN inventory.balance b USING(installation_id,authority_scope,unit_id) WHERE l.installation_id=$1 AND l.authority_scope=$1 AND l.unit_id=$2`,
            [installation, unit.unitId],
          );
          const totals = quantities.rows[0]!;
          assert.equal(totals.n, 10001);
          assert.equal(Kg.parse(totals.ledgerOnHand).toString(), '11');
          assert.equal(Kg.parse(totals.balanceOnHand).toString(), '11');
          assert.equal(Kg.parse(totals.ledgerReserved).toString(), '0');
          assert.equal(Kg.parse(totals.balanceReserved).toString(), '0');
          const response = await call('stock/query', input);
          assert.equal(response.status, 503);
          assert.deepEqual(await response.json(), { error: 'unavailable' });
        },
      );
      await t.test(
        'read-only owner queries do not mutate any inventory fact, claim, audit or outcome',
        async () => {
          const counts = () =>
            db.owner.query(
              'SELECT (SELECT count(*)::int FROM inventory.ledger) AS ledger,(SELECT count(*)::int FROM inventory.reservation_request) AS requests,(SELECT count(*)::int FROM inventory.reservation) AS claims,(SELECT count(*)::int FROM kernel.audit_event) AS audits,(SELECT count(*)::int FROM kernel.command_outcome) AS outcomes',
            );
          const before = (await counts()).rows;
          await read(await call('query', {}));
          await read(await call('order-context', { orderId: order.orderId }));
          await read(await call('detail', { reservationId: partial.target.id }));
          assert.deepEqual((await counts()).rows, before);
        },
      );
    } finally {
      await h.close();
    }
  }));
