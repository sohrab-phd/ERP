import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve('artifacts/tests/uat06-admin-label');
mkdirSync(output, { recursive: true });
await withDatabase(async db => {
  const h = await browserHarness(db); let browser;
  try {
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser, a = p5aActions(cdp);
    await a.wait('#username');
    await a.value('#username', 'receipt.act-sec');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await p5aUntil(() => cdp.evaluate("!!document.querySelector('#admin-nav-demand')"), 'Administrator navigation unavailable');
    await cdp.evaluate("document.querySelector('#admin-group-sales').open=true");
    assert.equal(await cdp.evaluate("document.querySelector('#admin-nav-demand').textContent.trim()"), 'تقاضای تولید و بررسی تأمین');
    assert.equal(await cdp.evaluate("!!document.querySelector('#admin-nav-demand').getClientRects().length"), true);
    await a.click('#admin-nav-demand');
    await p5aUntil(() => cdp.evaluate("document.querySelector('.admin-page-body table caption')?.textContent === 'تقاضای تولید و بررسی تأمین'"), 'Production-demand projection unavailable');
    assert.equal(await cdp.evaluate("document.querySelector('#admin-nav-demand').getAttribute('aria-current')"), 'true');
    assert.equal(await cdp.evaluate("document.querySelector('.admin-page-body').textContent.includes('فقط برای نظارت')"), true);
    console.log(JSON.stringify({complete:true, checks:['corrected visible navigation label','production-demand projection','read-only indicator']}));
  } finally { await browser?.close(); await h.app.stop(); }
});
