import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { open, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Pool } from 'pg';
import { compose } from '../../apps/backend/dist/src/composition-root.js';
import { loadConfig } from '../../apps/backend/dist/src/config.js';
import { hashPassword } from '../../apps/backend/dist/src/modules/identity/index.js';
import { grantRuntime } from '../db/runtime-grants.mjs';
import { applyMigrations, loadMigrations } from '../db/migrate.mjs';

const customer = '3350f275-8f91-47ff-ab30-835d1009fac1';
const otherCustomer = '3350f275-8f91-47ff-ab30-835d1009fac2';
const catalogueId = '3350f275-8f91-47ff-ab30-835d1009fac3';
const catalogueIntent = '3350f275-8f91-47ff-ab30-835d1009fac4';
const accounts = {
  'demo.purchase': [['ACT-PROC', '']],
  'demo.warehouse': [['ACT-WH', '']],
  'demo.sales': [['ACT-SALES', '']],
  'demo.shipping': [['ACT-SHIP', '']],
  'demo.planning': [['ACT-PLAN', '']],
  'demo.operator': [['ACT-OP', '']],
  // Owner-approved single-role demonstration accounts (MAN-01.06A).
  'demo.disposition': [['ACT-OP', '']],
  'demo.other': [['ACT-SALES', '']],
};
export const usernames = Object.keys(accounts);
export const stationAccounts = {
  'demo.punch': '8cb0c1db-0ac5-4afe-bc0c-05a59151a001',
  'demo.guillotine': '8cb0c1db-0ac5-4afe-bc0c-05a59151a002',
  'demo.angle': '8cb0c1db-0ac5-4afe-bc0c-05a59151a003',
};
const demoStations = {
  [stationAccounts['demo.punch']]: ['PUNCH', 'پانچ نمونه'],
  [stationAccounts['demo.guillotine']]: ['GUILLOTINE_1M', 'گیوتین نمونه'],
  [stationAccounts['demo.angle']]: ['ANGLE_SHEAR', 'قیچی نبشی نمونه'],
};
// Dedicated synthetic roles for the accepted organizational staff interfaces.
const organizationAccounts = {
  'demo.access': [['ACT-SEC', '']],
  'demo.finance': [['ACT-FIN', '']],
  'demo.invoice': [['ACT-SALES', '']],
};
export const demoUsernames = [
  ...usernames,
  ...Object.keys(organizationAccounts),
  ...Object.keys(stationAccounts),
];

const role = { admin: 'demo_admin', owner: 'demo_owner', runtime: 'demo_runtime' };
const database = 'navard_demo';
const url = (config, name, db = database) =>
  `postgres://${role[name]}:${config[name]}@127.0.0.1:${config.dbPort}/${db}`;

export function application(config) {
  return compose(
    loadConfig({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: String(config.httpPort),
      DATABASE_URL: url(config, 'runtime'),
      INSTALLATION_ID: config.installation,
      LOG_LEVEL: 'info',
      COMMAND_ADMISSION_RECONCILED: 'true',
      BROWSER_ORIGIN: `http://127.0.0.1:${config.httpPort}`,
      BROWSER_SESSION_SECRET: config.browser,
      BROWSER_RECEIVING_LOCATION_ID: '3350f275-8f91-47ff-ab30-835d1009fac5',
      BROWSER_RECEIVING_LOCATION_LABEL: 'انبار نمونه نوردکاران',
    }),
  );
}

async function withPool(connectionString, work) {
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 2500 });
  let client;
  try {
    client = await pool.connect();
    return await work(client);
  } finally {
    client?.release();
    await pool.end();
  }
}

export function cluster(root, state, config, development = false) {
  const bin = development
    ? join(root, 'artifacts/tests/i1-environment/postgres/pgsql/bin')
    : join(root, 'runtime/postgres/bin');
  const data = join(state, 'data');
  const pidFile = join(data, 'postmaster.pid');
  const log = join(state, 'postgres.log');
  const run = async (name, args) => {
    const toolLog = join(state, 'postgres-tools.log');
    const stream = await open(toolLog, 'a');
    try {
      const child = spawn(join(bin, name + '.exe'), args, {
        cwd: state,
        windowsHide: true,
        stdio: ['ignore', stream.fd, stream.fd],
        env: { SystemRoot: process.env.SystemRoot, TEMP: state, TMP: state },
      });
      const timer = setTimeout(() => child.kill(), 70000);
      try {
        // Windows postmaster descendants can retain inherited stdio handles.
        // The utility's exit is the readiness boundary, not the handle lifetime.
        const code = await new Promise((accept, reject) => {
          child.once('error', reject);
          child.once('exit', accept);
        });
        if (code !== 0) throw new Error(`Exit code ${code ?? 'unavailable'}`);
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      throw new Error(
        `${name} failed (${error.code ?? error.message}). See ${toolLog} and ${log}.`,
        {
          cause: error,
        },
      );
    } finally {
      await stream.close();
    }
  };
  async function readPid() {
    try {
      return await readFile(pidFile, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  async function verify() {
    const before = await readPid();
    if (!before) throw new Error('Missing demo PostgreSQL process record.');
    const [pid, directory, started, port] = before.split(/\r?\n/u);
    const identity = await withPool(url(config, 'admin', 'postgres'), async (client) => {
      const { rows } = await client.query({
        text: `SELECT current_setting('data_directory') AS directory,
         current_setting('server_version_num') AS version,
         current_setting('server_encoding') AS encoding,
         host(inet_server_addr()) AS host, inet_server_port() AS port,
         floor(extract(epoch FROM pg_postmaster_start_time()))::bigint AS started`,
        query_timeout: 5000,
      });
      return rows[0];
    });
    const pathEquals = (value) => resolve(value).toLowerCase() === data.toLowerCase();
    if (
      !/^[1-9][0-9]*$/u.test(pid) ||
      !pathEquals(directory) ||
      !pathEquals(identity.directory) ||
      identity.version !== '180006' ||
      identity.encoding !== 'UTF8' ||
      identity.host !== '127.0.0.1' ||
      identity.port !== config.dbPort ||
      Number(port) !== config.dbPort ||
      !Number.isFinite(Number(started)) ||
      Math.abs(Number(started) - Number(identity.started)) > 30 ||
      (await readPid())?.split(/\r?\n/u).slice(0, 4).join('\n') !==
        before.split(/\r?\n/u).slice(0, 4).join('\n')
    )
      throw new Error('PostgreSQL identity differs from the demo cluster.');
  }
  return {
    async initialize() {
      const passwordFile = join(state, 'init-password-' + randomUUID());
      await writeFile(passwordFile, config.admin + '\n', { flag: 'wx' });
      try {
        await run('initdb', [
          '-D',
          data,
          '-U',
          role.admin,
          '--auth=scram-sha-256',
          '--encoding=UTF8',
          '--locale=C',
          '--pwfile=' + passwordFile,
        ]);
      } finally {
        await rm(passwordFile, { force: true });
      }
    },
    async start() {
      // pg_ctl handles crash recovery and refuses an already running postmaster.
      try {
        await run('pg_ctl', [
          '-D',
          data,
          '-l',
          log,
          '-w',
          '-t',
          '60',
          '-o',
          `-h 127.0.0.1 -p ${config.dbPort} -c log_min_error_statement=panic`,
          'start',
        ]);
      } catch (error) {
        if (!(await readPid())) throw error;
        // A previous launcher can have exited while its own database survived.
        // Verify the authenticated cluster before allowing reuse.
        await verify();
        return;
      }
      await verify();
    },
    async stop() {
      if (!(await readPid())) return;
      await verify();
      await run('pg_ctl', ['-D', data, '-w', '-t', '45', '-m', 'fast', 'stop']);
    },
  };
}

export async function upgradeDemoSchema(config) {
  await withPool(url(config, 'owner'), async (client) => {
    await applyMigrations(client, await loadMigrations());
    await grantRuntime(client, role.runtime);
  });
}

export async function provisionDemoAccounts(config) {
  await withPool(url(config, 'owner'), async (client) => {
    await client.query('BEGIN');
    try {
      const profiles = [
        ...Object.entries({ ...accounts, ...organizationAccounts }).map(([username, grants]) => ({
          username,
          grants,
          station: undefined,
        })),
        ...Object.entries(stationAccounts).map(([username, station]) => ({
          username,
          grants: [['ACT-OP', '']],
          station,
        })),
      ];
      for (const { username, grants, station } of profiles) {
        const current = await client.query(
          'SELECT 1 FROM identity.account WHERE installation_id=$1 AND username=$2',
          [config.installation, username],
        );
        if (current.rowCount) continue;
        if (station) {
          const [operationType, displayName] = demoStations[station];
          await client.query(
            'INSERT INTO production.station_catalog(installation_id,authority_scope,station_id,display_name,operation_type,active) VALUES ($1,$1,$2,$3,$4,true) ON CONFLICT DO NOTHING',
            [config.installation, station, displayName, operationType],
          );
          const configured = await client.query(
            'SELECT 1 FROM production.station_catalog WHERE installation_id=$1 AND authority_scope=$1 AND station_id=$2 AND operation_type=$3 AND active',
            [config.installation, station, operationType],
          );
          if (!configured.rowCount) throw new Error('Demo station is not available');
        }
        const account = randomUUID();
        await client.query(
          'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES ($1,$2,$3,$4,$5)',
          [
            config.installation,
            account,
            randomUUID(),
            username,
            await hashPassword(config.users[username]),
          ],
        );
        for (const [actor, scope, disposition = false] of grants)
          await client.query(
            'INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope,production_disposition) VALUES ($1,$2,$1,$3,$4,$5)',
            [config.installation, account, actor, scope, disposition],
          );
        if (station)
          await client.query(
            'INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES ($1,$1,$2,$3)',
            [config.installation, account, station],
          );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

export async function provision(config) {
  await withPool(url(config, 'admin', 'postgres'), async (client) => {
    for (const name of ['owner', 'runtime']) {
      const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role[name]]);
      if (!exists.rowCount)
        await client.query(`CREATE ROLE ${role[name]} LOGIN PASSWORD '${config[name]}'`);
    }
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname=$1', [database]);
    if (!exists.rowCount)
      await client.query(`CREATE DATABASE ${database} OWNER ${role.owner} TEMPLATE template0`);
    await client.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${role.runtime}`);
  });
  await upgradeDemoSchema(config);
  await withPool(url(config, 'owner'), async (client) => {
    const i = config.installation;
    await client.query('BEGIN');
    try {
      for (const [id, displayName] of [
        [customer, 'مشتری نمونه آذر'],
        [otherCustomer, 'مشتری نمونه بهار'],
      ]) {
        await client.query(
          'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES ($1,$1,$2,$3) ON CONFLICT DO NOTHING',
          [i, id, displayName],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
  await provisionDemoAccounts(config);
  // A previously committed seed remains valid even when its original synthetic
  // actor has since changed credentials or lost authority. Do not silently
  // accept another option or a conflicting value at the fixed identity.
  const seed = await withPool(url(config, 'owner'), async (client) =>
    client.query(
      'SELECT catalogue_kind, label FROM procurement.inbound_catalogue_option WHERE installation_id=$1 AND authority_scope=$1 AND option_id=$2',
      [config.installation, catalogueId],
    ),
  );
  if (seed.rowCount) {
    if (seed.rows[0].catalogue_kind !== 'MATERIAL_TYPE' || seed.rows[0].label !== 'COIL')
      throw new Error('Demo coil catalogue seed conflicts with the expected fact.');
    return;
  }
  const app = application(config);
  try {
    const { token } = await app.identity.login('demo.purchase', config.users['demo.purchase']);
    try {
      const actor = await app.identity.context(token, 'ACT-PROC');
      const result = await app.command(
        JSON.stringify({
          command: 'AddInboundCatalogueOption',
          contract_version: 1,
          idempotency_key: catalogueIntent,
          target: { kind: 'inbound-catalogue-option', id: catalogueId },
          payload: { catalogue: 'MATERIAL_TYPE', label: 'COIL' },
          preconditions: {},
        }),
        actor,
      );
      if (result.status !== 'completed' || result.result.outcome !== 'accepted')
        throw new Error('Demo coil catalogue command did not complete.');
    } finally {
      await app.identity.logout(token);
    }
  } finally {
    await app.stop();
  }
}
