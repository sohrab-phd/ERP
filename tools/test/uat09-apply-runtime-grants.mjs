import { Pool } from 'pg';
import { grantRuntime } from '../db/runtime-grants.mjs';
import { validateTestDatabase } from '../db/reset-test.mjs';

if (process.env.NODE_ENV !== 'test' || !process.env.TEST_DATABASE_ACK?.endsWith('_test'))
  throw new Error('Disposable test database required');
const runtime = new URL(process.env.TEST_DATABASE_URL);
const owner = new URL(process.env.MIGRATION_DATABASE_URL);
if (runtime.hostname !== '127.0.0.1' || runtime.host !== owner.host || runtime.pathname !== owner.pathname || runtime.pathname.slice(1) !== process.env.TEST_DATABASE_ACK)
  throw new Error('Test database identity mismatch');
const verified = await validateTestDatabase();
const pool = new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL, max: 1 });
try { const client = await pool.connect(); try { await grantRuntime(client, verified.runtimeRole); } finally { client.release(); } }
finally { await pool.end(); }
