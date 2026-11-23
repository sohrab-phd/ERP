import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { p5aUntil, p5aActions, startP5aBrowser } from './p5a-chromium.mjs';
const exec = promisify(execFile);
const zip = resolve(process.argv[2]);
const output = resolve('artifacts/tests/factory-demo');
const scratch = await mkdtemp(join(output, 'package-proof-'));
const root = join(scratch, 'NavardKaran Demo');
const profile = join(scratch, 'Profile');
await mkdir(root);
await mkdir(profile);
const evidence = { archive: zip, tests: [], cleanMachine: false };
const node = join(root, 'runtime/node/node.exe');
const script = join(root, 'tools/demo/launch.mjs');
const env = {
  ...process.env,
  LOCALAPPDATA: profile,
  TEMP: scratch,
  TMP: scratch,
  PATH: join(process.env.SystemRoot, 'System32') + ';' + process.env.SystemRoot,
};
for (const name of Object.keys(env))
  if (
    /^(?:NODE_OPTIONS|NODE_PATH|PG[A-Z_]+|DATABASE_URL|TEST_DATABASE_URL|MIGRATION_DATABASE_URL)$/iu.test(
      name,
    )
  )
    delete env[name];
const home = join(profile, 'NavardKaranDemo');
const origin = 'http://127.0.0.1:56301';
const pass = (item) => {
  evidence.tests.push(item);
  console.log(item);
};
async function run(action, flag, input, expected = 0) {
  const child = spawn(node, [script, action, ...(flag ? [flag] : [])], {
    cwd: root,
    env,
    windowsHide: true,
  });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  child.stderr.on('data', (chunk) => chunks.push(chunk));
  child.stdin.end(input);
  const code = await new Promise((accept, reject) => {
    child.once('close', accept);
    child.once('error', reject);
  });
  if (code !== expected) throw new Error(action + ' exit ' + code + '\n' + Buffer.concat(chunks));
  return Buffer.concat(chunks).toString();
}
async function config() {
  const [id] = await readdir(home);
  return JSON.parse(await readFile(join(home, id, 'install.json'), 'utf8'));
}
async function withBrowser(settings, journey) {
  const browser = await startP5aBrowser(origin, scratch);
  const { cdp } = browser;
  const a = p5aActions(cdp);
  const outside = new Set();
  cdp.on('Network.requestWillBeSent', ({ request }) => {
    if (/^https?:/u.test(request.url) && new URL(request.url).origin !== origin)
      outside.add(new URL(request.url).origin);
  });
  await cdp.call('Network.setBlockedURLs', { urls: ['https://*'] });
  const login = async (name, role) => {
    await a.wait('#username');
    await a.value('#username', name);
    await a.value('#password', settings.users[name]);
    await a.click('#login-form button');
    await a.wait('#role');
    await a.value('#role', role, 'change');
  };
  const logout = async () => {
    await a.click('#logout');
    await p5aUntil(
      () => cdp.evaluate("!document.querySelector('#login-fields').disabled"),
      'Logout did not settle',
    );
  };
  try {
    await journey({ browser, cdp, a, login, logout });
    assert.deepEqual([...outside], []);
  } finally {
    await browser.close();
  }
}
try {
  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const sha256 = digest(await readFile(zip));
  assert.equal(sha256, (await readFile(zip + '.sha256', 'utf8')).split(' ')[0]);
  await exec(join(process.env.SystemRoot, 'System32/tar.exe'), ['-xf', zip, '-C', root]);
  const manifest = JSON.parse(await readFile(join(root, 'release-manifest.json'), 'utf8'));
  evidence.sourceCommit = manifest.sourceCommit;
  evidence.sha256 = sha256;
  for (const [path, hash] of Object.entries(manifest.payload))
    assert.equal(digest(await readFile(join(root, path))), hash, path);
  pass('ZIP checksum and extracted payload manifest');
  const conflict = createServer();
  await new Promise((accept, reject) => {
    conflict.once('error', reject);
    conflict.listen(56439, '127.0.0.1', accept);
  });
  try {
    assert.match(await run('install', '56439,56301', undefined, 1), /port 56439 is unavailable/u);
  } finally {
    await new Promise((accept) => conflict.close(accept));
  }
  pass('Port collision reported before installing; same directory can retry');
  await run('install', '56439,56301');
  const settings = await config();
  await run('install');
  assert.equal((await config()).installation, settings.installation);
  pass('Installation and repeated repair action use extracted binaries and separate profile');
  await run('start', '--no-browser');
  await run('start', '--no-browser');
  assert.equal((await (await fetch(origin + '/health/ready')).json()).status, 'ready');
  const db = new Pool({
    connectionString: `postgres://demo_runtime:${settings.runtime}@127.0.0.1:56439/navard_demo`,
  });
  try {
    await withBrowser(settings, async ({ browser, cdp, a, login, logout }) => {
      evidence.browser = browser.version;
      await login('demo.purchase', 'ACT-PROC');
      await a.click('#show-register');
      await a.wait('#order-form');
      await a.click('#show-catalogues');
      await a.wait('#catalogue-form');
      await logout();
      await login('demo.shipping', 'ACT-SHIP');
      await a.click('#show-shipping');
      await a.wait('#shipping-panel');
      await p5aUntil(
        () =>
          cdp.evaluate(
            "[...document.querySelectorAll('#shipping-panel button bdi')].some(e=>e.textContent==='3350f275-8f91-47ff-ab30-835d1009fac1' && e.dir==='ltr')",
          ),
        'Dispatch customer identifier did not render on its own',
      );
      const ship = await cdp.call('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(scratch, 'dispatch.png'), Buffer.from(ship.data, 'base64'));
      await logout();
      await login('demo.warehouse', 'ACT-WH');
      await a.click('#show-receive');
      const f = (prefix) => '#receiving-panel [id^="' + prefix + '"]';
      const material = f('materialTypeOptionId-');
      await a.wait(material);
      const option = () =>
        cdp.evaluate(
          `[...document.querySelector(${JSON.stringify(material)}).options].find(e=>e.textContent==='COIL')?.value`,
        );
      await p5aUntil(option, 'Coil catalogue option missing');
      await a.value('#receive-arrivalDateJalali', '1405-08-14');
      await a.value('#receive-originNetKg', '110');
      await a.value(f('waybill-'), 'PACKAGE-W1');
      await a.value(f('receipt-'), 'PACKAGE-R1');
      await a.value(f('system-'), 'PACKAGE-COIL-01');
      await a.value(f('product-'), 'PACKAGE-COIL');
      await a.value(f('association-'), 'UNLINKED', 'change');
      await a.value(material, await option(), 'change');
      await a.value(f('widthM-'), '1.25');
      await a.value(f('thicknessMm-'), '1');
      await a.value(f('unitWeightKg-'), '110');
      await a.click(f('accept-confirmed-'));
      await a.click(f('accept-unordered-'));
      await a.click('#receiving-panel form:last-of-type button[type=submit]');
      await a.click('#confirm-receiving');
      const stock = async () =>
        (
          await db.query(
            'SELECT b.unit_id AS id,b.on_hand::text AS kg FROM inventory.balance b JOIN inventory.inbound_unit_origin i USING(installation_id,authority_scope,unit_id) WHERE i.internal_system_code=$1',
            ['PACKAGE-COIL-01'],
          )
        ).rows[0];
      await p5aUntil(stock, 'Coil receipt missing');
      await p5aUntil(
        () => cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')===null"),
        'Receipt recovery slot did not settle',
      );
      const unit = await stock();
      assert.equal(Number(unit.kg), 110);
      await a.click('#show-inventory');
      await a.wait('#inventory-filters [name="unitId"]');
      await a.value('#inventory-filters [name="unitId"]', unit.id);
      await cdp.evaluate("document.querySelector('#inventory-filters').requestSubmit()");
      await a.click('#inventory-unit-' + unit.id);
      await logout();
      const customer = '3350f275-8f91-47ff-ab30-835d1009fac1';
      await login('demo.sales', 'ACT-SALES');
      await a.wait('.sales-customers li button');
      await cdp.evaluate(
        `[...document.querySelectorAll('.sales-customers li')].find(e=>e.textContent.includes('${customer}')).querySelector('button').click()`,
      );
      await a.click('#sales-new-order');
      await a.wait('#sales-lines');
      await a.value('#sales-lines select[id$="-type"]', 'SHEET');
      await a.value('#sales-lines input[id$="-description"]', 'نمونهٔ نصب مستقل');
      await a.value('#sales-lines input[id$="-kg"]', '110');
      await a.value('#sales-lines select[id$="-partial"]', 'true');
      await cdp.evaluate(
        "[...document.querySelectorAll('#sales-panel button')].find(e=>e.textContent==='بازبینی پیش از ثبت').click()",
      );
      for (const next of ['#sales-submit-order', '#sales-new-assessment', '#sales-record-make']) {
        await a.click('#sales-confirm-action');
        await a.click(next);
      }
      await a.click('#sales-confirm-action');
      await a.click('#sales-select-assessment');
      await a.click('#sales-confirm-order');
      await a.click('#sales-confirm-action');
      const confirmed = async () =>
        (
          await db.query(
            "SELECT order_id AS id FROM sales.sales_order WHERE customer_id=$1 AND state='CONFIRMED'",
            [customer],
          )
        ).rows[0];
      await p5aUntil(confirmed, 'MAKE demand was not confirmed');
      const demand = await confirmed();
      await logout();
      await login('demo.planning', 'ACT-PLAN');
      await a.click('#show-production');
      await a.idle();
      await a.customer(customer);
      await a.demand(demand.id);
      await a.action('draft');
      await a.confirm();
      const command = async (name) =>
        (await a.log()).findLast((row) => row.input?.command === name).input;
      const orderId = (await command('DraftProductionOrder')).target.id;
      await a.value('#p5a-route-station', 'PUNCH', 'change');
      await a.action('add-route');
      await a.action('save-route');
      await a.confirm();
      const operation = (await command('PlanProductionOrder')).payload.route[0].id;
      await a.action('release-order');
      await a.confirm();
      await a.action('materials');
      await a.action('select-material', unit.id);
      await a.value('#p5a-allocation-kg', '110');
      await a.action('plan-allocation');
      await a.confirm();
      const allocation = (await command('PlanMaterialAllocation')).target.id;
      await a.action('assign', allocation);
      await a.confirm();
      await a.action('issue', allocation);
      await a.confirm();
      await logout();
      async function execution() {
        await a.click('#show-execution');
        await a.click('#p5b-customer-' + customer);
        await a.value('#p5b-station', 'PUNCH', 'change');
        await a.click('#p5b-work-' + operation);
        await p5aUntil(
          () => cdp.evaluate("document.activeElement.id==='p5b-detail'"),
          'Selected order and its readbacks did not settle',
        );
      }
      async function execute(name) {
        await a.click('#p5b-' + name);
        await a.wait('#p5b-confirm');
        await a.click('#p5b-send');
      }
      await login('demo.operator', 'ACT-OP');
      await execution();
      for (const name of [
        'StartProductionOrder',
        'StartProductionOperation',
        'RecordStationEntry',
        'DeclareStationCompletion',
      ])
        await execute(name);
      for (const group of ['inputs', 'outputs']) await a.click('#p5b-add-' + group);
      const weights = await cdp.evaluate(
        "[...document.querySelectorAll('#execution-panel input[id^=p5b-kg-]')].map(e=>e.id)",
      );
      assert.equal(weights.length, 2);
      for (const id of weights) await a.value('#' + id, '110');
      await a.value('#execution-panel input[id^=p5b-kind-]', 'SHEET');
      await a.click('#execution-panel input[id^=p5b-source-]');
      await a.click('#p5b-review-completion');
      await a.wait('#p5b-confirm');
      await cdp.evaluate(`(() => {
        const send = window.fetch.bind(window);
        window.fetch = async (path, init) => {
          const result = await send(path, init);
          if (path === '/ui-api/production-execution/v1/commands' &&
              JSON.parse(init.body).command === 'CompleteProductionOperation' && result.ok) {
            window.fetch = send;
            throw new TypeError('Synthetic lost response after acceptance');
          }
          return result;
        };
      })()`);
      await a.click('#p5b-send');
      await a.click('#recover');
      await p5aUntil(
        () => cdp.evaluate("sessionStorage.getItem('navard-p5b-execution-pending-v1')===null"),
        'Same-key execution recovery did not settle',
      );
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM kernel.audit_event WHERE command='CompleteProductionOperation' AND event_kind='AUD-CMD-REPLAYED'",
          )
        ).rows[0].n,
        1,
      );
      await execute('CompleteProductionOrder');
      const state = async () =>
        (
          await db.query('SELECT state FROM production.production_order WHERE order_id=$1', [
            orderId,
          ])
        ).rows[0]?.state;
      await p5aUntil(async () => (await state()) === 'COMPLETED', 'Production did not complete');
      await p5aUntil(
        () => cdp.evaluate("sessionStorage.getItem('navard-p5b-execution-pending-v1')===null"),
        'Completion recovery slot did not settle',
      );
      await logout();
      await login('demo.planning', 'ACT-PLAN');
      await execution();
      await execute('CloseProductionOrder');
      await p5aUntil(async () => (await state()) === 'CLOSED', 'Manager closure missing');
      const outputs = await db.query(
        `SELECT f.data->>'kg' AS kg,b.on_hand::text AS physical FROM production.source_fact f
         JOIN inventory.balance b ON b.installation_id=f.installation_id AND b.authority_scope=f.authority_scope
         AND b.unit_id=(f.data->>'unitId')::uuid WHERE f.operation_id=$1 AND f.kind='OUTPUT'`,
        [operation],
      );
      assert.equal(outputs.rowCount, 1);
      assert.equal(Number(outputs.rows[0].kg), 110);
      assert.equal(Number(outputs.rows[0].physical), 110);
      await logout();
      const principal = [
        ['demo.sales', 'ACT-SALES', '#show-sales', '#sales-panel'],
        ['demo.planning', 'ACT-PLAN', '#show-production', '#production-panel'],
        ['demo.operator', 'ACT-OP', '#show-execution', '#execution-panel'],
        ['demo.other', 'ACT-OP', '#show-execution', '#execution-panel'],
      ];
      for (const [name, role, button, panel] of principal) {
        await login(name, role);
        await a.click(button);
        await a.wait(panel);
        if (role === 'ACT-OP') {
          const visible =
            name === 'demo.operator'
              ? '3350f275-8f91-47ff-ab30-835d1009fac1'
              : '3350f275-8f91-47ff-ab30-835d1009fac2';
          const excluded =
            name === 'demo.operator'
              ? '3350f275-8f91-47ff-ab30-835d1009fac2'
              : '3350f275-8f91-47ff-ab30-835d1009fac1';
          await a.wait('#p5b-customer-' + visible);
          assert.equal(await a.visible('#p5b-customer-' + excluded), false);
        }
        await logout();
      }
    });
    pass(
      'Actual Chrome receipt through manager closure, one recovered completion, and scoped workspaces',
    );
  } finally {
    await db.end();
  }
  await run('stop');
  await run('stop');
  await assert.rejects(fetch(origin));
  await run('start', '--no-browser');
  const recon = new Pool({
    connectionString: `postgres://demo_runtime:${settings.runtime}@127.0.0.1:56439/navard_demo`,
  });
  try {
    assert.equal(
      (
        await recon.query(
          "SELECT count(*)::int AS n FROM production.production_order WHERE state='CLOSED'",
        )
      ).rows[0].n,
      1,
    );
    assert.ok((await recon.query('SELECT count(*)::int AS n FROM inventory.ledger')).rows[0].n > 1);
  } finally {
    await recon.end();
  }
  pass('Repeated start and stop, package restart preserved ledger');
  const [stateId] = await readdir(home);
  const pgData = join(home, stateId, 'data');
  await exec(
    join(root, 'runtime/postgres/bin/pg_ctl.exe'),
    ['-D', pgData, '-w', '-m', 'immediate', 'stop'],
    { cwd: root, env, windowsHide: true, timeout: 60000 },
  );
  assert.equal((await fetch(origin + '/health/ready')).status, 503);
  await run('stop');
  await run('start', '--no-browser');
  const recovered = new Pool({
    connectionString: `postgres://demo_runtime:${settings.runtime}@127.0.0.1:56439/navard_demo`,
  });
  try {
    assert.equal(
      (
        await recovered.query(
          "SELECT count(*)::int AS n FROM production.production_order WHERE state='CLOSED'",
        )
      ).rows[0].n,
      1,
    );
  } finally {
    await recovered.end();
  }
  pass('PostgreSQL immediate stop makes readiness fail; restart recovers committed production');
  await run('stop');
  await run('reset', undefined, 'wrong\n', 1);
  await run('reset', undefined, 'RESET\n');
  await run('start', '--no-browser');
  const empty = new Pool({
    connectionString: `postgres://demo_runtime:${settings.runtime}@127.0.0.1:56439/navard_demo`,
  });
  try {
    assert.equal(
      (await empty.query('SELECT count(*)::int AS n FROM inventory.ledger')).rows[0].n,
      0,
    );
    assert.equal((await empty.query('SELECT count(*)::int AS n FROM sales.customer')).rows[0].n, 2);
  } finally {
    await empty.end();
  }
  pass('Reset confirmation and deterministic synthetic starting state');
  await run('stop');
  await run('uninstall', undefined, 'wrong\n', 1);
  await run('uninstall', undefined, 'UNINSTALL\n');
  assert.deepEqual(await readdir(home), []);
  await run('install', '56439,56301');
  await run('uninstall', undefined, 'UNINSTALL\n');
  pass('Uninstall confirmation, reinstall, second uninstall');
  evidence.passed = true;
} catch (error) {
  evidence.error = error.message;
  try {
    await run('stop');
  } catch {
    /* Preserve the primary failure. */
  }
  throw error;
} finally {
  await writeFile(join(output, 'package-proof.json'), JSON.stringify(evidence, null, 2) + '\n');
}
