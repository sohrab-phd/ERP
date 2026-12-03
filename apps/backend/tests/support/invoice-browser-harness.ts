import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { salesBrowserHarness } from './sales-browser-harness.js';
import { browserTestPassword } from './browser-harness.js';
import { salesCommand } from './sales-harness.js';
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
      const response = await admin.call('/identity/accounts', {
        username: name,
        personId: randomUUID(),
        password: invoiceBrowserPassword,
      });
      assert.equal(response.status, 201);
      const { accountId } = (await response.json()) as { accountId: string };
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
