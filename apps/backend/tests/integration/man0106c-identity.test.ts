import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { IdentityService, IdentityError, hashPassword } from '../../src/modules/identity/index.js';
import { PostgresIdentityStore } from '../../src/infrastructure/postgresql/identity-store.js';
import { withDatabase } from '../support/database-fixture.js';
const installation = '11111111-1111-4111-8111-111111111111';
const secret = 'synthetic staff initial password';
void test('MAN0106D browser role markers reflect organizational grants and current sessions', () =>
  withDatabase(async (db) => {
    const hash = await hashPassword(secret);
    const service = new IdentityService(new PostgresIdentityStore(db.runtime, () => Promise.resolve([])), db.transactions, installation, installation);
    for (const [role, field] of [['ACT-SALES','hasCustomerSales'], ['ACT-SHIP','hasCustomerShipping'], ['ACT-PLAN','hasCustomerPlanning'], ['ACT-OP','hasCustomerExecution']] as const) {
      const id = randomUUID(), person = randomUUID(), username = `marker.${role.toLowerCase()}`;
      await db.owner.query('INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)', [installation,id,person,username,hash]);
      await db.owner.query("INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,'')", [installation,id,role]);
      const token = (await service.login(username, secret)).token;
      const projection = await service.browserSelf(token);
      assert.equal(projection[field], true);
      if (role === 'ACT-OP') assert.deepEqual(projection.executionStations, []);
      await service.logout(token);
      await assert.rejects(service.browserSelf(token));
    }
  }));
void test('MAN0106C staff role grants authorize request customers without action-role escalation', () =>
  withDatabase(async (db) => {
    const admin = randomUUID(),
      person = randomUUID();
    await db.owner.query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
      [installation, admin, person, 'staff.admin', await hashPassword(secret)],
    );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role) VALUES($1,$2,$1,'ACT-SEC')",
      [installation, admin],
    );
    const service = new IdentityService(
      new PostgresIdentityStore(db.runtime),
      db.transactions,
      installation,
      installation,
    );
    const token = (await service.login('staff.admin', secret)).token;
    const manyCustomers = Array.from({ length: 257 }, () => ({ customerId: randomUUID() })).sort(
      (a, b) => a.customerId.localeCompare(b.customerId),
    );
    const boundedService = new IdentityService(
      new PostgresIdentityStore(db.runtime, (_i, _a, after, take) =>
        Promise.resolve(manyCustomers.filter((c) => !after || c.customerId > after).slice(0, take)),
      ),
      db.transactions,
      installation,
      installation,
    );
    const projection = await boundedService.browserSelf(token);
    assert.equal(projection.traceScopes?.length, 256);
    assert.equal(projection.traceScopesHasMore, true);
    const first = await boundedService.traceCustomers(token);
    assert.equal(first.customers.length, 50);
    const second = await boundedService.traceCustomers(token, first.nextAfterId!);
    assert.equal(second.customers.length, 50);
    assert.ok(second.customers.every((c) => c.customerId > first.nextAfterId!));
    const foreignService = new IdentityService(
      new PostgresIdentityStore(db.runtime),
      db.transactions,
      randomUUID(),
      installation,
    );
    await assert.rejects(foreignService.traceCustomers(token));
    const user = await service.createAccount(token, {
      username: 'staff.employee',
      displayName: 'کارمند',
      password: 'abcdef',
    });
    await service.setGrant(token, {
      accountId: user.accountId,
      actorRole: 'ACT-SALES',
      enabled: true,
    });
    const initial = (await service.login('staff.employee', 'abcdef')).token;
    await service.changePassword(initial, { currentPassword: 'abcdef', newPassword: 'uvwxyz' });
    const staff = (await service.login('staff.employee', 'uvwxyz')).token;
    for (const customer of [randomUUID(), randomUUID()]) {
      const context = await service.context(staff, 'ACT-SALES', customer);
      assert.equal(context.customerScope, customer);
      assert.equal(await service.isCurrent(context), true);
    }
    await assert.rejects(
      service.context(staff, 'ACT-PLAN', randomUUID()),
      (e: unknown) => e instanceof IdentityError && e.kind === 'forbidden',
    );
    await assert.rejects(
      service.setGrant(token, {
        accountId: user.accountId,
        actorRole: 'ACT-SALES',
        customerScope: randomUUID(),
        enabled: true,
      }),
      (e: unknown) => e instanceof IdentityError && e.kind === 'invalid',
    );
    await assert.rejects(
      service.setGrant(token, { accountId: user.accountId, actorRole: 'ACT-CUST', enabled: true }),
      (e: unknown) => e instanceof IdentityError && e.kind === 'invalid',
    );
    await service.setGrant(token, {
      accountId: user.accountId,
      actorRole: 'ACT-FIN',
      enabled: true,
      replaceRole: true,
      expectedRole: 'ACT-SALES',
    });
    await assert.rejects(
      boundedService.traceCustomers((await service.login('staff.employee', 'uvwxyz')).token),
    );
    await service.setGrant(token, {
      accountId: user.accountId,
      actorRole: 'ACT-FIN',
      enabled: false,
    });
    await assert.rejects(service.session(staff));
  }));
void test('MAN0106C migration merges staff scopes, preserves identities and rejects customer accounts', () =>
  withDatabase(async (db) => {
    const sql = await readFile('database/migrations/0035_identity_staff_organization.sql', 'utf8');
    await db.owner.query(
      'ALTER TABLE identity.role_grant DROP CONSTRAINT role_grant_staff_organization_check',
    );
    const account = randomUUID(),
      person = randomUUID(),
      hash = await hashPassword(secret);
    await db.owner.query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
      [installation, account, person, 'legacy.staff', hash],
    );
    for (const customer of [randomUUID(), randomUUID()])
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-OP',$3)",
        [installation, account, customer],
      );
    await db.owner.query('BEGIN');
    await db.owner.query(sql);
    await db.owner.query('COMMIT');
    const grants = (
      await db.owner.query(
        'SELECT actor_role,customer_scope FROM identity.role_grant WHERE account_id=$1',
        [account],
      )
    ).rows;
    assert.deepEqual(grants, [{ actor_role: 'ACT-OP', customer_scope: '' }]);
    assert.equal(
      (
        await db.owner.query<{ password_hash: string }>(
          'SELECT password_hash FROM identity.account WHERE account_id=$1',
          [account],
        )
      ).rows[0]!.password_hash,
      hash,
    );
    await assert.rejects(
      db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-OP',$3)",
        [installation, account, randomUUID()],
      ),
    );
    await db.owner.query(
      'ALTER TABLE identity.role_grant DROP CONSTRAINT role_grant_staff_organization_check',
    );
    const external = randomUUID();
    await db.owner.query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
      [installation, external, randomUUID(), 'legacy.external', hash],
    );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-CUST',$3)",
      [installation, external, randomUUID()],
    );
    await db.owner.query('BEGIN');
    await assert.rejects(db.owner.query(sql));
    await db.owner.query('ROLLBACK');
    assert.equal(
      (
        await db.owner.query<{ n: number }>(
          'SELECT count(*)::int n FROM identity.role_grant WHERE account_id=$1',
          [external],
        )
      ).rows[0]!.n,
      1,
    );
  }));
