import {
  validUuid,
  validUnicode,
  type ExecutionContext,
  type TransactionContext,
} from '@navard/shared-kernel';
import {
  stations,
  type ProductionOrder,
  type ProductionOperation,
  type MaterialAllocation,
} from './contracts.js';
export const productionReadKinds = [
  'customers/query',
  'demand/query',
  'demand/detail',
  'orders/query',
  'orders/detail',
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
  productionOrderId?: string;
  filters: {
    customerId?: string;
    orderId?: string;
    itemId?: string;
    productionOrderId?: string;
    unitId?: string;
    state?: string;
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
  list(
    ctx: ProductionReadContext,
    input: ProductionReadInput,
    afterId?: string,
  ): Promise<readonly ProductionOrder[]>;
  order(ctx: ProductionReadContext, id: string): Promise<ProductionOrder | undefined>;
  operations(
    ctx: ProductionReadContext,
    ids: readonly string[],
  ): Promise<readonly ProductionOperation[]>;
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
  customerId: string;
  state: string;
  confirmedAt: string;
  items: readonly { id: string; type: string; demandedKg: string; allowPartialShipment: boolean }[];
}
export interface ProductionReadPorts {
  demand(ctx: ProductionReadContext, id: string): Promise<unknown>;
  demandList(
    ctx: ProductionReadContext,
    id: string | undefined,
    afterId: string | undefined,
    take: number,
  ): Promise<unknown>;
  materials(
    ctx: ProductionReadContext,
    orderId: string,
    unitId: string | undefined,
    afterId: string | undefined,
    take: number,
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
    kind === 'demand/detail'
      ? ['orderId']
      : kind === 'orders/detail'
        ? ['productionOrderId', 'limit', 'cursor']
        : kind === 'materials/query'
          ? ['productionOrderId', 'limit', 'cursor', 'filters']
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
  if (kind === 'orders/detail' || kind === 'materials/query')
    out.productionOrderId = uuid(v.productionOrderId);
  if (v.filters !== undefined) {
    const f = object(v.filters);
    names(
      f,
      kind === 'customers/query'
        ? ['customerId']
        : kind === 'demand/query'
          ? ['orderId']
          : kind === 'orders/query'
            ? ['orderId', 'itemId', 'productionOrderId', 'state']
            : ['unitId'],
    );
    for (const key of ['customerId', 'orderId', 'itemId', 'productionOrderId', 'unitId'] as const)
      if (f[key] !== undefined) out.filters[key] = uuid(f[key]);
    if (f.state !== undefined) {
      if (!orderStates.includes(f.state as string)) throw new ProductionReadError(400, 'invalid');
      out.filters.state = f.state as string;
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
function header(o: ProductionOrder, customerId: string) {
  if (
    ![o.id, o.salesOrderId, o.itemId, o.customerId].every(validUuid) ||
    o.customerId !== customerId ||
    !orderStates.includes(o.state) ||
    !Number.isSafeInteger(o.routeVersion) ||
    (o.state === 'DRAFT' ? o.routeVersion !== 0 : o.routeVersion < 1)
  )
    productionUnavailable();
  return {
    id: o.id,
    salesOrderId: o.salesOrderId,
    itemId: o.itemId,
    customerId: o.customerId,
    state: o.state,
    routeVersion: o.routeVersion,
  };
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
    if (kind === 'demand/query') {
      const result = await this.ports.demandList(
        ctx,
        input.filters.orderId,
        afterId,
        input.limit + 1,
      );
      if (!Array.isArray(result) || result.length > input.limit + 1) productionUnavailable();
      return result.map((r: Record<string, unknown>) => {
        if (
          !validUuid(r.orderId) ||
          !['CONFIRMED', 'IN_PRODUCTION'].includes(r.state as string) ||
          typeof r.confirmedAt !== 'string' ||
          !Number.isFinite(Date.parse(r.confirmedAt))
        )
          productionUnavailable();
        return { orderId: r.orderId, state: r.state, confirmedAt: r.confirmedAt };
      });
    }
    if (kind === 'demand/detail') {
      const d = (await this.ports.demand(ctx, input.orderId!)) as ProductionReadDemand | undefined;
      if (!d) throw new ProductionReadError(404, 'not-found');
      if (
        d.orderId !== input.orderId ||
        d.customerId !== customer ||
        !['CONFIRMED', 'IN_PRODUCTION'].includes(d.state) ||
        typeof d.confirmedAt !== 'string' ||
        !Number.isFinite(Date.parse(d.confirmedAt)) ||
        !array(d.items) ||
        d.items.length < 1 ||
        d.items.length > 8 ||
        new Set(d.items.map((i) => i.id)).size !== d.items.length
      )
        productionUnavailable();
      return {
        orderId: d.orderId,
        customerId: d.customerId,
        state: d.state,
        confirmedAt: d.confirmedAt,
        items: d.items.map((i) => {
          if (
            !validUuid(i.id) ||
            !['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'].includes(i.type) ||
            typeof i.allowPartialShipment !== 'boolean'
          )
            productionUnavailable();
          return {
            id: i.id,
            type: i.type,
            demandedKg: exactKg(i.demandedKg),
            allowPartialShipment: i.allowPartialShipment,
          };
        }),
      };
    }
    if (kind === 'orders/query') {
      const rows = await this.store.list(ctx, input, afterId);
      if (rows.length > input.limit + 1) productionUnavailable();
      return rows.map((o) => header(o, customer));
    }
    if (kind !== 'orders/detail' && kind !== 'materials/query')
      throw new ProductionReadError(400, 'invalid');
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
        );
      } finally {
        this.materialAdmissions.delete(ctx.transaction);
      }
    }
    if (
      !array(o.route) ||
      o.route.length > 16 ||
      (o.state === 'DRAFT' ? o.route.length !== 0 : o.route.length === 0) ||
      new Set(o.route.map((r) => r.id)).size !== o.route.length
    )
      productionUnavailable();
    const route = o.route.map((r) => {
      if (!validUuid(r.id) || !stations.includes(r.station)) productionUnavailable();
      return { id: r.id, station: r.station };
    });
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
        state: op.state,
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
      order: { ...h, route },
      operations: ordered,
      allocations: { items },
      referrals: route.flatMap((r) => {
        const f = latest.get(r.id);
        return f ? [f] : [];
      }),
    };
  }
}
