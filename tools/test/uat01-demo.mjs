import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { basename, dirname, join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Pool } from 'pg';
import { application, demoUsernames, provision } from '../demo/database.mjs';

// Run only with the disposable cluster created by the UAT harness.
assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
assert.equal(process.env.UAT_DEMO_DISPOSABLE, 'yes');
const data = process.env.UAT_DEMO_DATA;
const bin = process.env.UAT_DEMO_PG_BIN;
const dbPort = Number(process.env.UAT_DEMO_DB_PORT);
const httpPort = Number(process.env.UAT_DEMO_HTTP_PORT);
assert.ok(data && bin && dbPort && httpPort && dbPort !== httpPort);
assert.equal(resolve(dirname(data)).toLowerCase(), resolve(tmpdir()).toLowerCase());
assert.match(basename(data), /^navard-uat01-demo-[a-f0-9]{32}$/u);
assert.match(process.env.UAT_DEMO_MARKER ?? '', /^[a-f0-9]{32}$/u);
assert.equal(
  await readFile(join(data, 'uat-disposable-marker'), 'utf8'),
  process.env.UAT_DEMO_MARKER,
);
assert.equal(
  (await readFile(join(data, 'postmaster.pid'), 'utf8')).split(/\r?\n/u)[0],
  process.env.UAT_DEMO_PID,
);
const secret = () => randomBytes(32).toString('hex');
const config = {
  installation: randomUUID(),
  dbPort,
  httpPort,
  admin: secret(),
  owner: secret(),
  runtime: secret(),
  browser: randomBytes(32).toString('base64url'),
  users: Object.fromEntries(demoUsernames.map((name) => [name, secret()])),
};
const newPassword = secret();
const origin = `http://127.0.0.1:${httpPort}`;
let token;
async function post(route, body, expected) {
  const response = await fetch(origin + route, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, expected, `${route} returned unexpected status`);
  return response.json();
}
async function login(username, password, expected = 200) {
  token = undefined;
  const result = await post('/identity/login', { username, password }, expected);
  if (expected === 200) token = result.token;
}
async function account(username) {
  return (await post('/identity/account-query', { username }, 200)).account;
}
let app;
async function startApp() {
  app = application(config);
  await app.start();
}
async function stopApp() {
  if (app) await app.stop();
  app = undefined;
}
const exec = promisify(execFile);
let restarted;
try {
  const guard = new Pool({
    host: '127.0.0.1',
    port: dbPort,
    user: 'demo_admin',
    database: 'postgres',
    max: 1,
  });
  try {
    const identity = await guard.query(
      "SELECT current_setting('data_directory') AS data, current_setting('server_version_num') AS version, current_user AS role, host(inet_server_addr()) AS host, inet_server_port() AS port",
    );
    assert.equal(resolve(identity.rows[0].data).toLowerCase(), resolve(data).toLowerCase());
    assert.equal(identity.rows[0].version, '180006');
    assert.equal(identity.rows[0].role, 'demo_admin');
    assert.equal(identity.rows[0].host, '127.0.0.1');
    assert.equal(identity.rows[0].port, dbPort);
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
  await startApp();
  await login('demo.access', config.users['demo.access']);
  const initialAdmin = await account('demo.access');
  assert.ok(initialAdmin.grants.some((g) => g.actorRole === 'ACT-SEC' && !g.customerScope));
  const personId = randomUUID();
  const created = await post(
    '/identity/accounts',
    { username: 'uat.demo.person', personId, password: secret() },
    201,
  );
  await post(
    '/identity/grants',
    { accountId: created.accountId, actorRole: 'ACT-WH', enabled: true },
    200,
  );
  const finance = await account('demo.finance');
  await post(
    '/identity/grants',
    { accountId: finance.accountId, actorRole: 'ACT-FIN', enabled: false },
    200,
  );
  const warehouse = await account('demo.warehouse');
  await post('/identity/disable', { accountId: warehouse.accountId }, 200);
  await post('/identity/revoke', { accountId: created.accountId }, 200);
  await post('/identity/disable', { accountId: initialAdmin.accountId }, 409);
  await post(
    '/identity/password',
    { currentPassword: config.users['demo.access'], newPassword },
    200,
  );
  await login('demo.access', newPassword);
  assert.equal((await account('uat.demo.person')).personId, personId);
  const purchase = await account('demo.purchase');
  const changedPurchasePassword = secret();
  await login('demo.purchase', config.users['demo.purchase']);
  await post(
    '/identity/password',
    { currentPassword: config.users['demo.purchase'], newPassword: changedPurchasePassword },
    200,
  );
  await stopApp();
  await provision(config);
  await startApp();
  await login('demo.purchase', changedPurchasePassword);
  await login('demo.access', newPassword);
  await post(
    '/identity/grants',
    { accountId: purchase.accountId, actorRole: 'ACT-PROC', enabled: false },
    200,
  );
  await stopApp();
  await provision(config);
  await startApp();
  await login('demo.access', newPassword);
  await post('/identity/disable', { accountId: purchase.accountId }, 200);
  await stopApp();

  await exec(join(bin, 'pg_ctl.exe'), ['-D', data, '-m', 'fast', '-w', 'stop'], {
    windowsHide: true,
  });
  restarted = spawn(
    join(bin, 'postgres.exe'),
    ['-D', data, '-p', String(dbPort), '-h', '127.0.0.1', '-c', 'log_min_error_statement=panic'],
    { windowsHide: true, stdio: 'ignore' },
  );
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      await exec(join(bin, 'pg_isready.exe'), ['-h', '127.0.0.1', '-p', String(dbPort)], {
        windowsHide: true,
      });
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  assert.ok(ready, 'restarted disposable PostgreSQL did not become ready');
  assert.equal(
    (await readFile(join(data, 'postmaster.pid'), 'utf8')).split(/\r?\n/u)[0],
    String(restarted.pid),
  );
  const afterRestart = new Pool({
    host: '127.0.0.1',
    port: dbPort,
    user: 'demo_admin',
    database: 'postgres',
    max: 1,
  });
  try {
    const identity = await afterRestart.query(
      "SELECT current_setting('data_directory') AS data, inet_server_port() AS port",
    );
    assert.equal(resolve(identity.rows[0].data).toLowerCase(), resolve(data).toLowerCase());
    assert.equal(identity.rows[0].port, dbPort);
  } finally {
    await afterRestart.end();
  }
  await provision(config);
  await startApp();
  await login('demo.access', config.users['demo.access'], 401);
  await login('demo.access', newPassword);
  const currentAdmin = await account('demo.access');
  assert.equal(currentAdmin.accountId, initialAdmin.accountId);
  const currentUser = await account('uat.demo.person');
  assert.equal(currentUser.accountId, created.accountId);
  assert.equal(currentUser.personId, personId);
  assert.ok(currentUser.enabled);
  assert.ok(currentUser.grants.some((g) => g.actorRole === 'ACT-WH'));
  assert.ok(!(await account('demo.finance')).grants.some((g) => g.actorRole === 'ACT-FIN'));
  assert.equal((await account('demo.warehouse')).enabled, false);
  assert.equal((await account('demo.purchase')).enabled, false);
  assert.ok(!(await account('demo.purchase')).grants.some((g) => g.actorRole === 'ACT-PROC'));
  await stopApp();
  const owner = new Pool({
    host: '127.0.0.1',
    port: dbPort,
    user: 'demo_owner',
    password: config.owner,
    database: 'navard_demo',
  });
  try {
    const args = [config.installation, '3350f275-8f91-47ff-ab30-835d1009fac3'];
    const update =
      'UPDATE procurement.inbound_catalogue_option SET label=$3 WHERE installation_id=$1 AND authority_scope=$1 AND option_id=$2';
    assert.equal((await owner.query(update, [...args, 'CONFLICT'])).rowCount, 1);
    await assert.rejects(provision(config), /Demo coil catalogue seed conflicts/u);
    assert.equal((await owner.query(update, [...args, 'COIL'])).rowCount, 1);
    assert.equal(
      (
        await owner.query(
          'DELETE FROM procurement.inbound_catalogue_option WHERE installation_id=$1 AND authority_scope=$1 AND option_id=$2',
          args,
        )
      ).rowCount,
      1,
    );
    await assert.rejects(provision(config), (error) => error.kind === 'unauthenticated');
  } finally {
    await owner.end();
  }
  console.log('PASS demo.access administrative HTTP workflow and last-steward protection');
  console.log(
    'PASS database and application restart plus repeated demo provisioning preserve changed credentials, accounts, grants and disabled state',
  );
  console.log('PASS conflicting seed and missing seed with disabled original actor fail closed');
} finally {
  await stopApp();
  if (restarted) {
    await exec(join(bin, 'pg_ctl.exe'), ['-D', data, '-m', 'fast', '-w', 'stop'], {
      windowsHide: true,
    });
  }
}
