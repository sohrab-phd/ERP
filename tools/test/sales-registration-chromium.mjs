import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { productionPlanningHarness } from '../../apps/backend/dist/tests/support/production-planning-browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
import { postSyntheticCoils } from './receiving-browser.mjs';

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve(
  process.env.SALES_REGISTRATION_BROWSER_OUTPUT ?? 'artifacts/tests/sales-registration',
);
mkdirSync(output, { recursive: true });
const report = { passed: false, stage: 'fixture', screenshots: [], errors: [], checks: [] };
const customerName = 'مشتری آزمون ثبت پایدار',
  customerCode = 'QA-SALES-REG';
const panel = '#sales-panel';
const trackSales = `(()=>{const base=fetch.bind(window);window.__salesQA={inflight:0,requests:[],failMaterials:false,loseFinalize:false};window.fetch=async(path,init)=>{const url=String(path),q=window.__salesQA;if(!url.includes('/sales/v1/'))return base(path,init);if(q.failMaterials&&url.endsWith('/materials/query')){q.failMaterials=false;throw new TypeError('Controlled Sales inventory retrieval failure');}q.inflight++;let finished=false;const finish=()=>{if(!finished){finished=true;q.inflight--;}};try{const response=await base(path,init);const input=init?.body?JSON.parse(init.body):undefined;q.requests.push({path:url,status:response.status,input});if(q.loseFinalize&&input?.command==='FinalizeSalesRegistration'&&response.ok){q.loseFinalize=false;throw new TypeError('Controlled response loss after actual Sales finalization');}const json=response.json.bind(response);response.json=async()=>{try{return await json();}finally{finish();}};return response;}catch(error){finish();throw error;}};})();`;

async function stockFingerprint(db) {
  return (
    await db.owner.query(`SELECT jsonb_build_object(
    'balances',(SELECT jsonb_agg(to_jsonb(b) ORDER BY installation_id,authority_scope,unit_id) FROM inventory.balance b),
    'ledger',(SELECT jsonb_agg(to_jsonb(l) ORDER BY installation_id,authority_scope,ledger_id) FROM inventory.ledger l),
    'reservations',(SELECT count(*) FROM inventory.reservation),
    'requests',(SELECT count(*) FROM inventory.reservation_request),
    'allocations',(SELECT count(*) FROM production.allocation),
    'issues',(SELECT count(*) FROM inventory.production_issue),
    'production',(SELECT count(*) FROM production.production_order)) AS state`)
  ).rows[0].state;
}

try {
  await withDatabase(async (db) => {
    const h = await productionPlanningHarness(db, {
      receivingLocation: { id: randomUUID(), label: 'انبار آزمون فروش' },
    });
    let browser;
    try {
      await db.owner.query(
        'UPDATE sales.customer SET display_name=$2,customer_code=$3 WHERE customer_id=$1',
        [h.people.customerId, customerName, customerCode],
      );
      const sources = await postSyntheticCoils(db.runtime, h.fixture, 'SREG', [
        { code: 'SREG-COIL-110', productCode: 'فولاد آزمون ورق', kg: '110', widthM: '1.2' },
        { code: 'SREG-COIL-240', productCode: 'فولاد جایگزین ورق', kg: '240', widthM: '1.5' },
      ]);
      const inventoryBefore = await stockFingerprint(db);
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      report.chromium = browser.version;
      let { cdp } = browser,
        a = p5aActions(cdp);
      await cdp.call('Page.addScriptToEvaluateOnNewDocument', { source: trackSales });
      await cdp.evaluate(trackSales);
      cdp.on('Runtime.exceptionThrown', (e) =>
        report.errors.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text),
      );
      const text = () => cdp.evaluate(`document.querySelector('${panel}')?.innerText ?? ''`);
      async function idle() {
        await p5aUntil(
          () =>
            cdp.evaluate(
              "window.__salesQA.inflight===0&&!sessionStorage.getItem('navard-p4b-sales-pending-v1')",
            ),
          'Sales reads/writes did not settle',
          20000,
        );
      }
      async function seller() {
        await a.wait('#username');
        await a.value('#username', 'sales.first');
        await a.value('#password', 'synthetic sales individual password');
        await a.click('#login-form button');
        await a.wait('#role');
        await a.value('#role', 'ACT-SALES', 'change');
        await a.wait('#sales-customer-search');
      }
      async function selectCustomer() {
        await a.value('#sales-customer-search', customerName);
        await a.click(`${panel} .sales-customers li:not([hidden]) button`);
        await idle();
      }
      async function shot(name, width = 1366, height = 900, selector = panel) {
        await cdp.call('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const layout = await cdp.evaluate(
          `(async()=>{await document.fonts.ready;const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'start'});return{scroll:document.documentElement.scrollWidth,width:document.documentElement.clientWidth,rtl:getComputedStyle(e).direction};})()`,
        );
        assert.ok(layout.scroll <= layout.width + 1, 'Horizontal overflow at ' + width);
        assert.equal(layout.rtl, 'rtl');
        writeFileSync(
          join(output, name + '.png'),
          Buffer.from((await cdp.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
        );
        report.screenshots.push(name + '.png');
      }
      async function cleanOperationalSurface() {
        const content = await text();
        for (const forbidden of [
          'آخرین مشاهده',
          'زمان دقیق UTC',
          'شناسهٔ فنی',
          'شناسه فنی',
          '(تهران)',
          'مشاهده ارزیابی',
          'مشاهده ارزیابی مبنا',
        ])
          assert.ok(!content.includes(forbidden), 'Operational technical content: ' + forbidden);
        assert.ok(!content.includes(h.people.customerId), 'Customer UUID exposed');
      }
      async function reload() {
        await idle();
        const previous = await cdp.evaluate('performance.timeOrigin');
        await cdp.call('Page.reload', { ignoreCache: true });
        await p5aUntil(
          () => cdp.evaluate(`performance.timeOrigin!==${previous}`).catch(() => false),
          'Sales reload failed',
        );
        await a.wait('#role');
        await a.value('#role', 'ACT-SALES', 'change');
        await a.wait('#sales-customer-search');
        await selectCustomer();
      }
      async function relogin() {
        await idle();
        await a.click('#logout');
        await p5aUntil(
          () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
          'Sales logout failed',
        );
        await seller();
        await selectCustomer();
      }
      const orderSnapshot = async (orderId) =>
        (
          await db.runtime.query(
            'SELECT order_id,order_number,state,registration,items FROM sales.sales_order WHERE order_id=$1',
            [orderId],
          )
        ).rows[0];
      // Only the visible registration workflow below may create/update Sales orders.
      report.stage = 'contract-ready workflow';
      await seller();
      await cleanOperationalSurface();
      await shot('01-customers');
      await selectCustomer();
      assert.ok((await text()).includes(customerName) && (await text()).includes(customerCode));
      await cleanOperationalSurface();
      const put = async (selector, value, event = 'input') => {
        await p5aUntil(
          () =>
            cdp.evaluate(
              `Boolean(document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled)`,
            ),
          'Expected enabled Sales field ' + selector,
        );
        await a.value(selector, value, event);
      };
      const lineIds = () =>
        cdp.evaluate(
          'Array.from(document.querySelectorAll(\'#sales-panel .sales-registration-form input[id$="-type"]\')).map(e=>e.id.slice(11,-5))',
        );
      const field = (id, name) => '#sales-line-' + id + '-' + name;
      async function fillLine(id, pieces = '12') {
        await put(field(id, 'type'), 'SHEET');
        for (const [name, value] of Object.entries({
          pieces,
          thickness: '1',
          width: '500',
          length: '1000',
          grade: 'ST37',
          description: 'ورق فولادی؛ کنترل لبه و بسته‌بندی مجزا',
        }))
          await put(field(id, name), value);
        await cdp.evaluate(
          `document.querySelector(${JSON.stringify(field(id, 'partial'))}).closest('details').open=true`,
        );
        await put(field(id, 'partial'), 'false', 'change');
      }
      const resume = async (orderId, expected) => {
        await a.wait(`[data-sales-order="${orderId}"]`);
        assert.equal(
          await cdp.evaluate(
            `document.querySelector('[data-sales-order="${orderId}"]').textContent`,
          ),
          'ادامه ثبت',
        );
        await a.click(`[data-sales-order="${orderId}"]`);
        await idle();
        await a.wait(expected);
        await cleanOperationalSurface();
        assert.equal(
          await a.visible('#sales-change-customer'),
          false,
          'Registration exposed customer reassignment',
        );
      };
      report.stage = 'empty registration discard';
      await a.click('#sales-new-order');
      await a.wait('#sales-discard-registration');
      await idle();
      await a.click('#sales-back');
      await idle();
      assert.equal(
        await cdp.evaluate("document.querySelectorAll('#sales-panel [data-sales-order]').length"),
        0,
        'Untouched empty draft polluted the customer list',
      );
      await a.click('#sales-new-order');
      await a.wait('#sales-discard-registration');
      await idle();
      await a.click('#sales-discard-registration');
      await idle();
      assert.equal(
        await cdp.evaluate("document.querySelectorAll('#sales-panel [data-sales-order]').length"),
        0,
      );
      report.stage = 'persistent specification draft';
      await a.click('#sales-new-order');
      await a.wait('.sales-registration-form input[id$="-type"]');
      await idle();
      let [firstLine] = await lineIds();
      await put(field(firstLine, 'type'), 'SHEET');
      await put(field(firstLine, 'description'), 'شرح اولیه قابل ادامه');
      await a.click('#sales-save-registration');
      await idle();
      const rows = (
        await db.runtime.query(
          "SELECT order_id,order_number,registration FROM sales.sales_order WHERE customer_id=$1 AND registration->>'stage'<>'DISCARDED' AND jsonb_array_length(registration->'lines')>0 ORDER BY created_at DESC",
          [h.people.customerId],
        )
      ).rows;
      assert.equal(rows.length, 1);
      const mainId = rows[0].order_id,
        mainNumber = rows[0].order_number;
      report.orders = [{ orderId: mainId, orderNumber: mainNumber }];
      assert.equal(rows[0].registration.stage, 'SPECIFICATIONS');
      assert.ok((await text()).includes(mainNumber));
      await shot('02-partial-specifications');
      await relogin();
      await a.wait(`[data-sales-order="${mainId}"]`);
      assert.match(await text(), /در حال ثبت اقلام/u);
      await shot('03-incomplete-order-list');
      await resume(mainId, field(firstLine, 'type'));
      await idle();
      await browser.close();
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      cdp = browser.cdp;
      a = p5aActions(cdp);
      await cdp.call('Page.addScriptToEvaluateOnNewDocument', { source: trackSales });
      await cdp.evaluate(trackSales);
      cdp.on('Runtime.exceptionThrown', (e) =>
        report.errors.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text),
      );
      await seller();
      await selectCustomer();
      await resume(mainId, field(firstLine, 'type'));
      assert.equal(
        await cdp.evaluate(
          `document.querySelector(${JSON.stringify(field(firstLine, 'description'))}).value`,
        ),
        'شرح اولیه قابل ادامه',
      );
      await reload();
      await resume(mainId, field(firstLine, 'type'));
      await fillLine(firstLine);
      await a.click('#sales-add-line');
      await idle();
      const allLines = await lineIds();
      assert.equal(allLines.length, 2);
      const secondLine = allLines.find((id) => id !== firstLine);
      await fillLine(secondLine, '5');
      await a.click('#sales-save-registration');
      await idle();
      await shot('04-dimensional-lines');
      await shot('04b-dimensional-lines-375', 375, 812, '.sales-registration-form');
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1366,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await a.click('#sales-to-materials');
      await idle();
      await a.wait('#sales-material-item');
      assert.equal((await orderSnapshot(mainId)).registration.stage, 'SUPPLY');
      assert.equal(
        await cdp.evaluate("document.querySelectorAll('#sales-panel .sales-steps li').length"),
        3,
      );
      assert.equal(await a.visible('#sales-to-supply'), false);
      assert.equal(await a.visible('#sales-change-customer'), false);
      await a.wait(`[data-make-unit="${sources[0].id}"]`);
      assert.match(await text(), /۱۲۰۰|1200/u, 'Inventory dimensions did not convert metres to mm');
      await a.click(`[data-make-unit="${sources[0].id}"]`);
      await idle();
      await a.click(`[data-make-unit="${sources[1].id}"]`);
      await idle();
      assert.equal((await orderSnapshot(mainId)).registration.recommendations[0].unitIds.length, 2);
      await a.click(`[data-remove-recommendation="${sources[1].id}"]`);
      await idle();
      await put('#sales-material-item', secondLine, 'change');
      await idle();
      await a.wait(`[data-make-unit="${sources[1].id}"]`);
      await a.click(`[data-make-unit="${sources[1].id}"]`);
      await idle();
      await a.click(`[data-make-unit="${sources[0].id}"]`);
      await idle();
      await shot('05-per-line-materials');
      await cdp.evaluate('window.__salesQA.failMaterials=true');
      await put('#sales-material-item', firstLine, 'change');
      await a.wait('#sales-material-retry');
      assert.ok(
        !(await cdp.evaluate('document.body.innerText')).includes('نامشخص'),
        'Read failure was represented as an uncertain write',
      );
      assert.ok(
        !(await text()).includes('در دسته‌های مرتبط، موجودی آزاد قابل پیشنهاد وجود ندارد'),
        'Failed read became an empty warehouse',
      );
      await shot('06-read-failure');
      await a.click('#sales-material-retry');
      await idle();
      await a.wait(`[data-make-unit="${sources[0].id}"]`);
      assert.equal(await a.visible('#sales-material-retry'), false);
      await put('#sales-material-code', 'NO-MATCH-SREG');
      await a.click('#sales-material-find');
      await idle();
      assert.match(await text(), /مطابق فیلترها یافت نشد/u);
      assert.equal(await a.visible('#sales-material-retry'), false);
      await put('#sales-material-code', '');
      await a.click('#sales-material-find');
      await idle();
      await relogin();
      await resume(mainId, '#sales-material-item');
      assert.equal(
        (await orderSnapshot(mainId)).registration.recommendations.filter(
          (row) => row.unitIds.length,
        ).length,
        2,
      );
      const pairsBefore = (await orderSnapshot(mainId)).registration.recommendations;
      assert.ok(
        pairsBefore.find((row) => row.itemId === firstLine).unitIds.includes(sources[0].id),
      );
      assert.ok(
        pairsBefore.find((row) => row.itemId === secondLine).unitIds.includes(sources[0].id),
        'Same raw material recommendation was lost from another line',
      );
      await put('#sales-material-item', secondLine, 'change');
      await idle();
      await a.click(`[data-remove-recommendation="${sources[0].id}"]`);
      await idle();
      const pairsAfter = (await orderSnapshot(mainId)).registration.recommendations;
      assert.ok(
        pairsAfter.find((row) => row.itemId === firstLine).unitIds.includes(sources[0].id),
        'Removing a recommendation from one line removed another line evidence',
      );
      assert.ok(
        !pairsAfter.find((row) => row.itemId === secondLine).unitIds.includes(sources[0].id),
      );
      await reload();
      await resume(mainId, '#sales-material-item');
      await a.click('#sales-back');
      await idle();
      await a.wait(field(firstLine, 'type'));
      await a.click('#sales-to-materials');
      await idle();
      await a.click('#sales-to-review');
      await idle();
      await a.wait('#sales-approve-order');
      assert.equal((await orderSnapshot(mainId)).registration.stage, 'REVIEW');
      await cleanOperationalSurface();
      assert.equal(await a.visible('#sales-change-customer'), false);
      await shot('07-final-review');
      await shot('07b-final-review-375', 375, 812);
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1366,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await relogin();
      await resume(mainId, '#sales-approve-order');
      await reload();
      await resume(mainId, '#sales-approve-order');
      assert.deepEqual(await stockFingerprint(db), inventoryBefore);
      await cdp.evaluate('window.__salesQA.loseFinalize=true');
      await cdp.evaluate(
        "(()=>{const b=document.querySelector('#sales-approve-order');b.click();b.click();})()",
      );
      await p5aUntil(
        async () => (await orderSnapshot(mainId)).state === 'CONFIRMED',
        'Sales finalization did not commit',
      );
      await a.wait('#recover');
      assert.ok(
        !(await text()).includes('سفارش با موفقیت ثبت شد'),
        'Success was shown before authoritative response recovery',
      );
      const finalRequests = await cdp.evaluate(
        "window.__salesQA.requests.filter(r=>r.input?.command==='FinalizeSalesRegistration')",
      );
      assert.equal(finalRequests.length, 1, 'Double activation submitted duplicate finalization');
      await a.click('#recover');
      await a.wait('#sales-return-orders');
      await idle();
      assert.match(await text(), /سفارش با موفقیت ثبت شد/u);
      assert.ok((await text()).includes(mainNumber));
      await cleanOperationalSurface();
      assert.equal(
        await cdp.evaluate(
          "document.querySelectorAll('#sales-panel .sales-steps [data-complete]').length",
        ),
        3,
      );
      assert.equal(await a.visible('#sales-change-customer'), false);
      await shot('08-success');
      await shot('08b-success-375', 375, 812);
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1366,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await a.click('#sales-return-orders');
      await idle();
      await a.wait(`[data-sales-order="${mainId}"]`);
      assert.match(await text(), /در انتظار برنامه‌ریزی/u);
      assert.equal(
        await cdp.evaluate(`document.querySelector('[data-sales-order="${mainId}"]').textContent`),
        'مشاهده سفارش',
      );
      const tone = await cdp.evaluate(
        `document.querySelector('[data-sales-order="${mainId}"]').closest('tr').querySelector('.sales-business-status').dataset.tone`,
      );
      assert.equal(tone, 'pending');
      report.stage = 'automatic empty inventory and no-recommendation MAKE';
      await a.click('#sales-new-order');
      await a.wait('.sales-registration-form input[id$="-type"]');
      await idle();
      const [noRecLine] = await lineIds();
      await put(field(noRecLine, 'type'), 'ANGLE');
      await put(field(noRecLine, 'pieces'), '3');
      await put(field(noRecLine, 'length'), '1000');
      await put(
        field(noRecLine, 'description'),
        'نبشی بدون موجودی پیشنهادی؛ انتخاب ماده توسط برنامه‌ریزی',
      );
      await cdp.evaluate(
        `document.querySelector(${JSON.stringify(field(noRecLine, 'partial'))}).closest('details').open=true`,
      );
      await put(field(noRecLine, 'partial'), 'false', 'change');
      await a.click('#sales-to-materials');
      await idle();
      await a.wait('#sales-material-item');
      assert.match(await text(), /موجودی آزاد قابل پیشنهاد وجود ندارد/u);
      assert.equal(await a.visible('#sales-material-retry'), false);
      await shot('10-successful-empty-inventory');
      await a.click('#sales-to-review');
      await idle();
      await a.wait('#sales-approve-order');
      assert.match(await text(), /انتخاب مواد به برنامه‌ریزی واگذار شده است/u);
      await a.click('#sales-approve-order');
      await a.wait('#sales-return-orders');
      await idle();
      const noRec = (
        await db.runtime.query(
          "SELECT order_id,order_number FROM sales.sales_order WHERE customer_id=$1 AND state='CONFIRMED' ORDER BY created_at DESC LIMIT 1",
          [h.people.customerId],
        )
      ).rows[0];
      assert.notEqual(noRec.order_id, mainId);
      report.orders.push({ orderId: noRec.order_id, orderNumber: noRec.order_number });
      await shot('11-no-recommendation-success');
      await a.click('#sales-return-orders');
      await idle();
      assert.deepEqual(
        await cdp.evaluate(
          "Array.from(document.querySelectorAll('#sales-panel [data-sales-order]')).map(e=>e.dataset.salesOrder)",
        ),
        [noRec.order_id, mainId],
      );
      await put('#sales-order-number', mainNumber);
      await a.click('#sales-panel .sales-filters button[type="submit"]');
      await idle();
      assert.equal(
        await cdp.evaluate("document.querySelectorAll('#sales-panel [data-sales-order]').length"),
        1,
      );
      await shot('09-business-number-search');
      const planner = h.client();
      await planner.login();
      const handed = await planner.call(
        '/production/v1/demand/detail',
        { orderId: mainId },
        h.people.customerId,
      );
      assert.equal(handed.status, 200);
      const handoff = (await handed.json()).data;
      assert.equal(handoff.orderNumber, mainNumber);
      assert.equal(handoff.items.length, 2);
      assert.equal(handoff.makeCandidates.length, 2);
      const independent = await planner.call(
        '/production/v1/demand/detail',
        { orderId: noRec.order_id },
        h.people.customerId,
      );
      assert.equal(independent.status, 200);
      const independentDemand = (await independent.json()).data;
      assert.equal(independentDemand.productionAuthorized, true);
      assert.deepEqual(independentDemand.makeCandidates ?? [], []);
      assert.deepEqual(await stockFingerprint(db), inventoryBefore);
      assert.equal(
        (
          await db.runtime.query(
            'SELECT count(*)::int n FROM sales.sales_order WHERE order_id=$1',
            [mainId],
          )
        ).rows[0].n,
        1,
      );
      report.checks.push(
        'persistent-stage-resumption-refresh-relogin',
        'multiline-automatic-inventory-and-recommendations',
        'read-failure-distinguished-from-empty',
        'three-linear-stages',
        'lost-final-response-recovery-no-duplicates',
        'same-SO-Planning-handoff-no-inventory-effects',
      );
      assert.deepEqual(report.errors, []);
      report.passed = true;
      report.stage = 'completed';
    } finally {
      if (!report.passed && browser) {
        report.failureUi = await browser.cdp
          .evaluate(
            "({text:document.querySelector('#sales-panel')?.innerText,requests:window.__salesQA?.requests})",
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
console.log(
  JSON.stringify({
    passed: report.passed,
    stage: report.stage,
    screenshots: report.screenshots.length,
    error: report.error,
  }),
);
