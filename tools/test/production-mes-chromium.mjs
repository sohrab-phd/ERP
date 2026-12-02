import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  blockedReason,
  mesAccounts,
  mesBrowserHarness,
  mesFacts,
  mesInventory,
  resolvedReason,
} from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

const panel = '#execution-panel';
const commandPath = '/ui-api/production-execution/v1/commands';
const task = (id) => '#p5b-work-' + id;
const fields = {
  start: '#p5b-begin',
  complete: '#p5b-result',
  reject: '#p5b-block',
  rejectCode: '#p5b-block-category',
  rejectReason: '#p5b-block-reason',
  rejectConfirm: '#p5b-block-submit',
  resolveReason: '#p5b-resolve-reason',
  resolve: '#p5b-resolve',
  inputKg: '[id^="p5b-actual-input-"]',
  outputKg: '#p5b-actual-output',
  remainderToggle: '[id^="p5b-has-remainder-"]',
  remainderKg: '[id^="p5b-actual-remainder-"]',
  scrapToggle: '[id^="p5b-has-scrap-"]',
  scrapKg: '[id^="p5b-actual-scrap-"]',
  review: '#p5b-review-result',
  submit: '#p5b-confirm',
};

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve(
  process.env.PRODUCTION_MES_BROWSER_OUTPUT ?? 'artifacts/tests/production-mes',
);
mkdirSync(output, { recursive: true });
const report = { scenario: 'Role-bound three-station execution and exact custody', passed: false };
try {
  await withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    let browser;
    const errors = [],
      commands = [];
    try {
      report.stage = 'approved instruction, 110 kg plan and whole issue';
      const fixture = await h.released();
      const authorDemand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '110' });
      const authorSource = await h.legacy('110', 'MES-PLANNING-AUTHOR-110');
      const [punch, guillotine, angle] = fixture.operations;
      const initialStock = await mesInventory(db, fixture.source.unitId);
      assert.deepEqual(initialStock, {
        state: 'ISSUED_TO_PRODUCTION',
        kg: '500',
        reserved: '0',
        ledger: 1,
      });
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      const { cdp } = browser,
        a = p5aActions(cdp);
      const primaryClicks = [];
      const click = a.click;
      a.click = async (selector) => {
        if ([fields.start, fields.complete, fields.review, fields.submit].includes(selector))
          primaryClicks.push({ stage: report.stage, selector });
        return click(selector);
      };
      report.chromium = browser.version;
      cdp.on('Runtime.exceptionThrown', (error) =>
        errors.push(error.exceptionDetails.exception?.description ?? error.exceptionDetails.text),
      );
      cdp.on('Network.requestWillBeSent', ({ request }) => {
        if (request.url === h.origin + commandPath && request.postData)
          commands.push(request.postData);
      });

      async function shot(label, width = 1366, height = 768, selector = panel) {
        await cdp.call('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const actual = await cdp.evaluate(`(async()=>{
          await document.fonts.ready;
          const target = document.querySelector(${JSON.stringify(selector)});
          target.scrollIntoView({block:'start'});
          return { direction:getComputedStyle(document.querySelector('${panel}')).direction,
            fit:document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 };
        })()`);
        assert.deepEqual(actual, { direction: 'rtl', fit: true });
        const png = Buffer.from(
          (await cdp.call('Page.captureScreenshot', { format: 'png' })).data,
          'base64',
        );
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
        writeFileSync(join(output, label + '.png'), png);
      }
      async function logout() {
        await a.idle();
        await a.wait('#logout');
        await p5aUntil(
          () => cdp.evaluate("!document.querySelector('#logout').disabled"),
          'Logout control remained disabled',
        );
        await cdp.evaluate("document.querySelector('#logout').click()");
        await a.wait('#username');
        await p5aUntil(
          () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
          'Logout did not settle',
        );
        assert.equal(await a.visible('#logout'), false);
      }
      async function login(username, role = 'ACT-OP') {
        await a.wait('#username');
        await a.value('#username', username);
        await a.value('#password', 'synthetic sales individual password');
        await a.click('#login-form button');
        await a.wait('#role');
        await a.value('#role', role, 'change');
        await a.idle();
        await a.wait('#show-execution');
        if (!(await a.visible(panel))) await a.click('#show-execution');
        await a.idle();
      }
      async function operator(index, op) {
        await login('sales.' + mesAccounts[index]);
        await a.wait(task(op.id));
        for (const other of fixture.operations.filter(({ id }) => id !== op.id)) {
          assert.equal(
            await a.visible(task(other.id)),
            false,
            'Operator UI disclosed a different station task',
          );
        }
        await a.click(task(op.id));
        await a.wait('#p5b-detail');
      }
      async function manager(op) {
        await login('sales.plan', 'ACT-PLAN');
        const customer = '#p5b-customer-' + h.people.customerId;
        if (await a.visible(customer)) await a.click(customer);
        await a.click(
          (await opState(op.id)) === 'COMPLETED' ? '#p5b-tab-done' : '#p5b-tab-blocked',
        );
        await a.idle();
        await a.wait(task(op.id));
        await a.click(task(op.id));
      }
      const panelText = () => cdp.evaluate(`document.querySelector('${panel}').innerText`);
      const opState = async (id) =>
        (
          await db.runtime.query('SELECT state FROM production.operation WHERE operation_id=$1', [
            id,
          ])
        ).rows[0].state;
      const awaitState = (id, state) =>
        p5aUntil(
          async () => (await opState(id)) === state,
          'Expected authoritative operation state ' + state,
        );
      const commandBodies = (target, command) =>
        commands.filter((body) => {
          const parsed = JSON.parse(body);
          return parsed.command === command && parsed.target.id === target;
        });

      report.stage = 'PUNCH station scope and rejection';
      await operator(0, punch);
      await a.wait(fields.reject);
      for (const id of [
        'StartProductionOrder',
        'CompleteProductionOrder',
        'CompleteOperationPartial',
        'RecordStationEntry',
      ])
        assert.equal(await a.visible('#p5b-' + id), false);
      await shot('01-punch-instruction-1920', 1920, 1080);
      await shot('01-punch-instruction-1366');
      await shot('01-punch-instruction-390', 390, 844);
      await shot('01-punch-instruction-zoom-reflow', 683, 768);
      await shot('01-punch-instruction-restored', 1366, 768);
      await a.click(fields.reject);
      await a.value(fields.rejectCode, 'MACHINE_FAILURE', 'change');
      await a.value(fields.rejectReason, blockedReason);
      await a.click(fields.rejectConfirm);
      await p5aUntil(
        async () =>
          (
            await db.runtime.query(
              "SELECT count(*)::int AS n FROM production.station_event WHERE operation_id=$1 AND kind='BLOCKED'",
              [punch.id],
            )
          ).rows[0].n === 1,
        'Block report was not committed',
      );
      await p5aUntil(
        async () => /رد|مسدود|نیازمند بررسی/u.test(await panelText()),
        'The operator did not see blocked state',
      );
      assert.equal(await opState(punch.id), 'PLANNED');
      assert.equal(await opState(guillotine.id), 'PLANNED');
      assert.deepEqual(await mesInventory(db, fixture.source.unitId), initialStock);
      await logout();

      report.stage = 'manager monitoring and resolution';
      await manager(punch);
      await p5aUntil(
        async () => (await panelText()).includes(blockedReason),
        'The manager did not see the actual rejection reason',
      );
      await shot('02-manager-blocked-1366');
      await a.value(fields.resolveReason, resolvedReason);
      await a.click(fields.resolve);
      await p5aUntil(
        async () => (await panelText()).includes(resolvedReason),
        'The manager did not see the saved resolution',
      );
      await logout();

      report.stage = 'PROCESS preserves original identity';
      await operator(0, punch);
      await a.wait(fields.start);
      await a.click(fields.start);
      await a.wait(fields.complete);
      await a.click(fields.complete);
      await awaitState(punch.id, 'COMPLETED');
      assert.deepEqual(await mesInventory(db, fixture.source.unitId), initialStock);
      assert.deepEqual(await mesFacts(db, fixture.orderId), []);
      assert.equal(commandBodies(punch.id, 'ConfirmStationInstruction').length, 1);
      await logout();

      report.stage = 'Guillotine actual result, offcut and scrap, exact recovery';
      await operator(1, guillotine);
      await a.wait(fields.start);
      await a.click(fields.start);
      await a.wait(fields.complete);
      if (!(await a.visible(fields.inputKg))) await a.click(fields.complete);
      await a.wait(fields.inputKg);
      assert.match(await panelText(), /MES-COIL-500/u);
      await a.value(fields.inputKg, '110');
      await a.value(fields.outputKg, '100');
      await a.click(fields.remainderToggle);
      await a.value(fields.remainderKg, '7');
      await a.click(fields.scrapToggle);
      await a.value(fields.scrapKg, '3');
      await shot('03-exact-result-1366', 1366, 768, fields.inputKg);
      await shot('03-exact-result-390', 390, 844, fields.inputKg);
      await shot('03-exact-result-reflow', 683, 768, fields.inputKg);
      await shot('03-exact-result-restored', 1366, 768, fields.inputKg);
      if (await a.visible(fields.review)) await a.click(fields.review);
      await a.wait(fields.submit);
      await cdp.evaluate(`(() => {
        const send = window.fetch.bind(window);
        window.fetch = async (path, init) => {
          const reply = await send(path, init);
          if (path === ${JSON.stringify(commandPath)} && JSON.parse(init.body).command === 'ConfirmStationInstruction' && reply.ok) {
            window.fetch = send;
            throw new TypeError('Controlled loss after accepted result');
          }
          return reply;
        };
      })()`);
      await cdp.evaluate(`(() => {
        const submit = document.querySelector(${JSON.stringify(fields.submit)});
        submit.click(); submit.click();
      })()`);
      primaryClicks.push({ stage: report.stage, selector: fields.submit });
      await awaitState(guillotine.id, 'COMPLETED');
      await a.wait('#recover');
      const receipt = commandBodies(guillotine.id, 'ConfirmStationInstruction');
      assert.equal(receipt.length, 1, 'Repeated activation sent duplicate results');
      await shot('04-recover-confirmation-1366');
      await cdp.call('Page.reload');
      await a.wait('#role');
      await a.wait('#show-execution');
      if (!(await a.visible(panel))) await a.click('#show-execution');
      await a.wait('#recover');
      assert.equal(
        commandBodies(guillotine.id, 'ConfirmStationInstruction').length,
        1,
        'Reload must not replay automatically',
      );
      await a.click('#recover');
      await p5aUntil(
        () => cdp.evaluate("!sessionStorage.getItem('navard-p5b-execution-pending-v1')"),
        'Failed to settle same-key recovery',
      );
      assert.deepEqual(commandBodies(guillotine.id, 'ConfirmStationInstruction'), [
        receipt[0],
        receipt[0],
      ]);
      const middle = await mesFacts(db, fixture.orderId);
      assert.equal(middle.length, 4);
      const wip = middle.find(({ kind }) => kind === 'OUTPUT').data;
      assert.equal(wip.disposition, 'WIP');
      assert.equal(wip.kg, '100');
      assert.deepEqual(wip.sourceUnitIds, [fixture.source.unitId]);
      assert.equal(middle.find(({ kind }) => kind === 'RESIDUAL').data.kg, '7');
      assert.equal(middle.find(({ kind }) => kind === 'SCRAP').data.kg, '3');
      assert.deepEqual(await mesInventory(db, fixture.source.unitId), {
        ...initialStock,
        state: 'PARTIALLY_CONSUMED',
        kg: '390',
        ledger: 2,
      });
      await logout();

      report.stage = 'Angle Shear receives intermediate identity and produces final result';
      await operator(2, angle);
      await a.wait(fields.start);
      await a.click(fields.start);
      await a.wait(fields.complete);
      if (!(await a.visible(fields.inputKg))) await a.click(fields.complete);
      await a.wait(fields.inputKg);
      await a.value(fields.inputKg, '100');
      await a.value(fields.outputKg, '96');
      await a.click(fields.scrapToggle);
      await a.value(fields.scrapKg, '4');
      if (await a.visible(fields.review)) await a.click(fields.review);
      await a.click(fields.submit);
      await awaitState(angle.id, 'COMPLETED');
      const [finalRequest] = commandBodies(angle.id, 'ConfirmStationInstruction');
      assert.deepEqual(JSON.parse(finalRequest).payload.inputs, [
        { unitId: wip.unitId, kg: '100' },
      ]);
      const effects = await mesFacts(db, fixture.orderId);
      assert.equal(effects.length, 7);
      const final = effects.find(
        ({ kind, operationId }) => kind === 'OUTPUT' && operationId === angle.id,
      ).data;
      assert.equal(final.disposition, 'FINAL');
      assert.equal(final.kg, '96');
      assert.deepEqual(final.sourceUnitIds, [wip.unitId]);
      assert.deepEqual(await mesInventory(db, fixture.source.unitId), {
        ...initialStock,
        state: 'PARTIALLY_CONSUMED',
        kg: '390',
        ledger: 2,
      });
      await logout();

      report.stage = 'manager final route readback';
      await manager(angle);
      await p5aUntil(
        async () => (await panelText()).includes('3 از 3'),
        'Manager route completion is not displayed',
      );
      assert.ok((await panelText()).includes('96'), 'Measured final output is absent');
      for (const name of mesAccounts)
        assert.ok(
          (await panelText()).includes('sales.' + name),
          'Actual performing operator is absent',
        );
      assert.equal(
        await a.visible('#p5b-complete-order'),
        false,
        'Unreconciled custody must hide final order completion',
      );
      await shot('05-manager-route-results-1920', 1920, 1080);
      await shot('05-manager-route-monitor-1366', 1366, 768, '.mes-route-monitor');
      report.stage = 'Planning authors and releases an actual station instruction';
      await a.click('#show-production');
      await a.demand(authorDemand.orderId);
      await a.action('review-inventory');
      await a.idle();
      await a.action('review-select-material', authorSource.unitId);
      await a.value(
        '#p5a-review-allocation-kg-' + authorDemand.itemId + '-' + authorSource.unitId,
        '110',
      );
      await a.action('draft', authorDemand.itemId);
      await a.wait('#p5a-route-station');
      await a.value('#p5a-route-station', 'PUNCH', 'change');
      await a.action('add-route');
      await a.action('save-route');
      let authored;
      await p5aUntil(async () => {
        authored = (
          await db.runtime.query(
            'SELECT p.order_id AS "orderId",o.operation_id AS "operationId" FROM production.production_order p JOIN production.operation o USING(installation_id,authority_scope,customer_id,order_id) WHERE p.sales_order_id=$1 AND p.state=$2',
            [authorDemand.orderId, 'PLANNED'],
          )
        ).rows[0];
        return !!authored;
      }, 'Planning did not save the station route');
      await a.idle();
      if (!(await a.visible('.mes-instruction-editor summary'))) await a.action('stage-route');
      await a.wait('.mes-instruction-editor summary');
      if (!(await cdp.evaluate("document.querySelector('.mes-instruction-editor').open")))
        await a.click('.mes-instruction-editor summary');
      const instructionField = (name) => '#p5a-instruction-' + name + '-' + authored.operationId;
      await a.value(instructionField('description'), 'برش ورق طبق دستور مدیر تولید');
      await a.value(instructionField('mode'), 'TRANSFORM', 'change');
      await a.value(instructionField('max'), '110');
      await a.value(instructionField('kind'), 'SHEET', 'change');
      await a.value(instructionField('output'), 'ورق طبق سفارش مشتری');
      await a.click('#p5a-instruction-save-' + authored.operationId);
      await p5aUntil(
        async () =>
          (
            await db.runtime.query(
              'SELECT count(*)::int AS n FROM production.station_instruction WHERE operation_id=$1',
              [authored.operationId],
            )
          ).rows[0].n === 1,
        'Manager instruction was not recorded',
      );
      await shot('06-planning-instruction-1366', 1366, 768, '#production-panel');
      await a.idle();
      // With the incoming-review allocation already assigned, saving the final
      // instruction opens release review directly; older empty-allocation drafts did not.
      if (!(await a.visible('[data-action="p5a-release-order"]'))) await a.action('stage-release');
      await a.action('release-order');
      await a.action('confirm');
      await p5aUntil(
        async () =>
          (
            await db.runtime.query(
              'SELECT state FROM production.production_order WHERE order_id=$1',
              [authored.orderId],
            )
          ).rows[0].state === 'RELEASED',
        'Instruction-backed release failed',
      );
      await logout();
      report.stage = 'fully measured three-station route and managerial closure';
      const closeFixture = await h.released(undefined, 'MES-BROWSER-CLOSURE-110', '110');
      for (const [index, op] of closeFixture.operations.entries()) {
        await operator(index, op);
        await a.wait(fields.start);
        await a.click(fields.start);
        await a.wait(fields.complete);
        await a.click(fields.complete);
        if (index > 0) {
          await a.wait(fields.inputKg);
          await a.value(fields.inputKg, index === 1 ? '110' : '100');
          await a.value(fields.outputKg, '100');
          if (index === 1) {
            await a.click(fields.scrapToggle);
            await a.value(fields.scrapKg, '10');
          }
          await a.click(fields.review);
          await a.click(fields.submit);
        }
        await awaitState(op.id, 'COMPLETED');
        await logout();
      }
      await manager(closeFixture.operations[2]);
      await a.wait('#p5b-complete-order');
      await a.click('#p5b-complete-order');
      await a.click(fields.submit);
      await a.wait('#p5b-close');
      await a.click('#p5b-close');
      await a.click(fields.submit);
      await p5aUntil(
        async () =>
          (
            await db.runtime.query(
              'SELECT state FROM production.production_order WHERE order_id=$1',
              [closeFixture.orderId],
            )
          ).rows[0].state === 'CLOSED',
        'Manager closure was not committed',
      );
      assert.equal((await mesInventory(db, closeFixture.source.unitId)).kg, '0');
      await a.wait('.mes-route-monitor');
      await shot('07-manager-closed-1366', 1366, 768, '.mes-route-monitor');
      assert.deepEqual(errors, []);
      report.evidence = {
        stations: [punch.station, guillotine.station, angle.station],
        beforeWorkRejectionAndManagerResolution: true,
        initialPhysicalKg: '500',
        materialPlanKg: '110',
        originalRetainedCustodyKg: '390',
        intermediateKg: wip.kg,
        reusableOffcutKg: '7',
        scrapByStepKg: ['3', '4'],
        finalKg: final.kg,
        exactResponseLossRecovered: true,
        reloadSameIdentityRecovery: true,
        stationScopedOperatorQueues: true,
        managerAuthoredInstructionInBrowser: true,
        processActionCount: primaryClicks.filter(
          (row) => row.stage === 'PROCESS preserves original identity',
        ).length,
        transformationActionCounts: {
          guillotine: primaryClicks.filter(
            (row) => row.stage === 'Guillotine actual result, offcut and scrap, exact recovery',
          ).length,
          angle: primaryClicks.filter(
            (row) =>
              row.stage === 'Angle Shear receives intermediate identity and produces final result',
          ).length,
        },
        fullyMeasuredManagerClosure: true,
        startActions: commands
          .map((body) => JSON.parse(body).command)
          .filter((name) => name === 'BeginStationInstruction').length,
      };
      report.passed = true;
    } catch (error) {
      report.failure = {
        sent: commands.map((body) => {
          const { command, target } = JSON.parse(body);
          return { command, target };
        }),
        message: error.message,
        browserErrors: errors,
        stage: report.stage,
        execution: await browser?.cdp
          .evaluate(
            "({title:document.querySelector('#execution-panel h2')?.textContent,text:document.querySelector('#execution-panel')?.innerText,status:document.querySelector('#p5b-status')?.textContent,forms:[...document.querySelectorAll('#execution-panel form')].map(f=>({valid:f.checkValidity(),fields:[...f.elements].map(e=>({id:e.id,value:e.value,disabled:e.disabled}))})),actions:[...document.querySelectorAll('#execution-panel button')].filter(b=>b.getClientRects().length).map(b=>b.id)})",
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
console.log('Station MES acceptance passed on actual Chromium and PostgreSQL');
