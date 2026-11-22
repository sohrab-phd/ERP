import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createTransactionContext } from '@navard/shared-kernel';
import {
  InventoryExecutionReadService,
  type InventoryExecutionContext,
  type InventoryExecutionCandidate,
  type InventoryExecutionAuthorization,
} from '../../src/modules/inventory/index.js';
function fixture() {
  const customerId = randomUUID(),
    orderId = randomUUID(),
    unitId = randomUUID();
  const ctx: InventoryExecutionContext = {
    actor: {
      installationId: randomUUID(),
      authorityScopeId: randomUUID(),
      customerScope: customerId,
      requestId: randomUUID(),
      actorRole: 'ACT-OP',
      principal: { issuer: 'local:test', subject: randomUUID() },
    },
    transaction: createTransactionContext(),
  };
  let row: InventoryExecutionCandidate = {
    unitId,
    kind: 'Coil',
    locationId: randomUUID(),
    state: 'PARTIALLY_CONSUMED',
    customerScope: '',
    onHand: '90',
    reserved: '0',
    balanceOnHand: '90',
    balanceReserved: '0',
    evidenceCount: 2,
    source: 'ISSUED',
    originKg: null,
    hasReservation: false,
  };
  let authorization: InventoryExecutionAuthorization = {
    unitId,
    allocatedKg: '70',
    consumedKg: '20',
    wipKg: '0',
    finalized: false,
  };
  let admitted = true;
  const service = new InventoryExecutionReadService(
    { candidates: () => Promise.resolve([row]) },
    () => Promise.resolve([authorization]),
    () => admitted,
  );
  return {
    ctx,
    orderId,
    unitId,
    service,
    setRow: (v: Partial<InventoryExecutionCandidate>) => {
      row = { ...row, ...v };
    },
    setAuthorization: (v: Partial<InventoryExecutionAuthorization>) => {
      authorization = { ...authorization, ...v };
    },
    deny: () => {
      admitted = false;
    },
  };
}
void test('issued material displays physical remainder separately from exact remaining authorized allocation', async () => {
  const f = fixture(),
    rows = await f.service.discover(f.ctx, f.orderId, undefined, 26);
  assert.equal(rows[0]!.kg, '90');
  assert.equal(rows[0]!.remainingAuthorizedKg, '50');
  assert.equal(rows[0]!.canFinalize, false);
  f.setAuthorization({ consumedKg: '70' });
  f.setRow({ onHand: '40', balanceOnHand: '40' });
  assert.equal(
    (await f.service.discover(f.ctx, f.orderId, undefined, 26))[0]!.remainingAuthorizedKg,
    '0',
  );
});
void test('material source evidence fails closed on Ledger/Balance drift, reservation, scope or evidence overflow', async () => {
  for (const patch of [
    { balanceOnHand: '89' },
    { reserved: '1', balanceReserved: '1' },
    { hasReservation: true },
    { evidenceCount: 10001 },
    { customerScope: randomUUID() },
    { state: 'AVAILABLE' },
  ]) {
    const f = fixture();
    f.setRow(patch);
    await assert.rejects(f.service.discover(f.ctx, f.orderId, undefined, 26));
  }
  const f = fixture();
  f.deny();
  await assert.rejects(f.service.discover(f.ctx, f.orderId, undefined, 26));
});
void test('only intact own WIP may be offered for finalization, and all quantities remain exact decimal strings', async () => {
  const f = fixture();
  f.setRow({
    source: 'WIP',
    originKg: '0.123456789012345678',
    onHand: '0.123456789012345678',
    balanceOnHand: '0.123456789012345678',
    state: 'ISSUED_TO_PRODUCTION',
  });
  f.setAuthorization({ allocatedKg: '0', consumedKg: '0', wipKg: '0.123456789012345678' });
  const rows = await f.service.discover(f.ctx, f.orderId, undefined, 26);
  assert.equal(rows[0]!.canFinalize, true);
  assert.equal(rows[0]!.remainingAuthorizedKg, '0.123456789012345678');
  f.setAuthorization({ finalized: true });
  await assert.rejects(f.service.discover(f.ctx, f.orderId, undefined, 26));
});
