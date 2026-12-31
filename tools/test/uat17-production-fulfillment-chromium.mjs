import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { uat17Production } from '../../apps/backend/dist/tests/support/uat17-fixture.js';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

const base = resolve('artifacts/tests/uat17-fulfillment-chromium');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await withDatabase(async (db) => {
  const { h, f } = await uat17Production(db);
  let browser;
  try {
    const beforeLedger = (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id'))
      .rows;
    const beforeFacts = (
      await db.owner.query('SELECT * FROM production.source_fact ORDER BY fact_id')
    ).rows;
    const orderNumber = (
      await db.owner.query('SELECT order_number FROM sales.sales_order WHERE order_id=$1', [
        f.demand.orderId,
      ])
    ).rows[0].order_number;
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      actions = p5aActions(cdp),
      errors = [];
    cdp.on('Runtime.exceptionThrown', (event) =>
      errors.push(event.exceptionDetails.exception?.description ?? event.exceptionDetails.text),
    );
    await actions.wait('#username');
    await actions.value('#username', 'sales.plan');
    await actions.value('#password', 'synthetic sales individual password');
    await actions.click('#login-form button');
    await actions.wait('#role');
    await actions.value('#role', 'ACT-PLAN', 'change');
    await actions.wait('#show-production');
    if (!(await actions.visible('#production-panel'))) await actions.click('#show-production');
    await actions.wait('[data-action="p5a-tab-history"]');
    await actions.click('[data-action="p5a-tab-history"]');
    const selectCustomer = `[data-action="p5a-select-customer"][data-id="${h.people.customerId}"]`;
    await actions.wait(selectCustomer);
    await actions.click(selectCustomer);
    const selectOrder = `[data-action="p5a-select-order"][data-id="${f.orderId}"]`;
    await actions.wait(selectOrder);
    await actions.click(selectOrder);
    await actions.wait('[data-action="p5a-stage-demand"]');
    await actions.click('[data-action="p5a-stage-demand"]');
    await actions.wait('[data-action="p5a-fulfillment-select-all"]');
    const evidence = await cdp.evaluate(
      "document.querySelector('#production-fulfillment').textContent",
    );
    assert.ok(evidence.includes('آماده'), evidence);
    assert.match(evidence, /وزن ثبت‌شده محصول نهایی:\s*990 کیلوگرم/u);
    await cdp.evaluate(
      "document.querySelector('#production-fulfillment').scrollIntoView({block:'center'})",
    );
    const previewImage = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(output, 'manager-preview.png'), Buffer.from(previewImage.data, 'base64'));
    await actions.click('[data-action="p5a-fulfillment-select-all"]');
    await actions.click('[data-action="p5a-fulfillment-declare"]');
    await actions.wait('[data-action="p5a-confirm"]');
    const confirmation = await cdp.evaluate(
      "document.querySelector('[data-action=p5a-confirm]').closest('section').textContent",
    );
    assert.ok(confirmation.includes('قلم 1'), confirmation);
    await actions.click('[data-action="p5a-confirm"]');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#p5a-status')?.textContent.includes('تکمیل تولید قلم‌های انتخاب‌شده ثبت شد')",
        ),
      'declaration confirmation',
    );
    assert.equal(
      (
        await db.owner.query(
          'SELECT 1 FROM production.fulfillment_declaration WHERE sales_order_id=$1 AND item_id=$2',
          [f.demand.orderId, f.demand.itemId],
        )
      ).rowCount,
      1,
    );
    const managerImage = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(output, 'manager-declared.png'), Buffer.from(managerImage.data, 'base64'));
    await actions.click('#logout');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "!!document.querySelector('#username')?.getClientRects().length && !document.querySelector('#login-fields').disabled",
        ),
      'manager logout',
    );
    await actions.value('#username', 'receipt.act-wh');
    await actions.value('#password', 'synthetic receipt individual password');
    await actions.click('#login-form button');
    await actions.wait('#show-final-weighing');
    await actions.click('#show-final-weighing');
    await p5aUntil(
      () =>
        cdp.evaluate(
          `Array.from(document.querySelectorAll('.final-weighing-orders button')).some(e=>e.textContent.includes(${JSON.stringify(orderNumber)}))`,
        ),
      'production order ready for weighing',
    );
    await cdp.evaluate(
      `Array.from(document.querySelectorAll('.final-weighing-orders button')).find(e=>e.textContent.includes(${JSON.stringify(orderNumber)})).click()`,
    );
    await actions.wait('#final-weighing-kg');
    const details = await cdp.evaluate(
      "document.querySelector('#final-weighing-result').textContent",
    );
    assert.ok(details.includes('۹۹۰') || details.includes('990'), details);
    assert.equal(details.includes(f.demand.orderId), false);
    await actions.value('#final-weighing-kg', '988');
    await actions.value('#final-weighing-line-1', '987');
    await actions.value('#final-weighing-line-evidence-1', 'UAT17-INDEPENDENT-LINE');
    await actions.click('#final-weighing-form button[type=submit]');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#final-weighing-status')?.textContent.includes('وزن نهایی ثبت شد')",
        ),
      'weighing confirmation',
    );
    await cdp.evaluate(
      `Array.from(document.querySelectorAll('.final-weighing-orders button')).find(e=>e.textContent.includes(${JSON.stringify(orderNumber)})).click()`,
    );
    const rendered = await cdp.evaluate(
      "document.querySelector('#final-weighing-result').textContent",
    );
    assert.ok(rendered.includes('۹۸۸') || rendered.includes('988'), rendered);
    assert.ok(rendered.includes('۹۸۷') || rendered.includes('987'), rendered);
    const record = (
      await db.owner.query(
        'SELECT measured_kg::text,snapshot FROM sales.final_weighing WHERE order_id=$1',
        [f.demand.orderId],
      )
    ).rows[0];
    assert.equal(record.measured_kg, '988');
    assert.equal(record.snapshot.referenceKg, '990');
    assert.equal(record.snapshot.discrepancyKg, '-2');
    assert.equal(record.snapshot.products[0].measuredKg, '987');
    assert.equal(record.snapshot.products[0].measuredDiscrepancyKg, '-3');
    assert.deepEqual(
      (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
      beforeLedger,
    );
    assert.deepEqual(
      (await db.owner.query('SELECT * FROM production.source_fact ORDER BY fact_id')).rows,
      beforeFacts,
    );
    const warehouseImage = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(
      join(output, 'warehouse-weighed.png'),
      Buffer.from(warehouseImage.data, 'base64'),
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS manager declaration and Warehouse aggregate/independent line measurement: ' + output,
    );
  } catch (error) {
    if (browser) {
      try {
        const screenshot = await browser.cdp.call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(output, 'failure.png'), Buffer.from(screenshot.data, 'base64'));
        writeFileSync(
          join(output, 'failure-page.txt'),
          await browser.cdp.evaluate('document.body.innerText'),
        );
      } catch {
        /* Preserve original failure. */
      }
    }
    throw error;
  } finally {
    await browser?.close();
    await h.close();
  }
});
