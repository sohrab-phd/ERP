import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  InventoryProductionDiscoveryService,
  type ProductionMaterialCandidate,
  type ProductionMaterialReadContext,
} from '../../src/modules/inventory/index.js';
import { createTransactionContext } from '@navard/shared-kernel';

const customer = randomUUID(),
  unitId = randomUUID(),
  locationId = randomUUID(),
  orderId = randomUUID();
const context = {
  actor: {
    installationId: randomUUID(),
    authorityScopeId: randomUUID(),
    customerScope: customer,
    actorRole: 'ACT-PLAN',
    requestId: randomUUID(),
    principal: { issuer: 'local:test', subject: randomUUID() },
  },
  transaction: createTransactionContext(),
} satisfies ProductionMaterialReadContext;
const candidate = (): ProductionMaterialCandidate => ({
  unitId,
  locationId,
  kind: 'COIL',
  state: 'AVAILABLE',
  customerScope: '',
  onHand: '9007199254740993.125',
  reserved: '0',
  balanceOnHand: '9007199254740993.125',
  balanceReserved: '0',
  evidenceCount: 1,
  hasReservation: false,
  hasIssue: false,
});
void test('Planning material discovery preserves full physical exact kg and minimizes owner evidence', async () => {
  const service = new InventoryProductionDiscoveryService(
    { candidates: () => Promise.resolve([candidate()]) },
    () => true,
  );
  assert.deepEqual(await service.discover(context, orderId, undefined, undefined, 26), [
    { unitId, kind: 'COIL', locationId, state: 'AVAILABLE', kg: '9007199254740993.125' },
  ]);
});
void test('Planning material discovery refuses missing admission before invoking persistence', async () => {
  let calls = 0;
  const service = new InventoryProductionDiscoveryService(
    {
      candidates: () => {
        calls++;
        return Promise.resolve([]);
      },
    },
    () => false,
  );
  await assert.rejects(service.discover(context, orderId, undefined, undefined, 26));
  assert.equal(calls, 0);
});
void test('Planning material discovery fails the whole response on foreign ownership, claims, drift or evidence overflow', async () => {
  for (const patch of [
    { customerScope: randomUUID() },
    { state: 'ISSUED_TO_PRODUCTION' },
    { hasReservation: true },
    { hasIssue: true },
    { balanceOnHand: '9007199254740993.124' },
    { balanceOnHand: null },
    { onHand: '0', balanceOnHand: '0' },
    { reserved: '1', balanceReserved: '1' },
    { evidenceCount: 10001 },
  ]) {
    const service = new InventoryProductionDiscoveryService(
      {
        candidates: () =>
          Promise.resolve([candidate(), { ...candidate(), unitId: randomUUID(), ...patch }]),
      },
      () => true,
    );
    await assert.rejects(service.discover(context, orderId, undefined, undefined, 26));
  }
});
