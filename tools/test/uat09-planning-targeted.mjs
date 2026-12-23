import { spawnSync } from 'node:child_process';
const pattern = 'PLAN-only cookie journey discovers MAKE demand|Planning browser denies role/org/customer';
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', `--test-name-pattern=${pattern}`,
  'apps/backend/dist/tests/integration/production-planning-browser.test.js',
  'apps/backend/dist/tests/integration/production-planning-security.test.js',
], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
