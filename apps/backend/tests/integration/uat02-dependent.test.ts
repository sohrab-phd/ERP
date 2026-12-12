import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../src/modules/identity/index.js';
import { withDatabase } from '../support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../support/browser-harness.js';
import { installation } from '../support/receipt-harness.js';

void test('customer master selection is available to each current scoped module role without foreign disclosure', async () => {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const current = randomUUID(),
        foreign = randomUUID();
      for (const [id, name] of [
        [current, 'UAT02 ALLOWED'],
        [foreign, 'UAT02 FOREIGN'],
      ])
        await db.owner.query(
          'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3)',
          [installation, id, name],
        );
      const hash = await hashPassword(browserTestPassword);
      for (const [role, route] of [
        ['ACT-SALES', '/sales/v1/customers/query'],
        ['ACT-SHIP', '/shipping/v1/customers/query'],
        ['ACT-PLAN', '/production/v1/customers/query'],
        ['ACT-OP', '/production-execution/v1/customers/query'],
      ] as const) {
        const account = randomUUID(),
          username = `uat02.selector.${role.slice(4).toLowerCase()}`;
        await db.owner.query(
          'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
          [installation, account, randomUUID(), username, hash],
        );
        await db.owner.query(
          'INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,$4)',
          [installation, account, role, current],
        );
        const headers = {
          origin: h.origin,
          'x-erp-browser': '1',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        };
        const login = await fetch(h.origin + '/ui-api/identity/login', {
          method: 'POST',
          headers,
          body: JSON.stringify({ username, password: browserTestPassword }),
        });
        assert.equal(login.status, 200, role);
        const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
        const session = await fetch(h.origin + '/ui-api/identity/session', {
          headers: { cookie, 'x-erp-browser': '1', 'sec-fetch-site': 'same-origin' },
        });
        assert.equal(session.status, 200, role);
        const csrf = ((await session.json()) as { browser: { csrf: string } }).browser.csrf;
        const response = await fetch(h.origin + '/ui-api' + route, {
          method: 'POST',
          headers: {
            ...headers,
            cookie,
            'x-erp-csrf': csrf,
            ...(role === 'ACT-OP' ? { 'x-erp-execution-role': 'ACT-OP' } : {}),
          },
          body: '{}',
        });
        assert.equal(response.status, 200, `${role} ${route}`);
        const body = (await response.json()) as { data?: { items?: unknown[] }; items?: unknown[] };
        const items = body.data?.items ?? body.items;
        assert.ok(Array.isArray(items), role);
        const text = JSON.stringify(items);
        assert.ok(text.includes(current), role);
        if (role !== 'ACT-OP') assert.ok(text.includes('UAT02 ALLOWED'), role);
        else assert.ok(!text.includes('UAT02 ALLOWED'), 'operator roster exposes only scope ID');
        assert.ok(!text.includes(foreign) && !text.includes('UAT02 FOREIGN'), role);
      }
    } finally {
      await h.app.stop();
    }
  });
});
