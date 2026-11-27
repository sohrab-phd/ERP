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
  ProductionService,
  productionRole,
  type ProductionContext,
} from '../../src/modules/production/index.js';
import {
  InventoryPostingService,
  InventoryProductionService,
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
  const inventoryProduction: InventoryProductionService = new InventoryProductionService(
    new PostgresInventoryProductionStore(),
    inventoryStore,
    inventoryPosting,
    {
      canInspect: (ctx, id) => production.accessible(ctx, id),
      canIssue: () => Promise.resolve(false),
      canComplete: async (ctx, batch) =>
        (await current(ctx)) &&
        (await production.admittedCompletion(ctx, batch)) &&
        (!(
          (Array.isArray(ctx.request.payload.residuals) && ctx.request.payload.residuals.length) ||
          (Array.isArray(ctx.request.payload.scraps) && ctx.request.payload.scraps.length)
        ) ||
          (await h.app.identity.canDispose(ctx.actor, ctx.transaction))),
    },
  );
  const production: ProductionService = new ProductionService(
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
      canDispose: (ctx) => h.app.identity.canDispose(ctx.actor, ctx.transaction),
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
  return {
    ...h,
    run: (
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
        : h.run(request, actor),
  };
}
