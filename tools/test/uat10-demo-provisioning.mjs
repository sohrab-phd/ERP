import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { cluster, demoUsernames, provision, stationAccounts } from '../demo/database.mjs';
import { applyMigrations, loadMigrations } from '../db/migrate.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.version, 'v24.21.0');
const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const value = server.address().port;
    server.close((error) => (error ? reject(error) : resolve(value)));
  });
});
const state = await mkdtemp(join(tmpdir(), 'navard-uat10-demo-'));
const secret = () => randomBytes(32).toString('base64url');
const config = {
  installation: randomUUID(),
  dbPort: port,
  httpPort: port === 56310 ? 56311 : 56310,
  admin: secret(),
  owner: secret(),
  runtime: secret(),
  browser: secret(),
  users: Object.fromEntries(demoUsernames.map((name) => [name, secret()])),
};
const db = cluster(process.cwd(), state, config, true);
let running = false;
try {
  await db.initialize();
  await db.start();
  running = true;
  const invalid = { ...config, users: { ...config.users, [demoUsernames.at(-1)]: undefined } };
  await assert.rejects(provision(invalid));
  const owner = new Pool({
    host: '127.0.0.1',
    port,
    user: 'demo_owner',
    password: config.owner,
    database: 'navard_demo',
  });
  try {
    assert.equal(
      Number((await owner.query('SELECT count(*) AS n FROM identity.account')).rows[0].n),
      0,
    );
    await provision(config);
    const snapshot = async () =>
      (
        await owner.query(`SELECT a.username, a.account_id, a.password_hash,
      g.actor_role, g.customer_scope, s.station_key FROM identity.account a
      JOIN identity.role_grant g USING (installation_id, account_id)
      LEFT JOIN identity.operator_station_grant s USING (installation_id, account_id)
      ORDER BY a.username`)
      ).rows;
    const before = await snapshot();
    assert.equal(before.length, demoUsernames.length);
    assert.deepEqual(before.map((row) => row.username).sort(), [...demoUsernames].sort());
    assert.ok(before.every((row) => row.customer_scope === ''));
    for (const [name, station] of Object.entries(stationAccounts)) {
      const row = before.find((item) => item.username === name);
      assert.equal(row?.actor_role, 'ACT-OP');
      assert.equal(row?.station_key, station);
    }
    await provision(config);
    assert.deepEqual(await snapshot(), before);
    const client = await owner.connect();
    try {
      assert.deepEqual(await applyMigrations(client, await loadMigrations(), true), []);
      assert.equal(
        Number(
          (await client.query('SELECT count(*) AS n FROM kernel.schema_migrations')).rows[0].n,
        ),
        (await loadMigrations()).length,
      );
    } finally {
      client.release();
    }
  } finally {
    await owner.end();
  }
  console.log(
    'PASS isolated PostgreSQL 18.6: failed transaction rollback, resume, organizational single-role grants, station permissions, repeat provisioning and migration checksums',
  );
} finally {
  if (running) await db.stop();
  await rm(state, { recursive: true, force: true });
}
