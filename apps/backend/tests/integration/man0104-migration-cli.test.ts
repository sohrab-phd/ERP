import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { hashPassword } from '../../src/modules/identity/index.js';
import { runTool, withDatabase } from '../support/database-fixture.js';

void test('MAN0104 actual migration CLI refuses normalized collisions without names or partial ledger/data changes', () =>
  withDatabase(async (db) => {
    const installation = randomUUID(),
      first = randomUUID(),
      second = randomUUID();
    const names = ['Collision.Private', 'collision.private'];
    const hash = await hashPassword('synthetic collision fixture credential');
    const fingerprint = async () => {
      const rows = await db.owner.query<{ value: string }>(
        'SELECT row_to_json(a)::text AS value FROM identity.account a WHERE installation_id=$1 ORDER BY account_id',
        [installation],
      );
      return createHash('sha256').update(JSON.stringify(rows.rows)).digest('hex');
    };
    try {
      // Controlled malformed legacy/collision fixture in the disposable DB only.
      // The former ASCII-only username check would not normally admit this pair.
      await db.owner.query('DROP INDEX identity.identity_username_normalized_unique');
      await db.owner.query(
        "DELETE FROM kernel.schema_migrations WHERE version='0032_identity_username_normalization.sql'",
      );
      await db.owner.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5),($1,$6,$7,$8,$5)',
        [installation, first, randomUUID(), names[0], hash, second, randomUUID(), names[1]],
      );
      const before = await fingerprint();
      let diagnostics = '';
      await assert.rejects(runTool('tools/db/migrate.mjs'), (error: unknown) => {
        if (
          typeof error !== 'object' ||
          error === null ||
          !('stderr' in error) ||
          typeof error.stderr !== 'string'
        )
          return false;
        diagnostics = error.stderr;
        assert.ok('code' in error && error.code === 1);
        return true;
      });
      assert.match(diagnostics, /Migration blocked: normalized username collisions exist/u);
      for (const secret of [...names, hash, 'synthetic collision fixture credential'])
        assert.equal(diagnostics.includes(secret), false);
      assert.equal(await fingerprint(), before);
      assert.equal(
        (
          await db.owner.query(
            "SELECT 1 FROM kernel.schema_migrations WHERE version='0032_identity_username_normalization.sql'",
          )
        ).rowCount,
        0,
      );
      assert.equal(
        (
          await db.owner.query<{ idx: string | null }>(
            "SELECT to_regclass('identity.identity_username_normalized_unique') AS idx",
          )
        ).rows[0]!.idx,
        null,
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM kernel.schema_migrations',
          )
        ).rows[0]!.n,
        31,
      );
    } finally {
      await db.owner.query(
        'DELETE FROM identity.account WHERE installation_id=$1 AND account_id=ANY($2::uuid[])',
        [installation, [first, second]],
      );
      await runTool('tools/db/migrate.mjs');
    }
  }));
