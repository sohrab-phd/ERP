import { spawnSync } from 'node:child_process';

const pattern = [
  'own approved allocation bounds',
  'overlapping Production allocations',
  'Production issue competes atomically',
  'real reservation REQUESTED',
  'accepted request and activation replay',
  'nonconfirmed demand, unknown item',
  'requested kg aggregate cannot exceed',
  'concurrent requests on different Units',
  'existing ACTIVE claim cannot be stolen',
  'audit write failure rolls activation',
  'Production rejects copied or caller-fabricated contexts',
  'Production HTTP uses current staff role',
].join('|');
const result = spawnSync(process.execPath, [
  '--test', '--test-concurrency=1', `--test-name-pattern=${pattern}`,
  'apps/backend/dist/tests/integration/reservation.test.js',
  'apps/backend/dist/tests/integration/production-allocation.test.js',
  'apps/backend/dist/tests/integration/production-concurrency.test.js',
  'apps/backend/dist/tests/integration/production-security.test.js',
], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
