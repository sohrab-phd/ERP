import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { executionCommandBody } from '../../src/operator/execution.js';
import {
  openExecutionIntent,
  sealExecutionIntent,
  type ExecutionIntent,
} from '../../src/operator/execution-intent.js';
import { openProductionIntent } from '../../src/operator/production-intent.js';
const secret = randomBytes(32).toString('base64url');
function intent(): ExecutionIntent {
  return {
    installationId: randomUUID(),
    authorityScopeId: randomUUID(),
    accountId: randomUUID(),
    personId: randomUUID(),
    customerId: randomUUID(),
    role: 'ACT-OP',
    path: '/production-execution/v1/commands',
    body: executionCommandBody('CompleteProductionOperation', randomUUID(), {
      inputs: [],
      outputs: [],
      residuals: [],
      scraps: [],
      finalizeUnitIds: [],
    }),
  };
}
void test('execution encrypted recovery preserves exact request and isolates Planning namespace, encryption key and tampering', async () => {
  const original = intent(),
    sealed = await sealExecutionIntent(original, secret);
  assert.deepEqual(await openExecutionIntent(sealed, secret), original);
  assert.ok(!sealed.includes(original.body));
  assert.ok(!sealed.includes(original.customerId));
  await assert.rejects(openProductionIntent(sealed, secret));
  await assert.rejects(openExecutionIntent(sealed, randomBytes(32).toString('base64url')));
  const tampered = JSON.parse(sealed) as { ciphertext: string };
  tampered.ciphertext = (tampered.ciphertext[0] === 'A' ? 'B' : 'A') + tampered.ciphertext.slice(1);
  await assert.rejects(openExecutionIntent(JSON.stringify(tampered), secret));
});
void test('execution recovery rejects substituted account/scope fields, unsupported role/path and command-role mismatches before persistence', async () => {
  const original = intent();
  for (const mutation of [
    { role: 'ACT-WH' },
    { role: 'ACT-PLAN' },
    { path: '/production/v1/commands' },
    { personId: '' },
    { customerId: '*' },
    { actor: randomUUID() },
    { body: executionCommandBody('CloseProductionOrder', randomUUID()) },
  ])
    await assert.rejects(
      sealExecutionIntent({ ...original, ...mutation } as ExecutionIntent, secret),
    );
  const manager = {
    ...original,
    role: 'ACT-PLAN' as const,
    body: executionCommandBody('CloseProductionOrder', randomUUID()),
  };
  assert.deepEqual(
    await openExecutionIntent(await sealExecutionIntent(manager, secret), secret),
    manager,
  );
  const sealed = await sealExecutionIntent(original, secret);
  await assert.rejects(
    openExecutionIntent(JSON.stringify({ ...(JSON.parse(sealed) as object), extra: true }), secret),
  );
});
