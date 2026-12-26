import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { CommandRequest, ExecutionContext } from '@navard/shared-kernel';
import { seedProductionStations, type DatabaseFixture } from './database-fixture.js';
import { stations } from '../../src/modules/production/index.js';
import { reservationBrowserHarness } from './reservation-browser-harness.js';
import { productionCommand } from './production-harness.js';
import { completed, installation } from './receipt-harness.js';

export type PlanningRow = Record<string, unknown>;
export function planningObject(value: unknown): PlanningRow {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  return value as PlanningRow;
}
export function planningRows(value: unknown): PlanningRow[] {
  assert.ok(Array.isArray(value));
  return value.map(planningObject);
}
export async function planningResponse(response: Response): Promise<PlanningRow> {
  const body = planningObject(await response.json());
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return planningObject(body.data);
}

/** Actual cookie host and accepted business-command setup in the acknowledged isolated DB. */
export async function productionPlanningHarness(
  db: DatabaseFixture,
  options?: Parameters<typeof reservationBrowserHarness>[1],
  stationSeeds: readonly string[] = stations,
) {
  const h = await reservationBrowserHarness(db, options);
  await seedProductionStations(db, installation, installation, stationSeeds);
  await h.people.person('plan-foreign', 'ACT-PLAN', h.people.otherCustomerId);
  await h.people.person('plan-org', 'ACT-PLAN');
  await db.owner.query(
    'UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1',
    [installation],
  );
  await db.owner.query(
    "UPDATE identity.role_grant g SET customer_scope='' FROM identity.account a WHERE g.installation_id=a.installation_id AND g.account_id=a.account_id AND a.username='sales.plan-org'",
  );
  const planner = await h.app.identity.context(
    h.people.tokens.get('plan')!,
    'ACT-PLAN',
    h.people.customerId,
  );
  const foreignPlanner = await h.app.identity.context(
    h.people.tokens.get('plan-foreign')!,
    'ACT-PLAN',
    h.people.otherCustomerId,
  );
  const run = (request: CommandRequest, actor: ExecutionContext = planner) =>
    h.app.command(JSON.stringify(request), actor);
  const client = (username = 'sales.plan') => h.client(username);
  const demand = (foreign = false) =>
    h.makeOrder([], {
      mode: 'MAKE',
      kg: '110',
      ...(foreign ? { context: h.other, customerId: h.people.otherCustomerId } : {}),
    });
  async function prepare(
    options: {
      steps?: number;
      release?: boolean;
      allocation?: boolean;
      assign?: boolean;
      issue?: boolean;
      source?: string;
      kg?: string;
      foreign?: boolean;
    } = {},
  ) {
    const d = await demand(options.foreign);
    const orderId = randomUUID();
    const actor = options.foreign ? foreignPlanner : planner;
    const command = (r: CommandRequest) => run(r, actor);
    const draft = productionCommand('DraftProductionOrder', orderId, {
      salesOrderId: d.orderId,
      itemId: d.itemId,
    });
    completed(await command(draft), 'accepted');
    const ops = Array.from({ length: options.steps ?? 2 }, () => randomUUID());
    const plan = productionCommand('PlanProductionOrder', orderId, {
      route: ops.map((id) => ({ id, station: 'PUNCH' })),
    });
    completed(await command(plan), 'accepted');
    for (const [index, id] of ops.entries())
      completed(
        await command(
          productionCommand('SetStationInstruction', id, {
            expectedRevision: 0,
            instruction: {
              description: 'Synthetic planning authorization fixture',
              mode: 'PROCESS',
              input: { kind: index === 0 ? 'ISSUED' : 'PREDECESSOR' },
            },
          }),
        ),
        'accepted',
      );
    const release = productionCommand('ReleaseProductionOrder', orderId);
    if (options.release !== false) completed(await command(release), 'accepted');
    const allocationId = randomUUID();
    const source =
      options.source ??
      (await h.legacy(options.kg ?? '110', 'P5A-SYNTHETIC-' + randomUUID())).unitId;
    const allocation = productionCommand('PlanMaterialAllocation', allocationId, {
      productionOrderId: orderId,
      kg: options.kg ?? '70',
    });
    const assign = productionCommand('AssignMaterialAllocation', allocationId, { unitId: source });
    const issue = productionCommand('IssueAllocatedMaterial', allocationId);
    if (options.allocation !== false) {
      completed(await command(allocation), 'accepted');
      if (options.assign !== false) completed(await command(assign), 'accepted');
      if (options.issue === true) completed(await command(issue), 'accepted');
    }
    return {
      ...d,
      salesOrderId: d.orderId,
      orderId,
      ops,
      source,
      allocationId,
      draft,
      plan,
      release,
      allocation,
      assign,
      issue,
      actor,
    };
  }
  return { ...h, planner, foreignPlanner, run, client, demand, prepare, productionCommand };
}
