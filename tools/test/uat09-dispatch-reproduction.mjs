import { spawnSync } from 'node:child_process';
const pattern = 'station activity posts no quantity; route order blocks skipping|PLAN-only cookie journey discovers MAKE demand';
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', `--test-name-pattern=${pattern}`,
  'apps/backend/dist/tests/integration/production-concurrency.test.js',
  'apps/backend/dist/tests/integration/production-planning-browser.test.js'], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
