import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { GenealogyTrace } from '../../src/modules/genealogy/index.js';
import { withDatabase, type DatabaseFixture } from '../support/database-fixture.js';
import { mesBrowserHarness, mesAccounts, mesFacts } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { installation } from '../support/receipt-harness.js';

async function sourceDigests(db: DatabaseFixture) {
  const result: Record<string, unknown> = {};
  for (const table of [
    'production.production_order',
    'production.operation',
    'production.source_fact',
    'production.product_batch',
    'inventory.unit',
    'inventory.material_lot',
    'inventory.ledger',
    'inventory.balance',
    'inventory.production_origin',
    'shipping.package',
    'shipping.package_content',
    'shipping.shipment',
    'shipping.dispatch',
    'sales.sales_order',
    'kernel.command_outcome',
    'kernel.audit_event',
  ])
    result[table] = (
      await db.owner.query(
        `SELECT md5(coalesce(string_agg(to_jsonb(t)::text, '|' ORDER BY to_jsonb(t)::text), '')) AS digest FROM ${table} t`,
      )
    ).rows;
  return result;
}
async function browserSelf(response: Response) {
  assert.equal(response.status, 200);
  return (await response.json()) as { browser: { traceScopes: unknown }; traceScopes?: unknown };
}

void test('P5c session exposes only own current exact trace scopes without organizational or other-authority expansion', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const sales = h.client('sales.first');
      const seller = await sales.login();
      const scope = { actorRole: 'ACT-SALES', customerId: h.people.customerId };
      assert.deepEqual(
        (await browserSelf(await sales.call('/identity/session'))).browser.traceScopes,
        [scope],
      );
      const admin = h.fixture.warehouse.tokens.get('ACT-SEC')!;
      const whSelf = await h.app.identity.session(h.fixture.warehouse.tokens.get('ACT-WH')!);
      assert.deepEqual(
        (await browserSelf(await h.wh.call('/identity/session'))).browser.traceScopes,
        [],
      );
      await h.app.identity.setGrant(admin, {
        accountId: whSelf.accountId,
        actorRole: 'ACT-WH',
        customerScope: h.people.customerId,
        enabled: true,
      });
      await db.owner.query(
        'INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$3,$4,$5)',
        [installation, seller.accountId, randomUUID(), 'ACT-SEC', h.people.otherCustomerId],
      );
      assert.deepEqual(
        (await browserSelf(await h.wh.call('/identity/session'))).browser.traceScopes,
        [{ actorRole: 'ACT-WH', customerId: h.people.customerId }],
      );
      const safe = await browserSelf(await sales.call('/identity/session'));
      assert.deepEqual(safe.browser.traceScopes, [scope]);
      assert.equal(Object.hasOwn(safe, 'traceScopes'), false, 'Metadata has one browser-only home');
      await h.app.identity.setGrant(admin, {
        accountId: seller.accountId,
        actorRole: 'ACT-SALES',
        customerScope: h.people.customerId,
        enabled: false,
      });
      assert.deepEqual(
        (await browserSelf(await sales.call('/identity/session'))).browser.traceScopes,
        [],
      );
    } finally {
      await h.close();
    }
  }));

void test('P5c composed browser traces current MES output in both directions without changing source facts', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const f = await h.released(['PUNCH'], 'P5C-SYNTHETIC-COIL', '110');
      const operator = h.client('sales.' + mesAccounts[0]);
      await operator.login();
      for (const [command, payload] of [
        ['BeginStationInstruction', { revision: 1 }],
        [
          'ConfirmStationInstruction',
          {
            revision: 1,
            inputs: [{ unitId: f.source.unitId, kg: '110' }],
            output: { kg: '110' },
          },
        ],
      ] as const) {
        const response = await operator.call(
          '/production-execution/v1/commands',
          productionCommand(command, f.operations[0]!.id, payload),
          h.people.customerId,
          { 'x-erp-execution-role': 'ACT-OP' },
        );
        assert.equal(response.status, 200, JSON.stringify(await response.json()));
      }
      const outputId = (await mesFacts(db, f.orderId)).find((fact) => fact.kind === 'OUTPUT')!.data
        .unitId;
      assert.equal(typeof outputId, 'string');
      const sales = h.client('sales.first');
      await sales.login();
      const before = await sourceDigests(db);
      const trace = async (direction: string, root: string) => {
        const response = await sales.call(
          `/genealogy/${direction}/unit/${root}`,
          undefined,
          h.people.customerId,
          { 'x-erp-role': 'ACT-SALES' },
        );
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
        assert.equal(response.headers.get('cache-control'), 'no-store');
        return ((await response.json()) as { data: GenealogyTrace }).data;
      };
      const forward = await trace('forward', f.source.unitId);
      const backward = await trace('backward', outputId as string);
      for (const result of [forward, backward]) {
        assert.ok(result.nodes.some((node) => node.id === f.source.unitId));
        assert.ok(result.nodes.some((node) => node.id === outputId));
        const edge = result.edges.find((edge) => edge.kind === 'OUTPUT');
        assert.equal(edge?.kg, '110');
        assert.equal(edge?.kgMeaning, 'RESULT_TOTAL');
        assert.doesNotMatch(
          JSON.stringify(result),
          /"(?:binding|orderBinding|token|password|issuer|subject)"/u,
        );
      }
      assert.deepEqual(await sourceDigests(db), before);
    } finally {
      await h.close();
    }
  }));

void test('P5c browser enforces exact customer grants, selected role, CSRF, opaque absence and current revocation', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const f = await h.released(['PUNCH'], 'P5C-ISOLATION-COIL', '110');
      // Station start is operational context; material trace appears after measured confirmation.
      const operator = h.client('sales.' + mesAccounts[0]);
      await operator.login();
      const begun = await operator.call(
        '/production-execution/v1/commands',
        productionCommand('BeginStationInstruction', f.operations[0]!.id, { revision: 1 }),
        h.people.customerId,
        { 'x-erp-execution-role': 'ACT-OP' },
      );
      assert.equal(begun.status, 200, JSON.stringify(await begun.json()));
      const sales = h.client('sales.first');
      await sales.login();
      const orderPath = `/genealogy/forward/sales_order/${f.demand.orderId}`;
      const call = (
        path = orderPath,
        customer = h.people.customerId,
        headers: Record<string, string> = {},
      ) => sales.call(path, undefined, customer, { 'x-erp-role': 'ACT-SALES', ...headers });
      assert.equal(
        (await call()).status,
        404,
        'No material source facts exist before confirmation',
      );
      const confirmed = await operator.call(
        '/production-execution/v1/commands',
        productionCommand('ConfirmStationInstruction', f.operations[0]!.id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          output: { kg: '110' },
        }),
        h.people.customerId,
        { 'x-erp-execution-role': 'ACT-OP' },
      );
      assert.equal(confirmed.status, 200, JSON.stringify(await confirmed.json()));
      const before = await sourceDigests(db);
      assert.equal((await call()).status, 200);
      for (const headers of [
        { 'x-erp-role': 'ACT-PLAN' },
        { 'x-erp-role': 'ACT-WH' },
        { 'x-erp-csrf': '' },
        { origin: 'https://foreign.invalid' },
      ])
        assert.equal((await call(orderPath, h.people.customerId, headers)).status, 403);
      assert.equal((await call(orderPath, h.people.otherCustomerId)).status, 403);
      const foreign = h.client('sales.foreign');
      await foreign.login();
      const hidden = await foreign.call(orderPath, undefined, h.people.otherCustomerId, {
        'x-erp-role': 'ACT-SALES',
      });
      const absent = await call('/genealogy/forward/sales_order/' + randomUUID());
      assert.equal(hidden.status, 404);
      assert.equal(absent.status, 404);
      assert.deepEqual(await hidden.json(), await absent.json());
      const wh = h.wh;
      assert.equal(
        (await wh.call(orderPath, undefined, { 'x-customer-id': h.people.customerId })).status,
        403,
        'Organization WH alone must not become an exact customer trace grant',
      );
      assert.equal(
        (await call(orderPath, h.people.customerId, { 'x-erp-role': 'ACT-SEC' })).status,
        403,
      );
      const self = await h.app.identity.session(h.people.tokens.get('first')!);
      await h.app.identity.setGrant(h.fixture.warehouse.tokens.get('ACT-SEC')!, {
        accountId: self.accountId,
        actorRole: 'ACT-SALES',
        customerScope: h.people.customerId,
        enabled: false,
      });
      assert.equal((await call()).status, 403);
      assert.deepEqual(await sourceDigests(db), before);
    } finally {
      await h.close();
    }
  }));
