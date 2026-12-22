import { spawnSync } from 'node:child_process';
const result = spawnSync(process.execPath, ['--test', '--test-name-pattern=foreign installation material', 'apps/backend/dist/tests/integration/uat08-allocation-boundaries.test.js'], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
