import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { PostgresTransactions } from '../../src/infrastructure/postgresql/transaction.js';
import { PostgresOutcomes } from '../../src/infrastructure/postgresql/outcome-store.js';
import { PostgresAudit } from '../../src/infrastructure/postgresql/audit-store.js';

export const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const exec = promisify(execFile);

export async function runTool(tool: string, args: string[] = [], extraEnv: NodeJS.ProcessEnv = {}) {
  return exec(process.execPath, [tool, ...args], {
    cwd: repositoryRoot,
    env: { ...process.env, ...extraEnv },
    maxBuffer: 1024 * 1024,
  });
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Integration requires ${name}`);
  return value;
}

export interface DatabaseFixture {
  runtime: Pool;
  owner: Pool;
  transactions: PostgresTransactions;
  outcomes: PostgresOutcomes;
  audit: PostgresAudit;
  runtimeRole: string;
  counts(): Promise<{ facts: number; outcomes: number; audits: number }>;
}

/** Explicit synthetic stations for tests exercising the former keyed fixtures. */
export async function seedProductionStations(
  db: DatabaseFixture,
  installation: string,
  authority: string,
  stationIds: readonly string[],
) {
  await db.owner.query(
    `INSERT INTO production.station_catalog(installation_id,authority_scope,station_id,display_name,operation_type,active)
     SELECT $1,$2,s,s,s,true FROM unnest($3::text[]) s ON CONFLICT DO NOTHING`,
    [installation, authority, stationIds],
  );
}

export async function withDatabase<T>(body: (fixture: DatabaseFixture) => Promise<T>): Promise<T> {
  assert.equal(process.env.NODE_ENV, 'test');
  const runtimeUrl = new URL(required('TEST_DATABASE_URL'));
  const ownerUrl = new URL(required('MIGRATION_DATABASE_URL'));
  assert.equal(runtimeUrl.host, ownerUrl.host);
  const runtime = new Pool({ connectionString: required('TEST_DATABASE_URL'), max: 10 });
  const owner = new Pool({ connectionString: required('MIGRATION_DATABASE_URL'), max: 5 });
  runtime.on('error', () => undefined);
  owner.on('error', () => undefined);
  try {
    interface Identity {
      db: string;
      role: string;
      session: string;
      version: string;
      encoding: string;
      rolsuper: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }
    const identitySql =
      "SELECT current_database() AS db,current_user AS role,session_user AS session,current_setting('server_version_num') AS version,current_setting('server_encoding') AS encoding,rolsuper,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=current_user";
    const identities = await Promise.all([
      runtime.query<Identity>(identitySql),
      owner.query<Identity>(identitySql),
    ]);
    const runtimeIdentity = identities[0].rows[0];
    const ownerIdentity = identities[1].rows[0];
    assert.ok(runtimeIdentity && ownerIdentity);
    assert.match(runtimeIdentity.db, /_test$/);
    assert.equal(runtimeIdentity.db, required('TEST_DATABASE_ACK'));
    assert.equal(runtimeIdentity.db, ownerIdentity.db);
    assert.notEqual(runtimeIdentity.role, ownerIdentity.role);
    assert.equal(runtimeIdentity.role, decodeURIComponent(runtimeUrl.username));
    assert.equal(ownerIdentity.role, decodeURIComponent(ownerUrl.username));
    for (const identity of [runtimeIdentity, ownerIdentity]) {
      assert.equal(identity.role, identity.session);
      assert.equal(Number(identity.version), 180006);
      assert.equal(identity.encoding, 'UTF8');
      assert.equal(identity.rolsuper || identity.rolcreatedb || identity.rolcreaterole, false);
    }
    const actualOwner = await owner.query<{ owner: string }>(
      'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()',
    );
    assert.equal(actualOwner.rows[0]?.owner, ownerIdentity.role);
    assert.notEqual(new URL(required('DATABASE_URL')).pathname.slice(1), runtimeIdentity.db);
    await runTool('tools/db/migrate.mjs');
    const quotedRole = `"${runtimeIdentity.role.replaceAll('"', '""')}"`;
    await owner.query(`GRANT USAGE ON SCHEMA finance TO ${quotedRole}`);
    await owner.query(`GRANT SELECT,INSERT ON finance.invoice_evidence TO ${quotedRole}`);
    await owner.query(`GRANT USAGE ON SCHEMA kernel TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT, INSERT ON kernel.audit_event, kernel.command_outcome TO ${quotedRole}`,
    );
    await owner.query(`GRANT USAGE ON SCHEMA identity TO ${quotedRole}`);
    await owner.query(`GRANT SELECT,INSERT,UPDATE ON identity.portal_setting TO ${quotedRole}`);
    await owner.query('TRUNCATE identity.portal_setting');
    await owner.query(
      `GRANT SELECT,INSERT,UPDATE ON identity.account,identity.session TO ${quotedRole}`,
    );
    await owner.query(`GRANT SELECT,INSERT,DELETE ON identity.role_grant TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT,INSERT,DELETE ON identity.operator_station_grant TO ${quotedRole}`,
    );
    await owner.query(`GRANT SELECT,INSERT ON identity.security_event TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT,INSERT,UPDATE ON inventory.opened_coil,inventory.conversion_instruction TO ${quotedRole}`,
    );
    await owner.query(
      `GRANT SELECT,INSERT ON inventory.conversion_fact,inventory.conversion_sheet TO ${quotedRole}`,
    );
    await owner.query(
      'TRUNCATE inventory.conversion_sheet,inventory.conversion_fact,inventory.conversion_instruction,inventory.opened_coil,production.station_responsibility,production.task_dispatch,production.station_event,production.station_instruction,production.product_batch,production.source_fact,production.route_snapshot,production.operation,production.allocation,production.production_order,inventory.production_origin,inventory.production_issue',
    );
    await owner.query(`GRANT USAGE ON SCHEMA production TO ${quotedRole}`);
    await owner.query(`GRANT SELECT,INSERT ON production.fulfillment_declaration TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT,INSERT ON production.task_dispatch,production.station_instruction,production.station_event TO ${quotedRole}`,
    );
    await owner.query(
      `GRANT SELECT,INSERT,UPDATE ON production.station_responsibility TO ${quotedRole}`,
    );
    await owner.query(`GRANT SELECT,INSERT,UPDATE ON production.station_catalog TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT,INSERT,UPDATE ON production.production_order,production.operation,production.allocation TO ${quotedRole}`,
    );
    await owner.query(
      `GRANT SELECT,INSERT ON production.product_batch,production.source_fact,production.route_snapshot,inventory.production_origin,sales.make_reference TO ${quotedRole}`,
    );
    await owner.query(`GRANT SELECT,INSERT,UPDATE ON inventory.production_issue TO ${quotedRole}`);
    await owner.query(`GRANT USAGE ON SCHEMA shipping TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT,INSERT,UPDATE ON shipping.package,shipping.shipment,shipping.package_content TO ${quotedRole}`,
    );
    await owner.query(`GRANT SELECT,INSERT ON shipping.dispatch TO ${quotedRole}`);
    await owner.query(
      'TRUNCATE shipping.dispatch,shipping.package_content,shipping.package,shipping.shipment',
    );
    await owner.query(`GRANT USAGE ON SCHEMA inventory TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT,INSERT,UPDATE ON inventory.unit,inventory.balance,inventory.reservation TO ${quotedRole}`,
    );
    await owner.query(`GRANT SELECT,INSERT ON inventory.ledger TO ${quotedRole}`);
    await owner.query(`GRANT USAGE ON SCHEMA sales TO ${quotedRole}`);
    await owner.query(`GRANT SELECT ON sales.customer TO ${quotedRole}`);
    await owner.query(
      `GRANT INSERT (installation_id, authority_scope, customer_id, display_name, customer_code) ON sales.customer TO ${quotedRole}`,
    );
    await owner.query(
      `GRANT SELECT,INSERT,UPDATE ON sales.sales_order,sales.fulfillment_assessment TO ${quotedRole}`,
    );
    await owner.query(`GRANT SELECT,INSERT ON sales.order_review TO ${quotedRole}`);
    await owner.query(`GRANT SELECT,INSERT ON sales.final_weighing TO ${quotedRole}`);
    await owner.query(
      `GRANT UPDATE(decision,decision_reason,decided_at) ON sales.order_review TO ${quotedRole}`,
    );
    await owner.query(`GRANT USAGE ON SCHEMA procurement TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT,INSERT ON procurement.inbound_arrival,procurement.inbound_waybill,procurement.inbound_warehouse_receipt,procurement.inbound_received_unit,inventory.inbound_unit_origin TO ${quotedRole}`,
    );
    await owner.query(`GRANT SELECT ON procurement.inbound_physical_code_claim TO ${quotedRole}`);
    await owner.query(`GRANT SELECT ON procurement.sales_source_specs TO ${quotedRole}`);
    await owner.query(
      `GRANT EXECUTE ON FUNCTION procurement.i2_immutable(),procurement.i2_legacy_identity_guard(),procurement.i2_arrival_complete(),procurement.i2_claim_complete(),inventory.i2_legacy_code_exact(),inventory.i2_origin_complete(),inventory.i2_receiving_stock_matches(uuid,uuid,uuid) TO ${quotedRole}`,
    );
    await owner.query(
      `GRANT SELECT,INSERT ON procurement.inbound_catalogue_option,procurement.operational_purchase_order,procurement.operational_purchase_order_line TO ${quotedRole}`,
    );
    await owner.query(
      `GRANT EXECUTE ON FUNCTION procurement.po_reference_key_r1_v1(text),procurement.i1_order_complete() TO ${quotedRole}`,
    );
    await owner.query(
      'TRUNCATE inventory.inbound_unit_origin,procurement.inbound_physical_code_claim,procurement.inbound_received_unit,procurement.inbound_waybill,procurement.inbound_warehouse_receipt,procurement.inbound_arrival,procurement.operational_purchase_order_line,procurement.operational_purchase_order,procurement.inbound_catalogue_option',
    );

    await owner.query(
      `GRANT SELECT,INSERT ON procurement.completed_purchase,procurement.purchase_proforma_sent TO ${quotedRole}`,
    );
    await owner.query('TRUNCATE procurement.purchase_proforma_sent,procurement.completed_purchase');
    await owner.query(`GRANT SELECT,INSERT,UPDATE ON procurement.goods_receipt TO ${quotedRole}`);
    await owner.query(`GRANT SELECT,INSERT ON inventory.material_lot TO ${quotedRole}`);
    await owner.query(
      `GRANT SELECT,INSERT,UPDATE ON inventory.reservation_request TO ${quotedRole}`,
    );
    await owner.query('TRUNCATE inventory.reservation_request');
    await owner.query(
      'TRUNCATE finance.invoice_evidence,production.fulfillment_declaration,sales.final_weighing,sales.make_reference,sales.order_review,sales.sales_order,sales.fulfillment_assessment,sales.customer',
    );
    await owner.query(
      'TRUNCATE inventory.conversion_sheet,inventory.conversion_fact,inventory.conversion_instruction,inventory.opened_coil,inventory.inbound_unit_origin,procurement.inbound_physical_code_claim,procurement.inbound_received_unit,procurement.inbound_waybill,procurement.inbound_warehouse_receipt,procurement.inbound_arrival,inventory.production_origin,inventory.production_issue,production.source_fact,inventory.reservation_request,inventory.material_lot,procurement.goods_receipt,inventory.ledger,inventory.balance,inventory.reservation,inventory.unit',
    );
    await owner.query(
      'TRUNCATE inventory.conversion_sheet,inventory.conversion_fact,inventory.conversion_instruction,inventory.opened_coil,production.station_catalog,production.station_responsibility,identity.security_event,identity.session,identity.operator_station_grant,identity.role_grant,identity.account',
    );
    await owner.query('CREATE SCHEMA IF NOT EXISTS envelope_test');
    await owner.query(
      'CREATE TABLE IF NOT EXISTS envelope_test.fact (identity text PRIMARY KEY, material text NOT NULL)',
    );
    await owner.query(`GRANT USAGE ON SCHEMA envelope_test TO ${quotedRole}`);
    await owner.query(`GRANT SELECT, INSERT ON envelope_test.fact TO ${quotedRole}`);
    await owner.query('TRUNCATE kernel.command_outcome, kernel.audit_event, envelope_test.fact');
    const fixture: DatabaseFixture = {
      runtime,
      owner,
      runtimeRole: runtimeIdentity.role,
      transactions: new PostgresTransactions(runtime),
      outcomes: new PostgresOutcomes(),
      audit: new PostgresAudit(),
      async counts() {
        const result = await owner.query(
          'SELECT (SELECT count(*)::integer FROM envelope_test.fact) AS facts, (SELECT count(*)::integer FROM kernel.command_outcome) AS outcomes, (SELECT count(*)::integer FROM kernel.audit_event) AS audits',
        );
        return result.rows[0] as { facts: number; outcomes: number; audits: number };
      },
    };
    return await body(fixture);
  } finally {
    await Promise.all([runtime.end(), owner.end()]);
  }
}
