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
assert.match(basename(data), /^navard-uat04-ui-[a-f0-9]{32}$/u);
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
const output = resolve('artifacts/tests/uat-04-ui');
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
      waybills: [{ waybillId: waybill, reference: 'UAT04-WB' }],
      warehouseReceipts: [{ receiptId: receipt, reference: 'UAT04-WR' }],
      units: [
        {
          receivedUnitId: received,
          waybillId: waybill,
          receiptId: receipt,
          internalSystemCode: 'UAT04-COIL-137',
          productNumber: 'UAT04-PROD',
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
    "SELECT unit_id FROM inventory.inbound_unit_origin WHERE internal_system_code='UAT04-COIL-137'",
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
  assert.equal(before[0].kg, '137');
  browser = await startP5aBrowser(`http://127.0.0.1:${httpPort}`, output, {
    attachOwnerBrowser: false,
  });
  report.browser = browser.version;
  const { cdp } = browser,
    a = p5aActions(cdp);
  await a.wait('#username');
  await a.value('#username', 'demo.warehouse');
  await a.value('#password', config.users['demo.warehouse']);
  await a.click('#login-form button');
  await a.wait('#show-inventory');
  await a.click('#show-inventory');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false'",
      ),
    'inventory loaded',
  );
  assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-result')?.textContent.includes('UAT04-COIL-137')",
      ),
    'fixture visible',
  );
  await a.value('#inventory-filter-internalCode', 'UAT04-COIL-137');
  await a.click('#inventory-search');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false' && document.querySelectorAll('.inventory-table tbody tr').length===1",
      ),
    'exact search',
  );
  assert.ok(
    await cdp.evaluate(
      "document.querySelector('.inventory-table tbody tr').textContent.includes('137')",
    ),
  );
  await a.click('#inventory-unit-' + unitId);
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false' && document.querySelector('#inventory-open-lot') !== null && document.querySelector('#inventory-result')?.textContent.includes('منشأ و وزن اولیه')",
      ),
    'unit detail',
  );
  const details = await cdp.evaluate(
    "Object.fromEntries([...document.querySelectorAll('#inventory-result dt')].map(e=>[e.textContent,e.nextElementSibling?.textContent]))",
  );
  assert.equal(details['شناسه واحد دریافت'], received);
  assert.equal(details['منشأ'], 'دریافت انبار');
  assert.equal(details['وزن اولیه منبع (کیلوگرم)'], '۱۳۷');
  assert.ok(details['مبنای وزن اولیه'].includes('W1'));
  report.checks.push('seeded demo.warehouse exact code search and source-backed unit detail');
  await a.click('#inventory-back');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false'",
      ),
    'list return',
  );
  await a.value('#inventory-filter-kind', 'COIL');
  await a.value('#inventory-filter-state', 'AVAILABLE', 'change');
  await a.click('#inventory-search');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false' && document.querySelectorAll('.inventory-table tbody tr').length===1",
      ),
    'type and state filters',
  );
  await a.value('#inventory-filter-kind', 'SHEET');
  await a.click('#inventory-search');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-result')?.textContent.includes('مورد قابل مشاهده‌ای')",
      ),
    'mismatched type returns no stock',
  );
  await a.value('#inventory-filter-kind', 'COIL');
  await a.value('#inventory-filter-internalCode', 'UAT04-NOT-FOUND');
  await a.click('#inventory-search');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-result')?.textContent.includes('مورد قابل مشاهده‌ای')",
      ),
    'empty result',
  );
  await a.value('#inventory-filter-internalCode', 'UAT04-COIL-137');
  await a.click('#inventory-search');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false' && document.querySelectorAll('.inventory-table tbody tr').length===1",
      ),
    'filtered result restored',
  );
  await cdp.evaluate(
    "document.querySelector('#inventory-filter-unitId').closest('details').open=true",
  );
  await a.value('#inventory-filter-unitId', 'bad-uuid');
  await a.click('#inventory-search');
  assert.equal(
    await cdp.evaluate(
      "document.querySelector('#inventory-filter-unitId').getAttribute('aria-invalid')",
    ),
    'true',
  );
  await a.value('#inventory-filter-unitId', '');
  await cdp.evaluate(
    `(()=>{const original=window.fetch;let fail=true;window.fetch=(path,init)=>{if(fail&&String(path).endsWith('/inventory/v1/units/query')){fail=false;return Promise.resolve(new Response('{}',{status:503,headers:{'content-type':'application/json'}}));}return original(path,init);};window.__uatRestore=()=>{window.fetch=original;};})()`,
  );
  await a.click('#inventory-refresh');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-status')?.classList.contains('inventory-error')",
      ),
    'unavailable feedback',
  );
  await cdp.evaluate('window.__uatRestore()');
  await a.click('#inventory-retry');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false' && document.querySelector('#inventory-result')?.textContent.includes('UAT04-COIL-137')",
      ),
    'retry recovery',
  );
  assert.deepEqual(await stock(), before);
  report.checks.push(
    'type/state filters, empty results, invalid identifier, controlled failure/retry, unchanged stock and RTL',
  );
  report.complete = true;
} finally {
  await browser?.close();
  await app.stop();
  await owner.end();
  writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
