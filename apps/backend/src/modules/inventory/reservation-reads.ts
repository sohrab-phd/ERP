import { validUuid, type ExecutionContext, type TransactionContext } from '@navard/shared-kernel';
import { Kg } from './quantity.js';
import {
  verifyInventoryReadEvidence,
  type InventoryCandidate,
  type InventoryReadLedger,
  type InventoryReadLinks,
} from './discovery.js';

export type ReservationReadKind = 'query' | 'detail' | 'order-context' | 'stock/query';
export interface ReservationReadContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface ReservationReadInput {
  limit: number;
  cursor?: string;
  reservationId?: string;
  orderId?: string;
  itemId?: string;
  filters: { orderId?: string; state?: 'REQUESTED' | 'ACTIVE' | 'CONSUMED' };
}
export interface ReservationReadRow {
  reservationId: string;
  customerId: string;
  orderId: string;
  itemId: string;
  unitId: string;
  kg: string;
  state: 'REQUESTED' | 'ACTIVE' | 'CONSUMED';
  confirmedAt: string;
  requestedAt: string;
  activatedAt?: string;
  consumedAt?: string;
  dispatchId?: string;
}
export interface ReservationReadDemand {
  orderId: string;
  customerId: string;
  confirmedAssessmentId: string;
  confirmedAt: string;
  items: readonly {
    id: string;
    type: string;
    description: string;
    demandedKg: string;
    allowPartialShipment: boolean;
  }[];
  selections: readonly { itemId: string; unitIds: readonly string[] }[];
}
export interface ReservationReadStore {
  list(
    context: ReservationReadContext,
    input: ReservationReadInput,
    afterId?: string,
  ): Promise<readonly ReservationReadRow[]>;
  detail(context: ReservationReadContext, id: string): Promise<ReservationReadRow | undefined>;
  totals(
    context: ReservationReadContext,
    orderId: string,
  ): Promise<readonly { itemId: string; requestedTotalKg: string }[]>;
}
export interface ReservationStockReadPort {
  candidates(
    context: ReservationReadContext,
    ids: readonly string[],
  ): Promise<readonly InventoryCandidate[]>;
  ledger(
    context: ReservationReadContext,
    ids: readonly string[],
  ): Promise<readonly InventoryReadLedger[]>;
  links(
    context: ReservationReadContext,
    ids: readonly string[],
  ): Promise<readonly InventoryReadLinks[]>;
}
export class ReservationReadError extends Error {
  constructor(
    readonly status: 400 | 404 | 503,
    readonly error: 'invalid' | 'invalid-cursor' | 'not-found' | 'unavailable',
  ) {
    super('Reservation read unavailable');
  }
}
const fail = (status: 400 | 404 | 503, error: 'invalid' | 'not-found' | 'unavailable'): never => {
  throw new ReservationReadError(status, error);
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(400, 'invalid');
  return value as Record<string, unknown>;
}
function names(value: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(value).some((k) => !keys.includes(k))) fail(400, 'invalid');
}
export function parseReservationRead(
  kind: ReservationReadKind,
  value: unknown,
): ReservationReadInput {
  const raw = record(value),
    input: ReservationReadInput = { limit: 25, filters: {} };
  const keys =
    kind === 'query'
      ? ['filters', 'limit', 'cursor']
      : kind === 'detail'
        ? ['reservationId']
        : kind === 'order-context'
          ? ['orderId']
          : ['orderId', 'itemId'];
  names(raw, keys);
  if (kind === 'query') {
    if (raw.limit !== undefined) {
      if (![10, 25, 50].includes(raw.limit as number)) fail(400, 'invalid');
      input.limit = raw.limit as number;
    }
    if (raw.cursor !== undefined) {
      if (typeof raw.cursor !== 'string' || !/^[A-Za-z0-9_.-]{1,2048}$/u.test(raw.cursor))
        throw new ReservationReadError(400, 'invalid-cursor');
      input.cursor = raw.cursor;
    }
    if (raw.filters !== undefined) {
      const filters = record(raw.filters);
      names(filters, ['orderId', 'state']);
      if (filters.orderId !== undefined) {
        if (!validUuid(filters.orderId) || filters.orderId.length !== 36) fail(400, 'invalid');
        input.filters.orderId = filters.orderId as string;
      }
      if (filters.state !== undefined) {
        if (!['REQUESTED', 'ACTIVE', 'CONSUMED'].includes(filters.state as string))
          fail(400, 'invalid');
        input.filters.state = filters.state as 'REQUESTED' | 'ACTIVE' | 'CONSUMED';
      }
    }
  }
  for (const key of ['reservationId', 'orderId', 'itemId'] as const)
    if (keys.includes(key)) {
      if (!validUuid(raw[key]) || raw[key].length !== 36) fail(400, 'invalid');
      input[key] = raw[key] as string;
    }
  return input;
}
function whitelist(row: ReservationReadRow, detail: boolean) {
  return {
    reservationId: row.reservationId,
    orderId: row.orderId,
    itemId: row.itemId,
    unitId: row.unitId,
    kg: row.kg,
    state: row.state,
    requestedAt: row.requestedAt,
    ...(row.activatedAt ? { activatedAt: row.activatedAt } : {}),
    ...(row.consumedAt ? { consumedAt: row.consumedAt } : {}),
    ...(detail
      ? {
          customerId: row.customerId,
          confirmedAt: row.confirmedAt,
          ...(row.dispatchId ? { dispatchId: row.dispatchId } : {}),
        }
      : {}),
  };
}
/** Read-only owner projection; admission is private to the composed snapshot. */
export class ReservationBrowserReads {
  constructor(
    private readonly store: ReservationReadStore,
    private readonly demand: (
      ctx: ReservationReadContext,
      id: string,
    ) => Promise<ReservationReadDemand | undefined>,
    private readonly stock: ReservationStockReadPort,
    private readonly admitted: (ctx: ReservationReadContext) => boolean,
  ) {}
  async query(
    ctx: ReservationReadContext,
    kind: ReservationReadKind,
    input: ReservationReadInput,
    afterId?: string,
  ): Promise<unknown> {
    if (
      !this.admitted(ctx) ||
      ctx.actor.actorRole !== 'ACT-SALES' ||
      !validUuid(ctx.actor.customerScope) ||
      ctx.actor.temporary === true
    )
      return fail(404, 'not-found');
    if (kind === 'query')
      return (await this.store.list(ctx, input, afterId)).map((row) => whitelist(row, false));
    if (kind === 'detail') {
      const row = await this.store.detail(ctx, input.reservationId!);
      if (!row) return fail(404, 'not-found');
      return whitelist(row, true);
    }
    const demand = await this.demand(ctx, input.orderId!);
    if (!demand || demand.customerId !== ctx.actor.customerScope) return fail(404, 'not-found');
    const selected = demand.selections.flatMap((s) => s.unitIds);
    if (
      demand.items.length < 1 ||
      demand.items.length > 8 ||
      selected.length > 16 ||
      new Set(selected).size !== selected.length
    )
      return fail(503, 'unavailable');
    if (kind === 'order-context') {
      const totals = await this.store.totals(ctx, demand.orderId);
      if (
        totals.length > demand.items.length ||
        totals.some((t) => !demand.items.some((i) => i.id === t.itemId))
      )
        return fail(503, 'unavailable');
      return {
        orderId: demand.orderId,
        customerId: demand.customerId,
        confirmedAssessmentId: demand.confirmedAssessmentId,
        confirmedAt: demand.confirmedAt,
        items: demand.items.map((item) => {
          const total = Kg.parse(totals.find((t) => t.itemId === item.id)?.requestedTotalKg ?? '0');
          const remaining = Kg.parse(item.demandedKg).subtract(total);
          if (total.compare(Kg.zero()) < 0 || remaining.compare(Kg.zero()) < 0)
            return fail(503, 'unavailable');
          const selection = demand.selections.find((s) => s.itemId === item.id);
          if (!selection) return fail(503, 'unavailable');
          return {
            itemId: item.id,
            type: item.type,
            description: item.description,
            demandedKg: item.demandedKg,
            allowPartialShipment: item.allowPartialShipment,
            selectedUnitIds: [...selection.unitIds],
            requestedTotalKg: total.toString(),
            remainingRequestKg: remaining.toString(),
          };
        }),
      };
    }
    const item = demand.items.find((i) => i.id === input.itemId),
      selection = demand.selections.find((s) => s.itemId === input.itemId);
    if (!item || !selection) return fail(404, 'not-found');
    const rows = await this.stock.candidates(ctx, selection.unitIds);
    if (
      rows.length > selection.unitIds.length ||
      rows.some(
        (r) =>
          !selection.unitIds.includes(r.unitId) ||
          r.kind !== item.type ||
          r.state !== 'AVAILABLE' ||
          (r.customerScope !== '' && r.customerScope !== ctx.actor.customerScope),
      )
    )
      return fail(503, 'unavailable');
    const ids = rows.map((r) => r.unitId);
    const ledger = ids.length ? await this.stock.ledger(ctx, ids) : [];
    if (ledger.length > 10000) return fail(503, 'unavailable');
    const links = ids.length ? await this.stock.links(ctx, ids) : [];
    const verified = verifyInventoryReadEvidence(rows, ledger, links);
    return selection.unitIds.map((unitId) => {
      const row = verified.find((r) => r.unitId === unitId);
      return row
        ? {
            unitId,
            kind: row.kind,
            internalCode: null,
            availability: 'AVAILABLE',
            availableKg: row.quantities.unreservedKg,
          }
        : { unitId, internalCode: null, availability: 'UNAVAILABLE' };
    });
  }
}
