import {
  validUnicode,
  validUuid,
  type ExecutionContext,
  type TransactionContext,
} from '@navard/shared-kernel';
import {
  InventoryReadError,
  INVENTORY_READ_STATES,
  verifyInventoryReadEvidence,
  type InventoryCandidate,
  type InventoryReadContext,
  type InventoryReadLedger,
  type InventoryReadLinks,
} from './discovery.js';

export interface InventorySalesStockContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface InventorySalesStockInput {
  kind: string;
  unitId?: string;
  internalCode?: string;
  afterId?: string;
  limit: number;
}
export interface InventorySalesStockSelection {
  kind: string;
  unitId?: string;
  afterId?: string;
  take: number;
}
export interface InventorySalesMaterialFilters {
  search?: string;
  internalCode?: string;
  widthM?: string;
  thicknessMm?: string;
  lengthM?: string;
  grade?: string;
}
export interface InventorySalesMaterial extends InventorySalesMaterialFilters {
  materialName?: string;
  productCode?: string;
  color?: string;
  locationId: string;
  locationLabel?: string;
  onHandKg: string;
  reservedKg: string;
}
export interface InventorySalesStockCandidate {
  unitId: string;
  internalCode: string | null;
  kind: string;
  state: 'AVAILABLE';
  availableKg: string;
  material?: InventorySalesMaterial;
}
export interface InventorySalesDiscoveryStore {
  salesCandidates(
    context: InventoryReadContext,
    selection: InventorySalesStockSelection,
  ): Promise<readonly InventoryCandidate[]>;
  materialCandidates?(
    context: InventoryReadContext,
    selection: InventorySalesStockSelection & InventorySalesMaterialFilters,
  ): Promise<readonly InventoryCandidate[]>;
  makeCandidates?(
    context: InventoryReadContext,
    unitIds: readonly string[],
  ): Promise<readonly InventoryCandidate[]>;
  makeSourceDetails?(
    context: InventoryReadContext,
    unitIds: readonly string[],
  ): Promise<readonly InventoryCandidate[]>;
  reservationCandidates?(
    context: InventoryReadContext,
    unitIds: readonly string[],
  ): Promise<readonly InventoryCandidate[]>;
  ledger(
    context: InventoryReadContext,
    unitIds: readonly string[],
  ): Promise<readonly InventoryReadLedger[]>;
  links(
    context: InventoryReadContext,
    unitIds: readonly string[],
  ): Promise<readonly InventoryReadLinks[]>;
}
export interface InventorySalesDiscoveryPolicy {
  /** Composition admits this exact context only during an authorized Sales order/item read. */
  canRead(context: InventorySalesStockContext): Promise<boolean>;
  canReadMake?(context: InventorySalesStockContext): boolean;
}
const kinds = ['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'];
const fail = (status: 400 | 403 | 503, error: string): never => {
  throw new InventoryReadError(status, error);
};
function materialLabel(value: string | null | undefined): string | undefined {
  return value &&
    value.trim() &&
    validUnicode(value) &&
    Buffer.byteLength(value) <= 512 &&
    !/[\u0000-\u001f\u007f-\u009f]/u.test(value)
    ? value
    : undefined;
}

/** APR-050 Sales-only projection; it does not inherit Warehouse disclosure authority. */
export class InventorySalesDiscoveryService {
  constructor(
    private readonly store: InventorySalesDiscoveryStore,
    private readonly policy: InventorySalesDiscoveryPolicy,
    private readonly receivingLocation?: { id: string; label: string },
  ) {}
  /** Exact identities only, from an admitted Sales assessment or Planning demand. */
  async checkMakeCandidates(
    context: InventorySalesStockContext,
    unitIds: readonly string[],
  ): Promise<readonly InventorySalesStockCandidate[]> {
    if (
      !['ACT-SALES', 'ACT-PLAN'].includes(context.actor.actorRole) ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      !this.policy.canReadMake?.(context)
    )
      return fail(403, 'forbidden');
    const ids = new Set(unitIds);
    if (
      unitIds.length < 1 ||
      unitIds.length > 16 ||
      unitIds.some((id) => !validUuid(id)) ||
      ids.size !== unitIds.length
    )
      return fail(400, 'invalid');
    if (!this.store.makeCandidates && !this.store.reservationCandidates)
      return fail(503, 'unavailable');
    const rows = this.store.makeCandidates
      ? await this.store.makeCandidates(context, unitIds)
      : await this.store.reservationCandidates!(context, unitIds);
    if (
      rows.length > ids.size ||
      rows.some(
        (row) =>
          !ids.has(row.unitId) ||
          row.state !== 'AVAILABLE' ||
          (row.customerScope !== '' && row.customerScope !== context.actor.customerScope),
      )
    )
      return fail(503, 'unavailable');
    return this.verified(context, rows, true);
  }
  async checkMakeSourceDetails(context: InventorySalesStockContext, unitIds: readonly string[]) {
    if (
      !['ACT-PLAN', 'ACT-SALES'].includes(context.actor.actorRole) ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      !this.policy.canReadMake?.(context)
    )
      return fail(403, 'forbidden');
    const ids = new Set(unitIds);
    if (
      !unitIds.length ||
      unitIds.length > 16 ||
      ids.size !== unitIds.length ||
      unitIds.some((id) => !validUuid(id))
    )
      return fail(400, 'invalid');
    if (!this.store.makeSourceDetails) return [];
    const rows = await this.store.makeSourceDetails(context, unitIds);
    if (
      rows.length > unitIds.length ||
      new Set(rows.map((row) => row.unitId)).size !== rows.length ||
      rows.some(
        (row) =>
          !ids.has(row.unitId) ||
          !INVENTORY_READ_STATES.includes(row.state) ||
          (row.customerScope !== '' && row.customerScope !== context.actor.customerScope),
      )
    )
      return fail(503, 'unavailable');
    return rows.map((row) => ({
      unitId: row.unitId,
      kind: row.kind,
      material: this.materialAttributes(
        row,
        row.i2InternalCode ?? row.legacyInternalCode,
        row.i2ProductNumber ?? row.legacyProductCode,
        row.i2LocationId ?? row.legacyLocationId ?? row.locationId,
      ),
    }));
  }
  async discover(
    context: InventorySalesStockContext,
    input: InventorySalesStockInput,
  ): Promise<readonly InventorySalesStockCandidate[]> {
    // Preserve caller object identity: policy checks the exact admitted Sales read context.
    if (
      context.actor.actorRole !== 'ACT-SALES' ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      !(await this.policy.canRead(context))
    )
      return fail(403, 'forbidden');
    if (
      !kinds.includes(input.kind) ||
      ![10, 25, 50].includes(input.limit) ||
      (input.unitId !== undefined && (!validUuid(input.unitId) || input.unitId.length !== 36)) ||
      (input.afterId !== undefined && (!validUuid(input.afterId) || input.afterId.length !== 36)) ||
      Object.keys(input).some(
        (key) => !['kind', 'unitId', 'internalCode', 'afterId', 'limit'].includes(key),
      )
    )
      return fail(400, 'invalid');
    if (input.internalCode !== undefined) {
      const code = input.internalCode;
      if (
        typeof code !== 'string' ||
        !validUnicode(code) ||
        !code.trim() ||
        [...code].length > 128 ||
        Buffer.byteLength(code) > 512 ||
        /[\u0000-\u001f\u007f-\u009f]/u.test(code)
      )
        return fail(400, 'invalid');
      // The original stock route retains its approved disclosure and code-search contract.
      return [];
    }
    const rows = await this.store.salesCandidates(context, {
      kind: input.kind,
      ...(input.unitId === undefined ? {} : { unitId: input.unitId }),
      ...(input.afterId === undefined ? {} : { afterId: input.afterId }),
      take: input.limit + 1,
    });
    if (
      rows.length > input.limit + 1 ||
      rows.some(
        (row) =>
          row.kind !== input.kind ||
          row.state !== 'AVAILABLE' ||
          (row.customerScope !== '' && row.customerScope !== context.actor.customerScope) ||
          (input.unitId !== undefined && row.unitId !== input.unitId) ||
          (input.afterId !== undefined && row.unitId <= input.afterId),
      )
    )
      return fail(503, 'unavailable');
    return this.verified(context, rows);
  }
  async discoverMaterials(
    context: InventorySalesStockContext,
    input: InventorySalesStockInput & InventorySalesMaterialFilters,
  ) {
    if (
      context.actor.actorRole !== 'ACT-SALES' ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      !(await this.policy.canRead(context))
    )
      return fail(403, 'forbidden');
    const { limit, ...filters } = input;
    if (
      !kinds.includes(filters.kind) ||
      ![10, 25, 50].includes(limit) ||
      (filters.unitId !== undefined && !validUuid(filters.unitId)) ||
      (filters.afterId !== undefined && !validUuid(filters.afterId)) ||
      (filters.search !== undefined &&
        (typeof filters.search !== 'string' ||
          !validUnicode(filters.search) ||
          filters.search !== filters.search.trim() ||
          !filters.search ||
          [...filters.search].length > 128 ||
          /[\p{Cc}\p{Cs}]/u.test(filters.search)))
    )
      return fail(400, 'invalid');
    if (!this.store.materialCandidates) return fail(503, 'unavailable');
    const rows = await this.store.materialCandidates(context, { ...filters, take: limit + 1 });
    if (
      rows.length > limit + 1 ||
      rows.some(
        (row) =>
          row.kind !== filters.kind ||
          row.state !== 'AVAILABLE' ||
          (row.customerScope !== '' && row.customerScope !== context.actor.customerScope) ||
          (filters.unitId !== undefined && row.unitId !== filters.unitId) ||
          (filters.afterId !== undefined && row.unitId <= filters.afterId),
      )
    )
      return fail(503, 'unavailable');
    const checked = await this.verified(context, rows, true);
    return checked.map(({ material, ...row }) => ({ ...row, ...material }));
  }
  private async verified(
    context: InventorySalesStockContext,
    rows: readonly InventoryCandidate[],
    materialDetails = false,
  ): Promise<readonly InventorySalesStockCandidate[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.unitId);
    const ledger = await this.store.ledger(context, ids);
    if (ledger.length > 10000) return fail(503, 'unavailable');
    const links = await this.store.links(context, ids);
    const evidence = new Map(rows.map((row) => [row.unitId, row]));
    return verifyInventoryReadEvidence(rows, ledger, links).map((row) => {
      const source = evidence.get(row.unitId)!;
      const material = materialDetails
        ? this.materialAttributes(
            source,
            row.internalCode,
            row.productCode ?? row.productNumber,
            row.locationId,
          )
        : undefined;
      return {
        unitId: row.unitId,
        internalCode: material?.internalCode ?? null,
        kind: row.kind,
        state: 'AVAILABLE' as const,
        availableKg: row.quantities.unreservedKg,
        ...(material
          ? {
              material: {
                ...material,
                onHandKg: row.quantities.onHandKg,
                reservedKg: row.quantities.reservedKg,
              },
            }
          : {}),
      };
    });
  }
  private materialAttributes(
    source: InventoryCandidate,
    code: string | null,
    product: string | null,
    locationId: string,
  ) {
    if (!validUuid(locationId)) return fail(503, 'unavailable');
    const internalCode = materialLabel(code);
    const materialName = materialLabel(source.salesMaterialName);
    const productCode = materialLabel(product);
    const grade = materialLabel(source.salesGrade);
    const color = materialLabel(source.salesColor);
    const locationLabel =
      this.receivingLocation?.id === locationId
        ? materialLabel(this.receivingLocation.label)
        : undefined;
    return {
      ...(internalCode ? { internalCode } : {}),
      ...(materialName ? { materialName } : {}),
      ...(productCode ? { productCode } : {}),
      ...(source.salesWidthM ? { widthM: source.salesWidthM } : {}),
      ...(source.salesThicknessMm ? { thicknessMm: source.salesThicknessMm } : {}),
      ...(source.salesLengthM ? { lengthM: source.salesLengthM } : {}),
      ...(grade ? { grade } : {}),
      ...(color ? { color } : {}),
      locationId,
      ...(locationLabel ? { locationLabel } : {}),
    };
  }
}
