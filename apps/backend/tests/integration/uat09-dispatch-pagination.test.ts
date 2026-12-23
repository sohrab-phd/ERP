import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesAccounts } from '../support/mes-browser-harness.js';
import { completed } from '../support/receipt-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { planningResponse, planningRows } from '../support/production-planning-browser-harness.js';

void test('pending task queue paginates all eleven independently completed tasks without duplicates', async () =>
  withDatabase(async db => {
    const h = await mesBrowserHarness(db);
    try {
      const operator = await h.app.identity.context(h.people.tokens.get(mesAccounts[0])!, 'ACT-OP', h.people.customerId);
      const expected = new Set<string>();
      for (let i = 0; i < 11; i++) {
        const fixture = await h.released(['PUNCH', 'GUILLOTINE_1M'], `UAT09-PAGE-${randomUUID()}`, '110', '110');
        const first = fixture.operations[0]!, next = fixture.operations[1]!;
        completed(await h.run(productionCommand('BeginStationInstruction', first.id, { revision: 1 }), operator), 'accepted');
        completed(await h.run(productionCommand('ConfirmStationInstruction', first.id, { revision: 1 }), operator), 'accepted');
        expected.add(next.id);
      }
      const manager = h.client();
      await manager.login();
      const firstPage = await planningResponse(await manager.call('/production/v1/dispatches/query', { limit: 10 }));
      const first = planningRows(firstPage.items);
      assert.equal(first.length, 10);
      assert.equal(typeof firstPage.nextCursor, 'string');
      const nextPage = await planningResponse(await manager.call('/production/v1/dispatches/query', { limit: 10, cursor: firstPage.nextCursor }));
      const all = [...first, ...planningRows(nextPage.items)].map(row => String(row.id));
      assert.equal(all.length, 11);
      assert.equal(new Set(all).size, 11);
      assert.deepEqual(new Set(all), expected);
      assert.equal(nextPage.nextCursor, undefined);
    } finally { await h.close(); }
  }));
