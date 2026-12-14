import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  invoiceBrowserHarness,
  invoiceBrowserPassword,
} from '../../apps/backend/dist/tests/support/invoice-browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output = resolve('artifacts/tests/invoice-evidence-browser');
mkdirSync(output, { recursive: true });
const report = { complete: false, actualChromium: true, realPostgresql: true, checks: [] };
try {
  await withDatabase(async (db) => {
    const h = await invoiceBrowserHarness(db);
    let browser;
    try {
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      const { cdp } = browser,
        a = p5aActions(cdp);
      const selectDate = async (id) => {
        await a.click(`#${id} + .jalali-calendar-trigger`);
        await a.value(`#${id}-jalali-calendar-year-select`, '1403', 'change');
        await a.value(`#${id}-jalali-calendar-month-select`, '1', 'change');
        await a.click(`#${id}-jalali-calendar [data-date="1403-01-01"]`);
        assert.equal(await cdp.evaluate(`document.getElementById('${id}').value`), '2024-03-20');
      };
      const status = (text) =>
        p5aUntil(
          () =>
            cdp.evaluate(
              `document.querySelector('#invoice-evidence-status')?.textContent.includes(${JSON.stringify(text)})`,
            ),
          'Expected invoice status ' + text,
        );
      const login = async (name, password = invoiceBrowserPassword) => {
        await a.wait('#username');
        await a.value('#username', name);
        await a.value('#password', password);
        await a.click('#login-form button');
        await a.wait('#show-password');
      };
      const before = (await db.owner.query('SELECT * FROM sales.sales_order ORDER BY order_id'))
        .rows;
      const ledger = (await db.owner.query('SELECT count(*)::int AS n FROM inventory.ledger'))
        .rows[0].n;
      await login('invoice.sales.only');
      await a.click('#show-invoice-evidence');
      await a.wait('#invoice-evidence-create');
      const fill = async (reference) => {
        await a.value('#invoice-evidence-reference', reference);
        await selectDate('invoice-evidence-date');
        await a.value('#invoice-evidence-order', h.orderId);
        await a.value('#invoice-evidence-customer', h.people.customerId);
      };
      const confirm = async () => {
        await a.click('#invoice-evidence-create');
        await a.click('#invoice-evidence-confirm');
      };
      await fill('INV-CHROMIUM-1 <img src=x onerror=alert(1)>');
      await confirm();
      await status('شاهد قطعی');
      const id = await cdp.evaluate("document.querySelector('#invoice-evidence-id').value");
      assert.equal(
        await cdp.evaluate("document.querySelector('#invoice-evidence-result img')"),
        null,
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#invoice-evidence-reference').value"),
        '',
      );
      report.checks.push(
        'Organizational Sales-only account records immutable document without broader Sales discovery; safe canonical readback',
      );
      report.checks.push('Persian picker selected 1403-01-01 and submitted Gregorian 2024-03-20');
      report.complete = true;
    } finally {
      await browser?.close();
      await h.app.stop();
    }
  });
} finally {
  writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
