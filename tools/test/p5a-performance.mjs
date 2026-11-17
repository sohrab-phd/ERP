import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import { setMaxListeners } from 'node:events';
import { Client } from 'pg';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { createP5aFixture } from '../../apps/backend/dist/tests/support/p5a-browser-fixture.js';
import { productionCommand } from '../../apps/backend/dist/tests/support/production-harness.js';
import {
  reservationCommand,
  activate,
} from '../../apps/backend/dist/tests/support/reservation-harness.js';
import { follow } from '../../apps/backend/dist/tests/support/sales-harness.js';
import {
  receiptCommand,
  completed,
  installation,
} from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { startP5aBrowser, p5aActions } from './p5a-chromium.mjs';
assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
assert.equal(process.env.P5A_PERF_RUN, '1');
await validateTestDatabase();
const out = 'artifacts/tests/p5a-implementation';
mkdirSync(out, { recursive: true });
const previous = (name) =>
  existsSync(out + '/' + name) ? JSON.parse(readFileSync(out + '/' + name, 'utf8')) : undefined;
const history = (old) =>
  old
    ? [
        ...(old.previousRuns ?? []),
        Object.fromEntries(Object.entries(old).filter(([k]) => k !== 'previousRuns')),
      ]
    : [];
const report = {
  complete: false,
  protocolValid: false,
  startedUtc: new Date().toISOString(),
  protocol: {
    windowsMs: 300000,
    normalLookups: 100,
    peakLookups: 200,
    browserLookups: { normal: 5, peak: 10 },
    sessions: { http: 19, chromium: 1 },
    eachManagerialCommandPerMinute: 1,
    eachBackgroundWriterPerMinute: 2,
    historyOrders: 20000,
    historyAllocations: 20000,
    customers: 10,
    selectedOrderAllocations: 10000,
    historyLookups: 30,
    routeCardinalities: [1, 4, 16],
    referralBoundary: [1024, 1025],
    apiBudgetsMs: { p95: 2000, p99: 4000 },
    browserBudgetsMs: { p95: 3000, p99: 6000 },
    scheduledLatenessMs: 1000,
    tailLimit:
      'Nearest-rank observed sample tails; small command/browser samples do not establish population p99 or factory capacity',
  },
  previousRuns: history(previous('performance.json')),
};
const rawPrior = history(previous('raw-samples.json')),
  planPrior = history(previous('sql-plans.json'));
const samples = [],
  browserSamples = [],
  phases = [],
  locks = [],
  errors = [],
  plans = [];
const save = () => {
  writeFileSync(out + '/performance.json', JSON.stringify(report, null, 2) + '\n');
  writeFileSync(
    out + '/raw-samples.json',
    JSON.stringify(
      { samples, browserSamples, phases, locks, errors, previousRuns: rawPrior },
      null,
      2,
    ) + '\n',
  );
  writeFileSync(
    out + '/sql-plans.json',
    JSON.stringify({ plans, previousRuns: planPrior }, null, 2) + '\n',
  );
};
function sourceSnapshot() {
  const manifest = JSON.parse(readFileSync('.cursor/IMPLEMENTATION_UNLOCK.json', 'utf8'));
  const source = [],
    compiled = [];
  for (const path of manifest.allowedWritePaths
    .filter(
      (p) =>
        /^(apps\/backend\/|tools\/)/u.test(p) &&
        /\.(ts|mjs|html|css|ps1)$/u.test(p) &&
        existsSync(p),
    )
    .sort()) {
    const bytes = readFileSync(path);
    source.push({ path, sha256: createHash('sha256').update(bytes).digest('hex') });
    if (path.startsWith('apps/backend/') && path.endsWith('.ts')) {
      const dist = path.replace('apps/backend/', 'apps/backend/dist/').replace(/\.ts$/u, '.js');
      assert.ok(existsSync(dist), 'Missing compiled P5a evidence source');
      compiled.push({
        path: dist,
        sha256: createHash('sha256').update(readFileSync(dist)).digest('hex'),
      });
    }
  }
  return { source, compiled };
}
const initialSnapshot = sourceSnapshot();
report.sourceSnapshotSha256 = createHash('sha256')
  .update(JSON.stringify(initialSnapshot))
  .digest('hex');
writeFileSync(
  out + '/source-snapshot.json',
  JSON.stringify(
    {
      startedUtc: report.startedUtc,
      ...initialSnapshot,
      previousRuns: history(previous('source-snapshot.json')),
    },
    null,
    2,
  ) + '\n',
);
const pctl = (values, q) => {
  const a = [...values].sort((a, b) => a - b);
  return a.length ? a[Math.ceil(a.length * q) - 1] : null;
};
const summarize = (values) => ({
  count: values.length,
  p50: pctl(values, 0.5),
  p95: pctl(values, 0.95),
  p99: pctl(values, 0.99),
  max: values.length ? Math.max(...values) : null,
});
let phase = 'setup',
  monitoring = false,
  capture = false,
  inflight = 0,
  maxInflight = 0,
  browser,
  observer,
  observerFailure;
const captured = new Map(),
  originalQuery = Client.prototype.query;
Client.prototype.query = function (...args) {
  const sql = typeof args[0] === 'string' ? args[0] : args[0]?.text,
    values = Array.isArray(args[1]) ? args[1] : args[0]?.values;
  if (
    capture &&
    typeof sql === 'string' &&
    /^\s*SELECT\b/iu.test(sql) &&
    /production\.|inventory\.|sales\.|identity\./u.test(sql) &&
    !/\bFOR\s+(?:NO\s+KEY\s+UPDATE|KEY\s+SHARE|UPDATE|SHARE)\b/iu.test(sql) &&
    !sql.includes('pg_stat_activity') &&
    Array.isArray(values)
  ) {
    const shape = values.map((v) => (Array.isArray(v) ? 'array:' + v.length : typeof v));
    captured.set(sql + JSON.stringify(shape), {
      sql,
      values: globalThis.structuredClone(values),
      shape,
    });
  }
  return originalQuery.apply(this, args);
};
save();
try {
  await withDatabase(async (db) => {
    const f = await createP5aFixture(db),
      h = f.h,
      customer = f.refs.customerA,
      clients = [],
      writers = [];
    let sequence = 0;
    const listener = (request, response) => {
      const id = request.headers['x-p5a-measurement'];
      if (!monitoring || typeof id !== 'string') return;
      const started = performance.now(),
        atPhase = phase,
        route = (request.url ?? '').replace('/ui-api/production/v1/', '');
      maxInflight = Math.max(maxInflight, ++inflight);
      let done = false;
      const end = (complete) => {
        if (done) return;
        done = true;
        inflight--;
        samples.push({
          phase: atPhase,
          source: id.startsWith('chrome-') ? 'Chromium HTTP ingress' : 'HTTP ingress',
          id,
          operation: route,
          start: started,
          serverMs: performance.now() - started,
          status: response.statusCode,
          complete,
        });
        if (!complete || response.statusCode !== 200)
          errors.push({
            phase: atPhase,
            id,
            operation: route,
            status: response.statusCode,
            complete,
          });
      };
      response.once('finish', () => end(true));
      response.once('close', () => end(false));
    };
    h.app.server.prependListener('request', listener);
    try {
      for (let i = 0; i < 19; i++) await h.people.person('p5a-perf-' + i, 'ACT-PLAN', customer);
      await db.owner.query(
        'UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1',
        [installation],
      );
      for (let i = 0; i < 19; i++) {
        const c = h.client('sales.p5a-perf-' + i);
        await c.login();
        clients.push(c);
      }
      // Background writers reuse an already counted HTTP session, not extra
      // concurrently active fixture identities outside the approved twenty.
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,r.role,CASE WHEN r.role='ACT-WH' THEN '' ELSE $2 END FROM identity.account CROSS JOIN(VALUES('ACT-SALES'),('ACT-WH'),('ACT-SHIP'))r(role) WHERE installation_id=$1 AND username='sales.p5a-perf-0' ON CONFLICT DO NOTHING",
        [installation, customer],
      );
      const measuredToken = clients[0].cookie.split(';', 1)[0].split('=')[1];
      assert.match(measuredToken, /^[A-Za-z0-9_-]{43}$/u);
      const salesWriter = await h.app.identity.context(measuredToken, 'ACT-SALES', customer);
      const wh = await h.app.identity.context(measuredToken, 'ACT-WH');
      const ship = await h.app.identity.context(measuredToken, 'ACT-SHIP', customer);
      async function stockOrder() {
        const unit = await h.legacy('11', 'P5A-PERF-' + randomUUID());
        const order = await h.makeOrder([unit.unitId], { kg: '11' });
        return { ...order, unitId: unit.unitId };
      }
      // Predeclare independent valid fixtures; measured commands never depend on
      // a previous measured command having succeeded or implicitly chain product actions.
      for (let minute = 0; minute < 15; minute++) {
        const draftDemand = await h.demand(),
          draft = productionCommand('DraftProductionOrder', randomUUID(), {
            salesOrderId: draftDemand.orderId,
            itemId: draftDemand.itemId,
          });
        const planDemand = await h.demand(),
          planId = randomUUID();
        completed(
          await h.run(
            productionCommand('DraftProductionOrder', planId, {
              salesOrderId: planDemand.orderId,
              itemId: planDemand.itemId,
            }),
          ),
          'accepted',
        );
        const release = await h.prepare({ release: false, allocation: false }),
          allocation = await h.prepare({ allocation: false }),
          assign = await h.prepare({ assign: false }),
          issue = await h.prepare(),
          unissued = await h.prepare({ assign: false }),
          referral = await h.prepare({ allocation: false });
        const planning = [
          draft,
          productionCommand('PlanProductionOrder', planId, {
            route: [{ id: randomUUID(), station: 'PUNCH' }],
          }),
          release.release,
          productionCommand('PlanMaterialAllocation', randomUUID(), {
            productionOrderId: allocation.orderId,
            kg: '1',
          }),
          assign.assign,
          issue.issue,
          productionCommand('ReleaseMaterialAllocation', unissued.allocationId),
          productionCommand('RecordStationReferral', referral.ops[0], {
            nextOperationId: referral.ops[1],
          }),
        ];
        const backgrounds = [];
        for (let n = 0; n < 2; n++) {
          const sale = await h.makeOrder([], { mode: 'MAKE', confirmed: false });
          backgrounds.push({
            input: follow(sale.input, 'ConfirmSalesOrder', { assessmentId: sale.assessmentId }),
            actor: salesWriter,
          });
          backgrounds.push({ input: receiptCommand(), actor: wh });
          const req = await stockOrder();
          backgrounds.push({
            input: reservationCommand(req.orderId, req.itemId, req.unitId, '11'),
            actor: salesWriter,
          });
          const act = await stockOrder(),
            request = reservationCommand(act.orderId, act.itemId, act.unitId, '11');
          completed(await h.app.command(JSON.stringify(request), h.actor), 'accepted');
          backgrounds.push({ input: activate(request), actor: salesWriter });
          const dispatchStock = await stockOrder(),
            reserved = reservationCommand(
              dispatchStock.orderId,
              dispatchStock.itemId,
              dispatchStock.unitId,
              '11',
            );
          completed(await h.app.command(JSON.stringify(reserved), h.actor), 'accepted');
          completed(await h.app.command(JSON.stringify(activate(reserved)), h.actor), 'accepted');
          const ready = await h.fixture.ready(dispatchStock.orderId, [reserved.target.id]);
          backgrounds.push({ input: ready.dispatch, actor: ship });
        }
        writers.push({ planning, backgrounds });
      }
      let lookups = 0;
      async function timed(client, route, input, scope = customer) {
        const measurementId = 'http-' + ++sequence;
        const response = await client.call(
          '/production/v1/' + route,
          input,
          route === 'customers/query' ? undefined : scope,
          { 'x-p5a-measurement': measurementId },
        );
        const value = await response.json();
        assert.equal(response.status, 200, 'Measured ' + route + ' rejected');
        if (route === 'commands') {
          assert.equal(value.result?.outcome, 'accepted');
          assert.equal(value.replayed, false);
          if (monitoring) {
            const measured = samples.find((r) => r.id === measurementId && r.phase === phase);
            assert.ok(measured, 'Missing exact command ingress measurement');
            measured.operation = input.command;
          }
        }
        return value;
      }
      async function lookup(client, target = f.refs.lookup, scope = customer) {
        for (const [route, input] of [
          ['customers/query', { limit: 25, filters: { customerId: scope } }],
          ['demand/query', { limit: 25, filters: { orderId: target.salesOrderId } }],
          ['demand/detail', { orderId: target.salesOrderId }],
          ['orders/query', { limit: 25, filters: { productionOrderId: target.orderId } }],
          ['orders/detail', { productionOrderId: target.orderId, limit: 25 }],
          [
            'materials/query',
            { productionOrderId: target.orderId, limit: 25, filters: { unitId: target.source } },
          ],
        ]) {
          const r = await timed(client, route, input, scope);
          assert.ok(r.data && r.observation);
          if (route === 'orders/detail') {
            assert.equal(r.data.order.id, target.orderId);
            if (phase === 'history') {
              const first = r.data.allocations.items;
              const expected = (
                await db.runtime.query(
                  'SELECT allocation_id::text id FROM production.allocation WHERE installation_id=$1 AND authority_scope=$1 AND customer_id=$2 AND order_id=$3 ORDER BY allocation_id LIMIT 25',
                  [installation, scope, target.orderId],
                )
              ).rows;
              assert.deepEqual(
                first.map((x) => x.id),
                expected.map((x) => x.id),
              );
              if (r.data.allocations.nextCursor) {
                const second = await timed(
                  client,
                  'orders/detail',
                  {
                    productionOrderId: target.orderId,
                    limit: 25,
                    cursor: r.data.allocations.nextCursor,
                  },
                  scope,
                );
                const expectedNext = (
                  await db.runtime.query(
                    'SELECT allocation_id::text id FROM production.allocation WHERE installation_id=$1 AND authority_scope=$1 AND customer_id=$2 AND order_id=$3 AND allocation_id>$4 ORDER BY allocation_id LIMIT 25',
                    [installation, scope, target.orderId, first.at(-1).id],
                  )
                ).rows;
                assert.deepEqual(
                  second.data.allocations.items.map((x) => x.id),
                  expectedNext.map((x) => x.id),
                );
              }
            }
          }
          if (route === 'customers/query')
            assert.ok(r.data.items.every((x) => x.customerId === scope));
        }
        if (phase === 'history') {
          const first = await timed(client, 'orders/query', { limit: 25 }, scope);
          const expected = (
            await db.runtime.query(
              'SELECT order_id::text id FROM production.production_order WHERE installation_id=$1 AND authority_scope=$1 AND customer_id=$2 ORDER BY order_id LIMIT 25',
              [installation, scope],
            )
          ).rows;
          assert.deepEqual(
            first.data.items.map((x) => x.id),
            expected.map((x) => x.id),
          );
          assert.ok(first.data.items.every((x) => x.customerId === scope));
          assert.ok(first.data.nextCursor, 'History must contain more than one scoped page');
          const second = await timed(
            client,
            'orders/query',
            { limit: 25, cursor: first.data.nextCursor },
            scope,
          );
          const expectedNext = (
            await db.runtime.query(
              'SELECT order_id::text id FROM production.production_order WHERE installation_id=$1 AND authority_scope=$1 AND customer_id=$2 AND order_id>$3 ORDER BY order_id LIMIT 25',
              [installation, scope, first.data.items.at(-1).id],
            )
          ).rows;
          assert.deepEqual(
            second.data.items.map((x) => x.id),
            expectedNext.map((x) => x.id),
          );
          assert.ok(second.data.items.every((x) => x.customerId === scope));
        }
        lookups++;
      }
      browser = await startP5aBrowser(h.origin);
      report.chromium = browser.version;
      const ui = p5aActions(browser.cdp);
      await ui.login();
      await ui.customer(customer);
      async function browserView(name, work) {
        const start = performance.now(),
          before = (await ui.log()).length;
        await work();
        await ui.idle();
        const added = (await ui.log()).slice(before);
        assert.ok(
          added.some((r) => r.status === 200),
          'No successful fresh native read',
        );
        if (monitoring)
          browserSamples.push({ phase, operation: name, browserMs: performance.now() - start });
      }
      async function browserLookup() {
        const start = performance.now();
        await browserView('customers/query', () => ui.click('#show-production'));
        await browserView('demand/query+orders/query', () => ui.customer(customer));
        await browserView('demand/detail', async () => {
          await ui.value('#production-demand-order-id', f.refs.lookup.salesOrderId);
          await ui.click('[data-action="production-demand-order-id-search"]');
          await ui.idle();
          await ui.demand(f.refs.lookup.salesOrderId);
        });
        await browserView('orders/detail', () => ui.order(f.refs.lookup.orderId));
        await browserView('materials/query', () => ui.action('materials'));
        if (monitoring)
          browserSamples.push({
            phase,
            operation: 'complete lookup',
            browserMs: performance.now() - start,
          });
        lookups++;
      }
      await lookup(clients[0]);
      await browserLookup();
      samples.length = 0;
      browserSamples.length = 0;
      lookups = 0;
      capture = true;
      monitoring = true;
      const observe = async () => {
        while (monitoring) {
          locks.push({
            phase,
            at: performance.now(),
            connections: (
              await db.runtime.query(
                "SELECT pid,state,wait_event_type,wait_event,CASE WHEN query ILIKE '%production.%' THEN 'production' WHEN query ILIKE '%inventory.%' THEN 'inventory' WHEN query ILIKE '%sales.%' THEN 'sales' ELSE 'other' END query_class FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user AND pid<>pg_backend_pid() AND state<>'idle'",
              )
            ).rows,
          });
          await pause(100);
        }
      };
      const observeFailure = (e) => {
        observerFailure = e;
        errors.push({ phase, operation: 'contention observer', error: e.message });
        monitoring = false;
      };
      observer = observe().catch(observeFailure);
      for (let window = 0; window < 3; window++) {
        phase = ['writer-baseline', 'normal', 'peak'][window];
        console.log('P5a D2 ' + phase + ': approved five-minute window starting');
        const rate = [0, 20, 40][window],
          browserCount = [0, 5, 10][window],
          total = rate * 5,
          start = performance.now(),
          controller = new AbortController();
        setMaxListeners(0, controller.signal);
        const row = { name: phase, start, scheduledEnd: start + 300000, scheduled: [] };
        phases.push(row);
        let failure;
        const jobs = [];
        const schedule = (operation, offset, work) => {
          jobs.push(
            (async () => {
              await pause(Math.max(0, start + offset - performance.now()), undefined, {
                signal: controller.signal,
              });
              if (observerFailure) throw observerFailure;
              const actual = performance.now(),
                late = actual - start - offset;
              row.scheduled.push({ operation, offset, actual, latenessMs: late });
              assert.ok(late <= 1000, 'Schedule late ' + operation);
              await work();
            })().catch((e) => {
              if (!failure) {
                failure = e;
                errors.push({ phase, operation, error: e.message });
                controller.abort();
              }
              throw e;
            }),
          );
        };
        for (let minute = 0; minute < 5; minute++) {
          const fixture = writers[window * 5 + minute];
          fixture.planning.forEach((input, n) =>
            schedule(input.command, minute * 60000 + 1000 + n * 1700, async () => {
              await timed(clients[(minute + n) % 19], 'commands', input);
            }),
          );
          fixture.backgrounds.forEach(({ input, actor }, n) =>
            schedule(input.command, minute * 60000 + 17000 + n * 3300, async () => {
              const began = performance.now();
              completed(await h.app.command(JSON.stringify(input), actor), 'accepted');
              samples.push({
                phase,
                source: 'accepted owner-command boundary',
                operation: input.command,
                serverMs: performance.now() - began,
                status: 200,
                complete: true,
              });
            }),
          );
        }
        const browserAt = new Set(
          Array.from({ length: browserCount }, (_, n) => Math.floor((n * total) / browserCount)),
        );
        for (let n = 0; n < total; n++)
          schedule(
            browserAt.has(n) ? 'Chromium complete lookup' : 'HTTP complete lookup',
            n * (60000 / rate),
            () => (browserAt.has(n) ? browserLookup() : lookup(clients[n % 19])),
          );
        const settled = await Promise.allSettled(jobs);
        if (failure) throw failure;
        assert.ok(settled.every((r) => r.status === 'fulfilled'));
        await pause(Math.max(0, start + 300000 - performance.now()));
        row.end = performance.now();
        row.valid = row.end - row.scheduledEnd <= 1000;
        assert.equal(row.valid, true, 'Window overran pacing');
        row.logicalLookups = total;
        row.browserLookups = browserCount;
        console.log(
          'P5a D2 ' +
            phase +
            ' complete: ' +
            total +
            ' lookups; ' +
            browserCount +
            ' actual browser journeys',
        );
        save();
      }
      assert.equal(lookups, 300);
      phase = 'history-setup';
      monitoring = false;
      await observer;
      capture = false;
      const customers = [
          customer,
          f.refs.customerB,
          ...Array.from({ length: 8 }, () => randomUUID()),
        ],
        targets = [];
      for (const [i, id] of customers.entries()) {
        await db.owner.query(
          'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3) ON CONFLICT DO NOTHING',
          [installation, id, 'P5a synthetic history ' + i],
        );
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,r.role,$2 FROM identity.account CROSS JOIN(VALUES('ACT-SALES'),('ACT-PLAN'))r(role) WHERE installation_id=$1 AND(username='sales.first' OR username LIKE 'sales.p5a-perf-%') ON CONFLICT DO NOTHING",
          [installation, id],
        );
        const actor = await h.app.identity.context(h.people.tokens.get('first'), 'ACT-SALES', id),
          planner = await h.app.identity.context(h.people.tokens.get('first'), 'ACT-PLAN', id);
        const demand = await h.makeOrder([], { mode: 'MAKE', context: actor, customerId: id });
        const orderId = randomUUID();
        completed(
          await h.app.command(
            JSON.stringify(
              productionCommand('DraftProductionOrder', orderId, {
                salesOrderId: demand.orderId,
                itemId: demand.itemId,
              }),
            ),
            planner,
          ),
          'accepted',
        );
        const template = (
          await db.owner.query('SELECT record FROM production.production_order WHERE order_id=$1', [
            orderId,
          ])
        ).rows[0].record;
        await db.owner.query(
          `INSERT INTO production.production_order(installation_id,authority_scope,customer_id,order_id,sales_order_id,item_id,record,state) SELECT $1,$1,$2,('50000000-0000-4000-8000-'||lpad(((n-1)*10+$3::int+1)::text,12,'0'))::uuid,$4,$5,jsonb_set($6::jsonb,'{id}',to_jsonb(('50000000-0000-4000-8000-'||lpad(((n-1)*10+$3::int+1)::text,12,'0'))::text)),'DRAFT' FROM generate_series(1,2000)n`,
          [installation, id, i, demand.orderId, demand.itemId, JSON.stringify(template)],
        );
        const operations = Array.from({ length: [1, 4, 16][i % 3] }, () => randomUUID());
        completed(
          await h.app.command(
            JSON.stringify(
              productionCommand('PlanProductionOrder', orderId, {
                route: operations.map((op) => ({ id: op, station: 'PUNCH' })),
              }),
            ),
            planner,
          ),
          'accepted',
        );
        // Distributed history uses a distinct valid order so the selected hot
        // order contains exactly 10000 allocations, not 11000.
        const distributionOrderId = randomUUID();
        completed(
          await h.app.command(
            JSON.stringify(
              productionCommand('DraftProductionOrder', distributionOrderId, {
                salesOrderId: demand.orderId,
                itemId: demand.itemId,
              }),
            ),
            planner,
          ),
          'accepted',
        );
        completed(
          await h.app.command(
            JSON.stringify(
              productionCommand('PlanProductionOrder', distributionOrderId, {
                route: [{ id: randomUUID(), station: 'PUNCH' }],
              }),
            ),
            planner,
          ),
          'accepted',
        );
        targets.push({
          customerId: id,
          orderId,
          salesOrderId: demand.orderId,
          source: f.refs.lookup.source,
          ops: operations,
          actor: planner,
          distributionOrderId,
        });
      }
      const selected = targets[0];
      await db.owner.query(
        `INSERT INTO production.allocation(installation_id,authority_scope,customer_id,allocation_id,order_id,record,state) SELECT $1,$1,$2,('60000000-0000-4000-8000-'||lpad((n*2)::text,12,'0'))::uuid,$3::uuid,jsonb_build_object('id','60000000-0000-4000-8000-'||lpad((n*2)::text,12,'0'),'productionOrderId',($3::uuid)::text,'kg','0.1','state','PLANNED'),'PLANNED' FROM generate_series(1,10000)n`,
        [installation, selected.customerId, selected.orderId],
      );
      for (let i = 0; i < 10; i++) {
        const t = targets[i];
        await db.owner.query(
          `INSERT INTO production.allocation(installation_id,authority_scope,customer_id,allocation_id,order_id,record,state) SELECT $1,$1,$2,('60000000-0000-4000-8000-'||lpad((2*(n*10+$4)+1)::text,12,'0'))::uuid,$3::uuid,jsonb_build_object('id','60000000-0000-4000-8000-'||lpad((2*(n*10+$4)+1)::text,12,'0'),'productionOrderId',($3::uuid)::text,'kg','0.1','state','PLANNED'),'PLANNED' FROM generate_series(0,999)n`,
          [installation, t.customerId, t.distributionOrderId, i],
        );
      }
      const counts = (
        await db.owner.query(
          "SELECT(SELECT count(*)::int FROM production.production_order WHERE order_id::text LIKE '50000000-%') orders,(SELECT count(*)::int FROM production.allocation WHERE allocation_id::text LIKE '60000000-%') allocations",
        )
      ).rows[0];
      assert.deepEqual(counts, { orders: 20000, allocations: 20000 });
      assert.equal(
        (
          await db.owner.query(
            'SELECT count(*)::int n FROM production.allocation WHERE order_id=$1',
            [selected.orderId],
          )
        ).rows[0].n,
        10000,
      );
      // Own skew is exactly10000 and foreign UUIDs interleave; another1000 belong
      // to each target. Keep the ten distributed groups on separate valid orders
      // rather than inventing a complete total from any allocation page.
      report.history = {
        ...counts,
        customers: 10,
        perCustomerOrders: 2000,
        selectedOrderBaseAllocations: 10000,
        deterministicInterleavedAllocationIds: true,
        syntheticOnly: true,
      };
      phase = 'history';
      capture = true;
      monitoring = true;
      observer = observe().catch(observeFailure);
      const historyStart = performance.now();
      const historyPhase = {
        name: 'history',
        start: historyStart,
        scheduled: [],
        logicalLookups: 0,
      };
      phases.push(historyPhase);
      for (let n = 0; n < 30; n++) {
        await pause(Math.max(0, historyStart + n * 3000 - performance.now()));
        const actual = performance.now();
        historyPhase.scheduled.push({
          offset: n * 3000,
          actual,
          latenessMs: actual - historyStart - n * 3000,
        });
        await lookup(clients[n % 19], targets[n % 10], targets[n % 10].customerId);
        historyPhase.logicalLookups++;
      }
      historyPhase.end = performance.now();
      monitoring = false;
      capture = false;
      // Separate exact referral ceiling proof; valid immutable INSERTs retain
      // all triggers and use actual current-route identities and attributable actor.
      const bounded = await h.prepare({ allocation: false, steps: 2 });
      for (const count of [1024, 1]) {
        await db.owner.query(
          `INSERT INTO production.source_fact(installation_id,authority_scope,customer_id,fact_id,order_id,operation_id,kind,data,issuer,subject,command_key,actor_role) SELECT $1,$1,$2,gen_random_uuid(),$3,$4,'REFERRAL',jsonb_build_object('nextOperationId',$5::text),$6,$7,'p5a-synthetic-boundary-'||n,'ACT-PLAN' FROM generate_series(1,$8::int)n`,
          [
            installation,
            customer,
            bounded.orderId,
            bounded.ops[0],
            bounded.ops[1],
            h.planner.principal.issuer,
            h.planner.principal.subject,
            count,
          ],
        );
        const r = await clients[0].call(
          '/production/v1/orders/detail',
          { productionOrderId: bounded.orderId },
          customer,
        );
        assert.equal(r.status, count === 1024 ? 200 : 503);
        if (count === 1024) assert.equal((await r.json()).data.referrals.length, 1);
      }
      report.referralBoundary = {
        at1024: 'one latest receipt',
        at1025: '503 unavailable',
        partialEvidence: false,
      };
      const read = await db.runtime.connect();
      try {
        await read.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        for (const entry of captured.values()) {
          const r = await read.query(
            'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ' + entry.sql,
            entry.values,
          );
          let retainedPlan = JSON.stringify(r.rows[0]['QUERY PLAN']);
          for (const value of entry.values) {
            if (typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value))
              retainedPlan = retainedPlan.replaceAll(value, '[REDACTED_SESSION_DIGEST]');
          }
          plans.push({
            source: 'actual restricted-runtime parameterized owner SELECT',
            sql: entry.sql,
            parameterKinds: entry.shape,
            plan: JSON.parse(retainedPlan),
          });
        }
        await read.query('COMMIT');
      } finally {
        await read.query('ROLLBACK');
        read.release();
      }
      assert.ok(plans.some((p) => p.sql.includes('production.allocation')));
      assert.ok(plans.some((p) => p.sql.includes('inventory.')));
      assert.ok(plans.some((p) => p.sql.includes('sales.')));
      const summaries = [],
        failures = [];
      for (const p of ['writer-baseline', 'normal', 'peak', 'history']) {
        for (const operation of new Set(
          samples.filter((r) => r.phase === p).map((r) => r.operation),
        )) {
          const group = samples.filter((r) => r.phase === p && r.operation === operation),
            summary = summarize(group.map((r) => r.serverMs));
          const budget = ['ConfirmSalesOrder', 'PostGoodsReceipt'].includes(operation)
            ? { p95: 250, p99: 400 }
            : { p95: 2000, p99: 4000 };
          summaries.push({ phase: p, operation, ...summary, budget });
          if (summary.p95 > budget.p95 || summary.p99 > budget.p99)
            failures.push({ phase: p, operation, ...summary });
        }
      }
      for (const p of ['normal', 'peak'])
        for (const operation of new Set(
          browserSamples.filter((r) => r.phase === p).map((r) => r.operation),
        )) {
          const summary = summarize(
            browserSamples
              .filter((r) => r.phase === p && r.operation === operation)
              .map((r) => r.browserMs),
          );
          summaries.push({
            phase: p,
            operation,
            source: 'native Chromium view',
            ...summary,
            budget: { p95: 3000, p99: 6000 },
          });
          if (summary.p95 > 3000 || summary.p99 > 6000)
            failures.push({ phase: p, operation, ...summary });
        }
      for (const [p, n] of [
        ['writer-baseline', 0],
        ['normal', 100],
        ['peak', 200],
      ]) {
        const row = phases.find((r) => r.name === p);
        assert.equal(row.logicalLookups, n);
        for (const name of [
          'DraftProductionOrder',
          'PlanProductionOrder',
          'ReleaseProductionOrder',
          'PlanMaterialAllocation',
          'AssignMaterialAllocation',
          'IssueAllocatedMaterial',
          'ReleaseMaterialAllocation',
          'RecordStationReferral',
        ])
          assert.equal(samples.filter((r) => r.phase === p && r.operation === name).length, 5);
        for (const name of [
          'ConfirmSalesOrder',
          'PostGoodsReceipt',
          'RequestReservation',
          'ActivateReservation',
          'DispatchShipment',
        ])
          assert.equal(samples.filter((r) => r.phase === p && r.operation === name).length, 10);
      }
      assert.deepEqual(
        sourceSnapshot(),
        initialSnapshot,
        'Measured source/compiled snapshot changed',
      );
      report.summaries = summaries;
      report.budgetFailures = failures;
      report.errors = errors;
      report.maxConcurrentHttpRequests = maxInflight;
      report.logicalLookups = { normal: 100, peak: 200, history: 30 };
      report.plans = plans.length;
      assert.equal(errors.length, 0);
      assert.equal(failures.length, 0, 'Absolute performance budgets failed');
      report.protocolValid = true;
      report.complete = true;
    } finally {
      monitoring = false;
      await observer;
      if (browser) await browser.close();
      h.app.server.off('request', listener);
      await f.close();
    }
  });
} catch (e) {
  report.failure = e.message;
  throw e;
} finally {
  Client.prototype.query = originalQuery;
  report.finishedUtc = new Date().toISOString();
  save();
}
console.log(
  'PASS P5a exact synthetic D2 baseline/normal/peak/history and referral ceiling; zero correctness/budget failures',
);
