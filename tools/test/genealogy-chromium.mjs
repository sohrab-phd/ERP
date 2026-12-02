import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  mesAccounts,
  mesBrowserHarness,
  mesFacts,
} from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { productionCommand } from '../../apps/backend/dist/tests/support/production-harness.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
await validateTestDatabase();
const output = resolve(process.env.GENEALOGY_BROWSER_OUTPUT ?? 'artifacts/tests/genealogy-browser');
mkdirSync(output, { recursive: true });
const panel = '#genealogy-panel';
const report = { passed: false, stage: 'fixture', checks: [], screenshots: [], errors: [] };
// Only reads are faulted/held. Every successful trace still comes from real source owners and PG.
const hook = `(()=>{
  const original=fetch.bind(window);
  window.__traceQA={inflight:0,requests:[],last:null,failNext:false,holdNext:false,held:false,release:null};
  window.fetch=async(path,init)=>{
    const url=String(path),q=window.__traceQA;
    if(!url.startsWith('/ui-api/genealogy/'))return original(path,init);
    q.inflight++;let done=false;const finish=()=>{if(!done){done=true;q.inflight--;}};
    try{
      if(q.failNext){q.failNext=false;throw new TypeError('Controlled trace read failure');}
      const response=await original(path,init);
      q.requests.push({path:url,status:response.status});
      const json=response.json.bind(response);
      response.json=async()=>{try{
        const value=await json();
        if(q.holdNext){q.holdNext=false;q.held=true;await new Promise(r=>q.release=r);q.held=false;q.release=null;}
        if(response.ok)q.last=value.data;
        return value;
      }finally{finish();}};
      return response;
    }catch(error){finish();throw error;}
  };
})();`;

async function sourceDigests(db) {
  const result = {};
  for (const table of [
    'production.production_order',
    'production.operation',
    'production.source_fact',
    'production.product_batch',
    'production.station_event',
    'inventory.unit',
    'inventory.material_lot',
    'inventory.production_origin',
    'inventory.inbound_unit_origin',
    'inventory.ledger',
    'inventory.balance',
    'inventory.reservation',
    'shipping.package',
    'shipping.package_content',
    'shipping.shipment',
    'shipping.dispatch',
    'sales.sales_order',
    'kernel.audit_event',
    'kernel.command_outcome',
  ])
    result[table] = (
      await db.owner.query(
        `SELECT md5(coalesce(string_agg(to_jsonb(t)::text, '|' ORDER BY to_jsonb(t)::text), '')) AS digest FROM ${table} t`,
      )
    ).rows[0].digest;
  return result;
}

try {
  await withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    let browser;
    try {
      const fixture = await h.released(undefined, 'P5C-TRACE-COIL', '500');
      const clients = mesAccounts.map((name) => h.client('sales.' + name));
      for (const client of clients) await client.login();
      async function execute(index, payload) {
        const response = await clients[index].call(
          '/production-execution/v1/commands',
          productionCommand('ConfirmStationInstruction', fixture.operations[index].id, payload),
          h.people.customerId,
          { 'x-erp-execution-role': 'ACT-OP' },
        );
        assert.equal(response.status, 200, JSON.stringify(await response.json()));
      }
      await execute(0, { revision: 1 });
      await execute(1, {
        revision: 1,
        inputs: [{ unitId: fixture.source.unitId, kg: '110' }],
        output: { kg: '100' },
        remainder: [{ sourceUnitId: fixture.source.unitId, kg: '7' }],
        scrap: [{ sourceUnitId: fixture.source.unitId, kg: '3' }],
      });
      const middle = await mesFacts(db, fixture.orderId);
      const wip = middle.find((fact) => fact.kind === 'OUTPUT').data;
      assert.equal(wip.disposition, 'WIP');
      assert.equal(wip.kg, '100');
      await execute(2, {
        revision: 1,
        inputs: [{ unitId: wip.unitId, kg: '100' }],
        output: { kg: '100' },
      });
      const facts = (
        await db.owner.query(
          'SELECT fact_id AS id, kind, data FROM production.source_fact WHERE order_id=$1 ORDER BY occurred_at,fact_id',
          [fixture.orderId],
        )
      ).rows;
      const final = facts.find(
        (fact) => fact.kind === 'OUTPUT' && fact.data.disposition === 'FINAL',
      );
      assert.ok(final);
      const remainder = facts.find((fact) => fact.kind === 'RESIDUAL');
      const scrap = facts.find((fact) => fact.kind === 'SCRAP');
      assert.equal(remainder.data.kg, '7');
      assert.equal(scrap.data.kg, '3');

      // The standalone Sheet is prepared by accepted receipt/Sales/Reservation/Shipping owners.
      const sheet = await h.legacy('11', 'P5C-STANDALONE-SHEET', 'SHEET');
      const sheetOrder = await h.makeOrder([sheet.unitId], { type: 'SHEET', kg: '11' });
      const claim = await h.fixture.claim(sheetOrder.orderId, sheetOrder.itemId, sheet.unitId);
      const shipping = await h.fixture.ready(sheetOrder.orderId, [claim.target.id]);
      const receiving = await h.i2();
      const receivedUnit = receiving.origins[0];
      const receivedOrder = await h.makeOrder([receivedUnit.unit_id], { type: 'COIL', kg: '2000' });
      const receivedClaim = await h.fixture.claim(
        receivedOrder.orderId,
        receivedOrder.itemId,
        receivedUnit.unit_id,
        '2000',
      );
      await h.fixture.ready(receivedOrder.orderId, [receivedClaim.target.id]);
      const admin = h.fixture.warehouse.tokens.get('ACT-SEC');
      for (const role of ['ACT-WH', 'ACT-SEC']) {
        const self = await h.app.identity.session(h.fixture.warehouse.tokens.get(role));
        await h.app.identity.setGrant(admin, {
          accountId: self.accountId,
          actorRole: role,
          customerScope: h.people.customerId,
          enabled: true,
        });
      }
      let before = await sourceDigests(db);
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      report.chromium = browser.version;
      const { cdp } = browser,
        a = p5aActions(cdp);
      await cdp.call('Page.addScriptToEvaluateOnNewDocument', { source: hook });
      await cdp.evaluate(hook);
      cdp.on('Runtime.exceptionThrown', (event) =>
        report.errors.push(
          event.exceptionDetails.exception?.description ?? event.exceptionDetails.text,
        ),
      );
      const text = () => cdp.evaluate(`document.querySelector('${panel}').innerText`);
      const results = () => cdp.evaluate('window.__traceQA.last');
      const settled = () =>
        p5aUntil(
          () => cdp.evaluate('window.__traceQA.inflight===0'),
          'Trace read did not settle',
          20000,
        );
      async function login(
        username = 'sales.first',
        role = 'ACT-SALES',
        password = 'synthetic sales individual password',
      ) {
        await a.wait('#username');
        await a.value('#username', username);
        await a.value('#password', password);
        await a.click('#login-form button');
        await a.wait('#role');
        await a.value('#role', role, 'change');
        await a.wait('#show-genealogy');
        await a.click('#show-genealogy');
        await a.wait('#genealogy-kind');
      }
      async function logout() {
        await settled();
        await a.click('#logout');
        await a.wait('#username');
        await p5aUntil(
          () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
          'Logout did not settle',
        );
      }
      async function trace(kind, id, direction = 'forward') {
        await a.value('#genealogy-kind', kind, 'change');
        await a.value('#genealogy-id', id);
        await a.click('#genealogy-' + direction);
        await p5aUntil(
          async () => {
            await settled();
            return cdp.evaluate(`window.__traceQA.last?.root.id===${JSON.stringify(id)} &&
            !!document.querySelector('#genealogy-results .genealogy-node')`);
          },
          'Expected rendered source trace ' + kind,
          20000,
        );
        return results();
      }
      async function shot(label, width = 1366, height = 768, selector = panel) {
        await cdp.call('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const layout = await cdp.evaluate(`(async()=>{
          await document.fonts.ready;
          document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'start'});
          return {direction:getComputedStyle(document.querySelector('${panel}')).direction,
            fit:document.documentElement.scrollWidth<=document.documentElement.clientWidth+1};
        })()`);
        assert.deepEqual(layout, { direction: 'rtl', fit: true });
        if (width <= 683) {
          const caption = await cdp.evaluate(`(()=>{
            const table=document.querySelector('.genealogy-edges');
            const caption=table.querySelector('caption').getBoundingClientRect();
            return {width:caption.width,height:caption.height,tableWidth:table.getBoundingClientRect().width};
          })()`);
          assert.ok(
            caption.width >= caption.tableWidth - 2 && caption.height < 200,
            'Material caption must remain a readable full-width paragraph, not a vertical letter column',
          );
          const tree = await cdp.call('Accessibility.getFullAXTree');
          const exposed = tree.nodes.filter((node) => !node.ignored);
          assert.ok(
            exposed.some((node) => node.role?.value === 'table'),
            'Responsive presentation must retain its accessible table',
          );
          const headings = exposed
            .filter((node) => node.role?.value === 'columnheader')
            .map((node) => node.name?.value);
          for (const heading of ['منبع', 'رابطه', 'نتیجه', 'وزن و مبنای آن'])
            assert.ok(headings.includes(heading), 'Responsive table lost column header ' + heading);
        }
        const png = Buffer.from(
          (await cdp.call('Page.captureScreenshot', { format: 'png' })).data,
          'base64',
        );
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
        const filename = label + '.png';
        writeFileSync(join(output, filename), png);
        report.screenshots.push(filename);
      }
      async function rawTrace(customerId, role = 'ACT-SALES') {
        return cdp.evaluate(`(async()=>{
          const session=await fetch('/ui-api/identity/session',{headers:{'x-erp-browser':'1'}});
          const self=await session.json();
          const response=await fetch('/ui-api/genealogy/forward/unit/${fixture.source.unitId}',{
            headers:{'x-erp-browser':'1','x-erp-csrf':self.browser.csrf,
              'x-erp-role':${JSON.stringify(role)},'x-customer-id':${JSON.stringify(customerId)}}});
          return {status:response.status,body:await response.json()};
        })()`);
      }

      report.stage = 'Sales forward material origin, WIP, residual and scrap';
      await login();
      await a.click('#show-sales');
      await a.wait('#sales-customer-search');
      await a.click('#sales-panel .sales-customers li:not([hidden]) button');
      const businessOrder = (
        await db.owner.query(
          'SELECT order_number AS number FROM sales.sales_order WHERE order_id=$1',
          [fixture.demand.orderId],
        )
      ).rows[0].number;
      assert.equal(typeof businessOrder, 'string');
      await p5aUntil(
        () =>
          cdp.evaluate(`(()=>{
        const panel=document.querySelector('#sales-panel');
        const current=panel.querySelector('[data-sales-order="${fixture.demand.orderId}"]');
        const legacyRow=[...panel.querySelectorAll('li,tr')].find(row=>row.textContent.includes(${JSON.stringify(businessOrder)}));
        const button=current??legacyRow?.querySelector('button');
        if(!button)return false;
        button.click();return true;
      })()`),
        'Sales order with the actual business reference did not appear',
      );
      await a.wait('#sales-trace-order');
      await a.click('#sales-trace-order');
      await p5aUntil(
        async () => (await results())?.root.id === fixture.demand.orderId,
        'Sales operational trace entry did not retain the selected order',
      );
      await settled();
      assert.equal(
        await cdp.evaluate("document.querySelector('#genealogy-kind').value"),
        'SALES_ORDER',
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#genealogy-customer').value"),
        h.people.customerId,
      );
      await a.click('#genealogy-return');
      await a.wait('#sales-panel');
      await a.click('#show-genealogy');
      await a.wait('#genealogy-kind');
      const sourceOptions = await cdp.evaluate(
        "[...document.querySelector('#genealogy-kind').options].map(o=>o.value)",
      );
      for (const kind of [
        'UNIT',
        'LOT',
        'RECEIPT',
        'RECEIVING_UNIT',
        'FACT',
        'OPERATION',
        'ORDER',
        'BATCH',
        'SALES_ORDER',
        'PACKAGE',
        'SHIPMENT',
      ])
        assert.ok(sourceOptions.includes(kind));
      const scopeOptions = await cdp.evaluate(
        "[...document.querySelector('#genealogy-customer').options].map(o=>o.value)",
      );
      assert.ok(scopeOptions.includes(h.people.customerId));
      assert.ok(!scopeOptions.includes(h.people.otherCustomerId));
      const forward = await trace('UNIT', fixture.source.unitId);
      assert.ok(forward.nodes.some((node) => node.id === final.data.unitId));
      assert.ok(forward.nodes.some((node) => node.id === wip.unitId));
      assert.ok(forward.nodes.some((node) => node.id === remainder.data.unitId));
      assert.ok(forward.edges.some((edge) => edge.kind === 'SCRAP' && edge.kg === '3'));
      assert.match(await text(), /P5C-TRACE-COIL/u);
      for (const [kind, quantity] of [
        ['OUTPUT', '۱۰۰'],
        ['RESIDUAL', '۷'],
        ['SCRAP', '۳'],
      ])
        assert.equal(
          await cdp.evaluate(
            `!![...document.querySelectorAll('.genealogy-material [data-edge-kind="${kind}"]')].find(row=>row.textContent.includes('${quantity}'))`,
          ),
          true,
        );
      assert.equal(
        await cdp.evaluate(
          "document.querySelectorAll('.genealogy-node[data-node-kind=SCRAP] .genealogy-node-forward').length",
        ),
        0,
      );
      assert.ok(await a.visible('.genealogy-context'));
      assert.ok(await a.visible('.genealogy-events'));
      const accessible = await cdp.evaluate(`(()=>{
        const fields=[...document.querySelectorAll('${panel} input,${panel} select')];
        const buttons=[...document.querySelectorAll('${panel} button')];
        const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);
        return {labels:fields.every(e=>e.labels.length>0),buttons:buttons.every(e=>e.textContent.trim()||e.getAttribute('aria-label')),
          uniqueIds:new Set(ids).size===ids.length,live:document.querySelector('#genealogy-status').getAttribute('aria-live')};
      })()`);
      assert.equal(accessible.labels, true);
      assert.equal(accessible.buttons, true);
      assert.equal(accessible.uniqueIds, true);
      assert.ok(['polite', 'assertive'].includes(accessible.live));
      assert.equal(await cdp.evaluate('document.activeElement.id'), 'genealogy-results');
      for (const type of ['keyDown', 'keyUp'])
        await cdp.call('Input.dispatchKeyEvent', {
          type,
          key: 'Tab',
          code: 'Tab',
          windowsVirtualKeyCode: 9,
        });
      assert.equal(
        await cdp.evaluate(`(()=>{
        const active=document.activeElement;
        return active.tagName==='BUTTON' && !!active.closest('${panel}') && active.getClientRects().length>0;
      })()`),
        true,
        'Keyboard Tab must reach a visible trace action after the result announcement',
      );
      await shot('01-material-forward-1366');
      await shot('02-material-forward-390', 390, 844);
      await shot('03-material-forward-reflow', 683, 768);
      await shot('04-material-forward-restored');
      await shot('04a-material-results-1366', 1366, 768, '#genealogy-results');
      await shot('04b-material-results-390', 390, 844, '#genealogy-results');
      report.checks.push(
        'Actual current MES forward trace: origin, WIP, final output, exact residual7/scrap3; RTL, labelled controls and responsive layout',
      );

      report.stage = 'Backward navigation and separate contextual associations';
      await a.click(
        `.genealogy-node[data-node-id="${final.data.unitId}"] .genealogy-node-backward`,
      );
      await p5aUntil(
        async () => (await results())?.root.id === final.data.unitId,
        'Node backward navigation did not load',
      );
      await settled();
      assert.match(await text(), /P5C-TRACE-COIL/u);
      const backward = await results();
      assert.ok(backward.nodes.some((node) => node.id === fixture.source.unitId));
      await a.click(
        `.genealogy-context .genealogy-reference-forward[data-reference-kind="ORDER"][data-reference-id="${fixture.orderId}"]`,
      );
      await p5aUntil(
        async () => (await results())?.root.kind === 'ORDER',
        'Order association navigation did not load',
      );
      await settled();
      assert.ok(await a.visible('.genealogy-context'));
      await a.click('#genealogy-back');
      await p5aUntil(
        async () => (await results())?.root.id === final.data.unitId,
        'Trace history did not restore root',
      );
      await settled();
      for (const [kind, id] of [
        ['RECEIPT', fixture.source.receiptId],
        ['LOT', fixture.source.lotId],
        ['OPERATION', fixture.operations[1].id],
        ['FACT', final.id],
        ['ORDER', fixture.orderId],
        ['SALES_ORDER', fixture.demand.orderId],
        ['BATCH', final.data.productBatchId],
      ]) {
        assert.equal(typeof id, 'string', 'Fixture must supply an actual ' + kind + ' source');
        await trace(kind, id, kind === 'BATCH' ? 'backward' : 'forward');
      }
      const receivingTrace = await trace('RECEIVING_UNIT', receivedUnit.received_unit_id);
      assert.ok(
        receivingTrace.edges.some(
          (edge) =>
            edge.kind === 'ORIGIN' &&
            edge.kg === '2000' &&
            edge.kgMeaning === 'ACCEPTED_UNIT_WEIGHT',
        ),
      );
      assert.ok(
        receivingTrace.nodes.some(
          (node) => node.intake?.weightBasis === 'WH_ACCEPTED_DECLARED_UNIT_WEIGHT',
        ),
      );
      assert.match(await text(), /وزن اعلام‌شده پذیرفته‌شده/u);
      await shot('05-context-associations');
      report.checks.push(
        'Actual node backward navigation, order association, bounded history and typed receipt/lot/fact/operation/order/Sales/batch roots',
      );

      report.stage = 'Read failure, retry and stale navigation fencing';
      await trace('UNIT', fixture.source.unitId);
      await cdp.evaluate('window.__traceQA.failNext=true');
      await a.click('#genealogy-refresh');
      await a.wait('#genealogy-retry');
      assert.equal(
        await cdp.evaluate("document.querySelector('#genealogy-results').children.length"),
        0,
      );
      await shot('06-read-error');
      await a.click('#genealogy-retry');
      await p5aUntil(() => a.visible('.genealogy-node'), 'Retry did not restore actual trace');
      await settled();
      await cdp.evaluate('window.__traceQA.holdNext=true');
      await a.click('#genealogy-refresh');
      await p5aUntil(
        () => cdp.evaluate('window.__traceQA.held'),
        'Trace read did not reach controlled browser hold',
      );
      await a.click('#show-sales');
      await cdp.evaluate('window.__traceQA.release()');
      await settled();
      assert.equal(await a.visible(panel), false);
      assert.equal(
        await cdp.evaluate("document.querySelector('#genealogy-results')?.children.length??0"),
        0,
      );
      await a.click('#show-genealogy');
      await a.wait('#genealogy-kind');
      report.checks.push(
        'Read-only network retry and ignored late response after leaving trace workspace',
      );
      assert.deepEqual(await sourceDigests(db), before);

      report.stage = 'Standalone Sheet packaging is distinct from actual dispatch';
      const packaged = await trace('UNIT', sheet.unitId);
      assert.ok(packaged.edges.some((edge) => edge.kind === 'PACKAGE_CONTENT'));
      assert.ok(!packaged.edges.some((edge) => edge.kind === 'DISPATCH'));
      assert.ok(!packaged.nodes.some((node) => node.kind === 'SHIPMENT'));
      assert.ok(packaged.nodes.every((node) => node.materialKind !== 'COIL'));
      assert.equal(
        await cdp.evaluate(
          "document.querySelectorAll('.genealogy-material [data-edge-kind=DISPATCH]').length",
        ),
        0,
      );
      await shot('07-package-is-not-dispatch');
      assert.deepEqual(await sourceDigests(db), before);
      completed(
        await h.fixture.app.command(JSON.stringify(shipping.dispatch), h.fixture.ship),
        'accepted',
      );
      before = await sourceDigests(db);
      const dispatched = await trace('SHIPMENT', shipping.shipment.target.id, 'backward');
      assert.ok(dispatched.edges.some((edge) => edge.kind === 'DISPATCH' && edge.kg === '11'));
      assert.ok(dispatched.nodes.some((node) => node.id === sheet.unitId));
      assert.ok(
        dispatched.nodes.every(
          (node) => node.materialKind !== 'COIL' && node.state !== 'DELIVERED',
        ),
      );
      assert.ok(await a.visible('.genealogy-material [data-edge-kind=DISPATCH]'));
      await trace('PACKAGE', shipping.pack.target.id, 'backward');
      await shot('08-actual-dispatch-evidence');
      assert.deepEqual(await sourceDigests(db), before);
      report.checks.push(
        'Standalone Sheet retains receipt origin without a Coil; loading package history and immutable dispatch evidence differ',
      );

      report.stage = 'Customer isolation, opaque absence and current role revocation';
      const forbidden = await rawTrace(h.people.otherCustomerId);
      assert.equal(forbidden.status, 403);
      assert.deepEqual(forbidden.body, { error: 'forbidden' });
      await a.value('#genealogy-kind', 'UNIT', 'change');
      await a.value('#genealogy-id', randomUUID());
      await a.click('#genealogy-forward');
      await settled();
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.querySelector('#genealogy-results').children.length===0 && document.querySelector('#genealogy-status').textContent.includes('سابقه ردیابی')",
          ),
        'Absent root exposed stale material',
      );
      const absence = await cdp.evaluate("document.querySelector('#genealogy-status').textContent");
      assert.ok(absence.length > 0);
      await logout();
      await login('sales.foreign');
      await a.value('#genealogy-kind', 'UNIT', 'change');
      await a.value('#genealogy-id', fixture.source.unitId);
      await a.click('#genealogy-forward');
      await settled();
      await p5aUntil(
        () =>
          cdp.evaluate(
            `document.querySelector('#genealogy-status').textContent===${JSON.stringify(absence)}`,
          ),
        'Foreign-root read did not finish',
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#genealogy-status').textContent"),
        absence,
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#genealogy-results').children.length"),
        0,
      );
      await logout();
      await login();
      await trace('UNIT', fixture.source.unitId);
      const salesSelf = await h.app.identity.session(h.people.tokens.get('first'));
      await h.app.identity.setGrant(admin, {
        accountId: salesSelf.accountId,
        actorRole: 'ACT-SALES',
        customerScope: h.people.customerId,
        enabled: false,
      });
      await a.click('#genealogy-refresh');
      await a.wait('#username');
      assert.equal(await a.visible(panel), false);
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#genealogy-panel').textContent.includes('P5C-TRACE-COIL')",
        ),
        false,
      );
      report.checks.push(
        'Cross-customer selector403, foreign-root opaque404, revoked exact grant locks shell and clears private trace',
      );

      report.stage = 'Warehouse/Security positive trace and Planning/operator role exclusion';
      for (const role of ['ACT-WH', 'ACT-SEC']) {
        await login('receipt.' + role.toLowerCase(), role, 'synthetic receipt individual password');
        if (role === 'ACT-WH') {
          await a.click('#show-inventory');
          await a.wait('#inventory-filter-internalCode');
          await a.value('#inventory-filter-internalCode', 'P5C-TRACE-COIL');
          await a.click('#inventory-search');
          await a.wait('#inventory-unit-' + fixture.source.unitId);
          await a.click('#inventory-unit-' + fixture.source.unitId);
          await a.wait('#inventory-trace-unit');
          await a.click('#inventory-trace-unit');
          await p5aUntil(
            async () => (await results())?.root.id === fixture.source.unitId,
            'Warehouse operational trace entry did not retain the selected material',
          );
          await settled();
          assert.match(await text(), /P5C-TRACE-COIL/u);
        } else {
          assert.equal(await a.visible('#show-inventory'), false);
          await trace('UNIT', fixture.source.unitId);
        }
        await logout();
      }
      for (const [username, role] of [
        ['sales.plan', 'ACT-PLAN'],
        ['sales.' + mesAccounts[0], 'ACT-OP'],
      ]) {
        await a.wait('#username');
        await a.value('#username', username);
        await a.value('#password', 'synthetic sales individual password');
        await a.click('#login-form button');
        await a.wait('#role');
        await a.value('#role', role, 'change');
        assert.ok(await a.visible(role === 'ACT-PLAN' ? '#show-production' : '#show-execution'));
        assert.equal(await a.visible('#show-genealogy'), false);
        assert.equal((await rawTrace(h.people.customerId, role)).status, 403);
        await logout();
      }
      assert.deepEqual(await sourceDigests(db), before);
      assert.deepEqual(report.errors, []);
      report.checks.push(
        'Existing exact-customer WH/SEC trace grants work; Planning and station roles receive no trace navigation or endpoint access',
      );
      report.sourceFactsUnchangedByReads = true;
      report.passed = true;
    } catch (error) {
      report.failure = error.message;
      report.screen = await browser?.cdp
        .evaluate(
          `({
        panel:document.querySelector('${panel}')?.innerText,
        visible:[...document.querySelectorAll('${panel} button')].filter(e=>e.getClientRects().length).map(e=>e.id),
        requests:window.__traceQA?.requests
      })`,
        )
        .catch(() => undefined);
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
console.log('P5c traceability passed on actual Chromium and PostgreSQL');
