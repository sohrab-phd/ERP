import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import { mesFacts } from '../support/mes-browser-harness.js';
import { mesBrowserHarness } from '../support/mes-browser-harness.js';
import { salesCommand, follow } from '../support/sales-harness.js';
import { shippingCommand } from '../support/shipping-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import { uat17Production, uat17Stock } from '../support/uat17-fixture.js';

interface OrderRow {
  orderNumber: string;
  products: { description: string; orderedKg?: string; referenceKg?: string }[];
  referenceKg?: string;
  readinessBinding: string;
  status: string;
}
for (const partial of [false, true]) {
  void test(`completed production route does not establish full-order readiness (${partial ? 'partial' : 'representative'})`, async () =>
    withDatabase(async (db) => {
      const { h, f } = await uat17Production(db, partial);
      try {
        const orderNumber = (
          await db.owner.query<{ order_number: string }>(
            'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
            [f.demand.orderId],
          )
        ).rows[0]!.order_number;
        const facts = await mesFacts(db, f.orderId);
        if (!partial)
          assert.deepEqual(
            new Map(facts.map(({ kind, data }) => [kind, data.kg])),
            new Map([
              ['CONSUMPTION', '1030'],
              ['OUTPUT', '990'],
              ['RESIDUAL', '30'],
              ['SCRAP', '10'],
            ]),
          );
        const before = await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id');
        const response = await h.wh.call(
          '/weighing/v1/orders/query',
          {},
          { 'x-erp-role': 'ACT-WH' },
        );
        assert.equal(response.status, 200);
        const rows = ((await response.json()) as { data: { orders: OrderRow[] } }).data.orders;
        assert.equal(
          rows.some((row) => row.orderNumber === orderNumber),
          false,
        );
        const attempt = await h.wh.call(
          '/weighing/v1/commands',
          {
            command: 'RecordFinalWeight',
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'sales-order-number', id: orderNumber },
            payload: { measuredKg: '988', readinessBinding: '0'.repeat(64) },
            preconditions: {},
          },
          { 'x-erp-role': 'ACT-WH' },
        );
        assert.equal(attempt.status, 422);
        assert.deepEqual(await attempt.json(), { error: 'not-accepted' });
        assert.deepEqual(await mesFacts(db, f.orderId), facts);
        assert.deepEqual(
          (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
          before.rows,
        );
        assert.equal(
          (
            await db.owner.query('SELECT 1 FROM sales.final_weighing WHERE order_id=$1', [
              f.demand.orderId,
            ])
          ).rowCount,
          0,
        );
      } finally {
        await h.close();
      }
    }));
}
void test('complete packed stock can be weighed as an aggregate without inventing line weights', async () =>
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
            description: `UAT17 synthetic product ${i + 1}`,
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
      const orderNumber = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [draft.target.id],
        )
      ).rows[0]!.order_number;
      const claims = [];
      for (let i = 0; i < itemIds.length; i++)
        claims.push(await h.fixture.claim(draft.target.id, itemIds[i]!, units[i]!, '11'));
      const query = async () => {
        const reply = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
        assert.equal(reply.status, 200);
        return ((await reply.json()) as { data: { orders: OrderRow[] } }).data.orders;
      };
      assert.equal(
        (await query()).some((row) => row.orderNumber === orderNumber),
        false,
        'reservation alone is not physical readiness',
      );
      const pack = shippingCommand('DraftPackage', 'package', {
        orderId: draft.target.id,
        reservationIds: claims.map((claim) => claim.target.id),
      });
      const ship = (input: object) => h.fixture.app.command(JSON.stringify(input), h.fixture.ship);
      completed(await ship(pack), 'accepted');
      completed(await ship(follow(pack, 'PackPackage')), 'accepted');
      const beforeUnpack = (await query()).find((value) => value.orderNumber === orderNumber);
      assert.ok(beforeUnpack);
      completed(await ship(follow(pack, 'UnpackPackage')), 'accepted');
      const staleCommand = {
        command: 'RecordFinalWeight',
        contract_version: 1,
        idempotency_key: randomUUID(),
        target: { kind: 'sales-order-number', id: orderNumber },
        payload: { measuredKg: '21', readinessBinding: beforeUnpack.readinessBinding },
        preconditions: {},
      };
      const stale = await h.wh.call('/weighing/v1/commands', staleCommand, {
        'x-erp-role': 'ACT-WH',
      });
      assert.equal(stale.status, 422);
      assert.deepEqual(await stale.json(), { error: 'not-accepted' });
      const repack = shippingCommand('DraftPackage', 'package', {
        orderId: draft.target.id,
        reservationIds: claims.map((claim) => claim.target.id),
      });
      completed(await ship(repack), 'accepted');
      completed(await ship(follow(repack, 'PackPackage')), 'accepted');
      const staleReplay = await h.wh.call('/weighing/v1/commands', staleCommand, {
        'x-erp-role': 'ACT-WH',
      });
      assert.equal(staleReplay.status, 422);
      assert.deepEqual(await staleReplay.json(), { error: 'not-accepted' });
      assert.equal(
        (
          await db.owner.query<{ outcome_kind: string }>(
            'SELECT outcome_kind FROM kernel.command_outcome WHERE idempotency_key=$1',
            [staleCommand.idempotency_key],
          )
        ).rows[0]?.outcome_kind,
        'REJECTED',
      );
      const row = (await query()).find((value) => value.orderNumber === orderNumber);
      assert.ok(row);
      assert.equal(row.products.length, 2);
      assert.equal(row.referenceKg, '22');
      for (const forbidden of [
        'orderId',
        'itemId',
        draft.target.id,
        ...itemIds,
        'customerName',
        'telephone',
        'price',
        'discount',
        'invoice',
      ])
        assert.equal(JSON.stringify(row).includes(forbidden), false);
      const command = {
        command: 'RecordFinalWeight',
        contract_version: 1,
        idempotency_key: randomUUID(),
        target: { kind: 'sales-order-number', id: orderNumber },
        payload: { measuredKg: '21', readinessBinding: row.readinessBinding },
        preconditions: {},
      };
      const post = (body: object) =>
        h.wh.call('/weighing/v1/commands', body, { 'x-erp-role': 'ACT-WH' });
      const invalid = await post({
        ...command,
        idempotency_key: randomUUID(),
        payload: { ...command.payload, measuredKg: '21.5' },
      });
      assert.equal(invalid.status, 422);
      assert.deepEqual(await invalid.json(), { error: 'not-accepted' });
      const wrongBinding = await post({
        ...command,
        idempotency_key: randomUUID(),
        payload: { ...command.payload, readinessBinding: '0'.repeat(64) },
      });
      assert.equal(wrongBinding.status, 422);
      assert.deepEqual(await wrongBinding.json(), { error: 'not-accepted' });
      const seller = h.client('sales.first');
      await seller.login();
      assert.equal(
        (
          await seller.call('/weighing/v1/commands', command, h.people.customerId, {
            'x-erp-role': 'ACT-SALES',
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await seller.call('/weighing/v1/orders/query', {}, h.people.customerId, {
            'x-erp-role': 'ACT-SALES',
          })
        ).status,
        403,
      );
      const ledger = await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id');
      const beforeWeighing = Date.now();
      const contender = { ...command, idempotency_key: randomUUID() };
      const replies = await Promise.all([post(command), post(contender)]);
      assert.equal(replies.filter((reply) => reply.status === 200).length, 1);
      const winner = replies[0].status === 200 ? command : contender;
      const winnerReply = replies[0].status === 200 ? replies[0] : replies[1];
      const responseText = await winnerReply.clone().text();
      assert.doesNotMatch(
        responseText,
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu,
      );
      const replay = await post(winner);
      assert.equal(replay.status, 200);
      assert.equal(((await replay.json()) as { replayed?: boolean }).replayed, true);
      assert.equal(
        (await post({ ...winner, payload: { ...winner.payload, measuredKg: '20' } })).status,
        422,
      );
      const duplicate = await post({ ...command, idempotency_key: randomUUID() });
      assert.equal(duplicate.status, 422);
      assert.deepEqual(await duplicate.json(), { error: 'not-accepted' });
      const stored = await db.owner.query<{
        measured_kg: string;
        issuer: string;
        subject: string;
        recorded_at: Date;
        snapshot: {
          discrepancyKg: string;
          orderedDiscrepancyKg: string;
          products: Record<string, unknown>[];
        };
      }>(
        'SELECT measured_kg::text,issuer,subject,recorded_at,snapshot FROM sales.final_weighing WHERE order_id=$1',
        [draft.target.id],
      );
      assert.equal(stored.rowCount, 1);
      assert.equal(stored.rows[0]!.measured_kg, '21');
      assert.equal(stored.rows[0]!.snapshot.discrepancyKg, '-1');
      assert.equal(stored.rows[0]!.snapshot.orderedDiscrepancyKg, '-1');
      assert.equal(stored.rows[0]!.issuer, `local:${installation}`);
      assert.equal(stored.rows[0]!.subject, h.wh.self!.personId);
      assert.ok(stored.rows[0]!.recorded_at.getTime() >= beforeWeighing - 1000);
      assert.ok(stored.rows[0]!.recorded_at.getTime() <= Date.now() + 1000);
      assert.equal(stored.rows[0]!.snapshot.products.length, 2);
      for (const product of stored.rows[0]!.snapshot.products) {
        assert.equal(product.measuredKg, undefined);
        assert.equal(product.finalKg, undefined);
      }
      const audit = await db.owner.query<{
        principal_issuer: string;
        principal_subject: string;
        actor_role: string;
        fact_identity: string;
      }>(
        "SELECT principal_issuer,principal_subject,actor_role,fact_identity FROM kernel.audit_event WHERE idempotency_key=$1 AND event_kind='AUD-CMD-ACCEPTED'",
        [winner.idempotency_key],
      );
      assert.equal(audit.rowCount, 1);
      assert.equal(audit.rows[0]!.principal_issuer, stored.rows[0]!.issuer);
      assert.equal(audit.rows[0]!.principal_subject, stored.rows[0]!.subject);
      assert.equal(audit.rows[0]!.actor_role, 'ACT-WH');
      assert.equal(audit.rows[0]!.fact_identity, draft.target.id);
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
        ledger.rows,
      );
      assert.equal(
        (
          await seller.call(
            '/weighing/v1/sales/read',
            { orderId: draft.target.id },
            h.people.customerId,
            { 'x-erp-role': 'ACT-SALES' },
          )
        ).status,
        200,
      );
      assert.notEqual(
        (
          await seller.call(
            '/weighing/v1/sales/read',
            { orderId: draft.target.id },
            h.people.otherCustomerId,
            { 'x-erp-role': 'ACT-SALES' },
          )
        ).status,
        200,
      );
    } finally {
      await h.close();
    }
  }));

void test('audit failure rolls back final weight and same-key retry succeeds', async () =>
  withDatabase(async (db) => {
    const { h, order } = await uat17Stock(db);
    try {
      const orderNumber = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [order.orderId],
        )
      ).rows[0]!.order_number;
      const response = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
      assert.equal(response.status, 200);
      const row = ((await response.json()) as { data: { orders: OrderRow[] } }).data.orders.find(
        (v) => v.orderNumber === orderNumber,
      );
      assert.ok(row);
      const command = {
        command: 'RecordFinalWeight',
        contract_version: 1,
        idempotency_key: randomUUID(),
        target: { kind: 'sales-order-number', id: orderNumber },
        payload: { measuredKg: '988', readinessBinding: row.readinessBinding },
        preconditions: {},
      };
      await db.owner
        .query(`CREATE FUNCTION kernel.uat17_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.command='RecordFinalWeight' AND NEW.event_kind='AUD-CMD-ACCEPTED' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF;
        RETURN NEW; END $$`);
      await db.owner.query(
        'CREATE TRIGGER uat17_fail_audit BEFORE INSERT ON kernel.audit_event FOR EACH ROW EXECUTE FUNCTION kernel.uat17_fail_audit()',
      );
      try {
        const failed = await h.wh.call('/weighing/v1/commands', command, {
          'x-erp-role': 'ACT-WH',
        });
        assert.equal(failed.status, 503);
        assert.equal(
          (
            await db.owner.query('SELECT 1 FROM sales.final_weighing WHERE order_id=$1', [
              order.orderId,
            ])
          ).rowCount,
          0,
        );
        assert.equal(
          (
            await db.owner.query('SELECT 1 FROM kernel.command_outcome WHERE idempotency_key=$1', [
              command.idempotency_key,
            ])
          ).rowCount,
          0,
        );
      } finally {
        await db.owner.query('DROP TRIGGER uat17_fail_audit ON kernel.audit_event');
        await db.owner.query('DROP FUNCTION kernel.uat17_fail_audit()');
      }
      const retry = await h.wh.call('/weighing/v1/commands', command, { 'x-erp-role': 'ACT-WH' });
      assert.equal(retry.status, 200);
      assert.equal(
        (
          await db.owner.query('SELECT 1 FROM sales.final_weighing WHERE order_id=$1', [
            order.orderId,
          ])
        ).rowCount,
        1,
      );
      assert.equal(
        (
          await db.owner.query(
            "SELECT 1 FROM kernel.audit_event WHERE idempotency_key=$1 AND event_kind='AUD-CMD-ACCEPTED'",
            [command.idempotency_key],
          )
        ).rowCount,
        1,
      );
    } finally {
      await h.close();
    }
  }));

void test('Warehouse pagination and commands cannot disclose another installation or internal identifiers', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      // Synthetic pre-existing evidence exercises paging and isolation, not weighing eligibility.
      await db.owner.query(
        `WITH created AS (
        INSERT INTO sales.sales_order(installation_id,authority_scope,order_id,customer_id,customer_name,items,binding,state,issuer,subject)
        SELECT $1,$1,gen_random_uuid(),$2,'synthetic', '[{"description":"synthetic product"}]'::jsonb,'synthetic-binding','DRAFT','fixture','fixture'
        FROM generate_series(1,51) RETURNING order_id,order_number
      ) INSERT INTO sales.final_weighing(installation_id,authority_scope,order_id,customer_id,measured_kg,snapshot,issuer,subject)
        SELECT $1,$1,order_id,$2,1,jsonb_build_object('orderNumber',order_number,'products',jsonb_build_array(jsonb_build_object('itemId',gen_random_uuid(),'description','synthetic product')),'referenceKind','PACKED_STOCK'),'fixture','fixture' FROM created`,
        [installation, h.people.customerId],
      );
      const foreignInstallation = randomUUID(),
        foreignCustomer = randomUUID(),
        foreignId = randomUUID();
      await db.owner.query(
        'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3)',
        [foreignInstallation, foreignCustomer, 'foreign synthetic'],
      );
      const foreign = await db.owner.query<{ order_number: string }>(
        `INSERT INTO sales.sales_order(installation_id,authority_scope,order_id,customer_id,customer_name,items,binding,state,issuer,subject)
         VALUES($1,$1,$2,$3,'foreign','[{"description":"foreign product"}]'::jsonb,'foreign-binding','DRAFT','fixture','fixture') RETURNING order_number`,
        [foreignInstallation, foreignId, foreignCustomer],
      );
      const foreignNumber = foreign.rows[0]!.order_number;
      await db.owner.query(
        `INSERT INTO sales.final_weighing(installation_id,authority_scope,order_id,customer_id,measured_kg,snapshot,issuer,subject)
        VALUES($1,$1,$2,$3,1,jsonb_build_object('orderNumber',$4::text,'products',jsonb_build_array(jsonb_build_object('itemId',gen_random_uuid(),'description','foreign product')),'referenceKind','PACKED_STOCK'),'fixture','fixture')`,
        [foreignInstallation, foreignId, foreignCustomer, foreignNumber],
      );
      const first = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
      assert.equal(first.status, 200);
      const body = await first.text();
      assert.doesNotMatch(body, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu);
      const page = JSON.parse(body) as { data: { orders: OrderRow[]; nextCursor: string } };
      assert.ok(page.data.nextCursor);
      const decoded = page.data.nextCursor
        .split('.')
        .map((part) => Buffer.from(part, 'base64url').toString('utf8'))
        .join('');
      assert.doesNotMatch(
        decoded,
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu,
      );
      assert.doesNotMatch(decoded, /SO-[0-9]{8}/u);
      const second = await h.wh.call(
        '/weighing/v1/orders/query',
        { cursor: page.data.nextCursor },
        { 'x-erp-role': 'ACT-WH' },
      );
      assert.equal(second.status, 200);
      const secondBody = await second.text();
      assert.doesNotMatch(
        secondBody,
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu,
      );
      const rows = [
        ...page.data.orders,
        ...(JSON.parse(secondBody) as { data: { orders: OrderRow[] } }).data.orders,
      ];
      assert.equal(
        rows.some((v) => v.orderNumber === foreignNumber),
        false,
      );
      const changedCursor =
        page.data.nextCursor.slice(0, -1) + (page.data.nextCursor.endsWith('A') ? 'B' : 'A');
      assert.equal(
        (
          await h.wh.call(
            '/weighing/v1/orders/query',
            { cursor: changedCursor },
            { 'x-erp-role': 'ACT-WH' },
          )
        ).status,
        400,
      );
      await h.wh.login();
      assert.equal(
        (
          await h.wh.call(
            '/weighing/v1/orders/query',
            { cursor: page.data.nextCursor },
            { 'x-erp-role': 'ACT-WH' },
          )
        ).status,
        400,
      );
      const unknownKey = randomUUID();
      const denied = await h.wh.call(
        '/weighing/v1/commands',
        {
          command: 'RecordFinalWeight',
          contract_version: 1,
          idempotency_key: unknownKey,
          target: { kind: 'sales-order-number', id: foreignNumber },
          payload: { measuredKg: '1', readinessBinding: '0'.repeat(64) },
          preconditions: {},
        },
        { 'x-erp-role': 'ACT-WH' },
      );
      assert.equal(denied.status, 422);
      assert.deepEqual(await denied.json(), { error: 'not-accepted' });
      assert.equal(
        (
          await db.owner.query('SELECT 1 FROM kernel.command_outcome WHERE idempotency_key=$1', [
            unknownKey,
          ])
        ).rowCount,
        0,
      );
      assert.equal(
        (
          await db.owner.query('SELECT 1 FROM kernel.audit_event WHERE idempotency_key=$1', [
            unknownKey,
          ])
        ).rowCount,
        0,
      );
    } finally {
      await h.close();
    }
  }));

void test('packing only part of confirmed stock demand never makes the order eligible', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const units = [await h.fixture.stock('11'), await h.fixture.stock('11')];
      const order = await h.fixture.order(units, { demandedKg: '22', partial: true });
      const orderNumber = (
        await db.owner.query<{ order_number: string }>(
          'SELECT order_number FROM sales.sales_order WHERE order_id=$1',
          [order.orderId],
        )
      ).rows[0]!.order_number;
      const claim = await h.fixture.claim(order.orderId, order.itemId, units[0]!, '11');
      const pack = shippingCommand('DraftPackage', 'package', {
        orderId: order.orderId,
        reservationIds: [claim.target.id],
      });
      const ship = (input: object) => h.fixture.app.command(JSON.stringify(input), h.fixture.ship);
      completed(await ship(pack), 'accepted');
      completed(await ship(follow(pack, 'PackPackage')), 'accepted');
      const reply = await h.wh.call('/weighing/v1/orders/query', {}, { 'x-erp-role': 'ACT-WH' });
      assert.equal(reply.status, 200);
      const rows = ((await reply.json()) as { data: { orders: OrderRow[] } }).data.orders;
      assert.equal(
        rows.some((row) => row.orderNumber === orderNumber),
        false,
      );
      const attempt = await h.wh.call(
        '/weighing/v1/commands',
        {
          command: 'RecordFinalWeight',
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'sales-order-number', id: orderNumber },
          payload: { measuredKg: '11', readinessBinding: '0'.repeat(64) },
          preconditions: {},
        },
        { 'x-erp-role': 'ACT-WH' },
      );
      assert.equal(attempt.status, 422);
      assert.deepEqual(await attempt.json(), { error: 'not-accepted' });
    } finally {
      await h.close();
    }
  }));
