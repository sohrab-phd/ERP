import { randomUUID } from 'node:crypto';
import { historicalOwners } from './historical-owners.js';
import { completed } from './receipt-harness.js';
import { productionCommand } from './production-harness.js';
import {
  CommandRegistry,
  executeCommand,
  type CommandRequest,
  type ExecutionContext,
} from '@navard/shared-kernel';
import { PostgresProductionStore } from '../../src/infrastructure/postgresql/production-store.js';
import { PostgresInventoryStore } from '../../src/infrastructure/postgresql/inventory-store.js';
import { PostgresInventoryProductionStore } from '../../src/infrastructure/postgresql/inventory-production-store.js';
import { PostgresSalesStore } from '../../src/infrastructure/postgresql/sales-store.js';
import {
  type ProductionService,
  productionRole,
  type ProductionContext,
} from '../../src/modules/production/index.js';
import {
  InventoryPostingService,
  type InventoryProductionService,
} from '../../src/modules/inventory/index.js';
import { SalesService } from '../../src/modules/sales/index.js';
import type { DatabaseFixture } from './database-fixture.js';
import { productionApp } from './production-harness.js';

/**
 * Prepare pre-instruction production history for backward-compatible genealogy reads.
 * This is NOT a current operator endpoint: the composed app still denies free-form
 * execution. Historical fixture writes use the real Production/Inventory owners,
 * PostgreSQL constraints, exact mass/lineage checks and durable command/audit kernel.
 * No stock, genealogy projection or authorization read under test is mocked.
 */
export async function historicalProductionApp(db: DatabaseFixture) {
  const h = await productionApp(db);
  const { Production, InventoryProduction } = await historicalOwners();
  const current = (ctx: ProductionContext) => h.app.identity.isCurrent(ctx.actor, ctx.transaction);
  const inventoryStore = new PostgresInventoryStore();
  const sales = new SalesService(
    new PostgresSalesStore(),
    {
      readStock: () => {
        throw new Error('Historical fixture does not assess stock');
      },
    },
    {
      canAccess: current,
      canProduce: current,
    },
  );
  const inventoryPosting = new InventoryPostingService(inventoryStore, {
    authorize: current,
    maintain: current,
    visibleForEffect: (ctx, effect, unit) =>
      inventoryProduction.visibleForEffect(ctx, effect, unit),
    validate: (ctx, effect, unit) => inventoryProduction.validateEffect(ctx, effect, unit),
  });
  const inventoryProduction: InventoryProductionService = new InventoryProduction(
    new PostgresInventoryProductionStore(),
    inventoryStore,
    inventoryPosting,
    {
      canInspect: (ctx, id) => production.accessible(ctx, id),
      canIssue: () => Promise.resolve(false),
      canComplete: async (ctx, batch) =>
        (await current(ctx)) && (await production.admittedCompletion(ctx, batch)),
    },
  );
  const production: ProductionService = new Production(
    new PostgresProductionStore(),
    inventoryProduction,
    {
      demand: (ctx, id, customer) => sales.productionDemand(ctx, id, customer),
      start: () => {
        throw new Error('Historical fixture cannot release new work');
      },
    },
    {
      current,
      // Intentionally the pre-MES domain policy for fixture preparation only.
      // Never passed to compose() or any HTTP transport.
    },
  );
  const legacyCommands = new Set([
    'StartProductionOperation',
    'CompleteProductionOperation',
    'RecordStationEntry',
    'DeclareStationCompletion',
  ]);
  const registry = new CommandRegistry(
    production.contracts().filter((contract) => legacyCommands.has(contract.command)),
  );
  const permits = async (actor: ExecutionContext, request: CommandRequest) =>
    legacyCommands.has(request.command) &&
    actor.actorRole === productionRole(request.command) &&
    h.app.identity.isCurrent(actor);
  const run = (
    request: CommandRequest,
    actor = productionRole(request.command) === 'ACT-PLAN' ? h.planner : h.operator,
  ) =>
    legacyCommands.has(request.command)
      ? executeCommand(JSON.stringify(request), actor, {
          registry,
          transactions: db.transactions,
          outcomes: db.outcomes,
          audits: db.audit,
          authorization: { canExecute: permits, canReplay: permits },
          recoveryFence: { permitsAdmission: (ctx) => h.app.identity.isCurrent(ctx) },
        })
      : h.run(request, actor);
  async function prepare(
    options: { source?: string; kg?: string; steps?: number; issue?: boolean } = {},
  ) {
    const d = await h.demand(),
      orderId = randomUUID();
    const source = options.source ?? (await h.stock(options.kg ?? '110'));
    const ops = Array.from({ length: options.steps ?? 1 }, () => randomUUID());
    completed(await h.run(productionCommand('DraftProductionOrder', orderId, d)), 'accepted');
    completed(
      await h.run(
        productionCommand('PlanProductionOrder', orderId, {
          route: ops.map((id, index) => ({
            id,
            station: index ? 'GUILLOTINE_3M' : 'HEAVY_ROLL_OPENER',
          })),
        }),
      ),
      'accepted',
    );
    for (const [index, id] of ops.entries())
      completed(
        await h.run(
          productionCommand('SetStationInstruction', id, {
            expectedRevision: 0,
            instruction: {
              description: 'Historical read fixture instruction',
              mode: 'TRANSFORM',
              input: { kind: index === 0 ? 'ISSUED' : 'PREDECESSOR' },
              maxInputKg: options.kg ?? '110',
              output: { kind: 'SHEET', description: 'Historical result' },
            },
          }),
        ),
        'accepted',
      );
    const allocationId = randomUUID();
    completed(
      await h.run(
        productionCommand('PlanMaterialAllocation', allocationId, {
          productionOrderId: orderId,
          kg: options.kg ?? '110',
        }),
      ),
      'accepted',
    );
    completed(
      await h.run(productionCommand('AssignMaterialAllocation', allocationId, { unitId: source })),
      'accepted',
    );
    completed(await h.run(productionCommand('ReleaseProductionOrder', orderId)), 'accepted');
    const issue = productionCommand('IssueAllocatedMaterial', allocationId);
    if (options.issue !== false) {
      completed(await h.run(issue), 'accepted');
      completed(await run(productionCommand('StartProductionOperation', ops[0]!)), 'accepted');
    }
    return { ...d, orderId, ops, source, allocationId, issue };
  }
  return { ...h, run, prepare };
}
