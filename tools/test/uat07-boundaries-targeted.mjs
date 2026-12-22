import { spawnSync } from 'node:child_process';

const pattern = 'Sales draft revisions serialize';
const result = spawnSync(process.execPath, [
  '--test', '--test-concurrency=1', `--test-name-pattern=${pattern}`,
  'apps/backend/dist/tests/integration/sales-registration-targeted.test.js',
], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
