import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  mesBrowserHarness,
  mesFacts,
  mesInventory,
} from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { optionCommand } from '../../apps/backend/dist/tests/support/inbound-harness.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { request } from '../../apps/backend/dist/tests/support/synthetic-command.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
import { receiptStock } from './receiving-browser.mjs';

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve(
  process.env.INTEGRATED_WORKFLOW_BROWSER_OUTPUT ?? 'artifacts/tests/integrated-workflow',
);
mkdirSync(output, { recursive: true });
const report = {
  passed: false,
  fixtureOnly:
    'Synthetic customer, accounts and measured unlinked SHEET receipts; every Sales/Planning/Execution transaction below uses visible UI.',
  scenarios: [],
  screenshots: [],
  interactions: [],
  errors: [],
};
const dimensions = { thickness: '2', width: '500', length: '1200' };
const routes = ['GUILLOTINE_1M', 'PUNCH'];
const usernames = {
  ACT_SALES: 'sales.first',
  ACT_PLAN: 'sales.plan',
  GUILLOTINE_1M: 'sales.mes-guillotine',
  PUNCH: 'sales.mes-punch',
};
const line = (name) => '.sales-registration-form [id$="-' + name + '"]';
let phase = 'fixture',
  browser,
  materialOption,
  currentScenario;
const scaledKg = (value) => {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
};
async function materials(db, h, scenario) {
  const { app, warehouse, wh } = h.fixture;
  const proc = await app.identity.context(warehouse.tokens.get('ACT-PROC'), 'ACT-PROC');
  if (!materialOption) {
    materialOption = optionCommand('MATERIAL_TYPE', 'SHEET');
    completed(await app.command(JSON.stringify(materialOption), proc), 'accepted');
  }
  const material = materialOption;
  const waybillId = randomUUID(),
    receiptId = randomUUID();
  const codes = Array.from(
    { length: scenario.parallel ? 2 : 1 },
    (_, i) => `${scenario.name}-SHEET-${i + 1}-${randomUUID().slice(0, 8)}`,
  );
  const kg = scenario.parallel ? '55' : '110';
  const receipt = request({
    command: 'ConfirmPurchaseReceiving',
    target: { kind: 'inbound-arrival', id: randomUUID() },
    payload: {
      arrivalDateJalali: '1405-09-05',
      originNetKg: '110',
      weightSourceWaybillId: waybillId,
      waybills: [{ waybillId, reference: scenario.name + '-WB-' + randomUUID() }],
      warehouseReceipts: [{ receiptId, reference: scenario.name + '-WR-' + randomUUID() }],
      units: codes.map((code) => ({
        receivedUnitId: randomUUID(),
        waybillId,
        receiptId,
        internalSystemCode: code,
        productNumber: scenario.name + '-SHEET-2MM',
        association: { kind: 'UNLINKED' },
        actual: {
          materialTypeOptionId: material.target.id,
          widthM: '0.5',
          thicknessMm: '2',
          unitWeightKg: kg,
        },
        acceptance: { confirmed: true, unordered: true },
        locationId: randomUUID(),
      })),
    },
    preconditions: { lineProgress: [] },
  });
  completed(await app.command(JSON.stringify(receipt), wh), 'accepted');
  return Promise.all(
    codes.map(async (code) => ({ ...(await receiptStock(db.runtime, code)), code })),
  );
}
async function inventoryFingerprint(db) {
  return (
    await db.runtime.query(
      `SELECT jsonb_build_object('ledger',(SELECT jsonb_agg(to_jsonb(x) ORDER BY ledger_id) FROM inventory.ledger x),'issues',(SELECT count(*) FROM inventory.production_issue),'allocations',(SELECT count(*) FROM production.allocation)) AS value`,
    )
  ).rows[0].value;
}
try {
  await withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const customerName = 'مشتری نمونه آذر — تمرین یکپارچه';
      await db.owner.query('UPDATE sales.customer SET display_name=$2 WHERE customer_id=$1', [
        h.people.customerId,
        customerName,
      ]);
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      const { cdp } = browser,
        raw = p5aActions(cdp);
      // Observe real Sales requests so persistent registration saves settle before
      // moving to another stage/account. No response or business fact is replaced.
      const salesReads = `(()=>{const original=fetch.bind(window);window.__integratedSales={inflight:0};window.fetch=async(path,init)=>{if(!String(path).startsWith('/ui-api/sales/v1/'))return original(path,init);const q=window.__integratedSales;q.inflight++;let done=false;const finish=()=>{if(!done){done=true;q.inflight--;}};try{const reply=await original(path,init),json=reply.json.bind(reply);reply.json=async()=>{try{return await json();}finally{finish();}};return reply;}catch(error){finish();throw error;}};})();`;
      await cdp.call('Page.addScriptToEvaluateOnNewDocument', { source: salesReads });
      await cdp.evaluate(salesReads);
      report.chromium = browser.version;
      cdp.on('Runtime.exceptionThrown', (error) =>
        report.errors.push(
          error.exceptionDetails.exception?.description ?? error.exceptionDetails.text,
        ),
      );
      const actions = [];
      const prestarted = new Set();
      cdp.on('Network.requestWillBeSent', ({ request: sent }) => {
        if (
          sent.url.startsWith(h.origin + '/ui-api/') &&
          sent.url.endsWith('/commands') &&
          sent.postData
        ) {
          const { command, target } = JSON.parse(sent.postData);
          actions.push({ command, target });
        }
      });
      const click = async (selector, type = 'navigation') => {
        report.interactions.push({ phase, type, selector });
        await raw.click(selector);
        await raw.idle();
        await p5aUntil(
          () => cdp.evaluate('window.__integratedSales.inflight===0'),
          'Sales registration read/write did not settle',
          20000,
        );
      };
      const value = async (selector, text, event = 'input', type = 'form-entry') => {
        report.interactions.push({ phase, type, selector });
        await raw.wait(selector);
        await raw.value(selector, text, event);
      };
      const action = (name, id, type) =>
        click(`[data-action="p5a-${name}"]${id ? `[data-id="${id}"]` : ''}`, type);
      const commit = async (name, id) => {
        await action(name, id, 'business-decision');
        if (await raw.visible('[data-action=p5a-confirm]'))
          await action('confirm', undefined, 'necessary-confirmation');
      };
      async function screenshot(name, selector) {
        for (const [width, height] of [
          [1366, 768],
          [1920, 1080],
          [1024, 768],
        ]) {
          await cdp.call('Emulation.setDeviceMetricsOverride', {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: false,
          });
          const layout = await cdp.evaluate(
            `(async()=>{await document.fonts.ready;const target=document.querySelector(${JSON.stringify(selector)});if(!target)throw Error('Missing screenshot target');target.scrollIntoView({block:'start'});const overlap=[...document.querySelectorAll('.mes-branch-route > li')].some(row=>{const button=row.querySelector(':scope > button');if(!button||!row.firstChild)return false;const range=document.createRange();range.selectNodeContents(row.firstChild);const control=button.getBoundingClientRect();return[...range.getClientRects()].some(text=>Math.min(text.right,control.right)-Math.max(text.left,control.left)>0.5&&Math.min(text.bottom,control.bottom)-Math.max(text.top,control.top)>0.5)});return{rtl:getComputedStyle(target).direction,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,overlap};})()`,
          );
          assert.deepEqual(
            layout,
            { rtl: 'rtl', overflow: false, overlap: false },
            name + ' ' + width,
          );
          const path = join(output, name + '-' + width + '.png');
          writeFileSync(
            path,
            Buffer.from(
              (await cdp.call('Page.captureScreenshot', { format: 'png' })).data,
              'base64',
            ),
          );
          report.screenshots.push(path);
        }
        await cdp.call('Emulation.setDeviceMetricsOverride', {
          width: 1366,
          height: 768,
          deviceScaleFactor: 1,
          mobile: false,
        });
      }
      async function canonicalIntentSettled() {
        await p5aUntil(
          () =>
            cdp.evaluate(
              "!['navard-p4b-sales-pending-v1','navard-p5a-production-pending-v1','navard-p5b-execution-pending-v1'].some(key=>sessionStorage.getItem(key))&&!document.querySelector('#recover')?.getClientRects().length",
            ),
          'The normal successful action did not reconcile its original browser intent before account switching',
          35000,
        );
      }
      async function logout() {
        await canonicalIntentSettled();
        phase = 'authentication';
        await click('#logout');
        await raw.wait('#username');
        await p5aUntil(
          () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
          'Logout did not settle',
        );
      }
      async function login(username, role, panel) {
        phase = 'authentication';
        await value('#username', username);
        await value('#password', 'synthetic sales individual password');
        await click('#login-form button');
        await raw.wait('#role');
        await value('#role', role, 'change');
        await raw.idle();
        if (panel && !(await raw.visible('#' + panel + '-panel'))) await click('#show-' + panel);
        await raw.idle();
      }
      async function orderState(id) {
        return (
          await db.runtime.query(
            'SELECT state FROM production.production_order WHERE order_id=$1',
            [id],
          )
        ).rows[0]?.state;
      }
      async function operationState(id) {
        return (
          await db.runtime.query('SELECT state FROM production.operation WHERE operation_id=$1', [
            id,
          ])
        ).rows[0]?.state;
      }
      async function waitState(id, expected) {
        await p5aUntil(
          async () => (await operationState(id)) === expected,
          'Operation did not reach ' + expected,
        );
      }
      async function operation(op, category = 'ready', queueShot) {
        await login(usernames[op.station], 'ACT-OP', 'execution');
        phase = currentScenario + '-operator-task-selection';
        await click('#p5b-tab-' + category);
        await raw.wait('#p5b-work-' + op.id);
        if (queueShot) await screenshot(queueShot, '#execution-panel');
        await click('#p5b-work-' + op.id);
        await raw.wait('#p5b-detail');
        await p5aUntil(
          () =>
            cdp.evaluate(
              `document.querySelector('#p5b-detail details bdi')?.textContent===${JSON.stringify(op.id)}`,
            ),
          'The selected operation detail did not render its exact authoritative identity',
        );
      }
      async function manager(op, category = 'done') {
        await login(usernames.ACT_PLAN, 'ACT-PLAN', 'execution');
        phase = currentScenario + '-manager-monitoring-selection';
        const customer = '#p5b-customer-' + h.people.customerId;
        if (await raw.visible(customer)) await click(customer);
        await click('#p5b-tab-' + category);
        await click('#p5b-work-' + op.id);
        await raw.wait('.mes-route-monitor');
      }
      async function instruction(op, source, pieces, max) {
        phase = currentScenario + '-station-instructions';
        const prefix = '#p5a-instruction-',
          field = (name) => prefix + name + '-' + op.id;
        await cdp.evaluate(
          `(()=>{const input=document.querySelector(${JSON.stringify(field('description'))});input.closest('details').open=true;})()`,
        );
        await value(
          field('description'),
          op.station === 'GUILLOTINE_1M'
            ? 'برش ورق خام به قطعات ۵۰۰ در ۱۲۰۰ میلی‌متر؛ ثبت وزن واقعی و جداسازی باقیمانده سالم.'
            : 'سوراخ‌کاری قطعات طبق نقشهٔ تمرینی؛ کنترل تعداد قطعات و ثبت وزن واقعی پس از پانچ.',
        );
        await value(field('mode'), 'TRANSFORM', 'change');
        await value(field('source'), source ? 'ISSUED' : 'PREDECESSOR', 'change');
        if (source) {
          await value(field('input-choice'), 'SELECTED', 'change');
          await click('#p5a-instruction-unit-' + op.id + '-' + source.id, 'business-decision');
        }
        for (const [name, v] of Object.entries({
          max,
          kind: 'SHEET',
          output: 'ورق ۲ میلی‌متر ۵۰۰ در ۱۲۰۰ طبق نقشهٔ تمرینی',
          ...dimensions,
          pieces,
        }))
          await value(field(name), v, name === 'kind' ? 'change' : 'input');
        await click('#p5a-instruction-save-' + op.id, 'business-decision');
        await p5aUntil(
          async () =>
            (
              await db.runtime.query(
                'SELECT count(*)::int AS n FROM production.station_instruction WHERE operation_id=$1',
                [op.id],
              )
            ).rows[0].n === 1,
          'Instruction not saved',
        );
        assert.equal(
          await raw.visible('[data-action=p5a-confirm]'),
          false,
          'Routine instruction unexpectedly required confirmation',
        );
      }
      async function perform(op, measured, label) {
        await operation(
          op,
          prestarted.has(op.id) ? 'active' : 'ready',
          label + '-12-operator-work-queue',
        );
        phase = label + '-instruction';
        await screenshot(label + '-13-operator-instruction', '#execution-panel');
        assert.equal(await raw.visible('#p5b-complete-order'), false);
        if (!prestarted.has(op.id)) await click('#p5b-begin', 'business-decision');
        else assert.equal(await operationState(op.id), 'IN_PROGRESS');
        await raw.wait('#p5b-result');
        await click('#p5b-result', 'business-decision');
        phase = label + '-measured-result';
        await value('[id^="p5b-actual-input-"]', measured.input);
        await value('#p5b-actual-output', measured.output);
        await value('#p5b-actual-pieces', measured.pieces);
        if (measured.remainder) {
          await click('[id^="p5b-has-remainder-"]', 'business-decision');
          await value('[id^="p5b-actual-remainder-"]', measured.remainder);
        }
        if (measured.scrap) {
          await click('[id^="p5b-has-scrap-"]', 'business-decision');
          await value('[id^="p5b-actual-scrap-"]', measured.scrap);
        }
        await screenshot(label + '-14-operator-result', '#execution-panel');
        await click('#p5b-review-result', 'business-decision');
        await click('#p5b-confirm', 'necessary-confirmation');
        await waitState(op.id, 'COMPLETED');
        await p5aUntil(
          () =>
            cdp.evaluate(
              "document.querySelector('#p5b-detail > strong')?.textContent==='انجام‌شده'&&!sessionStorage.getItem('navard-p5b-execution-pending-v1')",
            ),
          'The operator did not receive its canonical completed result',
          35000,
        );
        await logout();
      }
      for (const scenario of [
        { name: 'A-sequential', parallel: false },
        { name: 'B-parallel', parallel: true },
      ]) {
        currentScenario = scenario.name;
        const result = {
          ...scenario,
          passed: false,
          customerName,
          dimensionsMm: dimensions,
          requestedPieces: '10',
          accounts: usernames,
          route: routes,
          instructions:
            'Guillotine cuts rectangles; Punch drills the approved synthetic hole pattern. Machine capacities and factory measurements are not qualified by synthetic rehearsal.',
        };
        report.scenarios.push(result);
        phase = 'fixture';
        const sources = await materials(db, h, scenario);
        result.materials = sources;
        const inventoryBefore = await inventoryFingerprint(db);
        await login(usernames.ACT_SALES, 'ACT-SALES', 'sales');
        phase = scenario.name + '-sales-order';
        await value('#sales-customer-search', customerName);
        await click('#sales-panel .sales-customers li:not([hidden]) button');
        await click('#sales-new-order', 'business-decision');
        await value(line('type'), 'SHEET', 'change');
        for (const [name, v] of Object.entries({
          ...dimensions,
          pieces: '10',
          grade: 'ST37',
          description:
            'ورق ۲ میلی‌متر، برش و سوراخ‌کاری طبق نقشهٔ تمرینی؛ وزن واقعی ثبت شود. تمرین نمایشی؛ ارسال خارج از محدوده است.',
        }))
          await value(line(name), v);
        // Current registration combines technical/delivery notes in one visible
        // field; shipment policy remains an explicit choice under delivery terms.
        await cdp.evaluate(
          `document.querySelector(${JSON.stringify(line('partial'))}).closest('details').open=true`,
        );
        await value(line('partial'), 'false', 'change');
        await screenshot(scenario.name + '-01-sales-entry', '#sales-panel');
        await screenshot(
          scenario.name + '-02-dimensional-specifications',
          '.sales-registration-form',
        );
        await click('#sales-to-materials', 'business-decision');
        phase = scenario.name + '-sales-recommendation';
        await raw.wait('#sales-material-item');
        await value('#sales-supply-method', 'MAKE', 'change', 'business-decision');
        for (const source of sources) {
          await value('#sales-material-code', source.code);
          await click('#sales-material-find');
          await raw.wait(`[data-make-unit="${source.id}"]`);
          await screenshot(
            scenario.name + '-03-material-availability-' + source.code.split('-SHEET-')[1],
            '#sales-panel',
          );
          if (!scenario.parallel)
            await click(`[data-make-unit="${source.id}"]`, 'business-decision');
        }
        await screenshot(scenario.name + '-04-material-recommendation', '#sales-panel');
        await click('#sales-to-review', 'business-decision');
        await click('#sales-approve-order', 'business-decision');
        await p5aUntil(
          () =>
            cdp.evaluate(
              "Boolean(document.querySelector('#sales-return-orders')?.getClientRects().length)&&document.querySelector('#sales-panel h2')?.textContent==='سفارش با موفقیت ثبت شد'",
            ),
          'Sales approval not shown',
        );
        const approved = actions.findLast((row) => row.command === 'FinalizeSalesRegistration');
        assert.ok(approved);
        const sale = (
          await db.runtime.query(
            'SELECT order_id AS id,items,customer_name AS customer,state,registration FROM sales.sales_order WHERE order_id=$1',
            [approved.target.id],
          )
        ).rows[0];
        assert.deepEqual(sale.items[0].dimensionsMm, dimensions);
        assert.equal(sale.items[0].requestedPieces, '10');
        assert.equal(sale.items[0].allowPartialShipment, false);
        assert.match(sale.items[0].description, /ارسال خارج از محدوده است/u);
        assert.equal(sale.state, 'CONFIRMED');
        assert.equal(sale.registration.stage, 'FINALIZED');
        assert.equal(sale.registration.supplyMethod, 'MAKE');
        assert.deepEqual(
          await inventoryFingerprint(db),
          inventoryBefore,
          'Sales changed inventory',
        );
        result.salesOrderId = sale.id;
        result.materialSelectionMode = scenario.parallel
          ? 'PLANNING_WITHOUT_SALES_RECOMMENDATION'
          : 'SALES_RECOMMENDATION';
        const recordedCandidates = (
          await db.runtime.query(
            'SELECT make_candidates FROM sales.fulfillment_assessment WHERE order_id=$1',
            [sale.id],
          )
        ).rows[0].make_candidates;
        assert.ok(recordedCandidates === null || Array.isArray(recordedCandidates));
        assert.equal(recordedCandidates?.length ?? 0, scenario.parallel ? 0 : sources.length);
        await screenshot(scenario.name + '-05-approved-sales', '#sales-panel');
        await logout();
        await login(usernames.ACT_PLAN, 'ACT-PLAN', 'production');
        phase = scenario.name + '-planning-review';
        await screenshot(scenario.name + '-06-incoming-workbench', '#production-panel');
        await action('select-demand', sale.id);
        await screenshot(scenario.name + '-07-order-review', '#production-panel');
        await value('#p5a-material-basis-kg', '110');
        await value(
          '#p5a-material-basis-note',
          'ورق خام ۲ میلی‌متر با وزن اندازه‌گیری‌شده ۱۱۰ کیلوگرم؛ برش مستطیل و پانچ طبق نقشه؛ ارقام سناریو اندازه‌گیری مصنوعی آزمون هستند و محاسبه خودکار وزن نیستند.',
        );
        phase =
          scenario.name + (scenario.parallel ? '-independent-material-selection' : '-allocation');
        await action(scenario.parallel ? 'review-inventory' : 'review-proposals');
        for (const source of sources) {
          await action('review-select-material', source.id, 'business-decision');
          await value(
            '#p5a-review-allocation-kg-' + sale.items[0].id + '-' + source.id,
            scenario.parallel ? '55' : '110',
          );
        }
        await action('draft', sale.items[0].id, 'business-decision');
        let planned;
        await p5aUntil(async () => {
          planned = (
            await db.runtime.query(
              'SELECT order_id AS id,record FROM production.production_order WHERE sales_order_id=$1',
              [sale.id],
            )
          ).rows[0];
          return !!planned;
        }, 'Planning draft missing');
        const initialAllocations = (
          await db.runtime.query(
            'SELECT state,record FROM production.allocation WHERE order_id=$1 ORDER BY allocation_id',
            [planned.id],
          )
        ).rows;
        assert.equal(initialAllocations.length, sources.length);
        for (const source of sources) {
          const allocation = initialAllocations.find((row) => row.record.unitId === source.id);
          assert.ok(
            allocation,
            'The explicitly reviewed source must be assigned atomically with the draft',
          );
          assert.equal(allocation.state, 'ASSIGNED');
          assert.equal(allocation.record.kg, scenario.parallel ? '55' : '110');
          assert.equal(
            (await mesInventory(db, source.id)).state,
            'AVAILABLE',
            'Planning assignment must not issue stock before release',
          );
        }
        result.productionOrderId = planned.id;
        phase = scenario.name + '-route-composition';
        if (scenario.parallel) {
          await action('enable-parallel', undefined, 'route-composition');
          for (const index of [0, 1]) {
            await value('#p5a-branch-name-' + index, index ? 'شاخه دوم' : 'شاخه اول');
            await value('#p5a-branch-pieces-' + index, '5');
            for (const station of routes) {
              await value('#p5a-branch-station-' + index, station, 'change');
              await action('branch-add-station-' + index, undefined, 'route-composition');
            }
          }
        } else
          for (const station of routes) {
            await value('#p5a-route-station', station, 'change');
            await action('add-route', undefined, 'route-composition');
          }
        await screenshot(
          scenario.name +
            (scenario.parallel ? '-09-parallel-route-editor' : '-08-sequential-route-editor'),
          '#p5a-route-editor',
        );
        await action('save-route', undefined, 'business-decision');
        await p5aUntil(
          async () => (await orderState(planned.id)) === 'PLANNED',
          'Route did not persist',
        );
        planned = (
          await db.runtime.query(
            'SELECT record FROM production.production_order WHERE order_id=$1',
            [planned.id],
          )
        ).rows[0].record;
        phase = scenario.name + '-allocation';
        // The current incoming-review workflow already assigned these exact
        // materials with DraftProductionOrder; review them without double allocation.
        await action('stage-material');
        await screenshot(scenario.name + '-10-material-allocation', '#production-panel');
        await action('stage-route');
        const draftDescription =
          'پیش‌نویس معتبر این ایستگاه باید هنگام ذخیرهٔ دستور ایستگاه دیگر حفظ شود.';
        const draftSelector = '#p5a-instruction-description-' + planned.route[0].id;
        phase = scenario.name + '-draft-preservation-probe';
        await value(draftSelector, draftDescription);
        await cdp.evaluate(
          `window.__draftProbeInput=document.querySelector(${JSON.stringify(draftSelector)})`,
        );
        // Save another operation first, forcing an authoritative full route readback.
        for (const index of [1, 0, ...planned.route.slice(2).map((_, i) => i + 2)]) {
          await instruction(
            planned.route[index],
            index % 2 === 0 ? sources[Math.floor(index / 2)] : undefined,
            scenario.parallel ? '5' : '10',
            index % 2 ? (scenario.parallel ? '47.1' : '94.2') : scenario.parallel ? '55' : '110',
          );
          if (index === 1) {
            await p5aUntil(
              () =>
                cdp.evaluate(
                  `document.querySelector(${JSON.stringify(draftSelector)})!==window.__draftProbeInput`,
                ),
              'Instruction save did not replace the readback form',
            );
            assert.equal(
              await cdp.evaluate(`document.querySelector(${JSON.stringify(draftSelector)}).value`),
              draftDescription,
              'Saving another instruction discarded an unsaved valid draft',
            );
            result.unsavedInstructionDraftPreservedAfterOtherSave = true;
            await screenshot(
              scenario.name + '-07b-preserved-instruction-draft',
              '#production-panel',
            );
          }
        }
        phase = scenario.name + '-release-and-issue';
        if (await raw.visible('[data-action=p5a-stage-release]')) await action('stage-release');
        await raw.wait('[data-action=p5a-release-order]');
        await commit('release-order');
        await screenshot(scenario.name + '-11-production-release', '#production-panel');
        const allocations = (
          await db.runtime.query(
            'SELECT allocation_id AS id FROM production.allocation WHERE order_id=$1 ORDER BY allocation_id',
            [planned.id],
          )
        ).rows;
        for (const allocation of allocations) await commit('issue', allocation.id);
        for (const source of sources)
          assert.equal((await mesInventory(db, source.id)).state, 'ISSUED_TO_PRODUCTION');
        result.operations = planned.route;
        await logout();
        const route = planned.route;
        if (scenario.parallel) {
          await operation(route[2]);
          phase = scenario.name + '-independent-branch-readiness';
          await raw.wait('#p5b-begin');
          await screenshot(scenario.name + '-15-independent-second-branch', '#execution-panel');
          await logout();
        }
        for (let index = 0; index < route.length; index++) {
          const first = index % 2 === 0;
          const measured = first
            ? scenario.parallel
              ? { input: '55', output: '47.1', pieces: '5', remainder: '6.4', scrap: '1.5' }
              : { input: '110', output: '94.2', pieces: '10', remainder: '12.8', scrap: '3' }
            : scenario.parallel
              ? { input: '47.1', output: '47', pieces: '5', scrap: '0.1' }
              : { input: '94.2', output: '94', pieces: '10', scrap: '0.2' };
          await perform(route[index], measured, scenario.name + '-op-' + (index + 1));
          await manager(route[index]);
          phase = scenario.name + '-monitoring';
          if (scenario.parallel && index === 1) {
            const waiting = await cdp.evaluate(
              "document.querySelector('.mes-route-monitor').innerText",
            );
            assert.match(
              waiting,
              /در انتظار ایستگاه پیشین/u,
              'Unfinished branch successor must be labeled waiting',
            );
          }
          await screenshot(
            scenario.name +
              (scenario.parallel ? '-17-parallel-monitor-' : '-16-sequential-monitor-') +
              index,
            '.mes-route-monitor',
          );
          if (index < route.length - 1)
            assert.equal(
              await raw.visible('#p5b-complete-order'),
              false,
              'Premature final completion offered',
            );
          await logout();
          if (scenario.parallel && index === 0) {
            // Different machines execute independent branches at the same time.
            for (const op of [route[2], route[1]]) {
              await operation(op);
              phase = scenario.name + '-concurrent-start-checkpoint';
              await click('#p5b-begin', 'business-decision');
              await waitState(op.id, 'IN_PROGRESS');
              await p5aUntil(
                () =>
                  cdp.evaluate(
                    "document.querySelector('#p5b-detail > strong')?.textContent==='در حال انجام'&&!sessionStorage.getItem('navard-p5b-execution-pending-v1')",
                  ),
                'The operator did not receive its canonical start result',
                35000,
              );
              prestarted.add(op.id);
              await logout();
            }
            await manager(route[1], 'active');
            phase = scenario.name + '-concurrent-monitoring-checkpoint';
            const active = await cdp.evaluate(
              "[...document.querySelectorAll('.mes-branch-route > li')].filter(row=>row.dataset.stageState==='current'&&row.innerText.includes('در حال انجام')).length",
            );
            assert.equal(
              active,
              2,
              'Manager must see both independent branches executing on different machines',
            );
            result.concurrentOperatorEvidence = await cdp.evaluate(
              "[...document.querySelectorAll('.mes-branch-route > li')].filter(row=>row.dataset.stageState==='current'&&row.innerText.includes('در حال انجام')).map(row=>row.innerText)",
            );
            for (const account of ['sales.mes-guillotine', 'sales.mes-punch'])
              assert.ok(
                result.concurrentOperatorEvidence.some(
                  (text) =>
                    text.includes(account) &&
                    text.includes('شروع') &&
                    /[۰-۹0-9]{2}:[۰-۹0-9]{2}/u.test(text),
                ),
                'Every active branch must expose its actual operator and start time',
              );
            assert.equal(await raw.visible('#p5b-complete-order'), false);
            assert.equal(
              (await mesInventory(db, sources[1].id)).kg,
              '55',
              'Beginning a branch must not consume its material',
            );
            result.concurrentOperations = [route[2].id, route[1].id];
            await screenshot(scenario.name + '-17-concurrent-branches', '.mes-route-monitor');
            await logout();
          }
        }
        await manager(route.at(-1));
        phase = scenario.name + '-final-closure';
        await screenshot(scenario.name + '-18-completed-production-review', '#execution-panel');
        await click('#p5b-complete-order', 'business-decision');
        await click('#p5b-confirm', 'necessary-confirmation');
        await click('#p5b-close', 'business-decision');
        await click('#p5b-confirm', 'necessary-confirmation');
        await p5aUntil(
          async () => (await orderState(planned.id)) === 'CLOSED',
          'Final managerial closure missing',
        );
        await canonicalIntentSettled();
        await p5aUntil(
          () =>
            cdp.evaluate("document.querySelector('#p5b-detail')?.innerText.includes('بسته‌شده')"),
          'The manager did not receive the canonical closed order state',
        );
        await raw.wait('.mes-route-monitor');
        await screenshot(scenario.name + '-19-closed-production', '#execution-panel');
        result.finalState = await orderState(planned.id);
        result.facts = await mesFacts(db, planned.id);
        result.stationResults = (
          await db.runtime.query(
            "SELECT operation_id AS id,data,issuer,subject,occurred_at FROM production.station_event WHERE order_id=$1 AND kind='RESULT' ORDER BY operation_id",
            [planned.id],
          )
        ).rows;
        const sumFacts = (predicate) =>
          result.facts.filter(predicate).reduce((sum, row) => sum + scaledKg(row.data.kg), 0n);
        assert.equal(
          sumFacts((row) => row.kind === 'OUTPUT' && row.data.disposition === 'FINAL'),
          scaledKg('94'),
        );
        assert.equal(
          sumFacts((row) => row.kind === 'RESIDUAL'),
          scaledKg('12.8'),
        );
        assert.equal(
          sumFacts((row) => row.kind === 'SCRAP'),
          scaledKg('3.2'),
        );
        const leaves = planned.branches
          ? planned.branches.map(
              (branch) => planned.route.filter((row) => row.branchId === branch.id).at(-1).id,
            )
          : [planned.route.at(-1).id];
        assert.equal(
          result.stationResults
            .filter((row) => leaves.includes(row.id))
            .reduce((sum, row) => sum + BigInt(row.data.actualPieces), 0n),
          10n,
        );
        result.inventory = await Promise.all(sources.map((source) => mesInventory(db, source.id)));
        for (const stock of result.inventory) assert.equal(stock.kg, '0');
        result.derivedUnits = await Promise.all(
          result.facts
            .filter((row) => ['OUTPUT', 'RESIDUAL'].includes(row.kind))
            .map(async (row) => {
              const stock = await mesInventory(db, row.data.unitId);
              const wip = row.kind === 'OUTPUT' && row.data.disposition === 'WIP';
              assert.equal(stock.state, wip ? 'CONSUMED' : 'AVAILABLE');
              assert.equal(scaledKg(stock.kg), wip ? 0n : scaledKg(row.data.kg));
              assert.equal(stock.reserved, '0');
              return {
                unitId: row.data.unitId,
                kind: row.kind,
                disposition: row.data.disposition,
                ...stock,
              };
            }),
        );
        result.passed = true;
        await logout();
      }
      assert.deepEqual(report.errors, []);
      report.commands = actions;
      report.passed = true;
    } catch (error) {
      if (browser) {
        try {
          writeFileSync(
            join(output, 'failure.png'),
            Buffer.from(
              (await browser.cdp.call('Page.captureScreenshot', { format: 'png' })).data,
              'base64',
            ),
          );
          report.failureScreen = await browser.cdp.evaluate(
            "({planning:document.querySelector('#production-panel')?.innerText,execution:document.querySelector('#execution-panel')?.innerText,sales:document.querySelector('#sales-panel')?.innerText,status:document.querySelector('#feedback')?.innerText})",
          );
          report.failureControls = await browser.cdp.evaluate(
            "({buttons:[...document.querySelectorAll('#execution-panel button,#recover,#role,#logout')].map(el=>({id:el.id,disabled:el.disabled,visible:!!el.getClientRects().length})),pendingSlots:Object.keys(sessionStorage).filter(key=>key.includes('pending')).map(key=>({key,present:!!sessionStorage.getItem(key)})),inflight:window.__p5a?.inflight,message:document.querySelector('#message')?.innerText})",
          );
          report.failureExecutionRequests = await browser.cdp.evaluate(
            "window.__p5a?.requests.filter(row=>row.path.includes('/production-execution/')).slice(-15)",
          );
        } catch {
          /* Retain the original scenario failure when Chromium is unavailable. */
        }
      }
      throw error;
    } finally {
      await browser?.close();
      browser = undefined;
      await h.close();
    }
  });
} catch (error) {
  report.failure = { phase, message: error.message, stack: error.stack };
  throw error;
} finally {
  report.interactionCounts = Object.fromEntries(
    [...new Set(report.interactions.map((row) => row.phase))].map((key) => [
      key,
      Object.fromEntries(
        [
          'navigation',
          'form-entry',
          'business-decision',
          'route-composition',
          'necessary-confirmation',
        ].map((type) => [
          type,
          report.interactions.filter((row) => row.phase === key && row.type === type).length,
        ]),
      ),
    ]),
  );
  writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log('Integrated Sales to production closure Chromium scenarios passed.');
