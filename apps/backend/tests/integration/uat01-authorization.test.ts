import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { hashPassword, humanRoles } from '../../src/modules/identity/index.js';
import { withDatabase } from '../support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../support/browser-harness.js';
import { installation } from '../support/receipt-harness.js';

void test('all development roles meet representative cross-module browser and backend authorization boundaries', async () => {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const passwordHash = await hashPassword(browserTestPassword);
      const customer = randomUUID();
      const roles = humanRoles;
      for (const role of roles) {
        const account = randomUUID();
        const username = `uat.matrix.${role.slice(4).toLowerCase()}`;
        await db.owner.query(
          'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
          [installation, account, randomUUID(), username, passwordHash],
        );
        const scopes = role === 'ACT-CUST' ? [customer] : [''];
        if (['ACT-SALES', 'ACT-SHIP', 'ACT-PLAN', 'ACT-OP', 'ACT-WH', 'ACT-SEC'].includes(role))
          scopes.push(customer);
        for (const scope of scopes) {
          await db.owner.query(
            'INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,$4)',
            [installation, account, role, scope],
          );
        }
        const login = await fetch(h.origin + '/ui-api/identity/login', {
          method: 'POST',
          headers: {
            origin: h.origin,
            'x-erp-browser': '1',
            'sec-fetch-site': 'same-origin',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ username, password: browserTestPassword }),
        });
        assert.equal(login.status, 200, role);
        const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
        const self = await fetch(h.origin + '/ui-api/identity/session', {
          headers: { cookie, 'x-erp-browser': '1', 'sec-fetch-site': 'same-origin' },
        });
        assert.equal(self.status, 200, role);
        const { browser } = (await self.json()) as { browser: { csrf: string } };
        const routes = [
          {
            path: '/identity/account-query',
            body: { username },
            header: undefined,
            allowed: ['ACT-SEC'],
          },
          {
            path: '/purchasing/inbound-catalogues/query',
            body: { catalogue: 'COLOR' },
            header: 'ACT-PROC',
            allowed: ['ACT-PROC'],
          },
          { path: '/inventory/v1/units/query', body: {}, header: 'ACT-WH', allowed: ['ACT-WH'] },
          {
            path: '/sales/v1/orders/query',
            body: {},
            header: undefined,
            allowed: ['ACT-SALES'],
            customer,
          },
          {
            path: '/reservations/v1/query',
            body: {},
            header: undefined,
            allowed: ['ACT-SALES'],
            customer,
          },
          {
            path: '/reservations/v1/commands',
            body: {},
            header: undefined,
            allowed: ['ACT-SALES'],
            customer,
            allowedStatus: 400,
          },
          {
            path: '/shipping/v1/customers/query',
            body: {},
            header: undefined,
            allowed: ['ACT-SHIP'],
          },
          {
            path: '/production/v1/customers/query',
            body: {},
            header: undefined,
            allowed: ['ACT-PLAN'],
          },
          {
            path: '/production-execution/v1/customers/query',
            body: {},
            header: undefined,
            allowed: ['ACT-OP'],
            executionRole: 'ACT-OP',
          },
        ];
        for (const route of routes) {
          const response = await fetch(h.origin + '/ui-api' + route.path, {
            method: 'POST',
            headers: {
              origin: h.origin,
              cookie,
              'x-erp-browser': '1',
              'sec-fetch-site': 'same-origin',
              'x-erp-csrf': browser.csrf,
              'content-type': 'application/json',
              ...(route.header ? { 'x-erp-role': route.header } : {}),
              ...('customer' in route ? { 'x-customer-id': route.customer } : {}),
              ...('executionRole' in route ? { 'x-erp-execution-role': route.executionRole } : {}),
            },
            body: JSON.stringify(route.body),
          });
          assert.equal(
            response.status,
            route.allowed.includes(role)
              ? 'allowedStatus' in route
                ? route.allowedStatus
                : 200
              : 403,
            `${role} ${route.path}`,
          );
        }
        const token = (await h.app.identity.login(username, browserTestPassword)).token;
        const trace = '/genealogy/forward/unit/' + randomUUID();
        const traceBrowser = await fetch(h.origin + '/ui-api' + trace, {
          headers: {
            cookie,
            'x-erp-browser': '1',
            'sec-fetch-site': 'same-origin',
            'x-erp-csrf': browser.csrf,
            'x-erp-role': 'ACT-SALES',
            'x-customer-id': customer,
          },
        });
        assert.equal(
          traceBrowser.status,
          role === 'ACT-SALES' ? 404 : 403,
          `${role} genealogy browser`,
        );
        const traceBearer = await fetch(h.origin + trace, {
          headers: { authorization: `Bearer ${token}`, 'x-customer-id': customer },
        });
        assert.equal(
          traceBearer.status,
          ['ACT-SALES', 'ACT-WH', 'ACT-SEC'].includes(role) ? 404 : 403,
          `${role} genealogy backend`,
        );
        const financeBrowser = await fetch(
          h.origin + '/ui-api/finance/invoice-evidence/' + randomUUID(),
          {
            headers: {
              cookie,
              'x-erp-browser': '1',
              'sec-fetch-site': 'same-origin',
              'x-erp-csrf': browser.csrf,
              'x-erp-role': 'ACT-FIN',
            },
          },
        );
        assert.equal(
          financeBrowser.status,
          role === 'ACT-FIN' ? 404 : 403,
          `${role} finance browser`,
        );
        for (const [path, selector, allowed, method, body] of [
          [
            '/purchasing/inbound-catalogues/query',
            'ACT-PROC',
            ['ACT-PROC'],
            'POST',
            JSON.stringify({ catalogue: 'COLOR' }),
          ],
          ['/finance/invoice-evidence/' + randomUUID(), 'ACT-FIN', ['ACT-FIN'], 'GET', undefined],
        ] as const) {
          const response = await fetch(h.origin + path, {
            method,
            headers: {
              authorization: `Bearer ${token}`,
              'x-erp-role': selector,
              ...(body ? { 'content-type': 'application/json' } : {}),
            },
            ...(body ? { body } : {}),
          });
          assert.equal(
            response.status,
            allowed.includes(role as never) ? (method === 'GET' ? 404 : 200) : 403,
            `${role} ${path}`,
          );
        }
      }
      const scopedSec = randomUUID();
      await db.owner.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
        [installation, scopedSec, randomUUID(), 'uat.scoped.sec', passwordHash],
      );
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-SEC',$3)",
        [installation, scopedSec, customer],
      );
      const scopedToken = (await h.app.identity.login('uat.scoped.sec', browserTestPassword)).token;
      const scopedAdmin = await fetch(h.origin + '/identity/account-query', {
        method: 'POST',
        headers: { authorization: `Bearer ${scopedToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'uat.scoped.sec' }),
      });
      assert.equal(scopedAdmin.status, 403, 'customer-scoped security cannot administer');
    } finally {
      await h.app.stop();
    }
  });
});
