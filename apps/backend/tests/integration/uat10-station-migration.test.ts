import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runTool, withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesAccounts } from '../support/mes-browser-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import { productionCommand } from '../support/production-harness.js';

void test('0037 preserves representative execution, identity, inventory and audit records without inventing responsibilities', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const fixture = await h.released(
        ['PUNCH', 'GUILLOTINE_1M'],
        'UAT10-UPGRADE-' + randomUUID(),
        '110',
        '110',
      );
      const accountId = (
        await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [installation, 'sales.' + mesAccounts[0]],
        )
      ).rows[0]!.account_id;
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'PUNCH',
            operatorAccountId: accountId,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const operator = await h.app.identity.context(
        h.people.tokens.get(mesAccounts[0])!,
        'ACT-OP',
        h.people.customerId,
      );
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', fixture.operations[0]!.id, { revision: 1 }),
          operator,
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', fixture.operations[0]!.id, {
            revision: 1,
          }),
          operator,
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('DispatchStationTask', fixture.operations[0]!.id, {
            nextOperationId: fixture.operations[1]!.id,
            expectedRouteVersion: 1,
          }),
        ),
        'accepted',
      );
      // Reconstitute only this verified disposable fixture's pre-0037 schema.
      // An existing in-progress successor must remain a fact, never a backfilled assignment.
      await db.owner.query(
        "UPDATE production.operation SET state='IN_PROGRESS',record=jsonb_set(record,'{state}',to_jsonb('IN_PROGRESS'::text)) WHERE operation_id=$1",
        [fixture.operations[1]!.id],
      );
      await db.owner.query('DROP TABLE production.station_responsibility');
      await db.owner.query('DROP FUNCTION production.station_responsibility_validate()');
      await db.owner.query(
        "DELETE FROM kernel.schema_migrations WHERE version='0037_production_station_responsibility.sql'",
      );
      const tables = (
        await db.owner.query<{ schemaname: string; tablename: string }>(
          "SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('production','identity','inventory','sales','procurement','shipping','finance','kernel') AND NOT (schemaname='kernel' AND tablename='schema_migrations') ORDER BY schemaname,tablename",
        )
      ).rows;
      const snapshot = async () => {
        const digests = [];
        for (const table of tables) {
          const identifier = (value: string) => '"' + value.replaceAll('"', '""') + '"';
          const rows = (
            await db.owner.query<{ records: unknown }>(
              `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) AS records FROM ${identifier(table.schemaname)}.${identifier(table.tablename)} t`,
            )
          ).rows[0]!.records;
          digests.push(createHash('sha256').update(JSON.stringify(rows)).digest('hex'));
        }
        return digests;
      };
      const before = await snapshot();
      const history = (
        await db.owner.query<{ version: string; sha256: string }>(
          'SELECT version,sha256 FROM kernel.schema_migrations ORDER BY version',
        )
      ).rows;
      const migrate = async () =>
        JSON.parse((await runTool('tools/db/migrate.mjs')).stdout) as {
          migrationVersions: string[];
        };
      assert.deepEqual((await migrate()).migrationVersions, [
        '0037_production_station_responsibility.sql',
      ]);
      assert.deepEqual(await snapshot(), before);
      const afterHistory = (
        await db.owner.query<{ version: string; sha256: string }>(
          'SELECT version,sha256 FROM kernel.schema_migrations ORDER BY version',
        )
      ).rows;
      assert.deepEqual(afterHistory.slice(0, -1), history);
      assert.equal(
        afterHistory.at(-1)?.sha256,
        createHash('sha256')
          .update(await readFile('database/migrations/0037_production_station_responsibility.sql'))
          .digest('hex'),
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int n FROM production.station_responsibility',
          )
        ).rows[0]?.n,
        0,
      );
      await runTool('tools/test/uat09-apply-runtime-grants.mjs');
      const privileges = (
        await db.owner.query<{ read: boolean; insert: boolean; update: boolean; delete: boolean }>(
          "SELECT has_table_privilege($1,'production.station_responsibility','SELECT') AS read,has_table_privilege($1,'production.station_responsibility','INSERT') AS insert,has_table_privilege($1,'production.station_responsibility','UPDATE') AS update,has_table_privilege($1,'production.station_responsibility','DELETE') AS delete",
          [db.runtimeRole],
        )
      ).rows[0];
      assert.deepEqual(privileges, { read: true, insert: true, update: true, delete: false });
      assert.deepEqual((await migrate()).migrationVersions, []);
      const successorAccount = (
        await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [installation, 'sales.' + mesAccounts[1]],
        )
      ).rows[0]!.account_id;
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'GUILLOTINE_1M',
            operatorAccountId: successorAccount,
            expectedAssignmentId: null,
          }),
        ),
        'rejected',
        'GUARD_STATE',
      );
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM production.operation WHERE operation_id=$1',
            [fixture.operations[1]!.id],
          )
        ).rows[0]?.state,
        'IN_PROGRESS',
      );
    } finally {
      await h.close();
    }
  }));
