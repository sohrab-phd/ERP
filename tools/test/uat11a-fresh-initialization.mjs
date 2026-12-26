import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

assert.equal(process.platform, 'win32');
assert.equal(process.env.NODE_ENV, 'test');
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
try {
  const before = await pool.query(`SELECT
    (SELECT count(*)::int FROM production.station_catalog) AS stations,
    (SELECT count(*)::int FROM identity.account) AS accounts`);
  assert.deepEqual(before.rows[0], { stations: 0, accounts: 0 });
  const installation = randomUUID(),
    station = randomUUID();
  await pool.query(
    `INSERT INTO production.station_catalog(installation_id,authority_scope,station_id,display_name,operation_type)
     VALUES($1,$1,$2,'Synthetic plasma','PLASMA')`,
    [installation, station],
  );
  const rows = await pool.query(
    'SELECT station_id,operation_type FROM production.station_catalog WHERE installation_id=$1',
    [installation],
  );
  assert.deepEqual(rows.rows, [{ station_id: station, operation_type: 'PLASMA' }]);
  console.log(
    'PASS fresh initialization has no accounts or stations; a non-PUNCH station can be configured',
  );
} finally {
  await pool.end();
}
