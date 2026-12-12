// MAN-01 verification uses a new, loopback-only disposable PostgreSQL cluster.
// It never reads development credentials or connects to an existing database.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, writeFile, rm, readFile, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { resetTestDatabase, validateTestDatabase } from '../db/reset-test.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0', 'Use the frozen local Node runtime');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
assert.equal(resolve(process.cwd()).toLowerCase(), root.toLowerCase());
const bin = join(root, 'artifacts/tests/i1-environment/postgres/pgsql/bin');
const exec = promisify(execFile);
const args = process.argv.slice(2);
const mode = args.shift() ?? '--setup-check';
assert.ok(['--setup-check', '--integration', '--browser'].includes(mode));
if (mode === '--setup-check') assert.equal(args.length, 0);
if (mode === '--integration') {
  assert.ok(args.length > 0);
  for (const name of args) assert.match(name, /^[a-z0-9-]+$/u);
}
if (mode === '--browser') {
  assert.equal(args.length, 1);
  assert.match(args[0], /^tools\/test\/[a-z0-9-]+\.mjs$/u);
}
const output = join(root, 'artifacts/tests/man01-verification', Date.now() + '-' + mode.slice(2));
await mkdir(output, { recursive: true });
const marker = randomBytes(16).toString('hex');
const work = await mkdtemp(join(tmpdir(), 'navard-man01-verification-'));
assert.equal(dirname(work).toLowerCase(), resolve(tmpdir()).toLowerCase());
const data = join(work, 'data');
async function pgCtl(arguments_) {
  const stream = await open(join(work, 'postgres-tools.log'), 'a');
  try {
    const child = spawn(join(bin, 'pg_ctl.exe'), arguments_, {
      windowsHide: true,
      stdio: ['ignore', stream.fd, stream.fd],
    });
    const timer = setTimeout(() => child.kill(), 60000);
    try {
      // PostgreSQL descendants can retain Windows stdio handles; utility exit
      // rather than pipe closure is the readiness/termination boundary.
      const code = await new Promise((accept, reject) => {
        child.once('error', reject);
        child.once('exit', accept);
      });
      assert.equal(code, 0, 'Temporary PostgreSQL control failed');
    } finally {
      clearTimeout(timer);
    }
  } finally {
    await stream.close();
  }
}
const passwordFile = join(work, 'initial-password');
const password = () => randomBytes(32).toString('hex');
const adminPassword = password(),
  ownerPassword = password(),
  runtimePassword = password();
await writeFile(join(work, 'marker'), marker, { flag: 'wx' });
await writeFile(passwordFile, adminPassword + '\n', { flag: 'wx' });
const reserve = createServer();
await new Promise((accept, reject) => {
  reserve.once('error', reject);
  reserve.listen(0, '127.0.0.1', accept);
});
const port = reserve.address().port;
await new Promise((accept, reject) => reserve.close((error) => (error ? reject(error) : accept())));
const database = 'man01_' + marker.slice(0, 12) + '_test';
const url = (role, secret, name) => `postgresql://${role}:${secret}@127.0.0.1:${port}/${name}`;
const environment = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: url('man01_runtime', runtimePassword, 'man01_unopened_dev'),
  TEST_DATABASE_URL: url('man01_runtime', runtimePassword, database),
  MIGRATION_DATABASE_URL: url('man01_owner', ownerPassword, database),
  TEST_DATABASE_ACK: database,
};
let started = false;
const report = { mode, files: args, node: process.version, postgresql: '', complete: false };
try {
  const version = await exec(join(bin, 'postgres.exe'), ['--version'], { windowsHide: true });
  assert.match(version.stdout, /PostgreSQL\) 18\.6(?:\s|$)/u);
  report.postgresql = version.stdout.trim();
  await exec(
    join(bin, 'initdb.exe'),
    [
      '-D',
      data,
      '--username=man01_admin',
      '--encoding=UTF8',
      '--locale=C',
      '--auth=scram-sha-256',
      '--pwfile=' + passwordFile,
    ],
    { windowsHide: true, maxBuffer: 1024 * 1024 },
  );
  await rm(passwordFile);
  await pgCtl([
    '-D',
    data,
    '-l',
    join(work, 'postgres.log'),
    '-o',
    `-h 127.0.0.1 -p ${port} -c logging_collector=off -c log_statement=none`,
    '-w',
    'start',
  ]);
  started = true;
  const admin = new Pool({
    connectionString: url('man01_admin', adminPassword, 'postgres'),
    max: 1,
  });
  try {
    const identity = (
      await admin.query(
        "SELECT current_setting('data_directory') AS data,current_setting('server_version_num') AS version,host(inet_server_addr()) AS host,inet_server_port() AS port",
      )
    ).rows[0];
    assert.equal(resolve(identity.data).toLowerCase(), resolve(data).toLowerCase());
    assert.equal(identity.version, '180006');
    assert.equal(identity.host, '127.0.0.1');
    assert.equal(identity.port, port);
    // Both strings are local cryptographic hex, never user-provided SQL text.
    await admin.query(
      `CREATE ROLE man01_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${ownerPassword}'`,
    );
    await admin.query(
      `CREATE ROLE man01_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${runtimePassword}'`,
    );
    await admin.query(`CREATE DATABASE "${database}" OWNER man01_owner ENCODING 'UTF8'`);
    await admin.query(`REVOKE ALL ON DATABASE "${database}" FROM PUBLIC`);
    await admin.query(`GRANT CONNECT ON DATABASE "${database}" TO man01_runtime`);
  } finally {
    await admin.end();
  }
  await validateTestDatabase(environment);
  await resetTestDatabase(environment);
  if (mode !== '--setup-check') {
    const command =
      mode === '--integration'
        ? [
            '--test',
            '--test-concurrency=1',
            ...args.map((name) => `apps/backend/dist/tests/integration/${name}.test.js`),
          ]
        : args;
    const log = [];
    const status = await new Promise((accept, reject) => {
      const child = spawn(process.execPath, command, {
        cwd: root,
        env: environment,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding('utf8');
        stream.on('data', (chunk) => {
          // Known test output only; connection credentials must never be retained.
          let safe = chunk;
          for (const secret of [adminPassword, ownerPassword, runtimePassword])
            safe = safe.replaceAll(secret, '[redacted]');
          log.push(safe);
          process.stdout.write(safe);
        });
      }
      child.once('error', reject);
      child.once('exit', accept);
    });
    await writeFile(
      join(output, mode === '--integration' ? 'integration.log' : 'browser.log'),
      log.join(''),
    );
    assert.equal(status, 0, 'Verification child failed; inspect retained sanitized log');
    if (mode === '--integration') {
      assert.match(log.join(''), /tests [1-9][0-9]*/u);
      assert.doesNotMatch(log.join(''), /skipped [1-9]/u);
    }
  }
  report.complete = true;
} finally {
  if (started) await pgCtl(['-D', data, '-m', 'fast', '-w', 'stop']);
  if (!report.complete) {
    for (const name of ['postgres.log', 'postgres-tools.log']) {
      let diagnostics = await readFile(join(work, name), 'utf8').catch(
        () => 'No diagnostic log.\n',
      );
      for (const secret of [adminPassword, ownerPassword, runtimePassword])
        diagnostics = diagnostics.replaceAll(secret, '[redacted]');
      await writeFile(join(output, name), diagnostics);
    }
  }
  assert.equal(await readFile(join(work, 'marker'), 'utf8'), marker);
  assert.equal(dirname(work).toLowerCase(), resolve(tmpdir()).toLowerCase());
  assert.ok(relative(resolve(tmpdir()), work).startsWith('navard-man01-verification-'));
  assert.ok(!work.endsWith(sep));
  await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  await writeFile(
    join(output, 'receipt-' + mode.slice(2) + '.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
}
console.log(JSON.stringify(report));
