import type {
  CommandRequest,
  ExecutionContext,
  TransactionContext,
  JsonObject,
} from '@navard/shared-kernel';
import { validUuid } from '@navard/shared-kernel';
export const stations = [
  'HEAVY_ROLL_OPENER',
  'LIGHT_ROLL_HOT',
  'LIGHT_ROLL_COLD_GALVANIZED',
  'GUILLOTINE_6M',
  'GUILLOTINE_3M',
  'GUILLOTINE_2M',
  'GUILLOTINE_1M',
  'ANGLE_SHEAR',
  'PUNCH',
  'PLASMA',
] as const;
/** Stable physical station identity. Operation types are represented by `stations`. */
export type Station = string;
export function validStationIdentity(value: unknown): value is string {
  return typeof value === 'string' && (validUuid(value) || stations.includes(value));
}
export interface ProductionContext {
  request: CommandRequest;
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface ProductionTraceContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
  customerId: string;
}
export interface ProductionTraceFact {
  id: string;
  kind:
    | 'CONSUMPTION'
    | 'OUTPUT'
    | 'RESIDUAL'
    | 'SCRAP'
    | 'FINALIZED'
    | 'ENTRY'
    | 'REFERRAL'
    | 'DECLARATION';
  data: JsonObject;
  operationId: string;
  productionOrderId: string;
  salesOrderId: string;
  occurredAt: string;
}
export interface ProductionTraceSourcePort {
  traceSources(
    context: ProductionTraceContext,
    kind: 'UNIT' | 'FACT' | 'OPERATION' | 'ORDER' | 'BATCH' | 'SALES_ORDER',
    id: string,
  ): Promise<readonly ProductionTraceFact[]>;
}
export interface PlanningMaterialBasis {
  plannedInputKg: string;
  basis: string;
}
export interface ProductionOrder {
  id: string;
  salesOrderId: string;
  itemId: string;
  customerId: string;
  orderBinding: string;
  materialBasis?: PlanningMaterialBasis;
  state:
    | 'DRAFT'
    | 'PLANNED'
    | 'RELEASED'
    | 'IN_PROGRESS'
    | 'PARTIALLY_COMPLETED'
    | 'COMPLETED'
    | 'CLOSED';
  routeVersion: number;
  route: readonly { id: string; station: Station; branchId?: string }[];
  /** Independent split-demand paths. Missing metadata is the historical single route. */
  branches?: readonly { id: string; name: string; requestedPieces: string }[];
}
export function routePredecessor(order: Pick<ProductionOrder, 'route'>, operationId: string) {
  const index = order.route.findIndex((row) => row.id === operationId);
  if (index < 0) return undefined;
  const branch = order.route[index]!.branchId;
  return order.route
    .slice(0, index)
    .filter((row) => row.branchId === branch)
    .at(-1);
}
export function routeLeaf(order: Pick<ProductionOrder, 'route'>, operationId: string) {
  const index = order.route.findIndex((row) => row.id === operationId);
  return (
    index >= 0 &&
    !order.route.slice(index + 1).some((row) => row.branchId === order.route[index]!.branchId)
  );
}
export interface ProductionOperation {
  id: string;
  productionOrderId: string;
  index: number;
  station: Station;
  state: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
}
export interface StationInstruction {
  description: string;
  mode: 'PROCESS' | 'TRANSFORM';
  input: { kind: 'ISSUED' | 'PREDECESSOR'; unitIds?: readonly string[] };
  maxInputKg?: string;
  output?: {
    kind: string;
    description: string;
    dimensionsMm?: { thickness?: string; width?: string; length?: string };
    pieces?: string;
    locationId?: string;
  };
  notes?: string;
}
export type StationInstructionRevision = StationInstruction & { revision: number };
export type StationEventKind = 'BLOCKED' | 'RESOLVED' | 'RESULT_REPORTED' | 'RESULT';
export interface StationEvent {
  eventId: string;
  revision: number;
  kind: StationEventKind;
  data: JsonObject;
  occurredAt: string;
  actor: { issuer: string; subject: string; role: string };
}
export interface MaterialAllocation {
  id: string;
  productionOrderId: string;
  kg: string;
  unitId?: string;
  state: 'PLANNED' | 'ASSIGNED' | 'ISSUED' | 'RELEASED';
}
export interface ProductionFact {
  id: string;
  productionOrderId: string;
  operationId: string;
  kind:
    | 'CONSUMPTION'
    | 'OUTPUT'
    | 'RESIDUAL'
    | 'SCRAP'
    | 'FINALIZED'
    | 'ENTRY'
    | 'REFERRAL'
    | 'DECLARATION';
  data: JsonObject;
  actor: { issuer: string; subject: string; role: string };
  occurredAt?: string;
}
export interface ProductionStore {
  fulfillmentDeclaration?(
    ctx: ProductionContext,
    salesOrderId: string,
    itemId: string,
  ): Promise<{ orderBinding: string; evidence: JsonObject } | undefined>;
  fulfillmentOrders?(
    ctx: ProductionContext,
    salesOrderId: string,
    itemId: string,
  ): Promise<readonly ProductionOrder[]>;
  saveFulfillmentDeclaration?(
    ctx: ProductionContext,
    salesOrderId: string,
    itemId: string,
    orderBinding: string,
    evidence: JsonObject,
  ): Promise<void>;
  validateActiveStations?(ctx: ProductionContext, stationIds: readonly string[]): Promise<boolean>;
  manageStationResponsibility?(ctx: ProductionContext): Promise<{
    assignmentId: string;
    station: string;
    accountId: string;
    assignedAt: string;
    endedAt?: string;
  }>;
  holdsStationResponsibility?(ctx: ProductionContext, station: Station): Promise<boolean>;
  hasTaskDispatch?(
    ctx: ProductionContext,
    order: ProductionOrder,
    predecessor: ProductionOperation,
    target: ProductionOperation,
  ): Promise<boolean>;
  saveTaskDispatch?(
    ctx: ProductionContext,
    order: ProductionOrder,
    predecessor: ProductionOperation,
    target: ProductionOperation,
    kind: 'DISPATCH' | 'RESUMPTION',
  ): Promise<void>;
  stationInstruction?(
    ctx: ProductionContext,
    operation: ProductionOperation,
  ): Promise<StationInstructionRevision | undefined>;
  saveStationInstruction?(
    ctx: ProductionContext,
    operation: ProductionOperation,
    value: StationInstructionRevision,
  ): Promise<void>;
  stationEvent?(
    ctx: ProductionContext,
    operation: ProductionOperation,
  ): Promise<StationEvent | undefined>;
  saveStationEvent?(
    ctx: ProductionContext,
    operation: ProductionOperation,
    revision: number,
    kind: StationEventKind,
    data: JsonObject,
  ): Promise<void>;
  batch(ctx: ProductionContext, id: string, orderId: string, operationId: string): Promise<void>;
  hasOrderForSales?(ctx: ProductionContext, salesOrderId: string): Promise<boolean>;
  lockSalesOrder(ctx: ProductionContext, id: string): Promise<void>;
  hasUnfinishedOrderForLine?(
    ctx: ProductionContext,
    salesOrderId: string,
    itemId: string,
  ): Promise<boolean>;
  lockOrder(ctx: ProductionContext, id: string): Promise<void>;
  order(ctx: ProductionContext, id: string): Promise<ProductionOrder | undefined>;
  saveOrder(ctx: ProductionContext, value: ProductionOrder, create?: boolean): Promise<void>;
  operation(ctx: ProductionContext, id: string): Promise<ProductionOperation | undefined>;
  operations(ctx: ProductionContext, id: string): Promise<readonly ProductionOperation[]>;
  saveOperation(
    ctx: ProductionContext,
    value: ProductionOperation,
    create?: boolean,
  ): Promise<void>;
  allocation(ctx: ProductionContext, id: string): Promise<MaterialAllocation | undefined>;
  allocations(ctx: ProductionContext, id: string): Promise<readonly MaterialAllocation[]>;
  saveAllocation(
    ctx: ProductionContext,
    value: MaterialAllocation,
    create?: boolean,
  ): Promise<void>;
  facts(ctx: ProductionContext, id: string): Promise<readonly ProductionFact[]>;
  fact(ctx: ProductionContext, value: ProductionFact): Promise<void>;
}
export interface ProductionDemand {
  id: string;
  customerId: string;
  binding: string;
  confirmedAt: string;
  items: readonly ({
    id: string;
    type: string;
    allowPartialShipment: boolean;
  } & (
    | { demandedKg: string; requestedPieces?: never }
    | { requestedPieces: string; demandedKg?: never }
  ))[];
}
export interface ProductionDemandPort {
  demand(
    ctx: ProductionContext,
    id: string,
    customerId: string,
  ): Promise<ProductionDemand | undefined>;
  start(
    ctx: ProductionContext,
    salesOrderId: string,
    productionOrderId: string,
    itemId: string,
  ): Promise<void>;
}
export interface ProductionPolicy {
  current(ctx: ProductionContext): Promise<boolean>;
  canOperateStation?(ctx: ProductionContext, station: Station): Promise<boolean>;
}
export interface ProductionMaterial {
  unitId: string;
  kg: string;
  kind: string;
  locationId: string;
  state: string;
}
export interface ProductionInput {
  readonly unitId: string;
  readonly kg: string;
  readonly factId: string;
}
export interface ProductionOutput extends ProductionInput {
  readonly lotId: string;
  readonly kind: string;
  readonly locationId: string;
  readonly disposition: 'FINAL' | 'WIP' | 'RESIDUAL' | 'SCRAP';
}
export interface ProductionBatch {
  readonly productionOrderId: string;
  readonly operationId: string;
  readonly inputs: readonly ProductionInput[];
  readonly outputs: readonly ProductionOutput[];
  readonly finalizeUnitIds?: readonly string[];
}
export interface ProductionInventoryPort {
  closureReady?(
    ctx: ProductionContext,
    orderId: string,
    unitIds: readonly string[],
  ): Promise<boolean>;
  inspect(
    ctx: ProductionContext,
    orderId: string,
    ids: readonly string[],
  ): Promise<readonly ProductionMaterial[]>;
  issue(
    ctx: ProductionContext,
    orderId: string,
    ids: readonly string[],
  ): Promise<readonly ProductionMaterial[]>;
  complete(ctx: ProductionContext, batch: ProductionBatch): Promise<void>;
}
