import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { compose } from '../../src/composition-root.js';
import { hashPassword } from '../../src/modules/identity/index.js';
import { PostgresSalesStore } from '../../src/infrastructure/postgresql/sales-store.js';
import { withDatabase } from '../support/database-fixture.js';
import { salesCommand } from '../support/sales-harness.js';
import { installation, completed } from '../support/receipt-harness.js';

void test('MAN0106C organizational staff operate across customers while object and role boundaries remain', () =>
  withDatabase(async (db) => {
    const password = 'synthetic staff password';
    const hash = await hashPassword(password);
    const customers = [randomUUID(), randomUUID()];
    for (const id of customers)
      await db.owner.query(
        'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3)',
        [installation, id, 'Synthetic customer'],
      );
    const app = compose({
      nodeEnv: 'test',
      host: '127.0.0.1',
      port: 0,
      databaseUrl: process.env.TEST_DATABASE_URL!,
      installationId: installation,
      logLevel: 'error',
      commandAdmissionReconciled: true,
    });
    try {
      const accounts = new Map<string, { token: string; accountId: string; personId: string }>();
      for (const role of ['ACT-SALES', 'ACT-PLAN', 'ACT-SHIP', 'ACT-OP', 'ACT-WH']) {
        const accountId = randomUUID(),
          personId = randomUUID(),
          username = 'staff.' + role.toLowerCase();
        await db.owner.query(
          'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
          [installation, accountId, personId, username, hash],
        );
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,'')",
          [installation, accountId, role],
        );
        accounts.set(role, {
          token: (await app.identity.login(username, password)).token,
          accountId,
          personId,
        });
      }
      const sales = accounts.get('ACT-SALES')!;
      const orders = [];
      for (const customerId of customers) {
        const actor = await app.identity.context(sales.token, 'ACT-SALES', customerId);
        const command = salesCommand(customerId);
        completed(await app.command(JSON.stringify(command), actor), 'accepted');
        orders.push(command.target.id);
      }
      for (const role of ['ACT-PLAN', 'ACT-SHIP', 'ACT-OP', 'ACT-WH'] as const) {
        const actor = await app.identity.context(accounts.get(role)!.token, role, customers[0]);
        assert.equal(
          (await app.command(JSON.stringify(salesCommand(customers[0]!)), actor)).status,
          'admission-denied',
        );
      }
      const actor = await app.identity.context(sales.token, 'ACT-SALES', customers[0]);
      assert.equal(
        (await app.command(JSON.stringify(salesCommand(customers[1]!)), actor)).status,
        'admission-denied',
      );
      const tx = await db.transactions.begin();
      try {
        const store = new PostgresSalesStore();
        const roster = await store.customers(
          {
            installationId: installation,
            authorityScopeId: installation,
            accountId: sales.accountId,
            personId: sales.personId,
            sessionDigest: createHash('sha256').update(sales.token).digest('hex'),
          },
          tx.context,
          undefined,
          10,
        );
        assert.deepEqual(roster.map((c) => c.customerId).sort(), [...customers].sort());
        assert.equal(
          await store.order(
            { actor, transaction: tx.context, request: salesCommand(customers[0]!) },
            orders[1]!,
          ),
          undefined,
        );
      } finally {
        await tx.rollback();
      }
    } finally {
      await app.stop();
    }
  }));
