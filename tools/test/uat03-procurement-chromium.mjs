import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Pool } from 'pg';
import { application, demoUsernames, provision } from '../demo/database.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
assert.equal(process.env.UAT_DEMO_DISPOSABLE, 'yes');
const data = process.env.UAT_DEMO_DATA;
const dbPort = Number(process.env.UAT_DEMO_DB_PORT);
const httpPort = Number(process.env.UAT_DEMO_HTTP_PORT);
assert.ok(data && dbPort && httpPort && dbPort !== httpPort);
assert.equal(resolve(dirname(data)).toLowerCase(), resolve(tmpdir()).toLowerCase());
assert.match(basename(data), /^navard-uat03-ui-[a-f0-9]{32}$/u);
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
const output = resolve('artifacts/tests/uat-03-ui');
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
  const ledgerBefore = (await owner.query('SELECT count(*)::int AS n FROM inventory.ledger'))
    .rows[0].n;
  browser = await startP5aBrowser(`http://127.0.0.1:${httpPort}`, output, {
    attachOwnerBrowser: false,
  });
  report.browser = browser.version;
  const { cdp } = browser,
    a = p5aActions(cdp);
  const login = async (name) => {
    await a.wait('#username');
    await a.value('#username', name);
    await a.value('#password', config.users[name]);
    await a.click('#login-form button');
    await a.wait('#role');
  };
  await login('demo.purchase');
  assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
  await a.wait('#show-register');
  await a.click('#show-register');
  assert.equal(
    await cdp.evaluate("document.querySelector('#order-reference').checkValidity()"),
    false,
  );
  await a.value('#order-reference', 'UAT03-PO-001');
  await a.value('#order-date', '1403-12-30');
  await a.value('#lines [name=widthM]', '1.25');
  await a.value('#lines [name=thicknessMm]', '2.3');
  await a.value('#lines [name=unitWeightKg]', '0');
  assert.equal(
    await cdp.evaluate("document.querySelector('#lines [name=unitWeightKg]').checkValidity()"),
    false,
  );
  await a.value('#lines [name=unitWeightKg]', '125');
  await a.value('#lines [name=orderedUnitCount]', '2');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "[...document.querySelector('#lines [name=materialTypeOptionId]').options].some(o=>o.textContent==='COIL')",
      ),
    'seed material',
  );
  const mat = await cdp.evaluate(
    "[...document.querySelector('#lines [name=materialTypeOptionId]').options].find(o=>o.textContent==='COIL').value",
  );
  await a.value('#lines [name=materialTypeOptionId]', mat, 'change');
  await a.click('#add-line');
  await a.value('#lines > fieldset:last-child [name=materialTypeOptionId]', mat, 'change');
  await a.value('#lines > fieldset:last-child [name=widthM]', '1.50');
  await a.value('#lines > fieldset:last-child [name=thicknessMm]', '3.2');
  await a.value('#lines > fieldset:last-child [name=unitWeightKg]', '250');
  await a.value('#lines > fieldset:last-child [name=orderedUnitCount]', '1');
  await a.click('#register');
  await a.wait('#confirm-order');
  await a.click('#confirm-order');
  await p5aUntil(
    async () =>
      (
        await owner.query(
          "SELECT 1 FROM procurement.operational_purchase_order WHERE order_reference='UAT03-PO-001'",
        )
      ).rowCount === 1,
    'operational PO persisted',
  );
  await p5aUntil(
    () => cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1') === null"),
    'order recovery resolved',
  );
  assert.equal(
    (
      await owner.query(
        "SELECT line_count FROM procurement.operational_purchase_order WHERE order_reference='UAT03-PO-001'",
      )
    ).rows[0].line_count,
    2,
  );
  await a.wait('#show-lookup');
  await a.click('#show-lookup');
  await a.value('#lookup-value', 'UAT03-PO-001');
  await a.click('#lookup-form button[type=submit]');
  await p5aUntil(
    () =>
      cdp.evaluate("document.querySelector('#order-result').textContent.includes('UAT03-PO-001')"),
    'PO reference lookup',
  );
  report.checks.push(
    'Seeded demo.purchase creates and retrieves a two-line PO; required and zero-weight validation',
  );
  await a.click('#show-purchase-evidence');
  await a.value('#purchase-evidence-document', 'UAT03-DOC-001');
  await a.value('#purchase-evidence-supplier', 'UAT synthetic supplier');
  await a.value('#purchase-evidence-date', '2026-02-30');
  await a.value('#purchase-evidence-material', 'UAT synthetic steel');
  await a.click('#purchase-evidence-create');
  assert.equal(await cdp.evaluate("!!document.querySelector('#purchase-evidence-confirm')"), false);
  await a.value('#purchase-evidence-date', '2026-02-28');
  await a.click('#purchase-evidence-create');
  await a.click('#purchase-evidence-confirm');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#purchase-evidence-status').textContent.includes('سند قطعی')",
      ),
    'purchase evidence readback',
  );
  const purchaseId = await cdp.evaluate("document.querySelector('#purchase-evidence-id').value");
  assert.match(purchaseId, /^[0-9a-f-]{36}$/u);
  await a.value('#purchase-evidence-proforma', 'UAT03-PROFORMA-001');
  await a.value('#purchase-evidence-sent-date', '2026-02-27');
  await a.click('#purchase-evidence-proforma-create');
  await a.click('#purchase-evidence-confirm');
  await p5aUntil(
    () =>
      cdp.evaluate(
        "document.querySelector('#purchase-evidence-result').textContent.includes('UAT03-PROFORMA-001')",
      ),
    'linked proforma readback',
  );
  await a.click('#purchase-evidence-related');
  await p5aUntil(
    () =>
      cdp.evaluate(
        `document.querySelector('#purchase-evidence-id').value===${JSON.stringify(purchaseId)}`,
      ),
    'linked purchase lookup',
  );
  report.checks.push(
    'Purchase and sent-proforma confirmation, invalid date rejection and linked readback',
  );
  await a.click('#logout');
  await login('demo.warehouse');
  await a.wait('#show-lookup');
  await a.click('#show-lookup');
  await a.value('#lookup-value', 'UAT03-PO-001');
  await a.click('#lookup-form button[type=submit]');
  await p5aUntil(
    () =>
      cdp.evaluate("document.querySelector('#order-result').textContent.includes('UAT03-PO-001')"),
    'warehouse lookup',
  );
  assert.equal(
    (await owner.query('SELECT count(*)::int AS n FROM inventory.ledger')).rows[0].n,
    ledgerBefore,
  );
  report.checks.push('Warehouse sees same original PO by reference; ledger remains unchanged');
  report.complete = true;
} finally {
  await browser?.close();
  await app.stop();
  await owner.end();
  writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
