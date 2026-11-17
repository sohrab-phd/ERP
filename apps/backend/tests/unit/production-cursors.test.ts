import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { ProductionReadCursors } from '../../src/transport/production-cursors.js';

void test('Production cursor binds caller/session/customer/filters and keeps original five-minute lifetime', () => {
  let now = 1000;
  const cursors = new ProductionReadCursors(
    'synthetic-test-secret',
    'http://127.0.0.1:3210',
    () => now,
  );
  const material = {
    session: 'a',
    customer: randomUUID(),
    kind: 'orders/query',
    filters: { state: 'ACTIVE' },
    limit: 10,
  };
  const binding = cursors.binding(material),
    id = randomUUID();
  const first = cursors.next(id, now, binding);
  assert.deepEqual(cursors.read(first, binding), { afterId: id, issuedAt: 1000 });
  for (const changed of [
    { ...material, session: 'b' },
    { ...material, customer: randomUUID() },
    { ...material, kind: 'orders/detail' },
    { ...material, filters: {} },
    { ...material, limit: 25 },
  ])
    assert.throws(() => cursors.read(first, cursors.binding(changed)));
  assert.throws(() =>
    cursors.read(first.slice(0, -1) + (first.endsWith('a') ? 'b' : 'a'), binding),
  );
  assert.throws(() => cursors.read('x'.repeat(2049), binding));
  now = 300999;
  const second = cursors.next(randomUUID(), cursors.read(first, binding).issuedAt, binding);
  assert.equal(cursors.read(second, binding).issuedAt, 1000);
  now = 301000;
  assert.throws(() => cursors.read(first, binding));
  assert.throws(() => cursors.read(second, binding));
});
