import {
  BusinessRejection,
  validUuid,
  validUnicode,
  type ExecutionContext,
  type TransactionContext,
} from '@navard/shared-kernel';
import { Kg } from './quantity.js';

export interface ProductionMaterialReadContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface ProductionMaterialCandidate {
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
  hasReservation: boolean;
  hasIssue: boolean;
}
export interface InventoryProductionDiscoveryStore {
  candidates(
    ctx: ProductionMaterialReadContext,
    unitId: string | undefined,
    afterId: string | undefined,
    take: number,
  ): Promise<readonly ProductionMaterialCandidate[]>;
}
export class InventoryProductionDiscoveryService {
  constructor(
    private readonly store: InventoryProductionDiscoveryStore,
    private readonly canRead: (
      ctx: ProductionMaterialReadContext,
      productionOrderId: string,
    ) => boolean,
  ) {}
  async discover(
    ctx: ProductionMaterialReadContext,
    productionOrderId: string,
    unitId: string | undefined,
    afterId: string | undefined,
    take: number,
  ) {
    if (
      !this.canRead(ctx, productionOrderId) ||
      ctx.actor.actorRole !== 'ACT-PLAN' ||
      ctx.actor.temporary === true ||
      !validUuid(ctx.actor.customerScope) ||
      !validUuid(productionOrderId)
    )
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Planning material read admission required',
      });
    if (
      ![11, 26, 51].includes(take) ||
      (unitId !== undefined && !validUuid(unitId)) ||
      (afterId !== undefined && !validUuid(afterId))
    )
      throw new BusinessRejection({
        family: 'GUARD_INVARIANT',
        message: 'Invalid bounded material query',
      });
    const rows = await this.store.candidates(ctx, unitId, afterId, take);
    if (rows.length > take || new Set(rows.map((r) => r.unitId)).size !== rows.length)
      throw new Error('Material evidence unavailable');
    return rows.map((r) => {
      if (
        !validUuid(r.unitId) ||
        !validUuid(r.locationId) ||
        r.state !== 'AVAILABLE' ||
        (r.customerScope !== '' && r.customerScope !== ctx.actor.customerScope) ||
        r.hasReservation ||
        r.hasIssue ||
        typeof r.kind !== 'string' ||
        !validUnicode(r.kind) ||
        /\p{Cc}/u.test(r.kind) ||
        Buffer.byteLength(r.kind) < 1 ||
        Buffer.byteLength(r.kind) > 128 ||
        !Number.isInteger(r.evidenceCount) ||
        r.evidenceCount < 1 ||
        r.evidenceCount > 10000 ||
        r.balanceOnHand === null ||
        r.balanceReserved === null
      )
        throw new Error('Material evidence unavailable');
      const onHand = Kg.parse(r.onHand),
        reserved = Kg.parse(r.reserved);
      if (
        onHand.compare(Kg.zero()) <= 0 ||
        reserved.compare(Kg.zero()) !== 0 ||
        onHand.compare(Kg.parse(r.balanceOnHand)) !== 0 ||
        reserved.compare(Kg.parse(r.balanceReserved)) !== 0
      )
        throw new Error('Material evidence unavailable');
      return {
        unitId: r.unitId,
        kind: r.kind,
        locationId: r.locationId,
        state: 'AVAILABLE' as const,
        kg: onHand.toString(),
      };
    });
  }
}
