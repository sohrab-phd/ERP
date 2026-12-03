import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { commandBody, openIntent, sealIntent, type Intent } from '../../src/operator/intent.js';

void test('Invoice documentary recovery preserves exact envelope and confines Sales to the invoice route', async () => {
  const secret = randomBytes(32).toString('base64url');
  const intent: Intent = {
    accountId: 'personal-account',
    personId: 'individual',
    role: 'ACT-SALES',
    path: '/finance/invoice-evidence',
    body: commandBody('RecordIssuedInvoiceEvidence', 'invoice-evidence', {
      invoiceDocumentReference: 'اصل صورتحساب',
    }),
  };
  assert.deepEqual(await openIntent(await sealIntent(intent, secret), secret), intent);
  for (const role of ['ACT-PROC', 'ACT-WH'] as const)
    await assert.rejects(openIntent(await sealIntent({ ...intent, role }, secret), secret));
  for (const path of [
    '/purchasing/purchases',
    '/purchasing/operational-orders',
    '/purchasing/receiving/confirm',
  ])
    await assert.rejects(openIntent(await sealIntent({ ...intent, path }, secret), secret));
});
