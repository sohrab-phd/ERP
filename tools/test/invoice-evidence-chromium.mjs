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
      await a.wait('#invoice-evidence-create');
      assert.equal(await a.visible('#show-sales'), false);
      const fill = async (reference) => {
        await a.value('#invoice-evidence-reference', reference);
        await a.value('#invoice-evidence-date', '2026-12-03');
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
      await a.click('#logout');
      await login('invoice.finance');
      await a.wait('#invoice-evidence-lookup');
      assert.equal(await a.visible('#invoice-evidence-create'), false);
      await a.value('#invoice-evidence-id', id);
      await a.click('#invoice-evidence-lookup');
      await status('شاهد قطعی');
      assert.match(
        await cdp.evaluate("document.querySelector('#invoice-evidence-result').textContent"),
        /INV-CHROMIUM-1/u,
      );
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 375,
        height: 812,
        deviceScaleFactor: 1,
        mobile: false,
      });
      assert.ok(await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1'));
      const shot = await cdp.call('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
      });
      writeFileSync(join(output, 'invoice-finance-375.png'), Buffer.from(shot.data, 'base64'));
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: false,
      });
      report.checks.push(
        'Finance-only account has attributed read-only document view and375px reflow',
      );
      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{const response=await original(path,init);if(/^\\/ui-api\\/finance\\/invoice-evidence\\/[0-9a-f-]{36}$/.test(String(path))){window.fetch=original;const json=response.json.bind(response);response.json=async()=>{const value=await json();window.__invoiceHeld=true;await new Promise(r=>window.__releaseInvoice=r);return value;};}return response;};})()`,
      );
      await a.click('#invoice-evidence-lookup');
      await p5aUntil(() => cdp.evaluate('window.__invoiceHeld === true'), 'Expected held FIN read');
      await a.click('#logout');
      await a.wait('#username');
      await cdp.evaluate('window.__releaseInvoice()');
      assert.equal(
        await cdp.evaluate("document.querySelector('#invoice-evidence-panel').textContent"),
        '',
      );
      report.checks.push('Late Finance read after logout cannot restore private invoice data');
      await login('sales.first', 'synthetic sales individual password');
      await a.click('#show-sales');
      await a.click('.sales-customers button');
      await a.click(`[data-sales-order="${h.orderId}"]`);
      await a.click('#sales-invoice-evidence');
      assert.equal(
        await cdp.evaluate("document.querySelector('#invoice-evidence-order').value"),
        h.orderId,
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#invoice-evidence-customer').value"),
        h.people.customerId,
      );
      report.checks.push(
        'Already-authorized Sales order prepopulates only its exact order/customer identifiers',
      );
      await a.click('#logout');
      await login('invoice.sales.only');
      await a.wait('#invoice-evidence-create');
      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path)==='/ui-api/finance/invoice-evidence'){window.fetch=original;const outcome=await response.json();if(response.status!==200||outcome.status!=='completed'||outcome.result?.outcome!=='accepted')throw new Error('Expected accepted invoice before controlled reply loss');window.__invoiceReplyLost=true;throw new TypeError('Controlled committed invoice reply loss');}return response;};})()`,
      );
      await fill('INV-CHROMIUM-LOST');
      await confirm();
      await p5aUntil(
        () => cdp.evaluate('window.__invoiceReplyLost === true'),
        'Expected lost reply after actual invoice COMMIT',
      );
      await a.wait('#recovery');
      assert.match(
        await cdp.evaluate("document.querySelector('#recovery-reference').textContent"),
        /INV-CHROMIUM-LOST/u,
      );
      assert.equal(
        await cdp.evaluate(
          "sessionStorage.getItem('navard-p1-pending-v1').includes('INV-CHROMIUM-LOST')",
        ),
        false,
      );
      await cdp.call('Page.reload', {});
      await a.wait('#recover');
      await a.click('#recover');
      await status('شاهد قطعی');
      assert.equal(await cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')"), null);
      assert.equal(
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM finance.invoice_evidence WHERE invoice_document_reference=$1',
            ['INV-CHROMIUM-LOST'],
          )
        ).rows[0].n,
        1,
      );
      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{if(/^\\/ui-api\\/finance\\/invoice-evidence\\/[0-9a-f-]{36}$/.test(String(path))){window.fetch=original;return new Response(JSON.stringify({error:'invalid'}),{status:400,headers:{'content-type':'application/json'}});}return original(path,init);};})()`,
      );
      await fill('INV-CHROMIUM-READBACK');
      await confirm();
      await a.wait('#recovery');
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.querySelector('#message').textContent.includes('ثبت سند پذیرفته شد')",
          ),
        'Expected accepted invoice readback-failure feedback',
      );
      assert.ok(await cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')"));
      await a.click('#recover');
      await status('شاهد قطعی');
      assert.equal(await cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')"), null);
      report.checks.push(
        'Accepted invoice retains same-key recovery after readback400 and resolves canonical evidence',
      );
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM sales.sales_order ORDER BY order_id')).rows,
        before,
      );
      assert.equal(
        (await db.owner.query('SELECT count(*)::int AS n FROM inventory.ledger')).rows[0].n,
        ledger,
      );
      report.checks.push(
        'Lost committed reply reloads/replays encrypted same-key invoice intent once without Sales or stock changes',
      );
      report.browser = browser.version;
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
