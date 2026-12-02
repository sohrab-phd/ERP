import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Pool } from 'pg';

// Only disposable, freshly initialized PostgreSQL is admitted. Never loads demo install.json.
assert.equal(process.platform, 'win32', 'Verification is Windows-only');
assert.equal(process.versions.node, '24.21.0', 'Use the pinned local Node runtime');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const browsers = {
  genealogy: ['genealogy-chromium.mjs', 'GENEALOGY_BROWSER_OUTPUT'],
  mes: ['production-mes-chromium.mjs', 'PRODUCTION_MES_BROWSER_OUTPUT'],
  sales: ['sales-scenario1-chromium.mjs', 'SALES_SCENARIO1_BROWSER_OUTPUT'],
  planning: ['production-planning-chromium.mjs', 'PRODUCTION_PLANNING_BROWSER_OUTPUT'],
  integrated: ['integrated-workflow-chromium.mjs', 'INTEGRATED_WORKFLOW_BROWSER_OUTPUT'],
  incoming: ['planning-incoming-chromium.mjs', 'PLANNING_INCOMING_BROWSER_OUTPUT'],
  'sales-registration': ['sales-registration-chromium.mjs', 'SALES_REGISTRATION_BROWSER_OUTPUT'],
};
const args = process.argv.slice(2);
assert(
  args.every(
    (arg) =>
      arg === '--browser-only' ||
      arg === '--full' ||
      /^--integration=[a-z][a-z0-9-]*$/u.test(arg) ||
      /^--browser=(genealogy|mes|sales|planning|integrated|incoming|sales-registration)$/u.test(
        arg,
      ),
  ),
);
const requested = args.filter((arg) => arg.startsWith('--browser=')).map((arg) => arg.slice(10));
const integrationNames = args
  .filter((arg) => arg.startsWith('--integration='))
  .map((arg) => arg.slice(14));
const focusedIntegration = integrationNames.length > 0;
assert(!args.includes('--browser-only') || requested.length, 'Browser-only needs a named harness');
const parent = join(root, 'artifacts/tests/factory-demo/integrated-verification');
await mkdir(parent, { recursive: true });
const evidence = await mkdtemp(join(parent, 'run-'));
const nodeDirectory = join(root, 'artifacts/tests/i1-environment/node/node-v24.21.0-win-x64');
const npm = join(nodeDirectory, 'node_modules/npm/bin/npm-cli.js');
const pg = join(root, 'artifacts/tests/i1-environment/postgres/pgsql/bin');
const data = join(evidence, 'data');
const [admin, owner, runtime] = Array.from({ length: 3 }, () => randomBytes(30).toString('hex'));
const redact = (text) =>
  [admin, owner, runtime].reduce(
    (out, secret) => out.replaceAll(secret, '[REDACTED]'),
    String(text),
  );
const port = await new Promise((accept, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const selected = server.address().port;
    server.close((error) => (error ? reject(error) : accept(selected)));
  });
});
const base = `@127.0.0.1:${port}/`;
const env = {
  ...process.env,
  NODE_ENV: 'test',
  TEST_DATABASE_URL: `postgres://verify_runtime:${runtime}${base}navard_integrated_test`,
  MIGRATION_DATABASE_URL: `postgres://verify_owner:${owner}${base}navard_integrated_test`,
  DATABASE_URL: `postgres://verify_runtime:${runtime}${base}navard_unused_development`,
  TEST_DATABASE_ACK: 'navard_integrated_test',
  PATH: nodeDirectory + ';' + process.env.PATH,
};
delete env.NODE_OPTIONS;
delete env.NODE_PATH;
async function sourceSnapshot() {
  const files = {};
  async function collect(relative) {
    for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
      const path = relative + '/' + entry.name;
      if (entry.isDirectory()) await collect(path);
      else if (entry.isFile())
        files[path] = createHash('sha256')
          .update(await readFile(join(root, path)))
          .digest('hex');
    }
  }
  for (const path of [
    'apps/backend/src',
    'apps/backend/tests',
    'packages/shared-kernel/src',
    'database/migrations',
    'tools',
  ])
    await collect(path);
  for (const path of [
    'package.json',
    'package-lock.json',
    'tsconfig.base.json',
    'eslint.config.mjs',
  ])
    files[path] = createHash('sha256')
      .update(await readFile(join(root, path)))
      .digest('hex');
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}
const initialSources = await sourceSnapshot();
await writeFile(
  join(evidence, 'source-manifest.json'),
  JSON.stringify(initialSources, null, 2) + '\n',
);
const report = {
  startedAt: new Date().toISOString(),
  platform: process.platform,
  node: process.versions.node,
  isolatedDatabase: 'navard_integrated_test',
  fullRegressionRequested:
    args.includes('--full') || (!args.includes('--browser-only') && !focusedIntegration),
  commands: [],
};
const pgRun = (exe, pgArgs) =>
  promisify(execFile)(join(pg, exe + '.exe'), pgArgs, {
    cwd: evidence,
    windowsHide: true,
    timeout: 70000,
  });
async function command(name, commandArgs, extra = {}, executable = process.execPath) {
  console.log('Starting', name);
  const started = Date.now();
  const log = join(evidence, name + '.log');
  await writeFile(log, '', { flag: 'wx' });
  const result = await new Promise((accept, reject) => {
    let pending = '',
      transcript = '';
    const flush = (chunk, final = false) => {
      pending = redact(pending + chunk);
      // Keep a possible partial generated credential until the next UTF-8 chunk.
      let length = final ? pending.length : Math.max(0, pending.length - 59);
      // Never split a supplementary Unicode character when persisting a chunk.
      if (
        length &&
        /[\uD800-\uDBFF]/u.test(pending[length - 1]) &&
        /[\uDC00-\uDFFF]/u.test(pending[length] ?? '')
      )
        length--;
      const safe = pending.slice(0, length);
      pending = pending.slice(length);
      if (safe) {
        appendFileSync(log, safe);
        transcript += safe;
      }
    };
    const child = spawn(executable, commandArgs, {
      cwd: root,
      env: { ...env, ...extra },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    for (const source of [child.stdout, child.stderr]) {
      source.setEncoding('utf8');
      source.on('data', (chunk) => flush(chunk));
    }
    child.once('error', reject);
    child.once('close', (code, signal) => {
      flush('', true);
      accept({ code, signal, text: transcript });
    });
  });
  const counts = [
    ...result.text.matchAll(/(?:#|ℹ) (tests|pass|fail|cancelled|skipped|todo)\s+(\d+)/gu),
  ].map((match) => ({ kind: match[1], count: Number(match[2]) }));
  report.commands.push({
    name,
    executable,
    args: commandArgs,
    exitCode: result.code,
    signal: result.signal,
    elapsedMs: Date.now() - started,
    counts,
  });
  await writeFile(join(evidence, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(name, result.code, JSON.stringify(counts));
  return result.code === 0;
}
let started = false;
try {
  console.log('Evidence:', evidence);
  console.log('Initializing isolated PostgreSQL 18.6');
  const pw = join(evidence, 'init.pw');
  await writeFile(pw, admin + '\n', { flag: 'wx' });
  try {
    const result = await pgRun('initdb', [
      '-D',
      data,
      '-U',
      'verify_admin',
      '--auth=scram-sha-256',
      '--encoding=UTF8',
      '--locale=C',
      '--pwfile=' + pw,
    ]);
    await writeFile(join(evidence, 'initdb.log'), redact(result.stdout + result.stderr));
  } finally {
    await rm(pw, { force: true });
  }
  console.log('Starting isolated PostgreSQL on port', port);
  await pgRun('pg_ctl', [
    '-D',
    data,
    '-l',
    join(evidence, 'postgres.log'),
    '-w',
    '-t',
    '60',
    '-o',
    `-h 127.0.0.1 -p ${port} -c log_min_error_statement=panic`,
    'start',
  ]);
  started = true;
  const pool = new Pool({
    connectionString: `postgres://verify_admin:${admin}${base}postgres`,
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
  });
  try {
    assert.match(
      (await pool.query('SELECT version() AS version')).rows[0].version,
      /PostgreSQL 18\.6/u,
    );
    await pool.query(`CREATE ROLE verify_owner LOGIN PASSWORD '${owner}'`);
    await pool.query(`CREATE ROLE verify_runtime LOGIN PASSWORD '${runtime}'`);
    await pool.query(
      'CREATE DATABASE navard_integrated_test OWNER verify_owner TEMPLATE template0',
    );
    await pool.query('REVOKE ALL ON DATABASE navard_integrated_test FROM PUBLIC');
    await pool.query('GRANT CONNECT ON DATABASE navard_integrated_test TO verify_runtime');
  } finally {
    await pool.end();
  }
  assert(
    await command('reset-isolated', ['tools/db/reset-test.mjs']),
    'Isolated migration/reset failed',
  );
  assert(await command('build', [npm, 'run', 'build']), 'Build failed');
  for (const name of integrationNames)
    assert(
      await command('integration-' + name, [
        '--test',
        '--test-reporter=tap',
        '--test-concurrency=1',
        'apps/backend/dist/tests/integration/' + name + '.test.js',
      ]),
      'Focused integration prerequisite failed; fix before full regression',
    );
  if (report.fullRegressionRequested) {
    const verified = await command('verify', [npm, 'run', 'verify']);
    // Retain failed proof and run only phases the short-circuit never reached.
    // A failed suite needs an investigated fix, not an automatic hidden retry.
    if (!verified) {
      const verifyLog = await readFile(join(evidence, 'verify.log'), 'utf8');
      const attempted = new Set(
        [...verifyLog.matchAll(/^> \S+@\S+ ([\w:-]+)\r?$/gmu)].map((match) => match[1]),
      );
      report.failedVerifyPhase = [...attempted].at(-1);
      for (const script of [
        'preflight',
        'format:check',
        'lint',
        'boundaries',
        'typecheck',
        'test:unit',
        'test:integration',
      ])
        if (!attempted.has(script))
          await command(script.replaceAll(':', '-'), [npm, 'run', script]);
    }
    await command('diff-check', ['diff', '--check'], {}, 'git');
  }
  for (const name of requested) {
    const [script, outputVariable] = browsers[name];
    await command('browser-' + name, ['tools/test/' + script], {
      [outputVariable]: join(evidence, 'browser-' + name),
    });
  }
} catch (error) {
  report.error = redact(error.stack ?? error);
  console.error(report.error);
} finally {
  // pg_ctl can fail after launching its known cluster. Clean that cluster up too.
  if (!started)
    started = await readFile(join(data, 'postmaster.pid')).then(
      () => true,
      () => false,
    );
  if (started) {
    try {
      await pgRun('pg_ctl', ['-D', data, '-w', '-m', 'fast', 'stop']);
      report.postgresStopped = true;
    } catch (error) {
      report.postgresStopped = false;
      report.stopError = redact(error.message);
    }
  }
  report.finishedAt = new Date().toISOString();
  const finalSources = await sourceSnapshot();
  report.changedSources = [
    ...new Set([...Object.keys(initialSources), ...Object.keys(finalSources)]),
  ].filter((path) => initialSources[path] !== finalSources[path]);
  report.sourceStable = report.changedSources.length === 0;
  report.passed =
    !report.error &&
    report.sourceStable &&
    report.postgresStopped === true &&
    report.commands.every((item) => item.exitCode === 0);
  await writeFile(join(evidence, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  // PostgreSQL diagnostic logs are retained after redaction as well.
  if (started) {
    const path = join(evidence, 'postgres.log');
    await writeFile(path, redact(await readFile(path, 'utf8')));
  }
  console.log('Evidence:', evidence);
  console.log('Verification:', report.passed ? 'PASS' : 'FAIL');
}
if (!report.passed) process.exitCode = 1;
