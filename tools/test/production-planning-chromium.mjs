import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { productionPlanningHarness } from '../../apps/backend/dist/tests/support/production-planning-browser-harness.js';
import { completed, installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { salesCommand } from '../../apps/backend/dist/tests/support/sales-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
import { postSyntheticCoils } from './receiving-browser.mjs';

const legacyCoil = {
  code: 'PLAN-COIL-500',
  productCode: 'PLAN-PROD-500',
  kg: '500',
  widthM: '1.25',
};
const dimensionalCoil = {
  code: 'PLAN-COIL-210',
  productCode: 'PLAN-PROD-210',
  kg: '210',
  widthM: '1.5',
};
const obsoleteCoil = {
  code: 'PLAN-COIL-OUT-180',
  productCode: 'PLAN-PROD-180',
  kg: '180',
  widthM: '1.3',
};
const substituteCoil = {
  code: 'PLAN-COIL-ALT-240',
  productCode: 'PLAN-PROD-240',
  kg: '240',
  widthM: '1.3',
};
const expectedRoute = ['PUNCH', 'GUILLOTINE_3M', 'PLASMA'];
const technicalBasis = {
  plannedInputKg: '128.25',
  basis: 'برآورد آزمایشی برنامه‌ریز با بررسی ورق و حاشیه برش',
};
const panel = '#production-panel';
const commandsRoute = '/ui-api/production/v1/commands';
const allocationCommand = 'AllocateProductionMaterial';
const action = (name, id) => `[data-action="p5a-${name}"]${id ? `[data-id="${id}"]` : ''}`;

async function dimensionalDemand(
  h,
  unitId,
  description = 'ورق فولادی با لبه سالم\nبازبینی ابعاد قبل از تحویل',
) {
  const item = {
    id: randomUUID(),
    type: 'SHEET',
    requestedPieces: '12',
    dimensionsMm: { thickness: '1', width: '500', length: '1000' },
    description,
    grade: 'ST37',
    deliveryInstructions: 'بسته‌بندی مجزا',
    allowPartialShipment: true,
  };
  const assessmentId = randomUUID();
  const input = salesCommand(h.people.customerId, {
    command: 'ApproveMakeDemand',
    payload: {
      customerId: h.people.customerId,
      assessmentId,
      items: [item],
      candidates: [{ itemId: item.id, unitId, kind: 'COIL' }],
    },
  });
  const seller = await h.app.identity.context(
    h.people.tokens.get('first'),
    'ACT-SALES',
    h.people.customerId,
  );
  completed(await h.app.command(JSON.stringify(input), seller), 'accepted');
  return { orderId: input.target.id, item, assessmentId };
}

async function stockState(db, unitId) {
  return (
    await db.runtime.query(
      `SELECT u.state,b.on_hand::text AS "onHand",b.reserved::text AS reserved,
    (SELECT count(*)::int FROM inventory.ledger l WHERE l.unit_id=u.unit_id) AS ledger,
    (SELECT count(*)::int FROM inventory.reservation r WHERE r.unit_id=u.unit_id) AS reservations,
    (SELECT p.kg::text FROM inventory.production_issue p WHERE p.unit_id=u.unit_id AND p.state='ACTIVE') AS "issuedKg"
    FROM inventory.unit u JOIN inventory.balance b USING(installation_id,authority_scope,unit_id) WHERE u.unit_id=$1`,
      [unitId],
    )
  ).rows[0];
}

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve(
  process.env.PRODUCTION_PLANNING_BROWSER_OUTPUT ?? 'artifacts/tests/production-planning',
);
mkdirSync(output, { recursive: true });
const report = {
  scenario: 'Production Planning workbench, release and whole-Coil issue',
  passed: false,
};
try {
  await withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    let browser;
    const errors = [],
      allocationBodies = [];
    let commandRequests = 0;
    try {
      report.stage = 'real receipt and approved Sales fixtures';
      const [source, dimensionalSource, obsolete, substitute] = await postSyntheticCoils(
        db.runtime,
        h.fixture,
        'PLAN',
        [legacyCoil, dimensionalCoil, obsoleteCoil, substituteCoil],
      );
      const legacy = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '110' });
      const dimensional = await dimensionalDemand(h, dimensionalSource.id);
      const replacementDemand = await dimensionalDemand(
        h,
        obsolete.id,
        'تقاضای آزمایشی با پیشنهاد نیازمند جایگزینی',
      );
      await h.prepare({ steps: 1, source: obsolete.id, kg: obsoleteCoil.kg, issue: true });
      await h.people.person('planning-handoff-op', 'ACT-OP', h.people.customerId);
      await db.owner.query(
        "UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1 AND actor_role='ACT-OP'",
        [installation],
      );
      await db.owner.query(
        `INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key)
         SELECT installation_id,$1,account_id,station FROM identity.account CROSS JOIN unnest($3::text[]) AS station
         WHERE installation_id=$1 AND username=$2`,
        [installation, 'sales.planning-handoff-op', ['PUNCH', 'GUILLOTINE_3M']],
      );
      const initialStock = await stockState(db, source.id);
      const dimensionalInitialStock = await stockState(db, dimensionalSource.id);
      assert.deepEqual(initialStock, {
        state: 'AVAILABLE',
        onHand: '500',
        reserved: '0',
        ledger: 1,
        reservations: 0,
        issuedKg: null,
      });
      assert.equal(dimensionalInitialStock.reserved, '0');
      browser = await startP5aBrowser(h.origin, output);
      report.chromium = browser.version;
      const { cdp } = browser,
        a = p5aActions(cdp),
        customer = h.people.customerId;
      const materialActions = { nominated: [], independent: [], replacement: [] };
      cdp.on('Runtime.exceptionThrown', (event) =>
        errors.push(event.exceptionDetails.exception?.description ?? event.exceptionDetails.text),
      );
      cdp.on('Network.requestWillBeSent', ({ request: sent }) => {
        if (sent.url !== h.origin + commandsRoute || !sent.postData) return;
        commandRequests++;
        if (JSON.parse(sent.postData).command === allocationCommand)
          allocationBodies.push(sent.postData);
      });

      async function shot(name, width, height, selector = panel) {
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
          return {viewport:innerWidth,content:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
            direction:getComputedStyle(document.querySelector('#production-panel')).direction,
            font:getComputedStyle(target).fontFamily};
        })()`);
        assert.equal(layout.viewport, width);
        assert.ok(layout.scroll <= layout.content + 1, `Horizontal overflow at ${width}`);
        assert.equal(layout.direction, 'rtl');
        assert.match(layout.font, /Vazirmatn/u);
        const png = Buffer.from(
          (await cdp.call('Page.captureScreenshot', { format: 'png' })).data,
          'base64',
        );
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
        writeFileSync(join(output, name + '.png'), png);
      }
      async function waitForOrder(salesId, state) {
        const query = async () =>
          (
            await db.runtime.query(
              'SELECT order_id AS id,state,record FROM production.production_order WHERE sales_order_id=$1',
              [salesId],
            )
          ).rows;
        await p5aUntil(
          async () => (await query()).some((row) => row.state === state),
          `Expected persisted ${state} production order`,
        );
        const orders = await query();
        assert.equal(orders.length, 1, 'Unexpected duplicate production order');
        return orders[0];
      }
      async function reload() {
        const oldPage = await cdp.evaluate('performance.timeOrigin');
        await cdp.call('Page.reload', { ignoreCache: true });
        await p5aUntil(
          () => cdp.evaluate(`performance.timeOrigin !== ${oldPage}`).catch(() => false),
          'Page did not reload',
        );
        await a.wait('#role');
        await a.value('#role', 'ACT-PLAN', 'change');
        await a.wait('#show-production');
        if (!(await a.visible(panel))) await a.click('#show-production');
        await a.idle();
      }
      async function phase(visible, ...hidden) {
        await a.wait(visible);
        assert.equal(
          await a.visible('#p5a-confirm-ack'),
          false,
          'Planning reintroduced a generic acknowledgment',
        );
        for (const selector of hidden)
          assert.equal(
            await a.visible(selector),
            false,
            `Inactive control is visible: ${selector}`,
          );
      }

      async function stage(index) {
        await p5aUntil(
          () =>
            cdp.evaluate(
              `Array.from(document.querySelectorAll('.planning-steps li')).findIndex(step => step.getAttribute('aria-current') === 'step') === ${index}`,
            ),
          'Planning did not show the expected current stage ' + (index + 1),
        );
      }
      async function authorRoute(planned, pieces) {
        await a.idle();
        for (const [index, op] of planned.record.route.entries()) {
          if (!(await a.visible('.mes-instruction-editor summary'))) await a.action('stage-route');
          const field = (name) => '#p5a-instruction-' + name + '-' + op.id;
          await a.wait('.mes-instruction-editor summary');
          await cdp.evaluate(
            `document.querySelector(${JSON.stringify(field('description'))}).closest('details').open=true`,
          );
          await a.wait(field('description'));
          await a.value(
            field('description'),
            index === planned.record.route.length - 1
              ? 'دستور تبدیل پایانی برای آزمون برنامه‌ریزی؛ پیش از کار فیزیکی نقشه و شرایط فنی بررسی شود.'
              : 'بررسی و آماده‌سازی مادهٔ مجاز طبق برنامه؛ این آزمون عملیات فیزیکی انجام نمی‌دهد.',
          );
          await a.value(field('source'), index ? 'PREDECESSOR' : 'ISSUED', 'change');
          if (index === planned.record.route.length - 1) {
            await a.value(field('mode'), 'TRANSFORM', 'change');
            await a.value(field('max'), planned.record.materialBasis?.plannedInputKg ?? '110');
            await a.value(field('kind'), 'SHEET', 'change');
            await a.value(field('output'), 'ورق مطابق سفارش؛ فقط آماده‌سازی برنامه در این آزمون');
            if (pieces) await a.value(field('pieces'), pieces);
          }
          await a.click('#p5a-instruction-save-' + op.id);
          await a.idle();
          await p5aUntil(
            async () =>
              (
                await db.runtime.query(
                  'SELECT count(*)::int AS n FROM production.station_instruction WHERE operation_id=$1',
                  [op.id],
                )
              ).rows[0].n === 1,
            'Planning did not save the required instruction',
          );
        }
      }
      async function materialStep(path, label, work) {
        materialActions[path].push(label);
        await work();
      }
      async function reviewInitialMaterial(itemId, unitId, kg, nominated = false) {
        // The current incoming-review workflow deliberately records the initial allocation
        // atomically with the draft. Select a real compatible material before creating it.
        await a.action(nominated ? 'review-proposals' : 'review-inventory');
        await a.idle();
        await a.action('review-select-material', unitId);
        await a.value('#p5a-review-allocation-kg-' + itemId + '-' + unitId, kg);
      }
      const releasedInitialAllocations = new Map();
      async function allocationRows(orderId) {
        const rows = (
          await db.runtime.query(
            'SELECT allocation_id AS id,state,record FROM production.allocation WHERE order_id=$1',
            [orderId],
          )
        ).rows;
        const initial = releasedInitialAllocations.get(orderId);
        if (!initial) return rows;
        const retained = rows.find((row) => row.id === initial.id);
        assert.ok(retained, 'The released initial allocation history disappeared');
        assert.equal(retained.state, 'RELEASED');
        assert.equal(retained.record.unitId, initial.record.unitId);
        assert.equal(retained.record.kg, initial.record.kg);
        const current = rows.filter((row) => row.id !== initial.id);
        assert.equal(rows.length, current.length + 1, 'Unexpected allocation history');
        return current;
      }
      async function releaseInitialMaterial(orderId, unitId, kg) {
        const rows = await allocationRows(orderId);
        assert.equal(rows.length, 1, 'Draft must create exactly one initial allocation');
        const [initial] = rows;
        assert.equal(initial.state, 'ASSIGNED');
        assert.equal(initial.record.unitId, unitId);
        assert.equal(initial.record.kg, kg);
        if (!(await a.visible(action('release-allocation', initial.id))))
          await a.action('stage-material');
        await a.commit('release-allocation', initial.id);
        await p5aUntil(
          async () => (await allocationRows(orderId))[0]?.state === 'RELEASED',
          'The initial unissued allocation was not explicitly released',
        );
        releasedInitialAllocations.set(orderId, initial);
        assert.equal((await allocationRows(orderId)).length, 0);
      }
      async function ledgerCount(orderId) {
        return (
          await db.runtime.query(
            "SELECT count(*)::int AS count FROM production.source_fact WHERE order_id=$1 AND kind IN ('CONSUMPTION','OUTPUT','SCRAP','RESIDUAL')",
            [orderId],
          )
        ).rows[0].count;
      }
      async function logout() {
        await a.click('#logout');
        await p5aUntil(
          () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
          'Logout did not settle',
        );
      }

      report.stage = 'workbench and legacy demand';
      await a.login();
      await phase(action('tab-demands'), '#p5a-route-station', '#production-material-unit-id');
      for (const demand of [legacy, dimensional, replacementDemand])
        await a.wait(action('select-demand', demand.orderId));
      await shot('01-workbench-1920', 1920, 1080);
      await a.demand(legacy.orderId);
      await stage(0);
      assert.match(await cdp.evaluate(`document.querySelector('${panel}').innerText`), /110/u);
      assert.equal(await a.visible('#p5a-material-basis-kg'), false);
      await phase(
        action('draft', legacy.itemId),
        '#p5a-route-station',
        '#production-material-unit-id',
      );
      await reviewInitialMaterial(legacy.itemId, source.id, '110');
      await a.action('draft', legacy.itemId);
      const drafted = await waitForOrder(legacy.orderId, 'DRAFT');

      report.stage = 'focused multi-workstation route';
      await stage(1);
      await phase(
        '#p5a-route-station',
        action('select-customer', customer),
        '#production-material-unit-id',
      );
      for (const station of ['PLASMA', 'PUNCH', 'PUNCH', 'GUILLOTINE_3M']) {
        await a.value('#p5a-route-station', station, 'change');
        await a.action('add-route');
      }
      const routeRow = (position, control) =>
        `#p5a-route-editor li:nth-child(${position}) ${action(control)}`;
      assert.equal(
        await cdp.evaluate("document.querySelectorAll('#p5a-route-editor li').length"),
        4,
      );
      await a.click(routeRow(2, 'route-up'));
      await a.click(routeRow(3, 'route-remove'));
      await a.click(routeRow(3, 'route-up'));
      await shot('02-route-1366', 1366, 768, '#p5a-route-editor');
      await a.action('save-route');
      const planned = await waitForOrder(legacy.orderId, 'PLANNED');
      assert.equal(planned.id, drafted.id);
      assert.deepEqual(
        planned.record.route.map(({ station }) => station),
        expectedRoute,
      );
      assert.equal(planned.record.routeVersion, 1);
      await authorRoute(planned);
      await a.action('stage-material');
      await releaseInitialMaterial(planned.id, source.id, '110');
      await stage(2);

      report.stage = 'refresh restores the saved route and planning context';
      await reload();
      await stage(2);
      await phase(
        '#production-material-unit-id',
        '#p5a-route-station',
        action('draft', legacy.itemId),
      );
      assert.deepEqual(
        (await waitForOrder(legacy.orderId, 'PLANNED')).record.route,
        planned.record.route,
      );

      report.stage = 'code lookup and atomic allocation';
      const codeInput = '#production-material-unit-id';
      await materialStep('independent', 'enter exact internal code', () =>
        a.value(codeInput, legacyCoil.code),
      );
      await materialStep('independent', 'search inventory', () =>
        a.click('[data-action="production-material-unit-id-search"]'),
      );
      await p5aUntil(
        async () =>
          (await a.log()).some(
            (entry) =>
              entry.path.endsWith('/materials/query') &&
              entry.input?.filters?.internalCode === legacyCoil.code &&
              entry.value,
          ),
        'Planning did not query the exact entered internal code',
      );
      const materialChoice = action('select-material', source.id);
      await a.wait(materialChoice);
      assert.equal(await a.visible(action('select-material', dimensionalSource.id)), false);
      const materialCopy = await cdp.evaluate(`(() => {
        const pick=document.querySelector(${JSON.stringify(materialChoice)});
        return (pick.closest('tr,li,article') ?? pick.parentElement).innerText;
      })()`);
      assert.ok(
        materialCopy.includes(legacyCoil.code),
        'The selection row lacks the received internal code',
      );
      await shot('03-material-code-1920', 1920, 1080, '.planning-material');
      await materialStep('independent', 'select the returned unit', () =>
        a.action('select-material', source.id),
      );
      await a.value('#p5a-allocation-kg', '501');
      await a.action('plan-allocation');
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.getElementById('p5a-allocation-kg')?.getAttribute('aria-invalid')==='true'",
          ),
        'Excess material weight was not flagged',
      );
      assert.equal(
        allocationBodies.length,
        0,
        'An excessive quantity reached allocation processing',
      );
      await materialStep('independent', 'enter planned weight', () =>
        a.value('#p5a-allocation-kg', '110'),
      );
      await cdp.evaluate(`(() => {
        const send = window.fetch.bind(window);
        window.fetch = async (path, init) => {
          const response = await send(path, init);
          if (path === ${JSON.stringify(commandsRoute)} && JSON.parse(init.body).command === ${JSON.stringify(allocationCommand)} && response.ok) {
            window.fetch = send;
            throw new TypeError('Controlled loss after accepted atomic allocation');
          }
          return response;
        };
      })()`);
      const register = action('plan-allocation');
      await a.wait(register);
      materialActions.independent.push('register the allocation');
      await cdp.evaluate(`(() => {
        const button = document.querySelector(${JSON.stringify(register)});
        button.click(); button.click();
      })()`);
      const findAllocation = async () => allocationRows(planned.id);
      await p5aUntil(
        async () => (await findAllocation()).some(({ state }) => state === 'ASSIGNED'),
        'Allocation and attachment did not commit together',
      );
      const [allocation] = await findAllocation();
      await a.wait('#recover');
      await stage(2);
      assert.equal(
        allocationBodies.length,
        1,
        'Repeated activation submitted duplicate allocation',
      );
      assert.equal(allocation.record.unitId, source.id);
      assert.equal(allocation.record.kg, '110');
      assert.deepEqual(
        await stockState(db, source.id),
        initialStock,
        'Planning allocation changed warehouse custody or live stock',
      );
      await shot('03-allocation-recovery-1366', 1366, 768);
      await reload();
      if (!(await a.visible('#recover'))) {
        if (await a.visible(action('select-customer', customer))) await a.customer(customer);
        if (await a.visible(action('tab-planning'))) await a.action('tab-planning');
        if (await a.visible(action('select-order', planned.id)))
          await a.action('select-order', planned.id);
      }
      await a.click('#recover');
      await p5aUntil(
        () => cdp.evaluate("!sessionStorage.getItem('navard-p5a-production-pending-v1')"),
        'The original allocation recovery record did not clear',
      );
      assert.equal(await a.visible('#recover'), false);
      assert.deepEqual(
        allocationBodies,
        [allocationBodies[0], allocationBodies[0]],
        'Recovery did not replay one identical allocation',
      );
      assert.equal((await findAllocation()).length, 1);
      assert.deepEqual(
        (
          await db.runtime.query(
            'SELECT event_kind AS kind,count(*)::int AS n FROM kernel.audit_event WHERE command=$1 GROUP BY event_kind ORDER BY event_kind',
            [allocationCommand],
          )
        ).rows,
        [
          { kind: 'AUD-CMD-ACCEPTED', n: 1 },
          { kind: 'AUD-CMD-REPLAYED', n: 1 },
        ],
      );

      report.stage = 'consequential release and whole-unit issue';
      await stage(3);
      await phase(action('release-order'), '#production-material-unit-id', '#p5a-route-station');
      await a.action('release-order');
      await phase(action('confirm'), '#p5a-confirm-ack');
      assert.deepEqual(
        await stockState(db, source.id),
        initialStock,
        'Release review changed inventory',
      );
      const confirmation = `section:has(> ${action('confirm')})`;
      await shot('04-release-review-1366', 1366, 768, confirmation);
      await a.action('confirm');
      await waitForOrder(legacy.orderId, 'RELEASED');
      assert.deepEqual(
        await stockState(db, source.id),
        initialStock,
        'Release transferred custody before issue',
      );
      await stage(4);
      await phase(action('issue', allocation.id), '#p5a-route-station', action('save-route'));
      await a.action('issue', allocation.id);
      await phase(action('confirm'), '#p5a-confirm-ack');
      const issueCopy = await cdp.evaluate(`document.querySelector('${panel}').innerText`);
      assert.match(issueCopy, /کل واحد/u);
      assert.ok(issueCopy.includes(legacyCoil.code), 'Issue review omits the unit internal code');
      await shot('05-whole-issue-1366', 1366, 768, confirmation);
      await a.action('confirm');
      await p5aUntil(
        async () => (await findAllocation())[0]?.state === 'ISSUED',
        'Whole-unit issue did not commit',
      );
      const issuedStock = await stockState(db, source.id);
      assert.deepEqual(issuedStock, {
        ...initialStock,
        state: 'ISSUED_TO_PRODUCTION',
        issuedKg: '500',
      });
      assert.equal(
        (await findAllocation())[0].record.kg,
        '110',
        'Issue changed the planned allocation',
      );
      assert.equal((await waitForOrder(legacy.orderId, 'RELEASED')).record.routeVersion, 1);
      const productionEffects = (
        await db.runtime.query(
          `SELECT (SELECT count(*)::int FROM production.source_fact WHERE order_id=$1 AND kind IN ('CONSUMPTION','OUTPUT','SCRAP','RESIDUAL')) AS facts,
         (SELECT count(*)::int FROM production.operation WHERE order_id=$1 AND state='PLANNED') AS pending`,
          [planned.id],
        )
      ).rows[0];
      assert.deepEqual(productionEffects, { facts: 0, pending: 3 });
      await a.idle();
      const issue = (await a.log()).findLast(
        (entry) => entry.input?.command === 'IssueAllocatedMaterial',
      );
      assert.equal(issue?.input.payload.expectedUnitId, source.id);
      assert.equal(issue?.input.payload.expectedPhysicalKg, '500');
      await shot('05-issued-and-ready-1920', 1920, 1080);
      assert.equal(await a.visible('#p5a-route-station'), false);
      await phase('[data-ready="true"]', action('materials'), '#production-material-unit-id');

      report.stage =
        'released orders in execution workbench, exact match, and read failure recovery';
      await a.action('workbench');
      // Released orders now share the operational workbench with in-progress orders.
      // The exact result below must still be the original RELEASED order and saved route.
      await a.action('tab-execution');
      await a.wait(action('select-order', planned.id));
      await shot('05-released-list-1366', 1366, 768);
      const exactInput = '#production-production-order-id';
      const exactSearch = '[data-action="production-production-order-id-search"]';
      const existingWrites = commandRequests;
      await cdp.evaluate(`(() => {
        const read = window.fetch.bind(window);
        window.fetch = async (route, options) => {
          if (route === '/ui-api/production/v1/orders/query') {
            window.fetch = read;
            return new Promise((_, reject) => {
              window.failPlanningRead = () => reject(new TypeError('Controlled released-orders read failure'));
            });
          }
          return read(route, options);
        };
      })()`);
      await a.value(exactInput, planned.id);
      await a.click(exactSearch);
      await p5aUntil(
        () =>
          cdp.evaluate(
            "typeof window.failPlanningRead === 'function' && /در حال دریافت/u.test(document.querySelector('#p5a-status')?.textContent ?? '')",
          ),
        'Released-list loading feedback was missing',
      );
      await cdp.evaluate('window.failPlanningRead()');
      await p5aUntil(
        () =>
          cdp.evaluate(
            "/دریافت|خواندن|بارگیری/u.test(document.querySelector('#p5a-status')?.textContent ?? '') && document.querySelector('#p5a-status')?.dataset.kind === 'error'",
          ),
        'Released list did not report a retrieval error',
      );
      assert.equal(await a.visible('#recover'), false);
      assert.equal(
        await cdp.evaluate("sessionStorage.getItem('navard-p5a-production-pending-v1')"),
        null,
      );
      assert.equal(commandRequests, existingWrites);
      assert.doesNotMatch(
        await cdp.evaluate("document.getElementById('message').textContent"),
        /نتیجه عملیات ثبت ممکن است هنوز نامعلوم|پاسخ قطعی دریافت نشد/u,
      );
      await a.value(exactInput, randomUUID());
      await a.click(exactSearch);
      await a.idle();
      assert.equal(
        await a.visible(action('select-order', planned.id)),
        false,
        'An unmatched exact identifier leaked a prior result',
      );
      await a.value(exactInput, planned.id);
      await a.click(exactSearch);
      await a.wait(action('select-order', planned.id));
      const exactReply = (await a.log()).findLast(
        (entry) =>
          entry.path.endsWith('/orders/query') &&
          entry.input?.filters?.productionOrderId === planned.id,
      )?.value?.data?.items;
      assert.equal(exactReply?.length, 1);
      assert.equal(exactReply[0].state, 'RELEASED');
      assert.deepEqual(
        exactReply[0].route.map(({ station }) => station),
        expectedRoute,
      );
      await a.action('select-order', planned.id);
      await a.wait('[data-ready="true"]');
      // Once issued, this order is no longer an actionable incoming demand.
      // Reopen its existing released production order through the current workbench.
      await a.action('workbench');
      await a.action('tab-execution');
      await a.idle();
      await a.value(exactInput, planned.id);
      await a.click(exactSearch);
      await a.wait(action('select-order', planned.id));
      await a.action('select-order', planned.id);
      await a.wait('[data-ready="true"]');
      assert.equal((await waitForOrder(legacy.orderId, 'RELEASED')).id, planned.id);
      assert.equal((await findAllocation()).length, 1);
      assert.deepEqual(await stockState(db, source.id), issuedStock);

      report.stage = 'dimensional demand and independently assessed material basis';
      await logout();
      await a.login();
      await a.demand(dimensional.orderId);
      const detail = (await a.log()).findLast(
        (entry) =>
          entry.path.endsWith('/demand/detail') && entry.input?.orderId === dimensional.orderId,
      )?.value?.data;
      assert.equal(detail.assessmentId, dimensional.assessmentId);
      assert.equal(detail.massStatus, 'REQUIRES_TECHNICAL_ASSESSMENT');
      assert.deepEqual(detail.items, [dimensional.item]);
      assert.equal(detail.makeCandidates[0].internalCode, dimensionalCoil.code);
      assert.equal(detail.makeCandidates[0].unitId, dimensionalSource.id);
      const basisKg = '#p5a-material-basis-kg',
        basisNote = '#p5a-material-basis-note';
      await phase(basisKg, '#p5a-route-station', '#p5a-allocation-kg');
      assert.equal(await cdp.evaluate(`document.querySelector('${basisKg}').value`), '');
      await shot('06-dimensional-demand-1366', 1366, 768, '#production-panel .sales-piece-demand');
      await reviewInitialMaterial(
        dimensional.item.id,
        dimensionalSource.id,
        technicalBasis.plannedInputKg,
        true,
      );
      await a.action('draft', dimensional.item.id);
      await p5aUntil(
        () =>
          cdp.evaluate(
            `document.querySelector('${basisKg}')?.getAttribute('aria-invalid')==='true'`,
          ),
        'Planning did not identify the missing material basis weight',
      );
      assert.equal(
        (
          await db.runtime.query(
            'SELECT 1 FROM production.production_order WHERE sales_order_id=$1',
            [dimensional.orderId],
          )
        ).rowCount,
        0,
      );
      await a.value(basisKg, technicalBasis.plannedInputKg);
      await a.value(basisNote, technicalBasis.basis);
      await a.action('draft', dimensional.item.id);
      const dimensionalOrder = await waitForOrder(dimensional.orderId, 'DRAFT');
      assert.deepEqual(dimensionalOrder.record.materialBasis, technicalBasis);
      const savedDemand = (
        await db.runtime.query('SELECT items FROM sales.sales_order WHERE order_id=$1', [
          dimensional.orderId,
        ])
      ).rows[0];
      assert.deepEqual(
        savedDemand.items,
        [dimensional.item],
        'Planning changed the original dimensional Sales demand',
      );
      assert.deepEqual(await stockState(db, dimensionalSource.id), dimensionalInitialStock);
      async function singleRoute(order, initialUnitId) {
        await stage(1);
        await a.value('#p5a-route-station', 'PUNCH', 'change');
        await a.action('add-route');
        await a.action('save-route');
        const planned = await waitForOrder(order.orderId, 'PLANNED');
        await authorRoute(planned, order.item.requestedPieces);
        await a.action('stage-material');
        await releaseInitialMaterial(planned.id, initialUnitId, technicalBasis.plannedInputKg);
        await stage(2);
        return planned;
      }
      async function allocationFor(orderId, state) {
        const query = () => allocationRows(orderId);
        await p5aUntil(
          async () => (await query()).some((entry) => entry.state === state),
          'Expected ' + state + ' allocation',
        );
        const rows = await query();
        assert.equal(rows.length, 1);
        return rows[0];
      }

      report.stage = 'A: direct allocation from eligible Sales nomination';
      const nominatedOrder = await singleRoute(dimensional, dimensionalSource.id);
      await phase('#p5a-proposed-materials', '#p5a-route-station');
      assert.match(
        await cdp.evaluate("document.getElementById('p5a-proposed-materials').innerText"),
        /PLAN-COIL-210/u,
      );
      assert.equal(
        await a.visible(codeInput),
        false,
        'Eligible Sales nomination required a repeated warehouse search',
      );
      if (!(await a.visible('#p5a-allocation-kg'))) {
        await materialStep('nominated', 'choose the nominated unit', () =>
          a.action('use-proposal', dimensionalSource.id),
        );
      }
      await a.wait('#p5a-allocation-kg');
      await shot('07-direct-sales-nomination-1366', 1366, 768, '#p5a-proposed-materials');
      assert.equal(
        await cdp.evaluate("document.getElementById('p5a-allocation-kg').value"),
        technicalBasis.plannedInputKg,
        'The eligible Sales proposal did not reuse the confirmed planning quantity',
      );
      await materialStep('nominated', 'register the allocation', () => a.action('plan-allocation'));
      const nominatedAllocation = await allocationFor(nominatedOrder.id, 'ASSIGNED');
      assert.equal(nominatedAllocation.record.unitId, dimensionalSource.id);
      assert.equal(nominatedAllocation.record.kg, '128.25');
      assert.deepEqual(await stockState(db, dimensionalSource.id), dimensionalInitialStock);
      await stage(3);
      await a.commit('release-order');
      await stage(4);
      await a.commit('issue', nominatedAllocation.id);
      await a.wait('[data-ready="true"]');
      assert.equal(await a.visible(action('materials')), false);
      const nominatedIssued = await allocationFor(nominatedOrder.id, 'ISSUED');
      assert.equal(nominatedIssued.record.kg, '128.25');
      assert.deepEqual(await stockState(db, dimensionalSource.id), {
        ...dimensionalInitialStock,
        state: 'ISSUED_TO_PRODUCTION',
        issuedKg: '210',
      });

      report.stage = 'C: replace unavailable proposal without changing the Sales assessment';
      const historical = async () =>
        (
          await db.runtime.query(
            'SELECT make_candidates FROM sales.fulfillment_assessment WHERE assessment_id=$1',
            [replacementDemand.assessmentId],
          )
        ).rows[0].make_candidates;
      const historicalBefore = await historical();
      assert.deepEqual(
        historicalBefore.map(({ unitId }) => unitId),
        [obsolete.id],
      );
      await a.demand(replacementDemand.orderId);
      const staleDemand = (await a.log()).findLast(
        (entry) =>
          entry.path.endsWith('/demand/detail') &&
          entry.input?.orderId === replacementDemand.orderId,
      )?.value?.data;
      assert.equal(staleDemand.makeCandidates[0].unitId, obsolete.id);
      assert.equal(staleDemand.makeCandidates[0].eligible, false);
      await a.value(basisKg, technicalBasis.plannedInputKg);
      await a.value(basisNote, technicalBasis.basis);
      await reviewInitialMaterial(
        replacementDemand.item.id,
        substitute.id,
        technicalBasis.plannedInputKg,
      );
      await a.action('draft', replacementDemand.item.id);
      const replacementOrder = await singleRoute(replacementDemand, substitute.id);
      await a.wait('#p5a-proposed-materials');
      assert.match(
        await cdp.evaluate("document.getElementById('p5a-proposed-materials').innerText"),
        /واجد شرایط|در دسترس نیست|غیرقابل/u,
      );
      assert.equal(await a.visible(action('use-proposal', obsolete.id)), false);
      await shot('08-unavailable-sales-history-1366', 1366, 768, '#p5a-proposed-materials');
      if (!(await a.visible(codeInput)))
        await materialStep('replacement', 'open replacement inventory', () =>
          a.action('open-inventory'),
        );
      await a.wait(codeInput);
      await materialStep('replacement', 'enter the replacement internal code', () =>
        a.value(codeInput, substituteCoil.code),
      );
      await materialStep('replacement', 'search current inventory', () =>
        a.click('[data-action="production-material-unit-id-search"]'),
      );
      await materialStep('replacement', 'select the replacement', () =>
        a.action('select-material', substitute.id),
      );
      await materialStep('replacement', 'enter planned weight', () =>
        a.value('#p5a-allocation-kg', '128.25'),
      );
      await materialStep('replacement', 'register the allocation', () =>
        a.action('plan-allocation'),
      );
      const replacementAllocation = await allocationFor(replacementOrder.id, 'ASSIGNED');
      assert.equal(replacementAllocation.record.unitId, substitute.id);
      assert.deepEqual(
        await historical(),
        historicalBefore,
        'Planning mutated the approved Sales nomination',
      );
      assert.ok(materialActions.nominated.length < materialActions.independent.length);

      report.stage = 'automatic operator handoff and predecessor gating';
      await logout();
      await a.value('#username', 'sales.planning-handoff-op');
      await a.value('#password', 'synthetic sales individual password');
      await a.click('#login-form button');
      await a.wait('#role');
      await a.value('#role', 'ACT-OP', 'change');
      await cdp.evaluate(`(() => {
        const send = window.fetch.bind(window);
        window.executionReadback = [];
        window.fetch = async (path, init) => {
          const reply = await send(path, init);
          if (path.startsWith('/ui-api/production-execution/v1/') && reply.ok) {
            window.executionReadback.push({ path, input: JSON.parse(init.body), data: (await reply.clone().json()).data });
          }
          return reply;
        };
      })()`);
      await a.click('#show-execution');
      await a.wait('#p5b-station-filter');
      await a.value('#p5b-station-filter', 'PUNCH', 'change');
      await a.idle();
      for (const order of [planned, nominatedOrder]) {
        const first = order.record.route[0];
        await a.click('#p5b-work-' + first.id);
        const readback = async () =>
          cdp.evaluate(
            `window.executionReadback.findLast(record => record.path.endsWith('/materials/query') && record.input.productionOrderId === ${JSON.stringify(order.id)})?.data`,
          );
        await p5aUntil(
          readback,
          'Operator did not read the issued materials for the prepared order',
        );
        const materials = (await readback()).items;
        const expected =
          order.id === planned.id
            ? { id: source.id, kg: '500' }
            : { id: dimensionalSource.id, kg: '210' };
        assert.ok(
          materials.some(
            ({ unitId, kg, source }) =>
              unitId === expected.id && kg === expected.kg && source === 'ISSUED',
          ),
        );
        assert.equal(
          await ledgerCount(order.id),
          0,
          'Opening the operator queue caused a production posting',
        );
        await a.click('#p5b-back');
        await a.idle();
      }
      await a.value('#p5b-station-filter', 'GUILLOTINE_3M', 'change');
      await a.idle();
      await a.click('#p5b-tab-waiting');
      await a.idle();
      await a.wait('#p5b-work-' + planned.record.route[1].id);
      await a.click('#p5b-work-' + planned.record.route[1].id);
      await a.wait('#p5b-detail');
      await a.idle();
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.querySelector('#execution-panel').innerText.includes('ایستگاه پیشین')",
          ),
        'The waiting instruction did not finish its authoritative readback',
      );
      assert.equal(
        await a.visible('#p5b-begin'),
        false,
        'An operator must not be offered execution before the predecessor result',
      );
      assert.match(
        await cdp.evaluate("document.querySelector('#execution-panel').innerText"),
        /ایستگاه پیشین/u,
      );
      assert.equal((await waitForOrder(legacy.orderId, 'RELEASED')).record.routeVersion, 1);
      await shot('09-operator-queue-1366', 1366, 768, '#execution-panel');
      assert.deepEqual(errors, []);
      report.evidence = {
        routeVersion: planned.record.routeVersion,
        route: expectedRoute,
        sourceCode: legacyCoil.code,
        plannedKg: '110',
        physicallyIssuedKg: '500',
        consumptionFacts: 0,
        allocationRows: 1,
        releasedInitialAllocationRows: 1,
        totalAllocationRows: 2,
        sameKeyRecovery: true,
        dimensionsMm: dimensional.item.dimensionsMm,
        requestedPieces: dimensional.item.requestedPieces,
        independentlyPlannedKg: technicalBasis.plannedInputKg,
        materialActions,
        directAndIndependentOperatorHandoff: true,
      };
      report.passed = true;
    } catch (error) {
      report.failure = {
        message: error.message,
        browserErrors: errors,
        stage: report.stage,
        allocationRequests: allocationBodies.length,
        planning: await browser?.cdp
          .evaluate(
            `({ title:document.querySelector('${panel} h2')?.textContent,
          status:document.querySelector('${panel} [role=status]')?.textContent,
          actions:[...document.querySelectorAll('${panel} button[data-action]')].filter(node=>node.getClientRects().length).map(node=>node.dataset.action) })`,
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
console.log('Production Planning acceptance passed on actual Chromium and PostgreSQL');
