import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../src/modules/identity/index.js';
import { withDatabase } from '../support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../support/browser-harness.js';

void test('Administration browser uses current organizational SEC, safe targeted readback and existing atomic safeguards', async () => {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const admin = h.client('ACT-SEC'),
        proc = h.client();
      const { self } = await admin.login();
      assert.ok((self.grants as { actorRole: string }[]).some((g) => g.actorRole === 'ACT-SEC'));
      const { self: procSelf } = await proc.login();
      const username = 'admin.browser.target',
        personId = randomUUID();
      const payload = { username, personId };
      assert.equal((await proc.call('/identity/accounts', payload)).status, 403);
      assert.equal(
        (await admin.call('/identity/accounts', payload, { 'x-erp-csrf': '' })).status,
        403,
      );
      const created = await admin.call('/identity/accounts', payload);
      assert.equal(created.status, 201);
      const { accountId } = (await created.json()) as { accountId: string };
      assert.equal((await admin.call('/identity/accounts', payload)).status, 409);
      const read = async () => {
        const response = await admin.call('/identity/account-query', { username });
        assert.equal(response.status, 200);
        return ((await response.json()) as { account: Record<string, unknown> }).account;
      };
      assert.deepEqual(await read(), {
        accountId,
        personId,
        username,
        enabled: false,
        displayName: '',
        locked: false,
        passwordChangeRequired: true,
        enrollmentPending: true,
        lastLoginAt: null,
        effectivePermissions: {
          businessCommandsDenied: false,
          administrationEndpoints: [],
          supervisionModules: [],
        },
        grants: [],
        operatorStations: [],
      });
      assert.equal(
        (await admin.call('/identity/account-state', { accountId, enabled: true, locked: false }))
          .status,
        409,
      );
      // Only this test-owner fixture represents separately authorized custodian
      // enrollment. The administrator API cannot activate pending accounts.
      await db.owner.query(
        'UPDATE identity.account SET enabled=true,enrollment_pending=false,password_change_required=false,password_hash=$2 WHERE account_id=$1',
        [accountId, await hashPassword(browserTestPassword)],
      );
      const customerScope = randomUUID();
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId,
            actorRole: 'ACT-OP',
            customerScope,
            enabled: true,
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await admin.call('/identity/operator-stations', {
            accountId,
            station: 'PUNCH',
            enabled: true,
          })
        ).status,
        200,
      );
      const current = await read();
      assert.equal(
        (current.grants as { customerScope: string }[])[0]!.customerScope,
        customerScope,
      );
      assert.deepEqual(current.operatorStations, ['PUNCH']);
      for (const secret of ['passwordHash', 'password_hash', 'token_digest'])
        assert.equal(JSON.stringify(current).includes(secret), false);
      assert.equal((await proc.call('/identity/account-query', { username })).status, 403);
      assert.equal(
        (await admin.call('/identity/grants', { accountId, actorRole: 'ACT-IPS', enabled: true }))
          .status,
        400,
      );
      assert.equal(
        (await admin.call('/identity/disable', { accountId: self.accountId })).status,
        409,
      );
      // Scoped SEC is not an administrator. A live organizational grant is required
      // on each request, regardless of the role header or an earlier successful read.
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId: procSelf.accountId,
            actorRole: 'ACT-SEC',
            enabled: true,
          })
        ).status,
        403,
        'Application administration cannot be combined with business authority',
      );
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId: procSelf.accountId,
            actorRole: 'ACT-PROC',
            enabled: false,
          })
        ).status,
        200,
      );
      const scopedCustomer = randomUUID();
      for (const customerScope of [scopedCustomer, undefined]) {
        assert.equal(
          (
            await admin.call('/identity/grants', {
              accountId: procSelf.accountId,
              actorRole: 'ACT-SEC',
              enabled: true,
              ...(customerScope ? { customerScope } : {}),
            })
          ).status,
          200,
        );
        assert.equal(
          (await proc.call('/identity/account-query', { username }, { 'x-erp-role': 'ACT-SEC' }))
            .status,
          customerScope ? 403 : 200,
        );
      }
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId: procSelf.accountId,
            actorRole: 'ACT-SEC',
            enabled: false,
          })
        ).status,
        200,
      );
      assert.equal((await proc.call('/identity/account-query', { username })).status, 403);
      const projection = (await (await proc.call('/identity/session')).json()) as {
        grants: { actorRole: string }[];
      };
      assert.equal(
        projection.grants.some((g) => g.actorRole === 'ACT-SEC'),
        false,
      );
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId: procSelf.accountId,
            actorRole: 'ACT-SEC',
            customerScope: scopedCustomer,
            enabled: false,
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId: procSelf.accountId,
            actorRole: 'ACT-PROC',
            enabled: true,
          })
        ).status,
        403,
        'Removing administrator role does not authorize business duties on that identity',
      );
      assert.equal(
        (
          await proc.call('/identity/password', {
            currentPassword: browserTestPassword,
            newPassword: 'synthetic replacement personal password',
          })
        ).status,
        200,
      );
      assert.equal((await proc.call('/identity/session')).status, 401);
      assert.equal(
        (
          await proc.call('/identity/login', {
            username: 'receipt.act-proc',
            password: 'synthetic replacement personal password',
          })
        ).status,
        200,
      );
      assert.equal((await admin.call('/identity/disable', { accountId })).status, 200);
      assert.equal((await read()).enabled, false);
      assert.equal((await admin.call('/identity/revoke', { accountId })).status, 200);
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId: self.accountId,
            actorRole: 'ACT-SEC',
            enabled: false,
          })
        ).status,
        409,
      );
    } finally {
      await h.app.stop();
    }
  });
});
