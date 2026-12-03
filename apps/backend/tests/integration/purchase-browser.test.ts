import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { browserHarness } from '../support/browser-harness.js';
import { purchaseCommand, proformaCommand } from '../support/purchase-harness.js';

void test('Purchasing browser records immutable evidence, replays exact commands, rejects other roles/CSRF/scope and preserves stock', async () => {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const proc = h.client();
      await proc.login();
      const purchase = purchaseCommand();
      const before = (
        await db.owner.query<{ n: number }>('SELECT count(*)::int AS n FROM inventory.ledger')
      ).rows[0]!.n;
      assert.equal(
        (await proc.call('/purchasing/purchases', purchase, { 'x-erp-csrf': '' })).status,
        403,
      );
      assert.equal(
        (await proc.call('/purchasing/purchases', purchase, { 'x-customer-id': randomUUID() }))
          .status,
        403,
      );
      for (const role of ['ACT-WH', 'ACT-SEC', 'ACT-CUST'] as const) {
        const client = h.client(role);
        await client.login();
        assert.equal(
          (await client.call('/purchasing/purchases', purchase, { 'x-erp-role': 'ACT-PROC' }))
            .status,
          403,
        );
      }
      assert.equal((await proc.call('/purchasing/purchases', purchase)).status, 200);
      const replay = await proc.call('/purchasing/purchases', purchase);
      assert.equal(replay.status, 200);
      assert.equal(((await replay.json()) as { replayed: boolean }).replayed, true);
      assert.equal(
        (
          await proc.call('/purchasing/purchases', {
            ...purchase,
            payload: { ...purchase.payload, supplierReference: 'changed' },
          })
        ).status,
        409,
      );
      const proforma = proformaCommand(purchase.target.id);
      assert.equal((await proc.call('/purchasing/proformas', proforma)).status, 200);
      for (const [kind, id] of [
        ['purchases', purchase.target.id],
        ['proformas', proforma.target.id],
      ]) {
        const response = await proc.call(`/purchasing/${kind}/${id}`);
        assert.equal(response.status, 200);
        const text = await response.text();
        assert.equal(text.includes('binding'), false);
        assert.equal((JSON.parse(text) as { data: { id: string } }).data.id, id);
      }
      assert.equal((await proc.call('/purchasing/purchases/' + randomUUID())).status, 404);
      assert.equal((await proc.call('/purchasing/purchases', proforma)).status, 400);
      assert.equal(
        (await proc.call('/purchasing/proformas', proformaCommand(randomUUID()))).status,
        422,
      );
      assert.equal(
        (await db.owner.query<{ n: number }>('SELECT count(*)::int AS n FROM inventory.ledger'))
          .rows[0]!.n,
        before,
      );
      // Remove only organizational PROC; a surviving scoped grant cannot replace it.
      const admin = h.client('ACT-SEC');
      await admin.login();
      const self = (await (await proc.call('/identity/session')).json()) as { accountId: string };
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId: self.accountId,
            actorRole: 'ACT-PROC',
            customerScope: randomUUID(),
            enabled: true,
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await admin.call('/identity/grants', {
            accountId: self.accountId,
            actorRole: 'ACT-PROC',
            enabled: false,
          })
        ).status,
        200,
      );
      assert.equal((await proc.call('/purchasing/purchases/' + purchase.target.id)).status, 403);
      assert.equal((await proc.call('/purchasing/purchases', purchase)).status, 403);
    } finally {
      await h.app.stop();
    }
  });
});
