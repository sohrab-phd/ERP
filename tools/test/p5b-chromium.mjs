import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { productionPlanningHarness } from '../../apps/backend/dist/tests/support/production-planning-browser-harness.js';
import { completed, installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import {
  optionCommand,
  orderCommand,
} from '../../apps/backend/dist/tests/support/inbound-harness.js';
import { browserTestPassword } from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { openLegacySalesDraft, p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
import {
  fillLinkedReceipt,
  fillUnlinkedReceipt,
  receiptField,
  receiptStock,
} from './receiving-browser.mjs';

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
      let linkedOrder;
      if (!baseline) {
        const sheet = optionCommand('MATERIAL_TYPE', 'SHEET');
        completed(await h.fixture.app.command(JSON.stringify(sheet), proc), 'accepted');
        linkedOrder = orderCommand(sheet.target.id, {
          payload: {
            orderReference: 'P5B-UI-LINKED-' + randomUUID(),
            registrationDateJalali: '1405-08-12',
            lines: [
              {
                materialTypeOptionId: sheet.target.id,
                widthM: '1.2',
                thicknessMm: '1',
                lengthM: '2.5',
                unitWeightKg: '80',
                orderedUnitCount: '1',
              },
            ],
          },
        });
        completed(await h.fixture.app.command(JSON.stringify(linkedOrder), proc), 'accepted');
      }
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
      await a.wait(receiptField('materialTypeOptionId-'));
      await shot('receiving-1366');
      const code = 'P5B-UI-' + randomUUID();
      if (!baseline) {
        for (const [width, height] of [
          [1920, 1080],
          [390, 844],
          [683, 384],
        ]) {
          await viewport(width, height);
          await shot('receiving-' + width, [width, height], '#receiving-panel');
          const layout = await cdp.evaluate(
            '({viewport:document.documentElement.clientWidth,content:document.documentElement.scrollWidth})',
          );
          assert.ok(
            layout.viewport <= width && layout.content <= layout.viewport + 1,
            'Receipt reflow at ' + width,
          );
        }
        await viewport(390, 844);
      }
      await fillUnlinkedReceipt(a, cdp, {
        code,
        product: 'DEMO-PROD-01',
        waybill: 'DEMO-W1',
        receipt: 'DEMO-R1',
        baseline,
        keyboard: !baseline,
        calendar: async () => {
          const fits = await cdp.evaluate(`(() => {
            const menu = document.querySelector('.jalali-calendar-day').closest('dialog');
            const rect = menu?.getBoundingClientRect();
            return !!rect && rect.left>=0 && rect.right<=innerWidth+1 && rect.top>=0 && rect.bottom<=innerHeight+1;
          })()`);
          assert.equal(fits, true, 'Jalali popup clipped in 390px viewport');
          await shot('receiving-calendar-390', [390, 844]);
          await viewport(1366, 768);
        },
        onError: async (selector) => {
          await shot('receiving-validation-summary-1366', [1366, 768], '#receive-errors');
          await shot('receiving-acknowledgment-1366', [1366, 768], selector);
        },
      });
      if (!baseline) {
        await shot('receiving-final-review-1366', [1366, 768], '#confirm-receiving');
        await cdp.evaluate(`(() => {
          const send = window.fetch.bind(window);
          const bodies = window.receiptRecoveryBodies = [];
          let drop = true;
          window.fetch = async (path, init) => {
            const response = await send(path, init);
            if (path === '/ui-api/purchasing/receiving/confirm') bodies.push(init.body);
            if (drop && bodies.length===1 && path === '/ui-api/purchasing/receiving/arrivals/query' && response.ok) {
              drop = false;
              throw TypeError('Controlled loss of accepted receipt readback');
            }
            return response;
          };
        })()`);
      }
      await a.click('#confirm-receiving');
      if (!baseline) {
        await a.wait('#recover');
        await p5aUntil(
          () => cdp.evaluate("!!sessionStorage.getItem('navard-p1-pending-v1')"),
          'Accepted receipt must retain encrypted recovery when canonical response is lost',
        );
        await a.click('#recover');
      }
      const stockReceipt = () => receiptStock(db.runtime, code);
      await p5aUntil(stockReceipt, 'Posted receipt is missing from inventory');
      const received = await stockReceipt();
      assert.deepEqual(
        {
          kg: received.kg,
          available: received.available,
          effects: received.effects,
          posted: received.posted,
        },
        { kg: '110', available: '110', effects: 1, posted: '110' },
      );
      await p5aUntil(
        () => cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')===null"),
        'Receipt confirmation did not settle',
      );
      if (!baseline) {
        assert.equal(
          await cdp.evaluate(
            'receiptRecoveryBodies.length===2 && receiptRecoveryBodies[0]===receiptRecoveryBodies[1]',
          ),
          true,
          'Receipt recovery must replay exactly the first command',
        );
        const calendar = await db.runtime.query(
          `SELECT a.arrival_jy AS year,a.arrival_jm AS month,a.arrival_jd AS day
           FROM procurement.inbound_arrival a JOIN inventory.inbound_unit_origin i
             USING(installation_id,authority_scope,arrival_id) WHERE i.internal_system_code=$1`,
          [code],
        );
        assert.deepEqual(calendar.rows, [{ year: 1405, month: 8, day: 14 }]);
      }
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
      if (linkedOrder) {
        report.stage = 'linked two-unit receipt';
        const orderId = linkedOrder.target.id;
        const line = (
          await db.runtime.query(
            'SELECT line_id AS id FROM procurement.operational_purchase_order_line WHERE order_id=$1',
            [orderId],
          )
        ).rows[0];
        const codes = ['P5B-SHEET-' + randomUUID(), 'P5B-SHEET-' + randomUUID()];
        await fillLinkedReceipt(a, cdp, {
          orderReference: linkedOrder.payload.orderReference,
          orderId,
          lineId: line.id,
          codes,
        });
        await a.click('#confirm-receiving');
        const results = async () =>
          (
            await db.runtime.query(
              `SELECT u.internal_system_code AS code,u.technical_type AS type,u.association_kind AS association,
             u.order_id AS "orderId",u.line_id AS line,u.acceptance,u.actual->>'lengthM' AS length,
             w.reference AS waybill,r.reference AS receipt,a.origin_net_kg_text AS w2,a.destination_net_kg_text AS w3
           FROM procurement.inbound_received_unit u
           JOIN procurement.inbound_waybill w USING(installation_id,authority_scope,arrival_id,waybill_id)
           JOIN procurement.inbound_warehouse_receipt r USING(installation_id,authority_scope,arrival_id,receipt_id)
           JOIN procurement.inbound_arrival a USING(installation_id,authority_scope,arrival_id)
           WHERE u.internal_system_code=ANY($1::text[]) ORDER BY u.position`,
              [codes],
            )
          ).rows;
        await p5aUntil(
          async () => (await results()).length === 2,
          'Linked receipt did not post two sources',
        );
        await p5aUntil(
          () => cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')===null"),
          'Linked receipt confirmation did not settle',
        );
        assert.deepEqual(
          await results(),
          codes.map((code, index) => ({
            code,
            type: 'SHEET',
            association: 'ORDER_LINE',
            orderId,
            line: line.id,
            acceptance:
              index === 0
                ? { confirmed: true, changedW1: true, specificationMismatch: true }
                : { confirmed: true, excess: true },
            length: index === 0 ? null : '2.500',
            waybill: `LINKED-W${index + 1}`,
            receipt: `LINKED-R${index + 1}`,
            w2: '150',
            w3: '151.25',
          })),
        );
        for (const [index, code] of codes.entries()) {
          const stock = await receiptStock(db.runtime, code);
          const w1 = index === 0 ? '70' : '80';
          assert.deepEqual(
            {
              kg: stock.kg,
              available: stock.available,
              effects: stock.effects,
              posted: stock.posted,
            },
            { kg: w1, available: w1, effects: 1, posted: w1 },
          );
        }
        report.receipt = {
          unlinkedEffects: 1,
          linkedEffects: 2,
          linkedDocumentAssociations: true,
          recovered: true,
        };
      }
      await logout();

      report.stage = 'sales';
      await login('sales.first', 'ACT-SALES');
      await a.wait('.sales-customers li button');
      await cdp.evaluate(
        `[...document.querySelectorAll('.sales-customers li')].find(e=>e.textContent.includes(${JSON.stringify(h.people.customerId)})).querySelector('button').click()`,
      );
      await openLegacySalesDraft(cdp, a.click);
      await a.wait('#sales-lines');
      await a.value('#sales-lines select[id$="-type"]', 'SHEET');
      const descriptionInput = '#sales-lines :is(input,textarea)[id$="-description"]';
      const description = baseline
        ? 'سفارش آزمایشی تولید'
        : 'ورق فولادی با عرض مشخص، بدون تابیدگی و با حفظ شناسه هر واحد.\n'.repeat(28).trimEnd();
      await a.value(descriptionInput, description);
      await a.value('#sales-lines input[id$="-kg"]', '110');
      await a.value('#sales-lines select[id$="-partial"]', 'true');
      let savedDescription = description;
      if (!baseline) {
        const requestedName = 'ورق با تلرانس ویژه کارخانه';
        const requestedCode = 'DEMO-CUSTOM-SHEET';
        await a.click('#sales-lines button[id$="-request-product"]');
        assert.equal(
          await cdp.evaluate('document.activeElement.id.endsWith("-requested-name")'),
          true,
        );
        assert.equal(
          await cdp.evaluate(`document.querySelector(${JSON.stringify(descriptionInput)}).value`),
          description,
        );
        assert.equal(
          await cdp.evaluate('document.querySelector(\'#sales-lines select[id$="-type"]\').value'),
          'SHEET',
        );
        await a.value('#sales-lines input[id$="-requested-name"]', requestedName);
        await a.value('#sales-lines input[id$="-requested-code"]', requestedCode);
        savedDescription = `درخواست مشخصات غیرکاتالوگی: ${requestedName}\nکد پیشنهادی: ${requestedCode}\n${description}`;
        for (const [width, height] of [
          [1920, 1080],
          [1366, 768],
        ]) {
          await viewport(width, height);
          await shot('sales-request-' + width, [width, height], '#sales-lines');
          assert.ok(
            await cdp.evaluate(
              'document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1',
            ),
            `Sales order entry overflows at ${width} px`,
          );
        }
      }
      await cdp.evaluate(
        "[...document.querySelectorAll('#sales-panel button')].find(e=>e.textContent==='بازبینی پیش از ثبت').click()",
      );
      await a.click('#sales-confirm-action');
      await a.click('#sales-submit-order');
      await a.click('#sales-confirm-action');
      await a.click('#sales-new-assessment');
      // Two rapid activations must produce one immutable assessment.
      await a.wait('#sales-confirm-action');
      await cdp.evaluate(`(() => {
        const action=document.getElementById('sales-confirm-action');
        action.click(); action.click();
      })()`);
      const sourceStock = async (unitId) =>
        (
          await db.runtime.query(
            `SELECT b.on_hand::text AS kg,b.reserved::text AS reserved,
              (SELECT count(*)::int FROM inventory.ledger l
               WHERE l.installation_id=b.installation_id AND l.authority_scope=b.authority_scope
                 AND l.unit_id=b.unit_id) AS ledger,
              (SELECT count(*)::int FROM inventory.production_issue p
               WHERE p.installation_id=b.installation_id AND p.authority_scope=b.authority_scope
                 AND p.unit_id=b.unit_id) AS issues,
              (SELECT count(*)::int FROM production.allocation p
               WHERE p.installation_id=b.installation_id AND p.authority_scope=b.authority_scope
                 AND p.record->>'unitId'=b.unit_id::text) AS allocations
             FROM inventory.balance b WHERE b.unit_id=$1`,
            [unitId],
          )
        ).rows[0];
      let stockBeforeProposal, staleUnit, staleBeforeProposal;
      if (!baseline) {
        assert.ok([...description].length > 1000);
        stockBeforeProposal = await sourceStock(received.id);
        assert.deepEqual(stockBeforeProposal, {
          kg: '110',
          reserved: '0',
          ledger: 1,
          issues: 0,
          allocations: 0,
        });
        staleUnit = (await h.legacy('40', 'P5B-STALE-MAKE-' + randomUUID())).unitId;
        staleBeforeProposal = await sourceStock(staleUnit);
        await a.wait('#sales-make-source-kind');
        await a.value('#sales-make-source-kind', 'COIL', 'change');
        for (const unitId of [received.id, staleUnit]) {
          await a.value('#sales-make-unit', unitId);
          await a.click('#sales-make-find');
          await a.click('[data-make-unit="' + unitId + '"]');
        }
        await viewport(1920, 1080);
        await shot('sales-make-feasibility-1920', [1920, 1080], '#sales-make-source-kind');
        assert.ok(
          await cdp.evaluate(
            'document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1',
          ),
          'Sales feasibility overflows the desktop viewport',
        );
        await viewport(1366, 768);
        await shot('sales-make-feasibility-1366', [1366, 768], '#sales-make-source-kind');
        assert.ok(
          await cdp.evaluate(
            'document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1',
          ),
          'Sales feasibility overflows the laptop viewport',
        );
      }
      await a.click('#sales-record-make');
      await a.click('#sales-confirm-action');
      await a.click('#sales-select-assessment');
      if (!baseline) {
        assert.deepEqual(await sourceStock(received.id), stockBeforeProposal);
        assert.deepEqual(await sourceStock(staleUnit), staleBeforeProposal);
      }
      await a.click('#sales-confirm-order');
      await a.click('#sales-confirm-action');
      const salesOrder = async () =>
        (
          await db.runtime.query(
            'SELECT order_id AS id,items,confirmed_assessment_id AS "assessmentId" FROM sales.sales_order WHERE customer_id=$1 AND state=$2',
            [h.people.customerId, 'CONFIRMED'],
          )
        ).rows[0];
      await p5aUntil(salesOrder, 'Sales confirmation missing');
      await settled();
      await shot('sales-1366');
      const demand = await salesOrder();
      assert.equal(demand.items[0].description, savedDescription);
      const assessmentCount = await db.runtime.query(
        'SELECT count(*)::int AS total FROM sales.fulfillment_assessment WHERE order_id=$1',
        [demand.id],
      );
      assert.equal(assessmentCount.rows[0].total, 1, 'Sales evaluation was duplicated');
      if (!baseline) {
        assert.deepEqual(await sourceStock(received.id), stockBeforeProposal);
        assert.deepEqual(await sourceStock(staleUnit), staleBeforeProposal);
        // Change the second candidate through the real Planning issue path
        // after the Sales evaluation has been recorded and confirmed.
        await h.prepare({ steps: 1, source: staleUnit, kg: '40', issue: true });
      }
      await logout();

      report.stage = 'planning';
      await a.login();
      await a.customer(h.people.customerId);
      await a.demand(demand.id);
      if (!baseline) {
        const readback = (await a.log()).findLast(
          (entry) => entry.path.endsWith('/demand/detail') && entry.input.orderId === demand.id,
        )?.value?.data;
        assert.equal(readback?.items[0].description, savedDescription);
        assert.equal(readback?.assessmentId, demand.assessmentId);
        assert.deepEqual(
          new Map(
            readback?.makeCandidates.map(
              ({ itemId, unitId, kind, availableKg, eligible, currentAvailableKg }) => [
                unitId,
                {
                  itemId,
                  unitId,
                  kind,
                  availableKg,
                  eligible,
                  ...(currentAvailableKg === undefined ? {} : { currentAvailableKg }),
                },
              ],
            ),
          ),
          new Map([
            [
              received.id,
              {
                itemId: demand.items[0].id,
                unitId: received.id,
                kind: 'COIL',
                availableKg: '110',
                eligible: true,
                currentAvailableKg: '110',
              },
            ],
            [
              staleUnit,
              {
                itemId: demand.items[0].id,
                unitId: staleUnit,
                kind: 'COIL',
                availableKg: '40',
                eligible: false,
              },
            ],
          ]),
        );
        const proposedMaterials = '#production-panel .exact-multiline + details';
        await a.wait(proposedMaterials);
        if (
          !(await cdp.evaluate(`document.querySelector(${JSON.stringify(proposedMaterials)}).open`))
        )
          await a.click(proposedMaterials + ' > summary');
        assert.ok(
          await cdp.evaluate(`(() => {
            const proposal = document.querySelector(${JSON.stringify(proposedMaterials)});
            return proposal?.open && (proposal.innerText.includes(${JSON.stringify(code)}) ||
              proposal.innerText.includes(${JSON.stringify(received.id)})) &&
              proposal.innerText.includes('این واحد اکنون واجد شرایط نیست');
          })()`),
          'Planning screen does not show the proposed material and current eligibility',
        );
        await shot(
          'sales-make-planning-description-1366',
          [1366, 768],
          '#production-panel .exact-multiline',
        );
        await shot('sales-make-planning-readback-1366', [1366, 768], proposedMaterials);
        report.sales = {
          descriptionCharacters: [...description].length,
          requestedProductSpecification: true,
          crossKindNomination: true,
          nominationUnchangedStock: true,
          issuedCandidateIdentifiedAsStale: true,
          planningReadback: true,
        };
      }
      await a.commit('draft');
      await a.wait('#p5a-route-station');
      const plannedCommand = async (command) =>
        (await a.log()).findLast((r) => r.input?.command === command);
      const orderId = (await plannedCommand('DraftProductionOrder')).input.target.id;
      await a.value('#p5a-route-station', 'PUNCH', 'change');
      await a.action('add-route');
      await a.commit('save-route');
      const operationId = (await plannedCommand('PlanProductionOrder')).input.payload.route[0].id;
      await a.prepareMaterial(received.id, '110');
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
        await p5aUntil(
          () =>
            cdp.evaluate(`(() => {
            const row = [...document.querySelectorAll(${JSON.stringify(rowSelector)})]
              .find(element => element.textContent.includes(${JSON.stringify(expected)}));
            const label = ${JSON.stringify(buttonLabel ?? '')};
            const action = [...(row?.querySelectorAll('button') ?? [])].find(button =>
              button.getClientRects().length && !button.disabled && (!label || button.textContent === label));
            if (!action) return false;
            action.click();
            return true;
          })()`),
          'Reservation row action missing for ' + rowSelector,
        );
      };
      await clickMatching('#reservation-panel .sales-customers li', h.people.customerId);
      // The completed query inserts the table above this button and moves its pointer target.
      await a.wait('#reservation-panel .reservation-observation');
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
      if (!baseline) {
        report.stage = 'inline sales customer';
        await logout();
        await login('sales.first', 'ACT-SALES');
        const selectFixtureCustomer = async () => {
          const selector = '#sales-panel .sales-customers li';
          await a.wait(selector + ' button');
          await cdp.evaluate(
            `[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.includes(${JSON.stringify(h.people.customerId)})).querySelector('button').click()`,
          );
        };
        const saveSalesDraft = async () => {
          await cdp.evaluate(
            "[...document.querySelectorAll('#sales-panel button')].find(e=>e.textContent==='بازبینی پیش از ثبت').click()",
          );
          await a.click('#sales-confirm-action');
        };
        await a.wait('#sales-customer-search');
        await a.value('#sales-customer-search', 'NO-SUCH-SYNTHETIC-CUSTOMER');
        assert.equal(await a.visible('#sales-panel .sales-customers li button'), false);
        await a.value('#sales-customer-search', '');
        await selectFixtureCustomer();
        await openLegacySalesDraft(cdp, a.click);
        await a.wait('#sales-lines');
        const pendingDescription = 'درخواست خرید برای مشتری جدید\nتحویل در بسته‌بندی مجزا';
        await a.value('#sales-lines select[id$="-type"]', 'SHEET');
        await a.value(descriptionInput, pendingDescription);
        await a.value('#sales-lines input[id$="-kg"]', '25');
        await a.value('#sales-lines select[id$="-partial"]', 'false');
        await a.click('#sales-create-customer');
        const customerName = 'مشتری ساختگی جدید دمو';
        const customerCode = 'P5B-' + randomUUID().slice(0, 16);
        await a.value('#sales-customer-name', customerName);
        await a.value('#sales-customer-code', '!');
        await a.click('#sales-save-customer');
        assert.equal(
          await cdp.evaluate("document.activeElement.matches('.sales-error-summary')"),
          true,
        );
        await a.click('.sales-error-summary a[href="#sales-customer-code"]');
        assert.equal(await cdp.evaluate('document.activeElement.id'), 'sales-customer-code');
        assert.equal(
          await cdp.evaluate(
            "document.getElementById('sales-customer-code').getAttribute('aria-invalid')",
          ),
          'true',
        );
        await a.value('#sales-customer-code', customerCode);
        await a.click('#sales-save-customer');
        const findCreatedCustomer = async () =>
          (
            await db.runtime.query(
              'SELECT customer_id AS id,display_name AS name FROM sales.customer WHERE customer_code=$1',
              [customerCode.toUpperCase()],
            )
          ).rows[0];
        await p5aUntil(findCreatedCustomer, 'Customer created in Sales was not persisted');
        const createdCustomer = await findCreatedCustomer();
        assert.equal(createdCustomer.name, customerName);
        await a.wait('#sales-lines');
        assert.deepEqual(
          await cdp.evaluate(`({
            description:document.querySelector(${JSON.stringify(descriptionInput)}).value,
            type:document.querySelector('#sales-lines select[id$="-type"]').value,
            kg:document.querySelector('#sales-lines input[id$="-kg"]').value,
            partial:document.querySelector('#sales-lines select[id$="-partial"]').value,
          })`),
          { description: pendingDescription, type: 'SHEET', kg: '25', partial: 'false' },
        );
        await saveSalesDraft();
        const findCreatedOrder = async () =>
          (
            await db.runtime.query(
              'SELECT order_id AS id, state, decline_reason AS "declineReason", items FROM sales.sales_order WHERE customer_id=$1',
              [createdCustomer.id],
            )
          ).rows[0];
        await p5aUntil(findCreatedOrder, 'The preserved draft was not saved for the new customer');
        assert.equal((await findCreatedOrder()).state, 'DRAFT');
        await a.wait('#sales-decline-order');
        report.sales.inlineCustomerAndPreservedDraft = true;
        await shot('sales-inline-customer-order-1366', [1366, 768], '#sales-panel .sales-table');

        report.stage = 'sales decline';
        const declineReason = 'شرایط تحویل مشتری در این نوبت قابل پذیرش نیست';
        await a.click('#sales-decline-order');
        await a.value('#sales-review-reason', declineReason);
        await a.click('#sales-review-decision');
        await a.click('#sales-confirm-action');
        await p5aUntil(
          async () => (await findCreatedOrder()).state === 'DECLINED',
          'Sales decline was not recorded',
        );
        const declinedOrder = await findCreatedOrder();
        assert.equal(declinedOrder.declineReason, declineReason);
        assert.equal(declinedOrder.items[0].description, pendingDescription);
        await a.wait('.sales-decisions');
        assert.equal(await a.visible('#sales-confirm-order'), false);
        await shot('sales-declined-order-1366', [1366, 768], '.sales-decisions');

        report.stage = 'sales referral';
        await a.click('#sales-change-customer');
        await selectFixtureCustomer();
        await openLegacySalesDraft(cdp, a.click);
        await a.wait('#sales-lines');
        const referralDescription = 'بررسی سازگاری ورق با خط برش کارخانه';
        await a.value('#sales-lines select[id$="-type"]', 'SHEET');
        await a.value(descriptionInput, referralDescription);
        await a.value('#sales-lines input[id$="-kg"]', '25');
        await a.value('#sales-lines select[id$="-partial"]', 'false');
        await saveSalesDraft();
        await a.click('#sales-submit-order');
        await a.click('#sales-confirm-action');
        await a.click('#sales-new-assessment');
        await a.click('#sales-confirm-action');
        await a.click('#sales-record-make');
        await a.click('#sales-confirm-action');
        await a.click('#sales-select-assessment');
        await a.wait('#sales-confirm-order');
        const referralReason = 'لطفاً امکان عبور از خط برش را بررسی کنید';
        await a.click('#sales-refer-order');
        await a.value('#sales-review-category', 'TECHNICAL');
        await a.value('#sales-review-reason', referralReason);
        await a.click('#sales-review-decision');
        await a.click('#sales-confirm-action');
        const findReview = async () =>
          (
            await db.runtime.query(
              `SELECT r.review_id AS id,r.order_id AS "orderId",r.category,r.reason,r.decision,
                      r.decision_reason AS "decisionReason",o.state,o.confirmed_assessment_id AS "assessmentId"
               FROM sales.order_review r JOIN sales.sales_order o USING(installation_id,authority_scope,customer_id,order_id)
               WHERE r.customer_id=$1 AND r.reason=$2`,
              [h.people.customerId, referralReason],
            )
          ).rows[0];
        await p5aUntil(findReview, 'Sales referral was not recorded');
        const pendingReview = await findReview();
        assert.equal(pendingReview.category, 'TECHNICAL');
        assert.equal(pendingReview.decision, null);
        await a.wait('.sales-decisions');
        assert.equal(await a.visible('#sales-confirm-order'), false);
        assert.equal(await a.visible('#sales-refer-order'), false);

        report.stage = 'planning referral resolution';
        await logout();
        await a.login();
        await a.customer(h.people.customerId);
        if (await a.visible('[data-action=p5a-tab-referrals]')) await a.action('tab-referrals');
        await a.action('review-queue');
        await a.action('open-review', pendingReview.id);
        await a.wait('#production-review-decision');
        const planningReason = 'ابعاد درخواست در محدوده خط برش قرار دارد';
        await a.value('#production-review-decision', 'FEASIBLE');
        await a.value('#production-review-reason', planningReason);
        await a.commit('review-answer');
        await p5aUntil(
          async () => (await findReview()).decision === 'FEASIBLE',
          'Planning response was not persisted',
        );
        const resolvedReview = await findReview();
        assert.equal(resolvedReview.decisionReason, planningReason);
        assert.equal(resolvedReview.state, 'SUBMITTED');
        assert.equal(resolvedReview.assessmentId, null);

        report.stage = 'sales referral readback';
        await logout();
        await login('sales.first', 'ACT-SALES');
        await selectFixtureCustomer();
        await a.value('#sales-order-id', pendingReview.orderId);
        await a.click('#sales-panel .sales-filters button[type="submit"]');
        await a.wait('#sales-panel .sales-table tbody button');
        await a.click('#sales-panel .sales-table tbody button');
        await a.wait('.sales-decisions');
        const decisionCopy = await cdp.evaluate(
          "document.querySelector('.sales-decisions').textContent",
        );
        assert.ok(decisionCopy.includes(referralReason) && decisionCopy.includes(planningReason));
        await shot('sales-planning-resolution-1366', [1366, 768], '.sales-decisions');
        report.sales.declineAndPlanningReferral = true;
      }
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
          .evaluate(
            `({
            summary:document.querySelector('#receive-errors')?.textContent,
            status:document.querySelector('#receiving-status')?.textContent,
            focus:document.activeElement?.id,
          })`,
          )
          .catch(() => undefined),
        execution: await browser?.cdp
          .evaluate("document.querySelector('#p5b-status')?.textContent")
          .catch(() => undefined),
        reservation: await browser?.cdp
          .evaluate(
            `({
            title:document.querySelector('#reservation-title')?.textContent,
            status:document.querySelector('#reservation-status')?.textContent,
          })`,
          )
          .catch(() => undefined),
        sales: await browser?.cdp
          .evaluate(
            `({
              title:document.querySelector('#sales-panel h2')?.textContent,
              focus:document.activeElement?.id,
              visibleActions:[...document.querySelectorAll('#sales-panel button')]
                .filter(action=>action.getClientRects().length).map(action=>action.id),
            })`,
          )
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
