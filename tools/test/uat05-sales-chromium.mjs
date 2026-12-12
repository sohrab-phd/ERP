import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Pool } from 'pg';
import { application, demoUsernames, provision } from '../demo/database.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
import { request } from '../../apps/backend/dist/tests/support/synthetic-command.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
assert.equal(process.env.UAT_DEMO_DISPOSABLE, 'yes');
const data = process.env.UAT_DEMO_DATA;
const dbPort = Number(process.env.UAT_DEMO_DB_PORT);
const httpPort = Number(process.env.UAT_DEMO_HTTP_PORT);
assert.ok(data && dbPort && httpPort && dbPort !== httpPort);
assert.equal(resolve(dirname(data)).toLowerCase(), resolve(tmpdir()).toLowerCase());
assert.match(basename(data), /^navard-uat05-ui-[a-f0-9]{32}$/u);
assert.match(process.env.UAT_DEMO_MARKER ?? '', /^[a-f0-9]{32}$/u);
assert.equal(
  await readFile(join(data, 'uat-disposable-marker'), 'utf8'),
  process.env.UAT_DEMO_MARKER,
);
assert.equal(
  (await readFile(join(data, 'postmaster.pid'), 'utf8')).split(/\r?\n/u)[0],
  process.env.UAT_DEMO_PID,
);
const password = () => randomBytes(32).toString('hex');
const config = {
  installation: randomUUID(),
  dbPort,
  httpPort,
  admin: password(),
  owner: password(),
  runtime: password(),
  browser: randomBytes(32).toString('base64url'),
  users: Object.fromEntries(demoUsernames.map((name) => [name, password()])),
};
const output = resolve('artifacts/tests/uat-05-ui');
mkdirSync(output, { recursive: true });
const report = { complete: false, browser: '', checks: [] };
const guard = new Pool({
  host: '127.0.0.1',
  port: dbPort,
  user: 'demo_admin',
  database: 'postgres',
  max: 1,
});
try {
  const row = (
    await guard.query(
      "SELECT current_setting('data_directory') AS data,current_setting('server_version_num') AS version,current_user AS role,host(inet_server_addr()) AS host,inet_server_port() AS port",
    )
  ).rows[0];
  assert.equal(resolve(row.data).toLowerCase(), resolve(data).toLowerCase());
  assert.equal(row.version, '180006');
  assert.equal(row.role, 'demo_admin');
  assert.equal(row.host, '127.0.0.1');
  assert.equal(row.port, dbPort);
  assert.equal(
    (await guard.query("SELECT 1 FROM pg_database WHERE datname='navard_demo'")).rowCount,
    0,
  );
  assert.equal(
    (await guard.query("SELECT 1 FROM pg_roles WHERE rolname IN ('demo_owner','demo_runtime')"))
      .rowCount,
    0,
  );
} finally {
  await guard.end();
}
await provision(config);
const app = application(config);
const owner = new Pool({
  host: '127.0.0.1',
  port: dbPort,
  user: 'demo_owner',
  password: config.owner,
  database: 'navard_demo',
  max: 2,
});
let browser;
try {
  await app.start();
  const seed = await owner.query(
    "SELECT option_id FROM procurement.inbound_catalogue_option WHERE installation_id=$1 AND catalogue_kind='MATERIAL_TYPE' AND label='COIL'",
    [config.installation],
  );
  assert.equal(seed.rowCount, 1);
  const waybill = randomUUID(),
    receipt = randomUUID(),
    received = randomUUID(),
    location = randomUUID();
  const { token } = await app.identity.login('demo.warehouse', config.users['demo.warehouse']);
  const wh = await app.identity.context(token, 'ACT-WH');
  const body = request({
    command: 'ConfirmPurchaseReceiving',
    target: { kind: 'inbound-arrival', id: randomUUID() },
    payload: {
      arrivalDateJalali: '1405-08-14',
      originNetKg: '137',
      weightSourceWaybillId: waybill,
      waybills: [{ waybillId: waybill, reference: 'UAT05-WB' }],
      warehouseReceipts: [{ receiptId: receipt, reference: 'UAT05-WR' }],
      units: [
        {
          receivedUnitId: received,
          waybillId: waybill,
          receiptId: receipt,
          internalSystemCode: 'UAT05-COIL-137',
          productNumber: 'UAT05-PROD',
          association: { kind: 'UNLINKED' },
          actual: {
            materialTypeOptionId: seed.rows[0].option_id,
            widthM: '1.2',
            thicknessMm: '1',
            unitWeightKg: '137',
          },
          acceptance: { confirmed: true, unordered: true },
          locationId: location,
        },
      ],
    },
    preconditions: { lineProgress: [] },
  });
  completed(await app.command(JSON.stringify(body), wh), 'accepted');
  const origin = await owner.query(
    "SELECT unit_id FROM inventory.inbound_unit_origin WHERE internal_system_code='UAT05-COIL-137'",
  );
  assert.equal(origin.rowCount, 1);
  const unitId = origin.rows[0].unit_id;
  const stock = async () =>
    (
      await owner.query(
        'SELECT b.on_hand::text AS kg,b.reserved::text AS reserved,(SELECT count(*)::int FROM inventory.ledger WHERE unit_id=$1) AS entries FROM inventory.balance b WHERE b.unit_id=$1',
        [unitId],
      )
    ).rows;
  const before = await stock();
  const downstream = async () =>
    (
      await owner.query(`SELECT jsonb_build_object(
    'ledger',(SELECT count(*) FROM inventory.ledger),
    'reservations',(SELECT count(*) FROM inventory.reservation),
    'requests',(SELECT count(*) FROM inventory.reservation_request),
    'allocations',(SELECT count(*) FROM production.allocation),
    'issues',(SELECT count(*) FROM inventory.production_issue),
    'production',(SELECT count(*) FROM production.production_order)) AS state`)
    ).rows[0].state;
  const downstreamBefore = await downstream();
  assert.equal(before[0].kg, '137');
  browser = await startP5aBrowser(`http://127.0.0.1:${httpPort}`, output, {
    attachOwnerBrowser: false,
  });
  report.browser = browser.version;
  const { cdp } = browser,
    a = p5aActions(cdp);
  await a.wait('#username');
  await a.value('#username', 'demo.sales');
  await a.value('#password', config.users['demo.sales']);
  await a.click('#login-form button');
  await a.wait('#role');
  await a.value('#role', 'ACT-SALES', 'change');
  await a.wait('#sales-customer-search');
  assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
  await a.wait('#sales-panel .sales-customers li button');
  await a.click('#sales-panel .sales-customers li button');
  await a.wait('#sales-new-order');
  await a.click('#sales-new-order');
  await a.wait('.sales-registration-form input[id$="-type"]');
  await a.click('#sales-to-materials');
  await p5aUntil(
    () => cdp.evaluate("Boolean(document.querySelector('#sales-panel .sales-error-summary'))"),
    'required fields feedback',
  );
  const lineIds = () =>
    cdp.evaluate(
      'Array.from(document.querySelectorAll(\'#sales-panel .sales-registration-form input[id$="-type"]\')).map(e=>e.id.slice(11,-5))',
    );
  const [first] = await lineIds();
  const field = (id, name) => '#sales-line-' + id + '-' + name;
  const setLine = async (id, count) => {
    await a.value(field(id, 'type'), 'SHEET');
    for (const [k, v] of Object.entries({
      pieces: count,
      thickness: '1',
      width: '500',
      length: '1000',
      grade: 'ST37',
      description: 'UAT05 synthetic specification',
    }))
      await a.value(field(id, k), v);
    await cdp.evaluate(
      `document.querySelector(${JSON.stringify(field(id, 'partial'))}).closest('details').open=true`,
    );
    await a.value(field(id, 'partial'), 'false', 'change');
  };
  await setLine(first, '12');
  await a.click('#sales-add-line');
  await p5aUntil(async () => (await lineIds()).length === 2, 'two lines');
  const second = (await lineIds()).find((x) => x !== first);
  await setLine(second, '5');
  await a.click('#sales-save-registration');
  await p5aUntil(
    async () =>
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM sales.sales_order WHERE jsonb_array_length(registration->'lines')=2",
        )
      ).rows[0].n === 1,
    'two line draft',
  );
  await p5aUntil(
    () => cdp.evaluate("!sessionStorage.getItem('navard-p4b-sales-pending-v1')"),
    'draft settled',
  );
  await a.click('#sales-to-materials');
  await a.wait('#sales-material-item');
  await a.wait(`[data-make-unit="${unitId}"]`);
  const cells = await cdp.evaluate(
    `Array.from(document.querySelector('[data-make-unit="${unitId}"]').closest('tr').cells).map(e=>e.innerText)`,
  );
  assert.match(cells[0], /COIL/u);
  assert.match(cells[1], /UAT05-COIL-137/u);
  assert.match(cells[3], /۱۲۰۰|1200/u);
  const specs = await cdp.evaluate(
    `Object.fromEntries(Array.from(document.querySelector('[data-make-unit="${unitId}"]').closest('tr').cells[3].querySelectorAll('dl')).map(row=>[row.querySelector('dt').textContent,row.querySelector('dd').textContent]))`,
  );
  assert.equal(specs['عرض'], '1200');
  assert.equal(specs['ضخامت'], '1');
  assert.match(cells[5], /۱۳۷|137/u);
  await a.click(`[data-make-unit="${unitId}"]`);
  await p5aUntil(async () => {
    const row = (
      await owner.query(
        "SELECT registration FROM sales.sales_order WHERE jsonb_array_length(registration->'lines')=2",
      )
    ).rows[0];
    return row?.registration?.recommendations?.some(
      (x) => x.itemId === first && x.unitIds.includes(unitId),
    );
  }, 'material selection persisted');
  await p5aUntil(
    () => cdp.evaluate("!sessionStorage.getItem('navard-p4b-sales-pending-v1')"),
    'recommendation settled',
  );
  assert.deepEqual(await stock(), before);
  assert.deepEqual(await downstream(), downstreamBefore);
  report.checks.push(
    'demo.sales two-line draft, exact material candidate identity/specification/available kg and saved selection; stock unchanged',
  );
  await a.click('#sales-to-review');
  await a.wait('#sales-approve-order');
  await cdp.evaluate(
    "(()=>{const b=document.querySelector('#sales-approve-order');b.click();b.click();})()",
  );
  await p5aUntil(
    async () =>
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM sales.sales_order WHERE state='CONFIRMED' AND jsonb_array_length(registration->'lines')=2",
        )
      ).rows[0].n === 1,
    'confirmed order',
  );
  await p5aUntil(
    () => cdp.evaluate("!sessionStorage.getItem('navard-p4b-sales-pending-v1')"),
    'confirmation settled',
  );
  assert.deepEqual(await stock(), before);
  assert.deepEqual(await downstream(), downstreamBefore);
  report.checks.push('normal two-line confirmation completed without stock mutation');
  const confirmed = (
    await owner.query(
      "SELECT order_id,order_number FROM sales.sales_order WHERE state='CONFIRMED' AND jsonb_array_length(registration->'lines')=2",
    )
  ).rows[0];
  for (let index = 0; index < 11; index++) {
    await owner.query(
      `INSERT INTO sales.sales_order(installation_id,authority_scope,order_id,customer_id,customer_name,items,binding,state,issuer,subject)
       SELECT installation_id,authority_scope,$2,customer_id,customer_name,$3::jsonb,'Synthetic UAT pagination fixture','DRAFT',issuer,subject
       FROM sales.sales_order WHERE order_id=$1`,
      [
        confirmed.order_id,
        randomUUID(),
        JSON.stringify([
          {
            id: randomUUID(),
            type: 'SHEET',
            demandedKg: '1',
            description: 'UAT pagination fixture',
            allowPartialShipment: false,
          },
        ]),
      ],
    );
  }
  await a.wait('#sales-return-orders');
  await a.click('#sales-return-orders');
  await a.wait('#sales-order-number');
  await a.value('#sales-page-size', '10', 'change');
  await a.wait('#sales-next-page');
  const firstPage = await cdp.evaluate(
    "Array.from(document.querySelectorAll('#sales-panel [data-sales-order]')).map(e=>e.dataset.salesOrder)",
  );
  assert.equal(firstPage.length, 10);
  await a.click('#sales-next-page');
  await p5aUntil(async () => {
    const next = await cdp.evaluate(
      "Array.from(document.querySelectorAll('#sales-panel [data-sales-order]')).map(e=>e.dataset.salesOrder)",
    );
    return next.length === 2 && next.every((id) => !firstPage.includes(id));
  }, 'distinct second order page');
  report.checks.push('order list paginates to distinct second page for synthetic drafts');
  await a.value('#sales-order-number', 'BAD-ORDER');
  await a.click('#sales-panel .sales-filters button[type=submit]');
  await p5aUntil(
    () => cdp.evaluate("Boolean(document.querySelector('#sales-panel .sales-error-summary'))"),
    'invalid order-number feedback',
  );
  await a.value('#sales-order-number', confirmed.order_number);
  await a.value('#sales-order-state', 'CONFIRMED', 'change');
  await a.value('#sales-order-type', 'SHEET', 'change');
  await a.click('#sales-panel .sales-filters button[type=submit]');
  await a.wait(`[data-sales-order="${confirmed.order_id}"]`);
  assert.equal(
    await cdp.evaluate("document.querySelectorAll('#sales-panel [data-sales-order]').length"),
    1,
  );
  await a.click(`[data-sales-order="${confirmed.order_id}"]`);
  await p5aUntil(
    () =>
      cdp.evaluate(
        `document.querySelector('#sales-panel').innerText.includes(${JSON.stringify(confirmed.order_number)}) && document.querySelector('#sales-panel').innerText.includes('UAT05-COIL-137')`,
      ),
    'confirmed order details and selected material',
  );
  assert.deepEqual(await stock(), before);
  assert.deepEqual(await downstream(), downstreamBefore);
  report.checks.push(
    'order-number/state/type filters and confirmed order details preserve selected material',
  );
  report.complete = true;
} finally {
  await browser?.close();
  await app.stop();
  await owner.end();
  writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
