import { spawnSync } from 'node:child_process';

const result = spawnSync(process.execPath, [
  '--test',
  '--test-name-pattern=Sales role and exact customer isolation',
  'apps/backend/dist/tests/integration/sales.test.js',
], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
