import { validUuid, type ExecutionContext, type TransactionContext } from '@navard/shared-kernel';
export const shippingReadKinds = [
  'customers/query',
  'orders/query',
  'order-context',
  'packages/query',
  'packages/detail',
  'shipments/query',
  'shipments/detail',
] as const;
export type ShippingReadKind = (typeof shippingReadKinds)[number];
export interface ShippingReadContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface ShippingReadInput {
  limit: number;
  cursor?: string;
  orderId?: string;
  packageId?: string;
  shipmentId?: string;
  filters: {
    customerId?: string;
    orderId?: string;
    packageId?: string;
    shipmentId?: string;
    state?: string;
  };
}
export interface ShippingReadEntry {
  packageId: string;
  reservationId: string;
  unitId: string;
  itemId: string;
  kg: string;
}
export interface ShippingReadDocument {
  id: string;
  orderId: string;
  state: string;
  createdAt: string;
  updatedAt: string;
  shipmentId?: string;
  actorIssuer: string;
  actorSubject: string;
  dispatchedAt?: string;
  dispatchIssuer?: string;
  dispatchSubject?: string;
}
export interface ShippingReadStore {
  list(
    ctx: ShippingReadContext,
    kind: 'package' | 'shipment',
    input: ShippingReadInput,
    afterId?: string,
  ): Promise<readonly ShippingReadDocument[]>;
  document(
    ctx: ShippingReadContext,
    kind: 'package' | 'shipment',
    id: string,
  ): Promise<ShippingReadDocument | undefined>;
  contents(ctx: ShippingReadContext, packageId: string): Promise<readonly ShippingReadEntry[]>;
  packages(ctx: ShippingReadContext, shipmentId: string): Promise<readonly ShippingReadDocument[]>;
  dispatch(ctx: ShippingReadContext, shipmentId: string): Promise<readonly ShippingReadEntry[]>;
  shipped(
    ctx: ShippingReadContext,
    orderId: string,
  ): Promise<readonly { itemId: string; kg: string }[]>;
  occupied(
    ctx: ShippingReadContext,
    unitIds: readonly string[],
  ): Promise<readonly { unitId: string; packageId: string; shipmentId?: string }[]>;
}
export interface ShippingReadDemand {
  orderId: string;
  confirmedAt: string;
  items: readonly { itemId: string; demandedKg: string; allowPartialShipment: boolean }[];
}
export interface ShippingReadReservation {
  reservationId: string;
  unitId: string;
  itemId: string;
  kg: string;
  state: 'ACTIVE';
  unitState: string;
  eligible: boolean;
  reason?: string;
}
export interface ShippingReadPorts {
  demand(ctx: ShippingReadContext, id: string): Promise<ShippingReadDemand | undefined>;
  reservations(
    ctx: ShippingReadContext,
    orderId: string,
    afterId: string | undefined,
    take: number,
  ): Promise<readonly ShippingReadReservation[]>;
  verifyDispatch(
    ctx: ShippingReadContext,
    orderId: string,
    shipmentId: string,
    entries: readonly ShippingReadEntry[],
  ): Promise<void>;
}
export class ShippingReadError extends Error {
  constructor(
    readonly status: 400 | 404 | 503,
    readonly error: 'invalid' | 'invalid-cursor' | 'not-found' | 'unavailable',
  ) {
    super('Shipping read unavailable');
  }
}
export function shippingUnavailable(): never {
  throw new ShippingReadError(503, 'unavailable');
}
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ShippingReadError(400, 'invalid');
  return v as Record<string, unknown>;
}
function names(v: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(v).some((k) => !keys.includes(k))) throw new ShippingReadError(400, 'invalid');
}
export function parseShippingRead(kind: ShippingReadKind, value: unknown): ShippingReadInput {
  if (!shippingReadKinds.includes(kind)) throw new ShippingReadError(400, 'invalid');
  const v = object(value),
    out: ShippingReadInput = { limit: 25, filters: {} };
  const detail = kind.endsWith('/detail'),
    context = kind === 'order-context';
  names(
    v,
    detail
      ? [kind === 'packages/detail' ? 'packageId' : 'shipmentId']
      : context
        ? ['orderId', 'limit', 'cursor']
        : ['filters', 'limit', 'cursor'],
  );
  const uuid = (x: unknown): string => {
    if (!validUuid(x) || x.length !== 36) throw new ShippingReadError(400, 'invalid');
    return x;
  };
  if (!detail) {
    if (v.limit !== undefined) {
      if (![10, 25, 50].includes(v.limit as number)) throw new ShippingReadError(400, 'invalid');
      out.limit = v.limit as number;
    }
    if (v.cursor !== undefined) {
      if (typeof v.cursor !== 'string' || !/^[A-Za-z0-9_.-]{1,2048}$/u.test(v.cursor))
        throw new ShippingReadError(400, 'invalid-cursor');
      out.cursor = v.cursor;
    }
  }
  if (context) out.orderId = uuid(v.orderId);
  if (detail) {
    if (kind === 'packages/detail') out.packageId = uuid(v.packageId);
    else out.shipmentId = uuid(v.shipmentId);
  }
  if (v.filters !== undefined) {
    const f = object(v.filters),
      allowed =
        kind === 'customers/query'
          ? ['customerId']
          : kind === 'orders/query'
            ? ['orderId']
            : kind === 'packages/query'
              ? ['orderId', 'packageId', 'shipmentId', 'state']
              : ['orderId', 'shipmentId', 'state'];
    names(f, allowed);
    for (const key of ['customerId', 'orderId', 'packageId', 'shipmentId'] as const)
      if (f[key] !== undefined) out.filters[key] = uuid(f[key]);
    if (f.state !== undefined) {
      const states =
        kind === 'packages/query'
          ? ['DRAFT', 'PACKED', 'ASSIGNED_TO_SHIPMENT', 'UNPACKED']
          : ['DRAFT', 'READY', 'LOADING', 'DISPATCHED'];
      if (!states.includes(f.state as string)) throw new ShippingReadError(400, 'invalid');
      out.filters.state = f.state as string;
    }
  }
  return out;
}
const scale = 10n ** 18n;
export function shippingReadKg(v: string): bigint {
  if (
    typeof v !== 'string' ||
    v.length > 40 ||
    !/^(0|[1-9][0-9]{0,19})(\.[0-9]{1,18})?$/u.test(v) ||
    v.endsWith('\n')
  )
    return shippingUnavailable();
  const [a, b = ''] = v.split('.');
  return BigInt(a!) * scale + BigInt(b.padEnd(18, '0'));
}
function kg(v: bigint): string {
  if (v < 0n) return shippingUnavailable();
  const f = (v % scale).toString().padStart(18, '0').replace(/0+$/u, '');
  return (v / scale).toString() + (f ? '.' + f : '');
}
function entry(e: ShippingReadEntry) {
  if (
    ![e.packageId, e.reservationId, e.unitId, e.itemId].every(validUuid) ||
    !/^[1-9][0-9]{0,19}$/u.test(e.kg) ||
    e.kg.endsWith('\n')
  )
    shippingUnavailable();
  return {
    packageId: e.packageId,
    reservationId: e.reservationId,
    unitId: e.unitId,
    itemId: e.itemId,
    kg: e.kg,
  };
}
function header(d: ShippingReadDocument, kind: 'package' | 'shipment') {
  const states =
    kind === 'package'
      ? ['DRAFT', 'PACKED', 'ASSIGNED_TO_SHIPMENT', 'UNPACKED']
      : ['DRAFT', 'READY', 'LOADING', 'DISPATCHED'];
  if (
    !validUuid(d.id) ||
    !validUuid(d.orderId) ||
    !states.includes(d.state) ||
    !Number.isFinite(Date.parse(d.createdAt)) ||
    !Number.isFinite(Date.parse(d.updatedAt))
  )
    shippingUnavailable();
  return {
    ...(kind === 'package' ? { packageId: d.id } : { shipmentId: d.id }),
    orderId: d.orderId,
    state: d.state,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    ...(kind === 'package' && d.shipmentId ? { shipmentId: d.shipmentId } : {}),
  };
}
type Manifest =
  | {
      blocked: false;
      entries: ShippingReadEntry[];
      packages: ShippingReadDocument[];
      totalKg: string;
    }
  | { blocked: true; blocker: 'PACKAGE_LIMIT' | 'UNIT_LIMIT'; atLeast: number };
export class ShippingBrowserReads {
  constructor(
    private readonly store: ShippingReadStore,
    private readonly ports: ShippingReadPorts,
    private readonly admitted: (ctx: ShippingReadContext) => boolean,
  ) {}
  private guard(ctx: ShippingReadContext) {
    if (
      !this.admitted(ctx) ||
      ctx.actor.actorRole !== 'ACT-SHIP' ||
      ctx.actor.temporary === true ||
      !validUuid(ctx.actor.customerScope)
    )
      throw new ShippingReadError(404, 'not-found');
  }
  private async manifest(
    ctx: ShippingReadContext,
    d: ShippingReadDocument,
    kind: 'package' | 'shipment',
  ): Promise<Manifest> {
    const packages = kind === 'package' ? [d] : await this.store.packages(ctx, d.id);
    if (packages.length > 32) return { blocked: true, blocker: 'PACKAGE_LIMIT', atLeast: 33 };
    const entries: ShippingReadEntry[] = [];
    for (const p of packages) {
      header(p, 'package');
      if (
        p.orderId !== d.orderId ||
        (kind === 'shipment' && (p.shipmentId !== d.id || p.state !== 'ASSIGNED_TO_SHIPMENT'))
      )
        shippingUnavailable();
      const contents = await this.store.contents(ctx, p.id);
      if (contents.length > 32 || entries.length + contents.length > 32)
        return { blocked: true, blocker: 'UNIT_LIMIT', atLeast: 33 };
      if (contents.length === 0) shippingUnavailable();
      for (const e of contents) {
        if (e.packageId !== p.id) shippingUnavailable();
        entries.push(entry(e));
      }
    }
    if (
      new Set(entries.map((e) => e.unitId)).size !== entries.length ||
      new Set(entries.map((e) => e.reservationId)).size !== entries.length
    )
      shippingUnavailable();
    return {
      blocked: false,
      packages: [...packages],
      entries,
      totalKg: kg(entries.reduce((n, e) => n + shippingReadKg(e.kg), 0n)),
    };
  }
  async query(
    ctx: ShippingReadContext,
    kind: ShippingReadKind,
    input: ShippingReadInput,
    afterId?: string,
  ): Promise<unknown> {
    this.guard(ctx);
    if (kind === 'order-context') {
      const demand = await this.ports.demand(ctx, input.orderId!);
      if (!demand) throw new ShippingReadError(404, 'not-found');
      if (
        demand.orderId !== input.orderId ||
        demand.items.length > 8 ||
        new Set(demand.items.map((i) => i.itemId)).size !== demand.items.length
      )
        shippingUnavailable();
      const dispatch = await this.store.shipped(ctx, demand.orderId);
      if (dispatch.length > 10000) shippingUnavailable();
      const totals = new Map<string, bigint>();
      for (const e of dispatch) {
        if (!demand.items.some((i) => i.itemId === e.itemId)) shippingUnavailable();
        totals.set(e.itemId, (totals.get(e.itemId) ?? 0n) + shippingReadKg(e.kg));
      }
      const reservations = await this.ports.reservations(
        ctx,
        demand.orderId,
        afterId,
        input.limit + 1,
      );
      if (reservations.length > input.limit + 1) shippingUnavailable();
      const occupied = await this.store.occupied(
        ctx,
        reservations.map((r) => r.unitId),
      );
      if (occupied.length > reservations.length) shippingUnavailable();
      return {
        orderId: demand.orderId,
        confirmedAt: demand.confirmedAt,
        items: demand.items.map((i) => ({
          itemId: i.itemId,
          demandedKg: i.demandedKg,
          allowPartialShipment: i.allowPartialShipment,
          shippedKg: kg(totals.get(i.itemId) ?? 0n),
          remainingKg: kg(shippingReadKg(i.demandedKg) - (totals.get(i.itemId) ?? 0n)),
        })),
        reservations: reservations.map((r) => ({
          ...r,
          ...occupied.find((o) => o.unitId === r.unitId),
        })),
      };
    }
    if (
      kind !== 'packages/query' &&
      kind !== 'packages/detail' &&
      kind !== 'shipments/query' &&
      kind !== 'shipments/detail'
    )
      throw new ShippingReadError(400, 'invalid');
    const documentKind = kind.startsWith('packages/') ? 'package' : 'shipment';
    if (kind.endsWith('/query')) {
      const docs = await this.store.list(ctx, documentKind, input, afterId);
      if (docs.length > input.limit + 1) shippingUnavailable();
      const rows = [];
      for (const d of docs) {
        const m = await this.manifest(ctx, d, documentKind);
        rows.push({
          ...header(d, documentKind),
          ...(m.blocked
            ? { blocked: true, blocker: m.blocker, atLeast: m.atLeast }
            : {
                blocked: false,
                packageCount: m.packages.length,
                unitCount: m.entries.length,
                totalKg: m.totalKg,
              }),
        });
      }
      return rows;
    }
    const d = await this.store.document(
      ctx,
      documentKind,
      (documentKind === 'package' ? input.packageId : input.shipmentId)!,
    );
    if (!d) throw new ShippingReadError(404, 'not-found');
    const m = await this.manifest(ctx, d, documentKind),
      base = {
        ...header(d, documentKind),
        actorIssuer: d.actorIssuer,
        actorSubject: d.actorSubject,
      };
    if (m.blocked) return { ...base, blocked: true, blocker: m.blocker, atLeast: m.atLeast };
    if (documentKind === 'shipment' && d.state === 'DISPATCHED') {
      const dispatch = await this.store.dispatch(ctx, d.id),
        key = (e: ShippingReadEntry) => JSON.stringify(entry(e));
      if (
        dispatch.length < 1 ||
        dispatch.length > 32 ||
        dispatch.length !== m.entries.length ||
        [...dispatch].map(key).sort().join('\n') !== m.entries.map(key).sort().join('\n') ||
        !d.dispatchedAt ||
        !Number.isFinite(Date.parse(d.dispatchedAt)) ||
        !d.dispatchIssuer ||
        !d.dispatchSubject
      )
        shippingUnavailable();
      await this.ports.verifyDispatch(ctx, d.orderId, d.id, dispatch);
      return {
        ...base,
        blocked: false,
        packages: m.packages.map((p) => p.id),
        manifest: m.entries,
        totalKg: m.totalKg,
        dispatch: dispatch.map(entry),
        dispatchedAt: d.dispatchedAt,
        dispatchIssuer: d.dispatchIssuer,
        dispatchSubject: d.dispatchSubject,
        postingVerified: true,
      };
    }
    return {
      ...base,
      blocked: false,
      packages: m.packages.map((p) => p.id),
      manifest: m.entries,
      totalKg: m.totalKg,
    };
  }
}
