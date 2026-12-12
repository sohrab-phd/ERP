import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  IdentityError,
  IdentityService,
  hashPassword,
  normalizeUsername,
} from '../../src/modules/identity/index.js';
import { PostgresIdentityStore } from '../../src/infrastructure/postgresql/identity-store.js';
import { withDatabase } from '../support/database-fixture.js';
import { browserHarness } from '../support/browser-harness.js';

const installation = '11111111-1111-4111-8111-111111111111';
const authority = '22222222-2222-4222-8222-222222222222';
const secret = 'synthetic administrator fixture password';
const rejected = (kind: string) => (error: unknown) =>
  error instanceof IdentityError && error.kind === kind;
void test('MAN0104 normalized usernames, concurrent uniqueness, first login and immutable identities', () =>
  withDatabase(async (db) => {
    const adminId = randomUUID(),
      adminPerson = randomUUID();
    await db.owner.query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
      [installation, adminId, adminPerson, 'fixture.admin', await hashPassword(secret)],
    );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role) VALUES($1,$2,$3,'ACT-SEC')",
      [installation, adminId, authority],
    );
    const store = new PostgresIdentityStore(db.runtime);
    const service = new IdentityService(store, db.transactions, installation, authority);
    const admin = (await service.login('FIXTURE.ADMIN', secret)).token;
    for (const [input, expected] of [
      ['  Reza.2  ', 'Reza.2'],
      ['A', 'A'],
      ['a_(b)*-2', 'a_(b)*-2'],
      ['7', '7'],
      ['a', 'a'],
    ] as const)
      assert.equal(normalizeUsername(input), expected);
    for (const invalid of [
      '',
      '   ',
      'a\u200b',
      'a\u0000',
      'x'.repeat(65),
      '\u0301',
      '😎',
      'مریم.۲',
      'Ａ',
      'ا\u0654',
      '!',
      'نام،۱',
    ])
      assert.equal(normalizeUsername(invalid), undefined);
    assert.equal(normalizeUsername('a\u00a0b'), undefined);
    const first = await service.createAccount(admin, {
      username: '  Test.name  ',
      displayName: 'کارمند آزمایشی',
      password: secret,
    });
    const account = await service.lookupAccount(admin, 'test.name');
    assert.equal(account?.accountId, first.accountId);
    assert.notEqual(account?.personId, adminPerson);
    assert.equal(account?.enabled, true);
    assert.equal(account?.passwordChangeRequired, true);
    assert.deepEqual(account?.grants, []);
    const token = (await service.login('TEST.name', secret)).token;
    await assert.rejects(service.context(token, 'ACT-PROC'), rejected('forbidden'));
    await assert.rejects(
      service.changePassword(token, { currentPassword: secret, newPassword: secret }),
      rejected('invalid'),
    );
    assert.equal((await service.session(token)).passwordChangeRequired, true);
    await service.changePassword(token, {
      currentPassword: secret,
      newPassword: 'synthetic employee private password',
    });
    await assert.rejects(service.session(token), rejected('unauthenticated'));
    await assert.rejects(service.login('Test.name', secret), rejected('unauthenticated'));
    assert.ok((await service.login('test.name', 'synthetic employee private password')).token);
    const hits = await service.listAccounts(admin, { search: 'TEST.name' });
    assert.equal(hits.accounts.length, 1);
    assert.equal(
      (await service.listAccounts(admin, { search: '  ＴＥＳＴ.name  ' })).accounts.length,
      0,
    );
    await service.updateProfile(admin, {
      accountId: first.accountId,
      username: '  USER-alef  ',
      displayName: 'کارمند',
    });
    assert.equal((await service.lookupAccount(admin, 'user-alef'))?.personId, account?.personId);
    let reach!: () => void, release!: () => void;
    const reached = new Promise<void>((resolve) => {
      reach = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalAccount = store.account.bind(store);
    let armed = true;
    store.account = async (tx, inst, id) => {
      if (armed && id === first.accountId) {
        armed = false;
        reach();
        await held;
      }
      return originalAccount(tx, inst, id);
    };
    const racingLogin = service.login('USER-alef', 'synthetic employee private password');
    await reached;
    await service.updateProfile(admin, {
      accountId: first.accountId,
      username: 'renamed-final',
      displayName: 'کارمند',
    });
    release();
    await assert.rejects(racingLogin, rejected('unauthenticated'));
    assert.ok((await service.login('RENAMED-FINAL', 'synthetic employee private password')).token);
    store.account = originalAccount;
    await assert.rejects(
      service.createAccount(admin, {
        username: 'RENAMED-FINAL',
        displayName: 'دیگری',
        password: secret,
      }),
      rejected('conflict'),
    );
    const attempts = await Promise.allSettled([
      service.createAccount(admin, { username: 'Concurrent', displayName: 'یک', password: secret }),
      service.createAccount(admin, { username: 'concurrent', displayName: 'دو', password: secret }),
    ]);
    assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(
      attempts.filter((x) => x.status === 'rejected' && rejected('conflict')(x.reason)).length,
      1,
    );
    await assert.rejects(
      service.createAccount(admin, { username: 'valid', displayName: '', password: secret }),
      rejected('invalid'),
    );
    await assert.rejects(
      service.createAccount(admin, { username: 'valid', displayName: 'نام', password: 'short' }),
      rejected('invalid'),
    );
    const rows = await db.owner.query<{ safe_details: unknown }>(
      "SELECT safe_details FROM identity.security_event WHERE kind='ACCOUNT_CREATED'",
    );
    assert.equal(JSON.stringify(rows.rows).includes(secret), false);
  }));

void test('MAN0104 HTTP creation denies unauthorized and malformed input without credential disclosure', () =>
  withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const admin = h.client('ACT-SEC'),
        worker = h.client('ACT-WH');
      await admin.login();
      await worker.login();
      const call = (client: typeof admin, value: unknown) =>
        fetch(h.origin + '/ui-api/identity/accounts', {
          method: 'POST',
          headers: {
            'x-erp-browser': '1',
            'sec-fetch-site': 'same-origin',
            origin: h.origin,
            cookie: client.cookie,
            'x-erp-csrf': client.csrf,
            'content-type': 'application/json',
          },
          body: JSON.stringify(value),
        });
      const valid = { username: 'new.user', displayName: 'کارمند', password: secret };
      assert.equal((await call(worker, valid)).status, 403);
      for (const value of [
        { username: 'x', displayName: 'نام' },
        { username: 'x', displayName: 'نام', password: 4 },
        { ...valid, personId: randomUUID() },
        { ...valid, extra: true },
      ])
        assert.equal((await call(admin, value)).status, 400);
      const response = await call(admin, valid);
      assert.equal(response.status, 201);
      const payload = JSON.stringify(await response.json());
      assert.equal(payload.includes(secret), false);
      assert.equal(payload.includes('password'), false);
      const events = await db.owner.query(
        "SELECT safe_details::text FROM identity.security_event WHERE kind='ACCOUNT_CREATED'",
      );
      assert.equal(JSON.stringify(events.rows).includes(secret), false);
    } finally {
      await h.app.stop();
    }
  }));

void test('MAN0104 migration rejects normalized collisions before changing data', () =>
  withDatabase(async (db) => {
    const c = await db.owner.connect();
    try {
      await c.query('BEGIN');
      await c.query('DROP INDEX identity.identity_username_normalized_unique');
      const hash = await hashPassword(secret);
      await c.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5),($1,$6,$7,$8,$5)',
        [
          installation,
          randomUUID(),
          randomUUID(),
          'Existing',
          hash,
          randomUUID(),
          randomUUID(),
          'existing',
        ],
      );
      const migration = await readFile(
        'database/migrations/0032_identity_username_normalization.sql',
        'utf8',
      );
      await assert.rejects(
        c.query(migration),
        (error: unknown) =>
          typeof error === 'object' && error !== null && 'code' in error && error.code === 'P0001',
      );
      await c.query('ROLLBACK');
      assert.equal(
        (
          await c.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM identity.account WHERE installation_id=$1',
            [installation],
          )
        ).rows[0]!.n,
        0,
      );
      assert.equal(
        (
          await c.query<{ idx: string }>(
            "SELECT to_regclass('identity.identity_username_normalized_unique') AS idx",
          )
        ).rows[0]!.idx,
        'identity.identity_username_normalized_unique',
      );
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
  }));
