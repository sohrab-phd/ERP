import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { uat17Stock } from '../../apps/backend/dist/tests/support/uat17-fixture.js';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

const base = resolve('artifacts/tests/uat17-chromium');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await withDatabase(async (db) => {
  const { h, order } = await uat17Stock(db);
  let browser;
  try {
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      actions = p5aActions(cdp),
      errors = [];
    cdp.on('Runtime.exceptionThrown', (event) =>
      errors.push(event.exceptionDetails.exception?.description ?? event.exceptionDetails.text),
    );
    await actions.wait('#username');
    await actions.value('#username', 'receipt.act-wh');
    await actions.value('#password', 'synthetic receipt individual password');
    await actions.click('#login-form button');
    await actions.wait('#show-final-weighing');
    await actions.click('#show-final-weighing');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#final-weighing-panel')?.getAttribute('aria-busy')==='false' && document.querySelectorAll('.final-weighing-orders button').length>0",
        ),
      'eligible weighing order',
    );
    const orderNumber = (
      await db.owner.query('SELECT order_number FROM sales.sales_order WHERE order_id=$1', [
        order.orderId,
      ])
    ).rows[0].order_number;
    assert.ok(
      await cdp.evaluate(
        `Array.from(document.querySelectorAll('.final-weighing-orders button')).some(e=>e.textContent.includes(${JSON.stringify(orderNumber)}))`,
      ),
    );
    await cdp.evaluate(
      `Array.from(document.querySelectorAll('.final-weighing-orders button')).find(e=>e.textContent.includes(${JSON.stringify(orderNumber)})).click()`,
    );
    await actions.wait('#final-weighing-kg');
    const detail = await cdp.evaluate(
      "document.querySelector('#final-weighing-result').textContent",
    );
    assert.ok(
      detail.includes('۱٬۰۰۰') || detail.includes('۱,۰۰۰') || detail.includes('1000'),
      detail,
    );
    assert.equal(detail.includes(order.orderId), false);
    await actions.value('#final-weighing-kg', '988');
    await actions.value('#final-weighing-evidence', 'UAT17-SCALE-1');
    await actions.click('#final-weighing-form button[type=submit]');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#final-weighing-status')?.textContent.includes('وزن نهایی ثبت شد')",
        ),
      'final weighing confirmation',
    );
    await cdp.evaluate(
      `Array.from(document.querySelectorAll('.final-weighing-orders button')).find(e=>e.textContent.includes(${JSON.stringify(orderNumber)})).click()`,
    );
    const confirmed = await cdp.evaluate(
      "document.querySelector('#final-weighing-result').textContent",
    );
    assert.ok(confirmed.includes('۹۸۸') || confirmed.includes('988'), confirmed);
    assert.ok(confirmed.includes('۱۲') || confirmed.includes('12'), confirmed);
    assert.equal(await cdp.evaluate("document.querySelector('#final-weighing-kg')===null"), true);
    const image = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(output, 'final-weighing.png'), Buffer.from(image.data, 'base64'));
    assert.deepEqual(errors, []);
    console.log(
      'PASS actual Warehouse Manager final weighing, reference and discrepancy; evidence: ' +
        output,
    );
  } finally {
    await browser?.close();
    await h.close();
  }
});
