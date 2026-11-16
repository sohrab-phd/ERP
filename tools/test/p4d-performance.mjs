import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { setMaxListeners } from 'node:events';
import { Client } from 'pg';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { createP4dFixture } from '../../apps/backend/dist/tests/support/p4d-browser-fixture.js';
import {
  reservationCommand,
  activate,
} from '../../apps/backend/dist/tests/support/reservation-harness.js';
import { shippingCommand } from '../../apps/backend/dist/tests/support/shipping-harness.js';
import { follow } from '../../apps/backend/dist/tests/support/sales-harness.js';
import {
  receiptCommand,
  completed,
  installation,
} from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { startP4dBrowser, p4dActions } from './p4d-chromium.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
assert.equal(process.env.P4D_PERF_RUN, '1');
assert.equal(new URL(process.env.TEST_DATABASE_URL).host, '127.0.0.1:55438');
await validateTestDatabase();
const output = 'artifacts/tests/p4d-implementation',
  windowMs = 300000,
  maxLateness = 1000;
const readKinds = [
  'customers/query',
  'orders/query',
  'order-context',
  'packages/query',
  'packages/detail',
  'shipments/query',
  'shipments/detail',
];
const commandKinds = [
  'DraftPackage',
  'PackPackage',
  'UnpackPackage',
  'DraftShipment',
  'AssignPackageToShipment',
  'MarkShipmentReady',
  'StartLoading',
  'DispatchShipment',
];
const previous = (path) =>
  existsSync(output + '/' + path)
    ? JSON.parse(readFileSync(output + '/' + path, 'utf8'))
    : undefined;
const oldReport = previous('performance.json'),
  oldRaw = previous('raw-samples.json'),
  oldPlans = previous('sql-plans.json');
const samples = [],
  browserSamples = [],
  locks = [],
  phases = [],
  errors = [],
  plans = [];
const report = {
  complete: false,
  protocolValid: false,
  startedUtc: new Date().toISOString(),
  protocol: {
    sessions: 20,
    httpSessions: 19,
    chromiumSessions: 1,
    windowsMs: windowMs,
    normalJourneys: 100,
    peakJourneys: 200,
    browserJourneys: { normal: 5, peak: 10 },
    writerPerMinute:
      'one each of eight Shipping commands; two each ConfirmSalesOrder,PostGoodsReceipt,RequestReservation,ActivateReservation',
    historyDocuments: 20000,
    historyCustomers: 10,
    historyJourneys: 30,
    historySpacingMs: 3000,
    serverBudgetMs: { p95: 2000, p99: 4000 },
    browserBudgetMs: { p95: 3000, p99: 6000 },
    p99: 'Observed nearest-rank sample percentile; small command/browser samples are not population guarantees',
    boundary:
      'Shipping/read actual HTTP ingress before adapter through response finish; other accepted owner-command families explicitly stratified',
    scheduledLatenessLimitMs: maxLateness,
  },
  previousRuns: oldReport
    ? [
        ...(oldReport.previousRuns ?? []),
        Object.fromEntries(Object.entries(oldReport).filter(([k]) => k !== 'previousRuns')),
      ]
    : [],
};
const rawPrior = oldRaw
  ? [
      ...(oldRaw.previousRuns ?? []),
      Object.fromEntries(Object.entries(oldRaw).filter(([k]) => k !== 'previousRuns')),
    ]
  : [];
const planPrior = oldPlans
  ? [
      ...(oldPlans.previousRuns ?? []),
      Object.fromEntries(Object.entries(oldPlans).filter(([k]) => k !== 'previousRuns')),
    ]
  : [];
function save() {
  writeFileSync(
    output + '/raw-samples.json',
    JSON.stringify(
      { samples, browserSamples, locks, phases, errors, previousRuns: rawPrior },
      null,
      2,
    ) + '\n',
  );
  writeFileSync(
    output + '/sql-plans.json',
    JSON.stringify({ plans, previousRuns: planPrior }, null, 2) + '\n',
  );
  writeFileSync(output + '/performance.json', JSON.stringify(report, null, 2) + '\n');
}
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null;
};
const distribution = (values) => ({
  count: values.length,
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  p99: percentile(values, 0.99),
  max: values.length ? Math.max(...values) : null,
});
function sourceHash(compiled = false) {
  const marker = JSON.parse(readFileSync('.cursor/IMPLEMENTATION_UNLOCK.json', 'utf8')),
    hash = createHash('sha256');
  for (let path of marker.allowedWritePaths
    .filter((p) => /^(apps\/backend\/|tools\/)/u.test(p) && existsSync(p))
    .sort()) {
    if (compiled && path.startsWith('apps/backend/'))
      path = path.replace('apps/backend/', 'apps/backend/dist/').replace(/\.ts$/u, '.js');
    assert.ok(existsSync(path), 'Missing compiled measurement source');
    hash.update(path + '\0').update(readFileSync(path));
  }
  return hash.digest('hex');
}
const initialSource = sourceHash(),
  initialCompiled = sourceHash(true);
report.sourceSha256 = initialSource;
report.compiledSourceSha256 = initialCompiled;
let capture = false;
const captured = new Map(),
  originalQuery = Client.prototype.query;
Client.prototype.query = function (...args) {
  const sql = typeof args[0] === 'string' ? args[0] : args[0]?.text,
    values = Array.isArray(args[1]) ? args[1] : args[0]?.values;
  if (
    capture &&
    typeof sql === 'string' &&
    /^\s*SELECT\b/iu.test(sql) &&
    /shipping\.|inventory\.|sales\./u.test(sql) &&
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
let browser,
  monitoring = false,
  observer,
  observerFailure,
  phaseCancellation,
  phase = 'setup',
  view = '',
  browserClass = '',
  sequence = 0,
  active = 0,
  maxActive = 0;
const pending = new Map(),
  actual = new Map();
save();
try {
  await withDatabase(async (db) => {
    const f = await createP4dFixture(db),
      h = f.h,
      customer = f.refs.customerA,
      clients = [];
    const listener = (request, response) => {
      const id = request.headers['x-p4d-measurement'];
      if (!monitoring || typeof id !== 'string') return;
      const start = performance.now(),
        route = (request.url ?? '').replace('/ui-api/shipping/v1/', ''),
        meta = pending.get(id),
        atPhase = phase,
        atView = view;
      maxActive = Math.max(maxActive, ++active);
      let done = false;
      const end = (complete) => {
        if (done) return;
        done = true;
        active--;
        const row = {
          id,
          phase: atPhase,
          operation: meta?.operation ?? route,
          route,
          source: id.startsWith('chrome-') ? 'Chromium' : 'HTTP',
          view: atView,
          viewClass: meta?.viewClass ?? browserClass,
          dependent: id.startsWith('chrome-') && atView !== route,
          start,
          end: performance.now(),
          serverMs: performance.now() - start,
          status: response.statusCode,
          complete,
        };
        samples.push(row);
        actual.set(id, row);
        if (!complete || response.statusCode !== 200)
          errors.push({ ...row, error: 'Incomplete/rejected measured response' });
      };
      response.once('finish', () => end(true));
      response.once('close', () => end(false));
    };
    h.app.server.prependListener('request', listener);
    let runFailure;
    try {
      for (let i = 0; i < 19; i++) await h.people.person('p4d-perf-' + i, 'ACT-SHIP', customer);
      await db.owner.query(
        'UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1',
        [installation],
      );
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-SALES',$2 FROM identity.account WHERE username=ANY($3::text[]) ON CONFLICT DO NOTHING",
        [installation, customer, ['sales.p4d-perf-0', 'sales.p4d-perf-1', 'sales.p4d-perf-17']],
      );
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-WH','' FROM identity.account WHERE username='sales.p4d-perf-18' ON CONFLICT DO NOTHING",
        [installation],
      );
      for (let i = 0; i < 19; i++) {
        const c = h.client('sales.p4d-perf-' + i);
        await c.login();
        clients.push(c);
      }
      const salesActor = await h.app.identity.context(
          clients[17].cookie.split('=')[1],
          'ACT-SALES',
          customer,
        ),
        whActor = await h.app.identity.context(clients[18].cookie.split('=')[1], 'ACT-WH');
      const flows = [],
        requests = [],
        activations = [],
        sales = [],
        receiving = [];
      const reserve = async () => f.claim(await f.stockOrder());
      for (let i = 0; i < 15; i++) {
        const main = await reserve(),
          other = await reserve();
        const pack = shippingCommand('DraftPackage', 'package', {
            orderId: main.orderId,
            reservationIds: [main.reservationId],
          }),
          shipment = shippingCommand('DraftShipment', 'shipment', { orderId: main.orderId });
        const unpack = shippingCommand('DraftPackage', 'package', {
          orderId: other.orderId,
          reservationIds: [other.reservationId],
        });
        await f.run(unpack);
        await f.run(follow(unpack, 'PackPackage'));
        flows.push([
          pack,
          follow(pack, 'PackPackage'),
          follow(unpack, 'UnpackPackage'),
          shipment,
          follow(pack, 'AssignPackageToShipment', { shipmentId: shipment.target.id }),
          follow(shipment, 'MarkShipmentReady'),
          follow(shipment, 'StartLoading'),
          follow(shipment, 'DispatchShipment'),
        ]);
      }
      for (let i = 0; i < 30; i++) {
        const r = await f.stockOrder();
        requests.push(reservationCommand(r.orderId, r.itemId, r.unitId, '11'));
        const a = await f.stockOrder(),
          intent = reservationCommand(a.orderId, a.itemId, a.unitId, '11');
        completed(await h.run(intent), 'accepted');
        activations.push(activate(intent));
        const stock = await h.legacy('11', 'P4D-SALES-WRITER-' + randomUUID()),
          order = await h.makeOrder([stock.unitId], { confirmed: false });
        sales.push(follow(order.input, 'ConfirmSalesOrder', { assessmentId: order.assessmentId }));
        receiving.push(receiptCommand());
      }
      const dispatchedSource = await reserve(),
        rp = shippingCommand('DraftPackage', 'package', {
          orderId: dispatchedSource.orderId,
          reservationIds: [dispatchedSource.reservationId],
        }),
        rs = shippingCommand('DraftShipment', 'shipment', { orderId: dispatchedSource.orderId });
      for (const cmd of [
        rp,
        follow(rp, 'PackPackage'),
        rs,
        follow(rp, 'AssignPackageToShipment', { shipmentId: rs.target.id }),
        follow(rs, 'MarkShipmentReady'),
        follow(rs, 'StartLoading'),
        follow(rs, 'DispatchShipment'),
      ])
        await f.run(cmd);
      const dispatched = {
          ...dispatchedSource,
          packageId: rp.target.id,
          shipmentId: rs.target.id,
          dispatched: true,
        },
        normal = { ...f.refs.lookup, dispatched: false };
      browser = await startP4dBrowser(h.origin);
      const ui = p4dActions(browser.cdp);
      await ui.login();
      await ui.customer(customer);
      report.chromium = browser.version;
      report.fixtureBefore = await f.stats();
      async function timed(
        client,
        route,
        input,
        selectedCustomer = customer,
        operation = route,
        viewClass,
      ) {
        const id = 'http-' + ++sequence,
          start = performance.now();
        pending.set(id, { operation, viewClass });
        try {
          const response = await client.call(
            '/shipping/v1/' + route,
            input,
            route === 'customers/query' ? undefined : selectedCustomer,
            { 'x-p4d-measurement': id },
          );
          const body = await response.json();
          assert.equal(response.status, 200, route + ' rejected');
          if (route === 'commands') {
            assert.equal(body.result?.outcome, 'accepted');
            assert.equal(body.replayed, false);
          }
          const measured = actual.get(id);
          if (monitoring) {
            assert.ok(measured?.complete, 'Missing actual complete server timing');
            measured.clientMs = performance.now() - start;
          }
          return body;
        } catch (e) {
          errors.push({ phase, operation, source: 'HTTP', start, error: e.message });
          throw e;
        } finally {
          pending.delete(id);
          actual.delete(id);
        }
      }
      let lookupIndex = 0,
        browserLookupIndex = 0;
      async function lookup(
        client,
        target = ++lookupIndex % 2 ? normal : dispatched,
        selectedCustomer = customer,
      ) {
        const classes = target.dispatched ? 'dispatched' : 'pre-dispatch';
        const inputs = [
          ['customers/query', { limit: 25, filters: { customerId: selectedCustomer } }],
          ['orders/query', { limit: 25, filters: { orderId: target.orderId } }],
          ['order-context', { orderId: target.orderId, limit: 25 }],
          ['packages/query', { limit: 25, filters: { orderId: target.orderId } }],
          ['packages/detail', { packageId: target.packageId }],
          ['shipments/query', { limit: 25, filters: { orderId: target.orderId } }],
          ['shipments/detail', { shipmentId: target.shipmentId }],
        ];
        for (const [route, input] of inputs) {
          const body = await timed(client, route, input, selectedCustomer, route, classes);
          if (route === 'customers/query')
            assert.ok(body.items.every((r) => r.customerId === selectedCustomer));
          if (route === 'packages/detail') {
            assert.equal(body.data.packageId, target.packageId);
            assert.ok(body.data.manifest.length > 0);
          }
          if (route === 'shipments/detail') {
            assert.equal(body.data.shipmentId, target.shipmentId);
            assert.equal(body.data.totalKg, '11');
            assert.equal(body.data.postingVerified === true, target.dispatched === true);
          }
        }
      }
      async function browserView(operation, work) {
        view = operation;
        const start = performance.now(),
          before = (await ui.log()).length;
        await work();
        await ui.idle();
        const reads = (await ui.log()).slice(before);
        assert.ok(
          reads.some((r) => r.path.endsWith('/shipping/v1/' + operation) && r.status === 200),
          'Native view has no fresh successful read',
        );
        browserSamples.push({
          phase,
          viewClass: browserClass,
          operation,
          start,
          end: performance.now(),
          browserMs: performance.now() - start,
        });
        view = '';
      }
      async function browserLookup() {
        const target = ++browserLookupIndex % 2 ? normal : dispatched;
        browserClass = target.dispatched ? 'dispatched' : 'pre-dispatch';
        const start = performance.now();
        await browserView('customers/query', () => ui.text('جست‌وجوی دوباره مشتریان'));
        await browserView('orders/query', () => ui.customer(customer));
        await browserView('order-context', () => ui.order(target.orderId));
        await browserView('packages/query', () => ui.text('جست‌وجوی بسته‌ها'));
        await browserView('packages/detail', () => ui.document(target.packageId));
        await browserView('shipments/query', () => ui.text('جست‌وجوی محموله‌ها'));
        await browserView('shipments/detail', () => ui.document(target.shipmentId));
        browserSamples.push({
          phase,
          viewClass: browserClass,
          operation: 'complete-lookup',
          start,
          end: performance.now(),
          browserMs: performance.now() - start,
        });
      }
      async function ownerWriter(operation, input, actor) {
        const start = performance.now();
        try {
          completed(await h.app.command(JSON.stringify(input), actor), 'accepted');
          samples.push({
            phase,
            operation,
            source: 'owner-command',
            start,
            end: performance.now(),
            serverMs: performance.now() - start,
            complete: true,
            status: 200,
          });
        } catch (e) {
          errors.push({ phase, operation, source: 'owner-command', error: e.message });
          throw e;
        }
      }
      async function reservationWriter(client, input) {
        const start = performance.now();
        const response = await client.call('/reservations/v1/commands', input, customer);
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.result.outcome, 'accepted');
        assert.equal(body.replayed, false);
        samples.push({
          phase,
          operation: input.command,
          source: 'reservation-cookie-journey',
          start,
          end: performance.now(),
          serverMs: performance.now() - start,
          complete: true,
          status: 200,
        });
      }
      await lookup(clients[0]);
      await browserLookup();
      samples.length = 0;
      browserSamples.length = 0;
      actual.clear();
      assert.equal(errors.length, 0, 'Warmup failed');
      monitoring = true;
      observer = (async () => {
        while (monitoring) {
          const at = performance.now(),
            r = await db.runtime.query(
              "SELECT pid,state,wait_event_type,wait_event,CASE WHEN query ILIKE '%shipping.%' THEN 'shipping' WHEN query ILIKE '%inventory.%' THEN 'inventory' WHEN query ILIKE '%sales.%' THEN 'sales' ELSE 'other' END AS query_class FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user AND pid<>pg_backend_pid() AND state<>'idle'",
            );
          locks.push({ phase, at, connections: r.rows });
          await delay(50);
        }
      })().catch((error) => {
        observerFailure = error;
        monitoring = false;
        errors.push({ phase, operation: 'PostgreSQL contention observer', error: error.stack });
        phaseCancellation?.abort();
        // Handle this rejection immediately: Node must not exit before failed-run
        // evidence and the known browser/fixture have passed through cleanup.
        try {
          save();
        } catch (evidenceError) {
          report.evidenceError = evidenceError.stack;
        }
      });
      async function runPhase(name, index, count, spacing) {
        if (observerFailure) throw observerFailure;
        phase = name;
        const start = performance.now(),
          row = {
            name,
            start,
            scheduledEnd: start + windowMs,
            logicalJourneys: count,
            spacingMs: spacing,
            scheduledStarts: [],
          };
        phases.push(row);
        const cancel = new AbortController();
        phaseCancellation = cancel;
        setMaxListeners(count + 90, cancel.signal);
        let failure;
        const jobs = [];
        function schedule(operation, offset, work) {
          jobs.push(
            (async () => {
              try {
                await delay(Math.max(0, start + offset - performance.now()), undefined, {
                  signal: cancel.signal,
                });
                if (observerFailure) throw observerFailure;
                const began = performance.now(),
                  late = Math.max(0, began - (start + offset)),
                  p = {
                    operation,
                    plannedOffsetMs: offset,
                    actualStart: began,
                    latenessMs: late,
                    dispatched: false,
                  };
                row.scheduledStarts.push(p);
                assert.ok(late <= maxLateness, 'Overdue work: ' + operation + ' ' + late);
                assert.equal(browser.cdp.closed, false, 'Chromium disconnected');
                p.dispatched = true;
                await work();
              } catch (e) {
                if (e.name === 'AbortError' && cancel.signal.aborted) return;
                failure ??= e;
                errors.push({ phase: name, operation, error: e.message });
                cancel.abort();
              }
            })(),
          );
        }
        for (let minute = 0; minute < 5; minute++) {
          for (let k = 0; k < 8; k++) {
            const input = flows[index * 5 + minute][k];
            schedule(input.command, 1000 + minute * 60000 + k * 3500, () =>
              timed(clients[18], 'commands', input, customer, input.command),
            );
          }
        }
        for (let n = 0; n < 10; n++) {
          schedule('RequestReservation', 3000 + n * 30000, () =>
            reservationWriter(clients[0], requests[index * 10 + n]),
          );
          schedule('ActivateReservation', 6500 + n * 30000, () =>
            reservationWriter(clients[1], activations[index * 10 + n]),
          );
          schedule('ConfirmSalesOrder', 10000 + n * 30000, () =>
            ownerWriter('ConfirmSalesOrder', sales[index * 10 + n], salesActor),
          );
          schedule('PostGoodsReceipt', 13500 + n * 30000, () =>
            ownerWriter('PostGoodsReceipt', receiving[index * 10 + n], whActor),
          );
        }
        for (let n = 0; n < count; n++)
          schedule(
            n % 20 === 0 ? 'Chromium logical lookup' : 'HTTP logical lookup',
            n * spacing,
            () => (n % 20 === 0 ? browserLookup() : lookup(clients[(n - 1) % 19])),
          );
        await Promise.all(jobs);
        if (!failure && !observerFailure) {
          try {
            await delay(Math.max(0, start + windowMs - performance.now()), undefined, {
              signal: cancel.signal,
            });
          } catch (error) {
            if (error.name !== 'AbortError' || !observerFailure) failure ??= error;
          }
        }
        failure ??= observerFailure;
        phaseCancellation = undefined;
        row.end = performance.now();
        row.elapsedMs = row.end - start;
        row.valid = !failure && row.end - row.scheduledEnd <= maxLateness;
        save();
        if (observerFailure) throw observerFailure;
        assert.equal(row.valid, true, failure?.message ?? 'Late phase end');
        console.log('PASS D2 ' + name + ' ' + count + ' logical lookups');
      }
      await runPhase('writer-baseline', 0, 0, 0);
      await runPhase('normal', 1, 100, 3000);
      await runPhase('peak', 2, 200, 1500);
      // Unmeasured correctness readback after the windows: accepted replies alone
      // cannot establish exact inventory, durable outcome or duplicate prevention.
      phase = 'writer-correctness';
      const afterWriters = await f.stats(),
        beforeWriters = report.fixtureBefore;
      const exact = (value) => {
        const [a, b = ''] = value.split('.');
        return BigInt(a) * 10n ** 18n + BigInt(b.padEnd(18, '0'));
      };
      assert.equal(afterWriters.outcomes - beforeWriters.outcomes, 240);
      assert.equal(afterWriters.movements - beforeWriters.movements, 90);
      assert.equal(afterWriters.active - beforeWriters.active, 15);
      assert.equal(exact(afterWriters.onHand) - exact(beforeWriters.onHand), 165n * 10n ** 18n);
      assert.equal(exact(afterWriters.reserved) - exact(beforeWriters.reserved), 165n * 10n ** 18n);
      const measuredKeys = [
        ...flows.flat(),
        ...requests,
        ...activations,
        ...sales,
        ...receiving,
      ].map((c) => c.idempotency_key);
      assert.equal(new Set(measuredKeys).size, 240);
      const audited = await db.owner.query(
        "SELECT idempotency_key,count(*)::int AS n FROM kernel.audit_event WHERE idempotency_key=ANY($1::uuid[]) AND event_kind='AUD-CMD-ACCEPTED' GROUP BY idempotency_key",
        [measuredKeys],
      );
      assert.equal(audited.rows.length, 240);
      assert.ok(audited.rows.every((r) => r.n === 1));
      for (const flow of flows) {
        const response = await clients[18].call(
          '/shipping/v1/shipments/detail',
          { shipmentId: flow[7].target.id },
          customer,
        );
        assert.equal(response.status, 200);
        const verified = await response.json();
        assert.equal(verified.data.postingVerified, true);
        assert.equal(verified.data.state, 'DISPATCHED');
        assert.equal(verified.data.totalKg, '11');
      }
      const drift = await db.owner.query(
        'SELECT count(*)::int AS n FROM inventory.balance b LEFT JOIN(SELECT installation_id,unit_id,sum(on_hand_delta) AS on_hand,sum(reserved_delta) AS reserved FROM inventory.ledger GROUP BY installation_id,unit_id)l USING(installation_id,unit_id) WHERE b.on_hand<0 OR b.reserved<0 OR b.reserved>b.on_hand OR b.on_hand IS DISTINCT FROM l.on_hand OR b.reserved IS DISTINCT FROM l.reserved',
      );
      assert.equal(drift.rows[0].n, 0);
      report.writerCorrectness = {
        pass: true,
        shipmentsVerified: 15,
        acceptedAudits: 240,
        outcomeDelta: 240,
        ledgerDelta: 90,
        activeDelta: 15,
        onHandDeltaKg: '165',
        reservedDeltaKg: '165',
        balanceLedgerDrift: 0,
      };
      monitoring = true;
      // Independent bounded document-history scenario; real existing checks/structures,
      // real normal owner setup, synthetic immutable draft rows cloned from actual source.
      phase = 'history-setup';
      const historyCustomers = [
          customer,
          f.refs.customerB,
          ...Array.from({ length: 8 }, () => randomUUID()),
        ],
        historyTargets = [];
      for (const [i, customerId] of historyCustomers.entries()) {
        if (observerFailure) throw observerFailure;
        await db.owner.query(
          'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3) ON CONFLICT DO NOTHING',
          [installation, customerId, 'P4D synthetic history ' + i],
        );
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,r.role,$2 FROM identity.account CROSS JOIN(VALUES('ACT-SALES'),('ACT-SHIP'))r(role) WHERE installation_id=$1 AND username='sales.first' ON CONFLICT DO NOTHING",
          [installation, customerId],
        );
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-SHIP',$2 FROM identity.account WHERE installation_id=$1 AND username LIKE 'sales.p4d-perf-%' ON CONFLICT DO NOTHING",
          [installation, customerId],
        );
        const token = h.people.tokens.get('first'),
          actor = await h.app.identity.context(token, 'ACT-SALES', customerId),
          ship = await h.app.identity.context(token, 'ACT-SHIP', customerId),
          stock = await h.legacy('11', 'P4D-HISTORY-' + randomUUID()),
          order = await h.makeOrder([stock.unitId], { kg: '11', context: actor, customerId }),
          claim = reservationCommand(order.orderId, order.itemId, stock.unitId, '11');
        for (const cmd of [claim, activate(claim)])
          completed(await h.app.command(JSON.stringify(cmd), actor), 'accepted');
        const pack = shippingCommand('DraftPackage', 'package', {
            orderId: order.orderId,
            reservationIds: [claim.target.id],
          }),
          shipment = shippingCommand('DraftShipment', 'shipment', { orderId: order.orderId });
        for (const cmd of [
          pack,
          follow(pack, 'PackPackage'),
          shipment,
          follow(pack, 'AssignPackageToShipment', { shipmentId: shipment.target.id }),
        ])
          completed(await h.app.command(JSON.stringify(cmd), ship), 'accepted');
        historyTargets.push({
          ...order,
          packageId: pack.target.id,
          shipmentId: shipment.target.id,
          customerId,
          dispatched: false,
        });
        const count = i === 0 ? 10000 : i === 1 ? 1112 : 1111;
        for (let offset = 0; offset < count; offset += 1000) {
          if (observerFailure) throw observerFailure;
          const ids = Array.from({ length: Math.min(1000, count - offset) }, () => randomUUID());
          await db.owner.query(
            "INSERT INTO shipping.shipment(installation_id,authority_scope,shipment_id,order_id,customer_id,binding,order_binding,state,issuer,subject) SELECT s.installation_id,s.authority_scope,id,s.order_id,s.customer_id,s.binding,s.order_binding,'DRAFT',s.issuer,s.subject FROM shipping.shipment s CROSS JOIN unnest($3::uuid[]) id WHERE s.installation_id=$1 AND s.shipment_id=$2",
            [installation, shipment.target.id, ids],
          );
        }
      }
      report.history = {
        seededDocuments: 20000,
        customers: 10,
        distribution: [10000, 1112, ...Array(8).fill(1111)],
        source:
          'Existing-schema synthetic DRAFT shipment clones retain real checks/bindings; live read fixtures use accepted owner commands; no DDL/index change',
      };
      await db.owner.query('ANALYZE shipping.shipment');
      phase = 'history';
      capture = true;
      const start = performance.now(),
        history = {
          name: 'history',
          start,
          scheduledEnd: start + 90000,
          logicalJourneys: 30,
          spacingMs: 3000,
          scheduledStarts: [],
        };
      phases.push(history);
      for (let n = 0; n < 30; n++) {
        await delay(Math.max(0, start + n * 3000 - performance.now()));
        if (observerFailure) throw observerFailure;
        const began = performance.now(),
          late = began - (start + n * 3000);
        history.scheduledStarts.push({
          operation: 'HTTP history logical lookup',
          plannedOffsetMs: n * 3000,
          actualStart: began,
          latenessMs: late,
          dispatched: late <= maxLateness,
        });
        assert.ok(late <= maxLateness, 'History schedule overdue');
        const target = historyTargets[n % 10];
        await lookup(clients[n % 19], target, target.customerId);
      }
      await delay(Math.max(0, start + 90000 - performance.now()));
      if (observerFailure) throw observerFailure;
      history.end = performance.now();
      history.elapsedMs = history.end - start;
      history.valid = history.end - history.scheduledEnd <= maxLateness;
      assert.equal(history.valid, true);
      capture = false;
      const read = await db.runtime.connect();
      try {
        await read.query('BEGIN READ ONLY');
        await read.query("SET LOCAL statement_timeout='4s'");
        for (const entry of captured.values()) {
          const result = await read.query(
            'EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) ' + entry.sql,
            entry.values,
          );
          plans.push({
            source: 'Actual parameterized owner SELECT under restricted runtime',
            sql: entry.sql,
            parameterKinds: entry.shape,
            plan: result.rows[0]['QUERY PLAN'],
          });
        }
        await read.query('COMMIT');
      } finally {
        await read.query('ROLLBACK').catch(() => undefined);
        read.release();
      }
      assert.ok(plans.some((p) => p.sql.includes('shipping.shipment')));
      assert.ok(plans.some((p) => p.sql.includes('inventory.')));
      assert.ok(plans.some((p) => p.sql.includes('sales.')));
      monitoring = false;
      await observer;
      if (observerFailure) throw observerFailure;
      report.maxConcurrentRequests = maxActive;
      report.lockWaits = locks.flatMap((s) =>
        s.connections
          .filter((c) => c.wait_event_type === 'Lock')
          .map((c) => ({ phase: s.phase, at: s.at, ...c })),
      );
      report.contention = report.lockWaits.length
        ? 'Review retained actual Lock observations'
        : 'No Lock observed at50ms sampling; shorter waits remain unobserved';
      report.byPhase = Object.fromEntries(
        ['writer-baseline', 'normal', 'peak', 'history'].map((name) => [
          name,
          {
            server: Object.fromEntries(
              [...new Set(samples.filter((r) => r.phase === name).map((r) => r.operation))].map(
                (op) => [
                  op,
                  distribution(
                    samples
                      .filter((r) => r.phase === name && r.operation === op)
                      .map((r) => r.serverMs),
                  ),
                ],
              ),
            ),
            browser: Object.fromEntries(
              [...readKinds, 'complete-lookup'].map((op) => [
                op,
                distribution(
                  browserSamples
                    .filter((r) => r.phase === name && r.operation === op)
                    .map((r) => r.browserMs),
                ),
              ]),
            ),
          },
        ]),
      );
      const failures = [];
      for (const name of ['normal', 'peak', 'history'])
        for (const kind of readKinds) {
          const d = report.byPhase[name].server[kind];
          if (!d?.count || d.p95 > 2000 || d.p99 > 4000) failures.push({ phase: name, kind, ...d });
        }
      for (const name of ['writer-baseline', 'normal', 'peak'])
        for (const kind of [
          ...commandKinds,
          'RequestReservation',
          'ActivateReservation',
          'ConfirmSalesOrder',
          'PostGoodsReceipt',
        ]) {
          const d = report.byPhase[name].server[kind],
            count = commandKinds.includes(kind) ? 5 : 10;
          if (d?.count !== count || d.p95 > 2000 || d.p99 > 4000)
            failures.push({ phase: name, kind, ...d });
        }
      for (const name of ['normal', 'peak'])
        for (const kind of [...readKinds, 'complete-lookup']) {
          const d = report.byPhase[name].browser[kind];
          if (d.count !== (name === 'normal' ? 5 : 10) || d.p95 > 3000 || d.p99 > 6000)
            failures.push({ phase: name, kind, ...d });
        }
      report.byViewClass = Object.fromEntries(
        ['normal', 'peak', 'history'].map((name) => [
          name,
          Object.fromEntries(
            ['pre-dispatch', 'dispatched'].map((kind) => [
              kind,
              {
                server: Object.fromEntries(
                  readKinds.map((op) => [
                    op,
                    distribution(
                      samples
                        .filter(
                          (r) => r.phase === name && r.operation === op && r.viewClass === kind,
                        )
                        .map((r) => r.serverMs),
                    ),
                  ]),
                ),
                browser: Object.fromEntries(
                  [...readKinds, 'complete-lookup'].map((op) => [
                    op,
                    distribution(
                      browserSamples
                        .filter(
                          (r) => r.phase === name && r.operation === op && r.viewClass === kind,
                        )
                        .map((r) => r.browserMs),
                    ),
                  ]),
                ),
              },
            ]),
          ),
        ]),
      );
      for (const name of ['normal', 'peak', 'history'])
        for (const kind of ['pre-dispatch', 'dispatched']) {
          const group = report.byViewClass[name][kind];
          for (const [operation, d] of Object.entries(group.server))
            if (d.count && (d.p95 > 2000 || d.p99 > 4000))
              failures.push({ phase: name, viewClass: kind, operation, ...d });
          for (const [operation, d] of Object.entries(group.browser))
            if (d.count && (d.p95 > 3000 || d.p99 > 6000))
              failures.push({ phase: name, viewClass: kind, operation, ...d });
        }
      report.sqlPlanScope =
        'Exact history/scoped owner read access paths under selected skew parameters; normative and dispatched plans are not claimed';
      report.budgetFailures = failures;
      report.correctnessFailures = errors.length;
      assert.equal(errors.length, 0);
      assert.equal(failures.length, 0, 'Absolute performance budget failed');
      assert.equal(sourceHash(), initialSource, 'Source changed during measurement');
      assert.equal(sourceHash(true), initialCompiled, 'Compiled source changed during measurement');
      report.fixtureAfter = await f.stats();
      report.protocolValid = true;
      report.complete = true;
      report.finishedUtc = new Date().toISOString();
    } catch (error) {
      report.error = error.stack;
      runFailure = error;
    } finally {
      monitoring = false;
      if (observer) await observer;
      runFailure ??= observerFailure;
      h.app.server.off('request', listener);
      const cleanupErrors = [];
      try {
        if (browser) await browser.close();
      } catch (error) {
        cleanupErrors.push(error);
      } finally {
        browser = undefined;
      }
      try {
        await f.close();
      } catch (error) {
        cleanupErrors.push(error);
      }
      if (cleanupErrors.length) {
        report.complete = false;
        report.protocolValid = false;
        report.cleanupErrors = cleanupErrors.map((error) => error.stack);
        runFailure ??= cleanupErrors[0];
      }
      if (observerFailure) {
        report.complete = false;
        report.protocolValid = false;
      }
    }
    if (runFailure) throw runFailure;
  });
  console.log('PASS D2 complete: baseline,normal,peak,history; zero correctness/budget failures');
} catch (e) {
  report.complete = false;
  report.protocolValid = false;
  report.error ??= e.stack;
  appendFileSync(output + '/performance.log', e.stack + '\n');
  throw e;
} finally {
  Client.prototype.query = originalQuery;
  save();
}
