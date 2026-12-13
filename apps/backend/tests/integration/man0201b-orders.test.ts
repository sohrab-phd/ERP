import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import {
  inboundPeople,
  inboundHarness,
  optionCommand,
  orderCommand,
  completed,
} from '../support/inbound-harness.js';
import { listProcurementOrders } from '../../src/infrastructure/postgresql/inbound-store.js';
import { browserHarness } from '../support/browser-harness.js';

void test('procurement order list counts full filtered population and paginates newest records', () =>
  withDatabase(async (db) => {
    const people = await inboundPeople(db),
      h = inboundHarness(db, people.identity),
      actor = await people.proc.actor();
    const option = optionCommand();
    completed(await h.run(option, actor), 'accepted');
    for (let i = 0; i < 22; i++) {
      const base = orderCommand(option.target.id);
      const lines = base.payload.lines as readonly JsonObject[];
      const cmd = orderCommand(option.target.id, {
        target: { kind: 'operational-purchase-order', id: randomUUID() },
        payload: {
          ...base.payload,
          lines: i === 0 ? [lines[0]!, { ...lines[0]! }] : lines,
          orderReference: `ORDER-${i.toString().padStart(2, '0')}`,
        },
      });
      completed(await h.run(cmd, actor), 'accepted');
    }
    const tx = await db.transactions.begin('read-snapshot');
    try {
      const first = await listProcurementOrders(
        tx.context,
        people.factory,
        people.factory,
        undefined,
        'ORDER-',
      );
      assert.equal(first.total, 22);
      assert.equal(first.totalLines, 23);
      assert.equal(first.items.length, 20);
      assert.equal(first.items[0]?.reference, 'ORDER-21');
      const second = await listProcurementOrders(
        tx.context,
        people.factory,
        people.factory,
        first.nextAfterId,
        'ORDER-',
      );
      assert.equal(second.total, 22);
      assert.equal(second.items.length, 2);
      assert.equal(second.items[1]?.reference, 'ORDER-00');
      const filtered = await listProcurementOrders(
        tx.context,
        people.factory,
        people.factory,
        undefined,
        'ORDER-01',
      );
      assert.equal(filtered.total, 1);
      assert.equal(filtered.items[0]?.reference, 'ORDER-01');
      const foreign = await listProcurementOrders(
        tx.context,
        randomUUID(),
        randomUUID(),
        undefined,
        '',
      );
      assert.equal(foreign.total, 0);
      assert.equal(foreign.items.length, 0);
    } finally {
      await tx.rollback();
      await tx.release();
    }
  }));

void test('procurement order list endpoint denies other roles and malformed input', () =>
  withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const proc = h.client('ACT-PROC'),
        warehouse = h.client('ACT-WH');
      await proc.login();
      await warehouse.login();
      assert.equal((await proc.call('/purchasing/receiving/orders/list', {})).status, 200);
      assert.equal((await warehouse.call('/purchasing/receiving/orders/list', {})).status, 403);
      assert.equal(
        (await proc.call('/purchasing/receiving/orders/list', { afterId: 'invalid' })).status,
        400,
      );
      assert.equal(
        (await proc.call('/purchasing/receiving/orders/list', { extra: true })).status,
        400,
      );
      await proc.call('/identity/logout', {});
      assert.equal((await proc.call('/purchasing/receiving/orders/list', {})).status, 401);
    } finally {
      await h.app.stop();
    }
  }));
