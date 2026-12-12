import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import {
  inventoryDiscoveryHarness,
  inventoryRoutes,
  object,
  responseData,
  rows,
} from '../support/inventory-discovery-harness.js';

void test('Warehouse discovers each accepted receipt kind using exact filters and source detail without read effects', async () => {
  await withDatabase(async (db) => {
    const h = await inventoryDiscoveryHarness(db);
    try {
      const inputs = [];
      for (const kind of ['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER']) {
        const code = `UAT04-${kind}-${randomUUID()}`;
        inputs.push({ kind, ...(await h.legacy('125', code, kind)) });
      }
      const before = await h.stockSnapshot();
      for (const input of inputs) {
        const list = await responseData(
          await h.wh.call(inventoryRoutes.list, {
            filters: { internalCode: input.code, kind: input.kind, origin: 'LEGACY_RECEIPT' },
          }),
        );
        assert.deepEqual(
          rows(list).map((item) => item.unitId),
          [input.unitId],
        );
        const detail = object(
          (await responseData(await h.wh.call(inventoryRoutes.detail, { unitId: input.unitId })))
            .unit,
        );
        assert.equal(detail.kind, input.kind);
        assert.equal(detail.lotId, input.lotId);
        assert.equal(detail.internalCode, input.code);
        assert.equal(detail.origin, 'LEGACY_RECEIPT');
        assert.deepEqual(detail.quantities, {
          onHandKg: '125',
          reservedKg: '0',
          unreservedKg: '125',
        });
        assert.deepEqual(object(detail.source), {
          family: 'LEGACY_RECEIPT',
          receiptId: input.receiptId,
          initialKg: '125',
          recordedCount: '2',
          weightBasis: 'LEGACY_RECEIPT_MEASURED_TOTAL',
        });
        const lot = await responseData(
          await h.wh.call(inventoryRoutes.lot, { lotId: input.lotId }),
        );
        assert.equal(lot.lotId, input.lotId);
        assert.ok(rows(lot).some((item) => item.unitId === input.unitId));
        const missing = await responseData(
          await h.wh.call(inventoryRoutes.list, {
            filters: { internalCode: input.code + '-missing' },
          }),
        );
        assert.deepEqual(rows(missing), []);
      }
      for (const role of ['ACT-PROC', 'ACT-SEC', 'ACT-CUST']) {
        const other = h.client(role);
        await other.login();
        assert.equal((await other.call(inventoryRoutes.list, {})).status, 403, role);
        assert.equal(
          (await other.call(inventoryRoutes.detail, { unitId: inputs[0]!.unitId })).status,
          403,
          role,
        );
      }
      assert.equal(await h.stockSnapshot(), before);
    } finally {
      await h.stop();
    }
  });
});

void test('Warehouse source details preserve linked and unlinked I2 receiving provenance', async () => {
  await withDatabase(async (db) => {
    const h = await inventoryDiscoveryHarness(db);
    try {
      // One I2 bundle is fixture setup only; this checks Inventory reads, not receipt behavior.
      const inbound = await h.i2();
      assert.equal(inbound.origins.length, 3);
      assert.equal(new Set(inbound.origins.map((row) => row.unit_id)).size, 3);
      const associations = await db.owner.query<{ association_kind: string }>(
        'SELECT association_kind FROM procurement.inbound_received_unit WHERE arrival_id=$1 ORDER BY association_kind',
        [inbound.arrivalId],
      );
      assert.deepEqual(
        associations.rows.map((row) => row.association_kind),
        ['ORDER_LINE', 'ORDER_ONLY', 'UNLINKED'],
      );
      const before = await h.stockSnapshot();
      for (const origin of inbound.origins) {
        const detail = object(
          (await responseData(await h.wh.call(inventoryRoutes.detail, { unitId: origin.unit_id })))
            .unit,
        );
        const source = object(detail.source);
        assert.equal(detail.origin, 'I2_RECEIVING');
        assert.equal(detail.lotId, origin.lot_id);
        assert.equal(source.family, 'I2_RECEIVING');
        assert.equal(source.receivedUnitId, origin.received_unit_id);
        assert.equal(source.arrivalId, inbound.arrivalId);
        assert.equal(source.initialKg, '2000');
        assert.equal(source.weightBasis, 'WH_ACCEPTED_DECLARED_UNIT_WEIGHT');
        assert.equal(source.classificationProfile, 'FACTORY_MATERIAL_V1');
        assert.deepEqual(detail.quantities, {
          onHandKg: '2000',
          reservedKg: '0',
          unreservedKg: '2000',
        });
        const lot = await responseData(
          await h.wh.call(inventoryRoutes.lot, { lotId: origin.lot_id }),
        );
        assert.ok(rows(lot).some((item) => item.unitId === origin.unit_id));
      }
      assert.equal(await h.stockSnapshot(), before);
    } finally {
      await h.stop();
    }
  });
});
