import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { IdentityService, IdentityError, hashPassword } from '../../src/modules/identity/index.js';
import { PostgresIdentityStore } from '../../src/infrastructure/postgresql/identity-store.js';
import { withDatabase, type DatabaseFixture } from '../support/database-fixture.js';
const installation = '11111111-1111-4111-8111-111111111111';
const scope = '22222222-2222-4222-8222-222222222222';
const password = 'synthetic administrator fixture password';
let hash: Promise<string> | undefined;
const rejected = (kind: string) => (error: unknown) =>
  error instanceof IdentityError && error.kind === kind;
async function setup(db: DatabaseFixture) {
  hash ??= hashPassword(password);
  const adminId = randomUUID(),
    userId = randomUUID(),
    personId = randomUUID();
  await db.owner.query(
    'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5),($1,$6,$7,$8,$5)',
    [
      installation,
      adminId,
      randomUUID(),
      'fixture.admin',
      await hash,
      userId,
      personId,
      'fixture.worker',
    ],
  );
  await db.owner.query(
    "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role) VALUES($1,$2,$3,'ACT-SEC'),($1,$4,$3,'ACT-PROC')",
    [installation, adminId, scope, userId],
  );
  const service = new IdentityService(
    new PostgresIdentityStore(db.runtime),
    db.transactions,
    installation,
    scope,
  );
  return {
    service,
    adminId,
    userId,
    personId,
    admin: (await service.login('fixture.admin', password)).token,
    user: (await service.login('fixture.worker', password)).token,
  };
}
void test('MAN01 directory, stable profile attribution and session visibility/termination', () =>
  withDatabase(async (db) => {
    const { service, admin, userId, personId, user } = await setup(db);
    const before = await service.listAccounts(admin, {});
    assert.equal(before.counts.total, 2);
    assert.equal(before.counts.activeSessions, 2);
    assert.ok(before.accounts.every((a) => a.lastLoginAt instanceof Date));
    await assert.rejects(service.listAccounts(user, {}), rejected('forbidden'));
    await service.updateProfile(admin, {
      accountId: userId,
      username: 'fixture.renamed',
      displayName: 'Factory employee',
    });
    const account = await service.lookupAccount(admin, 'fixture.renamed');
    assert.equal(account?.personId, personId);
    assert.equal(account?.displayName, 'Factory employee');
    assert.equal((await service.listAccounts(admin, { search: 'employee' })).accounts.length, 1);
    const history = await service.accountHistory(admin, userId);
    assert.equal(history.sessions.length, 1);
    assert.ok(history.events.some((e) => e.event === 'ACCOUNT_UPDATED'));
    assert.ok(!JSON.stringify(history).includes('token_digest'));
    assert.ok(!JSON.stringify(history).includes(user));
    await service.revokeSessionId(admin, userId, history.sessions[0]!.sessionId);
    await assert.rejects(service.session(user), rejected('unauthenticated'));
    const denied = await db.runtime.query<{ allowed: boolean }>(
      "SELECT has_table_privilege(current_user,'identity.security_event','DELETE') AS allowed",
    );
    assert.equal(denied.rows[0]!.allowed, false);
  }));
void test('MAN01 account lifecycle protects last admin and revokes sessions on lock/deactivation', () =>
  withDatabase(async (db) => {
    const { service, admin, userId, user, adminId } = await setup(db);
    await assert.rejects(
      service.setAccountState(admin, { accountId: adminId, enabled: true, locked: true }),
      rejected('conflict'),
    );
    await service.setAccountState(admin, { accountId: userId, enabled: true, locked: true });
    const lockAudit = await db.owner.query<{ safe_details: unknown }>(
      "SELECT safe_details FROM identity.security_event WHERE kind='ACCOUNT_STATE_CHANGED' ORDER BY occurred_at DESC LIMIT 1",
    );
    assert.deepEqual(lockAudit.rows[0]!.safe_details, { enabled: true, locked: true });
    await assert.rejects(service.session(user), rejected('unauthenticated'));
    await assert.rejects(service.login('fixture.worker', password), rejected('unauthenticated'));
    assert.equal((await service.listAccounts(admin, { status: 'locked' })).accounts.length, 1);
    await service.setAccountState(admin, { accountId: userId, enabled: true, locked: false });
    const next = (await service.login('fixture.worker', password)).token;
    await service.setAccountState(admin, { accountId: userId, enabled: false, locked: false });
    await assert.rejects(service.session(next), rejected('unauthenticated'));
    await service.setAccountState(admin, { accountId: userId, enabled: true, locked: false });
    assert.ok((await service.login('fixture.worker', password)).token);
  }));
void test('MAN01 enrollment/recovery fail closed, forced change gates reads/writes, escalation denied', () =>
  withDatabase(async (db) => {
    const { service, admin, userId, user, adminId } = await setup(db);
    await assert.rejects(
      service.resetPassword(admin, userId, 'another synthetic fixture password'),
      rejected('conflict'),
    );
    assert.ok((await service.session(user)).accountId);
    await service.resetPassword(admin, userId);
    await assert.rejects(service.session(user), rejected('unauthenticated'));
    const forced = (await service.login('fixture.worker', password)).token;
    assert.equal((await service.session(forced)).passwordChangeRequired, true);
    await assert.rejects(service.context(forced, 'ACT-PROC'), rejected('forbidden'));
    await assert.rejects(service.salesReader(forced), rejected('forbidden'));
    await service.changePassword(forced, {
      currentPassword: password,
      newPassword: 'changed personal fixture password',
    });
    assert.ok(
      await service.context(
        (await service.login('fixture.worker', 'changed personal fixture password')).token,
        'ACT-PROC',
      ),
    );
    await assert.rejects(
      service.setGrant(admin, { accountId: adminId, actorRole: 'ACT-PROC', enabled: true }),
      rejected('forbidden'),
    );
    await assert.rejects(
      service.setGrant(admin, { accountId: userId, actorRole: 'ACT-SEC', enabled: true }),
      rejected('forbidden'),
    );
    // Historical pending enrollments predate the current account-creation flow.
    const pending = { accountId: randomUUID() };
    await db.owner.query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash,display_name,enabled,enrollment_pending) VALUES($1,$2,$3,$4,$5,$6,false,true)',
      [
        installation,
        pending.accountId,
        randomUUID(),
        'fixture.pending',
        await hash,
        'Initial registration',
      ],
    );
    assert.equal((await service.lookupAccount(admin, 'fixture.pending'))?.enrollmentPending, true);
    await assert.rejects(service.login('fixture.pending', password), rejected('unauthenticated'));
    await assert.rejects(
      service.setAccountState(admin, {
        accountId: pending.accountId,
        enabled: true,
        locked: false,
      }),
      rejected('conflict'),
    );
    await assert.rejects(
      service.setGrant(admin, {
        accountId: pending.accountId,
        actorRole: 'ACT-PROC',
        enabled: true,
      }),
      rejected('conflict'),
    );
    assert.equal(
      (await service.requestCredentialProcedure(admin, pending.accountId, true)).status,
      'blocked-custodian-not-provisioned',
    );
    assert.equal(
      (await service.requestCredentialProcedure(admin, userId, false)).status,
      'blocked-custodian-not-provisioned',
    );
    const history = await service.accountHistory(admin, pending.accountId);
    assert.ok(history.events.some((e) => e.event === 'ACCOUNT_ACTIVATION_REQUESTED'));
    assert.ok(!JSON.stringify(history).includes(password));
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role) VALUES($1,$2,$3,'ACT-PROC')",
      [installation, adminId, scope],
    );
    assert.equal(await service.canExecuteBusiness(await service.context(admin, 'ACT-PROC')), false);
  }));

void test('MAN01 new account mutations roll back state and session changes if audit cannot persist', () =>
  withDatabase(async (db) => {
    const { service, admin, userId, user } = await setup(db);
    await db.owner.query(
      "CREATE FUNCTION identity.fail_man01_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'synthetic administrator audit failure'; END$$",
    );
    await db.owner.query(
      'CREATE TRIGGER fail_man01_audit BEFORE INSERT ON identity.security_event FOR EACH ROW EXECUTE FUNCTION identity.fail_man01_audit()',
    );
    try {
      await assert.rejects(
        service.updateProfile(admin, {
          accountId: userId,
          username: 'fixture.changed',
          displayName: 'Changed',
        }),
        rejected('busy'),
      );
      await assert.rejects(
        service.setAccountState(admin, { accountId: userId, enabled: true, locked: true }),
        rejected('busy'),
      );
      await assert.rejects(service.resetPassword(admin, userId), rejected('busy'));
      await assert.rejects(
        service.requestCredentialProcedure(admin, userId, false),
        rejected('busy'),
      );
      const state = await db.owner.query<{
        username: string;
        locked: boolean;
        password_change_required: boolean;
      }>(
        'SELECT username,locked,password_change_required FROM identity.account WHERE installation_id=$1 AND account_id=$2',
        [installation, userId],
      );
      assert.deepEqual(state.rows[0], {
        username: 'fixture.worker',
        locked: false,
        password_change_required: false,
      });
      assert.ok(
        (
          await db.runtime.query(
            'SELECT 1 FROM identity.session WHERE installation_id=$1 AND account_id=$2 AND revoked_at IS NULL',
            [installation, userId],
          )
        ).rowCount,
      );
    } finally {
      await db.owner.query('DROP TRIGGER fail_man01_audit ON identity.security_event');
      await db.owner.query('DROP FUNCTION identity.fail_man01_audit()');
    }
    assert.equal((await service.session(user)).accountId, userId);
  }));
void test('MAN01 removing administrator role cannot turn that identity into a business operator', () =>
  withDatabase(async (db) => {
    const { service, admin, userId } = await setup(db);
    await service.setGrant(admin, { accountId: userId, actorRole: 'ACT-PROC', enabled: false });
    await service.setGrant(admin, { accountId: userId, actorRole: 'ACT-SEC', enabled: true });
    await service.setGrant(admin, { accountId: userId, actorRole: 'ACT-SEC', enabled: false });
    await assert.rejects(
      service.setGrant(admin, { accountId: userId, actorRole: 'ACT-PROC', enabled: true }),
      rejected('forbidden'),
    );
    const row = await db.owner.query<{ administrator_restricted: boolean }>(
      'SELECT administrator_restricted FROM identity.account WHERE installation_id=$1 AND account_id=$2',
      [installation, userId],
    );
    assert.equal(row.rows[0]!.administrator_restricted, true);
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role) VALUES($1,$2,$3,'ACT-PROC')",
      [installation, userId, scope],
    );
    const token = (await service.login('fixture.worker', password)).token;
    assert.equal(await service.canExecuteBusiness(await service.context(token, 'ACT-PROC')), false);
  }));

void test('MAN01 revoking an absent administrator grant does not restrict an ordinary business user', () =>
  withDatabase(async (db) => {
    const { service, admin, userId, user } = await setup(db);
    const businessActor = await service.context(user, 'ACT-PROC');
    assert.equal(await service.canExecuteBusiness(businessActor), true);
    await service.setGrant(admin, {
      accountId: userId,
      actorRole: 'ACT-SEC',
      enabled: false,
    });
    const account = await service.lookupAccount(admin, 'fixture.worker');
    assert.equal(account?.effectivePermissions.businessCommandsDenied, false);
    assert.ok(account?.grants.some((grant) => grant.actorRole === 'ACT-PROC'));
    assert.equal(await service.canExecuteBusiness(businessActor), true);
  }));

void test('MAN01 revoking a bootstrapped actual administrator also preserves the permanent business restriction', () =>
  withDatabase(async (db) => {
    const { service, admin, userId, adminId } = await setup(db);
    await service.setGrant(admin, { accountId: userId, actorRole: 'ACT-PROC', enabled: false });
    await service.setGrant(admin, { accountId: userId, actorRole: 'ACT-SEC', enabled: true });
    const second = (await service.login('fixture.worker', password)).token;
    await service.setGrant(second, { accountId: adminId, actorRole: 'ACT-SEC', enabled: false });
    await assert.rejects(
      service.setGrant(second, { accountId: adminId, actorRole: 'ACT-PROC', enabled: true }),
      rejected('forbidden'),
    );
    assert.equal(
      (await service.lookupAccount(second, 'fixture.admin'))?.effectivePermissions
        .businessCommandsDenied,
      true,
    );
  }));

void test('MAN01 display settings persist only approved values, require an administrator and audit atomically', () =>
  withDatabase(async (db) => {
    const { service, admin, user } = await setup(db);
    assert.deepEqual(await service.portalSettings(admin), { supervisionPageSize: 30 });
    await assert.rejects(service.portalSettings(user, 10), rejected('forbidden'));
    for (const value of [0, 11, 100, Number.NaN, 20.5])
      await assert.rejects(service.portalSettings(admin, value), rejected('invalid'));
    assert.deepEqual(await service.portalSettings(admin, 20), { supervisionPageSize: 20 });
    assert.deepEqual(await service.portalSettings(admin), { supervisionPageSize: 20 });
    const audit = await db.owner.query<{ safe_details: unknown }>(
      "SELECT safe_details FROM identity.security_event WHERE kind='APPLICATION_SETTINGS_CHANGED'",
    );
    assert.deepEqual(
      audit.rows.map((row) => row.safe_details),
      [{ supervisionPageSize: 20 }],
    );
    await db.owner.query(
      "CREATE FUNCTION identity.fail_man01_setting_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'synthetic settings audit failure'; END$$",
    );
    await db.owner.query(
      'CREATE TRIGGER fail_man01_setting_audit BEFORE INSERT ON identity.security_event FOR EACH ROW EXECUTE FUNCTION identity.fail_man01_setting_audit()',
    );
    try {
      await assert.rejects(service.portalSettings(admin, 50), rejected('busy'));
    } finally {
      await db.owner.query('DROP TRIGGER fail_man01_setting_audit ON identity.security_event');
      await db.owner.query('DROP FUNCTION identity.fail_man01_setting_audit()');
    }
    assert.deepEqual(await service.portalSettings(admin), { supervisionPageSize: 20 });
    const count = await db.owner.query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM identity.security_event WHERE kind='APPLICATION_SETTINGS_CHANGED'",
    );
    assert.equal(count.rows[0]!.count, 1);
  }));
