import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { productionPlanningHarness } from '../../apps/backend/dist/tests/support/production-planning-browser-harness.js';
import { salesCommand, follow } from '../../apps/backend/dist/tests/support/sales-harness.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
import { postSyntheticCoils } from './receiving-browser.mjs';

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve(
  process.env.PLANNING_INCOMING_BROWSER_OUTPUT ?? 'artifacts/tests/planning-incoming',
);
mkdirSync(output, { recursive: true });
const report = {
  passed: false,
  screenshots: [],
  errors: [],
  scope:
    'Incoming queue, initial material review, route handoff and rejection only; no production execution.',
};
const panel = '#production-panel';
const action = (name, id) => `[data-action="p5a-${name}"]${id ? `[data-id="${id}"]` : ''}`;
try {
  await withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    let browser;
    try {
      const seller = await h.app.identity.context(
        h.people.tokens.get('first'),
        'ACT-SALES',
        h.people.customerId,
      );
      const sources = await postSyntheticCoils(db.runtime, h.fixture, 'INCOMING', [
        { code: 'INCOMING-COIL-500', productCode: 'INCOMING-PRODUCT', kg: '500', widthM: '1.2' },
        { code: 'INCOMING-COIL-240', productCode: 'INCOMING-ALTERNATE', kg: '240', widthM: '1.3' },
      ]);
      async function dimensional(name, source) {
        const item = {
          id: randomUUID(),
          type: 'SHEET',
          requestedPieces: '12',
          dimensionsMm: { thickness: '1', width: '500', length: '1000' },
          description: name,
          grade: 'ST37',
          allowPartialShipment: false,
        };
        const input = salesCommand(h.people.customerId, {
          command: 'ApproveMakeDemand',
          payload: {
            customerId: h.people.customerId,
            assessmentId: randomUUID(),
            items: [item],
            candidates: source ? [{ itemId: item.id, unitId: source.id, kind: 'COIL' }] : [],
          },
        });
        completed(await h.app.command(JSON.stringify(input), seller), 'accepted');
        return { orderId: input.target.id, item };
      }
      const recommended = await dimensional('سفارش با پیشنهاد فروش', sources[0]);
      const independent = await dimensional('انتخاب ماده توسط برنامه‌ریزی');
      const rejected = await dimensional('سفارش برای بررسی رد');
      const referral = await h.makeOrder([], { mode: 'MAKE', confirmed: false });
      completed(
        await h.app.command(
          JSON.stringify(
            follow(referral.input, 'ReferSalesOrder', {
              category: 'TECHNICAL',
              reason: 'نیاز به بررسی امکان ساخت',
            }),
          ),
          seller,
        ),
        'accepted',
      );
      const processed = await h.prepare({ release: false, allocation: false });
      const numbers = new Map(
        (await db.runtime.query('SELECT order_id,order_number FROM sales.sales_order')).rows.map(
          (r) => [r.order_id, r.order_number],
        ),
      );
      report.orderNumbers = [recommended, independent, rejected, referral].map((d) =>
        numbers.get(d.orderId),
      );
      report.fixtures = {
        recommended: recommended.orderId,
        independent: independent.orderId,
        rejected: rejected.orderId,
        referral: referral.orderId,
        processed: processed.salesOrderId,
      };
      const preflight = h.client();
      await preflight.login();
      const queueProof = await preflight.call('/production/v1/demand/query', {});
      report.queuePreflight = { status: queueProof.status, response: await queueProof.json() };
      assert.equal(queueProof.status, 200, JSON.stringify(report.queuePreflight));
      const initialLedger = (await db.runtime.query('SELECT count(*)::int n FROM inventory.ledger'))
        .rows[0].n;
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      const { cdp } = browser;
      cdp.on('Runtime.exceptionThrown', (e) => report.errors.push(e.exceptionDetails.text));
      const a = p5aActions(cdp);
      const text = () => cdp.evaluate(`document.querySelector('${panel}').innerText`);
      async function shot(name, width = 1366, height = 900) {
        await cdp.call('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const layout = await cdp.evaluate(
          `(async()=>{await document.fonts.ready;return {scroll:document.documentElement.scrollWidth,width:document.documentElement.clientWidth,direction:getComputedStyle(document.querySelector('${panel}')).direction};})()`,
        );
        assert.ok(layout.scroll <= layout.width + 1, 'Horizontal page overflow');
        assert.equal(layout.direction, 'rtl');
        writeFileSync(
          join(output, name + '.png'),
          Buffer.from((await cdp.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
        );
        report.screenshots.push(name + '.png');
      }
      async function home() {
        await a.action('workbench');
        await a.idle();
        if (!(await a.visible(action('tab-demands')))) {
          await a.action('all-customers');
          await a.idle();
        }
        await a.action('tab-demands');
        await a.idle();
      }
      await a.login();
      for (const d of [recommended, independent, rejected, referral])
        await a.wait(action('select-demand', d.orderId));
      assert.equal(await a.visible(action('select-demand', processed.salesOrderId)), false);
      assert.equal(await a.visible(action('tab-referrals')), false);
      assert.deepEqual(
        await cdp.evaluate(
          `Array.from(document.querySelectorAll('${panel} [data-action^="p5a-tab-"]')).map(e=>e.textContent)`,
        ),
        ['سفارش‌های جدید', 'در حال برنامه‌ریزی', 'در حال تولید', 'سوابق سفارش‌ها'],
      );
      for (const number of report.orderNumbers) assert.ok((await text()).includes(number));
      assert.ok(!(await text()).includes('ارجاع فنی سفارش فروش'));
      await shot('01-unified-queue');
      await shot('01b-unified-queue-375', 375, 812);
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1366,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await a.action('select-demand', referral.orderId);
      await a.idle();
      assert.match(await text(), /نیاز به بررسی امکان ساخت/u);
      assert.equal(
        await a.visible(action('draft')),
        false,
        'Unconfirmed referral bypassed Sales authorization',
      );
      await shot('02-referral-review');
      await home();
      await a.action('select-demand', recommended.orderId);
      await a.idle();
      assert.ok((await text()).includes(numbers.get(recommended.orderId)));
      assert.match(await text(), /مواد پیشنهادی فروش/u);
      await shot('03-recommended-review');
      await shot('03b-recommended-review-375', 375, 812);
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1366,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      // Material selectors below are the incoming-review surface, before any draft exists.
      await a.action('review-proposals');
      await a.idle();
      await a.click('[data-action="p5a-review-select-material"]');
      await a.action('review-remove-material', sources[0].id);
      await a.action('review-inventory');
      await a.idle();
      await a.click(`[data-action="p5a-review-select-material"][data-id="${sources[1].id}"]`);
      await a.value('#p5a-material-basis-kg', '110');
      await a.value('#p5a-material-basis-note', 'بررسی سازگاری ماده و برآورد برش');
      await a.value(
        '#p5a-review-allocation-kg-' + recommended.item.id + '-' + sources[1].id,
        '110',
      );
      await a.action('draft', recommended.item.id);
      await a.idle();
      await a.wait('#p5a-route-station');
      const persisted = (
        await db.runtime.query(
          'SELECT order_id,state FROM production.production_order WHERE sales_order_id=$1',
          [recommended.orderId],
        )
      ).rows;
      assert.equal(persisted.length, 1);
      assert.equal(persisted[0].state, 'DRAFT');
      const assigned = (
        await db.runtime.query('SELECT state,record FROM production.allocation WHERE order_id=$1', [
          persisted[0].order_id,
        ])
      ).rows;
      assert.equal(assigned.length, 1);
      assert.equal(assigned[0].state, 'ASSIGNED');
      assert.equal(assigned[0].record.unitId, sources[1].id);
      await shot('04-direct-route');
      await home();
      await a.action('select-demand', independent.orderId);
      await a.idle();
      await a.value('#p5a-material-basis-kg', '110');
      await a.value('#p5a-material-basis-note', 'تقسیم مواد ورودی میان دو مسیر مستقل');
      await a.click('[data-action="p5a-review-inventory"]');
      await a.wait('[data-action="p5a-review-select-material"]');
      await a.click(`[data-action="p5a-review-select-material"][data-id="${sources[1].id}"]`);
      await a.value('#p5a-review-allocation-kg-' + independent.item.id + '-' + sources[1].id, '55');
      await a.click(`[data-action="p5a-review-select-material"][data-id="${sources[0].id}"]`);
      await a.value('#p5a-review-allocation-kg-' + independent.item.id + '-' + sources[0].id, '55');
      await shot('05-independent-material');
      await a.action('draft', independent.item.id);
      await a.idle();
      await a.wait('#p5a-route-station');
      const split = (
        await db.runtime.query(
          'SELECT order_id FROM production.production_order WHERE sales_order_id=$1',
          [independent.orderId],
        )
      ).rows;
      assert.equal(split.length, 1);
      const splitAllocations = (
        await db.runtime.query('SELECT state,record FROM production.allocation WHERE order_id=$1', [
          split[0].order_id,
        ])
      ).rows;
      assert.equal(splitAllocations.length, 2);
      assert.ok(
        splitAllocations.every((row) => row.state === 'ASSIGNED' && row.record.kg === '55'),
      );
      await shot('05b-multiple-materials-route');
      await home();
      await a.action('select-demand', rejected.orderId);
      await a.idle();
      await cdp.evaluate(
        "document.querySelector('#production-rejection-reason').closest('details').open=true",
      );
      await a.action('reject-order');
      assert.match(
        await cdp.evaluate("document.querySelector('#production-rejection-error').textContent"),
        /دلیل/u,
      );
      await a.value(
        '#production-rejection-reason',
        'تجهیزات موجود برای مشخصات درخواستی مناسب نیست',
      );
      await a.action('reject-order');
      if (await a.visible(action('confirm'))) await a.action('confirm');
      await a.idle();
      await p5aUntil(
        async () =>
          Boolean(
            (
              await db.runtime.query(
                'SELECT planning_rejected_at FROM sales.sales_order WHERE order_id=$1',
                [rejected.orderId],
              )
            ).rows[0]?.planning_rejected_at,
          ),
        'Planning rejection was not persisted',
      );
      await shot('06-rejection');
      await home();
      assert.equal(await a.visible(action('select-demand', rejected.orderId)), false);
      await a.action('tab-history');
      await a.idle();
      if (await a.visible(action('select-customer', h.people.customerId))) {
        await a.action('select-customer', h.people.customerId);
        await a.idle();
      }
      await a.wait(action('select-demand', rejected.orderId));
      await shot('07-history');
      assert.equal(
        (
          await db.runtime.query(
            'SELECT count(*)::int n FROM production.production_order WHERE sales_order_id=$1',
            [rejected.orderId],
          )
        ).rows[0].n,
        0,
      );
      assert.equal(
        (await db.runtime.query('SELECT count(*)::int n FROM inventory.production_issue')).rows[0]
          .n,
        0,
      );
      assert.equal(
        (await db.runtime.query('SELECT count(*)::int n FROM inventory.ledger')).rows[0].n,
        initialLedger,
      );
      const sales = h.client('sales.first');
      await sales.login();
      const detail = await sales.call(
        '/sales/v1/orders/detail',
        { orderId: rejected.orderId },
        h.people.customerId,
      );
      assert.equal(detail.status, 200);
      const visible = (await detail.json()).data;
      assert.equal(visible.orderNumber, numbers.get(rejected.orderId));
      assert.equal(
        visible.planningRejection.reason,
        'تجهیزات موجود برای مشخصات درخواستی مناسب نیست',
      );
      await p5aUntil(
        () => cdp.evaluate("!localStorage.getItem('navard-p5a-production-pending-v1')"),
        'Planning pending command did not settle before changing account',
      );
      await a.click('#logout');
      await p5aUntil(
        () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
        'Logout did not settle',
      );
      await a.value('#username', 'sales.first');
      await a.value('#password', 'synthetic sales individual password');
      await a.click('#login-form button');
      await a.wait('#role');
      await a.value('#role', 'ACT-SALES', 'change');
      await a.wait('#sales-customer-search');
      await a.click('#sales-panel .sales-customers li:not([hidden]) button');
      await p5aUntil(
        () =>
          cdp.evaluate(
            `Array.from(document.querySelectorAll('#sales-panel tr')).some(row=>row.innerText.includes(${JSON.stringify(numbers.get(rejected.orderId))}))`,
          ),
        'Sales order number was not visible in the order list',
      );
      const orderButton = await cdp.evaluate(
        `(()=>{const row=Array.from(document.querySelectorAll('#sales-panel tr')).find(row=>row.innerText.includes(${JSON.stringify(numbers.get(rejected.orderId))})); const button=row.querySelector('button');button.id='incoming-sales-open-rejected';return '#incoming-sales-open-rejected';})()`,
      );
      await a.click(orderButton);
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.querySelector('#sales-panel').innerText.includes('تجهیزات موجود برای مشخصات درخواستی مناسب نیست')",
          ),
        'Planning rejection reason was not visible to Sales',
      );
      assert.ok(
        (await cdp.evaluate("document.querySelector('#sales-panel').innerText")).includes(
          numbers.get(rejected.orderId),
        ),
      );
      writeFileSync(
        join(output, '08-sales-rejection.png'),
        Buffer.from((await cdp.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
      );
      report.screenshots.push('08-sales-rejection.png');
      assert.deepEqual(report.errors, []);
      report.passed = true;
    } finally {
      if (!report.passed && browser) {
        report.failureUi = await browser.cdp
          .evaluate(
            "({text:document.querySelector('#production-panel')?.innerText,reads:window.__p5a?.log})",
          )
          .catch(() => undefined);
        writeFileSync(
          join(output, 'failure.png'),
          Buffer.from(
            (await browser.cdp.call('Page.captureScreenshot', { format: 'png' })).data,
            'base64',
          ),
        );
      }
      await browser?.close();
      await h.close();
    }
  });
} catch (error) {
  report.error = error.stack ?? String(error);
  process.exitCode = 1;
} finally {
  writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
