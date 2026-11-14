import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { CommandRequest, ExecutionContext } from '@navard/shared-kernel';
import type { DatabaseFixture } from './database-fixture.js';
import { inventoryDiscoveryHarness } from './inventory-discovery-harness.js';
import { completed } from './receipt-harness.js';
import { salesCommand, follow } from './sales-harness.js';

/** Ordinary composed cookie/CSRF app plus accepted owner commands in an isolated database. */
export async function reservationBrowserHarness(
  db: DatabaseFixture,
  options: { receivingLocation?: { id: string; label: string } } = {},
) {
  const h = await inventoryDiscoveryHarness(db, options);
  const f = h.fixture;
  const actor = await h.app.identity.context(
    f.people.tokens.get('first')!,
    'ACT-SALES',
    f.people.customerId,
  );
  const other = await h.app.identity.context(
    f.people.tokens.get('foreign')!,
    'ACT-SALES',
    f.people.otherCustomerId,
  );
  const run = (input: CommandRequest, context = actor) =>
    h.app.command(JSON.stringify(input), context);
  async function makeOrder(
    units: readonly string[],
    options: {
      kg?: string;
      type?: string;
      mode?: 'STOCK' | 'MAKE';
      context?: ExecutionContext;
      customerId?: string;
      confirmed?: boolean;
    } = {},
  ) {
    const customerId = options.customerId ?? f.people.customerId,
      context = options.context ?? actor;
    const itemId = randomUUID();
    const draft = salesCommand(customerId, {
      payload: {
        customerId,
        items: [
          {
            id: itemId,
            type: options.type ?? 'COIL',
            description: 'Reservation browser synthetic demand',
            demandedKg: options.kg ?? '11',
            allowPartialShipment: true,
          },
        ],
      },
    });
    completed(await run(draft, context), 'accepted');
    completed(await run(follow(draft, 'SubmitSalesOrder'), context), 'accepted');
    const assessment = {
      ...follow(draft, 'DraftFulfillmentAssessment', { orderId: draft.target.id }),
      target: { kind: 'fulfillment-assessment', id: randomUUID() },
    };
    completed(await run(assessment, context), 'accepted');
    completed(
      await run(
        follow(
          assessment,
          options.mode === 'MAKE' ? 'RecordFulfillmentMake' : 'RecordFulfillmentStock',
          options.mode === 'MAKE' ? {} : { selections: [{ itemId, unitIds: [...units] }] },
        ),
        context,
      ),
      'accepted',
    );
    if (options.confirmed !== false)
      completed(
        await run(
          follow(draft, 'ConfirmSalesOrder', { assessmentId: assessment.target.id }),
          context,
        ),
        'accepted',
      );
    return { orderId: draft.target.id, itemId, assessmentId: assessment.target.id, input: draft };
  }
  function client(username = 'sales.first', password = 'synthetic sales individual password') {
    let cookie = '',
      csrf = '';
    const call = (
      path: string,
      input?: unknown,
      customer?: string,
      headers: Record<string, string> = {},
    ) =>
      fetch(h.origin + '/ui-api' + path, {
        method: input === undefined ? 'GET' : 'POST',
        headers: {
          'x-erp-browser': '1',
          'sec-fetch-site': 'same-origin',
          cookie,
          'x-erp-csrf': csrf,
          ...(customer ? { 'x-customer-id': customer } : {}),
          ...(input === undefined ? {} : { origin: h.origin, 'content-type': 'application/json' }),
          ...headers,
        },
        ...(input === undefined
          ? {}
          : { body: typeof input === 'string' ? input : JSON.stringify(input) }),
      });
    return {
      call,
      get cookie() {
        return cookie;
      },
      get csrf() {
        return csrf;
      },
      async login() {
        const login = await call('/identity/login', { username, password });
        assert.equal(login.status, 200);
        cookie = login.headers.get('set-cookie')!.split(';')[0]!;
        const session = await call('/identity/session');
        assert.equal(session.status, 200);
        const self = (await session.json()) as {
          accountId: string;
          personId: string;
          browser: {
            csrf: string;
            recoveryKey: string;
            installationId: string;
            authorityScopeId: string;
          };
        };
        csrf = self.browser.csrf;
        return self;
      },
    };
  }
  return {
    ...h,
    people: f.people,
    actor,
    other,
    run,
    makeOrder,
    client,
    async close() {
      await Promise.all([h.app.stop(), f.app.stop()]);
    },
  };
}
