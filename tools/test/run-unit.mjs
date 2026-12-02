import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import '../build/operator-assets.mjs';
const files = [
  'apps/backend/dist/tests/unit/production-execution-ui.test.js',
  'apps/backend/dist/tests/unit/production-execution-intent.test.js',
  'apps/backend/dist/tests/unit/execution-reads.test.js',
  'apps/backend/dist/tests/unit/inventory-execution-reads.test.js',
  'packages/shared-kernel/dist/tests/unit/binding.test.js',
  'packages/shared-kernel/dist/tests/unit/canonical-json.test.js',
  'packages/shared-kernel/dist/tests/unit/execute.test.js',
  'packages/shared-kernel/dist/tests/unit/admission.test.js',
  'apps/backend/dist/tests/unit/config.test.js',
  'apps/backend/dist/tests/unit/browser-intent.test.js',
  'apps/backend/dist/tests/unit/browser-display.test.js',
  'apps/backend/dist/tests/unit/operator-lifecycle.test.js',
  'apps/backend/dist/tests/unit/http-host.test.js',
  'apps/backend/dist/tests/unit/logger.test.js',
  'apps/backend/dist/tests/unit/identity.test.js',
  'apps/backend/dist/tests/unit/inventory-quantity.test.js',
  'apps/backend/dist/tests/unit/inventory-boundaries.test.js',
  'apps/backend/dist/tests/unit/inventory-discovery.test.js',
  'apps/backend/dist/tests/unit/inventory-ui.test.js',
  'apps/backend/dist/tests/unit/receipt.test.js',
  'apps/backend/dist/tests/unit/purchase.test.js',
  'apps/backend/dist/tests/unit/inbound-values.test.js',
  'apps/backend/dist/tests/unit/jalali-picker.test.js',
  'apps/backend/dist/tests/unit/receiving.test.js',
  'apps/backend/dist/tests/unit/receiving-projection.test.js',
  'apps/backend/dist/tests/unit/invoice-evidence.test.js',
  'apps/backend/dist/tests/unit/inventory-availability.test.js',
  'apps/backend/dist/tests/unit/sales.test.js',
  'apps/backend/dist/tests/unit/sales-browser.test.js',
  'apps/backend/dist/tests/unit/sales-ui.test.js',
  'apps/backend/dist/tests/unit/sales-intent.test.js',
  'apps/backend/dist/tests/unit/inventory-sales-discovery.test.js',
  'apps/backend/dist/tests/unit/reservation.test.js',
  'apps/backend/dist/tests/unit/reservation-reads.test.js',
  'apps/backend/dist/tests/unit/reservation-cursors.test.js',
  'apps/backend/dist/tests/unit/reservation-ui.test.js',
  'apps/backend/dist/tests/unit/reservation-intent.test.js',
  'apps/backend/dist/tests/unit/shipping-reads.test.js',
  'apps/backend/dist/tests/unit/shipping-cursors.test.js',
  'apps/backend/dist/tests/unit/shipping-ui.test.js',
  'apps/backend/dist/tests/unit/shipping-intent.test.js',
  'apps/backend/dist/tests/unit/shipping.test.js',
  'apps/backend/dist/tests/unit/inventory-production.test.js',
  'apps/backend/dist/tests/unit/inventory-inbound-receiving.test.js',
  'apps/backend/dist/tests/unit/production.test.js',
  'apps/backend/dist/tests/unit/production-reads.test.js',
  'apps/backend/dist/tests/unit/production-cursors.test.js',
  'apps/backend/dist/tests/unit/production-ui.test.js',
  'apps/backend/dist/tests/unit/production-intent.test.js',
  'apps/backend/dist/tests/unit/inventory-production-discovery.test.js',
  'apps/backend/dist/tests/unit/genealogy.test.js',
  'apps/backend/dist/tests/unit/genealogy-http.test.js',
  'apps/backend/dist/tests/unit/genealogy-browser-http.test.js',
  'apps/backend/dist/tests/unit/genealogy-ui.test.js',
  'tools/test/migration-guard.test.mjs',
];
for (const f of files) if (!existsSync(f)) throw new Error('Missing compiled test: ' + f);
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], {
  encoding: 'utf8',
});
process.stdout.write(r.stdout ?? '');
process.stderr.write(r.stderr ?? '');
const text = (r.stdout ?? '') + (r.stderr ?? '');
if (r.status !== 0 || !/tests [1-9][0-9]*/.test(text) || /skipped [1-9]/.test(text))
  process.exitCode = 1;
