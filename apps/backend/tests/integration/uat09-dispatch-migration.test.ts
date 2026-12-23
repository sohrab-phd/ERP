import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runTool, withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesAccounts } from '../support/mes-browser-harness.js';
import { completed } from '../support/receipt-harness.js';
import { productionCommand } from '../support/production-harness.js';

void test('forward migration preserves historical and in-progress production without inventing dispatch', async () =>
  withDatabase(async db => {
    const h = await mesBrowserHarness(db);
    try {
      const fixture = await h.released(['PUNCH', 'GUILLOTINE_1M'], `UAT09-UPGRADE-${randomUUID()}`, '110', '110');
      const first = fixture.operations[0]!, next = fixture.operations[1]!;
      const operator = await h.app.identity.context(h.people.tokens.get(mesAccounts[0])!, 'ACT-OP', h.people.customerId);
      completed(await h.run(productionCommand('RecordStationReferral', first.id, { nextOperationId: next.id })), 'accepted');
      completed(await h.run(productionCommand('BeginStationInstruction', first.id, { revision: 1 }), operator), 'accepted');
      completed(await h.run(productionCommand('ConfirmStationInstruction', first.id, { revision: 1 }), operator), 'accepted');
      // Reconstitute the disposable fixture's pre-0036 state, including a task
      // that was already started before dispatch authorization existed.
      await db.owner.query("UPDATE production.operation SET state='IN_PROGRESS',record=jsonb_set(record,'{state}',to_jsonb('IN_PROGRESS'::text)) WHERE operation_id=$1", [next.id]);
      await db.owner.query('DROP TABLE production.task_dispatch');
      await db.owner.query('DROP FUNCTION production.task_dispatch_validate()');
      await db.owner.query("DELETE FROM kernel.schema_migrations WHERE version='0036_production_task_dispatch.sql'");
      const snapshot = async () => (await db.owner.query(
        `SELECT
          (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.order_id) FROM production.production_order p WHERE p.order_id=$1) AS orders,
          (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.operation_id) FROM production.operation o WHERE o.order_id=$1) AS operations,
          (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.fact_id) FROM production.source_fact f WHERE f.order_id=$1) AS facts,
          (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.event_no) FROM production.station_event e WHERE e.order_id=$1) AS events,
          (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.allocation_id) FROM production.allocation a WHERE a.order_id=$1) AS allocations,
          (SELECT jsonb_agg(to_jsonb(u) ORDER BY u.unit_id) FROM inventory.unit u WHERE u.unit_id=$2) AS units,
          (SELECT jsonb_agg(to_jsonb(b) ORDER BY b.unit_id) FROM inventory.balance b WHERE b.unit_id=$2) AS balances,
          (SELECT jsonb_agg(to_jsonb(l) ORDER BY l.effect_id) FROM inventory.ledger l WHERE l.unit_id=$2) AS ledger,
          (SELECT count(*)::int FROM kernel.audit_event) AS audits,
          (SELECT count(*)::int FROM kernel.command_outcome) AS outcomes`,
        [fixture.orderId, fixture.source.unitId],
      )).rows[0];
      const kernelDigest = async (table: 'audit_event' | 'command_outcome') => {
        const row = (await db.owner.query<{ records: unknown }>(
          `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) AS records FROM kernel.${table} t`,
        )).rows[0];
        return createHash('sha256').update(JSON.stringify(row?.records)).digest('hex');
      };
      const before = await snapshot();
      const auditBefore = await kernelDigest('audit_event');
      const outcomesBefore = await kernelDigest('command_outcome');
      const history = (await db.owner.query('SELECT version,sha256 FROM kernel.schema_migrations ORDER BY version')).rows;
      const result = JSON.parse((await runTool('tools/db/migrate.mjs')).stdout) as { migrationVersions: string[] };
      assert.deepEqual(result.migrationVersions, ['0036_production_task_dispatch.sql']);
      assert.deepEqual(await snapshot(), before);
      assert.equal(await kernelDigest('audit_event'), auditBefore);
      assert.equal(await kernelDigest('command_outcome'), outcomesBefore);
      const afterHistory = (await db.owner.query('SELECT version,sha256 FROM kernel.schema_migrations ORDER BY version')).rows;
      assert.deepEqual(afterHistory.slice(0, -1), history);
      assert.equal(afterHistory.at(-1)?.sha256, createHash('sha256').update(await readFile('database/migrations/0036_production_task_dispatch.sql')).digest('hex'));
      assert.equal((await db.owner.query('SELECT count(*)::int AS n FROM production.task_dispatch')).rows[0]?.n, 0);
      await runTool('tools/test/uat09-apply-runtime-grants.mjs');
      const privileges = (await db.owner.query<{ select_ok: boolean; insert_ok: boolean; update_ok: boolean; delete_ok: boolean }>(
        "SELECT has_table_privilege($1,'production.task_dispatch','SELECT') AS select_ok,has_table_privilege($1,'production.task_dispatch','INSERT') AS insert_ok,has_table_privilege($1,'production.task_dispatch','UPDATE') AS update_ok,has_table_privilege($1,'production.task_dispatch','DELETE') AS delete_ok",
        [db.runtimeRole],
      )).rows[0];
      assert.deepEqual(privileges, { select_ok: true, insert_ok: true, update_ok: false, delete_ok: false });
      assert.deepEqual((JSON.parse((await runTool('tools/db/migrate.mjs')).stdout) as { migrationVersions: string[] }).migrationVersions, []);
    } finally { await h.close(); }
  }));
