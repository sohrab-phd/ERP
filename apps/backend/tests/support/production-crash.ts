import type { CommandRequest } from '@navard/shared-kernel';
import { compose } from '../../src/composition-root.js';
import { installation } from './receipt-harness.js';

/** Disposable Windows test child. The real composition owns admission and commit. */
async function main(encoded: string, token: string, customer: string) {
  const app = compose({
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 0,
    databaseUrl: process.env.TEST_DATABASE_URL!,
    installationId: installation,
    logLevel: 'error',
    commandAdmissionReconciled: true,
  });
  try {
    const actor = await app.identity.context(token, 'ACT-OP', customer);
    const input = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as CommandRequest;
    const result = await app.command(JSON.stringify(input), actor);
    if (result.status !== 'completed' || result.result.outcome !== 'accepted' || result.replayed) {
      process.send?.({ stage: 'unexpected-completion', status: result.status });
      return;
    }
    process.send?.({ stage: 'after-commit' });
    await new Promise<void>(() => undefined);
  } finally {
    await app.stop();
  }
}
if (process.argv[2] === '--production-crash')
  process.once('message', (message: unknown) => {
    if (
      typeof message !== 'object' ||
      message === null ||
      !('token' in message) ||
      !('customer' in message) ||
      typeof message.token !== 'string' ||
      typeof message.customer !== 'string'
    )
      throw new Error('Invalid synthetic IPC input');
    void main(process.argv[3]!, message.token, message.customer).catch(() => {
      process.send?.({ stage: 'child-error' });
      process.exitCode = 1;
    });
  });
