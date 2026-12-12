import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
await validateTestDatabase();
const output = resolve('artifacts/tests/man0103');
mkdirSync(output, { recursive: true });
await withDatabase(async (db) => {
  const h = await browserHarness(db);
  let browser;
  try {
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    const contains = (sel, text) =>
      p5aUntil(
        () =>
          cdp.evaluate(
            `document.querySelector(${JSON.stringify(sel)})?.textContent.includes(${JSON.stringify(text)})`,
          ),
        'Expected ' + text,
      );
    await a.wait('#username');
    await a.value('#username', 'receipt.act-sec');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await a.wait('#admin-nav-users');
    await a.click('#admin-nav-users');
    await contains('.admin-table', 'receipt.act-wh');
    assert.equal(await cdp.evaluate("document.querySelector('#admin-create')===null"), true);
    assert.equal(
      await cdp.evaluate(
        "document.querySelectorAll('.admin-table tbody tr')[0].querySelectorAll('bdi').length",
      ),
      1,
    );
    await a.value('#admin-user-search', 'receipt.act-wh');
    await a.click('.admin-filters button[type=submit]');
    await contains('.admin-table', 'receipt.act-wh');
    await cdp.evaluate(
      "[...document.querySelectorAll('.admin-table tbody button')].find(e=>e.textContent==='مشاهده جزئیات').click()",
    );
    await contains('#admin-status', 'اطلاعات جاری');
    assert.equal(await cdp.evaluate("document.querySelector('#admin-username')===null"), true);
    await a.click('#admin-back-to-users');
    await a.wait('#admin-user-search');
    assert.equal(
      await cdp.evaluate("document.querySelector('#admin-user-search').value"),
      'receipt.act-wh',
    );
    await a.click('#admin-filter-reset');
    assert.equal(await cdp.evaluate("document.querySelector('#admin-user-search').value"), '');
    await a.click('#admin-nav-create-user');
    await a.wait('#admin-create');
    assert.equal(await cdp.evaluate("document.querySelector('.admin-table')===null"), true);
    await a.value('#admin-display-name', 'کارمند آزمون');
    await a.value('#admin-new-username', 'man0103.test');
    await a.click('#admin-create');
    await a.wait('#admin-confirm');
    await a.click('#admin-confirm');
    await contains('#admin-status', 'حساب ایجاد شد');
    await a.value('#admin-display-name', 'کارمند دوم');
    await a.value('#admin-new-username', 'man0103.second');
    await a.click('#admin-create');
    await a.wait('#admin-confirm');
    await a.click('#admin-confirm');
    await contains('#admin-status', 'حساب ایجاد شد');
    await p5aUntil(
      async () =>
        Number(
          (
            await db.owner.query(
              "SELECT count(*)::int AS n FROM identity.account WHERE username IN ('man0103.test','man0103.second')",
            )
          ).rows[0].n,
        ) === 2,
      'Both accounts persisted',
    );
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: false,
    });
    assert.ok(await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1'));
    console.log(
      JSON.stringify({
        pass: true,
        browser: browser.version,
        checks: [
          'directory/creation separation',
          'filter context and clear',
          'selected user lookup',
          'pending creation confirmation',
          'RTL 375px',
        ],
      }),
    );
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
