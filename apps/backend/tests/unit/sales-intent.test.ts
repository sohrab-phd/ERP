import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  openSalesIntent,
  sealSalesIntent,
  salesCommandFits,
  type SalesIntent,
} from '../../src/operator/sales-intent.js';
import { openIntent, sealIntent } from '../../src/operator/intent.js';

const secret = randomBytes(32).toString('base64url');
const intent = (): SalesIntent => ({
  installationId: randomUUID(),
  authorityScopeId: randomUUID(),
  accountId: randomUUID(),
  personId: randomUUID(),
  role: 'ACT-SALES',
  customerId: randomUUID(),
  path: '/sales/v1/commands',
  body: JSON.stringify({
    command: 'SubmitSalesOrder',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'sales-order', id: randomUUID() },
    payload: {},
    preconditions: {},
  }),
});
void test('Sales encrypted recovery preserves exact target, key and serialized body without plaintext disclosure', async () => {
  const original = intent();
  const encrypted = await sealSalesIntent(original, secret);
  assert.ok(!encrypted.includes(original.body));
  assert.ok(!encrypted.includes(original.customerId));
  assert.deepEqual(await openSalesIntent(encrypted, secret), original);
  assert.notEqual(encrypted, await sealSalesIntent(original, secret));
  await assert.rejects(openSalesIntent(encrypted, randomBytes(32).toString('base64url')));
  const damaged = JSON.parse(encrypted) as { ciphertext: string };
  damaged.ciphertext =
    (damaged.ciphertext.startsWith('A') ? 'B' : 'A') + damaged.ciphertext.slice(1);
  await assert.rejects(openSalesIntent(JSON.stringify(damaged), secret));
});
void test('Persistent registration recovery preserves every command, original customer and large partial-save envelope', async () => {
  for (const command of [
    'InitializeSalesRegistration',
    'SaveSalesRegistration',
    'FinalizeSalesRegistration',
    'DiscardSalesRegistration',
  ]) {
    const value = intent();
    const envelope = JSON.parse(value.body) as { command: string; payload: object };
    envelope.command = command;
    envelope.payload =
      command === 'InitializeSalesRegistration'
        ? { customerId: value.customerId }
        : command === 'SaveSalesRegistration'
          ? {
              expectedRevision: 1,
              stage: 'SPECIFICATIONS',
              lines: [{ description: 'ف'.repeat(3000) }],
            }
          : { expectedRevision: 1 };
    value.body = JSON.stringify(envelope);
    assert.equal(salesCommandFits(value.body), true);
    assert.deepEqual(await openSalesIntent(await sealSalesIntent(value, secret), secret), value);
    if (command === 'InitializeSalesRegistration')
      await assert.rejects(sealSalesIntent({ ...value, customerId: randomUUID() }, secret));
  }
  const value = intent();
  const envelope = JSON.parse(value.body) as { command: string; payload: object };
  envelope.command = 'FinalizeSalesRegistration';
  envelope.payload = { unexpected: 'ف'.repeat(3000) };
  assert.equal(salesCommandFits(JSON.stringify(envelope)), false);
});
void test('Sales and accepted PROC/WH recovery namespaces cannot decrypt each other', async () => {
  const original = intent();
  await assert.rejects(openIntent(await sealSalesIntent(original, secret), secret));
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
  await assert.rejects(openSalesIntent(legacy, secret));
});
void test('Sales recovery rejects changed customer draft binding, unknown actions and oversize envelopes before persistence', async () => {
  const original = intent();
  await assert.rejects(
    sealSalesIntent(
      { ...original, body: original.body.replace('SubmitSalesOrder', 'CloseSalesOrder') },
      secret,
    ),
  );
  await assert.rejects(sealSalesIntent({ ...original, body: ' '.repeat(4097) }, secret));
  await assert.rejects(
    sealSalesIntent(
      {
        ...original,
        body: JSON.stringify({
          command: 'DraftSalesOrder',
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'sales-order', id: randomUUID() },
          payload: { customerId: randomUUID() },
          preconditions: {},
        }),
      },
      secret,
    ),
  );
});

void test('Sales draft recovery keeps the larger multiline payload bound to the same customer and key', async () => {
  const original = intent();
  const item = { description: '😀\n"\\ک'.repeat(400) };
  const body = JSON.stringify({
    ...JSON.parse(original.body),
    command: 'DraftSalesOrder',
    payload: { customerId: original.customerId, items: Array(8).fill(item) },
  });
  assert.ok(Buffer.byteLength(body) > 4096);
  const draft = { ...original, body };
  assert.deepEqual(await openSalesIntent(await sealSalesIntent(draft, secret), secret), draft);
  await assert.rejects(
    sealSalesIntent(
      { ...draft, body: body.replace('DraftSalesOrder', 'SubmitSalesOrder') },
      secret,
    ),
  );
  await assert.rejects(sealSalesIntent({ ...draft, body: body + ' '.repeat(128 * 1024) }, secret));
});

void test('Mixed assessment recovery retains the original serialized command and scope', async () => {
  const value = intent();
  value.body = JSON.stringify({
    command: 'RecordFulfillmentMixed',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'fulfillment-assessment', id: randomUUID() },
    payload: {
      lineMethods: [
        { itemId: randomUUID(), method: 'MAKE' },
        { itemId: randomUUID(), method: 'STOCK' },
      ],
      selections: [],
    },
    preconditions: {},
  });
  assert.deepEqual(await openSalesIntent(await sealSalesIntent(value, secret), secret), value);
});
