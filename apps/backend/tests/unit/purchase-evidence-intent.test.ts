import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { commandBody, openIntent, sealIntent, type Intent } from '../../src/operator/intent.js';

void test('Purchasing documentary recovery keeps exact envelope bytes and admits only Procurement path/role pairs', async () => {
  const secret = randomBytes(32).toString('base64url');
  for (const path of ['/purchasing/purchases', '/purchasing/proformas']) {
    const intent: Intent = {
      accountId: 'personal-account',
      personId: 'individual',
      role: 'ACT-PROC',
      path,
      body: commandBody(
        path.endsWith('purchases') ? 'RecordCompletedPurchase' : 'RecordPurchaseProformaSent',
        path.endsWith('purchases') ? 'purchase-record' : 'purchase-proforma',
        { reference: 'اصل سند' },
      ),
    };
    assert.deepEqual(await openIntent(await sealIntent(intent, secret), secret), intent);
    await assert.rejects(
      openIntent(await sealIntent({ ...intent, role: 'ACT-WH' }, secret), secret),
    );
  }
});
