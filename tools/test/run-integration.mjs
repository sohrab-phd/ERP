import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { validateTestDatabase } from '../db/reset-test.mjs';
await validateTestDatabase();
const files = [
  'transaction',
  'outcome-concurrency',
  'replay-audit',
  'crash-retry',
  'migration',
  'permissions',
  'identity',
  'man01-identity',
  'administrator-supervision',
  'administrator-trace',
  'uat01-authorization',
  'uat01-audit',
  'uat02-catalogue',
  'uat02-dependent',
  'uat02-material-projection',
  'uat02-history',
  'uat04-visibility',
  'uat05-registration',
  'inventory',
  'inventory-discovery',
  'receipt',
  'purchase',
  'inbound',
  'inbound-integrity',
  'inbound-http',
  'browser-http',
  'administration-browser',
  'p2-browser-http',
  'inbound-recovery',
  'inbound-additional',
  'receiving',
  'receiving-integrity',
  'purchase-http',
  'purchase-browser',
  'invoice-evidence',
  'invoice-evidence-http',
  'invoice-browser',
  'receipt-http',
  'sales',
  'sales-http',
  'sales-browser',
  'inventory-sales-discovery',
  'reservation',
  'reservation-http',
  'reservation-reads',
  'reservation-browser',
  'shipping',
  'shipping-http',
  'shipping-boundaries',
  'shipping-reads',
  'shipping-browser',
  'shipping-browser-recovery',
  'production',
  'production-allocation',
  'production-concurrency',
  'production-recovery',
  'production-security',
  'production-integrity',
  'production-planning-reads',
  'production-execution-browser',
  'production-mes-browser',
  'uat14-blocked-event',
  'uat15-material-classification',
  'uat15-atomicity',
  'uat15-batch-bound',
  'uat15-verification',
  'uat16-coil-conversion',
  'uat17-final-weighing',
  'uat17-production-fulfillment',
  'uat17-weighing-race',
  'uat17-packed-sum-guard',
  'uat17-finalized-wip',
  'uat17-both-line-measurements',
  'uat17-mixed',
  'uat17-mixed-weighing-race',
  'production-mes-revocation',
  'production-parallel',
  'production-execution-reads',
  'production-planning-browser',
  'production-planning-recovery',
  'production-planning-concurrency',
  'production-planning-security',
  'genealogy',
  'genealogy-security',
  'genealogy-browser',
].map((f) => 'apps/backend/dist/tests/integration/' + f + '.test.js');
files.push('tools/test/uat02-material-selector.test.mjs');
for (const f of files)
  if (!existsSync(f)) throw new Error('Missing compiled integration test: ' + f);
let text = '';
const status = await new Promise((accept, reject) => {
  const child = spawn(process.execPath, ['--test', '--test-concurrency=1', ...files], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  for (const [source, target] of [
    [child.stdout, process.stdout],
    [child.stderr, process.stderr],
  ]) {
    source.setEncoding('utf8');
    source.on('data', (chunk) => {
      text += chunk;
      target.write(chunk);
    });
  }
  child.once('error', reject);
  child.once('close', accept);
});
if (status !== 0 || !/tests [1-9][0-9]*/.test(text) || /skipped [1-9]/.test(text))
  process.exitCode = 1;
