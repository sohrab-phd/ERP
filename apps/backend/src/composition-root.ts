import { InternalConversionService } from './modules/inventory/index.js';
import { FinalWeighingService, finalWeighingBinding } from './modules/sales/index.js';
import { PostgresFinalWeighingStore } from './infrastructure/postgresql/final-weighing-store.js';
import { PostgresFinalWeighingReadiness } from './infrastructure/postgresql/final-weighing-readiness.js';
import { FinalWeighingProductionRead } from './infrastructure/postgresql/production-store.js';
import {
  createFinalWeighingHandler,
  FinalWeighingCursors,
} from './transport/final-weighing-http.js';
import { FinalWeighingSalesRead } from './infrastructure/postgresql/sales-store.js';
import { FinalWeighingShippingRead } from './infrastructure/postgresql/shipping-store.js';
import { FinalWeighingInventoryRead } from './infrastructure/postgresql/inventory-reservation-store.js';
import { PostgresInternalConversionStore } from './infrastructure/postgresql/internal-conversion-store.js';
import { createInternalConversionHandler } from './transport/internal-conversion-http.js';
import { readAdministrationInvoices } from './infrastructure/postgresql/invoice-evidence-store.js';
import {
  readAdministrationShipping,
  readAdministrationPackages,
} from './infrastructure/postgresql/shipping-store.js';
import {
  readAdministrationCompletedPurchases,
  readAdministrationProformas,
} from './infrastructure/postgresql/purchase-store.js';
import { readAdministrationWeighing } from './infrastructure/postgresql/receiving-store.js';
import {
  readAdministrationProduction,
  readAdministrationStations,
  readAdministrationExecution,
  readAdministrationResiduals,
} from './infrastructure/postgresql/production-read-store.js';
import {
  readAdministrationInventory,
  readAdministrationTraceability,
} from './infrastructure/postgresql/inventory-discovery-store.js';
import {
  readAdministrationCustomers,
  readAdministrationSales,
} from './infrastructure/postgresql/sales-store.js';
import {
  readAdministrationPurchasing,
  readAdministrationCatalogues,
} from './infrastructure/postgresql/inbound-store.js';
import {
  ExecutionBrowserReads,
  validStationIdentity,
  parseExecutionRead,
  type ExecutionReadContext,
} from './modules/production/index.js';
import { InventoryExecutionReadService } from './modules/inventory/index.js';
import {
  ProductionActivityService,
  type ExecutionBrowserPrincipal,
} from './modules/identity/index.js';
import { PostgresProductionExecutionReadStore } from './infrastructure/postgresql/production-execution-read-store.js';
import { PostgresInventoryExecutionReadStore } from './infrastructure/postgresql/inventory-production-execution-read-store.js';
import { PostgresProductionActivityReadStore } from './infrastructure/postgresql/production-activity-read-store.js';
import {
  createProductionExecutionBrowserHandler,
  type ExecutionBrowserReadKind,
} from './transport/production-execution-browser-http.js';
import {
  ShippingBrowserReads,
  ShippingReadError,
  parseShippingRead,
  type ShippingReadContext,
  type ShippingReadKind,
  type ShippingReadDemand,
} from './modules/shipping/index.js';
import { InventoryShippingReads } from './modules/inventory/index.js';
import { PostgresInventoryShippingReadStore } from './infrastructure/postgresql/inventory-shipping-read-store.js';
import { PostgresShippingReadStore } from './infrastructure/postgresql/shipping-read-store.js';
import { ShippingReadCursors } from './transport/shipping-cursors.js';
import { createShippingBrowserHandler } from './transport/shipping-browser-http.js';
import type { ShippingBrowserPrincipal } from './modules/identity/index.js';
import { IdentityError } from './modules/identity/index.js';
import {
  ProductionBrowserReads,
  ProductionSalesProgressReads,
  ProductionReadError,
  parseProductionRead,
  type ProductionReadContext,
  type ProductionReadKind,
} from './modules/production/index.js';
import { InventoryProductionDiscoveryService } from './modules/inventory/index.js';
import { PostgresInventoryProductionDiscoveryStore } from './infrastructure/postgresql/inventory-production-discovery-store.js';
import { PostgresProductionReadStore } from './infrastructure/postgresql/production-read-store.js';
import { PostgresStationCatalog } from './infrastructure/postgresql/station-catalog.js';
import { ProductionReadCursors } from './transport/production-cursors.js';
import { createProductionBrowserHandler } from './transport/production-browser-http.js';
import type { PlanningBrowserPrincipal } from './modules/identity/index.js';

import { randomUUID } from 'node:crypto';
import {
  BusinessRejection,
  CommandRegistry,
  executeCommand,
  validUuid,
} from '@navard/shared-kernel';
import type {
  CommandRequest,
  StableResult,
  ExecutionContext,
  ExecutionPorts,
  TransactionContext,
} from '@navard/shared-kernel';
import type { Config } from './config.js';
import { createPool } from './infrastructure/postgresql/pool.js';
import { PostgresTransactions } from './infrastructure/postgresql/transaction.js';
import { PostgresOutcomes } from './infrastructure/postgresql/outcome-store.js';
import { PostgresAudit } from './infrastructure/postgresql/audit-store.js';
import { createLogger } from './infrastructure/logging/json-logger.js';
import { createHttpHost, closeHttpHost } from './transport/http-host.js';
import { createIdentityHandler } from './transport/identity-http.js';
import { createAdministrationHandler } from './transport/administration-http.js';
import { stationCatalogCommand } from './modules/production/index.js';
import { PostgresAdministrationReads } from './infrastructure/postgresql/administration-read-store.js';
import {
  IdentityService,
  IdentityAuthorization,
  type SalesBrowserPrincipal,
} from './modules/identity/index.js';
import { PostgresIdentityStore } from './infrastructure/postgresql/identity-store.js';
import { InventoryPostingService } from './modules/inventory/index.js';
import type { PostingContext } from './modules/inventory/index.js';
import type { ReceiptContext } from './modules/procurement/index.js';
import { PostgresInventoryStore } from './infrastructure/postgresql/inventory-store.js';
import { ReservationService } from './modules/inventory/index.js';
import { PostgresReservationRequestStore } from './infrastructure/postgresql/inventory-reservation-store.js';
import { createReservationHandler } from './transport/reservation-http.js';
import { InventoryReceiptService } from './modules/inventory/index.js';
import { ReceiptService, parseReceiptInput } from './modules/procurement/index.js';
import { PostgresInventoryReceiptStore } from './infrastructure/postgresql/inventory-receipt-store.js';
import { PostgresReceiptStore } from './infrastructure/postgresql/receipt-store.js';
import {
  SalesService,
  SalesBrowserReads,
  SalesReadError,
  parseSalesRead,
  type SalesReadKind,
  type SalesContext,
} from './modules/sales/index.js';
import { PostgresSalesStore, readStaffCustomers } from './infrastructure/postgresql/sales-store.js';
import { createSalesHandler } from './transport/sales-http.js';
import { createReceiptHandler } from './transport/receipt-http.js';
import { ShippingService, type ShippingContext } from './modules/shipping/index.js';
import { InventoryShippingService } from './modules/inventory/index.js';
import { PostgresShippingStore } from './infrastructure/postgresql/shipping-store.js';
import { createShippingHandler } from './transport/shipping-http.js';
import {
  ProductionService,
  productionRole,
  productionTarget,
  type ProductionContext,
} from './modules/production/index.js';
import { InventoryProductionService } from './modules/inventory/index.js';
import { PostgresProductionStore } from './infrastructure/postgresql/production-store.js';
import { PostgresInventoryProductionStore } from './infrastructure/postgresql/inventory-production-store.js';
import { createProductionHandler } from './transport/production-http.js';
import { GenealogyProjection, type GenealogyReference } from './modules/genealogy/index.js';
import {
  createGenealogyHandler,
  createGenealogyBrowserHandler,
} from './transport/genealogy-http.js';
import { PurchaseService, type PurchaseContext } from './modules/procurement/index.js';
import { PostgresPurchaseStore } from './infrastructure/postgresql/purchase-store.js';
import { createPurchaseHandler } from './transport/purchase-http.js';
import { InboundService, type InboundQueryName } from './modules/procurement/index.js';
import {
  PostgresInboundStore,
  listProcurementOrders,
} from './infrastructure/postgresql/inbound-store.js';
import { createInboundHandler } from './transport/inbound-http.js';
import { InvoiceEvidenceService, type InvoiceEvidenceContext } from './modules/finance/index.js';
import { PostgresInvoiceEvidenceStore } from './infrastructure/postgresql/invoice-evidence-store.js';
import { createInvoiceEvidenceHandler } from './transport/invoice-evidence-http.js';
import { ReceivingService, type ReceivingQueryName } from './modules/procurement/index.js';
import {
  InventoryInboundReceivingService,
  resolveInboundMaterialType,
} from './modules/inventory/index.js';
import { PostgresReceivingStore } from './infrastructure/postgresql/receiving-store.js';
import { PostgresInventoryInboundReceivingStore } from './infrastructure/postgresql/inventory-receiving-store.js';
import { createReceivingHandler } from './transport/receiving-http.js';
import { createBrowserHandler } from './transport/browser-http.js';
import {
  InventoryDiscoveryService,
  InventorySalesDiscoveryService,
  InventoryReadCursors,
  InventoryReadError,
  type InventoryReadBinding,
  type InventoryReadQuery,
} from './modules/inventory/index.js';
import { PostgresInventoryDiscoveryStore } from './infrastructure/postgresql/inventory-discovery-store.js';
import { createInventoryReadHandler } from './transport/inventory-http.js';
import { createSalesBrowserHandler } from './transport/sales-browser-http.js';
import { SalesReadCursors } from './transport/sales-cursors.js';
import {
  ReservationBrowserReads,
  ReservationReadError,
  parseReservationRead,
  type ReservationReadKind,
} from './modules/inventory/index.js';
import { PostgresReservationReadStore } from './infrastructure/postgresql/inventory-reservation-read-store.js';
import { createReservationBrowserHandler } from './transport/reservation-browser-http.js';
import { ReservationReadCursors } from './transport/reservation-cursors.js';
/** Own checked-out error handling: the pool's listener covers only idle clients. */
export async function pingDatabase(pool: ReturnType<typeof createPool>): Promise<void> {
  const client = await pool.connect();
  let released = false;
  const release = (discard = false) => {
    if (released) return;
    released = true;
    client.removeListener('error', onError);
    client.release(discard);
  };
  const onError = () => release(true);
  client.on('error', onError);
  const timer = setTimeout(() => release(true), 2000);
  try {
    const result = await client.query<{ compatible: boolean }>(
      "SELECT current_setting('server_version_num')::integer=180006 AND current_setting('server_encoding')='UTF8' AS compatible",
    );
    if (!result.rows[0]?.compatible) throw new Error('Database compatibility failed');
  } finally {
    clearTimeout(timer);
    release();
  }
}
export function compose(config: Readonly<Config>) {
  const pool = createPool(config.databaseUrl);
  const log = createLogger(config.logLevel);
  const transactions = new PostgresTransactions(pool);
  const salesIdentityTransactions = new PostgresTransactions(pool, {
    deadlineMs: 8000,
    acquireTimeoutMs: 5000,
    statementTimeoutMs: 4000,
    lockTimeoutMs: 1000,
  });
  const stationCatalog = new PostgresStationCatalog();
  const identity = new IdentityService(
    new PostgresIdentityStore(pool, readStaffCustomers),
    transactions,
    config.installationId,
    config.installationId,
    salesIdentityTransactions,
    stationCatalog,
  );
  const org = (context: ExecutionContext) =>
    context.customerScope === undefined && context.temporary !== true;
  const current = async (context: ExecutionContext, tx?: TransactionContext) =>
    org(context) && (await identity.isCurrent(context, tx));
  const finalWeighingStore = new PostgresFinalWeighingStore();
  const finalWeighingSales = new FinalWeighingSalesRead();
  const finalWeighingReadiness = new PostgresFinalWeighingReadiness({
    sales: finalWeighingSales,
    shipping: new FinalWeighingShippingRead(),
    inventory: new FinalWeighingInventoryRead(),
    production: new FinalWeighingProductionRead(),
  });
  const finalWeighing = new FinalWeighingService(finalWeighingStore, finalWeighingReadiness, {
    current: (ctx) => current(ctx.actor, ctx.transaction),
  });
  const canRead = async (ctx: PostingContext) =>
    ['ACT-WH', 'ACT-SEC'].includes(ctx.actor.actorRole) &&
    (await current(ctx.actor, ctx.transaction));
  const canPost = async (ctx: ReceiptContext) =>
    ctx.actor.actorRole === 'ACT-WH' && (await current(ctx.actor, ctx.transaction));
  const inboundCurrent = (ctx: PurchaseContext) =>
    ['ACT-PROC', 'ACT-WH'].includes(ctx.actor.actorRole) &&
    ctx.actor.installationId === config.installationId &&
    ctx.actor.authorityScopeId === config.installationId &&
    current(ctx.actor, ctx.transaction);
  const inbound = new InboundService(new PostgresInboundStore(), {
    current: async (ctx) => inboundCurrent(ctx),
  });
  const inboundPolicies = inbound.contracts().map((contract) => ({
    command: contract.command,
    version: 1,
    roles:
      contract.command === 'RegisterOperationalPurchaseOrder'
        ? ['ACT-PROC' as const]
        : ['ACT-PROC' as const, 'ACT-WH' as const],
    canTarget: (actor: ExecutionContext, request: CommandRequest) =>
      Promise.resolve(
        org(actor) &&
          actor.installationId === config.installationId &&
          actor.authorityScopeId === config.installationId &&
          validUuid(request.target.id) &&
          request.target.kind ===
            (request.command === 'RegisterOperationalPurchaseOrder'
              ? 'operational-purchase-order'
              : 'inbound-catalogue-option'),
      ),
    canDisclose: (actor: ExecutionContext) =>
      Promise.resolve(
        org(actor) &&
          actor.installationId === config.installationId &&
          actor.authorityScopeId === config.installationId,
      ),
  }));
  const purchaseStore = new PostgresPurchaseStore();
  const purchases = new PurchaseService(purchaseStore, {
    current: async (ctx: PurchaseContext) =>
      ctx.actor.actorRole === 'ACT-PROC' && current(ctx.actor, ctx.transaction),
  });
  const purchasePolicies = purchases.contracts().map((contract) => ({
    command: contract.command,
    version: 1,
    roles: ['ACT-PROC' as const],
    canTarget: (actor: ExecutionContext, request: CommandRequest) =>
      Promise.resolve(
        actor.actorRole === 'ACT-PROC' &&
          org(actor) &&
          validUuid(request.target.id) &&
          request.target.kind ===
            (request.command === 'RecordCompletedPurchase'
              ? 'purchase-record'
              : 'purchase-proforma'),
      ),
    canDisclose: (actor: ExecutionContext) =>
      Promise.resolve(actor.actorRole === 'ACT-PROC' && org(actor)),
  }));
  const salesStore = new PostgresSalesStore();
  const reservationReadAdmissions = new WeakMap<TransactionContext, ExecutionContext>();
  const shippingReadAdmissions = new WeakMap<TransactionContext, ExecutionContext>();
  const planningReadAdmissions = new WeakMap<TransactionContext, ExecutionContext>();
  const salesCurrent = (ctx: SalesContext, customerId = ctx.actor.customerScope) =>
    ctx.actor.actorRole === 'ACT-SALES' &&
    validUuid(customerId) &&
    ctx.actor.customerScope === customerId &&
    ctx.actor.temporary !== true &&
    identity.isCurrent(ctx.actor, ctx.transaction);
  const salesResource = async (ctx: SalesContext) => {
    if (!(await salesCurrent(ctx))) return false;
    if (
      [
        'SubmitSalesOrder',
        'ConfirmSalesOrder',
        'DeclineSalesOrder',
        'ReferSalesOrder',
        'SaveSalesRegistration',
        'FinalizeSalesRegistration',
        'DiscardSalesRegistration',
      ].includes(ctx.request.command)
    )
      return (
        ctx.request.target.kind === 'sales-order' &&
        (await salesStore.order(ctx, ctx.request.target.id)) !== undefined
      );
    if (['RecordFulfillmentStock', 'RecordFulfillmentMake', 'RecordFulfillmentMixed'].includes(ctx.request.command))
      return (
        ctx.request.target.kind === 'fulfillment-assessment' &&
        (await salesStore.assessment(ctx, ctx.request.target.id)) !== undefined
      );
    return false;
  };
  const reservationCurrent = async (ctx: PostingContext, customerId: string, requesting = false) =>
    validUuid(customerId) &&
    ctx.actor.temporary !== true &&
    (ctx.actor.actorRole === 'ACT-SALES'
      ? ctx.actor.customerScope === customerId
      : !requesting && ctx.actor.actorRole === 'ACT-WH' && org(ctx.actor)) &&
    (await identity.isCurrent(ctx.actor, ctx.transaction));
  const shippingCommands = [
    'DraftPackage',
    'PackPackage',
    'UnpackPackage',
    'AssignPackageToShipment',
    'DraftShipment',
    'MarkShipmentReady',
    'StartLoading',
    'DispatchShipment',
  ];
  const shipCurrent = async (ctx: ShippingContext, customerId = ctx.actor.customerScope) =>
    ctx.actor.actorRole === 'ACT-SHIP' &&
    validUuid(customerId) &&
    ctx.actor.customerScope === customerId &&
    ctx.actor.temporary !== true &&
    (await identity.isCurrent(ctx.actor, ctx.transaction));
  const productionCurrent = async (ctx: ProductionContext) =>
    ['ACT-PLAN', 'ACT-OP'].includes(ctx.actor.actorRole) &&
    (validUuid(ctx.actor.customerScope) ||
      (ctx.actor.actorRole === 'ACT-PLAN' &&
        ['SetStationResponsibility', 'EndStationResponsibility'].includes(ctx.request.command))) &&
    ctx.actor.temporary !== true &&
    (await identity.isCurrent(ctx.actor, ctx.transaction));
  const productionStore = new PostgresProductionStore();
  const inventoryStore = new PostgresInventoryStore();
  const reservationStore = new PostgresReservationRequestStore();
  const inventory: InventoryPostingService = new InventoryPostingService(inventoryStore, {
    availability: async (ctx, unit) => {
      if (
        !['RecordFulfillmentStock', 'RecordFulfillmentMixed', 'ConfirmSalesOrder'].includes(ctx.request.command) ||
        !(await salesResource(ctx))
      )
        return false;
      if (!unit || unit.state === 'AVAILABLE') return true;
      return (
        unit.state === 'RESERVED' &&
        (await reservationStore.activeCustomer(ctx, unit.id)) === ctx.actor.customerScope
      );
    },
    visibleForEffect: (ctx, effect, unit) =>
      ctx.request.command === 'CompleteProductionOperation'
        ? inventoryProduction.visibleForEffect(ctx, effect, unit)
        : inventoryShipping.visibleForEffect(ctx, effect, unit),
    authorize: (ctx) =>
      ctx.request.command === 'ClassifyCoilConversion'
        ? internalConversions.allowed(ctx)
        : ctx.request.command === 'CompleteProductionOperation'
          ? productionCurrent(ctx)
          : ctx.request.command === 'DispatchShipment'
            ? shipCurrent(ctx)
            : ctx.request.command === 'ActivateReservation'
              ? Promise.resolve(
                  ctx.actor.temporary !== true &&
                    (ctx.actor.actorRole === 'ACT-SALES'
                      ? validUuid(ctx.actor.customerScope)
                      : ctx.actor.actorRole === 'ACT-WH' && org(ctx.actor)) &&
                    identity.isCurrent(ctx.actor, ctx.transaction),
                )
              : ['PostGoodsReceipt', 'ConfirmPurchaseReceiving'].includes(ctx.request.command)
                ? canPost(ctx)
                : ['GetInventoryUnit', 'GetLot'].includes(ctx.request.command)
                  ? canRead(ctx)
                  : Promise.resolve(false),
    validate: (ctx, effect, unit) => {
      if (ctx.request.command === 'ClassifyCoilConversion')
        return internalConversions.validates(ctx, effect);
      if (ctx.request.command === 'CompleteProductionOperation')
        return inventoryProduction.validateEffect(ctx, effect, unit);
      if (ctx.request.command === 'DispatchShipment')
        return inventoryShipping.validateEffect(ctx, effect, unit);
      if (ctx.request.command === 'ActivateReservation')
        return reservations.validateEffect(ctx, effect, unit);
      if (ctx.request.command === 'ConfirmPurchaseReceiving')
        return receivingInventory.validateEffect(ctx, effect, unit);
      const input = parseReceiptInput(ctx.request.payload);
      return Promise.resolve(
        ctx.request.command === 'PostGoodsReceipt' &&
          ctx.request.target.kind === 'goods-receipt' &&
          effect.type === 'STOCK_IN' &&
          !unit &&
          effect.source.factId === ctx.request.target.id &&
          effect.kg === input.measuredKg &&
          effect.create?.kind === input.type &&
          effect.create.locationId === input.locationId &&
          effect.create.customerScope === ''
          ? undefined
          : {
              family: 'GUARD_INVARIANT' as const,
              message: 'Receipt quantity effect does not match admitted intake',
            },
      );
    },
    reservationPriority: (ctx, effect, unit) => reservations.priorityForEffect(ctx, effect, unit),
    maintain: (ctx, unit) =>
      unit.customerScope === '' && unit.state === 'AVAILABLE'
        ? canRead(ctx)
        : Promise.resolve(false),
  });
  const internalConversions = new InternalConversionService(
    new PostgresInternalConversionStore(inventoryStore, new PostgresInventoryProductionStore(), {
      eligible: (ctx, id, operator) => productionStore.conversionEligible(ctx, id, operator),
      order: async (ctx, id) => {
        const order = await productionStore.order(ctx, id);
        return !!order && ['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state);
      },
      stations: async (ctx) =>
        (
          await stationCatalog.list(
            ctx.transaction,
            ctx.actor.installationId,
            ctx.actor.authorityScopeId,
          )
        )
          .filter((s) => s.active)
          .map((s) => ({ id: s.stationId, label: s.displayName })),
      finish: (ctx, id) => new PostgresInventoryProductionStore().closeConvertedIssue(ctx, id),
    }),
    inventoryStore,
    inventory,
    (ctx) => identity.isCurrent(ctx.actor, ctx.transaction),
  );
  const internalConversionQuery = async (actor: ExecutionContext) => {
    // Current Identity validation locks the session; use a read-only application
    // operation in a normal transaction, as with other owner query ports.
    const tx = await transactions.begin();
    try {
      const data = await internalConversions.query({
        actor,
        transaction: tx.context,
        request: {
          command: 'QueryCoilConversions',
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'query', id: randomUUID() },
          payload: {},
          preconditions: {},
        },
      });
      await tx.commit();
      await tx.release();
      if (!(await identity.isCurrent(actor)))
        throw new BusinessRejection({
          family: 'GUARD_ACTOR',
          message: 'Current identity required',
        });
      return data;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const receivingReadAdmissions = new WeakMap<TransactionContext, ExecutionContext>();
  const receivingStore = new PostgresReceivingStore();
  const receivingOriginStore = new PostgresInventoryInboundReceivingStore();
  const receivingInventory: InventoryInboundReceivingService = new InventoryInboundReceivingService(
    receivingOriginStore,
    inventoryStore,
    inventory,
    { source: (ctx, id) => receiving.source(ctx, id) },
    { canReceive: (ctx, id, sources) => receiving.admitted(ctx, id, sources) },
  );
  const receiving: ReceivingService = new ReceivingService(
    receivingStore,
    new PostgresInboundStore(),
    {
      receiveMany: (ctx, id, sources) => receivingInventory.receiveMany(ctx, id, sources),
      identities: (ctx, ids) => receivingOriginStore.identities(ctx, ids),
    },
    {
      current: async (ctx) =>
        ctx.request.command === 'ConfirmPurchaseReceiving'
          ? inboundCurrent(ctx)
          : receivingReadAdmissions.get(ctx.transaction) === ctx.actor,
      materialType: resolveInboundMaterialType,
    },
  );
  const receiptInventory = new InventoryReceiptService(
    new PostgresInventoryReceiptStore(),
    inventory,
    { canRead, canReceive: canPost },
  );
  const receipts = new ReceiptService(new PostgresReceiptStore(), receiptInventory, {
    canPost,
    canRead,
  });
  const sales = new SalesService(
    salesStore,
    {
      readStock: (ctx, ids) => inventory.availability(ctx, ids),
      readMakeCandidates: (ctx, ids) => inventorySalesDiscovery.checkMakeCandidates(ctx, ids),
      readMakeSourceDetails: (ctx, ids) => inventorySalesDiscovery.checkMakeSourceDetails(ctx, ids),
    },
    {
      canReadRegistrationMaterials: (ctx) =>
        Promise.resolve(
          salesReadAdmissions.get(ctx.transaction) === ctx.actor &&
            ctx.request.command === 'orders/detail' &&
            ctx.actor.actorRole === 'ACT-SALES' &&
            ctx.actor.temporary !== true &&
            validUuid(ctx.actor.customerScope),
        ),
      canRejectPlanningOrder: async (ctx, id) => !(await production.hasSalesOrder(ctx, id)),
      canResolveReview: (ctx) =>
        ['ResolveSalesOrderReview', 'RejectPlanningOrder'].includes(ctx.request.command) &&
        ctx.actor.actorRole === 'ACT-PLAN'
          ? productionCurrent(ctx)
          : Promise.resolve(false),
      canReadPlanning: (ctx) =>
        Promise.resolve(
          planningReadAdmissions.get(ctx.transaction) === ctx.actor &&
            ctx.actor.actorRole === 'ACT-PLAN' &&
            ctx.actor.temporary !== true &&
            validUuid(ctx.actor.customerScope),
        ),
      canReadExecution: (ctx) =>
        Promise.resolve(
          executionAdmissions.get(ctx.transaction) === ctx.actor &&
            ['ACT-PLAN', 'ACT-OP'].includes(ctx.actor.actorRole) &&
            ctx.actor.temporary !== true &&
            validUuid(ctx.actor.customerScope),
        ),
      canReadShipping: (ctx) =>
        Promise.resolve(
          shippingReadAdmissions.get(ctx.transaction) === ctx.actor &&
            ctx.actor.actorRole === 'ACT-SHIP' &&
            validUuid(ctx.actor.customerScope) &&
            ctx.request.command.startsWith('shipping-read:'),
        ),
      canReadReservationDemand: (ctx) =>
        Promise.resolve(
          reservationReadAdmissions.get(ctx.transaction) === ctx.actor &&
            ctx.actor.actorRole === 'ACT-SALES' &&
            validUuid(ctx.actor.customerScope) &&
            ['reservation-read:order-context', 'reservation-read:stock/query'].includes(
              ctx.request.command,
            ),
        ),
      canRecordInvoiceEvidence: async (ctx) =>
        ctx.actor.actorRole === 'ACT-SALES' && current(ctx.actor, ctx.transaction),
      grantCreatedCustomer: (ctx, customerId) =>
        identity.grantCreatedSalesCustomer(ctx.actor, customerId, ctx.transaction),
      canStartMake: async (ctx, salesId, productionId, itemId) =>
        (await productionCurrent(ctx)) &&
        production.admittedRelease(ctx, salesId, productionId, itemId),
      canProduce: (ctx, id) =>
        ctx.actor.customerScope === id ? productionCurrent(ctx) : Promise.resolve(false),
      canAccess: (ctx, id) => Promise.resolve(salesCurrent(ctx, id)),
      canShip: (ctx, id) =>
        shippingCommands.includes(ctx.request.command)
          ? shipCurrent(ctx, id)
          : Promise.resolve(false),
      canReserve: (ctx, id) =>
        ['RequestReservation', 'ActivateReservation', 'GetReservation'].includes(
          ctx.request.command,
        )
          ? reservationCurrent(ctx, id, ctx.request.command === 'RequestReservation')
          : Promise.resolve(false),
    },
  );
  const invoiceEvidence = new InvoiceEvidenceService(
    new PostgresInvoiceEvidenceStore(),
    {
      reference: (ctx, orderId, customerId) => sales.invoiceReference(ctx, orderId, customerId),
    },
    {
      current: async (ctx: InvoiceEvidenceContext) =>
        ['ACT-SALES', 'ACT-FIN'].includes(ctx.actor.actorRole) &&
        current(ctx.actor, ctx.transaction),
    },
  );
  const invoiceEvidencePolicies = invoiceEvidence.contracts().map((contract) => ({
    command: contract.command,
    version: 1,
    roles: ['ACT-SALES' as const],
    canTarget: (actor: ExecutionContext, request: CommandRequest) =>
      Promise.resolve(
        org(actor) &&
          actor.actorRole === 'ACT-SALES' &&
          request.target.kind === 'invoice-evidence' &&
          validUuid(request.target.id),
      ),
    canDisclose: (actor: ExecutionContext) =>
      Promise.resolve(org(actor) && actor.actorRole === 'ACT-SALES'),
  }));
  const inventoryProduction: InventoryProductionService = new InventoryProductionService(
    new PostgresInventoryProductionStore(),
    inventoryStore,
    inventory,
    {
      canInspect: (ctx, id) => production.accessible(ctx, id),
      canIssue: async (ctx, id, units) =>
        (await productionCurrent(ctx)) && (await production.admittedIssue(ctx, id, units)),
      canComplete: async (ctx, batch) =>
        (await productionCurrent(ctx)) && (await production.admittedCompletion(ctx, batch)),
    },
  );
  const production: ProductionService = new ProductionService(
    productionStore,
    inventoryProduction,
    {
      demand: (ctx, id, customer) => sales.productionDemand(ctx, id, customer),
      start: (ctx, id, order, item) => sales.startMake(ctx, id, order, item),
    },
    {
      current: productionCurrent,
      canOperateStation: (ctx, station) =>
        identity.operatorStationAllowed(ctx.actor, station, ctx.transaction),
    },
  );
  const reservations: ReservationService = new ReservationService(
    reservationStore,
    inventoryStore,
    inventory,
    {
      demand: (ctx, id, customerId) => sales.reservationDemand(ctx, id, customerId),
      competitors: (ctx, demand, unitId) =>
        sales.reservationCompetitors(ctx, demand.id, demand.customerId, unitId),
    },
    {
      canRequest: (ctx, id) => reservationCurrent(ctx, id, true),
      canActivate: reservationCurrent,
      canRead: (ctx, id) =>
        ctx.actor.actorRole === 'ACT-SALES'
          ? reservationCurrent(ctx, id, true)
          : Promise.resolve(false),
    },
  );
  const inventoryShipping = new InventoryShippingService(
    reservationStore,
    inventoryStore,
    inventory,
    { canShip: shipCurrent },
  );
  const shippingStore = new PostgresShippingStore();
  const shipping = new ShippingService(
    shippingStore,
    inventoryShipping,
    { demand: (ctx, id, customer) => sales.shippingDemand(ctx, id, customer) },
    { canShip: shipCurrent },
  );
  const shippingPolicies = shipping.contracts().map((contract) => ({
    command: contract.command,
    version: 1,
    roles: ['ACT-SHIP' as const],
    canTarget: async (
      actor: ExecutionContext,
      request: CommandRequest,
      tx?: TransactionContext,
    ) => {
      const packageCommand = [
        'DraftPackage',
        'PackPackage',
        'UnpackPackage',
        'AssignPackageToShipment',
      ].includes(request.command);
      if (
        actor.actorRole !== 'ACT-SHIP' ||
        actor.temporary === true ||
        !validUuid(actor.customerScope) ||
        !validUuid(request.target.id) ||
        request.target.kind !== (packageCommand ? 'package' : 'shipment')
      )
        return false;
      if (!tx || request.command === 'DraftPackage' || request.command === 'DraftShipment')
        return true;
      const ctx = { actor, request, transaction: tx };
      return (
        (packageCommand
          ? await shippingStore.package(ctx, request.target.id)
          : await shippingStore.shipment(ctx, request.target.id)) !== undefined
      );
    },
    canDisclose: (actor: ExecutionContext, _request: CommandRequest, result: StableResult) =>
      Promise.resolve(
        result.outcome === 'rejected' || result.data?.customerId === actor.customerScope,
      ),
  }));
  const reservationPolicies = reservations.contracts().map((contract) => ({
    command: contract.command,
    version: 1,
    roles:
      contract.command === 'RequestReservation'
        ? ['ACT-SALES' as const]
        : ['ACT-SALES' as const, 'ACT-WH' as const],
    canTarget: async (
      actor: ExecutionContext,
      request: CommandRequest,
      tx?: TransactionContext,
    ) => {
      if (
        request.target.kind !== 'reservation' ||
        !validUuid(request.target.id) ||
        actor.temporary === true
      )
        return false;
      if (
        actor.actorRole === 'ACT-SALES'
          ? !validUuid(actor.customerScope)
          : request.command !== 'ActivateReservation' || actor.actorRole !== 'ACT-WH' || !org(actor)
      )
        return false;
      if (!tx || request.command === 'RequestReservation') return true;
      return (
        (await reservationStore.get({ actor, request, transaction: tx }, request.target.id)) !==
        undefined
      );
    },
    canDisclose: (actor: ExecutionContext, _request: CommandRequest, result: StableResult) =>
      Promise.resolve(
        result.outcome === 'rejected' ||
          (actor.actorRole === 'ACT-WH' && org(actor)) ||
          result.data?.customerId === actor.customerScope,
      ),
  }));
  const salesPolicies = sales.contracts().map((contract) => ({
    command: contract.command,
    version: 1,
    roles: ['ResolveSalesOrderReview', 'RejectPlanningOrder'].includes(contract.command)
      ? ['ACT-PLAN' as const]
      : ['ACT-SALES' as const],
    canTarget: async (
      actor: ExecutionContext,
      request: CommandRequest,
      tx?: TransactionContext,
    ) => {
      if (['ResolveSalesOrderReview', 'RejectPlanningOrder'].includes(request.command)) {
        if (
          actor.actorRole !== 'ACT-PLAN' ||
          actor.temporary === true ||
          !validUuid(actor.customerScope) ||
          request.target.kind !== 'sales-order'
        )
          return false;
        const context = tx ? { actor, request, transaction: tx } : undefined;
        return (
          context === undefined ||
          ((await productionCurrent(context)) &&
            (await salesStore.order(context, request.target.id)) !== undefined)
        );
      }
      if (
        actor.actorRole !== 'ACT-SALES' ||
        actor.temporary === true ||
        !validUuid(actor.customerScope)
      )
        return false;
      if (
        ['DraftSalesOrder', 'ApproveMakeDemand', 'InitializeSalesRegistration'].includes(
          request.command,
        )
      )
        return (
          request.target.kind === 'sales-order' &&
          request.payload.customerId === actor.customerScope
        );
      if (request.command === 'CreateSalesCustomer')
        return (
          request.target.kind === 'sales-customer' && request.target.id !== actor.customerScope
        );
      if (request.command === 'DraftFulfillmentAssessment') {
        if (request.target.kind !== 'fulfillment-assessment' || !validUuid(request.payload.orderId))
          return false;
        return (
          tx === undefined ||
          (await salesStore.order({ actor, request, transaction: tx }, request.payload.orderId)) !==
            undefined
        );
      }
      if (!tx)
        return (
          request.target.kind ===
          (['RecordFulfillmentStock', 'RecordFulfillmentMake', 'RecordFulfillmentMixed'].includes(request.command)
            ? 'fulfillment-assessment'
            : 'sales-order')
        );
      return salesResource({ actor, request, transaction: tx });
    },
    canDisclose: async (
      actor: ExecutionContext,
      request: CommandRequest,
      result: StableResult,
      tx?: TransactionContext,
    ) =>
      result.outcome === 'rejected' ||
      (request.command === 'CreateSalesCustomer'
        ? result.data?.customerId === request.target.id &&
          (await identity.canSeeCreatedSalesCustomer(actor, request.target.id, tx))
        : result.data?.customerId === actor.customerScope),
  }));
  const productionPolicies = production.contracts().map((contract) => ({
    command: contract.command,
    version: 1,
    roles:
      contract.command === 'CompleteProductionOrder'
        ? ['ACT-PLAN' as const, 'ACT-OP' as const]
        : [productionRole(contract.command)],
    canTarget: async (
      actor: ExecutionContext,
      request: CommandRequest,
      tx?: TransactionContext,
    ) => {
      if (
        (actor.actorRole !== productionRole(request.command) &&
          !(request.command === 'CompleteProductionOrder' && actor.actorRole === 'ACT-PLAN')) ||
        actor.temporary === true ||
        (!validUuid(actor.customerScope) &&
          !['SetStationResponsibility', 'EndStationResponsibility'].includes(request.command)) ||
        !validUuid(request.target.id) ||
        request.target.kind !== productionTarget(request.command)
      )
        return false;
      if (['SetStationResponsibility', 'EndStationResponsibility'].includes(request.command))
        return actor.actorRole === 'ACT-PLAN';
      if (
        !tx ||
        [
          'DraftProductionOrder',
          'DeclareProductionFulfillment',
          'PlanMaterialAllocation',
          'AllocateProductionMaterial',
        ].includes(request.command)
      )
        return true;
      const ctx = { actor, request, transaction: tx };
      if (actor.actorRole === 'ACT-OP') {
        if (request.target.kind !== 'production-operation') return false;
        const operation = await productionStore.operation(ctx, request.target.id);
        return (
          operation !== undefined &&
          (await identity.operatorStationAllowed(actor, operation.station, tx)) &&
          (await productionStore.holdsStationResponsibility(ctx, operation.station))
        );
      }
      return (
        (request.target.kind === 'production-order'
          ? await productionStore.order(ctx, request.target.id)
          : request.target.kind === 'production-operation'
            ? await productionStore.operation(ctx, request.target.id)
            : await productionStore.allocation(ctx, request.target.id)) !== undefined
      );
    },
    canDisclose: (actor: ExecutionContext, _request: CommandRequest, result: StableResult) =>
      Promise.resolve(
        result.outcome === 'rejected' ||
          result.data?.customerId === actor.customerScope ||
          (actor.actorRole === 'ACT-PLAN' &&
            ['SetStationResponsibility', 'EndStationResponsibility'].includes(_request.command)),
      ),
  }));
  const ports: ExecutionPorts = {
    registry: new CommandRegistry([
      ...finalWeighing.contracts(),
      ...internalConversions.contracts(),
      receipts.contract(),
      receiving.contract(),
      ...purchases.contracts(),
      ...inbound.contracts(),
      ...invoiceEvidence.contracts(),
      ...sales.contracts(),
      ...reservations.contracts(),
      ...shipping.contracts(),
      ...production.contracts(),
      stationCatalogCommand(stationCatalog),
    ]),
    transactions,
    outcomes: new PostgresOutcomes(),
    audits: new PostgresAudit(),
    authorization: new IdentityAuthorization(identity, [
      {
        command: 'RecordFinalWeight',
        version: 1,
        roles: ['ACT-WH'],
        canTarget: (actor, request) =>
          Promise.resolve(
            org(actor) &&
              actor.installationId === config.installationId &&
              actor.authorityScopeId === config.installationId &&
              request.target.kind === 'sales-order' &&
              validUuid(request.target.id),
          ),
        canDisclose: (actor) =>
          Promise.resolve(
            org(actor) &&
              actor.installationId === config.installationId &&
              actor.authorityScopeId === config.installationId,
          ),
      },
      ...internalConversions.contracts().map((contract) => ({
        command: contract.command,
        version: 1,
        roles:
          contract.command === 'ReportCoilConversion' ? ['ACT-OP' as const] : ['ACT-PLAN' as const],
        canTarget: (actor: ExecutionContext, request: CommandRequest) =>
          Promise.resolve(
            request.target.kind === 'inventory-conversion' &&
              !actor.temporary &&
              (request.command === 'ConfirmCoilOpening'
                ? validUuid(actor.customerScope)
                : actor.customerScope === undefined),
          ),
        canDisclose: () => Promise.resolve(true),
      })),
      {
        command: 'ConfirmPurchaseReceiving',
        version: 1,
        roles: ['ACT-WH'],
        canTarget: (actor, request) =>
          Promise.resolve(
            org(actor) &&
              actor.installationId === config.installationId &&
              actor.authorityScopeId === config.installationId &&
              request.target.kind === 'inbound-arrival' &&
              validUuid(request.target.id),
          ),
        canDisclose: (actor) =>
          Promise.resolve(
            org(actor) &&
              actor.installationId === config.installationId &&
              actor.authorityScopeId === config.installationId,
          ),
      },
      ...purchasePolicies,
      ...inboundPolicies,
      ...invoiceEvidencePolicies,
      ...salesPolicies,
      ...reservationPolicies,
      ...shippingPolicies,
      ...productionPolicies,
      {
        command: 'SavePhysicalStation',
        version: 1,
        roles: ['ACT-SEC'],
        canTarget: (actor, request) =>
          Promise.resolve(
            org(actor) &&
              actor.installationId === config.installationId &&
              actor.authorityScopeId === config.installationId &&
              request.target.kind === 'physical-station' &&
              request.target.id.length <= 80,
          ),
        canDisclose: (actor) => Promise.resolve(org(actor) && actor.actorRole === 'ACT-SEC'),
      },
      {
        command: 'PostGoodsReceipt',
        version: 1,
        roles: ['ACT-WH'],
        canTarget: (ctx, request) =>
          Promise.resolve(
            org(ctx) && request.target.kind === 'goods-receipt' && validUuid(request.target.id),
          ),
        canDisclose: (ctx, request) =>
          Promise.resolve(
            org(ctx) && request.target.kind === 'goods-receipt' && validUuid(request.target.id),
          ),
      },
    ]),
    // Default stays fenced. Operator affirms original/reconciled primary, never an absent restored outcome.
    recoveryFence: {
      permitsAdmission: () => Promise.resolve(config.commandAdmissionReconciled === true),
    },
  };
  const command = (input: string | Uint8Array, context: ExecutionContext) =>
    executeCommand(input, context, ports);
  const finalWeighingCurrent = async (actor: ExecutionContext, salesRead = false) =>
    actor.installationId === config.installationId &&
    actor.authorityScopeId === config.installationId &&
    actor.temporary !== true &&
    (salesRead
      ? actor.actorRole === 'ACT-SALES' && validUuid(actor.customerScope)
      : actor.actorRole === 'ACT-WH' && actor.customerScope === undefined) &&
    (await identity.canExecuteBusiness(actor));
  function finalWeighingProjection(
    record: Awaited<ReturnType<PostgresFinalWeighingStore['get']>>,
    exposeIds = false,
  ) {
    if (!record) return undefined;
    const snapshot = record.snapshot;
    if (
      typeof snapshot.orderNumber !== 'string' ||
      !Array.isArray(snapshot.products) ||
      snapshot.products.length > 100
    )
      throw new Error('Invalid final weight snapshot');
    const products = (snapshot.products as unknown[]).map((value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('Invalid final weight product');
      const item = value as Record<string, unknown>;
      if (typeof item.itemId !== 'string' || typeof item.description !== 'string')
        throw new Error('Invalid final weight product');
      return {
        ...(exposeIds ? { itemId: item.itemId } : {}),
        description: item.description,
        ...(typeof item.orderedKg === 'string' ? { orderedKg: item.orderedKg } : {}),
        ...(typeof item.referenceKg === 'string' ? { referenceKg: item.referenceKg } : {}),
        ...(typeof item.measuredKg === 'string' ? { measuredKg: item.measuredKg } : {}),
        ...(typeof item.measuredDiscrepancyKg === 'string'
          ? { measuredDiscrepancyKg: item.measuredDiscrepancyKg }
          : {}),
        ...(typeof item.orderedMeasuredDiscrepancyKg === 'string'
          ? { orderedMeasuredDiscrepancyKg: item.orderedMeasuredDiscrepancyKg }
          : {}),
        ...(typeof item.evidenceReference === 'string'
          ? { evidenceReference: item.evidenceReference }
          : {}),
      };
    });
    return {
      ...(exposeIds ? { orderId: record.orderId } : {}),
      orderNumber: snapshot.orderNumber,
      products,
      ...(typeof snapshot.orderedKg === 'string' ? { orderedKg: snapshot.orderedKg } : {}),
      ...(typeof snapshot.referenceKg === 'string' ? { referenceKg: snapshot.referenceKg } : {}),
      ...(snapshot.referenceKind === 'PRODUCTION_OUTPUT' ||
      snapshot.referenceKind === 'PACKED_STOCK'
        ? { referenceKind: snapshot.referenceKind }
        : {}),
      status: 'WEIGHED' as const,
      measurement: {
        measuredKg: record.measuredKg,
        ...(typeof snapshot.discrepancyKg === 'string'
          ? { discrepancyKg: snapshot.discrepancyKg }
          : {}),
        ...(typeof snapshot.orderedDiscrepancyKg === 'string'
          ? { orderedDiscrepancyKg: snapshot.orderedDiscrepancyKg }
          : {}),
        ...(record.evidenceReference === undefined
          ? {}
          : { evidenceReference: record.evidenceReference }),
        recordedAt: record.recordedAt,
      },
    };
  }
  const finalWeighingCursors = new FinalWeighingCursors(
    config.browser?.secret ?? randomUUID(),
    config.browser?.origin ?? '',
  );
  const finalWeighingOrders = async (
    actor: ExecutionContext,
    cursor: string | undefined,
    sessionBinding: string,
  ) => {
    if (!(await finalWeighingCurrent(actor))) throw new IdentityError('forbidden');
    const binding = finalWeighingCursors.binding({
      purpose: 'final-weighing',
      installation: actor.installationId,
      authority: actor.authorityScopeId,
      subject: actor.principal.subject,
      role: actor.actorRole,
      session: sessionBinding,
    });
    let page;
    try {
      page = finalWeighingCursors.read(cursor, binding);
    } catch {
      throw new IdentityError('invalid');
    }
    const tx = await transactions.begin('read-snapshot');
    const orders = [];
    let nextCursor: string | undefined;
    try {
      const ctx = { actor, transaction: tx.context };
      const candidates = await finalWeighingReadiness.candidateIds(ctx, page.afterNumber);
      if (candidates.length > 50)
        nextCursor = finalWeighingCursors.next(candidates[49]!, page.issuedAt, binding);
      for (const number of candidates.slice(0, 50)) {
        const id = await finalWeighingSales.idByNumber(ctx, number);
        if (!id) continue;
        const saved = await finalWeighingStore.get(ctx, id);
        if (saved) {
          orders.push(finalWeighingProjection(saved));
          continue;
        }
        const ready = await finalWeighingReadiness.read(ctx, id);
        if (ready) {
          const orderedKg =
            ready.products.length > 0 &&
            ready.products.every(
              (product) =>
                typeof product.orderedKg === 'string' &&
                /^[1-9][0-9]{0,19}$/u.test(product.orderedKg),
            )
              ? ready.products
                  .reduce((total, product) => total + BigInt(product.orderedKg!), 0n)
                  .toString()
              : undefined;
          orders.push({
            orderNumber: ready.orderNumber,
            products: ready.products.map((product) => ({
              description: product.description,
              ...(product.orderedKg === undefined ? {} : { orderedKg: product.orderedKg }),
              ...(product.referenceKg === undefined ? {} : { referenceKg: product.referenceKg }),
            })),
            ...(orderedKg === undefined ? {} : { orderedKg }),
            ...(ready.referenceKg === undefined ? {} : { referenceKg: ready.referenceKg }),
            referenceKind: ready.referenceKind,
            readinessBinding: finalWeighingBinding(ready),
            status: 'READY' as const,
          });
        }
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
    if (!(await finalWeighingCurrent(actor))) throw new IdentityError('forbidden');
    return { orders, ...(nextCursor === undefined ? {} : { nextCursor }) };
  };
  const finalWeighingSalesRead = async (actor: ExecutionContext, id: string) => {
    if (!(await finalWeighingCurrent(actor, true))) throw new IdentityError('forbidden');
    const tx = await transactions.begin('read-snapshot');
    let result;
    try {
      result = finalWeighingProjection(
        await finalWeighingStore.get({ actor, transaction: tx.context }, id, actor.customerScope),
        true,
      );
      await tx.commit();
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
    if (!(await finalWeighingCurrent(actor, true))) throw new IdentityError('forbidden');
    return result;
  };
  const finalWeighingHandler = createFinalWeighingHandler({
    identity,
    command,
    resolveOrder: async (actor, number) => {
      if (!(await finalWeighingCurrent(actor))) throw new IdentityError('forbidden');
      const tx = await transactions.begin('read-snapshot');
      let id;
      try {
        id = await finalWeighingSales.idByNumber({ actor, transaction: tx.context }, number);
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      } finally {
        await tx.release();
      }
      if (!(await finalWeighingCurrent(actor))) throw new IdentityError('forbidden');
      return id;
    },
    orders: finalWeighingOrders,
    salesRead: finalWeighingSalesRead,
  });
  const inboundQuery = async (
    kind: InboundQueryName,
    input: Record<string, unknown>,
    actor: ExecutionContext,
  ) => {
    const tx = await transactions.begin();
    try {
      const data = await inbound.query(
        {
          actor,
          transaction: tx.context,
          request: {
            command: kind,
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'query', id: randomUUID() },
            payload: {},
            preconditions: {},
          },
        },
        kind,
        input,
      );
      await tx.commit();
      return data;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const receivingQuery = async (
    kind: ReceivingQueryName,
    input: Record<string, unknown>,
    actor: ExecutionContext,
  ) => {
    const readCurrent = () =>
      org(actor) &&
      ['ACT-WH', 'ACT-PROC'].includes(actor.actorRole) &&
      actor.installationId === config.installationId &&
      actor.authorityScopeId === config.installationId &&
      identity.isCurrent(actor);
    if (!(await readCurrent()))
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Receiving read access denied',
      });
    const tx = await transactions.begin('read-snapshot');
    let data;
    receivingReadAdmissions.set(tx.context, actor);
    try {
      data = await Promise.race([
        receiving.query(
          {
            actor,
            transaction: tx.context,
            request: {
              command: kind,
              contract_version: 1,
              idempotency_key: randomUUID(),
              target: { kind: 'query', id: randomUUID() },
              payload: {},
              preconditions: {},
            },
          },
          kind,
          input,
        ),
        tx.aborted,
      ]);
      await tx.commit();
    } catch (e) {
      await tx.rollback();
      throw e;
    } finally {
      receivingReadAdmissions.delete(tx.context);
      await tx.release();
    }
    if (!(await readCurrent()))
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Receiving read access denied',
      });
    return data;
  };
  const invoiceEvidenceQuery = async (id: string, actor: ExecutionContext) => {
    const tx = await transactions.begin();
    try {
      const data = await invoiceEvidence.get(
        {
          actor,
          transaction: tx.context,
          request: {
            command: 'GetIssuedInvoiceEvidence',
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'query', id },
            payload: {},
            preconditions: {},
          },
        },
        id,
      );
      await tx.commit();
      return data;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const purchaseQuery = async (
    kind: 'GetCompletedPurchase' | 'GetPurchaseProforma',
    id: string,
    actor: ExecutionContext,
  ) => {
    const tx = await transactions.begin();
    try {
      const data = await purchases.get(
        {
          actor,
          transaction: tx.context,
          request: {
            command: kind,
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'query', id },
            payload: {},
            preconditions: {},
          },
        },
        kind,
        id,
      );
      await tx.commit();
      return data;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const query = async (
    kind: 'GetGoodsReceipt' | 'GetInventoryUnit' | 'GetLot',
    id: string,
    actor: ExecutionContext,
  ) => {
    if (!validUuid(id) || !['GetGoodsReceipt', 'GetInventoryUnit', 'GetLot'].includes(kind))
      throw new BusinessRejection({ family: 'GUARD_INVARIANT', message: 'Invalid receipt query' });
    const tx = await transactions.begin();
    try {
      const context = {
        actor,
        transaction: tx.context,
        request: {
          command: kind,
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'query', id },
          payload: {},
          preconditions: {},
        },
      };
      if (!(await canRead(context)))
        throw new BusinessRejection({ family: 'GUARD_ACTOR', message: 'Stock read access denied' });
      const result =
        kind === 'GetGoodsReceipt'
          ? await receipts.get(context, id)
          : kind === 'GetInventoryUnit'
            ? await receiptInventory.details(context, id)
            : await receiptInventory.lot(context, id);
      await tx.commit();
      if (kind === 'GetGoodsReceipt' && result && 'binding' in result) {
        return Object.fromEntries(Object.entries(result).filter(([key]) => key !== 'binding'));
      }
      return result;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const salesQuery = async (
    kind: 'GetSalesOrder' | 'GetFulfillmentAssessment',
    id: string,
    actor: ExecutionContext,
  ) => {
    if (!validUuid(id) || !['GetSalesOrder', 'GetFulfillmentAssessment'].includes(kind))
      throw new BusinessRejection({ family: 'GUARD_INVARIANT', message: 'Invalid Sales query' });
    const tx = await transactions.begin();
    try {
      const ctx = {
        actor,
        transaction: tx.context,
        request: {
          command: kind,
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'query', id },
          payload: {},
          preconditions: {},
        },
      };
      if (!(await salesCurrent(ctx)))
        throw new BusinessRejection({ family: 'GUARD_ACTOR', message: 'Sales access denied' });
      const result =
        kind === 'GetSalesOrder'
          ? await sales.getOrder(ctx, id)
          : await sales.getAssessment(ctx, id);
      await tx.commit();
      return result
        ? Object.fromEntries(
            Object.entries(result).filter(([key]) => key !== 'binding' && key !== 'orderBinding'),
          )
        : undefined;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const reservationQuery = async (id: string, actor: ExecutionContext) => {
    if (!validUuid(id))
      throw new BusinessRejection({
        family: 'GUARD_INVARIANT',
        message: 'Invalid reservation query',
      });
    const tx = await transactions.begin();
    try {
      const ctx = {
        actor,
        transaction: tx.context,
        request: {
          command: 'GetReservation',
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'reservation', id },
          payload: {},
          preconditions: {},
        },
      };
      const result = await reservations.get(ctx, id);
      await tx.commit();
      return result
        ? Object.fromEntries(
            Object.entries(result).filter(([key]) => !['binding', 'orderBinding'].includes(key)),
          )
        : undefined;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const shippingQuery = async (
    kind: 'GetPackage' | 'GetShipment',
    id: string,
    actor: ExecutionContext,
  ) => {
    if (!validUuid(id) || !['GetPackage', 'GetShipment'].includes(kind))
      throw new BusinessRejection({ family: 'GUARD_INVARIANT', message: 'Invalid shipment query' });
    const tx = await transactions.begin();
    try {
      const ctx = {
        actor,
        transaction: tx.context,
        request: {
          command: kind,
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'query', id },
          payload: {},
          preconditions: {},
        },
      };
      if (!(await shipCurrent(ctx)))
        throw new BusinessRejection({ family: 'GUARD_ACTOR', message: 'Shipping access denied' });
      const result =
        kind === 'GetPackage'
          ? await shipping.getPackage(ctx, id)
          : await shipping.getShipment(ctx, id);
      await tx.commit();
      return result
        ? Object.fromEntries(
            Object.entries(result).filter(([key]) => !['binding', 'orderBinding'].includes(key)),
          )
        : undefined;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const productionQuery = async (
    kind: 'GetProductionOrder' | 'GetOperation' | 'GetAllocation',
    id: string,
    actor: ExecutionContext,
  ) => {
    const tx = await transactions.begin();
    try {
      const ctx = {
        actor,
        transaction: tx.context,
        request: {
          command: kind,
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'query', id },
          payload: {},
          preconditions: {},
        },
      };
      const data = await production.query(ctx, kind, id);
      await tx.commit();
      return data;
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
  };
  const genealogyReads = new PostgresTransactions(pool, {
    deadlineMs: 8000,
    statementTimeoutMs: 4000,
    lockTimeoutMs: 1000,
  });
  const genealogy = new GenealogyProjection({
    inventory: {
      unit: (ctx, id) => inventoryStore.traceUnit(ctx, id),
      origins: async (ctx, kind, id) => [
        ...(kind === 'RECEIVING_UNIT'
          ? []
          : await new PostgresInventoryReceiptStore().traceSources(ctx, kind, id)),
        ...(kind === 'RECEIPT' ? [] : await receivingOriginStore.traceSources(ctx, kind, id)),
      ],
    },
    conversions: { facts: (ctx, id) => inventoryStore.traceConversions(ctx, id) },
    production: { facts: (ctx, kind, id) => productionStore.traceSources(ctx, kind, id) },
    shipping: { sources: (ctx, kind, id) => shippingStore.traceSources(ctx, kind, id) },
  });
  const traceCurrent = (actor: ExecutionContext) =>
    actor.temporary !== true &&
    ['ACT-WH', 'ACT-SALES', 'ACT-SEC'].includes(actor.actorRole) &&
    validUuid(actor.customerScope) &&
    identity.isCurrent(actor);
  const genealogyQuery = async (
    direction: 'TraceForward' | 'TraceBackward',
    root: GenealogyReference,
    actor: ExecutionContext,
  ) => {
    if (!(await traceCurrent(actor)))
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Current scoped trace permission required',
      });
    const tx = await genealogyReads.begin('read-snapshot');
    let result;
    try {
      result = await Promise.race([
        genealogy.trace(
          { actor, transaction: tx.context, customerId: actor.customerScope! },
          direction,
          root,
        ),
        tx.aborted,
      ]);
      await tx.commit();
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await tx.release();
    }
    // Fresh grant/session read only AFTER releasing the snapshot: revocation cannot hide in RR,
    // and even a one-connection pool does not wait on a connection this request owns.
    if (!(await traceCurrent(actor)))
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Current scoped trace permission required',
      });
    return result;
  };
  const inventoryReadAdmissions = new WeakMap<TransactionContext, ExecutionContext>();
  const inventoryReads = new PostgresTransactions(pool, {
    deadlineMs: 8000,
    acquireTimeoutMs: 5000,
    statementTimeoutMs: 4000,
    lockTimeoutMs: 1000,
  });
  const inventoryDiscovery = new InventoryDiscoveryService(
    new PostgresInventoryDiscoveryStore(),
    new InventoryReadCursors(config.browser?.secret ?? randomUUID(), config.browser?.origin ?? ''),
    (ctx) =>
      inventoryReadAdmissions.get(ctx.transaction) === ctx.actor &&
      ctx.actor.actorRole === 'ACT-WH' &&
      org(ctx.actor) &&
      ctx.actor.installationId === config.installationId &&
      ctx.actor.authorityScopeId === config.installationId,
  );
  const inventoryDiscoveryQuery = async (
    kind: InventoryReadQuery,
    input: unknown,
    actor: ExecutionContext,
    binding: InventoryReadBinding,
    signal?: AbortSignal,
  ) => {
    const controller = new AbortController();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const timer = setTimeout(() => controller.abort(), 8000);
    timer.unref();
    const readCurrent = () =>
      actor.actorRole === 'ACT-WH' &&
      org(actor) &&
      actor.installationId === config.installationId &&
      actor.authorityScopeId === config.installationId &&
      identity.isCurrent(actor);
    const authorize = async () => {
      combined.throwIfAborted();
      if (!(await readCurrent())) throw new InventoryReadError(403, 'forbidden');
      combined.throwIfAborted();
    };
    const work = async () => {
      await authorize();
      const tx = await inventoryReads.begin('read-snapshot', combined);
      let result, failure: unknown, observedAt: string | undefined;
      inventoryReadAdmissions.set(tx.context, actor);
      try {
        // Establish RR's observation before reading data, then use the same host
        // UTC clock for both metadata fields (PG and Windows clocks can differ).
        await tx.decisionTime();
        observedAt = new Date().toISOString();
        result = await Promise.race([
          inventoryDiscovery.query({ actor, transaction: tx.context }, kind, input, binding),
          tx.aborted,
        ]);
        await tx.commit();
      } catch (error) {
        failure = error;
        await tx.rollback();
      } finally {
        inventoryReadAdmissions.delete(tx.context);
        await tx.release();
      }
      // Fresh authority is deliberately outside RR and after connection release, including errors.
      await authorize();
      if (failure !== undefined) {
        if (failure instanceof Error) throw failure;
        throw new InventoryReadError(503, 'unavailable');
      }
      if (result === undefined || observedAt === undefined)
        throw new InventoryReadError(503, 'unavailable');
      const data = {
        ...result,
        freshness: {
          observedAt,
          respondedAt: new Date(Math.max(Date.now(), Date.parse(observedAt))).toISOString(),
          consistency: 'PAGE_SNAPSHOT',
          quantityBasis: 'LEDGER_VERIFIED_BALANCE',
        },
      };
      if (Buffer.byteLength(JSON.stringify({ data })) > 131072)
        throw new InventoryReadError(422, 'query-limit');
      return data;
    };
    let onAbort: () => void = () => undefined;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(new InventoryReadError(503, 'unavailable'));
      combined.addEventListener('abort', onAbort, { once: true });
      if (combined.aborted) onAbort();
    });
    try {
      return await Promise.race([work(), aborted]);
    } finally {
      clearTimeout(timer);
      combined.removeEventListener('abort', onAbort);
    }
  };
  const salesReadAdmissions = new WeakMap<TransactionContext, ExecutionContext>();
  const salesReadTransactions = new PostgresTransactions(pool, {
    deadlineMs: 8000,
    acquireTimeoutMs: 5000,
    statementTimeoutMs: 4000,
    lockTimeoutMs: 1000,
  });
  const inventorySalesDiscovery: InventorySalesDiscoveryService =
    new InventorySalesDiscoveryService(
      new PostgresInventoryDiscoveryStore(),
      {
        canRead: (ctx) => Promise.resolve(salesBrowserReads.stockReadAllowed(ctx)),
        canReadMake: (ctx) => sales.makeCandidateReadAllowed(ctx),
      },
      config.browser?.receivingLocation,
    );
  const salesProgress = new ProductionSalesProgressReads(
    new PostgresProductionReadStore(),
    (ctx) =>
      salesReadAdmissions.get(ctx.transaction) === ctx.actor &&
      ctx.actor.actorRole === 'ACT-SALES' &&
      validUuid(ctx.actor.customerScope),
  );
  const salesBrowserReads: SalesBrowserReads = new SalesBrowserReads(
    salesStore,
    {
      discover: (ctx, input) => inventorySalesDiscovery.discover(ctx, input),
      discoverMaterials: (ctx, input) => inventorySalesDiscovery.discoverMaterials(ctx, input),
      recommendationMaterials: (ctx, refs) => sales.registrationMaterialsRead(ctx, refs),
    },
    (ctx) =>
      salesReadAdmissions.get(ctx.transaction) === ctx.actor &&
      ctx.actor.actorRole === 'ACT-SALES' &&
      validUuid(ctx.actor.customerScope),
    { orders: (ctx, ids) => salesProgress.query(ctx, ids) },
  );
  const salesCursors = new SalesReadCursors(
    config.browser?.secret ?? randomUUID(),
    config.browser?.origin ?? '',
  );
  const salesBrowserQuery = async (
    kind: SalesReadKind,
    raw: unknown,
    principal: SalesBrowserPrincipal,
    customerId: string | undefined,
    signal: AbortSignal,
  ) => {
    const input = parseSalesRead(kind, raw);
    const binding = salesCursors.binding({
      principal,
      actorRole: 'ACT-SALES',
      customerId: customerId ?? '',
      kind,
      input: { ...input, cursor: null },
      policy: 1,
    });
    const cursor = salesCursors.read(input.cursor, binding);
    const customerIds = customerId ? [customerId] : [];
    await identity.authorizeSalesReader(principal, customerIds, undefined, signal);
    const actor = customerId
      ? await identity.salesContext(principal, customerId, signal)
      : undefined;
    const tx = await salesReadTransactions.begin('read-snapshot', signal);
    let result: unknown, failure: unknown, snapshotAt: string | undefined;
    try {
      snapshotAt = (await tx.decisionTime()).toISOString();
      await identity.authorizeSalesReader(principal, customerIds, tx.context);
      if (kind === 'customers/query') {
        result = await Promise.race([
          salesStore.customers(
            principal,
            tx.context,
            cursor.afterId,
            input.limit + 1,
            input.filters.customerSearch,
          ),
          tx.aborted,
        ]);
        customerIds.push(...(result as { customerId: string }[]).map((row) => row.customerId));
      } else {
        if (!actor) throw new SalesReadError(400, 'invalid');
        salesReadAdmissions.set(tx.context, actor);
        const ctx: SalesContext = {
          actor,
          transaction: tx.context,
          request: {
            command: kind,
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'query', id: input.orderId ?? input.assessmentId ?? randomUUID() },
            payload: {},
            preconditions: {},
          },
        };
        result = await Promise.race([
          salesBrowserReads.query(ctx, kind, input, cursor.afterId),
          tx.aborted,
        ]);
      }
      await tx.commit();
    } catch (error) {
      failure = error;
      try {
        await tx.rollback();
      } catch {
        /* failed snapshot remains nondisclosing */
      }
    } finally {
      salesReadAdmissions.delete(tx.context);
      await tx.release();
    }
    // Outside RR and after releasing the connection: each returned/lookahead roster
    // membership must STILL be granted; another remaining grant is insufficient.
    signal.throwIfAborted();
    await identity.authorizeSalesReader(principal, customerIds, undefined, signal);
    signal.throwIfAborted();
    if (failure !== undefined) {
      if (failure instanceof Error) throw failure;
      throw new SalesReadError(503, 'unavailable');
    }
    if (result === undefined || snapshotAt === undefined)
      throw new SalesReadError(503, 'unavailable');
    let data: unknown = result;
    if (Array.isArray(result)) {
      if (result.length > input.limit + 1) throw new SalesReadError(503, 'unavailable');
      const items = result.slice(0, input.limit) as Record<string, unknown>[];
      const last = items.at(-1);
      const lastId =
        last?.[
          kind === 'customers/query'
            ? 'customerId'
            : kind === 'orders/query'
              ? 'orderId'
              : kind === 'assessments/query'
                ? 'assessmentId'
                : 'unitId'
        ];
      data = {
        items,
        ...(result.length > input.limit && typeof lastId === 'string'
          ? { nextCursor: salesCursors.next(lastId, cursor.issuedAt, binding) }
          : {}),
      };
    }
    const response = {
      data,
      observation: {
        snapshotAt,
        respondedAt: new Date(Math.max(Date.now(), Date.parse(snapshotAt))).toISOString(),
        consistency: 'PAGE_SNAPSHOT',
      },
    };
    if (Buffer.byteLength(JSON.stringify(response)) > 131072)
      throw new SalesReadError(503, 'unavailable');
    return response;
  };
  const reservationReadTransactions = new PostgresTransactions(pool, {
    deadlineMs: 8000,
    acquireTimeoutMs: 5000,
    statementTimeoutMs: 4000,
    lockTimeoutMs: 1000,
  });
  const reservationStockStore = new PostgresInventoryDiscoveryStore();
  const reservationBrowserReads = new ReservationBrowserReads(
    new PostgresReservationReadStore(),
    (ctx, id) =>
      sales.reservationReadDemand(
        {
          ...ctx,
          request: {
            command: 'reservation-read:' + currentReservationReadKind.get(ctx.transaction),
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'query', id },
            payload: {},
            preconditions: {},
          },
        },
        id,
      ),
    {
      candidates: (ctx, ids) => reservationStockStore.reservationCandidates(ctx, ids),
      ledger: (ctx, ids) => reservationStockStore.ledger(ctx, ids),
      links: (ctx, ids) => reservationStockStore.links(ctx, ids),
    },
    (ctx) => reservationReadAdmissions.get(ctx.transaction) === ctx.actor,
  );
  const currentReservationReadKind = new WeakMap<TransactionContext, ReservationReadKind>();
  const reservationCursors = new ReservationReadCursors(
    config.browser?.secret ?? randomUUID(),
    config.browser?.origin ?? '',
  );
  const reservationBrowserQuery = async (
    kind: ReservationReadKind,
    raw: unknown,
    principal: SalesBrowserPrincipal,
    customerId: string | undefined,
    signal: AbortSignal,
  ) => {
    if (!customerId || !validUuid(customerId)) throw new ReservationReadError(400, 'invalid');
    const input = parseReservationRead(kind, raw);
    const binding = reservationCursors.binding({
      principal,
      actorRole: 'ACT-SALES',
      customerId,
      kind,
      input: { ...input, cursor: null },
      policy: 1,
    });
    const cursor = reservationCursors.read(input.cursor, binding);
    await identity.authorizeSalesReader(principal, [customerId], undefined, signal);
    const actor = await identity.salesContext(principal, customerId, signal);
    const tx = await reservationReadTransactions.begin('read-snapshot', signal);
    let result: unknown, failure: unknown, observedAt: string | undefined;
    try {
      observedAt = (await tx.decisionTime()).toISOString();
      await identity.authorizeSalesReader(principal, [customerId], tx.context);
      reservationReadAdmissions.set(tx.context, actor);
      currentReservationReadKind.set(tx.context, kind);
      result = await Promise.race([
        reservationBrowserReads.query(
          { actor, transaction: tx.context },
          kind,
          input,
          cursor.afterId,
        ),
        tx.aborted,
      ]);
      await tx.commit();
    } catch (error) {
      failure = error;
      try {
        await tx.rollback();
      } catch {
        /* no partial disclosure */
      }
    } finally {
      reservationReadAdmissions.delete(tx.context);
      currentReservationReadKind.delete(tx.context);
      await tx.release();
    }
    signal.throwIfAborted();
    await identity.authorizeSalesReader(principal, [customerId], undefined, signal);
    signal.throwIfAborted();
    if (failure !== undefined) {
      if (failure instanceof Error) throw failure;
      throw new ReservationReadError(503, 'unavailable');
    }
    if (result === undefined || !observedAt) throw new ReservationReadError(503, 'unavailable');
    const observation = {
      observedAt,
      respondedAt: new Date(Math.max(Date.now(), Date.parse(observedAt))).toISOString(),
    };
    let response: unknown;
    if (kind === 'query') {
      if (!Array.isArray(result) || result.length > input.limit + 1)
        throw new ReservationReadError(503, 'unavailable');
      const items = result.slice(0, input.limit) as { reservationId: string }[];
      response = {
        items,
        ...(result.length > input.limit
          ? {
              nextCursor: reservationCursors.next(
                items.at(-1)!.reservationId,
                cursor.issuedAt,
                binding,
              ),
            }
          : {}),
        ...observation,
      };
    } else
      response =
        kind === 'stock/query'
          ? { items: result, ...observation }
          : { data: result, ...observation };
    if (Buffer.byteLength(JSON.stringify(response)) > 131072)
      throw new ReservationReadError(503, 'unavailable');
    return response;
  };
  const shippingReadTransactions = new PostgresTransactions(pool, {
    deadlineMs: 8000,
    acquireTimeoutMs: 5000,
    statementTimeoutMs: 4000,
    lockTimeoutMs: 1000,
  });
  const shippingReadContext = (ctx: ShippingReadContext, id: string): SalesContext => ({
    ...ctx,
    request: {
      command: 'shipping-read:query',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'query', id },
      payload: {},
      preconditions: {},
    },
  });
  const shippingInventoryReads = new InventoryShippingReads(
    new PostgresInventoryShippingReadStore(),
    (ctx) => shippingReadAdmissions.get(ctx.transaction) === ctx.actor,
  );
  const shippingBrowserReads = new ShippingBrowserReads(
    new PostgresShippingReadStore(),
    {
      demand: async (ctx, id) =>
        (await sales.shippingRead(shippingReadContext(ctx, id), 'order', id)) as
          ShippingReadDemand | undefined,
      reservations: (ctx, id, after, take) =>
        shippingInventoryReads.reservations(ctx, id, after, take),
      verifyDispatch: (ctx, orderId, shipmentId, entries) =>
        shippingInventoryReads.verifyDispatch(ctx, orderId, shipmentId, entries),
    },
    (ctx) => shippingReadAdmissions.get(ctx.transaction) === ctx.actor,
  );
  const shippingCursors = new ShippingReadCursors(
    config.browser?.secret ?? randomUUID(),
    config.browser?.origin ?? '',
  );
  const shippingBrowserQuery = async (
    kind: ShippingReadKind,
    raw: unknown,
    principal: ShippingBrowserPrincipal,
    customerId: string | undefined,
    signal: AbortSignal,
  ) => {
    const input = parseShippingRead(kind, raw),
      roster = kind === 'customers/query';
    if (!roster && !validUuid(customerId)) throw new ShippingReadError(400, 'invalid');
    if (roster && customerId !== undefined) throw new ShippingReadError(400, 'invalid');
    const binding = shippingCursors.binding({
      principal,
      actorRole: 'ACT-SHIP',
      customerId: customerId ?? null,
      kind,
      input: { ...input, cursor: null },
      policy: 1,
    });
    const cursor = shippingCursors.read(input.cursor, binding);
    let freshCustomers: string[] = customerId ? [customerId] : [];
    await identity.authorizeShippingReader(principal, freshCustomers, undefined, signal);
    const selectedActor = customerId
      ? await identity.shippingContext(principal, customerId, signal)
      : undefined;
    const tx = await shippingReadTransactions.begin('read-snapshot', signal);
    let result: unknown, failure: unknown, observedAt: string | undefined;
    try {
      observedAt = (await tx.decisionTime()).toISOString();
      await identity.authorizeShippingReader(principal, freshCustomers, tx.context);
      if (roster) {
        const candidates = await identity.shippingCustomers(
          principal,
          cursor.afterId,
          input.limit + 1,
          input.filters.customerId,
          tx.context,
        );
        freshCustomers = candidates.map((r) => r.customerId);
        const rows = [];
        for (const r of candidates) {
          const actor = await identity.shippingContext(principal, r.customerId, signal, tx.context);
          shippingReadAdmissions.set(tx.context, actor);
          rows.push(
            await sales.shippingRead(
              shippingReadContext({ actor, transaction: tx.context }, r.customerId),
              'customer',
              r.customerId,
            ),
          );
        }
        result = rows;
      } else {
        const actor = selectedActor!;
        shippingReadAdmissions.set(tx.context, actor);
        const ctx = { actor, transaction: tx.context };
        result = await Promise.race([
          kind === 'orders/query'
            ? sales.shippingRead(
                shippingReadContext(ctx, customerId!),
                'orders',
                input.filters.orderId,
                cursor.afterId,
                input.limit + 1,
              )
            : shippingBrowserReads.query(ctx, kind, input, cursor.afterId),
          tx.aborted,
        ]);
      }
      await tx.commit();
    } catch (error) {
      failure = error;
      try {
        await tx.rollback();
      } catch {
        /* fail closed */
      }
    } finally {
      shippingReadAdmissions.delete(tx.context);
      await tx.release();
    }
    signal.throwIfAborted();
    await identity.authorizeShippingReader(principal, freshCustomers, undefined, signal);
    signal.throwIfAborted();
    if (failure !== undefined) {
      if (failure instanceof IdentityError || failure instanceof ShippingReadError) throw failure;
      throw new ShippingReadError(503, 'unavailable');
    }
    if (result === undefined || !observedAt) throw new ShippingReadError(503, 'unavailable');
    const observation = {
      observedAt,
      respondedAt: new Date(Math.max(Date.now(), Date.parse(observedAt))).toISOString(),
    };
    let response: unknown;
    const paged = kind.endsWith('/query') || kind === 'order-context';
    if (paged) {
      const context = kind === 'order-context' ? (result as Record<string, unknown>) : undefined;
      const rows = context ? context.reservations : result;
      if (!Array.isArray(rows) || rows.length > input.limit + 1)
        throw new ShippingReadError(503, 'unavailable');
      const items = rows.slice(0, input.limit) as Record<string, unknown>[];
      const key =
        kind === 'customers/query'
          ? 'customerId'
          : kind === 'orders/query'
            ? 'orderId'
            : kind === 'order-context'
              ? 'reservationId'
              : kind === 'packages/query'
                ? 'packageId'
                : 'shipmentId';
      if (
        rows.some(
          (r) => !r || typeof r !== 'object' || !validUuid((r as Record<string, unknown>)[key]),
        )
      )
        throw new ShippingReadError(503, 'unavailable');
      const page = {
        ...(rows.length > input.limit
          ? {
              nextCursor: shippingCursors.next(
                items.at(-1)![key] as string,
                cursor.issuedAt,
                binding,
              ),
            }
          : {}),
        ...observation,
      };
      response = context
        ? { data: { ...context, reservations: items }, ...page }
        : { items, ...page };
    } else response = { data: result, ...observation };
    if (Buffer.byteLength(JSON.stringify(response)) > 131072)
      throw new ShippingReadError(503, 'unavailable');
    return response;
  };

  const planningReadTransactions = new PostgresTransactions(pool, {
    deadlineMs: 8000,
    acquireTimeoutMs: 5000,
    statementTimeoutMs: 4000,
    lockTimeoutMs: 1000,
  });
  const planningSalesContext = (ctx: ProductionReadContext, id: string): SalesContext => ({
    ...ctx,
    request: {
      command: 'planning-read:query',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'query', id },
      payload: {},
      preconditions: {},
    },
  });
  const planningInventory = new InventoryProductionDiscoveryService(
    new PostgresInventoryProductionDiscoveryStore(),
    (ctx, id) => planningBrowserReads.materialReadAllowed(ctx, id),
    config.browser?.receivingLocation,
  );
  const planningReadStore = new PostgresProductionReadStore();
  const planningBrowserReads: ProductionBrowserReads = new ProductionBrowserReads(
    planningReadStore,
    {
      demand: (ctx, id) => sales.planningRead(planningSalesContext(ctx, id), 'order', id),
      orderSummary: (ctx, id) => sales.planningRead(planningSalesContext(ctx, id), 'reference', id),
      demandList: (ctx, id, after, take, filters) =>
        sales.planningRead(
          planningSalesContext(ctx, id ?? ctx.actor.customerScope!),
          'orders',
          id,
          after,
          take,
          filters,
        ),
      salesReview: (ctx, orderId, reviewId, after, take) =>
        sales.planningReviewRead(
          planningSalesContext(ctx, orderId ?? ctx.actor.customerScope!),
          orderId,
          reviewId,
          after,
          take,
        ),
      materials: (ctx, id, unitId, after, take, filters) =>
        planningInventory.discover(ctx, id, unitId, after, take, filters),
      materialEvidence: (ctx, id, unitIds) => planningInventory.sourceEvidence(ctx, id, unitIds),
    },
    (ctx) => planningReadAdmissions.get(ctx.transaction) === ctx.actor,
  );
  const planningCursors = new ProductionReadCursors(
    config.browser?.secret ?? randomUUID(),
    config.browser?.origin ?? '',
  );
  const productionReadQuery = async (
    kind: ProductionReadKind,
    raw: unknown,
    principal: PlanningBrowserPrincipal,
    customerId: string | undefined,
    signal: AbortSignal,
  ) => {
    const input = parseProductionRead(kind, raw),
      roster = kind === 'customers/query',
      workQueue =
        (kind === 'demand/query' || kind === 'dispatches/query' || kind === 'stations/query') &&
        customerId === undefined;
    if ((roster && customerId !== undefined) || (!roster && !workQueue && !validUuid(customerId)))
      throw new ProductionReadError(400, 'invalid');
    const binding = planningCursors.binding({
      principal,
      actorRole: 'ACT-PLAN',
      customerId: customerId ?? null,
      kind,
      input: { ...input, cursor: null },
      policy: 1,
    });
    const cursor = planningCursors.read(
      input.cursor,
      binding,
      kind === 'stations/query' ? validStationIdentity : validUuid,
    );
    let freshCustomers = customerId ? [customerId] : [];
    await identity.authorizePlanningReader(principal, freshCustomers, undefined, signal);
    const actor = customerId
      ? await identity.planningContext(principal, customerId, signal)
      : undefined;
    const tx = await planningReadTransactions.begin('read-snapshot', signal);
    let result: unknown, failure: unknown, snapshotAt: string | undefined;
    try {
      snapshotAt = (await tx.decisionTime()).toISOString();
      await identity.authorizePlanningReader(principal, freshCustomers, tx.context);
      if (roster) {
        const candidates = await salesStore.customers(
          principal,
          tx.context,
          cursor.afterId,
          input.limit + 1,
          input.filters.customerSearch,
          'ACT-PLAN',
          input.filters.customerId,
        );
        freshCustomers = candidates.map((r) => r.customerId);
        result = candidates;
      } else if (kind === 'stations/query') {
        result = await planningReadStore.stationResponsibilities(
          principal,
          tx.context,
          cursor.afterId,
          input.limit + 1,
        );
      } else if (kind === 'dispatches/query') {
        const rows = await planningReadStore.pendingDispatches(
          principal,
          tx.context,
          cursor.afterId,
          input.limit + 1,
        );
        freshCustomers = [...new Set(rows.map((row) => row.customerId))];
        const dispatchRows = [];
        for (const { salesOrderId, ...row } of rows) {
          const member = await identity.planningContext(
            principal,
            row.customerId,
            signal,
            tx.context,
          );
          planningReadAdmissions.set(tx.context, member);
          const reference = (await sales.planningRead(
            planningSalesContext({ actor: member, transaction: tx.context }, salesOrderId),
            'reference',
            salesOrderId,
          )) as { customerId: string; orderId: string; orderNumber?: string } | undefined;
          if (
            !reference ||
            reference.customerId !== row.customerId ||
            reference.orderId !== salesOrderId
          )
            throw new ProductionReadError(503, 'unavailable');
          dispatchRows.push({
            ...row,
            ...(reference.orderNumber ? { orderNumber: reference.orderNumber } : {}),
          });
        }
        result = dispatchRows;
      } else if (workQueue) {
        const rows: Awaited<ReturnType<ProductionBrowserReads['demandSummaries']>> = [];
        const customers = new Set<string>();
        let after = cursor.afterId;
        do {
          const candidates = await salesStore.planningOrdersForPrincipal(
            principal,
            tx.context,
            input.filters.orderId,
            after,
            input.limit + 1,
            input.filters,
          );
          if (
            candidates.length > input.limit + 1 ||
            candidates.some((row) => !validUuid(row.customerId) || !row.validBinding)
          )
            throw new ProductionReadError(503, 'unavailable');
          const groups = new Map<string, typeof candidates>();
          for (const candidate of candidates) {
            const group = groups.get(candidate.customerId) ?? [];
            group.push(candidate);
            groups.set(candidate.customerId, group);
          }
          for (const [scope, group] of groups) {
            customers.add(scope);
            const member = await identity.planningContext(principal, scope, signal, tx.context);
            planningReadAdmissions.set(tx.context, member);
            rows.push(
              ...(await planningBrowserReads.incomingRows(
                { actor: member, transaction: tx.context },
                group,
                input.limit + 1,
                input.filters.history,
              )),
            );
          }
          if (candidates.length < input.limit + 1 || rows.length >= input.limit + 1) break;
          const last = candidates.at(-1)!.orderId;
          if (!validUuid(last) || (after !== undefined && last <= after))
            throw new ProductionReadError(503, 'unavailable');
          after = last;
        } while (true);
        freshCustomers = [...customers];
        result = rows
          .sort((a, b) => (a.orderId < b.orderId ? -1 : a.orderId > b.orderId ? 1 : 0))
          .slice(0, input.limit + 1);
      } else {
        planningReadAdmissions.set(tx.context, actor!);
        result = await Promise.race([
          planningBrowserReads.query(
            { actor: actor!, transaction: tx.context },
            kind,
            input,
            cursor.afterId,
          ),
          tx.aborted,
        ]);
      }
      await tx.commit();
    } catch (error) {
      failure = error;
      try {
        await tx.rollback();
      } catch {
        /* unavailable */
      }
    } finally {
      planningReadAdmissions.delete(tx.context);
      await tx.release();
    }
    // Reevaluate outside the released RR snapshot for success AND private errors.
    signal.throwIfAborted();
    await identity.authorizePlanningReader(principal, freshCustomers, undefined, signal);
    signal.throwIfAborted();
    if (failure !== undefined) {
      if (failure instanceof IdentityError || failure instanceof ProductionReadError) throw failure;
      throw new ProductionReadError(503, 'unavailable');
    }
    if (result === undefined || !snapshotAt) throw new ProductionReadError(503, 'unavailable');
    const page = (rows: unknown, key: string) => {
      if (!Array.isArray(rows) || rows.length > input.limit + 1)
        throw new ProductionReadError(503, 'unavailable');
      let previous = cursor.afterId ?? '';
      const records: Record<string, unknown>[] = [];
      for (const raw of rows as unknown[]) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
          throw new ProductionReadError(503, 'unavailable');
        const row = raw as Record<string, unknown>;
        const id = row[key];
        if (
          typeof id !== 'string' ||
          !(kind === 'stations/query' ? validStationIdentity(id) : validUuid(id)) ||
          id <= previous
        )
          throw new ProductionReadError(503, 'unavailable');
        previous = id;
        records.push(row);
      }
      const items = records.slice(0, input.limit);
      return {
        items,
        ...(rows.length > input.limit
          ? {
              nextCursor: planningCursors.next(
                items.at(-1)![key] as string,
                cursor.issuedAt,
                binding,
              ),
            }
          : {}),
      };
    };
    let data: unknown = result;
    if (kind.endsWith('/query'))
      data = page(
        result,
        roster
          ? 'customerId'
          : kind === 'stations/query'
            ? 'station'
            : kind === 'demand/query'
              ? 'orderId'
              : kind === 'materials/query'
                ? 'unitId'
                : kind === 'sales-reviews/query'
                  ? 'reviewId'
                  : 'id',
      );
    if (kind === 'orders/detail') {
      const detail = result as Record<string, unknown>,
        allocations = detail.allocations as { items: unknown };
      data = { ...detail, allocations: page(allocations.items, 'id') };
    }
    const response = {
      data,
      observation: {
        snapshotAt,
        respondedAt: new Date(Math.max(Date.now(), Date.parse(snapshotAt))).toISOString(),
        consistency: 'PAGE_SNAPSHOT',
      },
    };
    if (Buffer.byteLength(JSON.stringify(response)) > 131072)
      throw new ProductionReadError(503, 'unavailable');
    return response;
  };
  const productionBrowser = createProductionBrowserHandler({
    identity,
    command,
    query: productionReadQuery,
    fulfillmentPreview: async (salesOrderId, principal, customerId, signal) => {
      await identity.authorizePlanningReader(principal, [customerId], undefined, signal);
      const actor = await identity.planningContext(principal, customerId, signal);
      const tx = await planningReadTransactions.begin('write', signal);
      let result;
      let snapshotAt = '';
      try {
        snapshotAt = (await tx.decisionTime()).toISOString();
        const request: CommandRequest = {
          command: 'DeclareProductionFulfillment',
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'sales-order', id: salesOrderId },
          payload: {},
          preconditions: {},
        };
        result = await production.fulfillmentPreview(
          { actor, request, transaction: tx.context },
          salesOrderId,
        );
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      } finally {
        await tx.release();
      }
      await identity.authorizePlanningReader(principal, [customerId], undefined, signal);
      signal.throwIfAborted();
      return {
        data: result,
        observation: {
          snapshotAt,
          respondedAt: new Date(Math.max(Date.now(), Date.parse(snapshotAt))).toISOString(),
          consistency: 'READ_COMMITTED',
        },
      };
    },
  });

  const executionAdmissions = new WeakMap<TransactionContext, ExecutionContext>();
  const executionReferences = new WeakMap<
    TransactionContext,
    Map<string, Awaited<ReturnType<typeof sales.executionReference>>>
  >();
  const executionInventory = new InventoryExecutionReadService(
    new PostgresInventoryExecutionReadStore(),
    (ctx, id, ids) => executionReads.materialAuthorization(ctx, id, ids),
    (ctx, id) => executionReads.materialReadAllowed(ctx, id),
  );
  const executionActivity = new ProductionActivityService(
    new PostgresProductionActivityReadStore(),
    (ctx, id) => executionAdmissions.get(ctx.transaction) === ctx.actor && validUuid(id),
  );
  const executionReadStore = new PostgresProductionExecutionReadStore();
  const executionReads: ExecutionBrowserReads = new ExecutionBrowserReads(
    executionReadStore,
    {
      operatorStations: async (ctx) => {
        const permitted = await identity.operatorStations(ctx.actor, ctx.transaction);
        return (await executionReadStore.operationalStations(ctx)).filter((s) =>
          permitted.includes(s),
        );
      },
      reference: async (ctx, orderId, itemId) => {
        let cache = executionReferences.get(ctx.transaction);
        if (!cache) {
          cache = new Map();
          executionReferences.set(ctx.transaction, cache);
        }
        const key = ctx.actor.customerScope + ':' + orderId + ':' + itemId;
        if (!cache.has(key))
          cache.set(
            key,
            await sales.executionReference(
              {
                ...ctx,
                request: {
                  command: 'execution-read:reference',
                  contract_version: 1,
                  idempotency_key: randomUUID(),
                  target: { kind: 'sales-order', id: orderId },
                  payload: {},
                  preconditions: {},
                },
              },
              orderId,
              itemId,
            ),
          );
        return cache.get(key);
      },
      materials: async (ctx, id, after, take, authorizedIds) => {
        return executionInventory.discover(ctx, id, after, take, authorizedIds);
      },
      activity: (ctx, id, ids, after, take) =>
        executionActivity.activity(ctx, id, ids, after, take),
    },
    (ctx: ExecutionReadContext) => executionAdmissions.get(ctx.transaction) === ctx.actor,
  );
  // Namespace and selected current role are included in every signed cursor binding.
  const executionCursors = new ProductionReadCursors(
    config.browser?.secret ?? randomUUID(),
    config.browser?.origin ?? '',
  );
  const executionReadQuery = async (
    kind: ExecutionBrowserReadKind,
    raw: unknown,
    principal: ExecutionBrowserPrincipal,
    customerId: string | undefined,
    signal: AbortSignal,
  ) => {
    const roster = kind === 'customers/query';
    const currentStation = kind === 'current-station';
    const aggregateWork = (kind === 'work/query' || currentStation) && customerId === undefined;
    if (
      currentStation &&
      (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length)
    )
      throw new ProductionReadError(400, 'invalid');
    const input = currentStation
      ? { limit: 25, filters: {} }
      : roster
        ? parseProductionRead('customers/query', raw)
        : parseExecutionRead(kind, raw);
    if (
      (roster && customerId !== undefined) ||
      (!roster && !aggregateWork && !validUuid(customerId))
    )
      throw new ProductionReadError(400, 'invalid');
    const binding = executionCursors.binding({
      principal,
      actorRole: principal.actorRole,
      customerId: customerId ?? null,
      kind: 'execution:' + kind,
      input: { ...input, cursor: null },
      policy: 1,
    });
    const cursor = executionCursors.read(input.cursor, binding);
    let freshCustomers = customerId ? [customerId] : [];
    await identity.authorizeExecutionReader(principal, freshCustomers, undefined, signal);
    const actor = customerId
      ? await identity.executionContext(principal, customerId, signal)
      : undefined;
    const tx = await planningReadTransactions.begin('read-snapshot', signal);
    let result: unknown, failure: unknown, snapshotAt: string | undefined;
    try {
      snapshotAt = (await tx.decisionTime()).toISOString();
      await identity.authorizeExecutionReader(principal, freshCustomers, tx.context, signal);
      if (currentStation) {
        if (principal.actorRole !== 'ACT-OP') throw new ProductionReadError(404, 'not-found');
        result = (await executionReadStore.currentStation(principal, tx.context)) ?? {};
      } else if (roster) {
        result = await identity.executionCustomers(
          principal,
          cursor.afterId,
          input.limit + 1,
          'customerId' in input.filters ? input.filters.customerId : undefined,
          tx.context,
        );
        freshCustomers = (result as { customerId: string }[]).map((r) => r.customerId);
      } else if (aggregateWork) {
        const rows = await executionReadStore.workForPrincipal(
          tx.context,
          principal,
          input,
          cursor.afterId,
        );
        const projected: unknown[] = [];
        for (const row of rows) {
          const context = await identity.executionContext(
            principal,
            row.customerId,
            signal,
            tx.context,
          );
          const scoped = { actor: context, transaction: tx.context };
          executionAdmissions.set(tx.context, context);
          const allowed =
            principal.actorRole === 'ACT-OP'
              ? await executionReadStore.operationalStations(scoped)
              : undefined;
          projected.push(
            ...(await executionReads.projectWork(scoped, [row], input.limit, allowed)),
          );
        }
        result = projected;
        freshCustomers = [...new Set(rows.map((row) => row.customerId))];
      } else {
        executionAdmissions.set(tx.context, actor!);
        result = await Promise.race([
          executionReads.query(
            { actor: actor!, transaction: tx.context },
            kind,
            input,
            cursor.afterId,
          ),
          tx.aborted,
        ]);
      }
      await tx.commit();
    } catch (error) {
      failure = error;
      try {
        await tx.rollback();
      } catch {
        /* unavailable */
      }
    } finally {
      executionAdmissions.delete(tx.context);
      await tx.release();
    }
    signal.throwIfAborted();
    await identity.authorizeExecutionReader(principal, freshCustomers, undefined, signal);
    await identity.authorizeExecutionStations(
      principal,
      executionReads.stationsRead(tx.context),
      signal,
    );
    if (principal.actorRole === 'ACT-OP') {
      const fresh = await planningReadTransactions.begin('read-snapshot', signal);
      try {
        const assignment = await executionReadStore.currentStation(principal, fresh.context);
        const seen = executionReads.stationsRead(tx.context);
        if (
          seen.some((station) => station !== assignment?.station) ||
          (currentStation &&
            (result as { assignmentId?: string })?.assignmentId !== assignment?.assignmentId)
        )
          throw new ProductionReadError(404, 'not-found');
        await fresh.commit();
      } catch (error) {
        await fresh.rollback();
        throw error;
      } finally {
        await fresh.release();
      }
    }
    signal.throwIfAborted();
    if (failure !== undefined) {
      if (failure instanceof IdentityError || failure instanceof ProductionReadError) throw failure;
      throw new ProductionReadError(503, 'unavailable');
    }
    if (result === undefined || !snapshotAt) throw new ProductionReadError(503, 'unavailable');
    let data: unknown = result;
    if (kind.endsWith('/query')) {
      if (!Array.isArray(result) || result.length > input.limit + 1)
        throw new ProductionReadError(503, 'unavailable');
      const key = roster
        ? 'customerId'
        : kind === 'work/query'
          ? 'operationId'
          : kind === 'materials/query'
            ? 'unitId'
            : 'id';
      let previous = cursor.afterId ?? '';
      for (const row of result as Record<string, unknown>[]) {
        if (!row || !validUuid(row[key]) || row[key] <= previous)
          throw new ProductionReadError(503, 'unavailable');
        previous = row[key];
      }
      const items = result.slice(0, input.limit) as Record<string, unknown>[];
      data = {
        items,
        ...(result.length > input.limit
          ? {
              nextCursor: executionCursors.next(
                items.at(-1)![key] as string,
                cursor.issuedAt,
                binding,
              ),
            }
          : {}),
      };
    }
    const response = {
      data,
      observation: {
        snapshotAt,
        respondedAt: new Date(Math.max(Date.now(), Date.parse(snapshotAt))).toISOString(),
        consistency: 'PAGE_SNAPSHOT',
      },
    };
    if (Buffer.byteLength(JSON.stringify(response)) > 131072)
      throw new ProductionReadError(503, 'unavailable');
    return response;
  };
  const executionBrowser = createProductionExecutionBrowserHandler({
    identity,
    command,
    query: executionReadQuery,
  });

  const identityHandler = createIdentityHandler(identity);
  const administrationReads = new PostgresAdministrationReads({
    'purchase-evidence': readAdministrationCompletedPurchases,
    proformas: readAdministrationProformas,
    packages: readAdministrationPackages,
    purchasing: readAdministrationPurchasing,
    catalogues: readAdministrationCatalogues,
    customers: readAdministrationCustomers,
    sales: readAdministrationSales,
    inventory: readAdministrationInventory,
    traceability: readAdministrationTraceability,
    production: readAdministrationProduction,
    stations: readAdministrationStations,
    execution: readAdministrationExecution,
    residuals: readAdministrationResiduals,
    weighing: readAdministrationWeighing,
    shipping: readAdministrationShipping,
    invoices: readAdministrationInvoices,
  });
  const administrationTransactions = new PostgresTransactions(pool, {
    deadlineMs: 6500,
    acquireTimeoutMs: 3000,
    statementTimeoutMs: 3500,
    lockTimeoutMs: 500,
  });
  const administrationHandler = createAdministrationHandler({
    identity,
    command,
    trace: async (actor, input, signal) => {
      const tx = await administrationTransactions.begin('read-snapshot', signal);
      try {
        const observedAt = (await tx.decisionTime()).toISOString();
        const data = await Promise.race([
          genealogy.trace(
            { actor, transaction: tx.context, customerId: input.customerId },
            input.direction,
            input.root,
          ),
          tx.aborted,
        ]);
        await tx.commit();
        return data === undefined
          ? undefined
          : {
              data,
              readOnly: true,
              observation: { observedAt, consistency: 'PAGE_SNAPSHOT' },
            };
      } catch (error) {
        await tx.rollback();
        throw error;
      } finally {
        await tx.release();
      }
    },
    query: async (actor, input, signal) => {
      const tx = await administrationTransactions.begin('read-snapshot', signal);
      try {
        const observedAt = (await tx.decisionTime()).toISOString();
        const data = await Promise.race([
          input.module === 'demand'
            ? salesStore
                .planningOrdersForAdministrator(
                  actor.installationId,
                  actor.authorityScopeId,
                  tx.context,
                  input.afterId,
                  input.limit + 1,
                  { ...(input.search ? { search: input.search } : {}) },
                )
                .then((rows) => {
                  const items = rows.slice(0, input.limit).map((row) => ({
                    id: row.orderId,
                    reference: row.orderNumber,
                    customer: row.customerName,
                    state: row.state,
                    productionAuthorized: row.productionAuthorized
                      ? 'مجاز برای تولید'
                      : 'نیازمند بررسی',
                    items: String(row.items.length),
                  }));
                  return {
                    module: 'demand',
                    title: 'تقاضای تولید و بررسی تأمین',
                    columns: [
                      { key: 'id', label: 'شناسه' },
                      { key: 'reference', label: 'شماره سفارش' },
                      { key: 'customer', label: 'مشتری' },
                      { key: 'state', label: 'وضعیت سفارش' },
                      { key: 'productionAuthorized', label: 'وضعیت تأمین' },
                      { key: 'items', label: 'تعداد اقلام' },
                    ],
                    items,
                    ...(rows.length > input.limit ? { nextAfterId: items.at(-1)!.id } : {}),
                  };
                })
            : administrationReads.query(actor, tx.context, input),
          tx.aborted,
        ]);
        await tx.commit();
        return {
          data,
          readOnly: true,
          observation: {
            observedAt,
            respondedAt: new Date(Math.max(Date.now(), Date.parse(observedAt))).toISOString(),
            consistency: 'PAGE_SNAPSHOT',
          },
        };
      } catch (error) {
        await tx.rollback();
        throw error;
      } finally {
        await tx.release();
      }
    },
    status: async () => {
      let status = 'ready';
      try {
        await pingDatabase(pool);
      } catch {
        status = 'unavailable';
      }
      return {
        application: { status, version: '0.1.0' },
        backup: {
          status: 'unavailable',
          message:
            'سرویس ایمن پشتیبان‌گیری متصل نیست. وضعیت، زمان‌بندی و بازیابی باید توسط مسئول مجاز تأیید شود.',
        },
        observedAt: new Date().toISOString(),
      };
    },
  });
  const purchaseHandler = createPurchaseHandler({ identity, command, query: purchaseQuery });
  const invoiceHandler = createInvoiceEvidenceHandler({
    identity,
    command,
    query: invoiceEvidenceQuery,
  });
  const inboundHandler = createInboundHandler({ identity, command, query: inboundQuery });
  const receivingHandler = createReceivingHandler({
    identity,
    command,
    query: receivingQuery,
    list: async (input, actor) => {
      if (
        Object.keys(input).some((k) => !['afterId', 'search'].includes(k)) ||
        (input.afterId !== undefined && !validUuid(input.afterId)) ||
        (input.search !== undefined &&
          (typeof input.search !== 'string' || input.search.length > 100))
      )
        throw new IdentityError('invalid');
      const authorized = () =>
        actor.actorRole === 'ACT-PROC' &&
        org(actor) &&
        actor.installationId === config.installationId &&
        actor.authorityScopeId === config.installationId &&
        identity.isCurrent(actor);
      if (!(await authorized())) throw new IdentityError('forbidden');
      const tx = await transactions.begin('read-snapshot');
      let data;
      try {
        data = await listProcurementOrders(
          tx.context,
          actor.installationId,
          actor.authorityScopeId,
          input.afterId,
          input.search?.trim() ?? '',
        );
        await tx.commit();
      } catch (e) {
        await tx.rollback();
        throw e;
      } finally {
        await tx.release();
      }
      if (!(await authorized())) throw new IdentityError('forbidden');
      return data;
    },
  });
  const conversionHandler = createInternalConversionHandler({
    identity,
    command,
    query: internalConversionQuery,
  });
  const legacyProductionHandler = createProductionHandler({
    identity,
    command,
    query: productionQuery,
  });
  const server = createHttpHost({
    ...(config.browser
      ? {
          browser: createBrowserHandler(
            { ...config.browser, installationId: config.installationId },
            {
              identity: identityHandler,
              conversions: conversionHandler,
              administration: administrationHandler,
              purchaseEvidence: purchaseHandler,
              invoiceEvidence: invoiceHandler,
              inbound: inboundHandler,
              receiving: receivingHandler,
              inventory: createInventoryReadHandler({ identity, query: inventoryDiscoveryQuery }),
              finalWeighing: finalWeighingHandler,
              sales: createSalesBrowserHandler({ identity, command, query: salesBrowserQuery }),
              shipping: createShippingBrowserHandler({
                identity,
                command,
                query: shippingBrowserQuery,
              }),
              production: productionBrowser,
              execution: executionBrowser,
              genealogy: createGenealogyBrowserHandler({ identity, query: genealogyQuery }),
              reservations: createReservationBrowserHandler({
                identity,
                command,
                query: reservationBrowserQuery,
              }),
            },
          ),
        }
      : {}),
    ping: () => pingDatabase(pool),
    identity: identityHandler,
    production: async (req, res) => {
      if (req.url?.startsWith('/production/conversions')) return conversionHandler(req, res);
      return legacyProductionHandler(req, res);
    },
    genealogy: createGenealogyHandler({ identity, query: genealogyQuery }),
    receipt: createReceiptHandler({ identity, command, query }),
    purchase: purchaseHandler,
    receiving: receivingHandler,
    inbound: inboundHandler,
    invoiceEvidence: invoiceHandler,
    sales: createSalesHandler({ identity, command, query: salesQuery }),
    shipping: createShippingHandler({ identity, command, query: shippingQuery }),
    reservation: createReservationHandler({ identity, command, query: reservationQuery }),
  });
  return {
    server,
    internalConversions,
    internalConversionQuery,
    registry: ports.registry,
    production,
    productionQuery,
    productionReadQuery,
    executionReadQuery,
    executionBrowser,
    productionBrowser,
    genealogyQuery,
    identity,
    inventory,
    inventoryDiscoveryQuery,
    receipts,
    purchases,
    inbound,
    inboundQuery,
    receiving,
    receivingQuery,
    invoiceEvidence,
    invoiceEvidenceQuery,
    purchaseQuery,
    sales,
    salesQuery,
    salesBrowserQuery,
    shipping,
    shippingQuery,
    shippingBrowserQuery,
    reservations,
    reservationQuery,
    reservationBrowserQuery,
    command,
    query,
    async start() {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, () => {
          server.off('error', reject);
          resolve();
        });
      });
      log('info', 'host.started');
    },
    async stop() {
      await closeHttpHost(server);
      await pool.end();
      log('info', 'host.stopped');
    },
  };
}
