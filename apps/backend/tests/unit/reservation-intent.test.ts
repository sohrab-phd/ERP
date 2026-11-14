import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  sealReservationIntent,
  openReservationIntent,
  type ReservationIntent,
} from '../../src/operator/reservation-intent.js';
import { reservationCommandBody } from '../../src/operator/reservation.js';
import {
  sealSalesIntent,
  openSalesIntent,
  type SalesIntent,
} from '../../src/operator/sales-intent.js';
import { sealIntent, openIntent } from '../../src/operator/intent.js';

const secret = randomBytes(32).toString('base64url');
function intent(): ReservationIntent {
  return {
    installationId: randomUUID(),
    authorityScopeId: randomUUID(),
    accountId: randomUUID(),
    personId: randomUUID(),
    role: 'ACT-SALES',
    customerId: randomUUID(),
    path: '/reservations/v1/commands',
    body: reservationCommandBody('RequestReservation', randomUUID(), {
      orderId: randomUUID(),
      itemId: randomUUID(),
      unitId: randomUUID(),
      kg: '9007199254740993',
    }),
  };
}
void test('Reservation encrypted recovery preserves original exact identity/material/key and authenticates ciphertext', async () => {
  const original = intent(),
    sealed = await sealReservationIntent(original, secret);
  assert.deepEqual(await openReservationIntent(sealed, secret), original);
  assert.ok(!sealed.includes(original.body));
  assert.ok(!sealed.includes(original.customerId));
  await assert.rejects(openReservationIntent(sealed, randomBytes(32).toString('base64url')));
  const damaged = JSON.parse(sealed) as { ciphertext: string };
  damaged.ciphertext = (damaged.ciphertext[0] === 'A' ? 'B' : 'A') + damaged.ciphertext.slice(1);
  await assert.rejects(openReservationIntent(JSON.stringify(damaged), secret));
});
void test('all three recovery namespaces reject each other without changing accepted ciphertext', async () => {
  const original = intent(),
    reservation = await sealReservationIntent(original, secret);
  const sales: SalesIntent = {
    ...original,
    path: '/sales/v1/commands',
    body: JSON.stringify({
      command: 'SubmitSalesOrder',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'sales-order', id: randomUUID() },
      payload: {},
      preconditions: {},
    }),
  };
  const salesCipher = await sealSalesIntent(sales, secret);
  const legacy = await sealIntent(
    {
      accountId: original.accountId,
      personId: original.personId,
      role: 'ACT-PROC',
      path: '/purchasing/operational-orders',
      body: '{}',
    },
    secret,
  );
  await assert.rejects(openSalesIntent(reservation, secret));
  await assert.rejects(openIntent(reservation, secret));
  await assert.rejects(openReservationIntent(salesCipher, secret));
  await assert.rejects(openReservationIntent(legacy, secret));
  assert.deepEqual(await openSalesIntent(salesCipher, secret), sales);
});
void test('Reservation recovery refuses unknown command/fields, wrong path/role and malformed quantities before persistence', async () => {
  const original = intent(),
    body = JSON.parse(original.body) as { command: string; payload: Record<string, string> };
  for (const kg of ['0', '01', '1.5', '۱', '1\n', '1e2', '100000000000000000000']) {
    const bad = { ...body, payload: { ...body.payload, kg } };
    await assert.rejects(sealReservationIntent({ ...original, body: JSON.stringify(bad) }, secret));
  }
  await assert.rejects(
    sealReservationIntent(
      { ...original, body: original.body.replace('RequestReservation', 'ReleaseReservation') },
      secret,
    ),
  );
  await assert.rejects(
    sealReservationIntent({ ...original, path: '/sales/v1/commands' as never }, secret),
  );
  await assert.rejects(sealReservationIntent({ ...original, role: 'ACT-WH' as never }, secret));
  await assert.rejects(
    sealReservationIntent({ ...original, extra: 'private' } as ReservationIntent, secret),
  );
  await assert.rejects(
    sealReservationIntent({ ...original, body: JSON.stringify({ ...body, extra: true }) }, secret),
  );
  const duplicate = original.body.replace(
    '"contract_version":1',
    '"contract_version":1,"contract_version":1',
  );
  await assert.rejects(sealReservationIntent({ ...original, body: duplicate }, secret));
});
void test('activation recovery binds an existing target and an exactly empty payload', async () => {
  const original = intent(),
    body = reservationCommandBody('ActivateReservation', randomUUID(), {});
  assert.equal(
    (
      await openReservationIntent(
        await sealReservationIntent({ ...original, body }, secret),
        secret,
      )
    ).body,
    body,
  );
  const bad = { ...JSON.parse(body), payload: { kg: '1' } } as object;
  await assert.rejects(sealReservationIntent({ ...original, body: JSON.stringify(bad) }, secret));
});
