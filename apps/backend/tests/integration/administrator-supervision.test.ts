import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { browserHarness } from '../support/browser-harness.js';
import { installation, receiptCommand, completed } from '../support/receipt-harness.js';
import { supervisionModules } from '../../src/infrastructure/postgresql/administration-read-store.js';
import { historicalProductionApp } from '../support/historical-production-harness.js';
import { invoiceCommand } from '../support/invoice-evidence-harness.js';
import {
  readAdministrationProduction,
  readAdministrationStations,
  readAdministrationExecution,
  readAdministrationResiduals,
} from '../../src/infrastructure/postgresql/production-read-store.js';
import {
  readAdministrationShipping,
  readAdministrationPackages,
} from '../../src/infrastructure/postgresql/shipping-store.js';
import {
  readAdministrationCompletedPurchases,
  readAdministrationProformas,
} from '../../src/infrastructure/postgresql/purchase-store.js';
import { purchaseCommand, proformaCommand } from '../support/purchase-harness.js';
import { readAdministrationInvoices } from '../../src/infrastructure/postgresql/invoice-evidence-store.js';

void test('Application administrator has explicit scoped read projections, honest maintenance status and no write route', async () => {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const admin = h.client('ACT-SEC'),
        other = h.client('ACT-WH');
      await admin.login();
      await other.login();
      const call = (
        path: string,
        value?: unknown,
        client = admin,
        headers: Record<string, string> = {},
      ) =>
        fetch(h.origin + '/ui-api' + path, {
          method: value === undefined ? 'GET' : 'POST',
          headers: {
            'x-erp-browser': '1',
            'sec-fetch-site': 'same-origin',
            cookie: client.cookie,
            'x-erp-csrf': client.csrf,
            ...(value === undefined
              ? {}
              : { origin: h.origin, 'content-type': 'application/json' }),
            ...headers,
          },
          ...(value === undefined ? {} : { body: JSON.stringify(value) }),
        });
      const included = randomUUID(),
        foreign = randomUUID();
      // Exercise the real browser route allowlist as well as the Identity service.
      assert.equal((await call('/identity/account-list', {})).status, 200);
      const procQuery = (await (
        await call('/identity/account-query', { username: 'receipt.act-proc' })
      ).json()) as { account: { accountId: string } };
      const procId = procQuery.account.accountId;
      assert.equal(
        (
          await call('/identity/account-update', {
            accountId: procId,
            username: 'receipt.proc-renamed',
            displayName: 'کارمند خرید',
          })
        ).status,
        200,
      );
      for (const locked of [true, false])
        assert.equal(
          (await call('/identity/account-state', { accountId: procId, enabled: true, locked }))
            .status,
          200,
        );
      const procHistory = await call('/identity/account-history', { accountId: procId });
      assert.equal(procHistory.status, 200);
      assert.equal(
        (await call('/identity/session-revoke', { accountId: procId, sessionId: randomUUID() }))
          .status,
        200,
      );
      assert.equal(
        (
          await call('/identity/password-reset', {
            accountId: procId,
            newPassword: 'synthetic never installed secret',
          })
        ).status,
        409,
      );
      assert.equal((await call('/identity/password-force', { accountId: procId })).status, 200);
      assert.equal(
        (await call('/identity/password-recovery-request', { accountId: procId })).status,
        200,
      );
      const pendingResponse = await call('/identity/accounts', {
        username: 'pending.browser',
        personId: randomUUID(),
      });
      assert.equal(pendingResponse.status, 201);
      const pending = (await pendingResponse.json()) as { accountId: string };
      const activation = await call('/identity/activation-request', {
        accountId: pending.accountId,
      });
      assert.equal(activation.status, 200);
      assert.deepEqual(await activation.json(), { status: 'blocked-custodian-not-provisioned' });
      for (const [id, scope, label] of [
        [included, installation, 'مشتری قابل مشاهده'],
        [foreign, randomUUID(), 'مشتری خارج محدوده'],
      ] as const)
        await db.owner.query(
          'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$2,$3,$4)',
          [installation, scope, id, label],
        );
      await db.owner.query(
        'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3)',
        [randomUUID(), randomUUID(), 'مشتری نصب دیگر'],
      );
      const warehouseActor = await h.app.identity.context(h.people.tokens.get('ACT-WH')!, 'ACT-WH');
      const receipt = completed(
        await h.app.command(JSON.stringify(receiptCommand()), warehouseActor),
        'accepted',
      );
      const receivedUnit = (receipt.result.data as { unitId: string }).unitId;
      const before = await db.counts();
      const ledgerBefore = await db.owner.query(
        'SELECT * FROM inventory.ledger WHERE installation_id=$1 ORDER BY ledger_id',
        [installation],
      );
      for (const module of supervisionModules) {
        const response = await call('/administration/supervision', { module, limit: 1 });
        assert.equal(response.status, 200, module);
        const json = (await response.json()) as {
          data: { module: string; items: unknown[] };
          readOnly: boolean;
          observation: { observedAt: string };
        };
        assert.equal(json.readOnly, true);
        assert.equal(json.data.module, module);
        assert.ok(json.data.items.length <= 1);
        assert.ok(Number.isFinite(Date.parse(json.observation.observedAt)));
        assert.equal(JSON.stringify(json).includes('password'), false);
      }
      const customerPage = (await (
        await call('/administration/supervision', { module: 'customers', search: 'مشتری' })
      ).json()) as { data: { items: { id: string }[] } };
      assert.ok(customerPage.data.items.some((row) => row.id === included));
      assert.equal(
        customerPage.data.items.some((row) => row.id === foreign),
        false,
      );
      assert.equal(customerPage.data.items.length, 1);
      const inventory = (await (
        await call('/administration/supervision', { module: 'inventory', search: receivedUnit })
      ).json()) as { data: { items: { id: string; onHandKg: string; reservedKg: string }[] } };
      assert.deepEqual(
        inventory.data.items.map((row) => ({
          id: row.id,
          onHandKg: row.onHandKg,
          reservedKg: row.reservedKg,
        })),
        [{ id: receivedUnit, onHandKg: '11', reservedKg: '0' }],
      );
      assert.deepEqual(
        await db.counts(),
        before,
        'Supervision must not create outcomes, audits or business facts',
      );
      assert.deepEqual(
        (
          await db.owner.query(
            'SELECT * FROM inventory.ledger WHERE installation_id=$1 ORDER BY ledger_id',
            [installation],
          )
        ).rows,
        ledgerBefore.rows,
      );
      const adminActor = await h.app.identity.context(h.people.tokens.get('ACT-SEC')!, 'ACT-SEC');
      assert.equal(
        (await h.app.command(JSON.stringify(receiptCommand()), adminActor)).status,
        'admission-denied',
      );
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-WH','' FROM identity.account WHERE installation_id=$1 AND username='receipt.act-sec'",
        [installation],
      );
      const mixedActor = await h.app.identity.context(h.people.tokens.get('ACT-SEC')!, 'ACT-WH');
      assert.equal(
        (await h.app.command(JSON.stringify(receiptCommand()), mixedActor)).status,
        'admission-denied',
        'An ACT-SEC account cannot select an additional WH grant to write',
      );
      assert.deepEqual(
        await db.counts(),
        { ...before, audits: before.audits + 2 },
        'Denied administrator writes must not persist outcomes or facts',
      );
      const denials = await db.owner.query<{ principal_subject: string; safe_details: unknown }>(
        "SELECT principal_subject,safe_details FROM kernel.audit_event WHERE installation_id=$1 AND event_kind='AUD-ISOLATION-DENY'",
        [installation],
      );
      assert.equal(denials.rows.length, 2);
      assert.ok(
        denials.rows.every((row) => row.principal_subject === adminActor.principal.subject),
      );
      assert.equal(JSON.stringify(denials.rows).includes('password'), false);
      assert.equal(
        (await call('/administration/supervision', { module: 'customers' }, other)).status,
        403,
      );
      assert.equal((await call('/administration/status', undefined, other)).status, 403);
      for (const value of [
        { module: 'sql' },
        { module: 'customers', limit: 51 },
        { module: 'customers', afterId: 'invalid' },
        { module: 'customers', command: 'DeleteCustomer' },
        { module: 'customers', search: 'a'.repeat(101) },
        { module: 'customers', search: '\u0000' },
      ])
        assert.equal((await call('/administration/supervision', value)).status, 400);
      assert.equal(
        (
          await call('/administration/supervision', { module: 'customers' }, admin, {
            'x-erp-csrf': '',
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call('/administration/supervision', { module: 'customers' }, admin, {
            'x-erp-role': 'ACT-SALES',
          })
        ).status,
        403,
      );
      assert.equal((await call('/administration/restore', {})).status, 404);
      assert.equal((await call('/administration/backup', {})).status, 404);
      const status = await call('/administration/status');
      assert.equal(status.status, 200);
      const health = (await status.json()) as {
        application: { status: string; version: string };
        backup: { status: string };
      };
      assert.deepEqual(health.application, { status: 'ready', version: '0.1.0' });
      assert.equal(health.backup.status, 'unavailable');
      assert.equal(JSON.stringify(health).includes('postgres'), false);
      await db.owner.query(
        'DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=(SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2) AND actor_role=$3',
        [installation, 'receipt.act-sec', 'ACT-SEC'],
      );
      assert.equal(
        (await call('/administration/supervision', { module: 'customers' })).status,
        403,
      );
    } finally {
      await h.app.stop();
    }
  });
});

void test('Administrator owner projections preserve real production, residual, scrap, dispatch and invoice facts', () =>
  withDatabase(async (db) => {
    const h = await historicalProductionApp(db);
    try {
      const work = await h.prepare();
      const completion = h.complete(work.ops[0]!, work.source, '110', '100', {
        residual: '5',
        scrap: '5',
      });
      completed(await h.run(completion.input, h.manager), 'accepted');
      const unit = await h.stock(),
        order = await h.order([unit]);
      const claim = await h.claim(order.orderId, order.itemId, unit);
      const ready = await h.ready(order.orderId, [claim.target.id]);
      completed(await h.app.command(JSON.stringify(ready.dispatch), h.ship), 'accepted');
      const salesSelf = await h.app.identity.session(h.people.tokens.get('first')!);
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-SALES','')",
        [installation, salesSelf.accountId],
      );
      const issuer = await h.app.identity.context(h.people.tokens.get('first')!, 'ACT-SALES');
      const invoice = invoiceCommand(order.orderId, h.people.customerId);
      completed(await h.app.command(JSON.stringify(invoice), issuer), 'accepted');
      const purchaser = await h.app.identity.context(
        h.warehouse.tokens.get('ACT-PROC')!,
        'ACT-PROC',
      );
      const purchase = purchaseCommand();
      completed(await h.app.command(JSON.stringify(purchase), purchaser), 'accepted');
      const proforma = proformaCommand(purchase.target.id);
      completed(await h.app.command(JSON.stringify(proforma), purchaser), 'accepted');
      const before = await db.counts();
      const tx = await db.transactions.begin('read-snapshot');
      try {
        const input = { limit: 50 };
        const production = await readAdministrationProduction(h.planner, tx.context, input);
        assert.ok(production.some((row) => row.id === work.orderId));
        const stations = await readAdministrationStations(h.planner, tx.context, input);
        assert.ok(
          stations.some((row) => row.id === work.ops[0] && row.station === 'HEAVY_ROLL_OPENER'),
        );
        const execution = await readAdministrationExecution(h.planner, tx.context, input);
        assert.ok(execution.some((row) => row.kind === 'OUTPUT' && row.kg === '100'));
        const residuals = await readAdministrationResiduals(h.planner, tx.context, input);
        assert.ok(residuals.some((row) => row.kind === 'RESIDUAL' && row.kg === '5'));
        assert.ok(residuals.some((row) => row.kind === 'SCRAP' && row.kg === '5'));
        const shipping = await readAdministrationShipping(h.planner, tx.context, input);
        const packages = await readAdministrationPackages(h.planner, tx.context, input);
        assert.ok(
          packages.some(
            (row) => row.id === ready.pack.target.id && row.shipmentId === ready.shipment.target.id,
          ),
        );
        const purchases = await readAdministrationCompletedPurchases(h.planner, tx.context, input);
        assert.ok(
          purchases.some(
            (row) =>
              row.id === purchase.target.id &&
              row.reference === purchase.payload.purchaseDocumentReference,
          ),
        );
        const proformas = await readAdministrationProformas(h.planner, tx.context, input);
        assert.ok(
          proformas.some(
            (row) => row.id === proforma.target.id && row.purchaseId === purchase.target.id,
          ),
        );
        assert.ok(
          shipping.some(
            (row) =>
              row.id === ready.shipment.target.id && row.state === 'DISPATCHED' && row.dispatchedAt,
          ),
        );
        const invoices = await readAdministrationInvoices(h.planner, tx.context, input);
        assert.ok(
          invoices.some(
            (row) =>
              row.id === invoice.target.id &&
              row.reference === invoice.payload.invoiceDocumentReference &&
              row.date === '2026-10-10',
          ),
        );
        await tx.commit();
      } finally {
        await tx.release();
      }
      assert.deepEqual(await db.counts(), before);
    } finally {
      await h.app.stop();
    }
  }));
