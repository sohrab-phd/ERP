import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

await validateTestDatabase();
const output = resolve('artifacts/tests/man0106a-single-role');
mkdirSync(output, { recursive: true });
const result = { complete: false, browser: '', checks: [] };
await withDatabase(async (db) => {
  const h = await browserHarness(db);
  let browser;
  try {
    const hash = (
      await db.owner.query(
        'SELECT password_hash FROM identity.account WHERE installation_id=$1 LIMIT 1',
        [installation],
      )
    ).rows[0].password_hash;
    const roleless = randomUUID(),
      operator = randomUUID(),
      customer = randomUUID(),
      customer2 = randomUUID();
    for (const [id, username] of [
      [roleless, 'roleless.test'],
      [operator, 'operator.test'],
    ])
      await db.owner.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash,display_name) VALUES($1,$2,$3,$4,$5,$6)',
        [installation, id, randomUUID(), username, hash, 'کاربر آزمون'],
      );
    await db.owner.query(
      'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3)',
      [installation, customer, 'مشتری آزمون'],
    );
    for (const scope of [customer, customer2])
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-OP',$3)",
        [installation, operator, scope],
      );
    await db.owner.query(
      "INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$1,$2,'PUNCH')",
      [installation, operator],
    );
    const oldSession = (await h.app.identity.login('operator.test', browserTestPassword)).token;
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    result.browser = browser.version;
    const { cdp } = browser,
      a = p5aActions(cdp);
    const inspect = (s) => cdp.evaluate(s);
    const contains = (selector, value) =>
      p5aUntil(
        () =>
          inspect(
            `document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(value)})`,
          ),
        'Expected account information',
      );
    await a.wait('#username');
    await a.value('#username', 'receipt.act-sec');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await a.wait('#admin-nav-users');
    await a.click('#admin-nav-users');
    await a.wait('#admin-user-search');
    const open = async (name) => {
      await a.value('#admin-user-search', name);
      await a.click('.admin-filters button[type=submit]');
      await contains('.admin-table', name);
      await a.click('.admin-table tbody tr:first-child td:last-child button');
      await a.wait('#admin-tab-access');
      await a.click('#admin-tab-access');
    };
    const choose = async (role) => {
      await inspect("document.querySelector('#admin-grant-role').closest('details').open=true");
      await a.value('#admin-grant-role', role, 'change');
      await a.value('#admin-scope-kind', 'organization', 'change');
      await a.click('#admin-grant');
      await a.wait('#admin-confirm');
    };
    const waitForRefresh = () =>
      p5aUntil(
        () => inspect("!document.querySelector('#admin-account').closest('fieldset').disabled"),
        'Account refresh',
      );
    await open('roleless.test');
    assert.equal(await inspect("document.querySelector('#admin-scope-kind').disabled"), true);
    assert.equal(await inspect("document.querySelector('#admin-disposition')===null"), true);
    assert.equal(await inspect("document.querySelector('#admin-grant').disabled"), true);
    assert.equal(
      await inspect("!!document.querySelector('#admin-grant-role option[value=ACT-CUST]')"),
      false,
    );
    assert.equal(
      await inspect(
        "document.querySelector('#admin-panel-access').textContent.includes('ایستگاه‌های ثبت‌شده')",
      ),
      false,
    );
    assert.equal(
      await inspect(
        "document.querySelector('#admin-panel-access').textContent.includes('اختیارهای مؤثر')",
      ),
      false,
    );
    await inspect("document.querySelector('#admin-grant-role').closest('details').open=true");
    await a.value('#admin-grant-role', 'ACT-WH', 'change');
    await a.value('#admin-scope-kind', 'customer', 'change');
    await a.value('#admin-customer-search', 'مشتری', 'input');
    await a.click('#admin-customer-find');
    await p5aUntil(
      () =>
        inspect(`!!document.querySelector('#admin-customer-select option[value="${customer}"]')`),
      'Customer search',
    );
    await a.value('#admin-customer-select', customer, 'change');
    assert.equal(await inspect("document.querySelector('#admin-grant').disabled"), false);
    await a.value('#admin-customer-search', 'یافت نمیشود', 'input');
    await a.click('#admin-customer-find');
    assert.equal(await inspect("document.querySelector('#admin-grant').disabled"), true);
    assert.equal(await inspect("document.querySelector('#admin-customer').value"), '');
    await choose('ACT-WH');
    assert.ok(
      await inspect(
        "document.querySelector('#admin-confirm').parentElement.textContent.includes('نشست')",
      ),
    );
    await a.click('#admin-confirm');
    await p5aUntil(
      async () =>
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM identity.role_grant WHERE account_id=$1',
            [roleless],
          )
        ).rows[0].n === 1,
      'Role assigned',
    );
    await waitForRefresh();
    await a.value('#admin-grant-role', 'ACT-WH', 'change');
    await a.value('#admin-scope-kind', 'organization', 'change');
    assert.equal(await inspect("document.querySelector('#admin-grant').disabled"), true);
    assert.ok(
      await inspect("document.querySelector('#admin-grant').textContent.includes('افزودن دسترسی')"),
    );
    await choose('ACT-PROC');
    assert.ok(
      await inspect(
        "document.querySelector('#admin-confirm').parentElement.textContent.includes('جایگزین')",
      ),
    );
    assert.ok(
      await inspect(
        "document.querySelector('#admin-confirm').parentElement.textContent.includes('دسترسی‌های ایستگاهی')",
      ),
    );
    await a.click('#admin-confirm');
    await p5aUntil(
      async () =>
        (
          await db.owner.query('SELECT actor_role FROM identity.role_grant WHERE account_id=$1', [
            roleless,
          ])
        ).rows[0]?.actor_role === 'ACT-PROC',
      'Role replacement completed',
    );
    await waitForRefresh();
    assert.deepEqual(
      (
        await db.owner.query('SELECT actor_role FROM identity.role_grant WHERE account_id=$1', [
          roleless,
        ])
      ).rows.map((r) => r.actor_role),
      ['ACT-PROC'],
    );
    await a.click('.admin-grant-revoke');
    await a.wait('#admin-confirm');
    await a.click('#admin-confirm');
    await p5aUntil(
      async () =>
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM identity.role_grant WHERE account_id=$1',
            [roleless],
          )
        ).rows[0].n === 0,
      'Role revoked',
    );
    await waitForRefresh();
    await a.click('#admin-back-to-users');
    await a.wait('#admin-user-search');
    await open('operator.test');
    await contains('#admin-panel-access', 'اجرای تولید');
    await choose('ACT-WH');
    assert.ok(
      await inspect(
        "document.querySelector('#admin-confirm').parentElement.textContent.includes('دسترسی‌های ایستگاهی')",
      ),
    );
    await a.click('#admin-confirm');
    await p5aUntil(
      async () =>
        (
          await db.owner.query('SELECT actor_role FROM identity.role_grant WHERE account_id=$1', [
            operator,
          ])
        ).rows[0]?.actor_role === 'ACT-WH',
      'Operator role replaced',
    );
    await waitForRefresh();
    assert.equal(
      (
        await db.owner.query(
          'SELECT count(*)::int AS n FROM identity.role_grant WHERE account_id=$1',
          [operator],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await db.owner.query(
          'SELECT count(*)::int AS n FROM identity.operator_station_grant WHERE account_id=$1',
          [operator],
        )
      ).rows[0].n,
      0,
    );
    await assert.rejects(h.app.identity.context(oldSession, 'ACT-OP', customer));
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: false,
    });
    assert.equal(await inspect('document.documentElement.scrollWidth <= innerWidth+1'), true);
    await inspect(
      "document.querySelector('.admin-account-summary').scrollIntoView({block:'start'})",
    );
    const shot = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(output, 'details-mobile.png'), Buffer.from(shot.data, 'base64'));
    result.checks.push(
      'Roleless assignment, explicit atomic role replacement, revocation, dependent station cleanup, revoked session, disabled scope and responsive view',
    );
    result.complete = true;
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
writeFileSync(resolve(output, 'receipt.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
