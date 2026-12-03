import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { p5aUntil, p5aActions, startP5aBrowser } from './p5a-chromium.mjs';
import { fillUnlinkedReceipt, receiptStock } from './receiving-browser.mjs';
const exec = promisify(execFile);
const args = process.argv.slice(2);
assert.ok(args[0] && !args[0].startsWith('--'), 'Supply the package ZIP or staged directory.');
assert.ok(
  args
    .slice(1)
    .every((arg) => arg === '--directory' || arg === '--setup-only' || /^--output=.+$/u.test(arg)),
  'Unsupported package proof option.',
);
assert.equal(args.filter((arg) => arg.startsWith('--output=')).length <= 1, true);
const directory = args.includes('--directory'),
  setupOnly = args.includes('--setup-only');
const artifact = resolve(args[0]);
const workspace = await realpath(resolve('.'));
const output = resolve(
  args.find((arg) => arg.startsWith('--output='))?.slice(9) ?? 'artifacts/tests/factory-demo',
);
const outputRelative = relative(workspace, output);
assert.ok(
  outputRelative && !isAbsolute(outputRelative) && !outputRelative.startsWith('..'),
  'Evidence must stay inside the workspace.',
);
await mkdir(output, { recursive: true });
const resolvedOutput = await realpath(output);
assert.equal(
  resolvedOutput.toLowerCase(),
  output.toLowerCase(),
  'Refuse redirected evidence directory.',
);
const scratch = await mkdtemp(join(output, 'package-proof-'));
const root = join(scratch, 'NavardKaran Demo');
const profile = join(scratch, 'Profile');
if (!directory) await mkdir(root);
await mkdir(profile);
const evidence = {
  archive: directory ? null : artifact,
  directory: directory ? artifact : null,
  stagedOnly: directory,
  setupOnly,
  tests: [],
  cleanMachine: false,
};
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
  const browser = await startP5aBrowser(origin, scratch, { attachOwnerBrowser: false });
  const { cdp } = browser;
  const a = p5aActions(cdp);
  await cdp.evaluate(
    `(()=>{const original=fetch.bind(window);window.__packageSales={inflight:0};window.fetch=async(path,init)=>{if(!String(path).startsWith('/ui-api/sales/v1/'))return original(path,init);const state=window.__packageSales;state.inflight++;let done=false;const finish=()=>{if(!done){done=true;state.inflight--;}};try{const response=await original(path,init),json=response.json.bind(response);response.json=async()=>{try{return await json();}finally{finish();}};return response;}catch(error){finish();throw error;}};})()`,
  );
  const salesIdle = () =>
    p5aUntil(
      () =>
        cdp.evaluate(
          "window.__packageSales.inflight===0&&!sessionStorage.getItem('navard-p4b-sales-pending-v1')",
        ),
      'Sales registration did not settle',
      20000,
    );
  const outside = new Set();
  cdp.on('Network.requestWillBeSent', ({ request }) => {
    if (/^https?:/u.test(request.url) && new URL(request.url).origin !== origin)
      outside.add(new URL(request.url).origin);
  });
  await cdp.call('Network.setBlockedURLs', { urls: ['https://*'] });
  const login = async (name, role) => {
    evidence.stage = 'login ' + name;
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
    await journey({ browser, cdp, a, login, logout, salesIdle });
    assert.deepEqual([...outside], []);
  } catch (error) {
    const png = await cdp.call('Page.captureScreenshot', { format: 'png' }).catch(() => undefined);
    if (png) await writeFile(join(scratch, 'failure.png'), Buffer.from(png.data, 'base64'));
    throw error;
  } finally {
    await browser.close();
  }
}
try {
  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
  async function files(path, prefix = '') {
    const list = [];
    for (const entry of await readdir(path, { withFileTypes: true })) {
      assert.ok(!entry.isSymbolicLink(), 'Package links are not admitted.');
      const name = prefix + entry.name;
      if (entry.isDirectory()) list.push(...(await files(join(path, entry.name), name + '/')));
      else {
        assert.ok(entry.isFile(), 'Unexpected package entry.');
        list.push(name);
      }
    }
    return list.sort();
  }
  if (directory) {
    await files(artifact);
    await cp(artifact, root, { recursive: true, errorOnExist: true, force: false });
  } else {
    const sha256 = digest(await readFile(artifact));
    assert.equal(sha256, (await readFile(artifact + '.sha256', 'utf8')).split(' ')[0]);
    const { stdout } = await exec(join(process.env.SystemRoot, 'System32/tar.exe'), [
      '-tf',
      artifact,
    ]);
    const members = stdout.trim().split(/\r?\n/u);
    assert.equal(
      new Set(members).size,
      members.length,
      'Duplicate archive paths are not admitted.',
    );
    assert.ok(
      members.every((name) => !/(^[\\/]|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$))/u.test(name)),
      'Unsafe archive path.',
    );
    await exec(join(process.env.SystemRoot, 'System32/tar.exe'), ['-xf', artifact, '-C', root]);
    evidence.sha256 = sha256;
  }
  const manifest = JSON.parse(await readFile(join(root, 'release-manifest.json'), 'utf8'));
  evidence.sourceCommit = manifest.sourceCommit;
  evidence.candidateBase = manifest.candidateBase;
  if (directory)
    assert.equal(manifest.stagedOnly, true, 'Directory proof requires a stage-only manifest.');
  for (const path of Object.keys(manifest.payload))
    assert.ok(!/(^[\\/]|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$))/u.test(path), 'Unsafe manifest path.');
  assert.deepEqual(
    await files(root),
    [...Object.keys(manifest.payload), 'release-manifest.json'].sort(),
    'Extracted payload contains missing or unlisted files.',
  );
  for (const [path, hash] of Object.entries(manifest.payload))
    assert.equal(digest(await readFile(join(root, path))), hash, path);
  pass(
    directory
      ? 'Unpublished staged directory and every copied payload hash verified'
      : 'ZIP checksum and exact extracted payload manifest',
  );
  if (directory)
    for (const name of ['pg_dump', 'pg_restore']) {
      const { stdout } = await exec(
        join(root, 'runtime/postgres/bin', name + '.exe'),
        ['--version'],
        { env, windowsHide: true },
      );
      assert.equal(stdout.trim(), `${name} (PostgreSQL) 18.6`);
    }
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
  let db = new Pool({
    connectionString: `postgres://demo_runtime:${settings.runtime}@127.0.0.1:56439/navard_demo`,
  });
  try {
    const currentRoles = !!manifest.payload['apps/backend/dist/src/operator/administration.js'];
    evidence.currentRoleSetup = currentRoles;
    if (currentRoles) {
      const roles = (
        await db.query(`SELECT a.username,g.actor_role AS role,g.customer_scope AS scope
        FROM identity.account a JOIN identity.role_grant g USING(installation_id,account_id)
        WHERE a.username IN ('demo.access','demo.finance','demo.invoice','demo.sales')
        ORDER BY a.username,g.actor_role,g.customer_scope`)
      ).rows;
      assert.deepEqual(roles, [
        { username: 'demo.access', role: 'ACT-SEC', scope: '' },
        { username: 'demo.finance', role: 'ACT-FIN', scope: '' },
        { username: 'demo.invoice', role: 'ACT-SALES', scope: '' },
        {
          username: 'demo.sales',
          role: 'ACT-SALES',
          scope: '3350f275-8f91-47ff-ab30-835d1009fac1',
        },
      ]);
      assert.deepEqual(
        (
          await db.query(`SELECT a.username,s.station_key AS station
        FROM identity.account a JOIN identity.operator_station_grant s USING(installation_id,account_id)
        ORDER BY a.username,s.station_key`)
        ).rows,
        [
          { username: 'demo.angle', station: 'ANGLE_SHEAR' },
          { username: 'demo.guillotine', station: 'GUILLOTINE_1M' },
          { username: 'demo.punch', station: 'PUNCH' },
        ],
      );
      pass(
        'Fresh portable setup includes exact synthetic SEC/FIN/organization SALES and personal station grants; customer Sales remains scoped',
      );
    }
    assert.ok(
      setupOnly || currentRoles,
      'Use --setup-only for historical archives; full rehearsal requires current role-specific payload.',
    );
    const accountIdentities = (
      await db.query('SELECT username,account_id,person_id FROM identity.account ORDER BY username')
    ).rows;
    await db.end();
    await run('stop');
    await run('install');
    await run('start', '--no-browser');
    db = new Pool({
      connectionString: `postgres://demo_runtime:${settings.runtime}@127.0.0.1:56439/navard_demo`,
    });
    assert.deepEqual(
      (
        await db.query(
          'SELECT username,account_id,person_id FROM identity.account ORDER BY username',
        )
      ).rows,
      accountIdentities,
    );
    assert.equal(
      (await config()).users['demo.purchase'] === settings.users['demo.purchase'],
      true,
      'Repeated installation changed synthetic credentials.',
    );
    pass(
      'Repeated installation/start preserves personal account identity and generated credentials',
    );
    if (!setupOnly)
      await withBrowser(settings, async ({ browser, cdp, a, login, logout, salesIdle }) => {
        evidence.browser = browser.version;
        for (const [name, role, selector] of [
          ['demo.access', 'ACT-SEC', '#admin-create'],
          ['demo.finance', 'ACT-FIN', '#invoice-evidence-lookup'],
          ['demo.invoice', 'ACT-SALES', '#show-invoice-evidence'],
        ]) {
          await login(name, role);
          await a.wait(selector);
          if (role === 'ACT-FIN') assert.equal(await a.visible('#invoice-evidence-create'), false);
          await logout();
        }
        pass(
          'Staged Administration, Finance read-only and organization Sales evidence navigation uses personal logins',
        );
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
        await fillUnlinkedReceipt(a, cdp, {
          code: 'PACKAGE-COIL-01',
          product: 'PACKAGE-PROD-01',
          waybill: 'PACKAGE-W1',
          receipt: 'PACKAGE-R1',
          calendar: async () => {
            const shot = await cdp.call('Page.captureScreenshot', { format: 'png' });
            await writeFile(
              join(scratch, 'receiving-calendar.png'),
              Buffer.from(shot.data, 'base64'),
            );
          },
        });
        pass(
          'Extracted Goods Receipt uses a local Persian font, Jalali day selection and precise acknowledgment validation',
        );
        await a.click('#confirm-receiving');
        const stock = () => receiptStock(db, 'PACKAGE-COIL-01');
        await p5aUntil(stock, 'Coil receipt missing');
        await p5aUntil(
          () => cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')===null"),
          'Receipt recovery slot did not settle',
        );
        const unit = await stock();
        assert.deepEqual(
          { kg: unit.kg, available: unit.available, effects: unit.effects, posted: unit.posted },
          { kg: '110', available: '110', effects: 1, posted: '110' },
        );
        await a.click('#show-inventory');
        await a.wait('#inventory-filters [name="unitId"]');
        await a.value('#inventory-filters [name="unitId"]', unit.id);
        await cdp.evaluate("document.querySelector('#inventory-filters').requestSubmit()");
        await a.click('#inventory-unit-' + unit.id);
        await logout();
        const customer = '3350f275-8f91-47ff-ab30-835d1009fac1';
        await login('demo.sales', 'ACT-SALES');
        await a.wait('.sales-customers li button');
        assert.equal(
          await cdp.evaluate(
            "[...document.querySelectorAll('.sales-customers li button')].filter(e=>e.getClientRects().length).length",
          ),
          1,
          'Customer-scoped Sales must expose exactly its authorized customer',
        );
        await a.click('.sales-customers li button');
        evidence.stage = 'current Sales registration';
        await a.click('#sales-new-order');
        await a.wait('.sales-registration-form input[id$="-type"]');
        await salesIdle();
        const line = (name) => '.sales-registration-form [id$="-' + name + '"]';
        for (const [name, value] of Object.entries({
          type: 'SHEET',
          pieces: '10',
          thickness: '1',
          width: '500',
          length: '1000',
          grade: 'ST37',
          description: 'نمونهٔ مصنوعی نصب: ثبت سفارش ورق و وزن واقعی تولید.',
        }))
          await a.value(line(name), value);
        await cdp.evaluate(
          `document.querySelector(${JSON.stringify(line('partial'))}).closest('details').open=true`,
        );
        await a.value(line('partial'), 'false', 'change');
        await a.click('#sales-to-materials');
        await salesIdle();
        await a.wait('#sales-material-item');
        await a.value('#sales-supply-method', 'MAKE', 'change');
        await a.value('#sales-material-code', 'PACKAGE-COIL-01');
        await a.click('#sales-material-find');
        await a.wait('[data-make-unit="' + unit.id + '"]');
        await a.click('[data-make-unit="' + unit.id + '"]');
        await a.click('#sales-to-review');
        await salesIdle();
        await a.click('#sales-approve-order');
        await p5aUntil(
          () =>
            cdp.evaluate(
              "document.querySelector('#sales-panel h2')?.textContent==='سفارش با موفقیت ثبت شد'",
            ),
          'Sales registration was not finalized',
        );
        await salesIdle();
        const confirmed = async () =>
          (
            await db.query(
              "SELECT order_id AS id,items FROM sales.sales_order WHERE customer_id=$1 AND state='CONFIRMED'",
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
        evidence.stage = 'planning material review';
        if (await a.visible('#p5a-material-basis-kg')) {
          await a.value('#p5a-material-basis-kg', '110');
          await a.value(
            '#p5a-material-basis-note',
            'وزن مصنوعی تمرین نصب: ۱۱۰ کیلوگرم، بدون محاسبهٔ خودکار.',
          );
        }
        await a.action('review-inventory');
        await a.action('review-select-material', unit.id);
        await a.value('#p5a-review-allocation-kg-' + demand.items[0].id + '-' + unit.id, '110');
        await a.commit('draft', demand.items[0].id);
        const command = async (name) =>
          (await a.log()).findLast((row) => row.input?.command === name).input;
        const orderId = (await command('DraftProductionOrder')).target.id;
        await a.value('#p5a-route-station', 'PUNCH', 'change');
        await a.action('add-route');
        await a.commit('save-route');
        const operation = (await command('PlanProductionOrder')).payload.route[0].id;
        evidence.stage = 'author station instruction';
        if (!(await a.visible('#p5a-instruction-description-' + operation)))
          await a.action('stage-route');
        const instructionField = (name) => '#p5a-instruction-' + name + '-' + operation;
        await cdp.evaluate(
          `(()=>{const e=document.querySelector(${JSON.stringify(instructionField('description'))});if(!e)throw Error('Missing station instruction');const d=e.closest('details');if(d)d.open=true;})()`,
        );
        await a.value(
          instructionField('description'),
          'تمرین مصنوعی نصب: خروجی ورق طبق سند سفارش و ثبت وزن واقعی.',
        );
        await a.value(instructionField('mode'), 'TRANSFORM', 'change');
        await a.value(instructionField('source'), 'ISSUED', 'change');
        await a.value(instructionField('input-choice'), 'SELECTED', 'change');
        await a.click('#p5a-instruction-unit-' + operation + '-' + unit.id);
        await a.value(instructionField('max'), '110');
        await a.value(instructionField('kind'), 'SHEET', 'change');
        await a.value(instructionField('output'), 'ورق نمونهٔ مصنوعی نصب');
        await a.value(instructionField('pieces'), '10');
        await a.click('#p5a-instruction-save-' + operation);
        await p5aUntil(
          async () =>
            (
              await db.query(
                'SELECT count(*)::int AS n FROM production.station_instruction WHERE operation_id=$1',
                [operation],
              )
            ).rows[0].n === 1,
          'Instruction was not saved',
        );
        if (!(await a.visible('[data-action=p5a-release-order]'))) await a.action('stage-release');
        await a.commit('release-order');
        const allocations = (
          await db.query(
            'SELECT allocation_id AS id FROM production.allocation WHERE order_id=$1',
            [orderId],
          )
        ).rows;
        assert.equal(allocations.length, 1);
        await a.commit('issue', allocations[0].id);
        await logout();
        async function execution(category = 'ready') {
          await a.click('#show-execution');
          if (await a.visible('#p5b-customer-' + customer))
            await a.click('#p5b-customer-' + customer);
          await a.click('#p5b-tab-' + category);
          await a.click('#p5b-work-' + operation);
          await p5aUntil(
            () => cdp.evaluate("document.activeElement.id==='p5b-detail'"),
            'Selected order and its readbacks did not settle',
          );
        }
        await login('demo.angle', 'ACT-OP');
        await a.click('#show-execution');
        if (await a.visible('#p5b-customer-' + customer))
          await a.click('#p5b-customer-' + customer);
        await a.click('#p5b-tab-ready');
        await a.idle();
        assert.equal(
          await a.visible('#p5b-work-' + operation),
          false,
          'ANGLE account must not see the ready PUNCH task',
        );
        await logout();
        await login('demo.punch', 'ACT-OP');
        await execution();
        evidence.stage = 'personal PUNCH execution';
        await a.click('#p5b-begin');
        await a.click('#p5b-result');
        await a.value('[id^="p5b-actual-input-"]', '110');
        await a.value('#p5b-actual-output', '110');
        await a.value('#p5b-actual-pieces', '10');
        await a.click('#p5b-review-result');
        await a.wait('#p5b-confirm');
        await cdp.evaluate(`(() => {
        const send = window.fetch.bind(window);
        window.__packageInstructionReplyLost = false;
        window.fetch = async (path, init) => {
          const result = await send(path, init);
          if (path === '/ui-api/production-execution/v1/commands' &&
              JSON.parse(init.body).command === 'ConfirmStationInstruction' && result.status===200) {
            const value=await result.clone().json();
            if(value.status==='completed'&&value.result?.outcome==='accepted') {
              window.fetch = send;
              window.__packageInstructionReplyLost = true;
              throw new TypeError('Synthetic lost response after actual accepted completion');
            }
          }
          return result;
        };
      })()`);
        await a.click('#p5b-confirm');
        await p5aUntil(
          () => cdp.evaluate('window.__packageInstructionReplyLost===true'),
          'The controlled loss did not reach actual accepted station completion',
        );
        await a.click('#recover');
        await p5aUntil(
          () => cdp.evaluate("sessionStorage.getItem('navard-p5b-execution-pending-v1')===null"),
          'Same-key execution recovery did not settle',
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int AS n FROM kernel.audit_event WHERE command='ConfirmStationInstruction' AND event_kind='AUD-CMD-REPLAYED'",
            )
          ).rows[0].n,
          1,
        );
        await logout();
        await login('demo.planning', 'ACT-PLAN');
        await execution('done');
        evidence.stage = 'manager completion and closure';
        await a.click('#p5b-complete-order');
        await a.click('#p5b-confirm');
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
        await a.click('#p5b-close');
        await a.click('#p5b-confirm');
        await p5aUntil(async () => (await state()) === 'CLOSED', 'Manager closure missing');
        const outputs = await db.query(
          `SELECT f.data->>'kg' AS kg,b.on_hand::text AS physical FROM production.source_fact f
         JOIN inventory.balance b ON b.installation_id=f.installation_id AND b.authority_scope=f.authority_scope
         AND b.unit_id=(f.data->>'unitId')::uuid WHERE f.operation_id=$1 AND f.kind='OUTPUT'`,
          [operation],
        );
        assert.equal(outputs.rowCount, 1);
        assert.equal(outputs.rows[0].kg, '110');
        assert.equal(outputs.rows[0].physical, '110');
        await logout();
        const principal = [
          ['demo.sales', 'ACT-SALES', '#show-sales', '#sales-panel'],
          ['demo.planning', 'ACT-PLAN', '#show-production', '#production-panel'],
          ['demo.punch', 'ACT-OP', '#show-execution', '#execution-panel'],
          ['demo.angle', 'ACT-OP', '#show-execution', '#execution-panel'],
          ['demo.other', 'ACT-SALES', '#show-sales', '#sales-panel'],
        ];
        for (const [name, role, button, panel] of principal) {
          await login(name, role);
          await a.click(button);
          await a.wait(panel);
          if (role === 'ACT-OP') {
            await a.click('#p5b-tab-done');
            await a.idle();
            // Closed-order history belongs to Planning; personal OP queues omit it.
            assert.equal(await a.visible('#p5b-work-' + operation), false);
          }
          if (name === 'demo.other') {
            // The panel shell is visible before its asynchronous roster arrives.
            await a.wait('.sales-customers li strong');
            await salesIdle();
            const names = await cdp.evaluate(
              "[...document.querySelectorAll('.sales-customers li strong')].filter(e=>e.getClientRects().length).map(e=>e.textContent)",
            );
            assert.deepEqual(
              names,
              ['مشتری نمونه بهار'],
              'The other Sales account must see only its own seeded customer',
            );
          }
          await logout();
        }
      });
    if (!setupOnly)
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
      setupOnly ? 0 : 1,
    );
    const ledger = (await recon.query('SELECT count(*)::int AS n FROM inventory.ledger')).rows[0].n;
    assert.ok(setupOnly ? ledger === 0 : ledger > 1);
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
      setupOnly ? 0 : 1,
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
  const receipt = join(scratch, 'package-proof.json');
  await writeFile(receipt, JSON.stringify(evidence, null, 2) + '\n');
  console.log('Evidence:', receipt);
}
