import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { salesBrowserHarness } from './sales-browser-harness.js';
import { browserTestPassword } from './browser-harness.js';
import { salesCommand } from './sales-harness.js';
import { hashPassword } from '../../src/modules/identity/index.js';
import { installation } from './receipt-harness.js';
import type { DatabaseFixture } from './database-fixture.js';

export const invoiceBrowserPassword = 'synthetic invoice browser personal password';
export async function invoiceBrowserHarness(db: DatabaseFixture) {
  const h = await salesBrowserHarness(db);
  try {
    const admin = h.client('receipt.act-sec', browserTestPassword);
    await admin.login();
    const sales = h.client();
    const salesSelf = await sales.login();
    const draft = salesCommand(h.people.customerId);
    assert.equal((await sales.call('/sales/v1/commands', draft, h.people.customerId)).status, 200);
    assert.equal(
      (
        await admin.call('/identity/grants', {
          accountId: salesSelf.accountId,
          actorRole: 'ACT-SALES',
          enabled: true,
        })
      ).status,
      200,
    );
    const accounts = new Map<string, string>();
    for (const [name, actorRole] of [
      ['invoice.sales.only', 'ACT-SALES'],
      ['invoice.finance', 'ACT-FIN'],
    ] as const) {
      const accountId = randomUUID();
      await db.owner.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES ($1,$2,$3,$4,$5)',
        [installation, accountId, randomUUID(), name, await hashPassword(invoiceBrowserPassword)],
      );
      accounts.set(name, accountId);
      assert.equal(
        (await admin.call('/identity/grants', { accountId, actorRole, enabled: true })).status,
        200,
      );
    }
    return { ...h, admin, accounts, orderId: draft.target.id };
  } catch (error) {
    await h.app.stop();
    throw error;
  }
}
