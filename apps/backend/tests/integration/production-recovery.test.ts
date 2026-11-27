import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { compose } from '../../src/composition-root.js';
import { withDatabase, type DatabaseFixture } from '../support/database-fixture.js';
import { completed, installation } from '../support/receipt-harness.js';
import { balance } from '../support/reservation-harness.js';
import { lostCommitProxy } from '../support/crash-child.js';
import { productionCommand, productionCounts } from '../support/production-harness.js';
import { mesAccounts, mesBrowserHarness, mesFacts } from '../support/mes-browser-harness.js';

const sourceReady = { on_hand: '110', reserved: '0' };
const sourceUsed = { on_hand: '0', reserved: '0' };
const stationCommand = 'ConfirmStationInstruction';
type Harness = Awaited<ReturnType<typeof mesBrowserHarness>>;
type Fixture = Awaited<ReturnType<Harness['released']>>;

function resultCommand(fixture: Fixture, withLeftovers = false) {
  const unitId = fixture.source.unitId;
  return productionCommand(stationCommand, fixture.operations[0]!.id, {
    revision: 1,
    inputs: [{ unitId, kg: '110' }],
    output: { kg: withLeftovers ? '70' : '110' },
    ...(withLeftovers
      ? {
          remainder: [{ sourceUnitId: unitId, kg: '20' }],
          scrap: [{ sourceUnitId: unitId, kg: '20' }],
        }
      : {}),
  });
}

const token = (h: Harness) => h.people.tokens.get(mesAccounts[0])!;
const operator = (h: Harness) => h.app.identity.context(token(h), 'ACT-OP', h.people.customerId);
async function begin(h: Harness, fixture: Fixture) {
  const actor = await operator(h);
  completed(
    await h.run(
      productionCommand('BeginStationInstruction', fixture.operations[0]!.id, {
        revision: 1,
      }),
      actor,
    ),
    'accepted',
  );
  return actor;
}

async function orderEvidence(db: DatabaseFixture, f: Fixture) {
  return (
    await db.owner.query<{
      operation: string;
      issue: string;
      batches: number;
      origins: number;
      stationResults: number;
      units: number;
    }>(
      `
    SELECT (SELECT state FROM production.operation WHERE operation_id=$1) AS operation,
      (SELECT state FROM inventory.production_issue WHERE unit_id=$2 AND production_order_id=$3) AS issue,
      (SELECT count(*)::int FROM production.product_batch WHERE order_id=$3) AS batches,
      (SELECT count(*)::int FROM inventory.production_origin WHERE production_order_id=$3) AS origins,
      (SELECT count(*)::int FROM production.station_event WHERE operation_id=$1 AND kind='RESULT') AS "stationResults",
      (SELECT count(*)::int FROM inventory.unit) AS units
  `,
      [f.operations[0]!.id, f.source.unitId, f.orderId],
    )
  ).rows[0]!;
}

async function outputId(db: DatabaseFixture, f: Fixture) {
  const outputs = (await mesFacts(db, f.orderId)).filter(
    ({ operationId, kind }) => operationId === f.operations[0]!.id && kind === 'OUTPUT',
  );
  assert.equal(outputs.length, 1);
  assert.equal(outputs[0]?.data.disposition, 'FINAL');
  const id = outputs[0]?.data.unitId;
  assert.ok(typeof id === 'string');
  return id;
}

void test('failures after tentative station owner writes restore the entire Production/IPS/audit/outcome bundle', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const f = await h.released(['PUNCH'], 'MES-ROLLBACK-110', '110');
      const actor = await begin(h, f);
      const input = resultCommand(f, true);
      const before = await productionCounts(db);
      const beforeEvidence = await orderEvidence(db, f);
      for (const [table, timing, condition] of [
        ['production.source_fact', 'INSERT', "NEW.kind='OUTPUT'"],
        ['production.product_batch', 'INSERT', 'true'],
        ['inventory.unit', 'INSERT', "NEW.kind='SHEET'"],
        ['inventory.ledger', 'INSERT', 'NEW.on_hand_delta>0'],
        ['inventory.production_origin', 'INSERT', 'true'],
        ['inventory.production_issue', 'UPDATE', "NEW.state='COMPLETED'"],
        ['production.operation', 'UPDATE', "NEW.state='COMPLETED'"],
        ['production.station_event', 'INSERT', "NEW.kind='RESULT'"],
        ['kernel.command_outcome', 'INSERT', 'true'],
        ['kernel.audit_event', 'INSERT', 'true'],
      ] as const) {
        await db.owner
          .query(`CREATE FUNCTION production.test_failure() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN IF ${condition} THEN RAISE EXCEPTION 'Synthetic production outage' USING ERRCODE='XX000'; END IF; RETURN NEW; END $$`);
        await db.owner.query(`CREATE TRIGGER test_failure BEFORE ${timing} ON ${table}
          FOR EACH ROW EXECUTE FUNCTION production.test_failure()`);
        try {
          assert.equal((await h.run(input, actor)).status, 'technical', table);
          assert.deepEqual(await productionCounts(db), before, table);
          assert.deepEqual(await orderEvidence(db, f), beforeEvidence, table);
          assert.deepEqual(await balance(db, f.source.unitId), sourceReady);
        } finally {
          await db.owner.query(`DROP TRIGGER test_failure ON ${table}`);
          await db.owner.query('DROP FUNCTION production.test_failure()');
        }
      }
      const recovered = completed(await h.run(input, actor), 'accepted');
      assert.equal(recovered.replayed, false);
      assert.deepEqual(await balance(db, f.source.unitId), sourceUsed);
      assert.deepEqual(await balance(db, await outputId(db, f)), { on_hand: '70', reserved: '0' });
      const after = await orderEvidence(db, f);
      assert.equal(after.stationResults, 1);
      assert.equal(after.batches, 1);
      assert.equal(after.origins, 2);
    } finally {
      await h.close();
    }
  }));

void test('lost confirmed station COMMIT reply recovers durable outcome and generated batch without repeating stock', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    const proxy = await lostCommitProxy(process.env.TEST_DATABASE_URL!, { armed: false });
    const proxied = compose({
      nodeEnv: 'test',
      host: '127.0.0.1',
      port: 0,
      databaseUrl: proxy.url,
      installationId: installation,
      logLevel: 'error',
      commandAdmissionReconciled: true,
    });
    try {
      const f = await h.released(['PUNCH'], 'MES-LOST-COMMIT-110', '110');
      const actor = await begin(h, f);
      const proxiedActor = await proxied.identity.context(token(h), 'ACT-OP', h.people.customerId);
      const input = resultCommand(f);
      proxy.arm();
      const result = await proxied.command(JSON.stringify(input), proxiedActor);
      assert.equal(result.status, 'technical');
      if (result.status === 'technical') assert.equal(result.kind, 'uncertain');
      assert.equal(proxy.commitConfirmed(), true);
      const before = await productionCounts(db);
      const beforeEvidence = await orderEvidence(db, f);
      const output = await outputId(db, f);
      assert.equal(beforeEvidence.stationResults, 1);
      assert.equal(beforeEvidence.batches, 1);
      assert.equal(beforeEvidence.origins, 1);
      const retry = completed(await h.run(input, actor), 'accepted');
      assert.equal(retry.replayed, true);
      assert.deepEqual(await productionCounts(db), { ...before, audits: before.audits + 1 });
      assert.deepEqual(await orderEvidence(db, f), beforeEvidence);
      assert.deepEqual(await balance(db, f.source.unitId), sourceUsed);
      assert.deepEqual(await balance(db, output), sourceReady);
      assert.equal(await outputId(db, f), output);
      const canonical = (
        await db.owner.query<{ batchId: string; lotId: string }>(
          `
        SELECT b.batch_id AS "batchId",u.lot_id AS "lotId" FROM production.product_batch b
          JOIN inventory.unit u ON (b.installation_id,b.authority_scope)=(u.installation_id,u.authority_scope)
          WHERE b.order_id=$1 AND u.unit_id=$2`,
          [f.orderId, output],
        )
      ).rows[0];
      assert.ok(canonical);
      assert.equal(canonical.lotId, canonical.batchId);
      assert.notEqual(canonical.batchId, output);
    } finally {
      await proxied.stop();
      await proxy.close();
      await h.close();
    }
  }));

const crashBarriers = {
  'after-handler': {
    trigger: 'AFTER INSERT',
    table: 'production.station_event',
    condition: "NEW.kind='RESULT'",
  },
  'before-audit': {
    trigger: 'BEFORE INSERT',
    table: 'kernel.audit_event',
    condition: "NEW.event_kind='AUD-CMD-ACCEPTED'",
  },
  'before-outcome': {
    trigger: 'BEFORE INSERT',
    table: 'kernel.command_outcome',
    condition: 'true',
  },
  'before-commit': {
    trigger: 'AFTER INSERT',
    table: 'kernel.command_outcome',
    condition: 'true',
    deferred: true,
  },
} as const;

async function crashAt(
  db: DatabaseFixture,
  h: Harness,
  input: ReturnType<typeof resultCommand>,
  stage: keyof typeof crashBarriers | 'after-commit',
) {
  const target = stage === 'after-commit' ? undefined : crashBarriers[stage];
  const lockId = randomInt(1_000_000, 2_000_000_000);
  const locker = await db.owner.connect();
  try {
    if (target) {
      await locker.query('SELECT pg_advisory_lock($1::bigint)', [lockId]);
      await db.owner
        .query(`CREATE FUNCTION production.test_pause() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF ${target.condition} THEN PERFORM pg_advisory_xact_lock(${lockId}::bigint); END IF; RETURN NEW; END $$`);
      const deferred = 'deferred' in target;
      await db.owner
        .query(`CREATE ${deferred ? 'CONSTRAINT ' : ''}TRIGGER test_pause ${target.trigger} ON ${target.table}
        ${deferred ? 'DEFERRABLE INITIALLY DEFERRED' : ''} FOR EACH ROW EXECUTE FUNCTION production.test_pause()`);
    }
    const child = fork(
      fileURLToPath(new URL('../support/production-crash.js', import.meta.url)),
      ['--production-crash', Buffer.from(JSON.stringify(input)).toString('base64')],
      { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] },
    );
    child.stdout?.resume();
    child.stderr?.resume();
    const exited = new Promise<void>((resolve) => child.once('close', () => resolve()));
    let childError: Error | undefined;
    child.once('error', (error) => {
      childError = error;
    });
    let confirmation: unknown;
    child.on('message', (message) => {
      confirmation = message;
    });
    try {
      child.send({ token: token(h), customer: h.people.customerId });
      let reached = false;
      const timeout = Date.now() + 10_000;
      while (!reached && Date.now() < timeout) {
        if (childError) throw childError;
        if (confirmation && target)
          assert.fail('Child completed before the expected ' + stage + ' checkpoint');
        if (confirmation) {
          assert.deepEqual(confirmation, { stage: 'after-commit' });
          reached = true;
        } else if (target) {
          const found = await db.owner.query<{ found: boolean }>(
            "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND classid=0 AND objid=$1) AS found",
            [lockId],
          );
          reached = found.rows[0]?.found === true;
        }
        if (!reached && (child.exitCode !== null || child.signalCode !== null))
          assert.fail('Child stopped before ' + stage);
        if (!reached) await delay(20);
      }
      assert.ok(reached, 'Production child checkpoint timeout: ' + stage);
    } finally {
      child.kill('SIGKILL');
      await exited;
    }
    // Keep the barrier until disconnect or the real transaction lock timeout
    // cancels the backend, so a committed transaction cannot race cleanup.
    if (target) {
      const timeout = Date.now() + 10_000;
      let waiting = true;
      while (waiting && Date.now() < timeout) {
        waiting =
          (
            await db.owner.query<{ found: boolean }>(
              "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND classid=0 AND objid=$1) AS found",
              [lockId],
            )
          ).rows[0]?.found === true;
        if (waiting) await delay(20);
      }
      assert.equal(waiting, false, 'Terminated production transaction did not roll back');
    }
  } finally {
    await locker.query('SELECT pg_advisory_unlock($1::bigint)', [lockId]);
    locker.release();
    if (target) {
      await db.owner.query(`DROP TRIGGER IF EXISTS test_pause ON ${target.table}`);
      await db.owner.query('DROP FUNCTION IF EXISTS production.test_pause()');
    }
  }
}

void test('actual station process crashes at owner/audit/outcome/commit windows leave all or none and recover with same key', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      for (const stage of [
        'after-handler',
        'before-audit',
        'before-outcome',
        'before-commit',
        'after-commit',
      ] as const) {
        const f = await h.released(['PUNCH'], 'MES-CRASH-' + stage, '110');
        const actor = await begin(h, f);
        const input = resultCommand(f);
        const before = await productionCounts(db);
        const beforeEvidence = await orderEvidence(db, f);
        await crashAt(db, h, input, stage);
        const after = await productionCounts(db);
        const committed = stage === 'after-commit';
        assert.deepEqual(after, {
          facts: before.facts + (committed ? 2 : 0),
          ledger: before.ledger + (committed ? 2 : 0),
          outcomes: before.outcomes + (committed ? 1 : 0),
          audits: before.audits + (committed ? 1 : 0),
        });
        assert.deepEqual(await balance(db, f.source.unitId), committed ? sourceUsed : sourceReady);
        if (!committed) assert.deepEqual(await orderEvidence(db, f), beforeEvidence);
        const recovered = completed(await h.run(input, actor), 'accepted');
        assert.equal(recovered.replayed, committed);
        const output = await outputId(db, f);
        assert.deepEqual(await balance(db, output), sourceReady);
        const evidence = await orderEvidence(db, f);
        assert.equal(evidence.stationResults, 1);
        assert.equal(evidence.batches, 1);
        assert.equal(evidence.origins, 1);
        assert.equal(
          (
            await db.owner.query<{ n: number }>(
              'SELECT count(*)::int n FROM inventory.ledger WHERE command_id=$1 AND unit_id=ANY($2::uuid[])',
              ['CompleteProductionOperation', [f.source.unitId, output]],
            )
          ).rows[0]?.n,
          2,
        );
      }
    } finally {
      await h.close();
    }
  }));

void test('default unreconciled station recovery fence denies valid completion without stock or source writes', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    const fenced = compose({
      nodeEnv: 'production',
      host: '127.0.0.1',
      port: 0,
      databaseUrl: process.env.TEST_DATABASE_URL!,
      installationId: installation,
      logLevel: 'error',
    });
    try {
      const f = await h.released(['PUNCH'], 'MES-RECOVERY-FENCE-110', '110');
      await begin(h, f);
      const before = await productionCounts(db);
      const evidence = await orderEvidence(db, f);
      const actor = await fenced.identity.context(token(h), 'ACT-OP', h.people.customerId);
      assert.equal(
        (await fenced.command(JSON.stringify(resultCommand(f)), actor)).status,
        'technical',
      );
      assert.deepEqual(await productionCounts(db), before);
      assert.deepEqual(await orderEvidence(db, f), evidence);
      assert.deepEqual(await balance(db, f.source.unitId), sourceReady);
    } finally {
      await fenced.stop();
      await h.close();
    }
  }));
