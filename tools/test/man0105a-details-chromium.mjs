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
const output = resolve('artifacts/tests/man0105a-details');
mkdirSync(output, { recursive: true });
const receipt = { complete: false, browser: '', checks: [] };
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
    const noRole = randomUUID(),
      multi = randomUUID(),
      customer = randomUUID();
    for (const [id, username] of [
      [noRole, 'details.empty'],
      [multi, 'details.multi'],
    ])
      await db.owner.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash,display_name) VALUES($1,$2,$3,$4,$5,$6)',
        [installation, id, randomUUID(), username, hash, 'کاربر آزمون'],
      );
    for (const role of ['ACT-OP', 'ACT-PLAN'])
      await db.owner.query(
        'INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,$4)',
        [installation, multi, role, customer],
      );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope,production_disposition) VALUES($1,$2,$1,'ACT-PLAN','',false)",
      [installation, multi],
    );
    await db.owner.query(
      'INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$1,$2,$3)',
      [installation, noRole, 'PUNCH'],
    );
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    receipt.browser = browser.version;
    const { cdp } = browser,
      a = p5aActions(cdp);
    const inspect = (s) => cdp.evaluate(s);
    const visible = (s) =>
      inspect(`!!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
    const text = (selector, value) =>
      p5aUntil(
        () =>
          inspect(
            `document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(value)})`,
          ),
        'Expected account details',
      );
    await a.wait('#username');
    await a.value('#username', 'receipt.act-sec');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await a.wait('#admin-nav-users');
    await a.click('#admin-nav-users');
    await a.wait('#admin-user-search');
    await cdp.evaluate(
      `(()=>{const original=fetch.bind(window);window.__historyRequests=0;window.fetch=(path,init)=>{if(String(path).endsWith('/identity/account-history'))window.__historyRequests++;return original(path,init);};})()`,
    );
    const open = async (name) => {
      await a.value('#admin-user-search', name);
      await a.click('.admin-filters button[type=submit]');
      await text('.admin-table', name);
      await a.click('.admin-table tbody tr:first-child td:last-child button');
      await a.wait('#admin-tab-profile');
    };
    await open('details.empty');
    assert.equal(
      await inspect('window.__historyRequests'),
      0,
      'Detailed history is loaded on demand',
    );
    assert.equal(await visible('#admin-profile-name'), false, 'Profile starts read-only');
    assert.equal(await inspect("document.querySelectorAll('[role=tab]').length"), 4);
    assert.equal(
      await inspect("document.querySelector('#admin-tab-profile').getAttribute('aria-selected')"),
      'true',
    );
    await inspect("document.querySelector('#admin-tab-profile').focus()");
    await cdp.call('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'ArrowLeft',
      code: 'ArrowLeft',
      windowsVirtualKeyCode: 37,
    });
    await cdp.call('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'ArrowLeft',
      code: 'ArrowLeft',
      windowsVirtualKeyCode: 37,
    });
    assert.equal(await inspect('document.activeElement.id'), 'admin-tab-access');
    assert.equal(
      await inspect("document.querySelector('#admin-tab-access').getAttribute('aria-selected')"),
      'true',
    );
    await a.click('#admin-tab-profile');
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    let screenshot = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(output, 'details-desktop.png'), Buffer.from(screenshot.data, 'base64'));
    await a.click('#admin-profile-edit');
    await a.value('#admin-profile-username', 'bad name');
    await a.click('.admin-profile-form button[type=submit]');
    assert.equal(
      await inspect("document.querySelector('#admin-profile-username').validity.valid"),
      false,
    );
    await a.value('#admin-profile-username', 'details.corrected');
    await a.value('#admin-profile-name', 'نام ویرایش شده');
    await a.click('.admin-profile-form button[type=submit]');
    await a.wait('#admin-confirm');
    await a.click('#admin-confirm');
    await text('.admin-account-summary', 'details.corrected');
    assert.equal(
      (await db.owner.query('SELECT username FROM identity.account WHERE account_id=$1', [noRole]))
        .rows[0].username,
      'details.corrected',
    );
    const responses = [];
    cdp.on('Page.javascriptDialogOpening', () => {
      void cdp.call('Page.handleJavaScriptDialog', { accept: responses.shift() === true });
    });
    await a.click('#admin-profile-edit');
    await a.value('#admin-profile-username', 'bad name');
    await a.click('#admin-profile-save');
    responses.push(true);
    await a.click('#admin-profile-cancel');
    await a.click('#admin-profile-edit');
    assert.equal(
      await inspect("document.querySelector('#admin-profile-username').validity.valid"),
      true,
      'Reopening resets validation',
    );
    await a.value('#admin-profile-username', 'receipt.act-wh');
    await a.click('#admin-profile-save');
    await a.wait('#admin-confirm');
    await a.click('#admin-confirm');
    await text('#admin-status', 'تغییر انجام نشد');
    assert.equal(
      (await db.owner.query('SELECT username FROM identity.account WHERE account_id=$1', [noRole]))
        .rows[0].username,
      'details.corrected',
      'Duplicate username rejected without mutation',
    );
    await a.value('#admin-profile-name', 'ذخیره نشده');
    responses.push(false);
    await a.click('#admin-tab-access');
    assert.equal(
      await visible('#admin-profile-name'),
      true,
      'Cancel navigation keeps unsaved edit',
    );
    responses.push(true);
    await a.click('#admin-tab-access');
    assert.equal(await visible('#admin-profile-name'), false);
    assert.equal(await visible('#admin-station'), false, 'No role cannot add stations');
    assert.equal(
      await inspect(
        "document.querySelector('#admin-panel-access').textContent.includes('بدون نقش اجرای تولید')",
      ),
      true,
      'Inconsistent existing station remains visible',
    );
    await a.click('.admin-station-revoke');
    await a.wait('#admin-confirm');
    await a.click('#admin-confirm');
    await p5aUntil(
      async () =>
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM identity.operator_station_grant WHERE account_id=$1',
            [noRole],
          )
        ).rows[0].n === 0,
      'Inconsistent station revoked',
    );
    await p5aUntil(
      () => inspect("!document.querySelector('#admin-account').closest('fieldset').disabled"),
      'Station refresh completed',
    );
    assert.equal(await inspect("document.querySelector('#admin-grant-role').value"), '');
    assert.equal(await inspect("document.querySelector('#admin-scope-kind').value"), '');
    await a.value('#admin-grant-role', 'ACT-PLAN', 'change');
    assert.equal(await visible('#admin-disposition'), true);
    assert.equal(await visible('#admin-customer-select'), false);
    await a.value('#admin-scope-kind', 'customer', 'change');
    assert.equal(await visible('#admin-customer-select'), true);
    await a.value('#admin-grant-role', 'ACT-WH', 'change');
    assert.equal(await visible('#admin-disposition'), false);
    assert.equal(await inspect("document.querySelector('#admin-scope-kind').value"), '');
    await a.click('#admin-tab-security');
    assert.equal(await visible('#admin-history'), false);
    assert.equal(await visible('#admin-disable'), true);
    assert.equal(await visible('#admin-enable'), false);
    assert.equal(await visible('#admin-lock'), true);
    await inspect("document.querySelector('#admin-force-password').closest('details').open=true");
    assert.equal(await visible('#admin-force-password'), true);
    assert.equal(await visible('#admin-recovery-request'), true);
    await a.click('#admin-tab-activity');
    assert.equal(await visible('#admin-force-password'), false);
    await inspect("document.querySelector('#admin-history').closest('details').open=true");
    await a.click('#admin-history');
    await text('#admin-panel-activity', 'نشست‌های جاری');
    assert.equal(
      await inspect('window.__historyRequests'),
      1,
      'Detailed history is fetched only when requested',
    );
    await a.click('#admin-back-to-users');
    await a.wait('#admin-user-search');
    await open('details.multi');
    await a.click('#admin-tab-access');
    assert.equal(
      await inspect(
        "document.querySelector('#admin-panel-access').textContent.includes('اجرای تولید') && document.querySelector('#admin-panel-access').textContent.includes('برنامه‌ریزی')",
      ),
      true,
    );
    await inspect("document.querySelector('#admin-grant-role').closest('details').open=true");
    await a.value('#admin-grant-role', 'ACT-PLAN', 'change');
    await a.value('#admin-scope-kind', 'organization', 'change');
    await a.value('#admin-disposition', 'true', 'change');
    await a.click('#admin-grant');
    await text('#admin-status', 'قبلاً ثبت شده');
    assert.equal(
      await inspect("document.querySelector('#admin-confirm')===null"),
      true,
      'Duplicate false-to-true is not presented as saved',
    );
    await db.owner.query(
      "UPDATE identity.role_grant SET production_disposition=true WHERE account_id=$1 AND actor_role='ACT-PLAN' AND customer_scope=''",
      [multi],
    );
    await a.click('#admin-back-to-users');
    await a.wait('#admin-user-search');
    await open('details.multi');
    await a.click('#admin-tab-access');
    await inspect("document.querySelector('#admin-grant-role').closest('details').open=true");
    await a.value('#admin-grant-role', 'ACT-PLAN', 'change');
    await a.value('#admin-scope-kind', 'organization', 'change');
    await a.value('#admin-disposition', 'false', 'change');
    await a.click('#admin-grant');
    await text('#admin-status', 'قبلاً ثبت شده');
    assert.equal(
      await inspect("document.querySelector('#admin-confirm')===null"),
      true,
      'Duplicate true-to-false is not presented as saved',
    );
    await inspect("document.querySelector('#admin-panel-access details:last-of-type').open=true");
    assert.equal(
      await visible('#admin-station'),
      true,
      'Customer-scoped execution role allows station form',
    );
    assert.equal(await inspect("document.querySelector('#admin-station').value"), '');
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
    screenshot = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(output, 'details-mobile.png'), Buffer.from(screenshot.data, 'base64'));
    const before = (
      await db.owner.query(
        'SELECT count(*)::int AS n FROM identity.role_grant WHERE account_id=$1',
        [multi],
      )
    ).rows[0].n;
    await a.click('#admin-panel-access ul li button');
    await a.wait('#admin-confirm');
    await a.click('#admin-confirm');
    await p5aUntil(
      async () =>
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM identity.role_grant WHERE account_id=$1',
            [multi],
          )
        ).rows[0].n ===
        before - 1,
      'Role revocation persisted',
    );
    await p5aUntil(
      () => inspect("!document.querySelector('#admin-account').closest('fieldset').disabled"),
      'Role refresh completed',
    );
    await a.click('#admin-back-to-users');
    await a.wait('#admin-user-search');
    await db.owner.query(
      'INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$1,$2,$3)',
      [installation, noRole, 'PUNCH'],
    );
    await cdp.evaluate(
      `(()=>{const original=fetch.bind(window);window.fetch=(path,init)=>String(path).endsWith('/identity/assignment-catalog')?Promise.resolve(new Response('{}',{status:503,headers:{'content-type':'application/json'}})):original(path,init);})()`,
    );
    await open('details.corrected');
    await text('#admin-status', 'در دسترس نیست');
    await a.click('#admin-tab-access');
    assert.equal(
      await inspect("document.querySelector('#admin-grant-role').closest('form').inert"),
      true,
      'Unavailable catalog blocks assignment',
    );
    assert.equal(
      await inspect("document.querySelector('#admin-panel-access').textContent.includes('PUNCH')"),
      true,
      'Existing station remains visible when catalog unavailable',
    );
    receipt.checks.push(
      'Profile edit invalid-to-valid persistence and unsaved guards; unselected scope, planning-specific flag, customer picker; inconsistent station visibility and scoped execution; tabs and responsive reflow',
    );
    receipt.complete = true;
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
writeFileSync(resolve(output, 'receipt.json'), JSON.stringify(receipt, null, 2));
console.log(JSON.stringify(receipt));
