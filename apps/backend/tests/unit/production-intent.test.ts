import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  sealProductionIntent,
  openProductionIntent,
  type ProductionIntent,
} from '../../src/operator/production-intent.js';
import {
  productionCommandBody,
  planningRoute,
  type PlanningCommand,
} from '../../src/operator/production.js';
import { openShippingIntent } from '../../src/operator/shipping-intent.js';
import { openReservationIntent } from '../../src/operator/reservation-intent.js';
import { openSalesIntent } from '../../src/operator/sales-intent.js';
import { openIntent } from '../../src/operator/intent.js';
const secret = randomBytes(32).toString('base64url');
function intent(command: PlanningCommand, payload: Record<string, unknown>): ProductionIntent {
  return {
    installationId: randomUUID(),
    authorityScopeId: randomUUID(),
    accountId: randomUUID(),
    personId: randomUUID(),
    role: 'ACT-PLAN',
    customerId: randomUUID(),
    path: '/production/v1/commands',
    body: productionCommandBody(command, randomUUID(), payload),
  };
}
void test('Planning recovery preserves every exact envelope/key and authenticates its separate namespace', async () => {
  const cases: [PlanningCommand, Record<string, unknown>][] = [
    ['DraftProductionOrder', { salesOrderId: randomUUID(), itemId: randomUUID() }],
    ['PlanProductionOrder', { route: planningRoute(['PUNCH', 'PUNCH', 'PLASMA']) }],
    ['ReleaseProductionOrder', {}],
    ['ReleaseProductionOrder', { expectedRouteVersion: 1 }],
    [
      'PlanMaterialAllocation',
      { productionOrderId: randomUUID(), kg: '9007199254740993.123456789012345678' },
    ],
    ['AssignMaterialAllocation', { unitId: randomUUID() }],
    ['IssueAllocatedMaterial', {}],
    ['ReleaseMaterialAllocation', {}],
    ['RecordStationReferral', { nextOperationId: randomUUID() }],
  ];
  for (const [command, payload] of cases) {
    const original = intent(command, payload),
      sealed = await sealProductionIntent(original, secret);
    assert.deepEqual(await openProductionIntent(sealed, secret), original);
    assert.ok(!sealed.includes(original.body));
    assert.ok(!sealed.includes(original.customerId));
    for (const open of [openIntent, openSalesIntent, openReservationIntent, openShippingIntent])
      await assert.rejects(open(sealed, secret));
    await assert.rejects(openProductionIntent(sealed, randomBytes(32).toString('base64url')));
    const tampered = JSON.parse(sealed) as { ciphertext: string };
    tampered.ciphertext =
      (tampered.ciphertext[0] === 'A' ? 'B' : 'A') + tampered.ciphertext.slice(1);
    await assert.rejects(openProductionIntent(JSON.stringify(tampered), secret));
  }
});
void test('Planning encryption rejects unsupported roles, paths, fields, commands and altered payload shapes before persistence', async () => {
  const original = intent('ReleaseProductionOrder', {}),
    b = JSON.parse(original.body) as Record<string, unknown>;
  for (const mutation of [
    { role: 'ACT-OP' },
    { path: '/production/commands' },
    { customerId: '*' },
    { actor: randomUUID() },
    { body: JSON.stringify({ ...b, command: 'StartProductionOrder' }) },
    { body: JSON.stringify({ ...b, idempotency_key: 'fresh-key' }) },
    { body: JSON.stringify({ ...b, preconditions: { routeVersion: 1 } }) },
    { body: JSON.stringify({ ...b, payload: { expectedRouteVersion: -1 } }) },
    { body: JSON.stringify({ ...b, target: { kind: 'production-operation', id: randomUUID() } }) },
  ])
    await assert.rejects(
      sealProductionIntent({ ...original, ...mutation } as ProductionIntent, secret),
    );
  const sealed = await sealProductionIntent(original, secret);
  await assert.rejects(
    openProductionIntent(
      JSON.stringify({ ...(JSON.parse(sealed) as object), unexpected: true }),
      secret,
    ),
  );
});
