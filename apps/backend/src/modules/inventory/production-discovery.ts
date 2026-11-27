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
  internalCode?: string | null;
  productCode?: string | null;
  widthM?: string | null;
  thicknessMm?: string | null;
  lengthM?: string | null;
  grade?: string | null;
  color?: string | null;
}
export type ProductionMaterialFilters = Partial<
  Record<'internalCode' | 'kind' | 'widthM' | 'thicknessMm' | 'lengthM' | 'grade', string>
> & { unitIds?: readonly string[] };
export type ProductionSourceEvidence = Pick<
  ProductionMaterialCandidate,
  | 'unitId'
  | 'kind'
  | 'locationId'
  | 'internalCode'
  | 'productCode'
  | 'widthM'
  | 'thicknessMm'
  | 'lengthM'
  | 'grade'
  | 'color'
> & {
  physicalKg: string | null;
  physicalIssuedKg: string | null;
  custody: 'ACTIVE' | 'COMPLETED' | null;
  issuedAt: Date | null;
};
export interface InventoryProductionDiscoveryStore {
  sourceEvidence?(
    ctx: ProductionMaterialReadContext,
    productionOrderId: string,
    unitIds: readonly string[],
  ): Promise<readonly ProductionSourceEvidence[]>;
  candidates(
    ctx: ProductionMaterialReadContext,
    unitId: string | undefined,
    afterId: string | undefined,
    take: number,
    filters?: ProductionMaterialFilters,
  ): Promise<readonly ProductionMaterialCandidate[]>;
}
export class InventoryProductionDiscoveryService {
  constructor(
    private readonly store: InventoryProductionDiscoveryStore,
    private readonly canRead: (
      ctx: ProductionMaterialReadContext,
      productionOrderId: string,
    ) => boolean,
    private readonly receivingLocation?: { id: string; label: string },
  ) {}
  async sourceEvidence(
    ctx: ProductionMaterialReadContext,
    orderId: string,
    unitIds: readonly string[],
  ) {
    if (
      !this.canRead(ctx, orderId) ||
      ctx.actor.actorRole !== 'ACT-PLAN' ||
      ctx.actor.temporary === true ||
      !validUuid(ctx.actor.customerScope) ||
      !validUuid(orderId)
    )
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Planning material read admission required',
      });
    if (unitIds.length === 0) return [];
    if (
      unitIds.length > 51 ||
      unitIds.some((id) => !validUuid(id)) ||
      new Set(unitIds).size !== unitIds.length ||
      !this.store.sourceEvidence
    )
      throw new Error('Material evidence unavailable');
    const allowed = new Set(unitIds);
    const rows = await this.store.sourceEvidence(ctx, orderId, unitIds);
    if (
      rows.some((row) => !allowed.has(row.unitId) || !validUuid(row.locationId)) ||
      new Set(rows.map((row) => row.unitId)).size !== rows.length
    )
      throw new Error('Material evidence unavailable');
    return rows.map((row) => ({
      unitId: row.unitId,
      kind: row.kind,
      locationId: row.locationId,
      ...materialDetails(row, this.receivingLocation),
      ...(row.physicalKg === null ? {} : { physicalKg: Kg.parse(row.physicalKg).toString() }),
      ...(row.custody !== null && row.physicalIssuedKg !== null && row.issuedAt !== null
        ? {
            physicalIssuedKg: Kg.parse(row.physicalIssuedKg).toString(),
            custody: row.custody,
            issuedAt: row.issuedAt.toISOString(),
          }
        : {}),
    }));
  }
  async discover(
    ctx: ProductionMaterialReadContext,
    productionOrderId: string,
    unitId: string | undefined,
    afterId: string | undefined,
    take: number,
    filters?: ProductionMaterialFilters,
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
      (afterId !== undefined && !validUuid(afterId)) ||
      (filters?.unitIds !== undefined &&
        (unitId !== undefined ||
          filters.unitIds.length < 1 ||
          filters.unitIds.length > 16 ||
          filters.unitIds.some((id) => !validUuid(id)) ||
          new Set(filters.unitIds).size !== filters.unitIds.length))
    )
      throw new BusinessRejection({
        family: 'GUARD_INVARIANT',
        message: 'Invalid bounded material query',
      });
    const rows = await this.store.candidates(ctx, unitId, afterId, take, filters);
    if (rows.length > take || new Set(rows.map((r) => r.unitId)).size !== rows.length)
      throw new Error('Material evidence unavailable');
    return rows.map((r) => {
      if (
        !validUuid(r.unitId) ||
        (filters?.unitIds !== undefined && !filters.unitIds.includes(r.unitId)) ||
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
        ...materialDetails(r, this.receivingLocation),
      };
    });
  }
}
function materialDetails(
  r: Pick<
    ProductionMaterialCandidate,
    | 'locationId'
    | 'internalCode'
    | 'productCode'
    | 'widthM'
    | 'thicknessMm'
    | 'lengthM'
    | 'grade'
    | 'color'
  >,
  location?: { id: string; label: string },
) {
  return {
    ...Object.fromEntries(
      (['internalCode', 'productCode', 'grade', 'color'] as const).flatMap((key) => {
        const value = r[key];
        return typeof value === 'string' &&
          value.trim() &&
          validUnicode(value) &&
          Buffer.byteLength(value) <= 512 &&
          !/\p{Cc}/u.test(value)
          ? [[key, value]]
          : [];
      }),
    ),
    ...Object.fromEntries(
      (['widthM', 'thicknessMm', 'lengthM'] as const).flatMap((key) => {
        const value = r[key];
        return typeof value === 'string' &&
          /^(0|[1-9][0-9]{0,19})(\.[0-9]{1,18})?$/u.test(value) &&
          value === value.trim() &&
          /[1-9]/u.test(value)
          ? [[key, value]]
          : [];
      }),
    ),
    ...(location?.id === r.locationId ? { locationLabel: location.label } : {}),
  };
}
