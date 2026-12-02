import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import test from 'node:test';
import { BusinessRejection, type ExecutionContext } from '@navard/shared-kernel';
import { IdentityError, type IdentityService } from '../../src/modules/identity/index.js';
import { createBrowserHandler } from '../../src/transport/browser-http.js';
import {
  createGenealogyBrowserHandler,
  createGenealogyHandler,
  type GenealogyHttpPorts,
} from '../../src/transport/genealogy-http.js';

const customer = '11111111-1111-4111-8111-111111111111';
const rootId = '22222222-2222-4222-8222-222222222222';
const token = 'A'.repeat(43);
const config = {
  origin: 'http://127.0.0.1:8517',
  secret: 'synthetic browser transport test secret',
  installationId: '33333333-3333-4333-8333-333333333333',
};
const csrf = createHmac('sha256', config.secret)
  .update(JSON.stringify(['csrf-v1', config.origin, token]))
  .digest('base64url');
const actor: ExecutionContext = {
  installationId: config.installationId,
  authorityScopeId: config.installationId,
  principal: { issuer: 'transport-fixture', subject: 'individual' },
  actorRole: 'ACT-SALES',
  requestId: '44444444-4444-4444-8444-444444444444',
  customerScope: customer,
};
function ports(
  context: IdentityService['context'] = () => Promise.resolve(actor),
  query: GenealogyHttpPorts['query'] = () => Promise.resolve({ root: rootId }),
): GenealogyHttpPorts {
  return { identity: { context } as unknown as IdentityService, query };
}
async function call(
  p: GenealogyHttpPorts,
  options: {
    path?: string;
    method?: string;
    headers?: Record<string, string | undefined>;
    duplicate?: string;
    direct?: boolean;
    legacy?: boolean;
  } = {},
) {
  const headers: Record<string, string | undefined> = {
    host: '127.0.0.1:8517',
    'x-erp-browser': '1',
    'sec-fetch-site': 'same-origin',
    cookie: 'navard-dev-session=' + token,
    'x-erp-csrf': csrf,
    'x-erp-role': 'ACT-SALES',
    'x-customer-id': customer,
    ...options.headers,
  };
  const rawHeaders = Object.entries(headers).flatMap(([key, value]) =>
    value === undefined ? [] : [key, value],
  );
  if (options.duplicate) rawHeaders.push(options.duplicate, headers[options.duplicate]!);
  const request = {
    method: options.method ?? 'GET',
    url: options.path ?? '/ui-api/genealogy/forward/unit/' + rootId,
    headers,
    rawHeaders,
    resume() {},
  } as unknown as IncomingMessage;
  let status = 0;
  let body: unknown;
  const responseHeaders: Record<string, unknown> = {};
  const response = {
    setHeader(key: string, value: unknown) {
      responseHeaders[key] = value;
    },
    writeHead(code: number, values: object) {
      status = code;
      Object.assign(responseHeaders, values);
    },
    end(value: string) {
      body = JSON.parse(value) as unknown;
    },
  } as unknown as ServerResponse;
  const genealogy = options.legacy ? createGenealogyHandler(p) : createGenealogyBrowserHandler(p);
  const unused = () => Promise.reject(new Error('Unexpected non-genealogy handler'));
  if (options.direct) await genealogy(request, response);
  else
    await createBrowserHandler(config, {
      identity: unused,
      inbound: unused,
      receiving: unused,
      genealogy,
    })(request, response);
  return { status, body, headers: responseHeaders };
}

// Transport fakes prove parsing/delegation. Actual Identity/PG scope proof is integration-tested.
void test('P5c browser maps all source roots and both directions under the explicitly selected role', async () => {
  for (const role of ['ACT-WH', 'ACT-SALES', 'ACT-SEC'] as const)
    for (const direction of ['forward', 'backward'])
      for (const kind of [
        'unit',
        'lot',
        'receipt',
        'package',
        'shipment',
        'fact',
        'operation',
        'order',
        'batch',
        'sales_order',
        'receiving_unit',
      ]) {
        let currentChecks = 0;
        const result = await call(
          ports(
            (credential, selected, scope) => {
              assert.equal(credential, token);
              assert.equal(selected, role);
              assert.equal(scope, customer);
              currentChecks++;
              return Promise.resolve({ ...actor, actorRole: role });
            },
            (query, root, context) => {
              assert.equal(query, direction === 'forward' ? 'TraceForward' : 'TraceBackward');
              assert.deepEqual(root, { kind: kind.toUpperCase(), id: rootId });
              assert.equal(context.actorRole, role);
              return Promise.resolve({ root: rootId });
            },
          ),
          {
            path: `/ui-api/genealogy/${direction}/${kind}/${rootId}`,
            headers: { 'x-erp-role': role },
          },
        );
        assert.equal(result.status, 200);
        assert.deepEqual(result.body, { data: { root: rootId } });
        assert.equal(currentChecks, 2);
        assert.equal(result.headers['cache-control'], 'no-store');
      }
});

void test('P5c browser denies forged admission, CSRF, bearer mixing and duplicate selectors before querying', async () => {
  let queries = 0;
  const p = ports(undefined, () => Promise.resolve(queries++));
  for (const headers of [
    { 'x-erp-csrf': undefined },
    { origin: 'https://foreign.invalid' },
    { 'sec-fetch-site': 'cross-site' },
    { authorization: 'Bearer ' + token },
    { 'x-customer-id': undefined },
    { 'x-customer-id': 'all' },
    { 'x-erp-role': undefined },
    { 'x-erp-role': 'ACT-PLAN' },
    { 'x-erp-role': 'ACT-OP' },
  ])
    assert.equal((await call(p, { headers })).status, 403);
  for (const duplicate of ['x-customer-id', 'x-erp-role', 'x-erp-csrf'])
    assert.equal((await call(p, { duplicate })).status, 403);
  assert.equal((await call(p, { direct: true })).status, 403);
  assert.equal((await call(p, { legacy: true })).status, 403);
  assert.equal(queries, 0);
});

void test('P5c browser closes routes, bodies and methods and never falls back to another role', async () => {
  let queries = 0;
  const p = ports(undefined, () => Promise.resolve(queries++));
  for (const suffix of ['?customer=' + customer, '/', '?', '/edit'])
    assert.equal(
      (await call(p, { path: '/ui-api/genealogy/forward/unit/' + rootId + suffix })).status,
      404,
    );
  assert.equal((await call(p, { path: '/ui-api/genealogy/edit/unit/' + rootId })).status, 404);
  const method = await call(p, { method: 'POST', headers: { origin: config.origin } });
  assert.equal(method.status, 405);
  assert.equal(method.headers.allow, 'GET');
  for (const headers of [{ 'content-length': '1' }, { 'transfer-encoding': 'chunked' }])
    assert.equal((await call(p, { headers })).status, 400);
  const selected: string[] = [];
  const denied = await call(
    ports((_token, role) => {
      selected.push(role);
      return Promise.reject(new IdentityError('forbidden'));
    }),
  );
  assert.equal(denied.status, 403);
  assert.deepEqual(selected, ['ACT-SALES']);
  assert.equal(queries, 0);
});

void test('P5c browser rechecks absent and failed private reads before disclosure and sanitizes errors', async () => {
  for (const failure of [false, true]) {
    let checks = 0;
    const result = await call(
      ports(
        () =>
          ++checks === 1 ? Promise.resolve(actor) : Promise.reject(new IdentityError('forbidden')),
        () =>
          failure
            ? Promise.reject(
                new BusinessRejection({ family: 'GUARD_INVARIANT', message: 'SECRET source' }),
              )
            : Promise.resolve(undefined),
      ),
    );
    assert.equal(result.status, 403);
    assert.deepEqual(result.body, { error: 'forbidden' });
  }
  assert.equal((await call(ports(undefined, () => Promise.resolve(undefined)))).status, 404);
  const failure = await call(ports(undefined, () => Promise.reject(new Error('SECRET SQL'))));
  assert.equal(failure.status, 503);
  assert.deepEqual(failure.body, { error: 'unavailable' });
});
