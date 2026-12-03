import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  application,
  cluster,
  provision,
  provisionDemoAccounts,
  demoUsernames,
  upgradeDemoSchema,
  usernames,
} from './database.mjs';

if (process.platform !== 'win32' || process.arch !== 'x64' || process.version !== 'v24.21.0')
  throw new Error('The demo requires the bundled Windows x64 Node runtime.');

const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
const profile = await realpath(process.env.LOCALAPPDATA);
const home = join(profile, 'NavardKaranDemo');
const instance = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 24);
const state = join(home, instance);
const data = join(state, 'data');
const configFile = join(state, 'install.json');
const readyFile = join(state, 'initialized');
const credentialFile = join(state, 'Demo-Accounts.txt');
const managementPipe = `\\\\.\\pipe\\navardkaran-demo-${instance}`;
const controlPipe = (config) =>
  managementPipe + '-' + createHash('sha256').update(config.control).digest('hex').slice(0, 32);
const args = process.argv.slice(2);
const development = args.includes('--development');
const [operation, flag] = args.filter((arg) => arg !== '--development');
const demoCluster = (config) => cluster(root, state, config, development);
const secret = () => randomBytes(32).toString('base64url');

async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

async function checkDirectory(path) {
  if (!(await exists(path))) return;
  const info = await lstat(path);
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (await realpath(path)).toLowerCase() !== path.toLowerCase()
  )
    throw new Error(`Unsafe demo directory: ${path}`);
}

async function readConfig() {
  if (!(await exists(configFile))) return undefined;
  const info = await lstat(configFile);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Unsafe demo configuration file.');
  const config = JSON.parse(await readFile(configFile, 'utf8'));
  const validPort = (port) => Number.isInteger(port) && port >= 1024 && port <= 65535;
  const validSecret = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/u.test(value);
  if (
    config.root !== root ||
    !validPort(config.dbPort) ||
    !validPort(config.httpPort) ||
    config.dbPort === config.httpPort ||
    !['admin', 'owner', 'runtime', 'browser', 'control'].every((key) => validSecret(config[key])) ||
    !usernames.every((name) => validSecret(config.users?.[name])) ||
    !demoUsernames.every(
      (name) => config.users?.[name] === undefined || validSecret(config.users[name]),
    )
  )
    throw new Error('Demo configuration failed validation.');
  return config;
}
async function installation(allowMissing = false) {
  for (const path of [home, state, data]) await checkDirectory(path);
  const config = await readConfig();
  if (!config && !allowMissing) throw new Error('Run Install-Demo.cmd first.');
  return config;
}

async function createConfig() {
  // A different copy of the package has a different state directory.
  // Allow explicit port selection at install time, without reading ERP environment files.
  const ports = flag?.match(/^([0-9]{4,5}),([0-9]{4,5})$/u);
  const dbPort = ports ? Number(ports[1]) : 56438;
  const httpPort = ports ? Number(ports[2]) : 56300;
  if (
    (flag && !ports) ||
    dbPort < 1024 ||
    httpPort < 1024 ||
    dbPort > 65535 ||
    httpPort > 65535 ||
    dbPort === httpPort
  )
    throw new Error('Use distinct database and web ports from 1024 through 65535.');
  for (const port of [dbPort, httpPort]) {
    const probe = createServer();
    await new Promise((accept, reject) => {
      probe.once('error', () =>
        reject(
          new Error(
            `Local port ${port} is unavailable. Run Install-Demo.cmd with an unused DBPORT,WEBPORT pair.`,
          ),
        ),
      );
      probe.listen(port, '127.0.0.1', accept);
    });
    await new Promise((accept) => probe.close(accept));
  }
  const config = {
    root,
    dbPort,
    httpPort,
    installation: randomUUID(),
    admin: secret(),
    owner: secret(),
    runtime: secret(),
    browser: secret(),
    control: secret(),
    users: Object.fromEntries(demoUsernames.map((name) => [name, secret()])),
  };
  const pending = join(state, 'install.pending');
  await writeFile(pending, JSON.stringify(config, null, 2) + '\n');
  await rename(pending, configFile);
  return config;
}

function exchange(config, command, timeout = 2000) {
  return new Promise((resolveResponse, reject) => {
    const socket = connect(controlPipe(config));
    let response = '';
    socket.setTimeout(timeout, () =>
      socket.destroy(new Error('Demo launcher response timed out.')),
    );
    socket.setEncoding('utf8');
    socket.once('connect', () => socket.write(`${config.control} ${command}\n`));
    socket.on('data', (chunk) => {
      response += chunk;
      if (response.length > 32) socket.destroy(new Error('Invalid demo launcher response.'));
    });
    socket.once('error', reject);
    socket.once('end', () => resolveResponse(response.trim()));
  });
}

function lock(pipe, handler) {
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    socket.setTimeout(2000, () => socket.destroy());
    socket.setEncoding('utf8');
    let input = '';
    const receive = (chunk) => {
      input += chunk;
      if (input.length > 64) return socket.destroy();
      if (input.endsWith('\n')) {
        socket.off('data', receive);
        socket.setTimeout(0);
        handler(socket, input.trim());
      }
    };
    socket.on('data', receive);
  });
  server.maxConnections = 8;
  return new Promise((resolveServer, reject) => {
    server.once('error', reject);
    server.listen(pipe, () => resolveServer(server));
  });
}

async function status(config) {
  try {
    const response = await exchange(config, 'status');
    if (response !== 'ready' && response !== 'busy')
      throw new Error('Invalid demo launcher identity.');
    return response;
  } catch (error) {
    if (error.code === 'ENOENT') return 'offline';
    throw error;
  }
}

async function initialize(config, db) {
  await ensureDemoCredentials(config);
  if (!(await exists(join(data, 'PG_VERSION')))) await db.initialize();
  try {
    await db.start();
    await provision(config);
    await writeFile(
      credentialFile,
      demoUsernames.map((name) => `${name}\t${config.users[name]}`).join('\r\n') + '\r\n',
      { flag: 'w' },
    );
    await writeFile(readyFile, '1\n');
  } finally {
    await db.stop();
  }
}

async function ensureDemoCredentials(config) {
  const missing = demoUsernames.filter((name) => config.users[name] === undefined);
  if (missing.length) {
    for (const name of missing) config.users[name] = secret();
    const pending = join(state, 'install.pending');
    await writeFile(pending, JSON.stringify(config, null, 2) + '\n');
    await rename(pending, configFile);
  }
}
async function upgradeDevelopment(config) {
  await ensureDemoCredentials(config);
  await upgradeDemoSchema(config);
  await provisionDemoAccounts(config);
  await writeFile(
    credentialFile,
    demoUsernames.map((name) => `${name}\t${config.users[name]}`).join('\r\n') + '\r\n',
  );
}

async function serve() {
  let ready = false;
  let stopping = false;
  let app;
  const guard = await lock(managementPipe, (socket) => socket.end('busy\n'));
  let server, db;
  function release() {
    server?.close();
    guard.close();
  }
  async function shutdown() {
    try {
      await app?.stop();
    } finally {
      await db.stop();
    }
  }
  try {
    const config = await installation();
    db = demoCluster(config);
    const token = Buffer.from(config.control);
    server = await lock(controlPipe(config), (socket, input) => {
      const [key, action] = input.split(' ');
      const candidate = Buffer.from(key);
      if (candidate.length !== token.length || !timingSafeEqual(candidate, token))
        return socket.end('denied\n');
      if (action === 'status') return socket.end(ready ? 'ready\n' : 'busy\n');
      if (action !== 'stop' || !ready || stopping) return socket.end('busy\n');
      ready = false;
      stopping = true;
      void shutdown().then(
        () => {
          release();
          socket.end('stopped\n');
        },
        (error) => {
          console.error(error.message);
          release();
          socket.end('failed\n');
          process.exitCode = 1;
        },
      );
    });

    if (!(await exists(readyFile))) throw new Error('Run Install-Demo.cmd first.');
    await db.start();
    if (development) await upgradeDevelopment(config);
    app = application(config);
    await app.start();
    const response = await fetch(`http://127.0.0.1:${config.httpPort}/health/ready`, {
      signal: AbortSignal.timeout(6500),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('ERP readiness probe failed.');
    ready = true;
  } catch (error) {
    try {
      if (server) await shutdown();
    } finally {
      release();
    }
    throw error;
  }
}

async function start(config) {
  const log = join(state, 'application.log');
  let exited = false;
  if ((await status(config)) === 'offline') {
    const fd = openSync(log, 'a');
    try {
      const child = spawn(
        process.execPath,
        [fileURLToPath(import.meta.url), 'serve', ...(development ? ['--development'] : [])],
        {
          cwd: root,
          detached: true,
          windowsHide: true,
          stdio: ['ignore', fd, fd],
          env: {
            SystemRoot: process.env.SystemRoot,
            LOCALAPPDATA: profile,
            TEMP: state,
            TMP: state,
          },
        },
      );
      child.once('error', () => {
        exited = true;
      });
      child.once('exit', () => {
        exited = true;
      });
      child.unref();
    } finally {
      closeSync(fd);
    }
  }
  const until = Date.now() + 80000;
  let readiness;
  do {
    await delay(300);
    readiness = await status(config);
  } while (readiness !== 'ready' && !(exited && readiness === 'offline') && Date.now() < until);
  if (readiness !== 'ready') throw new Error(`Demo did not start. See ${log} and postgres.log.`);
  const origin = `http://127.0.0.1:${config.httpPort}`;
  const response = await fetch(origin + '/health/ready', {
    signal: AbortSignal.timeout(6500),
    redirect: 'error',
  });
  if (!response.ok)
    throw new Error(`Demo is running but PostgreSQL is unavailable. Stop and restart. See ${log}.`);
  console.log(origin);
  if (flag !== '--no-browser') {
    const browser = spawn(join(process.env.SystemRoot, 'explorer.exe'), [origin], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    });
    browser.on('error', () => console.error(`Open ${origin} in your browser.`));
    browser.unref();
  }
}

async function confirm(action, target) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if ((await prompt.question(`Type ${action} to erase demo data at ${target}: `)) !== action)
      throw new Error('Cancelled. Demo data was preserved.');
  } finally {
    prompt.close();
  }
}

async function main() {
  if (operation === 'serve') return serve();
  if (operation === 'start') return start(await installation());
  if (operation === 'stop') {
    const config = await installation();
    if (
      (await status(config)) !== 'offline' &&
      (await exchange(config, 'stop', 70000)) !== 'stopped'
    )
      throw new Error('Demo is busy or shutdown failed. See application.log.');
    const server = await lock(managementPipe, (socket) => socket.end('busy\n'));
    try {
      if ((await installation()).control !== config.control)
        throw new Error('The installation changed during shutdown. Run Stop-Demo.cmd again.');
      await demoCluster(config).stop();
    } finally {
      server.close();
    }
    console.log('Demo stopped.');
    return;
  }
  if (!['install', 'reset', 'uninstall'].includes(operation))
    throw new Error('Unknown demo action.');
  const server = await lock(managementPipe, (socket) => socket.end('busy\n'));
  try {
    const config = await installation(operation === 'install');
    if (operation === 'install') {
      await mkdir(state, { recursive: true });
      if (config && flag && flag !== `${config.dbPort},${config.httpPort}`)
        throw new Error(
          'This installation already has assigned ports. Stop and uninstall its synthetic data before choosing another port pair.',
        );
      const current = config ?? (await createConfig());
      if (!(await exists(readyFile))) await initialize(current, demoCluster(current));
      console.log(`Installation ready. Personal demo accounts: ${credentialFile}`);
      return;
    }
    await confirm(operation.toUpperCase(), operation === 'reset' ? data : state);
    const db = demoCluster(config);
    await db.stop();
    await checkDirectory(home);
    await checkDirectory(state);
    await checkDirectory(data);
    if (operation === 'uninstall') {
      await rm(state, { recursive: true });
      console.log('Demo state removed. You may now delete the extracted package folder.');
      return;
    }
    await rm(readyFile, { force: true });
    await rm(data, { recursive: true, force: true });
    await initialize(config, db);
    console.log(`Demo restored to its starting data. Accounts: ${credentialFile}`);
  } finally {
    server.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(
    error.code === 'EADDRINUSE'
      ? 'Stop the running demo before managing this installation.'
      : error.message,
  );
  process.exitCode = 1;
}
