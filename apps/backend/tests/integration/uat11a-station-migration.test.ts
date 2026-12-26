import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { runTool, withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness } from '../support/mes-browser-harness.js';

void test('0038 retains referenced legacy identities and immutable route history', async () => {
  await withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const fixture = await h.released(['PUNCH', 'GUILLOTINE_1M'], 'UAT11A-' + randomUUID());
      const snapshot = async () => {
        const result = await db.owner.query<{
          order_record: unknown;
          operations: unknown;
          snapshots: unknown;
        }>(
          `SELECT p.record AS order_record,
           (SELECT jsonb_agg(o.record ORDER BY o.operation_id) FROM production.operation o WHERE o.order_id=p.order_id) AS operations,
           (SELECT jsonb_agg(s.route ORDER BY s.version) FROM production.route_snapshot s WHERE s.order_id=p.order_id) AS snapshots
           FROM production.production_order p WHERE p.order_id=$1`,
          [fixture.orderId],
        );
        return result.rows[0];
      };
      const before = await snapshot();
      // Reconstitute only this disposable test database's pre-0038 schema.
      await db.owner.query('DROP TRIGGER station_route_guard ON production.production_order');
      await db.owner.query('DROP FUNCTION production.station_route_guard()');
      await db.owner.query('DROP TABLE production.station_catalog CASCADE');
      await db.owner.query('DROP FUNCTION production.station_catalog_guard()');
      await db.owner.query(
        `ALTER TABLE identity.operator_station_grant ADD CONSTRAINT operator_station_grant_station_key_check
         CHECK (station_key IN ('HEAVY_ROLL_OPENER','LIGHT_ROLL_HOT','LIGHT_ROLL_COLD_GALVANIZED','GUILLOTINE_6M','GUILLOTINE_3M','GUILLOTINE_2M','GUILLOTINE_1M','ANGLE_SHEAR','PUNCH','PLASMA'))`,
      );
      await db.owner.query(
        `ALTER TABLE production.station_responsibility ADD CONSTRAINT station_responsibility_station_check
         CHECK (station IN ('HEAVY_ROLL_OPENER','LIGHT_ROLL_HOT','LIGHT_ROLL_COLD_GALVANIZED','GUILLOTINE_6M','GUILLOTINE_3M','GUILLOTINE_2M','GUILLOTINE_1M','ANGLE_SHEAR','PUNCH','PLASMA'))`,
      );
      await db.owner.query(
        "DELETE FROM kernel.schema_migrations WHERE version IN ('0038_production_station_catalog.sql','0039_station_agnostic_catalog.sql')",
      );
      const migration = JSON.parse((await runTool('tools/db/migrate.mjs')).stdout) as {
        migrationVersions: string[];
      };
      assert.deepEqual(migration.migrationVersions, [
        '0038_production_station_catalog.sql',
        '0039_station_agnostic_catalog.sql',
      ]);
      assert.deepEqual(await snapshot(), before);
      const rows = await db.owner.query<{ station_id: string; operation_type: string }>(
        'SELECT station_id,operation_type FROM production.station_catalog WHERE installation_id=$1 AND authority_scope=$1',
        [h.actor.installationId],
      );
      assert.ok(
        rows.rows.some((row) => row.station_id === 'PUNCH' && row.operation_type === 'PUNCH'),
      );
      assert.ok(
        rows.rows.some(
          (row) => row.station_id === 'GUILLOTINE_1M' && row.operation_type === 'GUILLOTINE_1M',
        ),
      );
      const repeated = JSON.parse((await runTool('tools/db/migrate.mjs')).stdout) as {
        migrationVersions: string[];
      };
      assert.deepEqual(repeated.migrationVersions, []);
    } finally {
      await h.close();
    }
  });
});
