import {
  BusinessRejection,
  validUuid,
  validUnicode,
  type ExecutionContext,
  type TransactionContext,
} from '@navard/shared-kernel';
import { Kg } from './quantity.js';
export interface InventoryExecutionContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface InventoryExecutionAuthorization {
  unitId: string;
  allocatedKg: string;
  consumedKg: string;
  wipKg: string;
  finalized: boolean;
}
export interface InventoryExecutionCandidate {
  internalCode?: string;
  productCode?: string;
  unitId: string;
  kind: string;
  locationId: string;
  state: string;
  customerScope: string;
  onHand: string;
  reserved: string;
  balanceOnHand: string | null;
  balanceReserved: string | null;
  evidenceCount: number;
  source: 'ISSUED' | 'WIP';
  originKg: string | null;
  hasReservation: boolean;
}
export interface InventoryExecutionReadStore {
  candidates(
    ctx: InventoryExecutionContext,
    orderId: string,
    afterId: string | undefined,
    take: number,
    authorizedIds?: readonly string[],
  ): Promise<readonly InventoryExecutionCandidate[]>;
}
/** Inventory alone reads physical issue/stock/origin evidence; Production supplies its authorization facts. */
export class InventoryExecutionReadService {
  constructor(
    private readonly store: InventoryExecutionReadStore,
    private readonly authorization: (
      ctx: InventoryExecutionContext,
      orderId: string,
      unitIds: readonly string[],
    ) => Promise<readonly InventoryExecutionAuthorization[]>,
    private readonly canRead: (ctx: InventoryExecutionContext, orderId: string) => boolean,
  ) {}
  async discover(
    ctx: InventoryExecutionContext,
    orderId: string,
    afterId: string | undefined,
    take: number,
    authorizedIds?: readonly string[],
  ) {
    if (
      !this.canRead(ctx, orderId) ||
      !['ACT-OP', 'ACT-PLAN'].includes(ctx.actor.actorRole) ||
      ctx.actor.temporary === true ||
      !validUuid(ctx.actor.customerScope) ||
      !validUuid(orderId)
    )
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Execution material read admission required',
      });
    if (
      !Number.isInteger(take) ||
      take < 2 ||
      take > 101 ||
      (afterId !== undefined && !validUuid(afterId))
    )
      throw new BusinessRejection({
        family: 'GUARD_INVARIANT',
        message: 'Invalid bounded material query',
      });
    if (authorizedIds && (authorizedIds.length > 101 || authorizedIds.some((id) => !validUuid(id))))
      throw new Error('Invalid station material admission');
    const rows = await this.store.candidates(ctx, orderId, afterId, take, authorizedIds);
    if (rows.length > take || new Set(rows.map((r) => r.unitId)).size !== rows.length)
      throw new Error('Execution material evidence unavailable');
    const authorizations = await this.authorization(
      ctx,
      orderId,
      rows.map((r) => r.unitId),
    );
    if (
      authorizations.length !== rows.length ||
      new Set(authorizations.map((r) => r.unitId)).size !== rows.length
    )
      throw new Error('Execution material evidence unavailable');
    return rows.map((row) => {
      const a = authorizations.find((v) => v.unitId === row.unitId);
      if (
        !a ||
        !validUuid(row.unitId) ||
        !validUuid(row.locationId) ||
        !['ISSUED_TO_PRODUCTION', 'PARTIALLY_CONSUMED'].includes(row.state) ||
        (row.customerScope !== '' && row.customerScope !== ctx.actor.customerScope) ||
        typeof row.kind !== 'string' ||
        !row.kind.length ||
        Buffer.byteLength(row.kind) > 128 ||
        !validUnicode(row.kind) ||
        /\p{Cc}/u.test(row.kind) ||
        !['ISSUED', 'WIP'].includes(row.source) ||
        !Number.isInteger(row.evidenceCount) ||
        row.evidenceCount < 1 ||
        row.evidenceCount > 10000 ||
        row.balanceOnHand === null ||
        row.balanceReserved === null ||
        row.hasReservation ||
        typeof a.finalized !== 'boolean'
      )
        throw new Error('Execution material evidence unavailable');
      const onHand = Kg.parse(row.onHand),
        reserved = Kg.parse(row.reserved),
        allocated = Kg.parse(a.allocatedKg),
        consumed = Kg.parse(a.consumedKg),
        wip = Kg.parse(a.wipKg);
      if (
        onHand.compare(Kg.zero()) <= 0 ||
        reserved.compare(Kg.zero()) !== 0 ||
        onHand.compare(Kg.parse(row.balanceOnHand)) !== 0 ||
        reserved.compare(Kg.parse(row.balanceReserved)) !== 0 ||
        allocated.compare(Kg.zero()) < 0 ||
        consumed.compare(Kg.zero()) < 0 ||
        wip.compare(Kg.zero()) < 0
      )
        throw new Error('Execution material evidence unavailable');
      if (
        row.source === 'WIP' &&
        (row.originKg === null ||
          Kg.parse(row.originKg).compare(wip) !== 0 ||
          wip.compare(Kg.zero()) <= 0 ||
          a.finalized)
      )
        throw new Error('Execution WIP evidence unavailable');
      const limit = allocated.compare(Kg.zero()) > 0 ? allocated : wip;
      if (limit.compare(Kg.zero()) <= 0 || consumed.compare(limit) > 0)
        throw new Error('Execution material authorization unavailable');
      const remaining = limit.subtract(consumed);
      return {
        unitId: row.unitId,
        kind: row.kind,
        locationId: row.locationId,
        state: row.state,
        source: row.source,
        kg: onHand.toString(),
        ...(row.internalCode ? { internalCode: row.internalCode } : {}),
        ...(row.productCode ? { productCode: row.productCode } : {}),
        remainingAuthorizedKg: (remaining.compare(onHand) < 0 ? remaining : onHand).toString(),
        canFinalize:
          row.source === 'WIP' &&
          consumed.compare(Kg.zero()) === 0 &&
          onHand.compare(wip) === 0 &&
          !a.finalized,
      };
    });
  }
}
