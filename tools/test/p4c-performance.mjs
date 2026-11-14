import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { setMaxListeners } from 'node:events';
import { Client } from 'pg';
import { setTimeout as delay } from 'node:timers/promises';
import { canonicalJson } from '../../packages/shared-kernel/dist/src/index.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { createP4cFixture } from '../../apps/backend/dist/tests/support/p4c-browser-fixture.js';
import {
  reservationCommand,
  activate,
} from '../../apps/backend/dist/tests/support/reservation-harness.js';
import {
  receiptCommand,
  completed,
  installation,
} from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { follow } from '../../apps/backend/dist/tests/support/sales-harness.js';
import { startP4cBrowser, p4cActions } from './p4c-chromium.mjs';

// One fixed, Owner-approved synthetic protocol. No relative regression threshold,
// DDL, new index, service/OS changes or extra experiment/optimization mode.
assert.equal(process.env.P4C_PERF_RUN, '1', 'Exclusive disposable measurement window required');
assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
assert.equal(new URL(process.env.TEST_DATABASE_URL).host, '127.0.0.1:55438');
await validateTestDatabase();
const output = 'artifacts/tests/p4c-implementation';
const phaseMs = 300000;
// Measurement validity only: never dispatch overdue scheduled work as a catch-up
// burst. This does not change the Owner's workload or application latency budgets.
const maximumDispatchLatenessMs = 1000;
const samples = [],
  browserSamples = [],
  lockSamples = [],
  errors = [],
  phases = [];
const plans = [];
const report = {
  complete: false,
  startedUtc: new Date().toISOString(),
  gitHead: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  protocol: {
    windows:
      '5min same-schema writers only,5min normal20lookups/min,5min peak40/min; one20,000-request history/30normal-paced-lookups scenario',
    readers:
      '19distinct personal HTTP-cookie sessions plus1actual Chromium personal session; writers use identities/sessions already included in these20. Setup identities have no measured traffic.',
    lookups:
      '100normal/200peak logical4-read lookups:95/190HTTPcycles and5/10realChromiumjourneys. UI-dependent extra reads are explicitly stratified. History30HTTPlookups are independent.',
    serverBoundary:
      'Actual HTTP request ingress immediately before composed dispatch through response finish, including admission/auth/pool/SQL/serialization; conservative extension of approved adapter boundary.',
    browserBoundary:
      'Actual UI gesture through stable authorized rendered view, including native list reopen plus fresh Search on every lookup, existing Sales discovery/pagination and read dependencies. All resulting reads and Search time are measured. No human think time or separately initiated command is included.',
    writers:
      'Each5min window has10Request+10Activate through fixed browser adapter,10ConfirmSalesOrder,10PostGoodsReceipt,5DispatchShipment; independent prebuilt valid inputs and source Units. Same script/rates in baseline/normal/peak.',
    quantiles:
      'Nearest rank. Command n10/window and actual-browser n5/10 per view yield p99=maximum; limited tail confidence, no population SLA claim.',
    targetsMs: {
      serverRead: { p95: 2000, p99: 4000 },
      reservationCommand: { p95: 2000, p99: 4000 },
      browserJourney: { p95: 3000, p99: 6000 },
    },
    writerPolicy:
      'Meaningful same-schema absolute comparisons only; no relative-percentage acceptance threshold or inherited P4b exception.',
    schedulingValidity: {
      maximumDispatchLatenessMs,
      policy:
        'Record planned/actual starts; abort before dispatching an overdue backlog. A late phase finish also invalidates the run. This is a test-run validity guard, not an application latency threshold.',
    },
  },
};
if (existsSync(output + '/performance.json')) {
  const previous = JSON.parse(readFileSync(output + '/performance.json', 'utf8'));
  report.previousRuns = [
    ...(previous.previousRuns ?? []),
    {
      report: Object.fromEntries(
        Object.entries(previous).filter(([key]) => key !== 'previousRuns'),
      ),
      rawSamples: existsSync(output + '/raw-samples.json')
        ? JSON.parse(readFileSync(output + '/raw-samples.json', 'utf8'))
        : null,
      sqlPlans: existsSync(output + '/sql-plans.json')
        ? JSON.parse(readFileSync(output + '/sql-plans.json', 'utf8'))
        : null,
    },
  ];
}
const percentile = (values, q) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)];
};
const distribution = (values) => ({
  count: values.length,
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  p99: percentile(values, 0.99),
  max: values.length ? Math.max(...values) : null,
});
function sourceHash(compiled = false) {
  const marker = JSON.parse(readFileSync('.cursor/IMPLEMENTATION_UNLOCK.json', 'utf8'));
  const hash = createHash('sha256');
  for (let path of marker.allowedWritePaths
    .filter((path) => /^(apps\/backend\/|tools\/)/u.test(path) && existsSync(path))
    .sort()) {
    if (compiled && path.startsWith('apps/backend/')) {
      path = path.replace('apps/backend/', 'apps/backend/dist/').replace(/\.ts$/u, '.js');
      assert.ok(existsSync(path), 'Required compiled measurement source missing: ' + path);
    }
    hash.update(path + '\0').update(readFileSync(path));
  }
  return hash.digest('hex');
}
const initialSource = sourceHash();
const initialCompiled = sourceHash(true);
report.sourceSha256 = initialSource;
report.compiledSourceSha256 = initialCompiled;
report.protocolValid = false;
const capturedSql = new Map();
let captureSql = false;
const originalQuery = Client.prototype.query;
Client.prototype.query = function (...args) {
  const text = typeof args[0] === 'string' ? args[0] : args[0]?.text;
  const values = Array.isArray(args[1]) ? args[1] : args[0]?.values;
  if (
    captureSql &&
    typeof text === 'string' &&
    /^\s*SELECT\b/iu.test(text) &&
    /(?:inventory\.|sales\.sales_order)/u.test(text) &&
    Array.isArray(values)
  ) {
    // Capture exact parameterized SELECTs from the real owner adapters during the
    // one history scenario. No Identity/token/configuration query is captured.
    const shape = values.map((value) =>
      Array.isArray(value) ? 'array:' + value.length : typeof value,
    );
    capturedSql.set(text + JSON.stringify(shape), {
      sql: text,
      values: globalThis.structuredClone(values),
      shape,
    });
  }
  return originalQuery.apply(this, args);
};
function save() {
  writeFileSync(
    output + '/raw-samples.json',
    JSON.stringify({ samples, browserSamples, lockSamples, phases, errors }, null, 2) + '\n',
  );
  writeFileSync(output + '/sql-plans.json', JSON.stringify(plans, null, 2) + '\n');
  writeFileSync(output + '/performance.json', JSON.stringify(report, null, 2) + '\n');
}
function summaries(rows, key = 'serverMs') {
  return Object.fromEntries(
    [...new Set(rows.map((row) => row.operation))].map((operation) => [
      operation,
      distribution(
        rows
          .filter((row) => row.operation === operation && Number.isFinite(row[key]))
          .map((row) => row[key]),
      ),
    ]),
  );
}

try {
  await withDatabase(async (db) => {
    const f = await createP4cFixture(db);
    const h = f.h,
      customer = f.refs.customerA;
    let browser;
    let observer;
    let currentPhase = 'setup',
      currentBrowserView = '';
    let monitoring = false;
    const pending = new Map();
    const actualServer = new Map();
    let activeReads = 0,
      maxActiveReads = 0;
    const listener = (request, response) => {
      const id = request.headers['x-p4c-measurement'];
      if (typeof id !== 'string') return;
      const path = (request.url ?? '').replace('/ui-api/reservations/v1/', '');
      const meta = pending.get(id);
      const start = performance.now();
      const isRead = path !== 'commands';
      if (isRead) maxActiveReads = Math.max(maxActiveReads, ++activeReads);
      let recorded = false;
      const finish = (complete) => {
        if (recorded) return;
        recorded = true;
        if (isRead) activeReads--;
        const row = {
          phase: currentPhase,
          operation: meta?.operation ?? path,
          source: id.startsWith('chrome-') ? 'Chromium' : 'HTTP',
          browserView: id.startsWith('chrome-') ? currentBrowserView : undefined,
          dependent: id.startsWith('chrome-') && currentBrowserView !== path,
          start,
          end: performance.now(),
          status: response.statusCode,
          complete,
        };
        row.serverMs = row.end - row.start;
        actualServer.set(id, row);
      };
      response.once('finish', () => finish(true));
      response.once('close', () => finish(false));
    };
    h.app.server.prependListener('request', listener);
    const clients = [];
    try {
      for (let i = 0; i < 19; i++) await h.people.person('p4c-perf-' + i, 'ACT-SALES', customer);
      await db.owner.query(
        'UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1',
        [installation],
      );
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,r.role,r.customer FROM identity.account CROSS JOIN (VALUES('ACT-WH',''),('ACT-SHIP',$2)) r(role,customer) WHERE installation_id=$1 AND username='sales.p4c-perf-18' ON CONFLICT DO NOTHING",
        [installation, customer],
      );
      for (let i = 0; i < 19; i++) {
        const client = h.client('sales.p4c-perf-' + i);
        await client.login();
        clients.push(client);
      }
      const token = clients[18].cookie.split('=')[1];
      const salesActor = await h.app.identity.context(
        clients[17].cookie.split('=')[1],
        'ACT-SALES',
        customer,
      );
      const warehouseActor = await h.app.identity.context(token, 'ACT-WH');
      const shippingActor = await h.app.identity.context(token, 'ACT-SHIP', customer);
      const requestJobs = [],
        activationJobs = [],
        salesJobs = [],
        receivingJobs = [],
        dispatchJobs = [];
      for (let i = 0; i < 30; i++) {
        const requested = await f.stockOrder();
        requestJobs.push(
          reservationCommand(requested.orderId, requested.itemId, requested.unitId, '11'),
        );
        const activated = await f.stockOrder();
        const intent = reservationCommand(
          activated.orderId,
          activated.itemId,
          activated.unitId,
          '11',
        );
        completed(await h.run(intent), 'accepted');
        activationJobs.push(activate(intent));
        const stock = await h.legacy('11', 'PRIVATE-P4C-WRITER-' + randomUUID());
        const order = await h.makeOrder([stock.unitId], { confirmed: false });
        salesJobs.push(
          follow(order.input, 'ConfirmSalesOrder', { assessmentId: order.assessmentId }),
        );
        receivingJobs.push(receiptCommand());
      }
      for (let i = 0; i < 15; i++) {
        const order = await f.stockOrder();
        const claim = reservationCommand(order.orderId, order.itemId, order.unitId, '11');
        completed(await h.run(claim), 'accepted');
        completed(await h.run(activate(claim)), 'accepted');
        dispatchJobs.push((await h.fixture.ready(order.orderId, [claim.target.id])).dispatch);
      }
      const maxUnits = [];
      for (let i = 0; i < 16; i++)
        maxUnits.push((await h.legacy('1', 'PRIVATE-P4C-MAX16-' + randomUUID())).unitId);
      const maxOrder = await h.makeOrder(maxUnits, { kg: '16' });
      const maxIntent = reservationCommand(maxOrder.orderId, maxOrder.itemId, maxUnits[0], '1');
      completed(await h.run(maxIntent), 'accepted');
      browser = await startP4cBrowser(h.origin);
      const ui = p4cActions(browser.cdp);
      await ui.login();
      await ui.selectCustomer(customer);
      report.chromium = browser.version;
      report.fixtureBefore = await f.stats();
      let sequence = 0;
      let skewLookup;
      async function timed(client, operation, path, input, phase = currentPhase) {
        const id = 'http-' + ++sequence,
          start = performance.now();
        pending.set(id, { operation });
        let response, body;
        try {
          response = await client.call('/reservations/v1/' + path, input, customer, {
            'x-p4c-measurement': id,
          });
          body = await response.json();
          assert.equal(response.status, 200, operation + ' ' + path + ' failed');
          if (path === 'commands') {
            assert.equal(body.result?.outcome, 'accepted');
            assert.equal(
              body.result?.target_state,
              operation === 'RequestReservation' ? 'REQUESTED' : 'ACTIVE',
            );
            assert.equal(body.replayed, false, 'Prebuilt writer input was unexpectedly reused');
          } else if (path === 'query') {
            assert.ok(Array.isArray(body.items));
            assert.ok(body.items.every((row) => row.reservationId !== f.refs.foreignReservation));
          } else if (path === 'order-context') {
            assert.equal(body.data.orderId, input.orderId);
            assert.equal(body.data.customerId, customer);
            if (skewLookup && input.orderId === skewLookup.orderId) {
              assert.equal(body.data.items[0].requestedTotalKg, '10000');
              assert.equal(body.data.items[0].remainingRequestKg, '10000');
            }
          } else if (path === 'stock/query') {
            const permitted =
              input.orderId === maxOrder.orderId
                ? maxUnits
                : [
                    skewLookup && input.orderId === skewLookup.orderId
                      ? skewLookup.unitId
                      : f.refs.lookup.unitId,
                  ];
            assert.ok(Array.isArray(body.items));
            assert.ok(
              body.items.every(
                (row) => permitted.includes(row.unitId) && row.internalCode === null,
              ),
            );
          } else if (path === 'detail') {
            assert.equal(body.data.reservationId, input.reservationId);
            assert.equal(body.data.customerId, customer);
            assert.equal(body.data.state, 'REQUESTED');
            assert.equal(body.data.kg, '1');
          }
          const server = actualServer.get(id);
          assert.ok(server?.complete, 'Missing actual complete server response timing');
          const row = { ...server, phase, operation, clientMs: performance.now() - start };
          samples.push(row);
          actualServer.delete(id);
          return body;
        } catch (error) {
          const row = {
            phase,
            operation,
            source: 'HTTP',
            start,
            end: performance.now(),
            status: response?.status ?? 0,
            error: error.message,
          };
          samples.push(row);
          errors.push(row);
          return undefined;
        } finally {
          pending.delete(id);
        }
      }
      let historyLookupCount = 0;
      async function httpLookup(client, history = false) {
        const useMax = history && historyLookupCount++ % 2 === 0;
        const order = useMax ? maxOrder : history ? skewLookup : f.refs.lookup;
        const reservation = useMax
          ? maxIntent.target.id
          : history
            ? skewLookup.reservationId
            : f.refs.lookupReservation;
        const begin = performance.now();
        for (const [operation, input] of [
          ['query', { limit: 25 }],
          ['order-context', { orderId: order.orderId }],
          ['stock/query', { orderId: order.orderId, itemId: order.itemId }],
          ['detail', { reservationId: reservation }],
        ])
          await timed(client, operation, operation, input);
        return performance.now() - begin;
      }
      async function uiView(operation, work) {
        currentBrowserView = operation;
        const start = performance.now();
        let previousLogLength = 0;
        try {
          previousLogLength = (await ui.log()).length;
          await work();
          const actualReads = (await ui.log())
            .slice(previousLogLength)
            .filter((row) => row.path.endsWith('/reservations/v1/' + operation));
          assert.ok(actualReads.length, 'Rendered view lacks a fresh actual read');
          assert.ok(
            actualReads.every((row) => row.status === 200),
            'Rendered view read was rejected',
          );
          const end = performance.now();
          browserSamples.push({
            phase: currentPhase,
            operation,
            start,
            end,
            browserMs: end - start,
          });
        } catch (error) {
          const observed = await ui.log().catch(() => []);
          errors.push({
            phase: currentPhase,
            operation,
            source: 'Chromium',
            error: error.message,
            reads: observed
              .slice(previousLogLength)
              .filter((row) => row.path.includes('/reservations/v1/'))
              .map((row) => ({
                path: row.path,
                status: row.status,
                hadCursor: typeof row.input?.cursor === 'string',
                error: row.value?.error ?? null,
              })),
          });
        } finally {
          currentBrowserView = '';
        }
      }
      async function browserLookup() {
        const start = performance.now();
        await uiView('query', async () => {
          await ui.list();
          await ui.click('#reservation-panel form button[type=submit]');
          await ui.settled();
          const firstPage = await ui.last('/reservations/v1/query');
          assert.equal(firstPage.status, 200, 'Measured native first page failed');
          assert.equal(
            firstPage.input.cursor,
            undefined,
            'Measured Search did not restart traversal',
          );
        });
        await uiView('order-context', () => ui.order(f.refs.lookup.orderId));
        await uiView('stock/query', async () => {
          await ui.clickText('انتخاب واحد موجودی');
          await ui.settled();
        });
        await uiView('detail', () => ui.detail(f.refs.lookupReservation));
        browserSamples.push({
          phase: currentPhase,
          operation: 'complete-lookup',
          start,
          end: performance.now(),
          browserMs: performance.now() - start,
        });
      }
      // Explicit short warmup excludes all of its samples from measured distributions.
      await httpLookup(clients[0]);
      await browserLookup();
      assert.equal(errors.length, 0, 'Warmup failed; do not start a known-invalid measured run');
      // Warmup detail may paginate. Clear that five-minute cursor through the
      // native Search gesture before the five-minute no-read writer baseline;
      // the first measured lookup must not inherit expired setup navigation.
      await ui.list();
      await ui.click('#reservation-panel form button[type=submit]');
      await ui.settled();
      const initialPage = await ui.last('/reservations/v1/query');
      assert.equal(initialPage.status, 200, 'Initial native first page failed');
      assert.equal(initialPage.input.cursor, undefined, 'Setup left a pagination cursor');
      report.browserStartingState =
        'Native Search reset to first page with no cursor before no-read baseline; no setup reads included in measured samples.';
      samples.length = 0;
      browserSamples.length = 0;
      actualServer.clear();
      monitoring = true;
      observer = (async () => {
        while (monitoring) {
          try {
            const result = await db.runtime.query(
              "SELECT pid,state,wait_event_type,wait_event,CASE WHEN query ILIKE '%reservation_request%' THEN 'reservation' WHEN query ILIKE '%inventory.%' THEN 'inventory' WHEN query ILIKE '%sales.%' THEN 'sales' ELSE 'other' END AS query_class FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user AND pid<>pg_backend_pid()",
            );
            lockSamples.push({
              phase: currentPhase,
              at: performance.now(),
              connections: result.rows,
            });
          } catch (error) {
            errors.push({ phase: currentPhase, operation: 'observer', error: error.message });
          }
          await delay(50);
        }
      })();
      async function commandWriter(operation, input, actor) {
        const start = performance.now();
        try {
          completed(await h.app.command(JSON.stringify(input), actor), 'accepted');
          samples.push({
            phase: currentPhase,
            operation,
            source: 'owner-command',
            start,
            end: performance.now(),
            serverMs: performance.now() - start,
            status: 200,
            complete: true,
          });
        } catch (error) {
          const row = {
            phase: currentPhase,
            operation,
            source: 'owner-command',
            start,
            end: performance.now(),
            status: 0,
            error: error.message,
          };
          samples.push(row);
          errors.push(row);
        }
      }
      async function phase(name, index, readCount, spacingMs) {
        currentPhase = name;
        const start = performance.now();
        const phaseRow = {
          name,
          start,
          scheduledEnd: start + phaseMs,
          readCount,
          spacingMs,
          scheduledStarts: [],
        };
        phases.push(phaseRow);
        const tasks = [];
        const cancellation = new AbortController();
        setMaxListeners(readCount + 46, cancellation.signal);
        const initialErrorCount = errors.length;
        let phaseFailure;
        function schedule(operation, offset, work) {
          tasks.push(
            (async () => {
              try {
                await delay(Math.max(0, start + offset - performance.now()), undefined, {
                  signal: cancellation.signal,
                });
                if (cancellation.signal.aborted) return;
                const actualStart = performance.now();
                const latenessMs = Math.max(0, actualStart - (start + offset));
                const observation = {
                  operation,
                  plannedOffsetMs: offset,
                  scheduledStart: start + offset,
                  actualStart,
                  latenessMs,
                  dispatched: false,
                };
                phaseRow.scheduledStarts.push(observation);
                if (latenessMs > maximumDispatchLatenessMs) {
                  errors.push({
                    phase: name,
                    operation,
                    source: 'scheduler',
                    error: 'Overdue work rejected before dispatch',
                    ...observation,
                  });
                  throw new Error(
                    'Protocol-invalid scheduling lateness: ' +
                      name +
                      '/' +
                      operation +
                      ' ' +
                      latenessMs +
                      'ms',
                  );
                }
                if (browser.cdp.closed) {
                  errors.push({
                    phase: name,
                    operation: 'browser-liveness',
                    source: 'Chromium',
                    error: 'Actual debugger disconnected before scheduled work',
                  });
                  throw new Error('Actual Chromium debugger disconnected; measured run invalid');
                }
                observation.dispatched = true;
                await work();
                if (errors.length > initialErrorCount)
                  throw new Error('Measured failure invalidates phase ' + name);
              } catch (error) {
                if (error.name === 'AbortError' && cancellation.signal.aborted) return;
                phaseFailure ??= error;
                cancellation.abort();
              }
            })(),
          );
        }
        for (let n = 0; n < 10; n++) {
          schedule('RequestReservation', n * 30000, () =>
            timed(clients[0], 'RequestReservation', 'commands', requestJobs[index * 10 + n]),
          );
          schedule('ActivateReservation', 5000 + n * 30000, () =>
            timed(clients[1], 'ActivateReservation', 'commands', activationJobs[index * 10 + n]),
          );
          schedule('ConfirmSalesOrder', 10000 + n * 30000, () =>
            commandWriter('ConfirmSalesOrder', salesJobs[index * 10 + n], salesActor),
          );
          schedule('PostGoodsReceipt', 15000 + n * 30000, () =>
            commandWriter('PostGoodsReceipt', receivingJobs[index * 10 + n], warehouseActor),
          );
        }
        for (let n = 0; n < 5; n++)
          schedule('DispatchShipment', 20000 + n * 60000, () =>
            commandWriter('DispatchShipment', dispatchJobs[index * 5 + n], shippingActor),
          );
        for (let n = 0; n < readCount; n++)
          schedule(n % 20 === 0 ? 'Chromium lookup' : 'HTTP lookup', n * spacingMs, () =>
            n % 20 === 0 ? browserLookup() : httpLookup(clients[(n - 1) % 19]),
          );
        await Promise.all(tasks);
        if (!phaseFailure) await delay(Math.max(0, start + phaseMs - performance.now()));
        phaseRow.end = performance.now();
        phaseRow.actualElapsedMs = phaseRow.end - start;
        if (!phaseFailure && phaseRow.end - phaseRow.scheduledEnd > maximumDispatchLatenessMs) {
          phaseFailure = new Error('Protocol-invalid late phase completion: ' + name);
          errors.push({
            phase: name,
            operation: 'phase-finish',
            source: 'scheduler',
            error: phaseFailure.message,
            latenessMs: phaseRow.end - phaseRow.scheduledEnd,
          });
        }
        if (!phaseFailure && errors.length > initialErrorCount)
          phaseFailure = new Error('Observed failure invalidates phase ' + name);
        if (!phaseFailure && browser.cdp.closed) {
          errors.push({
            phase: name,
            operation: 'browser-liveness',
            source: 'Chromium',
            error: 'Actual debugger disconnected before phase completion',
          });
          phaseFailure = new Error('Actual Chromium debugger disconnected; measured run invalid');
        }
        phaseRow.valid = !phaseFailure;
        const chromeRows = [...actualServer.values()].filter(
          (row) => row.phase === name && row.source === 'Chromium',
        );
        samples.push(...chromeRows);
        actualServer.clear();
        phaseRow.server = summaries(samples.filter((row) => row.phase === name));
        phaseRow.browser = summaries(
          browserSamples.filter((row) => row.phase === name),
          'browserMs',
        );
        report.phases = phases;
        save();
        if (phaseFailure) throw phaseFailure;
        console.log('Completed bounded ' + name + ' window');
      }
      await phase('writer-baseline', 0, 0, 0);
      await phase('normal', 1, 100, 3000);
      await phase('peak', 2, 200, 1500);
      monitoring = false;
      await observer;

      // One bounded skew/history case: valid REQUESTED facts, no disabled trigger,
      // altered migration, UPDATE rewrite, fake ACTIVE claim or invented stock.
      currentPhase = 'history-setup';
      const historyCustomers = [customer, f.refs.customerB];
      for (let i = 0; i < 8; i++) {
        const id = randomUUID();
        historyCustomers.push(id);
        await db.owner.query(
          'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3)',
          [installation, id, 'P4c synthetic history ' + i],
        );
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-SALES',$2 FROM identity.account WHERE installation_id=$1 AND username='sales.first'",
          [installation, id],
        );
      }
      const browserCookies = (await browser.cdp.call('Network.getCookies', { urls: [h.origin] }))
        .cookies;
      const firstToken = browserCookies.find(
        (cookie) => cookie.name === 'navard-dev-session',
      )?.value;
      assert.ok(firstToken, 'Existing twentieth authenticated session unavailable');
      const historyOrders = [];
      for (let index = 0; index < 10; index++) {
        const customerId = historyCustomers[index];
        const context = await h.app.identity.context(firstToken, 'ACT-SALES', customerId);
        const stock = await h.legacy('20000', 'PRIVATE-P4C-HISTORY-' + randomUUID());
        const order = await h.makeOrder([stock.unitId], { kg: '20000', context, customerId });
        historyOrders.push(order.orderId);
        const count = index === 0 ? 10000 : index === 1 ? 1112 : 1111;
        for (let offset = 0; offset < count; offset += 1000) {
          const rows = [];
          for (let n = offset; n < Math.min(count, offset + 1000); n++)
            rows.push({
              id: randomUUID(),
              binding: canonicalJson({
                orderId: order.orderId,
                itemId: order.itemId,
                unitId: stock.unitId,
                kg: '1',
                customerId,
              }).toString('utf8'),
            });
          if (index === 0 && offset === 0)
            skewLookup = { ...order, unitId: stock.unitId, reservationId: rows[0].id };
          await db.owner.query(
            "INSERT INTO inventory.reservation_request(installation_id,authority_scope,reservation_id,order_id,item_id,unit_id,customer_id,kg,binding,order_binding,confirmed_at,state,issuer,subject) SELECT s.installation_id,s.authority_scope,r.id,s.order_id,$3,$4,s.customer_id,1,r.binding,s.binding,s.confirmed_at,'REQUESTED',s.issuer,s.subject FROM sales.sales_order s CROSS JOIN jsonb_to_recordset($5::jsonb) AS r(id uuid,binding text) WHERE s.installation_id=$1 AND s.authority_scope=$1 AND s.order_id=$2",
            [installation, order.orderId, order.itemId, stock.unitId, JSON.stringify(rows)],
          );
        }
      }
      const historyCheck = await db.owner.query(
        'SELECT count(*)::int AS requests,count(DISTINCT customer_id)::int AS customers FROM inventory.reservation_request WHERE binding LIKE \'%"kg":"1"%\'',
      );
      report.history = {
        seededRequests: 20000,
        customers: 10,
        actualOneKgRequests: historyCheck.rows[0].requests,
        distribution:
          '10000for selected customer,1112for second,1111each for eight other customers; each line demanded20000wholekg, selected original matching20000kg Unit',
        source:
          'Synthetic existing-schema fixture INSERTs preserve checks/triggers/bindings and capacity; no DDL or business-command extension',
      };
      const invalidCapacity = await db.owner.query(
        "SELECT s.order_id FROM sales.sales_order s JOIN inventory.reservation_request r USING(installation_id,authority_scope,order_id) WHERE s.order_id=ANY($1::uuid[]) GROUP BY s.order_id,s.items HAVING sum(r.kg)>(s.items->0->>'demandedKg')::numeric",
        [historyOrders],
      );
      assert.equal(
        invalidCapacity.rows.length,
        0,
        'Synthetic history violates real request capacity',
      );
      await db.owner.query('ANALYZE inventory.reservation_request');
      currentPhase = 'history';
      captureSql = true;
      const historyStart = performance.now();
      const historyPhase = {
        name: 'history',
        start: historyStart,
        scheduledEnd: historyStart + 90000,
        readCount: 30,
        spacingMs: 3000,
        scheduledStarts: [],
        valid: false,
      };
      phases.push(historyPhase);
      report.phases = phases;
      try {
        for (let n = 0; n < 30; n++) {
          await delay(Math.max(0, historyStart + n * 3000 - performance.now()));
          const actualStart = performance.now();
          const latenessMs = Math.max(0, actualStart - (historyStart + n * 3000));
          const observation = {
            operation: 'HTTP history lookup',
            plannedOffsetMs: n * 3000,
            scheduledStart: historyStart + n * 3000,
            actualStart,
            latenessMs,
            dispatched: false,
          };
          historyPhase.scheduledStarts.push(observation);
          if (latenessMs > maximumDispatchLatenessMs) {
            errors.push({
              phase: 'history',
              source: 'scheduler',
              error: 'Overdue history lookup rejected before dispatch',
              ...observation,
            });
            throw new Error('Protocol-invalid history scheduling lateness: ' + latenessMs + 'ms');
          }
          observation.dispatched = true;
          const initialErrorCount = errors.length;
          await httpLookup(clients[n % 19], true);
          assert.equal(errors.length, initialErrorCount, 'History lookup failed; stop invalid run');
        }
        await delay(Math.max(0, historyPhase.scheduledEnd - performance.now()));
      } finally {
        historyPhase.end = performance.now();
        historyPhase.actualElapsedMs = historyPhase.end - historyStart;
      }
      if (historyPhase.end - historyPhase.scheduledEnd > maximumDispatchLatenessMs) {
        errors.push({
          phase: 'history',
          operation: 'phase-finish',
          source: 'scheduler',
          error: 'History phase completed late',
          latenessMs: historyPhase.end - historyPhase.scheduledEnd,
        });
        throw new Error('Protocol-invalid late history completion');
      }
      historyPhase.valid = true;
      captureSql = false;
      // Actual intercepted parameterized owner access paths, using the same restricted
      // runtime role, read-only transaction and4s statement timeout.
      const readClient = await db.runtime.connect();
      try {
        await readClient.query('BEGIN READ ONLY');
        await readClient.query("SET LOCAL statement_timeout='4s'");
        const accessPaths = [...capturedSql.values()];
        assert.ok(
          accessPaths.some((entry) => /sum\(kg\)/u.test(entry.sql)),
          'Actual aggregate SQL was not captured',
        );
        assert.ok(
          accessPaths.some(
            (entry) => /reservation_request/u.test(entry.sql) && /ORDER BY/u.test(entry.sql),
          ),
          'Actual discovery SQL was not captured',
        );
        assert.ok(
          accessPaths.some((entry) => entry.shape.includes('array:16')),
          'Actual sixteen-Unit SQL was not captured',
        );
        for (const entry of accessPaths) {
          const result = await readClient.query(
            'EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) ' + entry.sql,
            entry.values,
          );
          plans.push({
            source:
              'Exact intercepted real adapter SELECT, synthetic parameters, unchanged restricted runtime role',
            sql: entry.sql,
            parameterKinds: entry.shape,
            plan: result.rows[0]['QUERY PLAN'],
          });
        }
        await readClient.query('COMMIT');
      } finally {
        await readClient.query('ROLLBACK').catch(() => undefined);
        readClient.release();
      }
      report.maxConcurrentReadRequests = maxActiveReads;
      report.fixtureAfter = await f.stats();
      report.byPhase = Object.fromEntries(
        ['writer-baseline', 'normal', 'peak', 'history'].map((name) => [
          name,
          {
            server: summaries(samples.filter((row) => row.phase === name)),
            browser: summaries(
              browserSamples.filter((row) => row.phase === name),
              'browserMs',
            ),
            dependentReadCount: samples.filter((row) => row.phase === name && row.dependent).length,
            lockSamples: lockSamples.filter((row) => row.phase === name).length,
          },
        ]),
      );
      report.correctnessFailures = errors.length;
      report.lockWaits = lockSamples.flatMap((row) =>
        row.connections
          .filter((c) => c.wait_event_type === 'Lock')
          .map((connection) => ({ phase: row.phase, at: row.at, ...connection })),
      );
      report.materialContentionReview = report.lockWaits.length
        ? 'Requires investigation of retained lock observations'
        : 'No Lock wait observed at50ms sampling; sub-sample waits are not excluded';
      const budgetFailures = [];
      for (const name of ['normal', 'peak', 'history'])
        for (const operation of ['query', 'order-context', 'stock/query', 'detail']) {
          const rows = samples.filter((row) => row.phase === name && row.operation === operation);
          const d = distribution(
            rows.filter((row) => Number.isFinite(row.serverMs)).map((row) => row.serverMs),
          );
          if (!d.count || d.p95 > 2000 || d.p99 > 4000)
            budgetFailures.push({ phase: name, operation, ...d });
        }
      for (const name of ['writer-baseline', 'normal', 'peak'])
        for (const operation of ['RequestReservation', 'ActivateReservation']) {
          const rows = samples.filter((row) => row.phase === name && row.operation === operation);
          const d = distribution(
            rows.filter((row) => Number.isFinite(row.serverMs)).map((row) => row.serverMs),
          );
          if (d.count !== 10 || d.p95 > 2000 || d.p99 > 4000)
            budgetFailures.push({ phase: name, operation, ...d });
        }
      for (const name of ['normal', 'peak'])
        for (const operation of [
          'query',
          'order-context',
          'stock/query',
          'detail',
          'complete-lookup',
        ]) {
          const d = distribution(
            browserSamples
              .filter((row) => row.phase === name && row.operation === operation)
              .map((row) => row.browserMs),
          );
          if (d.count !== (name === 'normal' ? 5 : 10) || d.p95 > 3000 || d.p99 > 6000)
            budgetFailures.push({ phase: name, operation, ...d });
        }
      report.budgetFailures = budgetFailures;
      report.finalSourceSha256 = sourceHash();
      assert.equal(
        report.finalSourceSha256,
        initialSource,
        'Product or verification source changed during measurements',
      );
      report.sourceSha256 = initialSource;
      report.compiledSourceSha256 = initialCompiled;
      report.finalCompiledSourceSha256 = sourceHash(true);
      assert.equal(
        report.finalCompiledSourceSha256,
        initialCompiled,
        'Executable source changed during measurement',
      );
      report.complete = true;
      report.protocolValid = true;
      report.finishedUtc = new Date().toISOString();
      report.approvedAbsoluteTargetsPassed = errors.length === 0 && budgetFailures.length === 0;
      report.contentionInvestigationRequired = report.lockWaits.length > 0;
      save();
      assert.equal(
        errors.length,
        0,
        'Measured correctness failures; retain evidence and investigate',
      );
      assert.deepEqual(budgetFailures, [], 'Approved absolute budget failure');
    } catch (error) {
      report.primaryError = error.stack;
      throw error;
    } finally {
      monitoring = false;
      const cleanupErrors = [];
      try {
        if (observer) await observer;
      } catch (error) {
        cleanupErrors.push(error.stack);
      }
      try {
        if (browser) await browser.close();
      } catch (error) {
        cleanupErrors.push(error.stack);
      }
      h.app.server.removeListener('request', listener);
      try {
        await f.close();
      } catch (error) {
        cleanupErrors.push(error.stack);
      }
      report.cleanup = { complete: cleanupErrors.length === 0, errors: cleanupErrors };
      save();
    }
    if (report.cleanup.errors.length)
      throw new Error('Performance cleanup failed: ' + report.cleanup.errors.join('\n'));
  });
} catch (error) {
  report.error = error.stack;
  report.finishedUtc = new Date().toISOString();
  save();
  console.error(error.stack);
  process.exitCode = 1;
} finally {
  captureSql = false;
  Client.prototype.query = originalQuery;
}
appendFileSync(
  output + '/performance.log',
  JSON.stringify({
    finishedUtc: report.finishedUtc,
    complete: report.complete,
    approvedAbsoluteTargetsPassed: report.approvedAbsoluteTargetsPassed ?? false,
    correctnessFailures: report.correctnessFailures ?? errors.length,
  }) + '\n',
);
