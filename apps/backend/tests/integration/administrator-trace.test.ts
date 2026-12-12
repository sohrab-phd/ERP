import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { GenealogyTrace } from '../../src/modules/genealogy/index.js';
import { PostgresInventoryStore } from '../../src/infrastructure/postgresql/inventory-store.js';
import { withDatabase } from '../support/database-fixture.js';
import { inventoryDiscoveryHarness, readBarrier } from '../support/inventory-discovery-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('MAN01 organization administrator reuses forward/backward genealogy with current scoped sources and no business writes', async (t) =>
  withDatabase(async (db) => {
    const h = await inventoryDiscoveryHarness(db);
    try {
      const prepared = await h.fixture.prepare();
      const output = h.fixture.complete(prepared.ops[0]!, prepared.source, '110', '100', {
        residual: '5',
        scrap: '5',
      });
      completed(await h.fixture.run(output.input, h.fixture.manager), 'accepted');
      const admin = h.client('ACT-SEC'),
        other = h.client('ACT-PROC');
      await admin.login();
      await other.login();
      const call = (body: object, client = admin, headers: Record<string, string> = {}) =>
        fetch(h.origin + '/ui-api/administration/trace', {
          method: 'POST',
          headers: {
            'x-erp-browser': '1',
            'sec-fetch-site': 'same-origin',
            origin: h.origin,
            cookie: client.cookie,
            'x-erp-csrf': client.csrf,
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify(body),
        });
      const selection = {
        customerId: h.fixture.people.customerId,
        direction: 'TraceForward',
        kind: 'UNIT',
        id: prepared.source,
      };
      const before = await db.counts();
      const ledgerBefore = (
        await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')
      ).rows;
      for (const [direction, id] of [
        ['TraceForward', prepared.source],
        ['TraceBackward', output.outId],
      ]) {
        const response = await call({ ...selection, direction, id });
        assert.equal(response.status, 200);
        const result = (await response.json()) as { data: GenealogyTrace; readOnly: boolean };
        assert.equal(result.readOnly, true);
        assert.equal(result.data.query, direction);
        assert.ok(
          result.data.nodes.some((node) => node.kind === 'UNIT' && node.id === prepared.source),
        );
        assert.ok(
          result.data.nodes.some((node) => node.kind === 'UNIT' && node.id === output.outId),
        );
        assert.ok(result.data.edges.some((edge) => edge.kg === '100'));
      }
      const grant = await db.owner.query<{ customer_scope: string }>(
        "SELECT customer_scope FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-SEC'",
        [installation, admin.self!.accountId],
      );
      assert.deepEqual(
        grant.rows.map((row) => row.customer_scope),
        [''],
        'No synthetic customer grant is created',
      );
      assert.equal((await call(selection, other)).status, 403);
      for (const body of [
        { ...selection, customerId: 'invalid' },
        { ...selection, kind: 'SQL' },
        { ...selection, direction: 'EditGenealogy' },
        { ...selection, authorityScopeId: randomUUID() },
      ])
        assert.equal((await call(body)).status, 400);
      assert.equal((await call(selection, admin, { 'x-erp-role': 'ACT-SALES' })).status, 403);
      assert.equal(
        (await call(selection, admin, { 'x-customer-id': selection.customerId })).status,
        403,
      );
      assert.equal((await call(selection, admin, { 'x-erp-csrf': '' })).status, 403);
      const foreign = await call({ ...selection, customerId: h.fixture.people.otherCustomerId });
      const missing = await call({ ...selection, id: randomUUID() });
      assert.equal(foreign.status, 404);
      assert.equal(missing.status, 404);
      assert.deepEqual(await foreign.json(), await missing.json());
      assert.deepEqual(await db.counts(), before);
      assert.deepEqual(
        (await db.owner.query('SELECT * FROM inventory.ledger ORDER BY ledger_id')).rows,
        ledgerBefore,
      );

      // Pause only after the actual source SELECT; never replace the owner read or authorization.
      const barrier = readBarrier();
      let paused = false;
      // eslint-disable-next-line @typescript-eslint/unbound-method -- The original adapter is called with its real receiver below.
      const original = PostgresInventoryStore.prototype.traceUnit;
      t.mock.method(
        PostgresInventoryStore.prototype,
        'traceUnit',
        async function (this: PostgresInventoryStore, ...args: Parameters<typeof original>) {
          const result = await original.call(this, ...args);
          if (!paused) {
            paused = true;
            await barrier.enter();
          }
          return result;
        },
      );
      const pending = call(selection);
      try {
        await barrier.ready;
        await db.owner.query(
          "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-SEC'",
          [installation, admin.self!.accountId],
        );
      } finally {
        barrier.release();
      }
      assert.equal((await pending).status, 403, 'Revocation after source read prevents disclosure');
    } finally {
      await h.stop();
    }
  }));
