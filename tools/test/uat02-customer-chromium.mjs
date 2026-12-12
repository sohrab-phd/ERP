import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { salesBrowserHarness } from '../../apps/backend/dist/tests/support/sales-browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output = resolve('artifacts/tests/uat-02/customer-browser');
mkdirSync(output, { recursive: true });
await withDatabase(async (db) => {
  const h = await salesBrowserHarness(db);
  let browser;
  try {
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    await a.wait('#username');
    await a.value('#username', 'sales.first');
    await a.value('#password', 'synthetic sales individual password');
    await a.click('#login-form button');
    await a.wait('#role');
    await a.value('#role', 'ACT-SALES', 'change');
    await a.wait('#sales-customer-search');
    await a.wait('#sales-create-customer');
    assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
    await a.value('#sales-customer-search', 'UAT02-NO-SUCH-CUSTOMER');
    await a.click('#sales-panel .sales-filters button[type=submit]');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#sales-panel').innerText.includes('مشتری مطابق جست‌وجو یافت نشد.')",
        ),
      'customer search',
    );
    await a.value('#sales-customer-search', 'Synthetic factory customer');
    await a.click('#sales-panel .sales-filters button[type=submit]');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('.sales-customers')?.innerText.includes('Synthetic factory customer')",
        ),
      'matching customer search',
    );
    await a.click('#sales-create-customer');
    await a.wait('#sales-save-customer');
    await a.click('#sales-save-customer');
    assert.equal(await cdp.evaluate("document.querySelectorAll('.sales-field-error').length"), 2);
    await a.value('#sales-customer-name', 'UAT02 CUSTOMER');
    await a.value('#sales-customer-code', 'BAD CODE');
    await a.click('#sales-save-customer');
    assert.ok((await cdp.evaluate("document.querySelectorAll('.sales-field-error').length")) > 0);
    await a.value('#sales-customer-code', 'UAT02-CUSTOMER');
    await a.click('#sales-save-customer');
    await p5aUntil(
      async () =>
        (await db.owner.query("SELECT 1 FROM sales.customer WHERE customer_code='UAT02-CUSTOMER'"))
          .rowCount === 1,
      'customer created',
    );
    await p5aUntil(
      () =>
        cdp.evaluate("document.querySelector('#sales-panel').innerText.includes('UAT02 CUSTOMER')"),
      'customer selected',
    );
    console.log('PASS actual Chromium customer create/select and blank/invalid field feedback');
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
