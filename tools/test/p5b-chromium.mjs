import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { productionPlanningHarness } from '../../apps/backend/dist/tests/support/production-planning-browser-harness.js';
import { completed, installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { optionCommand } from '../../apps/backend/dist/tests/support/inbound-harness.js';
import { browserTestPassword } from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve(process.env.P5B_BROWSER_OUTPUT ?? 'artifacts/tests/p5b-implementation');
const baseline = process.env.P5B_BROWSER_BASELINE === '1';
mkdirSync(output, { recursive: true });
const report = { scope: 'Coil receipt through production closure in the native UI', passed: false };
try {
  await withDatabase(async (db) => {
    const h = await productionPlanningHarness(db, {
      receivingLocation: { id: randomUUID(), label: 'انبار آزمایشی' },
    });
    let browser;
    const errors = [],
      responses = [];
    try {
      await h.people.person('p5b-chromium-op', 'ACT-OP', h.people.customerId);
      await db.owner.query(
        "UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1 AND actor_role='ACT-OP'",
        [installation],
      );
      const proc = await h.fixture.app.identity.context(
        h.fixture.warehouse.tokens.get('ACT-PROC'),
        'ACT-PROC',
      );
      completed(
        await h.fixture.app.command(JSON.stringify(optionCommand('MATERIAL_TYPE', 'COIL')), proc),
        'accepted',
      );
      browser = await startP5aBrowser(h.origin, output);
      report.chromium = browser.version;
      const { cdp } = browser,
        a = p5aActions(cdp),
        panel = '#execution-panel';
      const viewport = (width, height) =>
        cdp.call('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: width < 600,
        });
      async function shot(name, dimensions, selector) {
        await cdp.evaluate(
          selector
            ? `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'start'})`
            : 'window.scrollTo(0, 0)',
        );
        const capture = await cdp.call('Page.captureScreenshot', { format: 'png' });
        const png = Buffer.from(capture.data, 'base64');
        if (dimensions) assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], dimensions);
        writeFileSync(join(output, name + '.png'), png);
      }
      async function settled() {
        await p5aUntil(
          () => cdp.evaluate('window.__p5a.inflight === 0'),
          'Browser reads did not settle',
        );
      }
      cdp.on('Runtime.exceptionThrown', (error) =>
        errors.push(error.exceptionDetails.exception?.description ?? error.exceptionDetails.text),
      );
      cdp.on('Network.responseReceived', ({ response }) => {
        const url = new URL(response.url);
        if (url.origin === h.origin) responses.push([url.pathname, response.status]);
      });
      async function login(username, role, password = 'synthetic sales individual password') {
        await a.wait('#username');
        await a.value('#username', username);
        await a.value('#password', password);
        await a.click('#login-form button');
        try {
          await a.wait('#role');
        } catch (error) {
          report.login = {
            username,
            errors,
            responses,
            message: await cdp.evaluate("document.querySelector('#message')?.textContent"),
          };
          throw error;
        }
        await a.value('#role', role, 'change');
      }
      async function logout() {
        await a.click('#logout');
        await p5aUntil(
          () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
          'Logout did not settle',
        );
      }
      async function execute(action, observed) {
        report.action = action;
        await a.click('#p5b-' + action);
        await a.wait('#p5b-confirm');
        await a.click('#p5b-send');
        await p5aUntil(observed, 'Missing database readback for ' + action);
        await p5aUntil(
          () => cdp.evaluate("sessionStorage.getItem('navard-p5b-execution-pending-v1')===null"),
          'Execution recovery slot did not settle for ' + action,
        );
      }
      report.stage = 'receipt';
      await viewport(1366, 768);
      await a.wait('#username');
      if (!baseline) {
        assert.equal(await cdp.evaluate("document.querySelector('#message').textContent"), '');
        await cdp.call('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Tab',
          code: 'Tab',
          windowsVirtualKeyCode: 9,
        });
        await cdp.call('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'Tab',
          code: 'Tab',
          windowsVirtualKeyCode: 9,
        });
        assert.equal(await cdp.evaluate('document.activeElement.id'), 'skip-link');
        await cdp.evaluate('document.activeElement.blur()');
      }
      await shot('login-1366');
      await login('receipt.act-wh', 'ACT-WH', browserTestPassword);
      await a.click('#show-receive');
      const receivingField = (prefix) => '#receiving-panel [id^="' + prefix + '"]';
      const material = receivingField('materialTypeOptionId-');
      await a.wait(material);
      const coilOption = () =>
        cdp.evaluate(
          `[...document.querySelector(${JSON.stringify(material)}).options].find(e=>e.textContent==='COIL')?.value`,
        );
      await p5aUntil(coilOption, 'Synthetic Coil catalogue option missing');
      await shot('receiving-1366');
      const coil = await coilOption();
      const code = 'P5B-UI-' + randomUUID();
      await a.value('#receive-arrivalDateJalali', '1405-08-14');
      await a.value('#receive-originNetKg', '110');
      await a.value(receivingField('waybill-'), 'P5B-UI-WAYBILL');
      await a.value(receivingField('receipt-'), 'P5B-UI-RECEIPT');
      await a.value(receivingField('system-'), code);
      await a.value(receivingField('product-'), 'P5B-UI-COIL');
      await a.value(receivingField('association-'), 'UNLINKED', 'change');
      await a.value(material, coil, 'change');
      await a.value(receivingField('widthM-'), '1.25');
      await a.value(receivingField('thicknessMm-'), '1');
      await a.value(receivingField('unitWeightKg-'), '110');
      await a.click(receivingField('accept-confirmed-'));
      await a.click(receivingField('accept-unordered-'));
      await a.click('#receiving-panel form:last-of-type button[type=submit]');
      await a.click('#confirm-receiving');
      const stockReceipt = async () =>
        (
          await db.runtime.query(
            `SELECT src.unit_id AS id, b.on_hand::text AS kg
           FROM inventory.inbound_unit_origin src JOIN inventory.balance b
           USING (installation_id,authority_scope,unit_id) WHERE src.internal_system_code=$1`,
            [code],
          )
        ).rows[0];
      await p5aUntil(stockReceipt, 'Posted receipt is missing from inventory');
      const received = await stockReceipt();
      assert.equal(Number(received.kg), 110);
      await p5aUntil(
        () => cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')===null"),
        'Receipt confirmation did not settle',
      );
      await a.click('#show-inventory');
      await a.wait('#inventory-filters [name="unitId"]');
      await a.value('#inventory-filters [name="unitId"]', received.id);
      await cdp.evaluate("document.querySelector('#inventory-filters').requestSubmit()");
      await a.click('#inventory-unit-' + received.id);
      await p5aUntil(
        () =>
          cdp.evaluate(
            `document.querySelector('#inventory-panel').textContent.includes(${JSON.stringify(code)})`,
          ),
        'Warehouse did not see its posted Coil',
      );
      await shot('inventory-1366');
      await logout();

      report.stage = 'sales';
      await login('sales.first', 'ACT-SALES');
      await a.wait('.sales-customers li button');
      await cdp.evaluate(
        `[...document.querySelectorAll('.sales-customers li')].find(e=>e.textContent.includes(${JSON.stringify(h.people.customerId)})).querySelector('button').click()`,
      );
      await a.click('#sales-new-order');
      await a.wait('#sales-lines');
      await a.value('#sales-lines select[id$="-type"]', 'SHEET');
      await a.value('#sales-lines input[id$="-description"]', 'سفارش آزمایشی تولید');
      await a.value('#sales-lines input[id$="-kg"]', '110');
      await a.value('#sales-lines select[id$="-partial"]', 'true');
      await cdp.evaluate(
        "[...document.querySelectorAll('#sales-panel button')].find(e=>e.textContent==='بازبینی پیش از ثبت').click()",
      );
      await a.click('#sales-confirm-action');
      await a.click('#sales-submit-order');
      await a.click('#sales-confirm-action');
      await a.click('#sales-new-assessment');
      await a.click('#sales-confirm-action');
      await a.click('#sales-record-make');
      await a.click('#sales-confirm-action');
      await a.click('#sales-select-assessment');
      await a.click('#sales-confirm-order');
      await a.click('#sales-confirm-action');
      const salesOrder = async () =>
        (
          await db.runtime.query(
            'SELECT order_id AS id FROM sales.sales_order WHERE customer_id=$1 AND state=$2',
            [h.people.customerId, 'CONFIRMED'],
          )
        ).rows[0];
      await p5aUntil(salesOrder, 'Sales confirmation missing');
      await settled();
      await shot('sales-1366');
      const demand = await salesOrder();
      await logout();

      report.stage = 'planning';
      await a.login();
      await a.customer(h.people.customerId);
      await a.demand(demand.id);
      await a.action('draft');
      await a.confirm();
      const plannedCommand = async (command) =>
        (await a.log()).findLast((r) => r.input?.command === command);
      const orderId = (await plannedCommand('DraftProductionOrder')).input.target.id;
      await a.value('#p5a-route-station', 'PUNCH', 'change');
      await a.action('add-route');
      await a.action('save-route');
      await a.confirm();
      const operationId = (await plannedCommand('PlanProductionOrder')).input.payload.route[0].id;
      await a.action('release-order');
      await a.confirm();
      await a.action('materials');
      await a.action('select-material', received.id);
      await a.value('#p5a-allocation-kg', '110');
      await a.action('plan-allocation');
      await a.confirm();
      const allocationId = (await plannedCommand('PlanMaterialAllocation')).input.target.id;
      await a.action('assign', allocationId);
      await a.confirm();
      await a.action('issue', allocationId);
      await a.confirm();
      await shot('planning-1366');
      await logout();

      report.stage = 'execution';
      async function openExecution(selectedOperation = operationId) {
        await a.click('#show-execution');
        await a.click('#p5b-customer-' + h.people.customerId);
        await a.value('#p5b-station', 'PUNCH', 'change');
        await a.click('#p5b-work-' + selectedOperation);
        await p5aUntil(
          () => cdp.evaluate("document.activeElement.id==='p5b-detail'"),
          'Selected order and its readbacks did not settle',
        );
      }
      await login('sales.p5b-chromium-op', 'ACT-OP');
      await openExecution();
      assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
      const orderState = async (state) =>
        (
          await db.runtime.query(
            'SELECT state FROM production.production_order WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]?.state === state;
      const operationState = async (state) =>
        (
          await db.runtime.query('SELECT state FROM production.operation WHERE operation_id=$1', [
            operationId,
          ])
        ).rows[0]?.state === state;
      await execute('StartProductionOrder', () => orderState('IN_PROGRESS'));
      await execute('StartProductionOperation', () => operationState('IN_PROGRESS'));
      const factExists = async (kind) =>
        (
          await db.runtime.query(
            'SELECT 1 FROM production.source_fact WHERE operation_id=$1 AND kind=$2',
            [operationId, kind],
          )
        ).rowCount === 1;
      if (!baseline) {
        await cdp.evaluate(`(() => {
          const send = window.fetch.bind(window);
          let committed = false;
          window.fetch = async (path, init) => {
            if (committed && path === '/ui-api/production-execution/v1/work/query') {
              window.fetch = send;
              throw new TypeError('Synthetic readback failure after acceptance');
            }
            const result = await send(path, init);
            if (path === '/ui-api/production-execution/v1/commands'
                && JSON.parse(init.body).command === 'RecordStationEntry' && result.ok)
              committed = true;
            return result;
          };
        })()`);
      }
      await execute('RecordStationEntry', () => factExists('ENTRY'));
      if (!baseline) {
        await p5aUntil(
          () =>
            cdp.evaluate(
              "document.querySelector('#p5b-status').textContent.includes('بازخوانی کامل نشد')",
            ),
          'Recorded command did not explain failed readback',
        );
        assert.equal(await cdp.evaluate('document.activeElement.id'), 'p5b-status');
        await a.click('#p5b-refresh-work');
      }
      await execute('DeclareStationCompletion', () => factExists('DECLARATION'));
      if (!baseline) {
        await p5aUntil(
          () =>
            cdp.evaluate(
              "document.querySelector('#p5b-status').textContent.includes('اطلاعات جاری بازخوانی شد')",
            ),
          'Successful command did not finish readback',
        );
        assert.equal(await cdp.evaluate('document.activeElement.id'), 'p5b-detail');
      }
      await a.wait('#p5b-add-inputs');
      await settled();
      if (!baseline) {
        assert.equal(
          await cdp.evaluate("document.querySelector('nav [aria-current=true]').id"),
          'show-execution',
        );
        await cdp.evaluate("document.querySelector('#skip-link').focus()");
        await cdp.call('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Enter',
          code: 'Enter',
          windowsVirtualKeyCode: 13,
        });
        await cdp.call('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'Enter',
          code: 'Enter',
          windowsVirtualKeyCode: 13,
        });
        assert.equal(await cdp.evaluate('document.activeElement.id'), 'workspace-content');
      }
      for (const [width, height] of [
        [1920, 1080],
        [1366, 768],
        [390, 844],
        [683, 384],
      ]) {
        await viewport(width, height);
        await shot('execution-' + width, [width, height]);
        const layout = await cdp.evaluate(
          '({viewport:document.documentElement.clientWidth,content:document.documentElement.scrollWidth})',
        );
        assert.ok(
          layout.viewport <= width && layout.content <= layout.viewport + 1,
          'Execution workspace overflows at ' + width + ': ' + JSON.stringify(layout),
        );
      }
      await viewport(1366, 768);
      await a.click('#p5b-add-inputs');
      await a.click('#p5b-add-outputs');
      const weightIds = await cdp.evaluate(
        `[...document.querySelectorAll('${panel} input[id^="p5b-kg-"]')].map(e=>e.id)`,
      );
      assert.equal(weightIds.length, 2);
      await a.value('#' + weightIds[0], '110');
      await a.value('#' + weightIds[1], '110');
      await a.value(panel + ' input[id^="p5b-kind-"]', 'SHEET');
      await a.click(panel + ' input[id^="p5b-source-"]');
      await a.click('#p5b-review-completion');
      await a.wait('#p5b-confirm');
      // Simulate a lost response only after the actual server accepted completion.
      await cdp.evaluate(`(() => {
        const send = window.fetch.bind(window);
        window.fetch = async (path, init) => {
          const result = await send(path, init);
          if (path === '/ui-api/production-execution/v1/commands'
              && JSON.parse(init.body).command === 'CompleteProductionOperation'
              && result.ok) {
            window.fetch = send;
            throw new TypeError('Synthetic lost response after acceptance');
          }
          return result;
        };
      })()`);
      await a.click('#p5b-send');
      await p5aUntil(() => operationState('COMPLETED'), 'Operation completion missing');
      await a.wait('#recover');
      await viewport(390, 844);
      if (!baseline)
        assert.ok(
          await cdp.evaluate('document.documentElement.scrollWidth <= 390'),
          'Recovery reference overflows',
        );
      await shot('recovery-390');
      await viewport(1366, 768);
      await a.click('#recover');
      await p5aUntil(
        () => cdp.evaluate("sessionStorage.getItem('navard-p5b-execution-pending-v1')===null"),
        'Same-key execution recovery did not settle',
      );
      const replay = await db.runtime.query(
        "SELECT count(*)::int AS n FROM kernel.audit_event WHERE command='CompleteProductionOperation' AND event_kind='AUD-CMD-REPLAYED'",
      );
      assert.equal(replay.rows[0].n, 1);
      await execute('CompleteProductionOrder', () => orderState('COMPLETED'));
      await logout();
      await login('sales.plan', 'ACT-PLAN');
      await openExecution();
      await execute('CloseProductionOrder', () => orderState('CLOSED'));
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.querySelector('#p5b-status').textContent.includes('اطلاعات جاری بازخوانی شد')",
          ),
        'Manager closure readback did not settle',
      );
      await shot('manager-closure-1366', undefined, '#p5b-detail');
      const { rows } = await db.runtime.query(
        `SELECT o.state, f.data->>'kg' AS kg, b.on_hand::text AS "onHand", b.unit_id AS "unitId"
         FROM production.production_order o
         JOIN production.source_fact f USING(installation_id,authority_scope,customer_id,order_id)
         JOIN inventory.balance b ON b.installation_id=o.installation_id AND b.authority_scope=o.authority_scope
           AND b.unit_id=(f.data->>'unitId')::uuid
         WHERE o.order_id=$1 AND f.kind='OUTPUT'`,
        [orderId],
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].state, 'CLOSED');
      assert.equal(Number(rows[0].kg), 110);
      assert.equal(Number(rows[0].onHand), 110);
      report.stage = 'reservation';
      // Separate confirmed STOCK demand uses the finished Sheet. Reserving the
      // Coil used by MAKE would prevent its issue and production consumption.
      const stockUnit = rows[0].unitId;
      const stockOrder = await h.makeOrder([stockUnit], { type: 'SHEET', kg: '110' });
      await logout();
      await login('sales.first', 'ACT-SALES');
      await a.click('#show-reservation');
      const clickMatching = async (rowSelector, expected, buttonLabel) => {
        const script = `[...document.querySelectorAll(${JSON.stringify(rowSelector)})].find(e=>e.textContent.includes(${JSON.stringify(expected)}))`;
        await p5aUntil(() => cdp.evaluate(`Boolean(${script})`), 'Reservation row missing');
        await cdp.evaluate(
          `[...(${script}).querySelectorAll('button')].find(e=>!e.disabled && (!${JSON.stringify(buttonLabel ?? '')} || e.textContent===${JSON.stringify(buttonLabel ?? '')})).click()`,
        );
      };
      await clickMatching('#reservation-panel .sales-customers li', h.people.customerId);
      await a.click('#reservation-select-order');
      await clickMatching('#reservation-panel .sales-customers li', stockOrder.orderId);
      const stockChoice =
        "[...document.querySelectorAll('#reservation-panel button')].find(e=>e.textContent==='انتخاب واحد موجودی')";
      await p5aUntil(() => cdp.evaluate(`Boolean(${stockChoice})`), 'Stock choice missing');
      await cdp.evaluate(`${stockChoice}.click()`);
      await clickMatching('#reservation-panel tr', stockUnit, 'بازبینی درخواست');
      await a.click('#reservation-confirm-request-ack');
      await a.click('#reservation-confirm-request');
      await a.click('#reservation-review-activate');
      await a.click('#reservation-confirm-activate-ack');
      await a.click('#reservation-confirm-activate');
      const stockBalance = async () =>
        (
          await db.runtime.query(
            `SELECT b.on_hand::text AS physical, b.reserved::text AS reserved,
                 sum(l.on_hand_delta)::text AS "ledgerPhysical",
                 sum(l.reserved_delta)::text AS "ledgerReserved"
               FROM inventory.balance b JOIN inventory.ledger l
               USING (installation_id,authority_scope,unit_id)
               WHERE b.unit_id=$1 GROUP BY b.on_hand,b.reserved`,
            [stockUnit],
          )
        ).rows[0];
      await p5aUntil(
        async () => Number((await stockBalance()).reserved) === 110,
        'Active reserve missing',
      );
      const reservedStock = await stockBalance();
      assert.equal(Number(reservedStock.physical), 110);
      assert.equal(Number(reservedStock.ledgerPhysical), 110);
      assert.equal(Number(reservedStock.ledgerReserved), 110);
      await shot('reservation-1366');

      report.stage = 'material disposition';
      const second = await h.prepare({ steps: 1, issue: true, kg: '110' });
      const secondOperation = second.ops[0];
      await logout();
      await login('sales.manager', 'ACT-OP');
      await openExecution(secondOperation);
      await execute(
        'StartProductionOrder',
        async () =>
          (
            await db.runtime.query(
              'SELECT state FROM production.production_order WHERE order_id=$1',
              [second.orderId],
            )
          ).rows[0]?.state === 'IN_PROGRESS',
      );
      const secondOperationState = async () =>
        (
          await db.runtime.query('SELECT state FROM production.operation WHERE operation_id=$1', [
            secondOperation,
          ])
        ).rows[0]?.state;
      await execute(
        'StartProductionOperation',
        async () => (await secondOperationState()) === 'IN_PROGRESS',
      );
      if (!baseline) {
        const otherWork = await h.prepare({ steps: 1, issue: true, kg: '110' });
        await a.click('#p5b-refresh-work');
        await a.wait('#p5b-work-' + otherWork.ops[0]);
        await a.click('#p5b-add-inputs');
        await a.value(panel + ' input[id^="p5b-kg-"]', '87');
        await a.click('#p5b-work-' + otherWork.ops[0]);
        assert.equal(await cdp.evaluate("document.querySelector('[id^=p5b-kg-]').value"), '87');
        await a.click('#p5b-discard-completion');
        await a.click('#p5b-work-' + otherWork.ops[0]);
        await a.wait('#p5b-operation-' + otherWork.ops[0]);
        assert.equal(await cdp.evaluate("document.querySelectorAll('[id^=p5b-kg-]').length"), 0);
        await a.click('#p5b-work-' + secondOperation);
      }
      for (const group of ['inputs', 'outputs', 'residuals', 'scraps'])
        await a.click('#p5b-add-' + group);
      const dispositionForm = await cdp.evaluate(
        `({
          weights:[...document.querySelectorAll('${panel} input[id^="p5b-kg-"]')].map(e=>e.id),
          kinds:[...document.querySelectorAll('${panel} input[id^="p5b-kind-"]')].map(e=>e.id)
        })`,
      );
      assert.equal(dispositionForm.weights.length, 4);
      assert.equal(dispositionForm.kinds.length, 2);
      for (const [index, kg] of ['110', '96', '11', '3'].entries())
        await a.value('#' + dispositionForm.weights[index], kg);
      await a.value('#' + dispositionForm.kinds[0], 'SHEET');
      await a.value('#' + dispositionForm.kinds[1], 'COIL');
      await a.click(panel + ' input[id^="p5b-source-"]');
      await a.click('#p5b-review-completion');
      await a.wait('#p5b-confirm');
      await a.click('#p5b-send');
      await p5aUntil(
        async () => (await secondOperationState()) === 'COMPLETED',
        'Operation with residual and scrap did not complete',
      );
      const disposition = await db.runtime.query(
        `SELECT f.kind, (f.data->>'kg')::int AS kg, b.on_hand::int AS "onHand"
           FROM production.source_fact f
           LEFT JOIN inventory.balance b
             ON b.installation_id=f.installation_id AND b.authority_scope=f.authority_scope
            AND b.unit_id=(f.data->>'unitId')::uuid
          WHERE f.operation_id=$1 AND f.kind IN ('OUTPUT','RESIDUAL','SCRAP') ORDER BY f.kind`,
        [secondOperation],
      );
      assert.deepEqual(disposition.rows, [
        { kind: 'OUTPUT', kg: 96, onHand: 96 },
        { kind: 'RESIDUAL', kg: 11, onHand: 11 },
        { kind: 'SCRAP', kg: 3, onHand: null },
      ]);
      assert.deepEqual(errors, []);
      report.passed = true;
    } catch (error) {
      report.failure = {
        message: error.message,
        errors,
        responses,
        shell: await browser?.cdp
          .evaluate("document.querySelector('#message')?.textContent")
          .catch(() => undefined),
        receiving: await browser?.cdp
          .evaluate("document.querySelector('#receiving-status')?.textContent")
          .catch(() => undefined),
        execution: await browser?.cdp
          .evaluate("document.querySelector('#p5b-status')?.textContent")
          .catch(() => undefined),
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
console.log('P5b native OP and PLAN execution journey passed');
