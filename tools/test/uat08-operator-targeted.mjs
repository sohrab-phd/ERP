import { spawnSync } from 'node:child_process';
const result = spawnSync(process.execPath, [
  '--test', '--test-name-pattern=instruction result consumes source once',
  'apps/backend/dist/tests/integration/production.test.js',
], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
