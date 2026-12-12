import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { productionPlanningHarness } from '../../apps/backend/dist/tests/support/production-planning-browser-harness.js';
import { postSyntheticCoils } from './receiving-browser.mjs';

test('Sales material selector exposes received name for authorized customer and denies foreign scope', async () => {
  await withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      // A single real unlinked I2/IPS bundle is fixture setup, not an exercised business journey.
      const [source] = await postSyntheticCoils(db.runtime, h.fixture, 'UAT02-MATERIAL', [
        { code: 'UAT02-MATERIAL-001', productCode: 'UAT02 PRODUCT', kg: '100', widthM: '1.2' },
      ]);
      const client = h.client('sales.first');
      await client.login();
      const before = await h.stockSnapshot();
      const input = { filters: { sourceKind: 'COIL', search: 'COIL' } };
      const found = await client.call('/sales/v1/materials/query', input, h.people.customerId);
      assert.equal(found.status, 200);
      const result = await found.json();
      const selected = result.data.items.filter((item) => item.unitId === source.id);
      assert.equal(selected.length, 1);
      assert.equal(selected[0].materialName, 'COIL');
      assert.equal(selected[0].availableKg, '100');
      const forbidden = await client.call('/sales/v1/materials/query', input, randomUUID());
      assert.equal(forbidden.status, 403);
      assert.equal(await h.stockSnapshot(), before);
    } finally {
      await h.close();
    }
  });
});
