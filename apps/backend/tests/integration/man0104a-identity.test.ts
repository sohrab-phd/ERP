import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  IdentityError,
  hashPassword,
  normalizeUsername,
  validatePassword,
} from '../../src/modules/identity/index.js';
import { withDatabase, runTool } from '../support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../support/browser-harness.js';
import { installation } from '../support/receipt-harness.js';

const denied = (kind: string) => (error: unknown) =>
  error instanceof IdentityError && error.kind === kind;

void test('MAN0104A ASCII usernames and initial-password policy preserve the personal-password gate', () =>
  withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const admin = (await h.app.identity.login('receipt.act-sec', browserTestPassword)).token;
      assert.throws(() => validatePassword('12345'), denied('invalid'));
      assert.doesNotThrow(() => validatePassword('123456'));
      assert.doesNotThrow(() => validatePassword('x'.repeat(128)));
      assert.throws(() => validatePassword('x'.repeat(129)), denied('invalid'));
      for (const username of ['a', 'AbC019._-()*', 'a'.repeat(64)])
        assert.equal(normalizeUsername(`  ${username}  `), username);
      for (const username of ['', ' ', 'a b', 'a\tb', 'نام', 'ك', 'Ａ', 'é', 'a+', 'a'.repeat(65)])
        assert.equal(normalizeUsername(username), undefined);
      const response = await fetch(h.origin + '/identity/accounts', {
        method: 'POST',
        headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          username: '  Test._-()*12  ',
          displayName: 'کارمند آزمون',
          password: 'abcdef',
        }),
      });
      assert.equal(response.status, 201);
      const responseText = await response.text();
      assert.ok(!responseText.includes('abcdef'));
      const account = JSON.parse(responseText) as { accountId: string };
      const lookup = await h.app.identity.lookupAccount(admin, 'test._-()*12');
      assert.equal(lookup?.accountId, account.accountId);
      assert.equal(lookup?.username, 'Test._-()*12');
      const audit = await db.owner.query<{ details: string }>(
        'SELECT row_to_json(e)::text AS details FROM identity.security_event e WHERE target_person_id=$1',
        [lookup?.personId],
      );
      assert.ok(audit.rows.length > 0);
      assert.ok(audit.rows.every((row) => !row.details.includes('abcdef')));
      await assert.rejects(
        db.owner.query('UPDATE identity.account SET username=$1 WHERE account_id=$2', [
          'bad name',
          account.accountId,
        ]),
        (error: unknown) =>
          (error as { constraint?: string }).constraint === 'account_username_ascii_check',
      );
      await assert.rejects(
        h.app.identity.createAccount(admin, {
          username: 'TEST._-()*12',
          displayName: 'کارمند',
          password: 'abcdef',
        }),
        denied('conflict'),
      );
      for (const username of ['نام', 'a b', 'Ａ', 'x+']) {
        await assert.rejects(
          h.app.identity.createAccount(admin, {
            username,
            displayName: 'کارمند',
            password: 'abcdef',
          }),
          denied('invalid'),
        );
        await assert.rejects(h.app.identity.lookupAccount(admin, username), denied('invalid'));
        await assert.rejects(h.app.identity.login(username, 'abcdef'), denied('unauthenticated'));
      }
      await assert.rejects(
        h.app.identity.createAccount(admin, {
          username: 'five',
          displayName: 'کارمند',
          password: 'abcde',
        }),
        denied('invalid'),
      );
      const employee = (await h.app.identity.login('TEST._-()*12', 'abcdef')).token;
      assert.equal((await h.app.identity.session(employee)).passwordChangeRequired, true);
      await assert.rejects(
        h.app.identity.changePassword(employee, {
          currentPassword: 'abcdef',
          newPassword: '12345',
        }),
        denied('invalid'),
      );
      await assert.rejects(
        h.app.identity.changePassword(employee, {
          currentPassword: 'abcdef',
          newPassword: 'abcdef',
        }),
        denied('invalid'),
      );
      assert.equal((await h.app.identity.session(employee)).passwordChangeRequired, true);
      await h.app.identity.changePassword(employee, {
        currentPassword: 'abcdef',
        newPassword: '123456',
      });
      await assert.rejects(h.app.identity.session(employee), denied('unauthenticated'));
      await assert.rejects(
        h.app.identity.login('TEST._-()*12', 'abcdef'),
        denied('unauthenticated'),
      );
      const newSession = (await h.app.identity.login('TEST._-()*12', '123456')).token;
      assert.equal((await h.app.identity.session(newSession)).passwordChangeRequired, false);
      assert.equal(
        (await h.app.identity.listAccounts(admin, { search: 'کارمند آزمون' })).accounts.some(
          (row) => row.accountId === account.accountId,
        ),
        true,
      );
      assert.equal(
        (await h.app.identity.listAccounts(admin, { search: 'test._-()*12' })).accounts.some(
          (row) => row.accountId === account.accountId,
        ),
        true,
      );
      assert.equal(
        (await h.app.identity.listAccounts(admin, { search: 'Ｔｅｓｔ._-()*12' })).accounts.some(
          (row) => row.accountId === account.accountId,
        ),
        false,
      );
      await assert.rejects(
        h.app.identity.updateProfile(admin, {
          accountId: account.accountId,
          username: 'نام',
          displayName: 'کارمند',
        }),
        denied('invalid'),
      );
    } finally {
      await h.app.stop();
    }
  }));

void test('MAN0104A migration refuses existing incompatible names without changing them', () =>
  withDatabase(async (db) => {
    await db.owner.query(
      'ALTER TABLE identity.account DROP CONSTRAINT account_username_ascii_check',
    );
    await db.owner.query(
      "DELETE FROM kernel.schema_migrations WHERE version='0033_identity_username_ascii.sql'",
    );
    const id = randomUUID();
    await db.owner.query(
      "INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,'نام.قدیمی',$4)",
      [installation, id, randomUUID(), await hashPassword(browserTestPassword)],
    );
    try {
      await assert.rejects(runTool('tools/db/migrate.mjs'), (error: unknown) => {
        const stderr = (error as { stderr?: string }).stderr ?? '';
        assert.match(stderr, /existing usernames conflict with the approved ASCII policy/u);
        assert.ok(!stderr.includes('نام.قدیمی'));
        return true;
      });
      assert.equal(
        (
          await db.owner.query<{ username: string }>(
            'SELECT username FROM identity.account WHERE account_id=$1',
            [id],
          )
        ).rows[0]?.username,
        'نام.قدیمی',
      );
      assert.equal(
        (
          await db.owner.query(
            "SELECT 1 FROM kernel.schema_migrations WHERE version='0033_identity_username_ascii.sql'",
          )
        ).rowCount,
        0,
      );
    } finally {
      await db.owner.query('DELETE FROM identity.account WHERE account_id=$1', [id]);
      await runTool('tools/db/migrate.mjs');
    }
  }));
