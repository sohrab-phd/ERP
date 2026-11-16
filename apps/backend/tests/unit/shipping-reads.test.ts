import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { TransactionContext } from '@navard/shared-kernel';
import {
  ShippingBrowserReads,
  ShippingReadError,
  parseShippingRead,
  type ShippingReadContext,
  type ShippingReadStore,
  type ShippingReadDocument,
  type ShippingReadEntry,
} from '../../src/modules/shipping/index.js';
import {
  InventoryShippingReads,
  shipmentEffectId,
  type InventoryShippingEvidence,
  type InventoryShippingReadStore,
} from '../../src/modules/inventory/index.js';
const id = () => randomUUID();
function fixture() {
  const ctx: ShippingReadContext = {
    actor: {
      installationId: id(),
      authorityScopeId: id(),
      principal: { issuer: 'test', subject: 'person' },
      actorRole: 'ACT-SHIP',
      customerScope: id(),
      requestId: id(),
    },
    transaction: {} as TransactionContext,
  };
  const orderId = id(),
    itemId = id(),
    packageId = id(),
    shipmentId = id();
  const entry: ShippingReadEntry = {
    packageId,
    reservationId: id(),
    unitId: id(),
    itemId,
    kg: '9007199254740993',
  };
  const doc: ShippingReadDocument = {
    id: shipmentId,
    orderId,
    state: 'DRAFT',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    actorIssuer: 'test',
    actorSubject: 'person',
  };
  const pkg: ShippingReadDocument = {
    ...doc,
    id: packageId,
    state: 'ASSIGNED_TO_SHIPMENT',
    shipmentId,
  };
  const store: ShippingReadStore = {
    list: () => Promise.resolve([doc]),
    document: () => Promise.resolve(doc),
    contents: () => Promise.resolve([entry]),
    packages: () => Promise.resolve([pkg]),
    dispatch: () => Promise.resolve([]),
    shipped: () => Promise.resolve([]),
    occupied: () => Promise.resolve([]),
  };
  let verified = 0;
  const ports = {
    demand: () =>
      Promise.resolve({
        orderId,
        confirmedAt: doc.createdAt,
        items: [{ itemId, demandedKg: entry.kg, allowPartialShipment: false }],
      }),
    reservations: () => Promise.resolve([]),
    verifyDispatch: () => {
      verified++;
      return Promise.resolve();
    },
  };
  const service = new ShippingBrowserReads(store, ports, (c) => c === ctx);
  return {
    ctx,
    orderId,
    itemId,
    packageId,
    shipmentId,
    entry,
    doc,
    pkg,
    store,
    ports,
    service,
    verified: () => verified,
  };
}
void test('read parser rejects unknown disclosures, invalid UUIDs, pagination and route-specific filters', () => {
  for (const body of [
    { orderId: 'bad' },
    { orderId: id(), audit: true },
    { orderId: id(), limit: 51 },
    { orderId: id(), cursor: 'x'.repeat(2049) },
  ])
    assert.throws(() => parseShippingRead('order-context', body));
  assert.throws(() => parseShippingRead('customers/query', { filters: { state: 'DRAFT' } }));
  assert.throws(() => parseShippingRead('packages/query', { filters: { state: 'DISPATCHED' } }));
  assert.throws(() => parseShippingRead('shipments/query', { filters: { packageId: id() } }));
  assert.throws(() => parseShippingRead('packages/detail', { packageId: id(), limit: 10 }));
  assert.equal(parseShippingRead('order-context', { orderId: id(), limit: 50 }).limit, 50);
});
void test('pre-dispatch manifest derives from assigned packages, preserves large exact kg and excludes private bindings', async () => {
  const f = fixture();
  Object.assign(f.doc, { binding: 'PRIVATE', orderBinding: 'PRIVATE' });
  const result = (await f.service.query(
    f.ctx,
    'shipments/detail',
    parseShippingRead('shipments/detail', { shipmentId: f.shipmentId }),
  )) as { manifest: ShippingReadEntry[]; totalKg: string; postingVerified?: boolean };
  assert.deepEqual(result.manifest, [f.entry]);
  assert.equal(result.totalKg, f.entry.kg);
  assert.equal(result.postingVerified, undefined);
  assert.equal(f.verified(), 0);
  assert.ok(!JSON.stringify(result).includes('PRIVATE'));
});
void test('overflow response is an explicit blocker with no truncated actionable manifest or total', async () => {
  const f = fixture();
  f.store.packages = () =>
    Promise.resolve(Array.from({ length: 33 }, () => ({ ...f.pkg, id: id() })));
  const result = (await f.service.query(
    f.ctx,
    'shipments/detail',
    parseShippingRead('shipments/detail', { shipmentId: f.shipmentId }),
  )) as Record<string, unknown>;
  assert.equal(result.blocked, true);
  assert.equal(result.blocker, 'PACKAGE_LIMIT');
  assert.equal(result.atLeast, 33);
  assert.equal(result.manifest, undefined);
  assert.equal(result.totalKg, undefined);
});
void test('duplicate Units and dispatch/evidence mismatch fail whole-response verification', async () => {
  const f = fixture();
  f.store.contents = () => Promise.resolve([f.entry, { ...f.entry, reservationId: id() }]);
  await assert.rejects(
    f.service.query(
      f.ctx,
      'shipments/detail',
      parseShippingRead('shipments/detail', { shipmentId: f.shipmentId }),
    ),
    ShippingReadError,
  );
  f.store.contents = () => Promise.resolve([f.entry]);
  f.doc.state = 'DISPATCHED';
  f.doc.dispatchedAt = f.doc.createdAt;
  f.doc.dispatchIssuer = 'test';
  f.doc.dispatchSubject = 'person';
  f.store.dispatch = () => Promise.resolve([{ ...f.entry, kg: '1' }]);
  await assert.rejects(
    f.service.query(
      f.ctx,
      'shipments/detail',
      parseShippingRead('shipments/detail', { shipmentId: f.shipmentId }),
    ),
  );
  f.store.dispatch = () => Promise.resolve([f.entry]);
  const result = (await f.service.query(
    f.ctx,
    'shipments/detail',
    parseShippingRead('shipments/detail', { shipmentId: f.shipmentId }),
  )) as { postingVerified: boolean };
  assert.equal(result.postingVerified, true);
  assert.equal(f.verified(), 1);
  f.ports.verifyDispatch = () => Promise.reject(new Error('inventory evidence inconsistent'));
  await assert.rejects(
    f.service.query(
      f.ctx,
      'shipments/detail',
      parseShippingRead('shipments/detail', { shipmentId: f.shipmentId }),
    ),
  );
});
void test('no copied/wrong-role/temporary admission or silently truncated dispatched-history total', async () => {
  const f = fixture(),
    input = parseShippingRead('order-context', { orderId: f.orderId });
  await assert.rejects(f.service.query({ ...f.ctx }, 'order-context', input));
  await assert.rejects(
    f.service.query(
      { ...f.ctx, actor: { ...f.ctx.actor, actorRole: 'ACT-SALES' } },
      'order-context',
      input,
    ),
  );
  f.store.shipped = () =>
    Promise.resolve(Array.from({ length: 10001 }, () => ({ itemId: f.itemId, kg: '1' })));
  await assert.rejects(f.service.query(f.ctx, 'order-context', input));
});
function inventoryFixture() {
  const f = fixture();
  const evidence: InventoryShippingEvidence = {
    ...f.entry,
    orderId: f.orderId,
    state: 'ACTIVE',
    unitState: 'RESERVED',
    unitScope: '',
    activeClaimId: f.entry.reservationId,
    claimUnitId: f.entry.unitId,
    claimDemandId: f.orderId,
    claimKg: f.entry.kg,
    claimState: 'ACTIVE',
    onHand: f.entry.kg,
    reserved: f.entry.kg,
    ledgerRows: 2,
    balanceOnHand: f.entry.kg,
    balanceReserved: f.entry.kg,
    dispatchId: null,
    consumeEffectId: null,
    outEffectId: null,
    validConsumed: false,
  };
  const store: InventoryShippingReadStore = {
    requests: () => Promise.resolve([{ reservationId: evidence.reservationId }]),
    evidence: () => Promise.resolve([evidence]),
  };
  return { ...f, evidence, inventory: new InventoryShippingReads(store, (c) => c === f.ctx) };
}
void test('Inventory owner distinguishes complete, partial and fractional claims without rounding or disclosure', async () => {
  const f = inventoryFixture();
  let rows = await f.inventory.reservations(f.ctx, f.orderId, undefined, 26);
  assert.equal(rows[0]?.eligible, true);
  assert.equal(rows[0]?.kg, f.entry.kg);
  f.evidence.onHand = '9007199254740994';
  f.evidence.balanceOnHand = f.evidence.onHand;
  rows = await f.inventory.reservations(f.ctx, f.orderId, undefined, 26);
  assert.equal(rows[0]?.reason, 'PARTIAL_UNIT');
  Object.assign(f.evidence, {
    kg: '1.5',
    claimKg: '1.5',
    onHand: '1.5',
    balanceOnHand: '1.5',
    reserved: '1.5',
    balanceReserved: '1.5',
  });
  rows = await f.inventory.reservations(f.ctx, f.orderId, undefined, 26);
  assert.equal(rows[0]?.reason, 'NOT_WHOLE_KG');
  f.evidence.balanceOnHand = '2';
  await assert.rejects(f.inventory.reservations(f.ctx, f.orderId, undefined, 26));
});
void test('Inventory owner verifies consumed claim and both deterministic committed effects before posting status', async () => {
  const f = inventoryFixture();
  Object.assign(f.evidence, {
    state: 'CONSUMED',
    claimState: 'CONSUMED',
    unitState: 'SHIPPED',
    onHand: '0',
    reserved: '0',
    balanceOnHand: '0',
    balanceReserved: '0',
    dispatchId: f.shipmentId,
    consumeEffectId: shipmentEffectId(f.shipmentId, f.entry.unitId, 'RELEASE'),
    outEffectId: shipmentEffectId(f.shipmentId, f.entry.unitId, 'STOCK_OUT'),
    validConsumed: true,
  });
  await f.inventory.verifyDispatch(f.ctx, f.orderId, f.shipmentId, [f.entry]);
  f.evidence.validConsumed = false;
  await assert.rejects(f.inventory.verifyDispatch(f.ctx, f.orderId, f.shipmentId, [f.entry]));
  f.evidence.validConsumed = true;
  f.evidence.ledgerRows = 10001;
  await assert.rejects(f.inventory.verifyDispatch(f.ctx, f.orderId, f.shipmentId, [f.entry]));
});
