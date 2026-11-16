import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import {
  sealShippingIntent,
  openShippingIntent,
  type ShippingIntent,
} from '../../src/operator/shipping-intent.js';
import { shippingCommandBody, type ShippingCommand } from '../../src/operator/shipping.js';
import { openReservationIntent } from '../../src/operator/reservation-intent.js';
import { openSalesIntent } from '../../src/operator/sales-intent.js';
import { openIntent } from '../../src/operator/intent.js';
import {
  admitBrowser,
  browserSession,
  cookieName,
  type BrowserConfig,
} from '../../src/transport/browser-session.js';
import type { SelfSession } from '../../src/modules/identity/index.js';
const secret = randomBytes(32).toString('base64url');
function intent(
  command: ShippingCommand = 'DraftPackage',
  payload: Record<string, unknown> = { orderId: randomUUID(), reservationIds: [randomUUID()] },
): ShippingIntent {
  return {
    installationId: randomUUID(),
    authorityScopeId: randomUUID(),
    accountId: randomUUID(),
    personId: randomUUID(),
    role: 'ACT-SHIP',
    customerId: randomUUID(),
    path: '/shipping/v1/commands',
    body: shippingCommandBody(command, randomUUID(), payload),
  };
}
void test('Shipping ciphertext retains exact original material/key and authenticates AAD and secret', async () => {
  const original = intent(),
    sealed = await sealShippingIntent(original, secret);
  assert.deepEqual(await openShippingIntent(sealed, secret), original);
  assert.ok(!sealed.includes(original.body));
  assert.ok(!sealed.includes(original.customerId));
  await assert.rejects(openShippingIntent(sealed, randomBytes(32).toString('base64url')));
  for (const open of [openIntent, openSalesIntent, openReservationIntent])
    await assert.rejects(open(sealed, secret));
  const value = JSON.parse(sealed) as { ciphertext: string };
  value.ciphertext = (value.ciphertext[0] === 'A' ? 'B' : 'A') + value.ciphertext.slice(1);
  await assert.rejects(openShippingIntent(JSON.stringify(value), secret));
});
void test('recovery supports exactly eight fixed payloads and rejects role/path/key/material substitutions', async () => {
  const cases: [ShippingCommand, Record<string, unknown>][] = [
    ['DraftPackage', { orderId: randomUUID(), reservationIds: [randomUUID()] }],
    ['DraftShipment', { orderId: randomUUID() }],
    ['AssignPackageToShipment', { shipmentId: randomUUID() }],
    ...(
      [
        'PackPackage',
        'UnpackPackage',
        'MarkShipmentReady',
        'StartLoading',
        'DispatchShipment',
      ] as ShippingCommand[]
    ).map((c) => [c, {}] as [ShippingCommand, Record<string, unknown>]),
  ];
  for (const [command, payload] of cases) {
    const value = intent(command, payload);
    assert.deepEqual(
      await openShippingIntent(await sealShippingIntent(value, secret), secret),
      value,
    );
  }
  const good = intent(),
    parsed = JSON.parse(good.body) as Record<string, unknown>;
  for (const change of [
    { role: 'ACT-SALES' },
    { path: '/shippings/v1/commands' },
    { customerId: 'bad' },
    { body: JSON.stringify({ ...parsed, actorRole: 'ACT-SHIP' }) },
    { body: JSON.stringify({ ...parsed, idempotency_key: 'invalid' }) },
    { body: JSON.stringify({ ...parsed, command: 'ConfirmDelivery' }) },
    { body: JSON.stringify({ ...parsed, payload: { orderId: randomUUID(), reservationIds: [] } }) },
  ]) {
    await assert.rejects(sealShippingIntent({ ...good, ...change } as ShippingIntent, secret));
  }
});
function admitted(config: BrowserConfig, token = randomBytes(32).toString('base64url')) {
  const r = new IncomingMessage(new Socket());
  r.method = 'GET';
  r.headers = {
    host: new URL(config.origin).host,
    'x-erp-browser': '1',
    'sec-fetch-site': 'same-origin',
    cookie: cookieName(config) + '=' + token,
  };
  r.rawHeaders = [
    'host',
    r.headers.host!,
    'x-erp-browser',
    '1',
    'sec-fetch-site',
    'same-origin',
    'cookie',
    r.headers.cookie!,
  ];
  admitBrowser(r, config, false, true);
  return r;
}
void test('Shipping-only session receives the existing bound recovery key without Sales or organizational grants', () => {
  const config: BrowserConfig = {
    origin: 'http://127.0.0.1:3210',
    secret,
    installationId: randomUUID(),
  };
  const self: SelfSession = {
    accountId: randomUUID(),
    personId: randomUUID(),
    username: 'shipping',
    expiresAt: new Date(Date.now() + 60000),
    grants: [],
    hasCustomerSales: false,
    hasCustomerShipping: true,
    installationId: config.installationId,
    authorityScopeId: config.installationId,
  };
  const first = browserSession(admitted(config), self),
    second = browserSession(admitted(config), self);
  assert.ok('browser' in first && 'browser' in second);
  assert.equal(first.browser.hasCustomerSales, false);
  assert.equal(first.browser.hasCustomerShipping, true);
  assert.equal(first.grants.length, 0);
  assert.ok(first.browser.recoveryKey);
  assert.equal(first.browser.recoveryKey, second.browser.recoveryKey);
  assert.notEqual(first.browser.csrf, second.browser.csrf);
  const other = browserSession(admitted(config), { ...self, accountId: randomUUID() });
  assert.ok('browser' in other);
  assert.notEqual(first.browser.recoveryKey, other.browser.recoveryKey);
  const revoked = browserSession(admitted(config), { ...self, hasCustomerShipping: false });
  assert.ok('browser' in revoked);
  assert.equal(revoked.browser.recoveryKey, undefined);
  const foreignConfig = { ...config, installationId: randomUUID() };
  const foreign = browserSession(admitted(foreignConfig), {
    ...self,
    installationId: foreignConfig.installationId,
    authorityScopeId: foreignConfig.installationId,
  });
  assert.ok('browser' in foreign);
  assert.notEqual(first.browser.recoveryKey, foreign.browser.recoveryKey);
  const raw = new IncomingMessage(new Socket());
  assert.equal('browser' in browserSession(raw, self), false);
  const wrong = new IncomingMessage(new Socket());
  wrong.method = 'POST';
  wrong.headers = {
    host: new URL(config.origin).host,
    origin: 'https://other.invalid',
    'x-erp-browser': '1',
    'sec-fetch-site': 'same-origin',
  };
  wrong.rawHeaders = [
    'host',
    wrong.headers.host!,
    'origin',
    wrong.headers.origin!,
    'x-erp-browser',
    '1',
  ];
  assert.throws(() => admitBrowser(wrong, config, false, false));
});
