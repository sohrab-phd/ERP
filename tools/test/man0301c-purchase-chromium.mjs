import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output = resolve('artifacts/tests/purchase-evidence-browser');
mkdirSync(output, { recursive: true });
const report = { complete: false, actualChromium: true, realPostgresql: true, checks: [] };
try {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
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
      const waitText = (text) =>
        p5aUntil(
          () =>
            cdp.evaluate(
              `document.querySelector('#purchase-evidence-status')?.textContent.includes(${JSON.stringify(text)})`,
            ),
          'Expected purchase status ' + text,
        );
      await a.wait('#username');
      await a.value('#username', 'receipt.act-proc');
      await a.value('#password', browserTestPassword);
      await a.click('#login-form button');
      await p5aUntil(() => cdp.evaluate("!!document.querySelector('#procurement-rail button[data-panel=\"purchase-evidence-panel\"]')"), 'Procurement navigation');
      await a.click('#procurement-rail button[data-panel="purchase-evidence-panel"]');
      await cdp.evaluate("document.querySelector('#purchase-evidence-date').value='0001-01-01'");
      await a.click('#purchase-evidence-date + .jalali-calendar-trigger');
      await a.click('#purchase-evidence-date-jalali-calendar .jalali-calendar-heading button');
      assert.equal(await cdp.evaluate("document.querySelector('#purchase-evidence-date').value"), '0001-01-01');
      for (const [j, g] of [['1206-01-01', '1827-03-22'], ['1403-12-30', '2025-03-20'], ['1498-12-30', '2120-03-20']]) {
        const [year, month] = j.split('-');
        await a.click('#purchase-evidence-date + .jalali-calendar-trigger');
        await a.value('#purchase-evidence-date-jalali-calendar-year-select', year, 'change');
        await a.value('#purchase-evidence-date-jalali-calendar-month-select', String(Number(month)), 'change');
        await a.click(`#purchase-evidence-date-jalali-calendar [data-date="${j}"]`);
        assert.equal(await cdp.evaluate("document.querySelector('#purchase-evidence-date').value"), g);
        await a.click('#purchase-evidence-date + .jalali-calendar-trigger');
        assert.equal(await cdp.evaluate("document.querySelector('#purchase-evidence-date-jalali-calendar .jalali-calendar-day[tabindex=\"0\"]').dataset.date"), j);
        await a.click('#purchase-evidence-date-jalali-calendar .jalali-calendar-heading button');
      }
      const ledgerBefore = (await db.owner.query('SELECT count(*)::int AS n FROM inventory.ledger'))
        .rows[0].n;
      const fill = async (reference) => {
        await a.value('#purchase-evidence-document', reference);
        await a.value('#purchase-evidence-supplier', 'تأمین‌کننده ثبت‌شده در سند');
        await selectDate('purchase-evidence-date');
        await a.value('#purchase-evidence-material', 'ورق <img src=x onerror=alert(1)>');
      };
      const confirm = async () => {
        await a.click('#purchase-evidence-create');
        await a.click('#purchase-evidence-confirm');
      };
      await fill('PURCHASE-CHROMIUM-1');
      await confirm();
      await waitText('سند قطعی');
      assert.equal(
        await cdp.evaluate("document.querySelector('#purchase-evidence-result img')"),
        null,
      );
      const purchaseId = await cdp.evaluate(
        "document.querySelector('#purchase-evidence-id').value",
      );
      assert.match(purchaseId, /^[0-9a-f-]{36}$/u);
      await a.value('#purchase-evidence-proforma', 'PROFORMA-CHROMIUM-1');
      await selectDate('purchase-evidence-sent-date');
      await a.click('#purchase-evidence-proforma-create');
      await a.click('#purchase-evidence-confirm');
      await waitText('سند قطعی');
      assert.match(
        await cdp.evaluate("document.querySelector('#purchase-evidence-result').textContent"),
        /PROFORMA-CHROMIUM-1/u,
      );
      await a.click('#purchase-evidence-related');
      await waitText('سند قطعی');
      assert.equal(
        await cdp.evaluate("document.querySelector('#purchase-evidence-id').value"),
        purchaseId,
      );
      report.checks.push(
        'Immutable purchase and optional sent-proforma with canonical linked readback and safe text',
      );

      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path)==='/ui-api/purchasing/purchases'){window.fetch=original;const outcome=await response.json();if(response.status!==200||outcome.status!=='completed'||outcome.result?.outcome!=='accepted')throw new Error('Expected accepted purchase before controlled reply loss');window.__purchaseReplyLost=true;throw new TypeError('Controlled committed purchase reply loss');}return response;};})()`,
      );
      await fill('PURCHASE-CHROMIUM-LOST');
      await confirm();
      await p5aUntil(
        () => cdp.evaluate('window.__purchaseReplyLost === true'),
        'Expected lost reply after actual purchase COMMIT',
      );
      await a.wait('#recovery');
      assert.equal(
        await cdp.evaluate(
          "sessionStorage.getItem('navard-p1-pending-v1').includes('PURCHASE-CHROMIUM-LOST')",
        ),
        false,
      );
      await cdp.call('Page.reload', {});
      await a.wait('#recover');
      await a.click('#recover');
      await waitText('سند قطعی');
      assert.equal(await cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')"), null);
      assert.equal(
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM procurement.completed_purchase WHERE purchase_document_reference=$1',
            ['PURCHASE-CHROMIUM-LOST'],
          )
        ).rows[0].n,
        1,
      );
      report.checks.push(
        'Lost committed reply survives reload as encrypted exact pending command and replays once',
      );

      // A failure in supplementary readback must never discard an accepted command's recovery.
      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{if(/^\\/ui-api\\/purchasing\\/purchases\\/[0-9a-f-]{36}$/.test(String(path))){window.fetch=original;return new Response(JSON.stringify({error:'invalid'}),{status:400,headers:{'content-type':'application/json'}});}return original(path,init);};})()`,
      );
      await fill('PURCHASE-CHROMIUM-READBACK');
      await confirm();
      await a.wait('#recovery');
      assert.ok(await cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')"));
      await a.click('#recover');
      await waitText('سند قطعی');
      assert.equal(await cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')"), null);
      report.checks.push(
        'Accepted command retains same-key recovery after canonical-read400 and then resolves safely',
      );

      await cdp.evaluate(
        `(()=>{window.__purchaseSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='navard-p1-pending-v1')throw new Error('Controlled storage failure');return window.__purchaseSetItem.call(this,key,value);};window.__purchaseWrites=0;const original=fetch.bind(window);window.fetch=(path,init)=>{if(String(path)==='/ui-api/purchasing/purchases')window.__purchaseWrites++;return original(path,init);};})()`,
      );
      await fill('PURCHASE-CHROMIUM-NOT-SENT');
      await confirm();
      await waitText('تأیید نشد');
      assert.equal(await cdp.evaluate('window.__purchaseWrites'), 0);
      await cdp.evaluate('Storage.prototype.setItem=window.__purchaseSetItem');
      report.checks.push('Unavailable recovery storage prevents the first write dispatch');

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
      writeFileSync(join(output, 'purchase-375.png'), Buffer.from(shot.data, 'base64'));
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: false,
      });
      assert.equal(
        (await db.owner.query('SELECT count(*)::int AS n FROM inventory.ledger')).rows[0].n,
        ledgerBefore,
      );
      report.checks.push('Persian RTL375px layout and unchanged inventory ledger');
      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{const response=await original(path,init);if(/^\\/ui-api\\/purchasing\\/purchases\\/[0-9a-f-]{36}$/.test(String(path))){window.fetch=original;const json=response.json.bind(response);response.json=async()=>{const value=await json();window.__purchaseHeld=true;await new Promise(r=>window.__releasePurchase=r);return value;};}return response;};})()`,
      );
      await a.click('#purchase-evidence-lookup');
      await p5aUntil(
        () => cdp.evaluate('window.__purchaseHeld === true'),
        'Expected held Purchasing read',
      );
      await a.click('#logout');
      await a.wait('#username');
      await cdp.evaluate('window.__releasePurchase()');
      assert.equal(
        await cdp.evaluate("document.querySelector('#purchase-evidence-panel').textContent"),
        '',
      );
      report.checks.push('Late documentary read after logout cannot restore private data');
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
