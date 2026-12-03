// Isolated synthetic Windows PG18.6 drill. Requires exclusive use of the acknowledged
// disposable test database; never a factory backup tool or proof of offsite/RPO/RTO.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { Pool } from 'pg';
import { validateTestDatabase, resetTestDatabase } from '../db/reset-test.mjs';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { productionCommand } from '../../apps/backend/dist/tests/support/production-harness.js';
import {
  mesBrowserHarness,
  mesAccounts,
  mesFacts,
} from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { completed, installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { compose } from '../../apps/backend/dist/src/composition-root.js';

const execute = promisify(execFile);
const schemas = [
  'kernel',
  'identity',
  'inventory',
  'procurement',
  'sales',
  'production',
  'shipping',
  'finance',
  'envelope_test',
];
const output = resolve(
  'artifacts/tests/backup-restore',
  new Date().toISOString().replaceAll(/[^0-9]/gu, ''),
);
const binaries = resolve('artifacts/tests/i1-environment/postgres/pgsql/bin');
const report = {
  status: 'RUNNING',
  stage: 'preflight',
  scope: 'Synthetic acknowledged disposable test DB only; no factory, offsite, RPO or RTO claim.',
  native: [],
  checks: [],
};
const hash = (value) => createHash('sha256').update(value).digest('hex');
const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
let identity;
let lockPool;
let lock;

// Native tools receive credentials only in their private environment, never command
// arguments, report fields or error objects. Retained native diagnostics are redacted.
function safe(value) {
  let result = String(value);
  for (const name of ['DATABASE_URL', 'TEST_DATABASE_URL', 'MIGRATION_DATABASE_URL']) {
    const raw = process.env[name];
    if (!raw) continue;
    result = result.replaceAll(raw, '[database-url]');
    let password, decodedPassword;
    try {
      password = new URL(raw).password;
      decodedPassword = decodeURIComponent(password);
    } catch {
      continue;
    }
    for (const secret of [password, decodedPassword])
      if (secret) result = result.replaceAll(secret, '[credential]');
  }
  return result.replaceAll(/postgres(?:ql)?:\/\/[^\s]+/giu, '[database-url]');
}
async function native(name, args, connection = false) {
  const url = connection ? new URL(identity.ownerUrl) : undefined;
  const env = {
    SystemRoot: process.env.SystemRoot,
    PATH: process.env.PATH,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    ...(url
      ? {
          PGHOST: url.hostname,
          PGPORT: url.port || '5432',
          PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
          PGUSER: decodeURIComponent(url.username),
          PGPASSWORD: decodeURIComponent(url.password),
          PGCONNECT_TIMEOUT: '5',
          PGSSLMODE: 'disable',
        }
      : {}),
  };
  let status = 0,
    stdout,
    stderr;
  try {
    ({ stdout, stderr } = await execute(join(binaries, name + '.exe'), args, {
      env,
      windowsHide: true,
      timeout: 120_000,
      maxBuffer: 8 * 1024 * 1024,
    }));
  } catch (error) {
    status = typeof error.code === 'number' ? error.code : -1;
    stdout = error.stdout ?? '';
    stderr = error.stderr ?? 'Native process failed or timed out';
  }
  const log = safe(stdout + stderr);
  await writeFile(join(output, `${report.native.length}-${name}.log`), log);
  report.native.push({ tool: name, exitStatus: status, logSha256: hash(log) });
  assert.equal(status, 0, 'Native tool must complete successfully');
  return stdout;
}
async function fingerprints(db) {
  const result = {};
  const tables = (
    await db.owner.query(
      `SELECT n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND n.nspname=ANY($1::text[]) ORDER BY 1,2`,
      [schemas],
    )
  ).rows;
  for (const table of tables) {
    const rows = (
      await db.owner.query(
        `SELECT to_jsonb(t)::text AS row FROM ${quote(table.schema)}.${quote(table.name)} t ORDER BY to_jsonb(t)::text COLLATE "C"`,
      )
    ).rows.map((entry) => entry.row);
    result[table.schema + '.' + table.name] = {
      count: rows.length,
      sha256: hash(JSON.stringify(rows)),
    };
  }
  return result;
}
async function stockProof(db) {
  const result = await db.owner.query(`
    SELECT count(*)::int AS mismatches FROM inventory.balance b FULL JOIN
    (SELECT installation_id,authority_scope,unit_id,sum(on_hand_delta) AS on_hand,sum(reserved_delta) AS reserved
     FROM inventory.ledger GROUP BY installation_id,authority_scope,unit_id) l
    USING(installation_id,authority_scope,unit_id)
    WHERE b.unit_id IS NULL OR l.unit_id IS NULL OR b.on_hand<>l.on_hand OR b.reserved<>l.reserved
       OR b.on_hand<0 OR b.reserved<0 OR b.reserved>b.on_hand`);
  assert.equal(result.rows[0].mismatches, 0);
}
async function catalogPermissions(db) {
  // Resolve OIDs to stable names and sort expanded ACL entries. A null function
  // ACL means default PUBLIC EXECUTE, so compare effective defaults explicitly.
  // Column grants matter too: e.g. Sales customer insertion uses column ACLs.
  const rows = (
    await db.owner.query(
      `
    WITH objects AS (
      SELECT 'schema'::text AS kind,n.nspname AS schema,n.nspname::text AS name,
             n.nspowner AS owner,coalesce(n.nspacl,acldefault('n',n.nspowner)) AS acl,
             jsonb_build_object('aclIsNull',n.nspacl IS NULL) AS properties
      FROM pg_namespace n WHERE n.nspname=ANY($1::text[])
      UNION ALL
      SELECT CASE WHEN c.relkind='S' THEN 'sequence' ELSE 'table' END,n.nspname,c.relname::text,
             c.relowner,coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner)),
             jsonb_build_object('aclIsNull',c.relacl IS NULL)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind IN ('r','p','S') AND n.nspname=ANY($1::text[])
      UNION ALL
      SELECT 'column',n.nspname,c.relname::text||'.'||a.attname::text,c.relowner,coalesce(a.attacl,'{}'::aclitem[]),
             jsonb_build_object('aclIsNull',a.attacl IS NULL)
      FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped AND n.nspname=ANY($1::text[])
      UNION ALL
      SELECT 'function',n.nspname,p.proname::text||'('||pg_get_function_identity_arguments(p.oid)||')',
             p.proowner,coalesce(p.proacl,acldefault('f',p.proowner)),
             jsonb_build_object('aclIsNull',p.proacl IS NULL,'kind',p.prokind,
                               'securityDefiner',p.prosecdef,'configuration',to_jsonb(p.proconfig))
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=ANY($1::text[])
      UNION ALL
      SELECT 'defaultAcl',coalesce(n.nspname::text,''),
             pg_get_userbyid(d.defaclrole)::text||':'||d.defaclobjtype::text,
             d.defaclrole,d.defaclacl,jsonb_build_object('aclIsNull',d.defaclacl IS NULL)
      FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
      WHERE d.defaclnamespace=0 OR n.nspname=ANY($1::text[])
    )
    SELECT kind,schema,name,pg_get_userbyid(owner) AS owner,properties,
           coalesce((SELECT jsonb_agg(jsonb_build_object(
             'grantor',pg_get_userbyid(a.grantor),
             'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
             'privilege',a.privilege_type,'grantable',a.is_grantable)
             ORDER BY pg_get_userbyid(a.grantor),
                      CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
                      a.privilege_type,a.is_grantable)
             FROM aclexplode(CASE WHEN cardinality(objects.acl)>0 THEN objects.acl END) a),'[]'::jsonb) AS acl
    FROM objects ORDER BY kind COLLATE "C",schema COLLATE "C",name COLLATE "C"
  `,
      [schemas],
    )
  ).rows;
  assert.ok(rows.some((row) => row.kind === 'schema'));
  assert.ok(rows.some((row) => row.kind === 'table'));
  assert.ok(rows.some((row) => row.kind === 'function'));
  return rows;
}
async function helperPublicDenied(db) {
  const result = await db.owner.query(`
    SELECT EXISTS(SELECT 1 FROM pg_proc p,
      LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      WHERE p.oid='procurement.po_reference_key_r1_v1(text)'::regprocedure
        AND a.grantee=0 AND a.privilege_type='EXECUTE') AS allowed`);
  assert.equal(
    result.rows[0].allowed,
    false,
    'Migration helper must not become executable by PUBLIC',
  );
}
async function durableIds(db) {
  return {
    outcomes: (
      await db.owner.query(
        'SELECT to_jsonb(t)::text AS row FROM kernel.command_outcome t ORDER BY to_jsonb(t)::text COLLATE "C"',
      )
    ).rows,
    audits: (
      await db.owner.query(
        'SELECT to_jsonb(t)::text AS row FROM kernel.audit_event t ORDER BY to_jsonb(t)::text COLLATE "C"',
      )
    ).rows,
  };
}

await mkdir(output, { recursive: true });
try {
  assert.equal(process.platform, 'win32');
  assert.equal(process.versions.node, '24.21.0');
  assert.equal(process.argv.length, 2, 'No arguments accepted');
  identity = await validateTestDatabase();
  assert.equal(
    process.env.BACKUP_RESTORE_ACK,
    identity.database,
    'Explicit isolated drill acknowledgment required',
  );
  const ownerUrl = new URL(identity.ownerUrl);
  assert.equal(ownerUrl.hostname, '127.0.0.1', 'Only local test cluster admitted');
  assert.equal(ownerUrl.port, '55438', 'Only the accepted local test cluster admitted');
  for (const name of ['pg_dump', 'pg_restore'])
    assert.match(await native(name, ['--version']), /\(PostgreSQL\) 18\.6(?:\s|$)/u);
  lockPool = new Pool({ connectionString: identity.ownerUrl, max: 1 });
  lockPool.on('error', () => undefined);
  lock = await lockPool.connect();
  assert.equal(
    (await lock.query('SELECT pg_try_advisory_lock(1312903757,902) AS locked')).rows[0].locked,
    true,
  );
  const others = await lock.query(
    'SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()',
  );
  assert.equal(
    others.rows[0].count,
    0,
    'Exclusive test DB required; stop regression/browser fixtures first',
  );
  report.checks.push(
    'Windows pinned runtime/native PG18.6, actual restricted roles, distinct dev DB, explicit ACK and exclusive test DB verified',
  );
  report.stage = 'synthetic-fixture';
  await resetTestDatabase();
  await withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    let restored;
    let sourceStopped = false;
    try {
      // Exercise today's approved MES station instructions, never the historical
      // CompleteProductionOperation path now deliberately guarded for browser work.
      const prepared = await h.released(undefined, 'RESTORE-SYNTHETIC-COIL', '500');
      async function station(index, payload) {
        const command = productionCommand(
          'ConfirmStationInstruction',
          prepared.operations[index].id,
          payload,
        );
        const actor = await h.app.identity.context(
          h.people.tokens.get(mesAccounts[index]),
          'ACT-OP',
          h.people.customerId,
        );
        return {
          command,
          result: completed(await h.app.command(JSON.stringify(command), actor), 'accepted'),
        };
      }
      await station(0, { revision: 1 });
      const completion = await station(1, {
        revision: 1,
        inputs: [{ unitId: prepared.source.unitId, kg: '110' }],
        output: { kg: '100' },
        remainder: [{ sourceUnitId: prepared.source.unitId, kg: '7' }],
        scrap: [{ sourceUnitId: prepared.source.unitId, kg: '3' }],
      });
      const original = completion.result;
      const wip = (await mesFacts(db, prepared.orderId)).find(
        (fact) => fact.kind === 'OUTPUT',
      ).data;
      assert.equal(wip.disposition, 'WIP');
      await station(2, {
        revision: 1,
        inputs: [{ unitId: wip.unitId, kg: '100' }],
        output: { kg: '100' },
      });
      const facts = await mesFacts(db, prepared.orderId);
      const final = facts.find(
        (fact) => fact.kind === 'OUTPUT' && fact.data.disposition === 'FINAL',
      );
      assert.ok(final);
      assert.equal(facts.find((fact) => fact.kind === 'RESIDUAL').data.kg, '7');
      assert.equal(facts.find((fact) => fact.kind === 'SCRAP').data.kg, '3');
      const trace = await h.app.genealogyQuery(
        'TraceBackward',
        { kind: 'UNIT', id: final.data.unitId },
        h.actor,
      );
      assert.ok(trace?.nodes.some((node) => node.id === prepared.source.unitId));
      assert.ok(trace.nodes.some((node) => node.kind === 'RECEIPT'));
      await stockProof(db);
      await h.close();
      sourceStopped = true;
      const before = await fingerprints(db);
      const permissions = await catalogPermissions(db);
      await helperPublicDenied(db);
      const originals = await durableIds(db);
      assert.ok(before['inventory.ledger'].count > 1 && before['production.source_fact'].count > 0);
      assert.ok(originals.outcomes.length > 0 && originals.audits.length > 0);
      report.stage = 'backup';
      const archive = join(output, 'synthetic.dump');
      await native(
        'pg_dump',
        [
          '--format=custom',
          '--no-owner',
          '--no-password',
          '--file=' + archive,
          ...schemas.flatMap((schema) => ['--schema=' + schema]),
        ],
        true,
      );
      report.archiveSha256 = hash(await readFile(archive));
      report.sourceFingerprint = before;
      report.permissionsFingerprint = {
        objects: permissions.length,
        sha256: hash(JSON.stringify(permissions)),
      };
      report.stage = 'restore';
      await resetTestDatabase();
      await native(
        'pg_restore',
        [
          '--clean',
          '--if-exists',
          '--exit-on-error',
          '--single-transaction',
          '--no-owner',
          '--no-password',
          '--dbname=' + identity.database,
          archive,
        ],
        true,
      );
      // Restore native ACLs for the same existing restricted roles, including
      // migration REVOKE PUBLIC and column grants. GRANT-only reconstruction is
      // insufficient: it silently restores default PUBLIC EXECUTE on helpers.
      assert.deepEqual(await catalogPermissions(db), permissions);
      await helperPublicDenied(db);
      assert.deepEqual(await fingerprints(db), before);
      assert.deepEqual(await durableIds(db), originals);
      await stockProof(db);
      report.checks.push(
        'Custom archive restored all synthetic application tables exactly, including original command outcomes/audits, source facts, Ledger and matching Balance',
      );
      report.checks.push(
        'Schema/table/column/sequence/function owners and effective ACLs match; helper PUBLIC EXECUTE remains denied',
      );
      report.stage = 'restored-admission-fence';
      const config = {
        nodeEnv: 'test',
        host: '127.0.0.1',
        port: 0,
        databaseUrl: identity.runtimeUrl,
        installationId: installation,
        logLevel: 'error',
      };
      restored = compose(config);
      let actor = await restored.identity.context(
        h.people.tokens.get(mesAccounts[1]),
        'ACT-OP',
        h.people.customerId,
      );
      const fenced = await restored.command(JSON.stringify(completion.command), actor);
      assert.equal(fenced.status, 'technical');
      assert.equal(fenced.kind, 'incompatible');
      assert.deepEqual(await durableIds(db), originals);
      await restored.stop();
      restored = undefined;
      restored = compose({ ...config, commandAdmissionReconciled: true });
      actor = await restored.identity.context(
        h.people.tokens.get(mesAccounts[1]),
        'ACT-OP',
        h.people.customerId,
      );
      const replay = completed(
        await restored.command(JSON.stringify(completion.command), actor),
        'accepted',
      );
      assert.equal(replay.replayed, true);
      assert.deepEqual(replay.result, original.result);
      const afterReplay = await durableIds(db);
      assert.deepEqual(afterReplay.outcomes, originals.outcomes);
      assert.equal(afterReplay.audits.length, originals.audits.length + 1);
      const after = await fingerprints(db);
      for (const [table, fingerprint] of Object.entries(before))
        if (!['kernel.audit_event', 'identity.session'].includes(table))
          assert.deepEqual(after[table], fingerprint);
      const sales = await restored.identity.context(
        h.people.tokens.get('first'),
        'ACT-SALES',
        h.people.customerId,
      );
      assert.deepEqual(
        await restored.genealogyQuery(
          'TraceBackward',
          { kind: 'UNIT', id: final.data.unitId },
          sales,
        ),
        trace,
      );
      await stockProof(db);
      for (const sql of [
        'UPDATE inventory.ledger SET on_hand_delta=on_hand_delta',
        'DELETE FROM kernel.command_outcome',
      ])
        await assert.rejects(db.runtime.query(sql), (error) => error.code === '42501');
      report.checks.push(
        'Restored default admission remains fenced; only explicitly enabled synthetic fixture replays original key/result with one replay audit and no additional business/stock facts',
      );
      report.checks.push(
        'Source-backed genealogy matches, Ledger equals Balance, runtime cannot mutate durable history',
      );
    } finally {
      if (restored) await restored.stop();
      if (!sourceStopped) await h.close();
    }
  });
  report.stage = 'complete';
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  // Keep the failure diagnostic without emitting credentials/connection strings.
  await writeFile(join(output, 'failure.log'), safe(error?.stack ?? 'Drill failed'));
  process.exitCode = 1;
} finally {
  if (lock) {
    await lock.query('SELECT pg_advisory_unlock(1312903757,902)').catch(() => undefined);
    lock.release();
  }
  if (lockPool) await lockPool.end();
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      status: report.status,
      stage: report.stage,
      receipt: join(output, 'report.json'),
    }),
  );
}
