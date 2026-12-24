import { spawnSync } from 'node:child_process';
const result = spawnSync(
  process.execPath,
  [
    '--test',
    '--test-name-pattern=personal station instructions',
    'apps/backend/dist/tests/integration/production-execution-browser.test.js',
  ],
  { stdio: 'inherit', env: process.env },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
