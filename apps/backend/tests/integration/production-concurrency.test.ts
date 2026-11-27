import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase, type DatabaseFixture } from '../support/database-fixture.js';
import { completed } from '../support/receipt-harness.js';
import { balance, reservationCommand, activate } from '../support/reservation-harness.js';
import {
  productionApp,
  productionCommand,
  productionCounts,
} from '../support/production-harness.js';
import { productionMesRegressionApp } from '../support/production-mes-regression-harness.js';
import { mesFacts } from '../support/mes-browser-harness.js';

async function lockedCompetition<T>(
  db: DatabaseFixture,
  unitId: string,
  launch: () => readonly Promise<T>[],
): Promise<T[]> {
  const blocker = await db.owner.connect();
  let pending: readonly Promise<T>[] = [];
  try {
    await blocker.query('BEGIN');
    const pid = (await blocker.query<{ pid: number }>('SELECT pg_backend_pid() pid')).rows[0]
      ?.pid as number;
    await blocker.query('SELECT unit_id FROM inventory.unit WHERE unit_id=$1 FOR UPDATE', [unitId]);
    pending = launch();
    let waiters = 0;
    for (let i = 0; i < 80; i++) {
      waiters = Number(
        (
          await db.owner.query<{ n: number }>(
            'WITH RECURSIVE blocked(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid FROM pg_stat_activity a JOIN blocked b ON b.pid=ANY(pg_blocking_pids(a.pid))) SELECT count(*)::int n FROM blocked',
            [pid],
          )
        ).rows[0]?.n,
      );
      if (waiters >= 2) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(
      waiters >= 2,
      'both competing requests must be live in the actual PostgreSQL lock graph',
    );
    await blocker.query('COMMIT');
    return await Promise.all(pending);
  } finally {
    await blocker.query('ROLLBACK');
    await Promise.allSettled(pending);
    blocker.release();
  }
}

void test('same-key concurrent completions replay once; different keys/principals cannot consume operation twice', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const p = await h.prepare(),
        c = h.confirm(p.ops[0]!, p.source);
      const results = await Promise.all([h.run(c, h.operator), h.run(c, h.operator)]);
      results.forEach((r) => completed(r, 'accepted'));
      assert.equal(results.filter((r) => r.status === 'completed' && r.replayed).length, 1);
      assert.equal((await h.run(c, h.other)).status, 'conflict');
      const q = await h.prepare(),
        d = h.confirm(q.ops[0]!, q.source);
      const race = await lockedCompetition(db, q.source, () => [
        h.run(d, h.operator),
        h.run({ ...d, idempotency_key: randomUUID() }, h.other),
      ]);
      assert.equal(
        race.filter((r) => r.status === 'completed' && r.result.outcome === 'accepted').length,
        1,
      );
      assert.equal(
        race.filter((r) => r.status === 'completed' && r.result.family === 'GUARD_STATE').length,
        1,
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            "SELECT count(*)::int n FROM production.source_fact WHERE kind='CONSUMPTION' AND operation_id=$1",
            [q.ops[0]],
          )
        ).rows[0]?.n,
        1,
      );
      assert.deepEqual(await balance(db, q.source), { on_hand: '0', reserved: '0' });
    } finally {
      await h.app.stop();
    }
  }));
void test('overlapping Production allocations may plan but only one order may physically issue a source', async () =>
  withDatabase(async (db) => {
    const h = await productionApp(db);
    try {
      const source = await h.stock('110'),
        a = await h.prepare({ source, issue: false }),
        b = await h.prepare({ source, issue: false });
      const race = await lockedCompetition(db, source, () => [h.run(a.issue), h.run(b.issue)]);
      assert.equal(
        race.filter((r) => r.status === 'completed' && r.result.outcome === 'accepted').length,
        1,
      );
      assert.equal(
        race.filter(
          (r) =>
            r.status === 'completed' &&
            r.result.outcome === 'rejected' &&
            ['GUARD_CONFLICT', 'GUARD_STATE'].includes(r.result.family ?? ''),
        ).length,
        1,
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            "SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1 AND state='ACTIVE'",
            [source],
          )
        ).rows[0]?.n,
        1,
      );
      assert.deepEqual(await balance(db, source), { on_hand: '110', reserved: '0' });
    } finally {
      await h.app.stop();
    }
  }));
void test('Production issue competes atomically with Sales reservation without double allocation', async () =>
  withDatabase(async (db) => {
    const h = await productionApp(db);
    try {
      const p = await h.prepare({ issue: false }),
        s = await h.order([p.source], { demandedKg: '110' });
      const request = reservationCommand(s.orderId, s.itemId, p.source, '110');
      completed(await h.salesRun(request), 'accepted');
      const results = await lockedCompetition(db, p.source, () => [
        h.run(p.issue),
        h.salesRun(activate(request)),
      ]);
      assert.equal(
        results.filter((r) => r.status === 'completed' && r.result.outcome === 'accepted').length,
        1,
      );
      assert.equal(
        results.filter((r) => r.status === 'completed' && r.result.outcome === 'rejected').length,
        1,
      );
      const issues = (
        await db.owner.query<{ n: number }>(
          "SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1 AND state='ACTIVE'",
          [p.source],
        )
      ).rows[0]?.n;
      const stock = await balance(db, p.source);
      assert.equal(stock.on_hand, '110');
      assert.equal(stock.reserved, issues === 1 ? '0' : '110');
    } finally {
      await h.app.stop();
    }
  }));
void test('reserved shipment retains ownership against Production issue, including concurrent dispatch', async () =>
  withDatabase(async (db) => {
    const h = await productionApp(db);
    try {
      const p = await h.prepare({ issue: false }),
        s = await h.order([p.source], { demandedKg: '110' }),
        claim = await h.claim(s.orderId, s.itemId, p.source, '110'),
        ready = await h.ready(s.orderId, [claim.target.id]);
      const [issue, dispatch] = await Promise.all([
        h.run(p.issue),
        h.app.command(JSON.stringify(ready.dispatch), h.ship),
      ]);
      completed(issue, 'rejected');
      completed(dispatch, 'accepted');
      assert.deepEqual(await balance(db, p.source), { on_hand: '0', reserved: '0' });
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1',
            [p.source],
          )
        ).rows[0]?.n,
        0,
      );
    } finally {
      await h.app.stop();
    }
  }));
void test('station activity posts no quantity; route order blocks skipping and intact WIP finalization adds no quantity', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const p = await h.prepare({ handoff: true });
      const before = await productionCounts(db);
      completed(await h.run(h.begin(p.ops[0]!), h.operator), 'accepted');
      assert.equal((await productionCounts(db)).ledger, before.ledger);
      completed(await h.run(h.begin(p.ops[2]!), h.operator), 'rejected', 'GUARD_STATE');
      completed(await h.run(h.confirm(p.ops[0]!, p.source), h.operator), 'accepted');
      const after = await productionCounts(db);
      const outputId = (await mesFacts(db, p.orderId)).find(({ kind }) => kind === 'OUTPUT')?.data
        .unitId;
      assert.ok(typeof outputId === 'string');
      completed(await h.run(h.confirm(p.ops[1]!), h.operator), 'accepted');
      assert.equal((await productionCounts(db)).ledger, after.ledger);
      completed(await h.run(h.confirm(p.ops[2]!), h.operator), 'accepted');
      assert.equal((await productionCounts(db)).ledger, after.ledger);
      assert.deepEqual(await balance(db, outputId), { on_hand: '110', reserved: '0' });
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM inventory.unit WHERE unit_id=$1',
            [outputId],
          )
        ).rows[0]?.state,
        'AVAILABLE',
      );
      assert.deepEqual(
        (await mesFacts(db, p.orderId)).filter(({ kind }) => kind === 'FINALIZED'),
        [{ operationId: p.ops[2], kind: 'FINALIZED', data: { unitId: outputId } }],
      );
      completed(
        await h.run(productionCommand('CompleteProductionOrder', p.orderId), h.planner),
        'accepted',
      );
    } finally {
      await h.app.stop();
    }
  }));

void test('a multiple-input instruction rejects overclaimed mass or unapproved sources before recording exact lineage', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db);
    try {
      const second = await h.stock('8');
      const unrelated = await h.stock('1');
      const p = await h.prepare({ kg: '2', additional: [{ unitId: second, kg: '8' }] });
      const inputs = [
        { unitId: p.source, kg: '2' },
        { unitId: second, kg: '8' },
      ];
      const before = await productionCounts(db);
      const result = (sources: typeof inputs, kg: string, scrapKg?: string) =>
        h.run(
          productionCommand('ConfirmStationInstruction', p.ops[0]!, {
            revision: 1,
            inputs: sources,
            output: { kg },
            ...(scrapKg === undefined ? {} : { scrap: [{ sourceUnitId: p.source, kg: scrapKg }] }),
          }),
          h.operator,
        );
      completed(await result(inputs, '11'), 'rejected', 'GUARD_INVARIANT');
      completed(await result(inputs, '6', '4'), 'rejected', 'GUARD_INVARIANT');
      completed(
        await result([...inputs, { unitId: unrelated, kg: '1' }], '11'),
        'rejected',
        'GUARD_ACTOR',
      );
      assert.equal((await productionCounts(db)).facts, before.facts);
      assert.equal((await productionCounts(db)).ledger, before.ledger);
      completed(await result(inputs, '10'), 'accepted');
      const output = (await mesFacts(db, p.orderId)).find(({ kind }) => kind === 'OUTPUT')?.data;
      assert.ok(output && typeof output.unitId === 'string');
      assert.equal(output.kg, '10');
      assert.deepEqual(output.sourceUnitIds, [p.source, second]);
      for (const { unitId } of inputs)
        assert.deepEqual(await balance(db, unitId), { on_hand: '0', reserved: '0' });
      assert.deepEqual(await balance(db, unrelated), { on_hand: '1', reserved: '0' });
      assert.deepEqual(await balance(db, output.unitId), { on_hand: '10', reserved: '0' });
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int n FROM production.product_batch WHERE order_id=$1',
            [p.orderId],
          )
        ).rows[0]?.n,
        1,
      );
    } finally {
      await h.app.stop();
    }
  }));
void test('station assignment revoked during Inventory lock wait cannot publish tentative production facts', async () =>
  withDatabase(async (db) => {
    const h = await productionMesRegressionApp(db),
      blocker = await db.owner.connect();
    try {
      const p = await h.prepare(),
        command = h.confirm(p.ops[0]!, p.source, '110', '100', '10'),
        before = await productionCounts(db);
      await blocker.query('BEGIN');
      const pid = (await blocker.query<{ pid: number }>('SELECT pg_backend_pid() pid')).rows[0]
        ?.pid as number;
      await blocker.query('SELECT unit_id FROM inventory.unit WHERE unit_id=$1 FOR UPDATE', [
        p.source,
      ]);
      const pending = h.run(command, h.operator);
      let waiting = false;
      for (let i = 0; i < 40; i++) {
        waiting = (
          await db.owner.query<{ waiting: boolean }>(
            'SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) waiting',
            [pid],
          )
        ).rows[0]?.waiting as boolean;
        if (waiting) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal(waiting, true, 'must observe real Inventory lock wait before revocation');
      await h.revokeStation(h.operator);
      await blocker.query('COMMIT');
      completed(await pending, 'rejected', 'GUARD_ACTOR');
      assert.equal((await productionCounts(db)).facts, before.facts);
      assert.equal((await productionCounts(db)).ledger, before.ledger);
      assert.deepEqual(await balance(db, p.source), { on_hand: '110', reserved: '0' });
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await h.app.stop();
    }
  }));
