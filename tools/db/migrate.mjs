import { Pool } from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { validateMigrationSql } from './sql-guard.mjs';
import { TextDecoder } from 'node:util';
const inventory = [
  '0001_kernel_schema.sql',
  '0002_audit_event.sql',
  '0003_command_outcome.sql',
  '0004_identity_authorization.sql',
  '0005_inventory_posting.sql',
  '0006_goods_receipt.sql',
  '0007_sales_demand.sql',
  '0008_reservation_requests.sql',
  '0009_inventory_dispatch.sql',
  '0010_stock_shipment.sql',
  '0011_inventory_production.sql',
  '0012_production_sources.sql',
  '0013_sales_make.sql',
  '0014_identity_production_disposition.sql',
  '0015_purchasing_evidence.sql',
  '0016_invoice_evidence.sql',
  '0017_operational_purchase_orders.sql',
  '0018_purchase_receiving.sql',
  '0019_inventory_visibility_indexes.sql',
  '0020_sales_make_candidates.sql',
  '0021_sales_multiline_descriptions.sql',
  '0022_sales_customer_creation.sql',
  '0023_sales_order_decisions.sql',
  '0024_receiving_sales_source_specs.sql',
  '0025_production_work_instructions.sql',
  '0026_operator_station_grants.sql',
  '0027_sales_business_references.sql',
  '0028_sales_registration.sql',
  '0029_sales_material_names.sql',
  '0030_identity_administration.sql',
  '0031_portal_display_settings.sql',
  '0032_identity_username_normalization.sql',
  '0033_identity_username_ascii.sql',
  '0034_identity_single_role.sql',
  '0035_identity_staff_organization.sql',
  '0036_production_task_dispatch.sql',
  '0037_production_station_responsibility.sql',
  '0038_production_station_catalog.sql',
  '0039_station_agnostic_catalog.sql',
  '0040_inventory_scrap.sql',
  '0041_production_material_report.sql',
  '0042_internal_coil_conversion.sql',
  '0043_final_weighing.sql',
  '0044_production_fulfillment.sql',
  '0045_sales_mixed_fulfillment.sql',
];
export async function loadMigrations(
  directory = fileURLToPath(new URL('../../database/migrations/', import.meta.url)),
) {
  const names = (await readdir(directory)).filter((x) => x.endsWith('.sql')).sort();
  if (JSON.stringify(names) !== JSON.stringify(inventory))
    throw new Error('Migration inventory differs from freeze');
  const entries = [];
  for (const version of names) {
    const bytes = await readFile(resolve(directory, version));
    const sql = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    entries.push({ version, sql, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  return entries;
}
export async function applyMigrations(client, entries, dryRun = false) {
  if (
    !Array.isArray(entries) ||
    JSON.stringify(entries.map((e) => e.version)) !== JSON.stringify(inventory)
  )
    throw new Error('Invalid migration inventory');
  for (const e of entries) {
    if (
      typeof e.sql !== 'string' ||
      createHash('sha256').update(e.sql, 'utf8').digest('hex') !== e.sha256
    )
      throw new Error('Invalid migration content');
    validateMigrationSql(e.sql);
  }
  await client.query('SELECT pg_advisory_lock(1312903757,1)');
  try {
    const probe = await client.query("SELECT to_regclass('kernel.schema_migrations') AS ledger");
    let applied = [];
    if (probe.rows[0].ledger) {
      applied = (
        await client.query('SELECT version,sha256 FROM kernel.schema_migrations ORDER BY version')
      ).rows;
    }
    for (const a of applied) {
      const current = entries.find((e) => e.version === a.version);
      if (!current || current.sha256 !== a.sha256)
        throw new Error('Applied migration missing/checksum drift');
    }
    const pending = entries.filter((e) => !applied.some((a) => a.version === e.version));
    if (dryRun) return pending.map((e) => e.version);
    if (!probe.rows[0].ledger) {
      await client.query('BEGIN');
      try {
        await client.query(
          "CREATE SCHEMA IF NOT EXISTS kernel;CREATE TABLE IF NOT EXISTS kernel.schema_migrations(version text PRIMARY KEY,sha256 char(64) NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),applied_at timestamptz NOT NULL DEFAULT clock_timestamp())",
        );
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
    for (const e of pending) {
      await client.query('BEGIN');
      try {
        await client.query(e.sql);
        await client.query('INSERT INTO kernel.schema_migrations(version,sha256) VALUES($1,$2)', [
          e.version,
          e.sha256,
        ]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    return pending.map((e) => e.version);
  } finally {
    await client.query('SELECT pg_advisory_unlock(1312903757,1)');
  }
}
export async function migrateDatabase(url, { dryRun = false, entries } = {}) {
  if (!url) throw new Error('MIGRATION_DATABASE_URL is required');
  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5000, max: 1 });
  const onError = () => undefined;
  pool.on('error', onError);
  let client;
  try {
    client = await pool.connect();
    client.on('error', onError);
    return await applyMigrations(client, entries ?? (await loadMigrations()), dryRun);
  } finally {
    if (client) {
      client.removeListener('error', onError);
      client.release();
    }
    await pool.end();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.slice(2).some((x) => x !== '--dry-run') || process.argv.length > 3)
      throw new Error('Invalid migration arguments');
    const versions = await migrateDatabase(process.env.MIGRATION_DATABASE_URL, {
      dryRun: process.argv.includes('--dry-run'),
    });
    console.log(
      JSON.stringify({ migrationVersions: versions, dryRun: process.argv.includes('--dry-run') }),
    );
  } catch (error) {
    console.error(
      error?.code === 'P0001' && error.message === 'Existing accounts have multiple roles'
        ? 'Migration blocked: existing accounts have multiple roles. No grants were changed.'
        : error?.code === 'P0001' &&
            error.message === 'Existing usernames conflict with approved ASCII policy'
          ? 'Migration blocked: existing usernames conflict with the approved ASCII policy. No accounts were changed.'
          : error?.code === 'P0001' &&
              error.message ===
                'Username normalization collisions detected; resolve before migration'
            ? 'Migration blocked: normalized username collisions exist. Inspect and resolve through the authorized identity process; no accounts were renamed.'
            : 'Migration failed; inspect the reviewed inventory and owner connection',
    );
    process.exitCode = 1;
  }
}
