import {
  isJsonObject,
  validUuid,
  validUnicode,
  type ExecutionContext,
  type TransactionContext,
  type JsonObject,
} from '@navard/shared-kernel';
import {
  validStationIdentity,
  routePredecessor,
  type ProductionOrder,
  type ProductionOperation,
} from './contracts.js';
import { ProductionReadError } from './browser-reads.js';

export const executionReadKinds = [
  'work/query',
  'work/detail',
  'materials/query',
  'activity/query',
] as const;
export type ExecutionReadKind = (typeof executionReadKinds)[number];
export interface ExecutionReadContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface ExecutionReadInput {
  limit: number;
  cursor?: string;
  productionOrderId?: string;
  operationId?: string;
  filters: {
    station?: string;
    state?: string;
    productionOrderId?: string;
    view?: string;
    operationId?: string;
  };
}
export interface ExecutionWork {
  customerId?: string;
  operationId: string;
  productionOrderId: string;
  salesOrderId: string;
  itemId: string;
  station: string;
  index: number;
  branchId?: string;
  state: string;
  orderState: string;
  predecessorComplete: boolean;
  dispatchAuthorized?: boolean;
  instruction?: JsonObject;
  blocked?: boolean;
  inputReady?: boolean;
  pendingClassification?: boolean;
}
export interface ProductionMaterialAuthorization {
  unitId: string;
  allocatedKg: string;
  consumedKg: string;
  wipKg: string;
  finalized: boolean;
}
export interface ExecutionActivity {
  id: string;
  productionOrderId: string;
  operationId?: string;
  kind: string;
  actor: { issuer: string; subject: string; role: string };
  occurredAt: string;
}
export interface ExecutionStationEvidence {
  lastBlocked?: { data: JsonObject; occurredAt: string } | null;
  operationId: string;
  instruction: JsonObject | null;
  latestEvent: {
    eventId: string;
    kind: string;
    data: JsonObject;
    occurredAt: string;
    operator?: string;
  } | null;
  arrivalRecorded: boolean;
}
export interface ExecutionReadStore {
  dispatches?(
    ctx: ExecutionReadContext,
    orderId: string,
    routeVersion: number,
  ): Promise<readonly { targetId: string; predecessorId: string; branchId: string | null }[]>;
  stationEvidence?(
    ctx: ExecutionReadContext,
    orderId: string,
    operationIds: readonly string[],
  ): Promise<readonly ExecutionStationEvidence[]>;
  stationSources?(
    ctx: ExecutionReadContext,
    orderId: string,
    source: 'ISSUED' | 'PREDECESSOR',
    previousId?: string,
  ): Promise<readonly string[]>;
  work(
    ctx: ExecutionReadContext,
    input: ExecutionReadInput,
    afterId?: string,
    allowedStations?: readonly string[],
  ): Promise<readonly ExecutionWork[]>;
  order(ctx: ExecutionReadContext, id: string): Promise<ProductionOrder | undefined>;
  operations(
    ctx: ExecutionReadContext,
    ids: readonly string[],
  ): Promise<readonly ProductionOperation[]>;
  materialAuthorization(
    ctx: ExecutionReadContext,
    id: string,
    unitIds: readonly string[],
  ): Promise<readonly ProductionMaterialAuthorization[]>;
  activity(
    ctx: ExecutionReadContext,
    id: string,
    operationIds: readonly string[],
    afterId: string | undefined,
    take: number,
  ): Promise<readonly ExecutionActivity[]>;
}
export interface ExecutionReadPorts {
  reference?(
    ctx: ExecutionReadContext,
    salesOrderId: string,
    itemId: string,
  ): Promise<
    | {
        customerName: string;
        description: string;
        type: string;
        requestedPieces?: string;
        demandedKg?: string;
        dimensionsMm?: { thickness?: string; width?: string; length?: string };
      }
    | undefined
  >;
  operatorStations?(ctx: ExecutionReadContext): Promise<readonly string[]>;
  materials(
    ctx: ExecutionReadContext,
    id: string,
    afterId: string | undefined,
    take: number,
    authorizedIds?: readonly string[],
  ): Promise<unknown>;
  activity?(
    ctx: ExecutionReadContext,
    id: string,
    operationIds: readonly string[],
    afterId: string | undefined,
    take: number,
  ): Promise<readonly ExecutionActivity[]>;
}
function invalid(): never {
  throw new ProductionReadError(400, 'invalid');
}
function unavailable(): never {
  throw new ProductionReadError(503, 'unavailable');
}
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) invalid();
  return v as Record<string, unknown>;
}
function keys(v: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(v).some((k) => !allowed.includes(k))) invalid();
}
const operationStates = ['PLANNED', 'IN_PROGRESS', 'COMPLETED'];
const orderStates = [
  'DRAFT',
  'PLANNED',
  'RELEASED',
  'IN_PROGRESS',
  'PARTIALLY_COMPLETED',
  'COMPLETED',
  'CLOSED',
];
export function parseExecutionRead(kind: ExecutionReadKind, raw: unknown): ExecutionReadInput {
  if (!executionReadKinds.includes(kind)) invalid();
  const v = object(raw),
    out: ExecutionReadInput = { limit: 25, filters: {} };
  keys(
    v,
    kind === 'work/query'
      ? ['limit', 'cursor', 'filters']
      : kind === 'work/detail'
        ? ['productionOrderId', 'operationId']
        : ['productionOrderId', 'operationId', 'limit', 'cursor'],
  );
  if (v.limit !== undefined) {
    if (!Number.isInteger(v.limit) || (v.limit as number) < 1 || (v.limit as number) > 100)
      invalid();
    out.limit = v.limit as number;
  }
  if (v.cursor !== undefined) {
    if (typeof v.cursor !== 'string' || !/^[A-Za-z0-9_.-]{1,2048}$/u.test(v.cursor)) invalid();
    out.cursor = v.cursor;
  }
  for (const key of ['productionOrderId', 'operationId'] as const)
    if (v[key] !== undefined) {
      if (!validUuid(v[key])) invalid();
      out[key] = v[key];
    }
  if (kind !== 'work/query' && !out.productionOrderId) invalid();
  if (v.filters !== undefined) {
    const f = object(v.filters);
    keys(f, ['station', 'state', 'productionOrderId', 'view', 'operationId']);
    if (f.operationId !== undefined) {
      if (!validUuid(f.operationId)) invalid();
      out.filters.operationId = f.operationId;
    }
    if (f.view !== undefined) {
      if (
        typeof f.view !== 'string' ||
        !['READY', 'ACTIVE', 'BLOCKED', 'DONE', 'WAITING'].includes(f.view)
      )
        invalid();
      out.filters.view = f.view;
    }
    if (f.station !== undefined) {
      if (!validStationIdentity(f.station)) invalid();
      out.filters.station = f.station;
    }
    if (f.state !== undefined) {
      if (!operationStates.includes(f.state as string)) invalid();
      out.filters.state = f.state as string;
    }
    if (f.productionOrderId !== undefined) {
      if (!validUuid(f.productionOrderId)) invalid();
      out.filters.productionOrderId = f.productionOrderId;
    }
  }
  return out;
}
function quantity(v: string): bigint {
  if (
    typeof v !== 'string' ||
    v.length > 40 ||
    !/^(0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/u.test(v) ||
    v.endsWith('\n')
  )
    unavailable();
  const [a, b = ''] = v.split('.');
  return BigInt(a!) * 10n ** 18n + BigInt(b.padEnd(18, '0'));
}
function text(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    Buffer.byteLength(v) <= 256 &&
    validUnicode(v) &&
    !/\p{Cc}/u.test(v)
  );
}
export class ExecutionBrowserReads {
  private readonly materialAdmissions = new WeakMap<
    TransactionContext,
    { actor: ExecutionContext; orderId: string }
  >();
  constructor(
    private readonly store: ExecutionReadStore,
    private readonly ports: ExecutionReadPorts,
    private readonly admitted: (ctx: ExecutionReadContext) => boolean,
  ) {}
  private readonly stationScopes = new WeakMap<TransactionContext, readonly string[]>();
  stationsRead(tx: TransactionContext) {
    return this.stationScopes.get(tx) ?? [];
  }
  materialReadAllowed(ctx: ExecutionReadContext, id: string): boolean {
    const a = this.materialAdmissions.get(ctx.transaction);
    return this.admitted(ctx) && a?.actor === ctx.actor && a.orderId === id;
  }
  async materialAuthorization(ctx: ExecutionReadContext, id: string, ids: readonly string[]) {
    if (
      !this.materialReadAllowed(ctx, id) ||
      ids.length > 101 ||
      ids.some((v) => !validUuid(v)) ||
      new Set(ids).size !== ids.length
    )
      throw new ProductionReadError(404, 'not-found');
    const rows = await this.store.materialAuthorization(ctx, id, ids);
    if (rows.length !== ids.length || new Set(rows.map((r) => r.unitId)).size !== rows.length)
      unavailable();
    for (const row of rows) {
      const allocated = quantity(row.allocatedKg),
        consumed = quantity(row.consumedKg),
        wip = quantity(row.wipKg);
      if (
        !ids.includes(row.unitId) ||
        consumed > (allocated > 0n ? allocated : wip) ||
        typeof row.finalized !== 'boolean'
      )
        unavailable();
    }
    return rows;
  }
  private authorize(ctx: ExecutionReadContext) {
    if (
      !this.admitted(ctx) ||
      !['ACT-OP', 'ACT-PLAN'].includes(ctx.actor.actorRole) ||
      ctx.actor.temporary === true ||
      !validUuid(ctx.actor.customerScope)
    )
      throw new ProductionReadError(404, 'not-found');
  }
  private async detail(ctx: ExecutionReadContext, id: string, operationId?: string) {
    const order = await this.store.order(ctx, id);
    if (!order) throw new ProductionReadError(404, 'not-found');
    const route = order.route;
    if (
      order.id !== id ||
      order.customerId !== ctx.actor.customerScope ||
      ![order.salesOrderId, order.itemId].every(validUuid) ||
      !orderStates.includes(order.state) ||
      !Number.isSafeInteger(order.routeVersion) ||
      order.routeVersion < 1 ||
      !Array.isArray(order.route) ||
      !route.length ||
      route.length > 16 ||
      new Set(route.map((r) => r.id)).size !== route.length
    )
      unavailable();
    const ids = route.map((r) => r.id);
    if (route.some((r) => !validUuid(r.id) || !validStationIdentity(r.station))) unavailable();
    if (operationId && !ids.includes(operationId)) throw new ProductionReadError(404, 'not-found');
    if (ctx.actor.actorRole === 'ACT-OP' && this.ports.operatorStations) {
      const station = route.find((r) => r.id === operationId)?.station;
      if (
        !station ||
        !['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED', 'COMPLETED'].includes(order.state) ||
        !(await this.ports.operatorStations(ctx)).includes(station)
      )
        throw new ProductionReadError(404, 'not-found');
      this.stationScopes.set(ctx.transaction, [station]);
    }
    const rows = await this.store.operations(ctx, ids);
    if (rows.length !== ids.length || new Set(rows.map((r) => r.id)).size !== rows.length)
      unavailable();
    const scopedIds =
      ctx.actor.actorRole === 'ACT-OP' && this.ports.operatorStations ? [operationId!] : ids;
    const evidence = new Map(
      ((await this.store.stationEvidence?.(ctx, id, scopedIds)) ?? []).map((row) => [
        row.operationId,
        row,
      ]),
    );
    const dispatches = (await this.store.dispatches?.(ctx, id, order.routeVersion)) ?? [];
    const operations = route.map((r, index) => {
      const op = rows.find((v) => v.id === r.id);
      if (
        !op ||
        op.productionOrderId !== id ||
        op.index !== index ||
        op.station !== r.station ||
        !operationStates.includes(op.state)
      )
        unavailable();
      const proof = evidence.get(op.id);
      if (proof?.instruction && !isJsonObject(proof.instruction)) unavailable();
      const blocked = proof?.latestEvent?.kind === 'BLOCKED';
      const hasInstruction = !!proof?.instruction;
      return {
        id: op.id,
        index,
        station: op.station,
        ...(r.branchId ? { branchId: r.branchId } : {}),
        state: op.state,
        predecessorComplete: rows
          .filter((p) => p.index < index && route[p.index]?.branchId === r.branchId)
          .every((p) => p.state === 'COMPLETED'),
        dispatchAuthorized: (() => {
          const previous = routePredecessor(order, op.id);
          return (
            !previous ||
            dispatches.some(
              (d) =>
                d.targetId === op.id &&
                d.predecessorId === previous.id &&
                d.branchId === (r.branchId ?? null),
            )
          );
        })(),
        ...(hasInstruction ? { instruction: proof.instruction! } : {}),
        ...(proof
          ? {
              arrivalRecorded: proof.arrivalRecorded,
              blocked,
              ...(proof.latestEvent ? { latestEvent: proof.latestEvent } : {}),
              ...(proof.lastBlocked ? { lastBlocked: proof.lastBlocked } : {}),
            }
          : {}),
      };
    });
    return {
      order: {
        id: order.id,
        salesOrderId: order.salesOrderId,
        itemId: order.itemId,
        state: order.state,
        routeVersion: order.routeVersion,
        ...(order.branches ? { branches: order.branches } : {}),
      },
      operations: operations.filter((op) => scopedIds.includes(op.id)),
      route,
    };
  }
  async query(
    ctx: ExecutionReadContext,
    kind: ExecutionReadKind,
    input: ExecutionReadInput,
    afterId?: string,
  ): Promise<unknown> {
    this.authorize(ctx);
    if (kind === 'work/query') {
      const allowed =
        this.ports.operatorStations && ctx.actor.actorRole === 'ACT-OP'
          ? await this.ports.operatorStations(ctx)
          : undefined;
      const rows = await this.store.work(ctx, input, afterId, allowed);
      return this.projectWork(ctx, rows, input.limit, allowed);
    }
    const detail = await this.detail(ctx, input.productionOrderId!, input.operationId);
    if (kind === 'work/detail') {
      let closure:
        { ready: boolean; unresolvedCustody: boolean; missingResults: boolean } | undefined;
      if (ctx.actor.actorRole === 'ACT-PLAN') {
        this.materialAdmissions.set(ctx.transaction, {
          actor: ctx.actor,
          orderId: detail.order.id,
        });
        try {
          const sources = await this.ports.materials(ctx, detail.order.id, undefined, 101);
          if (!Array.isArray(sources)) unavailable();
          const missingResults = detail.operations.some(
            (op) =>
              op.state !== 'COMPLETED' || (op.instruction && op.latestEvent?.kind !== 'RESULT'),
          );
          closure = {
            ready: !sources.length && !missingResults,
            unresolvedCustody: !!sources.length,
            missingResults,
          };
        } finally {
          this.materialAdmissions.delete(ctx.transaction);
        }
      }
      return {
        order: {
          ...detail.order,
          ...(await this.ports.reference?.(ctx, detail.order.salesOrderId, detail.order.itemId)),
        },
        operations: detail.operations,
        ...(closure ? { closure } : {}),
      };
    }
    if (kind === 'materials/query') {
      let authorizedIds: readonly string[] | undefined;
      if (ctx.actor.actorRole === 'ACT-OP' && this.ports.operatorStations) {
        const operation = detail.operations[0];
        if (
          !operation?.instruction ||
          !operation.predecessorComplete ||
          !operation.dispatchAuthorized ||
          !this.store.stationSources
        )
          return [];
        const raw = operation.instruction.input;
        if (
          raw === undefined ||
          !isJsonObject(raw) ||
          (raw.kind !== 'ISSUED' && raw.kind !== 'PREDECESSOR')
        )
          unavailable();
        const previous = routePredecessor({ route: detail.route }, operation.id);
        if (raw.kind === 'PREDECESSOR' && !previous) return [];
        const candidates = await this.store.stationSources(
          ctx,
          detail.order.id,
          raw.kind,
          previous?.id,
        );
        const filter = Array.isArray(raw.unitIds) ? (raw.unitIds as readonly unknown[]) : undefined;
        authorizedIds = candidates.filter((id) => !filter || filter.includes(id));
        if (!authorizedIds.length) return [];
      }
      this.materialAdmissions.set(ctx.transaction, { actor: ctx.actor, orderId: detail.order.id });
      try {
        return await this.ports.materials(
          ctx,
          detail.order.id,
          afterId,
          input.limit + 1,
          authorizedIds,
        );
      } finally {
        this.materialAdmissions.delete(ctx.transaction);
      }
    }
    if (kind !== 'activity/query') invalid();
    return this.activity(ctx, detail, input, afterId);
  }
  async projectWork(
    ctx: ExecutionReadContext,
    rows: readonly ExecutionWork[],
    limit: number,
    allowed?: readonly string[],
  ) {
    this.authorize(ctx);
    if (rows.length > limit + 1 || new Set(rows.map((r) => r.operationId)).size !== rows.length)
      unavailable();
    for (const row of rows)
      if (
        ![row.operationId, row.productionOrderId, row.salesOrderId, row.itemId].every(validUuid) ||
        !validStationIdentity(row.station) ||
        (row.customerId !== undefined && row.customerId !== ctx.actor.customerScope) ||
        (allowed !== undefined && !allowed.includes(row.station)) ||
        (row.instruction != null && !isJsonObject(row.instruction)) ||
        !Number.isInteger(row.index) ||
        row.index < 0 ||
        row.index > 15 ||
        !operationStates.includes(row.state) ||
        !orderStates.includes(row.orderState) ||
        typeof row.predecessorComplete !== 'boolean' ||
        (row.dispatchAuthorized !== undefined && typeof row.dispatchAuthorized !== 'boolean') ||
        (row.pendingClassification !== undefined && typeof row.pendingClassification !== 'boolean')
      )
        unavailable();
    if (ctx.actor.actorRole === 'ACT-OP')
      this.stationScopes.set(ctx.transaction, [
        ...new Set([...this.stationsRead(ctx.transaction), ...rows.map((row) => row.station)]),
      ]);
    return Promise.all(
      rows.map(async ({ instruction, branchId, ...r }) => ({
        ...r,
        dispatchAuthorized: r.dispatchAuthorized === true,
        ...(branchId ? { branchId } : {}),
        ...(await this.ports.reference?.(ctx, r.salesOrderId, r.itemId)),
        ...(instruction ? { instruction } : {}),
      })),
    );
  }
  private async activity(
    ctx: ExecutionReadContext,
    detail: Awaited<ReturnType<ExecutionBrowserReads['detail']>>,
    input: ExecutionReadInput,
    afterId?: string,
  ) {
    const ids = input.operationId ? [input.operationId] : detail.operations.map((op) => op.id);
    const sources = await this.store.activity(ctx, detail.order.id, ids, afterId, input.limit + 1);
    const audits =
      (await this.ports.activity?.(ctx, detail.order.id, ids, afterId, input.limit + 1)) ?? [];
    if (sources.length > input.limit + 1 || audits.length > input.limit + 1) unavailable();
    const rows = [...sources, ...audits]
      .filter(
        (row) =>
          ctx.actor.actorRole !== 'ACT-OP' ||
          !this.ports.operatorStations ||
          row.operationId ||
          detail.operations[0]?.index === 0,
      )
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (new Set(rows.map((r) => r.id)).size !== rows.length) unavailable();
    for (const row of rows)
      if (
        !validUuid(row.id) ||
        row.productionOrderId !== detail.order.id ||
        (row.operationId !== undefined && !ids.includes(row.operationId)) ||
        !text(row.kind) ||
        !text(row.actor?.issuer) ||
        !text(row.actor?.subject) ||
        !['ACT-OP', 'ACT-PLAN'].includes(row.actor?.role) ||
        typeof row.occurredAt !== 'string' ||
        !Number.isFinite(Date.parse(row.occurredAt)) ||
        (afterId !== undefined && row.id <= afterId)
      )
        unavailable();
    return rows.slice(0, input.limit + 1);
  }
}
