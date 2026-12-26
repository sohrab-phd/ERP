import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningResponse,
  planningRows,
} from '../support/production-planning-browser-harness.js';
import { installation } from '../support/receipt-harness.js';

void test('station responsibility pages include all configured identities without duplicates', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const extra = Array.from({ length: 31 }, () => randomUUID());
      await db.owner.query(
        `INSERT INTO production.station_catalog(installation_id,authority_scope,station_id,display_name,operation_type)
         SELECT $1,$1,s,s,'PUNCH' FROM unnest($2::text[]) s`,
        [installation, extra],
      );
      const expected = (
        await db.owner.query<{ station_id: string }>(
          'SELECT station_id FROM production.station_catalog WHERE installation_id=$1',
          [installation],
        )
      ).rows.map((row) => row.station_id);
      const manager = h.client();
      await manager.login();
      const found: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await planningResponse(
          await manager.call('/production/v1/stations/query', {
            limit: 10,
            ...(cursor ? { cursor } : {}),
          }),
        );
        const rows = planningRows(page.items);
        assert.ok(rows.length <= 10);
        found.push(...rows.map((row) => String(row.station)));
        cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
      } while (cursor);
      assert.equal(found.length, expected.length);
      assert.deepEqual(new Set(found), new Set(expected));
    } finally {
      await h.close();
    }
  }));
