import {
  validUuid,
  validUnicode,
  type ExecutionContext,
  type TransactionContext,
  type JsonObject,
} from '@navard/shared-kernel';
import {
  validStationIdentity,
  type ProductionOrder,
  type ProductionOperation,
  type StationInstructionRevision,
  type MaterialAllocation,
} from './contracts.js';
export const productionReadKinds = [
  'customers/query',
  'demand/query',
  'demand/detail',
  'sales-reviews/query',
  'sales-reviews/detail',
  'orders/query',
  'orders/detail',
  'dispatches/query',
  'stations/query',
  'materials/query',
] as const;
export type ProductionReadKind = (typeof productionReadKinds)[number];
export interface ProductionReadContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface ProductionReadInput {
  limit: number;
  cursor?: string;
  orderId?: string;
  reviewId?: string;
  productionOrderId?: string;
  filters: {
    customerId?: string;
    orderId?: string;
    itemId?: string;
    productionOrderId?: string;
    unitId?: string;
    unitIds?: string[];
    state?: string;
    states?: string[];
    customerSearch?: string;
    search?: string;
    itemType?: string;
    history?: boolean;
    internalCode?: string;
    kind?: string;
    widthM?: string;
    thicknessMm?: string;
    lengthM?: string;
    grade?: string;
  };
}
export interface ProductionReferralRead {
  id: string;
  operationId: string;
  nextOperationId: string;
  actor: { issuer: string; subject: string; role: string };
  occurredAt: string;
}
export interface ProductionReadStore {
  blockedOrders?(ctx: ProductionReadContext, ids: readonly string[]): Promise<readonly string[]>;
  processedItems?(
    ctx: ProductionReadContext,
    salesOrderIds: readonly string[],
  ): Promise<
    readonly { salesOrderId: string; itemId: string; active?: boolean; completedPieces?: string }[]
  >;
  relatedOrders?(
    ctx: ProductionReadContext,
    salesOrderIds: readonly string[],
  ): Promise<readonly { salesOrderId: string; id: string; itemId: string; state: string }[]>;
  list(
    ctx: ProductionReadContext,
    input: ProductionReadInput,
    afterId?: string,
  ): Promise<readonly ProductionOrder[]>;
  order(ctx: ProductionReadContext, id: string): Promise<ProductionOrder | undefined>;
  operations(
    ctx: ProductionReadContext,
    ids: readonly string[],
  ): Promise<
    readonly (ProductionOperation & {
      instruction?: StationInstructionRevision;
      blockedEventId?: string;
      blockedReport?: { data: JsonObject; occurredAt: string };
    })[]
  >;
  allocations(
    ctx: ProductionReadContext,
    id: string,
    take: number,
    afterId?: string,
  ): Promise<readonly MaterialAllocation[]>;
  referrals(
    ctx: ProductionReadContext,
    id: string,
    operationIds: readonly string[],
  ): Promise<readonly ProductionReferralRead[]>;
}
export interface ProductionReadDemand {
  orderId: string;
  orderNumber?: string;
  productionAuthorized?: boolean;
  incomingAt?: string;
  review?: unknown;
  planningRejection?: { reason: string; rejectedAt: string };
  customerId: string;
  customerName?: string;
  customerCode?: string;
  state: string;
  confirmedAt: string;
  supplyMethod?: 'MAKE';
  massStatus?: 'REQUIRES_TECHNICAL_ASSESSMENT';
  assessmentId?: string;
  assessmentObservedAt?: string;
  makeCandidates?: readonly {
    itemId: string;
    unitId: string;
    kind: string;
    availableKg: string;
    eligible: boolean;
    currentAvailableKg?: string;
    internalCode?: string;
    productCode?: string;
    widthM?: string;
    thicknessMm?: string;
    lengthM?: string;
    grade?: string;
    color?: string;
    locationId?: string;
    locationLabel?: string;
    onHandKg?: string;
    reservedKg?: string;
  }[];
  items: readonly {
    id: string;
    type: string;
    description?: string;
    demandedKg?: string;
    requestedPieces?: string;
    remainingRequestedPieces?: string;
    dimensionsMm?: { thickness?: string; width?: string; length?: string };
    grade?: string;
    deliveryInstructions?: string;
    allowPartialShipment: boolean;
  }[];
}
export interface ProductionReadPorts {
  orderSummary?(ctx: ProductionReadContext, salesOrderId: string): Promise<unknown>;
  materialEvidence?(
    ctx: ProductionReadContext,
    productionOrderId: string,
    unitIds: readonly string[],
  ): Promise<readonly { unitId: string }[]>;
  salesReview?(
    ctx: ProductionReadContext,
    orderId?: string,
    reviewId?: string,
    afterId?: string,
    take?: number,
  ): Promise<unknown>;
  demand(ctx: ProductionReadContext, id: string): Promise<unknown>;
  demandList(
    ctx: ProductionReadContext,
    id: string | undefined,
    afterId: string | undefined,
    take: number,
    filters?: Pick<ProductionReadInput['filters'], 'search' | 'itemType' | 'history'>,
  ): Promise<unknown>;
  materials(
    ctx: ProductionReadContext,
    orderId: string,
    unitId: string | undefined,
    afterId: string | undefined,
    take: number,
    filters?: Pick<
      ProductionReadInput['filters'],
      'internalCode' | 'kind' | 'widthM' | 'thicknessMm' | 'lengthM' | 'grade' | 'unitIds'
    >,
  ): Promise<unknown>;
}
export class ProductionReadError extends Error {
  constructor(
    readonly status: 400 | 404 | 503,
    readonly error: 'invalid' | 'invalid-cursor' | 'not-found' | 'unavailable',
  ) {
    super('Planning read unavailable');
  }
}
export function productionUnavailable(): never {
  throw new ProductionReadError(503, 'unavailable');
}
const orderStates = [
  'DRAFT',
  'PLANNED',
  'RELEASED',
  'IN_PROGRESS',
  'PARTIALLY_COMPLETED',
  'COMPLETED',
  'CLOSED',
];
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw new ProductionReadError(400, 'invalid');
  return v as Record<string, unknown>;
}
function names(v: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(v).some((k) => !allowed.includes(k)))
    throw new ProductionReadError(400, 'invalid');
}
function demandItems(items: ProductionReadDemand['items']) {
  if (
    !array(items) ||
    items.length < 1 ||
    items.length > 8 ||
    new Set(items.map((item) => item?.id)).size !== items.length
  )
    productionUnavailable();
  return items.map((item) => {
    if (
      !item ||
      !validUuid(item.id) ||
      !['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'].includes(item.type) ||
      typeof item.allowPartialShipment !== 'boolean' ||
      (item.description !== undefined &&
        (typeof item.description !== 'string' ||
          !validUnicode(item.description) ||
          Buffer.byteLength(item.description) > 8192))
    )
      productionUnavailable();
    const base = {
      id: item.id,
      type: item.type,
      ...(item.description === undefined ? {} : { description: item.description }),
      allowPartialShipment: item.allowPartialShipment,
    };
    if (item.requestedPieces === undefined) {
      if (
        item.dimensionsMm !== undefined ||
        item.grade !== undefined ||
        item.deliveryInstructions !== undefined
      )
        productionUnavailable();
      return { ...base, demandedKg: exactKg(item.demandedKg) };
    }
    if (
      item.demandedKg !== undefined ||
      typeof item.requestedPieces !== 'string' ||
      !/^[1-9][0-9]{0,19}$/u.test(item.requestedPieces) ||
      item.requestedPieces.endsWith('\n') ||
      !item.dimensionsMm ||
      typeof item.dimensionsMm !== 'object' ||
      Array.isArray(item.dimensionsMm)
    )
      productionUnavailable();
    const dimensions = item.dimensionsMm;
    const allowed =
      item.type === 'SHEET' || item.type === 'COIL'
        ? ['thickness', 'width', 'length']
        : item.type === 'ANGLE' || item.type === 'BEAM'
          ? ['length']
          : [];
    if (
      (item.type === 'SHEET' && dimensions.length === undefined) ||
      (['SHEET', 'COIL'].includes(item.type) &&
        (dimensions.thickness === undefined || dimensions.width === undefined)) ||
      Object.entries(dimensions).some(
        ([name, value]) =>
          !allowed.includes(name) ||
          typeof value !== 'string' ||
          !/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,6})?$/u.test(value) ||
          value.endsWith('\n') ||
          !/[1-9]/u.test(value),
      )
    )
      productionUnavailable();
    if (
      (item.grade !== undefined &&
        (typeof item.grade !== 'string' ||
          !validUnicode(item.grade) ||
          Buffer.byteLength(item.grade) > 128)) ||
      (item.deliveryInstructions !== undefined &&
        (typeof item.deliveryInstructions !== 'string' ||
          !validUnicode(item.deliveryInstructions) ||
          [...item.deliveryInstructions].length > 1000))
    )
      productionUnavailable();
    return {
      ...base,
      requestedPieces: item.requestedPieces,
      dimensionsMm: dimensions,
      ...(item.grade !== undefined ? { grade: item.grade } : {}),
      ...(item.deliveryInstructions !== undefined
        ? { deliveryInstructions: item.deliveryInstructions }
        : {}),
    };
  });
}
function demandSummaryItem(item: ReturnType<typeof demandItems>[number]) {
  const summary = {
    id: item.id,
    type: item.type,
    allowPartialShipment: item.allowPartialShipment,
  };
  if (!('requestedPieces' in item)) return { ...summary, demandedKg: item.demandedKg };
  return {
    ...summary,
    requestedPieces: item.requestedPieces,
    dimensionsMm: item.dimensionsMm,
    ...(item.grade ? { grade: item.grade } : {}),
    ...(item.deliveryInstructions
      ? { deliveryInstructions: [...item.deliveryInstructions].slice(0, 64).join('') }
      : {}),
  };
}
function reviewProjection(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) productionUnavailable();
  const value = raw as Record<string, unknown>;
  const reason = (v: unknown): v is string =>
    typeof v === 'string' &&
    v.trim().length > 0 &&
    validUnicode(v) &&
    !/[\u0000-\u001f\u007f-\u009f]/u.test(v) &&
    [...v].length <= 240;
  const time = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));
  if (
    !validUuid(value.orderId) ||
    !validUuid(value.reviewId) ||
    !['TECHNICAL', 'MATERIAL', 'CAPACITY'].includes(value.category as string) ||
    !reason(value.reason) ||
    !time(value.referredAt)
  )
    productionUnavailable();
  let resolution: { decision: string; reason: string; decidedAt: string } | undefined;
  if (value.resolution !== undefined) {
    const result = value.resolution as Record<string, unknown>;
    if (
      !result ||
      !['FEASIBLE', 'NOT_FEASIBLE'].includes(result.decision as string) ||
      !reason(result.reason) ||
      !time(result.decidedAt)
    )
      productionUnavailable();
    resolution = {
      decision: result.decision as string,
      reason: result.reason,
      decidedAt: result.decidedAt,
    };
  }
  return {
    orderId: value.orderId,
    reviewId: value.reviewId,
    category: value.category,
    reason: value.reason,
    referredAt: value.referredAt,
    ...(resolution ? { resolution } : {}),
  };
}
function demandBusiness(
  d: Pick<
    ProductionReadDemand,
    'orderNumber' | 'productionAuthorized' | 'incomingAt' | 'review' | 'planningRejection'
  >,
) {
  if (d.orderNumber !== undefined && !/^SO-[0-9]{1,20}$/u.test(d.orderNumber))
    productionUnavailable();
  if (d.productionAuthorized !== undefined && typeof d.productionAuthorized !== 'boolean')
    productionUnavailable();
  if (d.incomingAt !== undefined && !Number.isFinite(Date.parse(d.incomingAt)))
    productionUnavailable();
  const rejection = d.planningRejection;
  if (
    rejection &&
    (typeof rejection.reason !== 'string' ||
      !rejection.reason.trim() ||
      [...rejection.reason].length > 240 ||
      !validUnicode(rejection.reason) ||
      /[\u0000-\u001f\u007f-\u009f]/u.test(rejection.reason) ||
      !Number.isFinite(Date.parse(rejection.rejectedAt)))
  )
    productionUnavailable();
  return {
    ...(d.orderNumber ? { orderNumber: d.orderNumber } : {}),
    ...(d.productionAuthorized === undefined
      ? {}
      : { productionAuthorized: d.productionAuthorized }),
    ...(d.incomingAt ? { incomingAt: d.incomingAt } : {}),
    ...(d.review ? { review: reviewProjection(d.review) } : {}),
    ...(rejection ? { planningRejection: rejection } : {}),
  };
}
function uuid(v: unknown): string {
  if (!validUuid(v)) throw new ProductionReadError(400, 'invalid');
  return v;
}
export function parseProductionRead(kind: ProductionReadKind, raw: unknown): ProductionReadInput {
  if (!productionReadKinds.includes(kind)) throw new ProductionReadError(400, 'invalid');
  const v = object(raw),
    out: ProductionReadInput = { limit: 25, filters: {} };
  names(
    v,
    kind === 'sales-reviews/detail'
      ? ['orderId', 'reviewId']
      : kind === 'dispatches/query' || kind === 'stations/query'
        ? ['limit', 'cursor']
        : kind === 'sales-reviews/query'
          ? ['limit', 'cursor']
          : kind === 'demand/detail'
            ? ['orderId']
            : kind === 'orders/detail'
              ? ['productionOrderId', 'limit', 'cursor']
              : kind === 'materials/query'
                ? ['productionOrderId', 'orderId', 'limit', 'cursor', 'filters']
                : ['limit', 'cursor', 'filters'],
  );
  if (v.limit !== undefined) {
    if (![10, 25, 50].includes(v.limit as number)) throw new ProductionReadError(400, 'invalid');
    out.limit = v.limit as number;
  }
  if (v.cursor !== undefined) {
    if (typeof v.cursor !== 'string' || !/^[A-Za-z0-9_.-]{1,2048}$/u.test(v.cursor))
      throw new ProductionReadError(400, 'invalid-cursor');
    out.cursor = v.cursor;
  }
  if (kind === 'demand/detail') out.orderId = uuid(v.orderId);
  if (kind === 'sales-reviews/detail') {
    out.orderId = uuid(v.orderId);
    out.reviewId = uuid(v.reviewId);
  }
  if (kind === 'orders/detail') out.productionOrderId = uuid(v.productionOrderId);
  if (kind === 'materials/query') {
    if ((v.productionOrderId === undefined) === (v.orderId === undefined))
      throw new ProductionReadError(400, 'invalid');
    if (v.orderId !== undefined) out.orderId = uuid(v.orderId);
    else out.productionOrderId = uuid(v.productionOrderId);
  }
  if (v.filters !== undefined) {
    const f = object(v.filters);
    names(
      f,
      kind === 'customers/query'
        ? ['customerId', 'customerSearch']
        : kind === 'demand/query'
          ? ['orderId', 'search', 'itemType', 'history']
          : kind === 'orders/query'
            ? ['orderId', 'itemId', 'productionOrderId', 'state', 'states']
            : [
                'unitId',
                'unitIds',
                'internalCode',
                'kind',
                'widthM',
                'thicknessMm',
                'lengthM',
                'grade',
              ],
    );
    if (f.history !== undefined) {
      if (typeof f.history !== 'boolean') throw new ProductionReadError(400, 'invalid');
      out.filters.history = f.history;
    }
    for (const key of ['customerId', 'orderId', 'itemId', 'productionOrderId', 'unitId'] as const)
      if (f[key] !== undefined) out.filters[key] = uuid(f[key]);
    if (f.unitIds !== undefined) {
      if (
        f.unitId !== undefined ||
        !Array.isArray(f.unitIds) ||
        f.unitIds.length < 1 ||
        f.unitIds.length > 16
      )
        throw new ProductionReadError(400, 'invalid');
      const ids = f.unitIds.map(uuid);
      if (new Set(ids).size !== ids.length) throw new ProductionReadError(400, 'invalid');
      out.filters.unitIds = ids.sort();
    }
    for (const key of ['customerSearch', 'search', 'internalCode', 'grade'] as const) {
      const value = f[key];
      if (value === undefined) continue;
      if (!workbenchText(value) || value !== value.trim())
        throw new ProductionReadError(400, 'invalid');
      out.filters[key] = value;
    }
    for (const key of ['widthM', 'thicknessMm', 'lengthM'] as const) {
      const value = f[key];
      if (value === undefined) continue;
      if (
        typeof value !== 'string' ||
        !/^(0|[1-9][0-9]{0,19})(\.[0-9]{1,18})?$/u.test(value) ||
        value !== value.trim() ||
        !/[1-9]/u.test(value)
      )
        throw new ProductionReadError(400, 'invalid');
      out.filters[key] = value;
    }
    for (const key of ['kind', 'itemType'] as const) {
      if (f[key] === undefined) continue;
      if (!['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'].includes(f[key] as string))
        throw new ProductionReadError(400, 'invalid');
      out.filters[key] = f[key] as string;
    }
    if (f.state !== undefined) {
      if (!orderStates.includes(f.state as string)) throw new ProductionReadError(400, 'invalid');
      out.filters.state = f.state as string;
    }
    if (f.states !== undefined) {
      if (
        f.state !== undefined ||
        !Array.isArray(f.states) ||
        f.states.length === 0 ||
        f.states.length > orderStates.length
      )
        throw new ProductionReadError(400, 'invalid');
      const states = (f.states as unknown[]).map((state) => {
        if (typeof state !== 'string' || !orderStates.includes(state))
          throw new ProductionReadError(400, 'invalid');
        return state;
      });
      if (new Set(states).size !== states.length) throw new ProductionReadError(400, 'invalid');
      out.filters.states = states.sort();
    }
  }
  return out;
}
function exactKg(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/^(0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/u.test(value) ||
    value.endsWith('\n')
  )
    productionUnavailable();
  if (!/[1-9]/u.test(value)) productionUnavailable();
  return value;
}
// Return a boolean without replacing readonly domain element types with any[].
function array(value: unknown): boolean {
  return Array.isArray(value);
}
function validText(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    Buffer.byteLength(v) <= 256 &&
    validUnicode(v) &&
    !/[\u0000-\u001f\u007f]/u.test(v)
  );
}
function workbenchText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    [...value].length <= 128 &&
    Buffer.byteLength(value) <= 512 &&
    validUnicode(value) &&
    !/[\u0000-\u001f\u007f-\u009f]/u.test(value)
  );
}
function header(o: ProductionOrder, customerId: string) {
  const materialBasis = o.materialBasis;
  if (
    ![o.id, o.salesOrderId, o.itemId, o.customerId].every(validUuid) ||
    o.customerId !== customerId ||
    !orderStates.includes(o.state) ||
    !Number.isSafeInteger(o.routeVersion) ||
    (o.state === 'DRAFT' ? o.routeVersion !== 0 : o.routeVersion < 1)
  )
    productionUnavailable();
  if (
    materialBasis !== undefined &&
    (!materialBasis ||
      typeof materialBasis.basis !== 'string' ||
      materialBasis.basis.trim().length === 0 ||
      !validUnicode(materialBasis.basis) ||
      [...materialBasis.basis].length > 1000 ||
      Buffer.byteLength(materialBasis.basis) > 3000)
  )
    productionUnavailable();
  return {
    id: o.id,
    salesOrderId: o.salesOrderId,
    itemId: o.itemId,
    customerId: o.customerId,
    state: o.state,
    routeVersion: o.routeVersion,
    ...(o.branches ? { branches: o.branches } : {}),
    ...(materialBasis === undefined
      ? {}
      : {
          materialBasis: {
            plannedInputKg: exactKg(materialBasis.plannedInputKg),
            basis: materialBasis.basis,
          },
        }),
  };
}
function orderRoute(o: ProductionOrder) {
  if (
    !array(o.route) ||
    o.route.length > 16 ||
    (o.state === 'DRAFT' ? o.route.length !== 0 : o.route.length === 0) ||
    new Set(o.route.map((r) => r.id)).size !== o.route.length
  )
    productionUnavailable();
  return o.route.map((r) => {
    if (!validUuid(r.id) || !validStationIdentity(r.station)) productionUnavailable();
    return { id: r.id, station: r.station, ...(r.branchId ? { branchId: r.branchId } : {}) };
  });
}
export class ProductionBrowserReads {
  private readonly materialAdmissions = new WeakMap<
    TransactionContext,
    { actor: ExecutionContext; orderId: string }
  >();
  constructor(
    private readonly store: ProductionReadStore,
    private readonly ports: ProductionReadPorts,
    private readonly admitted: (ctx: ProductionReadContext) => boolean,
  ) {}
  materialReadAllowed(ctx: ProductionReadContext, id: string): boolean {
    const a = this.materialAdmissions.get(ctx.transaction);
    return a?.actor === ctx.actor && a.orderId === id && this.admitted(ctx);
  }
  private async related(ctx: ProductionReadContext, ids: readonly string[]) {
    const grouped = new Map<string, { id: string; itemId: string; state: string }[]>();
    if (!ids.length || !this.store.relatedOrders) return grouped;
    const authorized = new Set(ids);
    for (const row of await this.store.relatedOrders(ctx, ids)) {
      if (
        !authorized.has(row.salesOrderId) ||
        !validUuid(row.id) ||
        !validUuid(row.itemId) ||
        !orderStates.includes(row.state)
      )
        productionUnavailable();
      const orders = grouped.get(row.salesOrderId) ?? [];
      if (orders.length >= 9 || orders.some(({ id }) => row.id === id)) productionUnavailable();
      orders.push({ id: row.id, itemId: row.itemId, state: row.state });
      grouped.set(row.salesOrderId, orders);
    }
    return grouped;
  }
  async demandSummaries(ctx: ProductionReadContext, result: unknown, take: number) {
    const customer = ctx.actor.customerScope;
    if (
      !this.admitted(ctx) ||
      ctx.actor.actorRole !== 'ACT-PLAN' ||
      ctx.actor.temporary === true ||
      !validUuid(customer)
    )
      throw new ProductionReadError(404, 'not-found');
    if (!Array.isArray(result) || result.length > take) productionUnavailable();
    const summaries = (
      result as (Pick<
        ProductionReadDemand,
        | 'orderId'
        | 'orderNumber'
        | 'productionAuthorized'
        | 'incomingAt'
        | 'review'
        | 'planningRejection'
        | 'customerId'
        | 'customerName'
        | 'customerCode'
        | 'state'
        | 'confirmedAt'
        | 'items'
      > & { proposalCount: number })[]
    ).map((r) => {
      if (
        !validUuid(r.orderId) ||
        r.customerId !== customer ||
        !validText(r.customerName) ||
        (r.customerCode !== undefined && !workbenchText(r.customerCode)) ||
        !Number.isInteger(r.proposalCount) ||
        r.proposalCount < 0 ||
        r.proposalCount > 16 ||
        !['DRAFT', 'SUBMITTED', 'CONFIRMED', 'IN_PRODUCTION', 'DECLINED'].includes(r.state) ||
        typeof r.confirmedAt !== 'string' ||
        !Number.isFinite(Date.parse(r.confirmedAt))
      )
        productionUnavailable();
      const demandLines = demandItems(r.items);
      return {
        orderId: r.orderId,
        ...demandBusiness(r),
        state: r.state,
        confirmedAt: r.confirmedAt,
        customerId: customer,
        customerName: r.customerName,
        ...(r.customerCode ? { customerCode: r.customerCode } : {}),
        ...(r.productionAuthorized === false ? {} : { supplyMethod: 'MAKE' }),
        items: demandLines.slice(0, 3).map(demandSummaryItem),
        itemCount: demandLines.length,
        proposalCount: r.proposalCount,
      };
    });
    const related = await this.related(
      ctx,
      summaries.map(({ orderId }) => orderId),
    );
    return summaries.map((row) => ({
      ...row,
      productionOrders: (related.get(row.orderId) ?? []).slice(0, 8),
      ...(related.get(row.orderId)?.length === 9 ? { hasMoreProductionOrders: true } : {}),
    }));
  }
  private async remainingItems(ctx: ProductionReadContext, rows: readonly ProductionReadDemand[]) {
    const progress =
      (await this.store.processedItems?.(
        ctx,
        rows.map((row) => row.orderId),
      )) ?? [];
    const ids = new Set(rows.map((row) => row.orderId));
    for (const row of progress)
      if (
        !ids.has(row.salesOrderId) ||
        !validUuid(row.itemId) ||
        (row.completedPieces !== undefined && !/^(0|[1-9][0-9]*)$/u.test(row.completedPieces))
      )
        productionUnavailable();
    return rows.map((row) => ({
      ...row,
      items: row.items.map((item) => {
        const done = progress.find(
          (done) => done.salesOrderId === row.orderId && done.itemId === item.id,
        );
        const remaining =
          item.requestedPieces && done?.active === false && done.completedPieces !== undefined
            ? BigInt(item.requestedPieces) - BigInt(done.completedPieces)
            : undefined;
        return {
          ...item,
          ...(remaining !== undefined && remaining > 0n
            ? { remainingRequestedPieces: remaining.toString() }
            : {}),
          outstanding: !done || (remaining !== undefined && remaining > 0n),
        };
      }),
    }));
  }
  async incomingRows(ctx: ProductionReadContext, result: unknown, take: number, history = false) {
    const summaries = await this.demandSummaries(ctx, result, take);
    if (history || !this.store.processedItems) return summaries;
    const remaining = await this.remainingItems(ctx, result as ProductionReadDemand[]);
    return summaries.flatMap((row) => {
      const source = remaining.find((d) => d.orderId === row.orderId)!;
      if (!source.items.some((item) => item.outstanding)) return [];
      return [
        {
          ...row,
          items: demandItems(source.items)
            .filter((item) => source.items.find((line) => line.id === item.id)?.outstanding)
            .slice(0, 3)
            .map((item) => {
              const remainder = source.items.find(
                (line) => line.id === item.id,
              )?.remainingRequestedPieces;
              return {
                ...demandSummaryItem(item),
                ...(remainder ? { remainingRequestedPieces: remainder } : {}),
              };
            }),
        },
      ];
    });
  }
  private async salesHeader(ctx: ProductionReadContext, o: ProductionOrder) {
    if (!this.ports.orderSummary) return {};
    const raw = (await this.ports.orderSummary(ctx, o.salesOrderId)) as
      (ProductionReadDemand & { proposalCount?: number }) | undefined;
    if (!raw || raw.customerId !== o.customerId || raw.orderId !== o.salesOrderId)
      productionUnavailable();
    const item = demandItems(raw.items).find((item) => item.id === o.itemId);
    if (!item) productionUnavailable();
    return {
      ...demandBusiness(raw),
      ...(validText(raw.customerName) ? { customerName: raw.customerName } : {}),
      item,
      proposalCount: raw.proposalCount ?? raw.makeCandidates?.length ?? 0,
    };
  }
  async query(
    ctx: ProductionReadContext,
    kind: ProductionReadKind,
    input: ProductionReadInput,
    afterId?: string,
  ): Promise<unknown> {
    if (
      !this.admitted(ctx) ||
      ctx.actor.actorRole !== 'ACT-PLAN' ||
      ctx.actor.temporary === true ||
      !validUuid(ctx.actor.customerScope)
    )
      throw new ProductionReadError(404, 'not-found');
    const customer = ctx.actor.customerScope;
    if (kind === 'sales-reviews/query' || kind === 'sales-reviews/detail') {
      if (!this.ports.salesReview) productionUnavailable();
      const result = await this.ports.salesReview(
        ctx,
        input.orderId,
        input.reviewId,
        afterId,
        input.limit + 1,
      );
      if (kind === 'sales-reviews/query') {
        if (!Array.isArray(result) || result.length > input.limit + 1) productionUnavailable();
        return (result as unknown[]).map((raw) => {
          const row = reviewProjection(raw);
          if (row.resolution) productionUnavailable();
          return row;
        });
      }
      if (!result) throw new ProductionReadError(404, 'not-found');
      const row = reviewProjection(result);
      const detail = result as Pick<ProductionReadDemand, 'customerId' | 'state' | 'items'>;
      if (
        row.orderId !== input.orderId ||
        row.reviewId !== input.reviewId ||
        detail.customerId !== customer ||
        !['DRAFT', 'SUBMITTED', 'CONFIRMED', 'IN_PRODUCTION', 'DECLINED'].includes(detail.state)
      )
        productionUnavailable();
      return {
        ...row,
        customerId: customer,
        state: detail.state,
        items: demandItems(detail.items),
      };
    }
    if (kind === 'demand/query') {
      const rows: Awaited<ReturnType<ProductionBrowserReads['demandSummaries']>> = [];
      let cursor = afterId;
      do {
        const result = await this.ports.demandList(
          ctx,
          input.filters.orderId,
          cursor,
          input.limit + 1,
          input.filters,
        );
        if (!Array.isArray(result) || result.length > input.limit + 1) productionUnavailable();
        rows.push(
          ...(await this.incomingRows(ctx, result, input.limit + 1, input.filters.history)),
        );
        if (result.length < input.limit + 1 || rows.length >= input.limit + 1) break;
        const last = (result.at(-1) as ProductionReadDemand).orderId;
        if (!validUuid(last) || (cursor !== undefined && last <= cursor)) productionUnavailable();
        cursor = last;
      } while (true);
      return rows.slice(0, input.limit + 1);
    }
    if (kind === 'demand/detail') {
      const d = (await this.ports.demand(ctx, input.orderId!)) as ProductionReadDemand | undefined;
      if (!d) throw new ProductionReadError(404, 'not-found');
      if (
        d.orderId !== input.orderId ||
        d.customerId !== customer ||
        !['DRAFT', 'SUBMITTED', 'CONFIRMED', 'IN_PRODUCTION', 'DECLINED'].includes(d.state) ||
        typeof d.confirmedAt !== 'string' ||
        !Number.isFinite(Date.parse(d.confirmedAt))
      )
        productionUnavailable();
      const originalItems = demandItems(d.items);
      const progress = await this.remainingItems(ctx, [{ ...d, items: originalItems }]);
      const items = progress[0]!.items.map(({ outstanding, ...item }) => {
        void outstanding;
        return item;
      });
      const hasPieceDemand = items.some((item) => 'requestedPieces' in item);
      if (
        (d.supplyMethod !== undefined && d.supplyMethod !== 'MAKE') ||
        (hasPieceDemand
          ? d.massStatus !== 'REQUIRES_TECHNICAL_ASSESSMENT'
          : d.massStatus !== undefined)
      )
        productionUnavailable();
      const itemIds = new Set(items.map((item) => item.id));
      const related = (await this.related(ctx, [d.orderId])).get(d.orderId) ?? [];
      if (
        (d.assessmentId !== undefined && !validUuid(d.assessmentId)) ||
        (d.assessmentObservedAt !== undefined &&
          (typeof d.assessmentObservedAt !== 'string' ||
            !Number.isFinite(Date.parse(d.assessmentObservedAt)))) ||
        (d.makeCandidates !== undefined &&
          (!array(d.makeCandidates) || d.makeCandidates.length < 1 || d.makeCandidates.length > 16))
      )
        productionUnavailable();
      const makeCandidates = d.makeCandidates?.map((candidate) => {
        if (
          !validUuid(candidate.itemId) ||
          !itemIds.has(candidate.itemId) ||
          !validUuid(candidate.unitId) ||
          !['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'].includes(candidate.kind) ||
          typeof candidate.eligible !== 'boolean' ||
          candidate.eligible !== (candidate.currentAvailableKg !== undefined) ||
          (candidate.locationId !== undefined && !validUuid(candidate.locationId)) ||
          (candidate.reservedKg !== undefined && candidate.reservedKg !== '0')
        )
          productionUnavailable();
        return {
          itemId: candidate.itemId,
          unitId: candidate.unitId,
          kind: candidate.kind,
          availableKg: exactKg(candidate.availableKg),
          eligible: candidate.eligible,
          ...(candidate.currentAvailableKg === undefined
            ? {}
            : { currentAvailableKg: exactKg(candidate.currentAvailableKg) }),
          ...Object.fromEntries(
            (['internalCode', 'productCode', 'grade', 'color', 'locationLabel'] as const).flatMap(
              (key) => {
                const value = candidate[key];
                if (value === undefined) return [];
                if (
                  typeof value !== 'string' ||
                  !validUnicode(value) ||
                  !value.trim() ||
                  Buffer.byteLength(value) > 512 ||
                  /[\u0000-\u001f\u007f-\u009f]/u.test(value)
                )
                  productionUnavailable();
                return [[key, value]];
              },
            ),
          ),
          ...Object.fromEntries(
            (['widthM', 'thicknessMm', 'lengthM', 'onHandKg'] as const).flatMap((key) =>
              candidate[key] === undefined ? [] : [[key, exactKg(candidate[key])]],
            ),
          ),
          ...(candidate.locationId === undefined ? {} : { locationId: candidate.locationId }),
          ...(candidate.reservedKg === undefined ? {} : { reservedKg: candidate.reservedKg }),
        };
      });
      return {
        orderId: d.orderId,
        ...demandBusiness(d),
        customerId: d.customerId,
        ...(validText(d.customerName) ? { customerName: d.customerName } : {}),
        ...(workbenchText(d.customerCode) ? { customerCode: d.customerCode } : {}),
        productionOrders: related.slice(0, 8),
        ...(related.length === 9 ? { hasMoreProductionOrders: true } : {}),
        state: d.state,
        confirmedAt: d.confirmedAt,
        ...(d.supplyMethod === undefined ? {} : { supplyMethod: d.supplyMethod }),
        ...(d.massStatus === undefined ? {} : { massStatus: d.massStatus }),
        ...(d.assessmentId ? { assessmentId: d.assessmentId } : {}),
        ...(d.assessmentObservedAt ? { assessmentObservedAt: d.assessmentObservedAt } : {}),
        ...(makeCandidates ? { makeCandidates } : {}),
        items,
      };
    }
    if (kind === 'orders/query') {
      const rows = await this.store.list(ctx, input, afterId);
      if (rows.length > input.limit + 1) productionUnavailable();
      const blocked = new Set(
        (await this.store.blockedOrders?.(
          ctx,
          rows.map((o) => o.id),
        )) ?? [],
      );
      if ([...blocked].some((id) => !rows.some((o) => o.id === id))) productionUnavailable();
      return Promise.all(
        rows.map(async (o) => ({
          ...header(o, customer),
          blocked: blocked.has(o.id),
          ...(await this.salesHeader(ctx, o)),
          route: orderRoute(o),
        })),
      );
    }
    if (kind !== 'orders/detail' && kind !== 'materials/query')
      throw new ProductionReadError(400, 'invalid');
    if (kind === 'materials/query' && input.orderId) {
      const demand = (await this.query(ctx, 'demand/detail', {
        limit: 25,
        filters: {},
        orderId: input.orderId,
      })) as { orderId: string; planningRejection?: unknown };
      if (demand.planningRejection) throw new ProductionReadError(404, 'not-found');
      this.materialAdmissions.set(ctx.transaction, { actor: ctx.actor, orderId: demand.orderId });
      try {
        return await this.ports.materials(
          ctx,
          demand.orderId,
          input.filters.unitId,
          afterId,
          input.limit + 1,
          input.filters,
        );
      } finally {
        this.materialAdmissions.delete(ctx.transaction);
      }
    }
    const o = await this.store.order(ctx, input.productionOrderId!);
    if (!o) throw new ProductionReadError(404, 'not-found');
    if (o.id !== input.productionOrderId) productionUnavailable();
    const h = header(o, customer);
    if (kind === 'materials/query') {
      this.materialAdmissions.set(ctx.transaction, { actor: ctx.actor, orderId: o.id });
      try {
        return await this.ports.materials(
          ctx,
          o.id,
          input.filters.unitId,
          afterId,
          input.limit + 1,
          input.filters,
        );
      } finally {
        this.materialAdmissions.delete(ctx.transaction);
      }
    }
    const route = orderRoute(o);
    const operations = await this.store.operations(
      ctx,
      route.map((r) => r.id),
    );
    if (
      operations.length !== route.length ||
      new Set(operations.map((op) => op.id)).size !== operations.length
    )
      productionUnavailable();
    const ordered = route.map((r, index) => {
      const op = operations.find((v) => v.id === r.id);
      if (
        !op ||
        op.productionOrderId !== o.id ||
        op.index !== index ||
        op.station !== r.station ||
        !['PLANNED', 'IN_PROGRESS', 'COMPLETED'].includes(op.state)
      )
        productionUnavailable();
      return {
        id: op.id,
        productionOrderId: op.productionOrderId,
        index: op.index,
        station: op.station,
        ...(r.branchId ? { branchId: r.branchId } : {}),
        state: op.state,
        ...(op.instruction ? { instruction: op.instruction } : {}),
        ...(op.blockedEventId ? { blockedEventId: op.blockedEventId } : {}),
        ...(op.blockedReport ? { blockedReport: op.blockedReport } : {}),
      };
    });
    const allocations = await this.store.allocations(ctx, o.id, input.limit + 1, afterId);
    if (
      allocations.length > input.limit + 1 ||
      new Set(allocations.map((a) => a.id)).size !== allocations.length
    )
      productionUnavailable();
    const items = allocations.map((a) => {
      if (
        !validUuid(a.id) ||
        a.productionOrderId !== o.id ||
        !['PLANNED', 'ASSIGNED', 'ISSUED', 'RELEASED'].includes(a.state) ||
        (a.unitId !== undefined && !validUuid(a.unitId)) ||
        (['ASSIGNED', 'ISSUED'].includes(a.state) && !a.unitId)
      )
        productionUnavailable();
      return {
        id: a.id,
        productionOrderId: a.productionOrderId,
        kg: exactKg(a.kg),
        ...(a.unitId ? { unitId: a.unitId } : {}),
        state: a.state,
      };
    });
    const unitIds = [
      ...new Set(
        items.flatMap((a) =>
          ['ASSIGNED', 'ISSUED'].includes(a.state) && a.unitId ? [a.unitId] : [],
        ),
      ),
    ];
    let source = new Map<string, { unitId: string }>();
    if (unitIds.length && this.ports.materialEvidence) {
      this.materialAdmissions.set(ctx.transaction, { actor: ctx.actor, orderId: o.id });
      try {
        const rows = await this.ports.materialEvidence(ctx, o.id, unitIds);
        source = new Map(rows.map((row) => [row.unitId, row]));
      } finally {
        this.materialAdmissions.delete(ctx.transaction);
      }
    }
    const facts = await this.store.referrals(
      ctx,
      o.id,
      route.map((r) => r.id),
    );
    if (facts.length > 1024) productionUnavailable();
    const latest = new Map<string, ProductionReferralRead>();
    for (const f of facts) {
      const index = route.findIndex((r) => r.id === f.operationId);
      if (
        !validUuid(f.id) ||
        index < 0 ||
        route[index + 1]?.id !== f.nextOperationId ||
        f.actor.role !== 'ACT-PLAN' ||
        !validText(f.actor.issuer) ||
        !validText(f.actor.subject) ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u.test(f.occurredAt) ||
        !Number.isFinite(Date.parse(f.occurredAt))
      )
        productionUnavailable();
      const previous = latest.get(f.operationId);
      if (
        !previous ||
        f.occurredAt > previous.occurredAt ||
        (f.occurredAt === previous.occurredAt && f.id > previous.id)
      )
        latest.set(f.operationId, {
          id: f.id,
          operationId: f.operationId,
          nextOperationId: f.nextOperationId,
          actor: { issuer: f.actor.issuer, subject: f.actor.subject, role: 'ACT-PLAN' },
          occurredAt: f.occurredAt,
        });
    }
    return {
      order: {
        ...h,
        ...(await this.salesHeader(ctx, o)),
        blocked: ((await this.store.blockedOrders?.(ctx, [o.id])) ?? []).includes(o.id),
        route,
      },
      operations: ordered,
      allocations: {
        items: items.map((item) => {
          const physical = item.unitId && source.get(item.unitId);
          return { ...item, ...(physical ? { source: physical } : {}) };
        }),
      },
      referrals: route.flatMap((r) => {
        const f = latest.get(r.id);
        return f ? [f] : [];
      }),
    };
  }
}
