import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  IdentityError,
  hashPassword,
  normalizeUsername,
} from '../../src/modules/identity/index.js';
import { runTool, withDatabase } from '../support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../support/browser-harness.js';
import { installation, receiptCommand } from '../support/receipt-harness.js';

const denied = (kind: string) => (error: unknown) =>
  error instanceof IdentityError && error.kind === kind;

void test('MAN0104 legacy pending identity survives normalization migration and recovery stays custodian-blocked', () =>
  withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const { token } = await h.app.identity.login('receipt.act-sec', browserTestPassword);
      const accountId = randomUUID(),
        personId = randomUUID();
      const legacyPassword = 'synthetic legacy pending private credential';
      await db.owner.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash,display_name,enabled,locked,enrollment_pending,password_change_required) VALUES($1,$2,$3,$4,$5,$6,false,true,true,true)',
        [
          installation,
          accountId,
          personId,
          'legacy.pending',
          await hashPassword(legacyPassword),
          'کارمند منتظر فعال‌سازی',
        ],
      );
      const fingerprint = async () => {
        const rows = await db.owner.query<{ value: string }>(
          'SELECT row_to_json(a)::text AS value FROM identity.account a WHERE installation_id=$1 AND account_id=$2',
          [installation, accountId],
        );
        assert.equal(rows.rowCount, 1);
        // A failure prints only a digest, never the existing credential hash.
        return createHash('sha256').update(rows.rows[0]!.value).digest('hex');
      };
      const before = await fingerprint();
      const client = await db.owner.connect();
      try {
        await client.query('BEGIN');
        await client.query('DROP INDEX identity.identity_username_normalized_unique');
        await client.query(
          'ALTER TABLE identity.account DROP CONSTRAINT account_username_ascii_check',
        );
        await client.query('ALTER TABLE identity.account DROP CONSTRAINT account_username_check');
        await client.query(
          "ALTER TABLE identity.account ADD CONSTRAINT account_username_check CHECK(username ~ '^[a-z0-9][a-z0-9._-]{2,63}$')",
        );
        await client.query(
          "DELETE FROM kernel.schema_migrations WHERE version IN ('0032_identity_username_normalization.sql','0033_identity_username_ascii.sql')",
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      // Reconstitute only this disposable fixture's pre-0032 schema/ledger, then
      // exercise the real root CLI rather than applying raw SQL in isolation.
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM kernel.schema_migrations',
          )
        ).rows[0]!.n,
        31,
      );
      const applied = await runTool('tools/db/migrate.mjs');
      assert.deepEqual(
        (JSON.parse(applied.stdout) as { migrationVersions: string[] }).migrationVersions,
        ['0032_identity_username_normalization.sql', '0033_identity_username_ascii.sql'],
      );
      const ledger = await db.owner.query<{ sha256: string }>(
        "SELECT sha256 FROM kernel.schema_migrations WHERE version='0032_identity_username_normalization.sql'",
      );
      const bytes = await readFile('database/migrations/0032_identity_username_normalization.sql');
      assert.equal(ledger.rows[0]!.sha256, createHash('sha256').update(bytes).digest('hex'));
      assert.deepEqual(
        (
          JSON.parse((await runTool('tools/db/migrate.mjs')).stdout) as {
            migrationVersions: string[];
          }
        ).migrationVersions,
        [],
      );
      assert.equal(
        await fingerprint(),
        before,
        'Migration must preserve every legacy account column',
      );
      const current = await h.app.identity.lookupAccount(token, 'LEGACY.PENDING');
      assert.equal(current?.accountId, accountId);
      assert.equal(current?.personId, personId);
      assert.equal(current?.enrollmentPending, true);
      assert.equal(current?.enabled, false);
      await assert.rejects(
        h.app.identity.login('legacy.pending', legacyPassword),
        denied('unauthenticated'),
      );
      await assert.rejects(
        h.app.identity.setAccountState(token, { accountId, enabled: true, locked: false }),
        denied('conflict'),
      );
      await assert.rejects(
        h.app.identity.resetPassword(
          token,
          accountId,
          'synthetic forbidden administrator replacement',
        ),
        denied('conflict'),
      );
      for (const activation of [true, false]) {
        assert.deepEqual(
          await h.app.identity.requestCredentialProcedure(token, accountId, activation),
          { status: 'blocked-custodian-not-provisioned' },
        );
      }
      assert.equal(
        await fingerprint(),
        before,
        'Blocked activation/recovery cannot mutate legacy credentials, identity or state',
      );
      assert.equal(
        (
          await db.owner.query(
            'SELECT 1 FROM identity.session WHERE installation_id=$1 AND account_id=$2',
            [installation, accountId],
          )
        ).rowCount,
        0,
      );
      const audits = await db.owner.query<{
        kind: string;
        actor_person_id: string;
        target_person_id: string;
        safe_details: unknown;
      }>(
        'SELECT kind,actor_person_id,target_person_id,safe_details FROM identity.security_event WHERE installation_id=$1 AND target_person_id=$2 ORDER BY occurred_at,event_id',
        [installation, personId],
      );
      assert.deepEqual(
        audits.rows.map((row) => row.kind),
        ['ACCOUNT_ACTIVATION_REQUESTED', 'PASSWORD_RECOVERY_REQUESTED'],
      );
      assert.ok(
        audits.rows.every((row) => row.actor_person_id && row.target_person_id === personId),
      );
      assert.ok(!JSON.stringify(audits.rows).includes(legacyPassword));
      assert.ok(!JSON.stringify(audits.rows).includes('password_hash'));
    } finally {
      await h.app.stop();
    }
  }));

void test('MAN0104 first-change gate denies an otherwise authorized real Warehouse write and admits it after personal change', () =>
  withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const admin = (await h.app.identity.login('receipt.act-sec', browserTestPassword)).token;
      const account = await h.app.identity.createAccount(admin, {
        username: 'forced.warehouse',
        displayName: 'کارمند انبار آزمون',
        password: browserTestPassword,
      });
      await h.app.identity.setGrant(admin, {
        accountId: account.accountId,
        actorRole: 'ACT-WH',
        enabled: true,
      });
      const before = await h.app.identity.lookupAccount(admin, 'forced.warehouse');
      assert.ok(
        before?.grants.some((grant) => grant.actorRole === 'ACT-WH' && grant.customerScope === ''),
      );
      const first = (await h.app.identity.login('forced.warehouse', browserTestPassword)).token;
      await assert.rejects(h.app.identity.context(first, 'ACT-WH'), denied('forbidden'));
      const command = receiptCommand();
      const post = (token: string) =>
        fetch(h.origin + '/receipts/post', {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(command),
        });
      assert.equal((await post(first)).status, 403);
      assert.equal(
        (
          await db.owner.query('SELECT 1 FROM inventory.ledger WHERE installation_id=$1', [
            installation,
          ])
        ).rowCount,
        0,
      );
      await h.app.identity.changePassword(first, {
        currentPassword: browserTestPassword,
        newPassword: 'synthetic employee chosen Warehouse password',
      });
      await assert.rejects(h.app.identity.session(first), denied('unauthenticated'));
      const second = (
        await h.app.identity.login(
          'forced.warehouse',
          'synthetic employee chosen Warehouse password',
        )
      ).token;
      const actor = await h.app.identity.context(second, 'ACT-WH');
      assert.equal(await h.app.identity.canExecuteBusiness(actor), true);
      const response = await post(second);
      assert.equal(response.status, 200);
      const result = (await response.json()) as { status: string; result: { outcome: string } };
      assert.equal(result.status, 'completed');
      assert.equal(result.result.outcome, 'accepted');
      const after = await h.app.identity.lookupAccount(admin, 'forced.warehouse');
      assert.equal(after?.personId, before?.personId);
      assert.deepEqual(after?.grants, before?.grants);
      assert.equal(
        (
          await db.owner.query<{ kg: string }>(
            'SELECT sum(on_hand_delta)::text AS kg FROM inventory.ledger WHERE installation_id=$1',
            [installation],
          )
        ).rows[0]!.kg,
        '11',
      );
    } finally {
      await h.app.stop();
    }
  }));

void test('MAN0104A approved punctuation is literal and non-ASCII username variants are rejected', () =>
  withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const { token } = await h.app.identity.login('receipt.act-sec', browserTestPassword);
      const punctuation = Array.from({ length: 95 }, (_, index) =>
        String.fromCharCode(index + 32),
      ).filter((character) => !/[A-Za-z0-9 ]/u.test(character));
      for (const character of [...punctuation, ...'،؛؟٪٫٬']) {
        assert.equal(
          normalizeUsername(`u${character}1`),
          '._-()*'.includes(character) ? `u${character}1` : undefined,
        );
      }
      for (const invalid of [
        '  ＡＢＣ．۱۲۳  ',
        'حساب.ﮐ',
        'ا\u0654',
        'a b',
        'a\tb',
        'a\nb',
        'a\u200cb',
        'a\u200db',
        'a\u202eb',
        'a\u200fb',
        'a\u00a0b',
      ]) {
        assert.equal(normalizeUsername(invalid), undefined);
      }
      const names = [
        'literal_name',
        'literal.name',
        'literal-name',
        'literal(name)',
        'literal*name',
      ];
      const identities = new Map<string, string>();
      for (const username of names) {
        const created = await h.app.identity.createAccount(token, {
          username,
          displayName: 'کارمند آزمون',
          password: browserTestPassword,
        });
        identities.set(username, created.accountId);
        assert.equal(
          (await h.app.identity.lookupAccount(token, username))?.accountId,
          created.accountId,
        );
        const login = await h.app.identity.login(username, browserTestPassword);
        assert.equal((await h.app.identity.session(login.token)).accountId, created.accountId);
      }
      assert.equal(new Set(identities.values()).size, names.length);
      const literal = await h.app.identity.listAccounts(token, { search: '_name' });
      assert.deepEqual(
        literal.accounts.map((account) => account.accountId),
        [identities.get('literal_name')],
      );
      for (const username of names) {
        assert.deepEqual(
          (await h.app.identity.listAccounts(token, { search: username })).accounts.map(
            (account) => account.accountId,
          ),
          [identities.get(username)],
        );
      }
      await assert.rejects(
        h.app.identity.createAccount(token, {
          username: 'LITERAL_NAME',
          displayName: 'تکراری',
          password: browserTestPassword,
        }),
        denied('conflict'),
      );
    } finally {
      await h.app.stop();
    }
  }));
