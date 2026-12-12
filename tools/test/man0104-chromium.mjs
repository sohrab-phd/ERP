import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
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
const output = resolve('artifacts/tests/man0104');
mkdirSync(output, { recursive: true });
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
    for (let i = 0; i < 53; i++)
      await db.owner.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash,display_name) VALUES($1,$2,$3,$4,$5,$6)',
        [
          installation,
          randomUUID(),
          randomUUID(),
          `qa.user.${String(i).padStart(3, '0')}`,
          hash,
          i === 0 ? 'qa.user.000' : `کاربر آزمون ${i}`,
        ],
      );
    await db.owner.query(
      "UPDATE identity.account SET enabled=false,enrollment_pending=true,password_change_required=true,locked=true WHERE installation_id=$1 AND username='qa.user.002'",
      [installation],
    );
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    const contains = (s, t) =>
      p5aUntil(
        () =>
          cdp.evaluate(
            `document.querySelector(${JSON.stringify(s)})?.textContent.includes(${JSON.stringify(t)})`,
          ),
        'Expected ' + t,
      );
    await a.wait('#username');
    await a.value('#username', 'receipt.act-sec');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await a.wait('#admin-nav-users');
    await a.click('#admin-nav-users');
    await a.wait('.admin-table');
    assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
    await cdp.evaluate("document.querySelector('#admin-user-search').focus()");
    await cdp.call('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
    });
    await cdp.call('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
    });
    assert.equal(await cdp.evaluate('document.activeElement.id'), 'admin-user-filter');
    const desktop = await cdp.evaluate(
      `(()=>{const p=['#admin-user-search','#admin-user-filter','.admin-filters button[type=submit]','#admin-filter-reset'].map(s=>document.querySelector(s).getBoundingClientRect());return p.map(x=>Math.round(x.top));})()`,
    );
    assert.ok(
      Math.max(...desktop) - Math.min(...desktop) < 50,
      'Desktop controls must share a horizontal row',
    );
    await contains('.admin-page-body', 'صفحهٔ بعد');
    await cdp.evaluate(
      "[...document.querySelectorAll('.admin-page-body button')].find(x=>x.textContent.includes('صفحهٔ بعد')).click()",
    );
    await contains('.admin-page-body', 'صفحهٔ قبل');
    await cdp.evaluate(
      "[...document.querySelectorAll('.admin-page-body button')].find(x=>x.textContent.includes('صفحهٔ قبل')).click()",
    );
    await p5aUntil(
      () =>
        cdp.evaluate(
          "!!document.querySelector('.admin-table')&&!document.querySelector('.admin-filters button[type=submit]').disabled",
        ),
      'First page reloaded',
    );
    await a.value('#admin-user-search', 'qa.user.000');
    await a.click('.admin-filters button[type=submit]');
    await contains('.admin-table', 'qa.user.000');
    assert.equal(
      await cdp.evaluate(
        "[...document.querySelectorAll('.admin-table tbody tr')].find(r=>r.textContent.includes('qa.user.000')).querySelectorAll('bdi').length",
      ),
      1,
    );
    await a.value('#admin-user-search', 'qa.user.002');
    await a.click('.admin-filters button[type=submit]');
    await contains('.admin-table', 'qa.user.002');
    for (const label of ['غیرفعال', 'قفل‌شده', 'در انتظار فعال‌سازی', 'تغییر رمز الزامی'])
      await contains('.admin-table', label);
    await a.value('#admin-user-search', 'qa.user.001');
    await a.click('.admin-filters button[type=submit]');
    await contains('.admin-table', 'qa.user.001');
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('.admin-table tbody tr').querySelectorAll('bdi').length",
      ),
      2,
    );
    await a.value('#admin-user-search', 'unfindable-matching-account');
    await a.click('.admin-filters button[type=submit]');
    await contains('.admin-page-body', 'پیدا نشد');
    await a.click('#admin-filter-reset');
    await a.wait('.admin-table');
    await p5aUntil(
      () => cdp.evaluate("!document.querySelector('.admin-filters button[type=submit]').disabled"),
      'Filter reset completed',
    );
    await cdp.evaluate(
      `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{if(String(path).endsWith('/identity/account-list')){window.fetch=original;await new Promise(r=>window.__releaseDirectory=r);}return original(path,init);};})()`,
    );
    await a.click('.admin-filters button[type=submit]');
    await contains('.admin-page-body', 'در حال دریافت کاربران');
    await cdp.evaluate('window.__releaseDirectory()');
    await a.wait('.admin-table');
    await cdp.evaluate(
      `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{if(String(path).endsWith('/identity/account-list')){window.fetch=original;throw new TypeError('controlled directory outage');}return original(path,init);};})()`,
    );
    await a.click('.admin-filters button[type=submit]');
    await contains('.admin-page-body', 'فهرست کاربران دریافت نشد');
    assert.equal(await cdp.evaluate("document.querySelector('.admin-table')===null"), true);
    await a.click('.admin-filters button[type=submit]');
    await a.wait('.admin-table');
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: false,
    });
    assert.ok(await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1'));
    const narrow = await cdp.evaluate(
      `(()=>{const p=['#admin-user-search','#admin-user-filter','.admin-filters button[type=submit]','#admin-filter-reset'].map(s=>document.querySelector(s).getBoundingClientRect());return p.map(x=>Math.round(x.top));})()`,
    );
    assert.ok(new Set(narrow).size === 4, 'Narrow controls must stack');
    await a.click('#admin-nav-create-user');
    await a.wait('#admin-create');
    await a.value('#admin-display-name', 'کارمند آزمون');
    await a.value('#admin-new-username', 'employee.test');
    await a.value('#admin-initial-password', 'Synthetic first password 987');
    await a.value('#admin-password-confirm', 'Different password 987');
    await a.click('#admin-create');
    assert.equal(
      await cdp.evaluate("!!document.querySelector('#admin-confirm')"),
      false,
      'Mismatching passwords rejected',
    );
    await a.value('#admin-password-confirm', 'Synthetic first password 987');
    await a.click('#admin-create');
    await a.wait('#admin-confirm');
    assert.equal(
      await cdp.evaluate("document.body.textContent.includes('Synthetic first password 987')"),
      false,
      'Confirmation must not disclose secrets',
    );
    await a.click('#admin-confirm');
    await a.wait('#admin-created-view');
    const row = await db.owner.query(
      'SELECT person_id,enabled,password_change_required FROM identity.account WHERE username=$1',
      ['employee.test'],
    );
    assert.equal(row.rowCount, 1);
    assert.equal(row.rows[0].enabled, true);
    assert.equal(row.rows[0].password_change_required, true);
    const first = await h.app.identity.login('employee.test', 'Synthetic first password 987');
    assert.equal((await h.app.identity.session(first.token)).passwordChangeRequired, true);
    await assert.rejects(
      h.app.identity.context(first.token, 'ACT-WH'),
      (error) => error.kind === 'forbidden',
    );
    await h.app.identity.changePassword(first.token, {
      currentPassword: 'Synthetic first password 987',
      newPassword: 'Synthetic personal password 123',
    });
    await assert.rejects(
      h.app.identity.login('employee.test', 'Synthetic first password 987'),
      (error) => error.kind === 'unauthenticated',
    );
    const second = await h.app.identity.login('employee.test', 'Synthetic personal password 123');
    assert.equal((await h.app.identity.session(second.token)).passwordChangeRequired, false);
    const roleCount = (
      await db.owner.query(
        'SELECT count(*)::int AS n FROM identity.role_grant WHERE installation_id=$1 AND account_id=(SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2)',
        [installation, 'employee.test'],
      )
    ).rows[0].n;
    assert.equal(roleCount, 0);
    assert.equal(
      await cdp.evaluate(
        "Object.keys(localStorage).some(k=>String(localStorage.getItem(k)).includes('Synthetic first password 987'))",
      ),
      false,
    );
    assert.equal(
      await cdp.evaluate(
        "Object.keys(sessionStorage).some(k=>String(sessionStorage.getItem(k)).includes('Synthetic first password 987'))",
      ),
      false,
    );
    await a.click('#admin-create-another');
    assert.equal(await cdp.evaluate("document.querySelector('#admin-initial-password').value"), '');
    await a.value('#admin-initial-password', 'Synthetic transient password 678');
    await a.value('#admin-password-confirm', 'Synthetic transient password 678');
    await a.click('#logout');
    await a.wait('#username');
    assert.equal(
      await cdp.evaluate("document.querySelector('#admin-initial-password')===null"),
      true,
    );
    assert.equal(
      await cdp.evaluate(
        "[localStorage,sessionStorage].some(s=>Object.keys(s).some(k=>String(s.getItem(k)).includes('Synthetic transient password 678')))",
      ),
      false,
    );
    console.log(
      JSON.stringify({
        pass: true,
        browser: browser.version,
        checks: [
          '53 synthetic accounts pagination',
          'identical name isolation',
          'empty and clear',
          'desktop and narrow reflow',
          'RTL',
        ],
      }),
    );
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
