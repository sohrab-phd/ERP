import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { productionPlanningHarness } from '../../apps/backend/dist/tests/support/production-planning-browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
import { postSyntheticCoils } from './receiving-browser.mjs';

const customerName = 'مشتری نمونه آذر';
const technicalDescription = 'ورق صاف فولادی با لبه سالم\nکنترل ابعاد پیش از تحویل';
const deliveryInstructions = 'بسته‌بندی مجزا و تحویل در دو نوبت';
const dimensionsMm = { thickness: '1', width: '500', length: '1000' };
const requestedPieces = '12';
const grade = 'ST37';
const candidate = { code: 'S1-COIL-110', productCode: 'S1-PROD-110', kg: '110', widthM: '1.25' };
const comparison = { code: 'S1-COIL-500', productCode: 'S1-PROD-500', kg: '500', widthM: '1.5' };
const approveCommand = 'ApproveMakeDemand';
const salesCommands = '/ui-api/sales/v1/commands';
const panel = '#sales-panel';
const line = (field) => `#sales-lines [id$="-${field}"]`;

async function stockState(db) {
  return (
    await db.owner.query(`SELECT jsonb_build_object(
    'balance',(SELECT jsonb_agg(to_jsonb(b) ORDER BY installation_id,authority_scope,unit_id) FROM inventory.balance b),
    'ledger',(SELECT jsonb_agg(to_jsonb(l) ORDER BY installation_id,authority_scope,ledger_id) FROM inventory.ledger l),
    'reservations',(SELECT count(*)::int FROM inventory.reservation),
    'reservationRequests',(SELECT count(*)::int FROM inventory.reservation_request),
    'allocations',(SELECT count(*)::int FROM production.allocation),
    'issues',(SELECT count(*)::int FROM inventory.production_issue),
    'productionOrders',(SELECT count(*)::int FROM production.production_order),
    'productionOrigins',(SELECT count(*)::int FROM inventory.production_origin)
  ) AS state`)
  ).rows[0].state;
}

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve(
  process.env.SALES_SCENARIO1_BROWSER_OUTPUT ?? 'artifacts/tests/sales-scenario1',
);
mkdirSync(output, { recursive: true });
const report = { scenario: 'Sales Scenario 1 dimension-and-piece MAKE handoff', passed: false };
try {
  await withDatabase(async (db) => {
    const h = await productionPlanningHarness(db, {
      receivingLocation: { id: randomUUID(), label: 'انبار آزمون تقاضای ورق' },
    });
    let browser;
    const errors = [],
      approvals = [];
    try {
      report.stage = 'isolated receipt fixtures';
      await db.owner.query('UPDATE sales.customer SET display_name=$2 WHERE customer_id=$1', [
        h.people.customerId,
        customerName,
      ]);
      const [source, otherSource] = await postSyntheticCoils(db.runtime, h.fixture, 'S1', [
        candidate,
        comparison,
      ]);
      const inventoryBefore = await stockState(db);
      browser = await startP5aBrowser(h.origin, output);
      report.chromium = browser.version;
      const { cdp } = browser,
        a = p5aActions(cdp);
      cdp.on('Runtime.exceptionThrown', (error) =>
        errors.push(error.exceptionDetails.exception?.description ?? error.exceptionDetails.text),
      );
      cdp.on('Network.requestWillBeSent', ({ request: sent }) => {
        if (sent.url !== h.origin + salesCommands || !sent.postData) return;
        const command = JSON.parse(sent.postData);
        if (command.command === approveCommand) approvals.push(sent.postData);
      });

      async function shot(name, width, height, selector) {
        await cdp.call('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const layout = await cdp.evaluate(`(async()=>{
          await document.fonts.ready;
          const target=document.querySelector(${JSON.stringify(selector)});
          target.scrollIntoView({block:'start'});
          return {viewport:innerWidth,content:document.documentElement.clientWidth,width:document.documentElement.scrollWidth,
            direction:getComputedStyle(target).direction,font:getComputedStyle(target).fontFamily};
        })()`);
        assert.equal(layout.viewport, width);
        assert.ok(layout.width <= layout.content + 1, `Horizontal overflow at ${width}`);
        assert.equal(layout.direction, 'rtl');
        assert.match(layout.font, /Vazirmatn/u);
        const image = Buffer.from(
          (await cdp.call('Page.captureScreenshot', { format: 'png' })).data,
          'base64',
        );
        assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [width, height]);
        writeFileSync(join(output, name + '.png'), image);
      }

      async function seller() {
        await a.wait('#username');
        await a.value('#username', 'sales.first');
        await a.value('#password', 'synthetic sales individual password');
        await a.click('#login-form button');
        await a.wait('#role');
        await a.value('#role', 'ACT-SALES', 'change');
      }

      async function selectCustomer() {
        await a.wait('#sales-customer-search');
        await a.value('#sales-customer-search', customerName);
        await a.click(`${panel} .sales-customers li:not([hidden]) button`);
      }

      async function stage(status, completedSteps) {
        const selector = `${panel} .sales-flow-status strong`;
        await p5aUntil(
          () =>
            cdp.evaluate(
              `document.querySelector(${JSON.stringify(selector)})?.textContent === ${JSON.stringify(status)}`,
            ),
          'Sales stage did not show ' + status,
        );
        const progression = await cdp.evaluate(`(() => {
          const stepper = document.querySelector('#sales-panel .sales-steps');
          return { active: stepper.querySelectorAll('[aria-current=step]').length,
            complete: stepper.querySelectorAll('[data-complete]').length };
        })()`);
        assert.deepEqual(progression, {
          active: completedSteps === 4 ? 0 : 1,
          complete: completedSteps,
        });
      }

      report.stage = 'customer and dimensional order';
      await seller();
      await selectCustomer();
      await a.click('#sales-new-order');
      await stage('در حال ثبت', 0);
      await a.wait(line('type'));
      await a.value(line('type'), 'ANGLE', 'change');
      assert.equal(await a.visible(line('length')), true);
      assert.equal(await a.visible(line('width')), false);
      await a.value(line('type'), 'SHEET', 'change');
      assert.equal(
        await a.visible(line('kg')),
        false,
        'A new demand still asks for legacy kilograms',
      );
      for (const [field, value] of Object.entries({
        ...dimensionsMm,
        pieces: requestedPieces,
        grade,
        description: technicalDescription,
        delivery: deliveryInstructions,
        partial: 'true',
      })) {
        await a.wait(line(field));
        await a.value(line(field), value);
      }
      await shot('01-order-1920', 1920, 1080, panel);
      await shot('01-order-1366', 1366, 768, panel);
      await shot('01-order-fields-1366', 1366, 768, '#sales-lines');
      await a.value(line('pieces'), '0');
      await a.click('#sales-to-materials');
      await a.wait(line('pieces-error'));
      assert.equal(
        await a.visible('#sales-material-code'),
        false,
        'An invalid count advanced to inventory',
      );
      await a.value(line('pieces'), requestedPieces);
      await a.click('#sales-to-materials');

      report.stage = 'source identification';
      await stage('در حال بررسی تأمین', 1);
      await a.wait('#sales-material-item');
      assert.equal(
        await cdp.evaluate("document.getElementById('sales-material-item').selectedIndex"),
        0,
        'The current order line was not selected in material search',
      );
      for (const [coil, unit] of [
        [comparison, otherSource],
        [candidate, source],
      ]) {
        await a.wait('#sales-material-code');
        await a.value('#sales-material-code', coil.code);
        await a.click('#sales-material-find');
        const action = `[data-make-unit="${unit.id}"]`;
        await a.wait(action);
        const record = await cdp.evaluate(`(() => {
          const item = document.querySelector(${JSON.stringify(action)});
          return item.closest('tr,li,article')?.innerText ?? item.parentElement.innerText;
        })()`);
        assert.ok(
          record.includes(coil.code),
          'A source row did not display its received internal code',
        );
        assert.ok(record.includes(coil.productCode) && record.includes(coil.widthM));
        const kg = coil.kg.replace(/[0-9]/gu, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
        assert.ok(record.includes(kg), 'A source row did not distinguish actual available weight');
        assert.ok(!record.includes(unit.id), 'A source row exposed UUID by default');
      }
      assert.equal(await a.visible(`[data-make-unit="${otherSource.id}"]`), false);
      await shot('02-inventory-1920', 1920, 1080, panel);
      await shot('02-inventory-1366', 1366, 768, panel);
      await shot('02-source-match-1366', 1366, 768, '#sales-panel table');
      await a.click(`[data-make-unit="${source.id}"]`);
      assert.deepEqual(
        await stockState(db),
        inventoryBefore,
        'Sales source selection modified inventory',
      );
      await a.click('#sales-to-supply');

      report.stage = 'supply decision and final review';
      await stage('در انتظار تصمیم', 2);
      await a.click('#sales-select-make');
      await a.wait('#sales-approve-order');
      await stage('آمادهٔ بازبینی', 3);
      assert.equal(await a.visible('#sales-confirm-action'), false);
      assert.equal(
        await cdp.evaluate("document.querySelector('#sales-panel table caption').textContent"),
        'اقلام برای بازبینی',
      );
      await shot('04-final-review-1366', 1366, 768, '#sales-panel .sales-flow-status');
      assert.equal(approvals.length, 0, 'MAKE was sent before final approval');
      const currentOrder = async () =>
        (
          await db.runtime.query(
            `SELECT order_id AS id, state, items, confirmed_assessment_id AS "assessmentId", customer_name AS "customerName"
         FROM sales.sales_order WHERE customer_id=$1 AND state='CONFIRMED'`,
            [h.people.customerId],
          )
        ).rows[0];
      assert.equal(
        await currentOrder(),
        undefined,
        'Approval appeared in PostgreSQL before the final action',
      );

      report.stage = 'lost approval response and recovery';
      await cdp.evaluate(`(() => {
        const fetchOriginal = window.fetch.bind(window);
        window.fetch = async (path, init) => {
          const response = await fetchOriginal(path, init);
          if (path === ${JSON.stringify(salesCommands)} && JSON.parse(init.body).command === ${JSON.stringify(approveCommand)} && response.ok) {
            window.fetch = fetchOriginal;
            throw new TypeError('Controlled loss after real approval response');
          }
          return response;
        };
      })()`);
      // Two synchronous native activations expose any single-flight failure.
      await cdp.evaluate(`(() => {
        const button = document.getElementById('sales-approve-order');
        button.click();
        button.click();
      })()`);
      await p5aUntil(currentOrder, 'The approval did not commit before the response vanished');
      await a.wait('#recover');
      await stage('نتیجهٔ تأیید نامشخص است', 3);
      assert.equal(approvals.length, 1, 'Double activation sent more than one approval');
      await shot('04-recover-1366', 1366, 768, panel);
      const beforeReload = await cdp.evaluate('performance.timeOrigin');
      await cdp.call('Page.reload', { ignoreCache: true });
      await p5aUntil(
        () => cdp.evaluate(`performance.timeOrigin !== ${beforeReload}`).catch(() => false),
        'Chromium did not reload the Sales page',
      );
      await a.wait('#role');
      await a.value('#role', 'ACT-SALES', 'change');
      await selectCustomer();
      await stage('نتیجهٔ تأیید نامشخص است', 3);
      await a.click('#recover');
      await p5aUntil(
        () => cdp.evaluate("!sessionStorage.getItem('navard-p4b-sales-pending-v1')"),
        'The original Sales recovery record did not clear',
      );
      assert.equal(
        await a.visible('#recover'),
        false,
        'The confirmed approval did not clear the warning',
      );
      assert.equal(approvals.length, 2);
      assert.equal(
        approvals[1],
        approvals[0],
        'Recovery changed the canonical command or idempotency key',
      );
      await stage('سفارش تأیید شده', 4);

      const order = await currentOrder();
      assert.equal(order.state, 'CONFIRMED');
      assert.equal(order.customerName, customerName);
      assert.equal(order.items.length, 1);
      const [demand] = order.items;
      const assertDemand = (item) => {
        assert.deepEqual(item.dimensionsMm, dimensionsMm);
        assert.equal(item.requestedPieces, requestedPieces);
        assert.equal(item.grade, grade);
        assert.equal(item.description, technicalDescription);
        assert.equal(item.deliveryInstructions, deliveryInstructions);
        assert.equal(item.type, 'SHEET');
        assert.equal(item.allowPartialShipment, true);
        assert.equal(item.demandedKg, undefined, 'Piece count was persisted as kilograms');
      };
      assertDemand(demand);
      const assessments = (
        await db.runtime.query(
          'SELECT assessment_id AS id, state, fulfillment_mode AS mode, make_candidates AS candidates FROM sales.fulfillment_assessment WHERE order_id=$1',
          [order.id],
        )
      ).rows;
      assert.equal(assessments.length, 1);
      assert.equal(assessments[0].id, order.assessmentId);
      assert.equal(assessments[0].state, 'RECORDED');
      assert.equal(assessments[0].mode, 'MAKE');
      assert.equal(assessments[0].candidates.length, 1);
      assert.equal(assessments[0].candidates[0].unitId, source.id);
      assert.equal(assessments[0].candidates[0].itemId, demand.id);
      const auditEvents = (
        await db.runtime.query(
          'SELECT event_kind AS kind,count(*)::int AS total FROM kernel.audit_event WHERE command=$1 GROUP BY event_kind ORDER BY event_kind',
          [approveCommand],
        )
      ).rows;
      assert.deepEqual(auditEvents, [
        { kind: 'AUD-CMD-ACCEPTED', total: 1 },
        { kind: 'AUD-CMD-REPLAYED', total: 1 },
      ]);
      assert.deepEqual(
        await stockState(db),
        inventoryBefore,
        'Approval or its replay changed warehouse or Production commitments',
      );

      report.stage = 'authorized Planning handoff';
      await a.click('#logout');
      await p5aUntil(
        () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
        'Logout did not settle',
      );
      await a.login();
      await a.customer(h.people.customerId);
      await a.demand(order.id);
      const readback = (await a.log()).findLast(
        (entry) => entry.path.endsWith('/demand/detail') && entry.input?.orderId === order.id,
      )?.value?.data;
      assert.equal(readback.customerId, h.people.customerId);
      assert.equal(readback.state, 'CONFIRMED');
      assert.equal(readback.massStatus, 'REQUIRES_TECHNICAL_ASSESSMENT');
      assert.equal(readback.assessmentId, order.assessmentId);
      assert.ok(!Number.isNaN(Date.parse(readback.assessmentObservedAt)));
      assert.equal(readback.items[0].id, demand.id);
      assertDemand(readback.items[0]);
      assert.equal(readback.makeCandidates.length, 1);
      const [proposal] = readback.makeCandidates;
      assert.equal(proposal.itemId, demand.id);
      assert.equal(proposal.unitId, source.id);
      assert.equal(proposal.kind, 'COIL');
      assert.equal(proposal.internalCode, candidate.code);
      assert.equal(proposal.productCode, candidate.productCode);
      assert.equal(proposal.widthM, candidate.widthM);
      assert.equal(proposal.thicknessMm, '1');
      assert.equal(proposal.currentAvailableKg, '110');
      assert.equal(proposal.eligible, true);
      await a.wait('.sales-piece-demand');
      await shot('05-planning-demand-1366', 1366, 768, '.sales-piece-demand');
      const planningProposals = '#production-panel .sales-piece-demand + fieldset';
      await a.wait(planningProposals);
      assert.ok(
        await cdp.evaluate(
          `document.querySelector(${JSON.stringify(planningProposals)}).innerText.includes(${JSON.stringify(candidate.code)})`,
        ),
      );
      if (await a.visible('[data-action=p5a-draft]')) {
        await a.wait('#p5a-material-basis-kg');
        await a.wait('#p5a-material-basis-note');
        assert.equal(
          await cdp.evaluate("document.getElementById('p5a-material-basis-kg').value"),
          '',
        );
      }
      await shot('05-planning-proposals-1366', 1366, 768, planningProposals);
      assert.deepEqual(
        await stockState(db),
        inventoryBefore,
        'Planning retrieval caused a stock or production mutation',
      );
      assert.deepEqual(errors, []);
      report.evidence = {
        requestedPieces,
        dimensionsMm,
        selectedSource: candidate.code,
        comparisonSource: comparison.code,
        approvalCommands: approvals.length,
        recordedAssessments: assessments.length,
        stockAndProductionUnchanged: true,
      };
      report.passed = true;
    } catch (error) {
      report.failure = {
        message: error.message,
        browserErrors: errors,
        stage: report.stage,
        approvalRequests: approvals.length,
      };
      throw error;
    } finally {
      try {
        await browser?.close();
      } finally {
        await h.close();
      }
    }
  });
} finally {
  writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log('Sales Scenario 1 passed on actual Chromium and PostgreSQL');
