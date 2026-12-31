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
const output = resolve('artifacts/tests/uat17-mixed-sales');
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
  await a.wait('#sales-panel .sales-customers li button');
  await a.click('#sales-panel .sales-customers li button');
  await a.wait('#sales-new-legacy-order');
  await cdp.evaluate(
    "document.querySelector('#sales-new-legacy-order').closest('details').open = true",
  );
  await a.click('#sales-new-legacy-order');
  await a.wait('#sales-lines fieldset');
  const ids = () =>
    cdp.evaluate(
      'Array.from(document.querySelectorAll(\'#sales-lines select[id$="-type"]\')).map(e=>e.id.slice(11,-5))',
    );
  const first = (await ids())[0];
  async function line(id, type, kg) {
    await a.value(`#sales-line-${id}-type`, type);
    await a.value(`#sales-line-${id}-description`, 'Synthetic mixed demand');
    await a.value(`#sales-line-${id}-kg`, kg);
    await a.value(`#sales-line-${id}-partial`, 'false');
  }
  await line(first, 'SHEET', '50');
  await cdp.evaluate(
    "Array.from(document.querySelectorAll('#sales-panel button')).find(e=>e.textContent==='افزودن قلم').click()",
  );
  const second = (await ids()).find((id) => id !== first);
  assert.ok(second);
  await line(second, 'COIL', '100');
  await a.click('#sales-panel form button[type=submit]');
  await a.wait('#sales-confirm-action');
  await a.click('#sales-confirm-action');
  await a.wait('#sales-new-assessment');
  await a.click('#sales-new-assessment');
  await a.wait('#sales-confirm-action');
  await a.click('#sales-confirm-action');
  await a.wait('#sales-mixed-method-0');
  await a.value('#sales-mixed-method-0', 'MAKE', 'change');
  await a.value('#sales-mixed-method-1', 'STOCK', 'change');
  await a.value('#sales-stock-item', second, 'change');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "Array.from(document.querySelectorAll('#sales-stock-picker button')).some(e=>e.textContent==='انتخاب برای این قلم')",
      ),
    'stock candidate',
  );
  await cdp.evaluate(
    "Array.from(document.querySelectorAll('#sales-stock-picker button')).find(e=>e.textContent==='انتخاب برای این قلم').click()",
  );
  await a.click('#sales-record-mixed');
  await a.wait('#sales-confirm-action');
  const preview = await cdp.evaluate("document.querySelector('#sales-panel').innerText");
  assert.match(preview, /ساخت در تولید/u);
  assert.match(preview, /تأمین از موجودی/u);
  await a.click('#sales-confirm-action');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#sales-panel').innerText.includes('تأمین ترکیبی به تفکیک قلم')",
      ),
    'recorded mixed assessment',
  );
  assert.deepEqual(await stock(), before);
  assert.deepEqual(await downstream(), downstreamBefore);
  report.checks.push(
    'Weighted two-line order assessed in Chromium: explicit MAKE and STOCK, review, recording, and unchanged stock and production',
  );
  report.complete = true;
} finally {
  await browser?.close();
  await app.stop();
  await owner.end();
  writeFileSync(join(output, 'mixed-chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
