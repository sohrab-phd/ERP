import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { IdentityService, hashPassword } from '../../src/modules/identity/index.js';
import { PostgresIdentityStore } from '../../src/infrastructure/postgresql/identity-store.js';
import { PostgresStationCatalog } from '../../src/infrastructure/postgresql/station-catalog.js';
import { withDatabase, seedProductionStations } from '../support/database-fixture.js';

const installation = '11111111-1111-4111-8111-111111111111';
const scope = '22222222-2222-4222-8222-222222222222';
const initialPassword = 'synthetic audit fixture password';
const changedPassword = 'synthetic audit updated password';

void test('security events record administrative changes with attributable safe payloads and database timestamps', async () => {
  await withDatabase(async (db) => {
    await seedProductionStations(db, installation, scope, ['PUNCH']);
    const adminId = randomUUID(),
      adminPerson = randomUUID(),
      targetPerson = randomUUID();
    const adminHash = await hashPassword(initialPassword);
    await db.owner.query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
      [installation, adminId, adminPerson, 'fixture.audit.admin', adminHash],
    );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role) VALUES($1,$2,$3,'ACT-SEC')",
      [installation, adminId, scope],
    );
    const service = new IdentityService(
      new PostgresIdentityStore(db.runtime),
      db.transactions,
      installation,
      scope,
      undefined,
      new PostgresStationCatalog(),
    );
    const before = (await db.owner.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!
      .now;
    const admin = (await service.login('fixture.audit.admin', initialPassword)).token;
    const { accountId } = await service.createAccount(admin, {
      username: 'fixture.audit.target',
      personId: targetPerson,
    });
    // Fixture-only trusted enrollment: independent custodian provisioning is
    // deliberately unavailable through the application administrator API.
    await db.owner.query(
      'UPDATE identity.account SET enabled=true,enrollment_pending=false,password_change_required=false,password_hash=$3 WHERE installation_id=$1 AND account_id=$2',
      [installation, accountId, adminHash],
    );
    const customer = randomUUID();
    await service.setGrant(admin, {
      accountId,
      actorRole: 'ACT-OP',
      customerScope: customer,
      enabled: true,
    });
    await service.setOperatorStation(admin, { accountId, station: 'PUNCH', enabled: true });
    await service.setOperatorStation(admin, { accountId, station: 'PUNCH', enabled: false });
    await service.setGrant(admin, {
      accountId,
      actorRole: 'ACT-OP',
      customerScope: customer,
      enabled: false,
    });
    for (const productionDisposition of [true, false]) {
      await service.setGrant(admin, {
        accountId,
        actorRole: 'ACT-PLAN',
        customerScope: customer,
        enabled: true,
        productionDisposition,
      });
    }
    const target = (await service.login('fixture.audit.target', initialPassword)).token;
    await service.changePassword(target, {
      currentPassword: initialPassword,
      newPassword: changedPassword,
    });
    const renewed = (await service.login('fixture.audit.target', changedPassword)).token;
    await service.revokeSessions(admin, accountId);
    await service.disableAccount(admin, accountId);
    await assert.rejects(
      service.login('fixture.audit.missing', 'synthetic invalid audit password'),
    );
    await service.logout(admin);
    const after = (await db.owner.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!
      .now;
    const storedHash = (
      await db.owner.query<{ password_hash: string }>(
        'SELECT password_hash FROM identity.account WHERE account_id=$1',
        [accountId],
      )
    ).rows[0]!.password_hash;
    const { rows } = await db.owner.query<{
      kind: string;
      actor_person_id: string | null;
      target_person_id: string | null;
      safe_details: unknown;
      occurred_at: Date;
    }>(
      'SELECT kind,actor_person_id,target_person_id,safe_details,occurred_at FROM identity.security_event ORDER BY occurred_at,event_id',
    );
    const expected = [
      ['LOGIN_ACCEPTED', adminPerson, adminPerson, {}],
      ['ACCOUNT_CREATED', adminPerson, targetPerson, {}],
      [
        'GRANT_CHANGED',
        adminPerson,
        targetPerson,
        { actorRole: 'ACT-OP', authorityScopeId: scope, customerScope: customer, enabled: true },
      ],
      [
        'GRANT_CHANGED',
        adminPerson,
        targetPerson,
        { actorRole: 'ACT-OP', authorityScopeId: scope, station: 'PUNCH', enabled: true },
      ],
      [
        'GRANT_CHANGED',
        adminPerson,
        targetPerson,
        { actorRole: 'ACT-OP', authorityScopeId: scope, station: 'PUNCH', enabled: false },
      ],
      [
        'GRANT_CHANGED',
        adminPerson,
        targetPerson,
        { actorRole: 'ACT-OP', authorityScopeId: scope, customerScope: customer, enabled: false },
      ],
      ...[true, false].map((productionDisposition) => [
        'GRANT_CHANGED',
        adminPerson,
        targetPerson,
        {
          actorRole: 'ACT-PLAN',
          authorityScopeId: scope,
          customerScope: customer,
          enabled: true,
          productionDisposition,
        },
      ]),
      ['LOGIN_ACCEPTED', targetPerson, targetPerson, {}],
      ['PASSWORD_CHANGED', targetPerson, targetPerson, {}],
      ['LOGIN_ACCEPTED', targetPerson, targetPerson, {}],
      ['SESSION_REVOKED', adminPerson, targetPerson, {}],
      ['ACCOUNT_DISABLED', adminPerson, targetPerson, {}],
      ['LOGIN_DENIED', null, null, {}],
      ['LOGOUT', adminPerson, adminPerson, {}],
    ];
    assert.equal(rows.length, expected.length);
    for (const [index, row] of rows.entries()) {
      assert.deepEqual(
        [row.kind, row.actor_person_id, row.target_person_id, row.safe_details],
        expected[index],
      );
      assert.ok(
        row.occurred_at.getTime() >= before.getTime() &&
          row.occurred_at.getTime() <= after.getTime(),
      );
    }
    const serialized = JSON.stringify(rows);
    for (const secret of [
      initialPassword,
      changedPassword,
      'synthetic invalid audit password',
      'fixture.audit.missing',
      admin,
      target,
      renewed,
      adminHash,
      storedHash,
    ]) {
      assert.ok(!serialized.includes(secret));
    }
  });
});
