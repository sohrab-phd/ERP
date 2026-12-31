import { validUnicode, validUuid, type TransactionContext } from '@navard/shared-kernel';
import type {
  SalesContext,
  SalesStore,
  SalesOrder,
  SalesItem,
  SalesRegistration,
  SalesReview,
} from './contracts.js';

export type SalesReadKind =
  | 'customers/query'
  | 'orders/query'
  | 'orders/detail'
  | 'assessments/query'
  | 'assessments/detail'
  | 'materials/query'
  | 'stock/query';
export interface SalesReadInput {
  limit: number;
  cursor?: string;
  orderId?: string;
  assessmentId?: string;
  itemId?: string;
  filters: {
    orderId?: string;
    orderNumber?: string;
    search?: string;
    state?: string;
    itemType?: string;
    unitId?: string;
    internalCode?: string;
    sourceKind?: string;
    widthM?: string;
    thicknessMm?: string;
    lengthM?: string;
    grade?: string;
    customerSearch?: string;
  };
}
export class SalesReadError extends Error {
  constructor(
    readonly status: 400 | 404 | 503,
    readonly error: 'invalid' | 'invalid-cursor' | 'not-found' | 'unavailable',
  ) {
    super('Sales read denied');
  }
}
const invalid = (): never => {
  throw new SalesReadError(400, 'invalid');
};
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
function names(value: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid();
}
export function parseSalesRead(kind: SalesReadKind, value: unknown): SalesReadInput {
  const raw = object(value);
  const lists = [
    'customers/query',
    'orders/query',
    'assessments/query',
    'stock/query',
    'materials/query',
  ];
  const allowed =
    kind === 'customers/query' || kind === 'materials/query'
      ? ['filters', 'limit', 'cursor']
      : kind === 'orders/query'
        ? ['filters', 'limit', 'cursor']
        : kind === 'orders/detail'
          ? ['orderId']
          : kind === 'assessments/query'
            ? ['orderId', 'limit', 'cursor']
            : kind === 'assessments/detail'
              ? ['assessmentId']
              : ['orderId', 'itemId', 'filters', 'limit', 'cursor'];
  names(raw, allowed);
  const result: SalesReadInput = { limit: 25, filters: {} };
  if (lists.includes(kind)) {
    if (raw.limit !== undefined) {
      if (![10, 25, 50].includes(raw.limit as number)) invalid();
      result.limit = raw.limit as number;
    }
    if (raw.cursor !== undefined) {
      if (typeof raw.cursor !== 'string' || !/^[A-Za-z0-9_.-]{1,2048}$/u.test(raw.cursor))
        throw new SalesReadError(400, 'invalid-cursor');
      result.cursor = raw.cursor;
    }
  }
  for (const key of ['orderId', 'assessmentId', 'itemId'] as const) {
    if (allowed.includes(key)) {
      if (!validUuid(raw[key]) || raw[key].length !== 36) invalid();
      result[key] = raw[key] as string;
    }
  }
  if (Object.hasOwn(raw, 'filters')) {
    const filters = object(raw.filters);
    names(
      filters,
      kind === 'customers/query'
        ? ['customerSearch']
        : kind === 'orders/query'
          ? ['orderId', 'orderNumber', 'state', 'itemType']
          : kind === 'materials/query'
            ? [
                'unitId',
                'internalCode',
                'sourceKind',
                'widthM',
                'thicknessMm',
                'lengthM',
                'grade',
                'search',
              ]
            : ['unitId', 'internalCode', 'sourceKind'],
    );
    for (const [key, value] of Object.entries(filters)) {
      if (key.endsWith('Id')) {
        if (!validUuid(value) || value.length !== 36) invalid();
      } else if (key === 'state') {
        if (
          !['DRAFT', 'SUBMITTED', 'CONFIRMED', 'IN_PRODUCTION', 'DECLINED'].includes(
            value as string,
          )
        )
          invalid();
      } else if (key === 'itemType' || key === 'sourceKind') {
        if (!['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'].includes(value as string)) invalid();
      } else if (key === 'widthM' || key === 'thicknessMm' || key === 'lengthM') {
        if (
          typeof value !== 'string' ||
          !/^(?:0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/u.test(value) ||
          !/[1-9]/u.test(value) ||
          value !== value.trim()
        )
          invalid();
      } else if (
        typeof value !== 'string' ||
        !validUnicode(value) ||
        !value.trim() ||
        /[\u0000-\u001f\u007f-\u009f]/u.test(value) ||
        [...value].length > 128 ||
        Buffer.byteLength(value) > 512
      )
        invalid();
      Object.assign(result.filters, { [key]: value });
    }
  }
  if (kind === 'materials/query' && !result.filters.sourceKind) invalid();
  return result;
}

/** Identity-issued private query principal; transport never serializes this object. */
export interface SalesRosterPrincipal {
  readonly installationId: string;
  readonly authorityScopeId: string;
  readonly accountId: string;
  readonly personId: string;
  readonly sessionDigest: string;
}
export interface SalesBrowserReadStore extends Pick<
  SalesStore,
  'order' | 'assessment' | 'review' | 'planningAssessment'
> {
  customer?: SalesStore['customer'];
  customers(
    principal: SalesRosterPrincipal,
    tx: TransactionContext,
    afterId: string | undefined,
    take: number,
    search?: string,
  ): Promise<readonly { customerId: string; displayName: string; customerCode?: string }[]>;
  orders(
    context: SalesContext,
    input: SalesReadInput,
    afterId?: string,
  ): Promise<
    readonly {
      orderId: string;
      orderNumber?: string;
      customerCode?: string;
      createdAt?: string;
      registration?: SalesRegistration;
      review?: SalesReview;
      planningRejection?: SalesOrder['planningRejection'];
      items?: readonly SalesItem[];
      fulfillmentMode?: string;
      customerId: string;
      customerName: string;
      state: string;
      itemCount: number;
      confirmedAt?: string;
      confirmedAssessmentId?: string;
    }[]
  >;
  assessments(
    context: SalesContext,
    orderId: string,
    limit: number,
    afterId?: string,
  ): Promise<
    readonly {
      assessmentId: string;
      orderId: string;
      customerId: string;
      state: string;
      mode?: string;
      observedAt?: string;
    }[]
  >;
}
export interface SalesStockReadPort {
  recommendationMaterials?(
    context: SalesContext,
    refs: SalesRegistration['recommendations'],
  ): Promise<unknown>;

  discoverMaterials?(
    context: SalesContext,
    input: {
      kind: string;
      unitId?: string;
      internalCode?: string;
      search?: string;
      widthM?: string;
      thicknessMm?: string;
      lengthM?: string;
      grade?: string;
      afterId?: string;
      limit: number;
    },
  ): Promise<unknown>;
  discover(
    context: SalesContext,
    input: {
      kind: string;
      unitId?: string;
      internalCode?: string;
      afterId?: string;
      limit: number;
    },
  ): Promise<
    readonly {
      unitId: string;
      internalCode: string | null;
      kind: string;
      state: 'AVAILABLE';
      availableKg: string;
    }[]
  >;
}
function registrationProjection(registration: SalesRegistration) {
  return {
    revision: registration.revision,
    stage: registration.stage,
    supplyMethod: registration.supplyMethod,
    lines: registration.lines.map((line) => ({
      ...Object.fromEntries(
        [
          'id',
          'type',
          'description',
          'demandedKg',
          'requestedPieces',
          'grade',
          'deliveryInstructions',
          'allowPartialShipment',
        ]
          .filter((key) => Object.hasOwn(line, key))
          .map((key) => [key, line[key]]),
      ),
      ...(line.dimensionsMm &&
      typeof line.dimensionsMm === 'object' &&
      !Array.isArray(line.dimensionsMm)
        ? {
            dimensionsMm: Object.fromEntries(
              ['thickness', 'width', 'length']
                .filter((key) => Object.hasOwn(line.dimensionsMm as object, key))
                .map((key) => [key, (line.dimensionsMm as Record<string, unknown>)[key]]),
            ),
          }
        : {}),
    })),
    recommendations: registration.recommendations.map((row) => ({
      itemId: row.itemId,
      unitIds: [...row.unitIds],
    })),
  };
}
export class SalesBrowserReads {
  private readonly stockAdmissions = new WeakSet<object>();
  constructor(
    private readonly store: SalesBrowserReadStore,
    private readonly stock: SalesStockReadPort,
    private readonly admitted: (context: SalesContext) => boolean,
    private readonly progress?: {
      orders(
        context: SalesContext,
        orderIds: readonly string[],
      ): Promise<
        readonly {
          orderId: string;
          status: 'PLANNING' | 'READY' | 'PRODUCING' | 'BLOCKED' | 'COMPLETED' | 'CLOSED';
          coveredItemIds?: readonly string[];
          completedItems?: readonly { itemId: string; completedPieces?: string }[];
        }[]
      >;
    },
  ) {}
  private status(
    row: {
      state: string;
      registration?: SalesRegistration;
      planningRejection?: SalesOrder['planningRejection'];
      fulfillmentMode?: string;
      review?: SalesReview;
    },
    downstream?: string,
  ) {
    const code =
      row.planningRejection || row.state === 'DECLINED'
        ? 'REJECTED'
        : row.registration && row.registration.stage !== 'FINALIZED'
          ? 'REGISTERING_' + row.registration.stage
          : (downstream ??
            (row.state === 'CONFIRMED'
              ? row.fulfillmentMode === 'STOCK'
                ? 'WAITING_SHIPPING'
                : 'WAITING_PLANNING'
              : row.state === 'SUBMITTED' && row.registration?.supplyMethod === 'DELEGATE'
                ? row.review?.resolution?.decision === 'FEASIBLE'
                  ? 'WAITING_SALES_APPROVAL'
                  : row.review?.resolution?.decision === 'NOT_FEASIBLE'
                    ? 'TECHNICAL_NOT_FEASIBLE'
                    : 'WAITING_REVIEW'
                : row.state === 'IN_PRODUCTION'
                  ? 'PRODUCING'
                  : row.state));
    const labels: Record<string, string> = {
      REGISTERING_SPECIFICATIONS: 'در حال ثبت اقلام',
      REGISTERING_SUPPLY: 'بررسی موجودی و تأمین',
      REGISTERING_REVIEW: 'در انتظار تأیید نهایی',
      WAITING_PLANNING: 'در انتظار برنامه‌ریزی',
      PLANNING: 'در حال برنامه‌ریزی',
      READY: 'آماده تولید',
      PRODUCING: 'در حال تولید',
      BLOCKED: 'تولید متوقف‌شده',
      COMPLETED: 'تکمیل تولید',
      CLOSED: 'تولید خاتمه‌یافته',
      REJECTED: 'ردشده',
      WAITING_SHIPPING: 'در انتظار ارسال',
      DRAFT: 'پیش‌نویس',
      SUBMITTED: 'در انتظار تأیید',
      WAITING_REVIEW: 'در انتظار بررسی تولید',
      WAITING_SALES_APPROVAL: 'در انتظار تأیید فروش',
      TECHNICAL_NOT_FEASIBLE: 'نیازمند بازنگری مشخصات',
    };
    return {
      code,
      label: labels[code] ?? code,
      tone:
        code === 'REJECTED'
          ? 'danger'
          : code === 'BLOCKED'
            ? 'warning'
            : ['COMPLETED', 'CLOSED'].includes(code)
              ? 'success'
              : ['PRODUCING', 'READY'].includes(code)
                ? 'info'
                : 'neutral',
    };
  }
  private downstreamStatus(
    items: readonly SalesItem[] | undefined,
    progress:
      | {
          status: string;
          coveredItemIds?: readonly string[];
          completedItems?: readonly { itemId: string; completedPieces?: string }[];
        }
      | undefined,
  ): string | undefined {
    if (!progress) return undefined;
    if (
      items &&
      ['COMPLETED', 'CLOSED'].includes(progress.status) &&
      items.some((item) => {
        if (!progress.coveredItemIds?.includes(item.id)) return true;
        const actual = progress.completedItems?.find(
          (done) => done.itemId === item.id,
        )?.completedPieces;
        return (
          item.requestedPieces !== undefined &&
          actual !== undefined &&
          BigInt(actual) < BigInt(item.requestedPieces)
        );
      })
    )
      return 'WAITING_PLANNING';
    return progress.status;
  }
  stockReadAllowed(context: object): boolean {
    return this.stockAdmissions.has(context);
  }
  async query(
    context: SalesContext,
    kind: Exclude<SalesReadKind, 'customers/query'>,
    input: SalesReadInput,
    afterId?: string,
  ): Promise<unknown> {
    if (!this.admitted(context)) throw new SalesReadError(404, 'not-found');
    if (kind === 'materials/query') {
      if (!this.stock.discoverMaterials) throw new SalesReadError(503, 'unavailable');
      const { sourceKind, ...filters } = input.filters;
      this.stockAdmissions.add(context);
      try {
        return await this.stock.discoverMaterials(context, {
          ...filters,
          kind: sourceKind!,
          limit: input.limit,
          ...(afterId ? { afterId } : {}),
        });
      } finally {
        this.stockAdmissions.delete(context);
      }
    }
    if (kind === 'orders/query') {
      const rows = await this.store.orders(context, input, afterId);
      const progress =
        (await this.progress?.orders(
          context,
          rows.map((row) => row.orderId),
        )) ?? [];
      if (progress.some((p) => !rows.some((row) => row.orderId === p.orderId)))
        throw new SalesReadError(503, 'unavailable');
      return rows.map((row) => {
        const downstream = progress.find((p) => p.orderId === row.orderId);
        const status = this.downstreamStatus(row.items, downstream);
        const summary = { ...row };
        delete summary.items;
        return {
          ...summary,
          ...(row.registration
            ? {
                registration: {
                  stage: row.registration.stage,
                  revision: row.registration.revision,
                },
              }
            : {}),
          businessStatus: this.status(row, status),
        };
      });
    }
    if (kind === 'orders/detail') {
      const row = await this.store.order(context, input.orderId!);
      if (!row) throw new SalesReadError(404, 'not-found');
      const review = await this.store.review?.(context, row.id);
      const customer = await this.store.customer?.(context, row.customerId);
      const supplyAssessment = row.confirmedAssessmentId
        ? await this.store.assessment(context, row.confirmedAssessmentId)
        : await this.store.planningAssessment?.(context, row.id);
      const recommendationRefs =
        row.registration?.recommendations ??
        (supplyAssessment?.mode === 'MAKE'
          ? [
              ...new Set(
                supplyAssessment.makeCandidates?.map((candidate) => candidate.itemId) ?? [],
              ),
            ].map((itemId) => ({
              itemId,
              unitIds: (supplyAssessment.makeCandidates ?? [])
                .filter((candidate) => candidate.itemId === itemId)
                .map((candidate) => candidate.unitId),
            }))
          : []);
      const recommendationMaterials = this.stock.recommendationMaterials
        ? await this.stock.recommendationMaterials(context, recommendationRefs)
        : undefined;
      const downstream = (await this.progress?.orders(context, [row.id]))?.find(
        (p) => p.orderId === row.id,
      );
      return {
        id: row.id,
        orderNumber: row.orderNumber,
        ...(['CONFIRMED', 'IN_PRODUCTION'].includes(row.state) && supplyAssessment?.mode
          ? { supplyMethod: supplyAssessment.mode }
          : row.registration
            ? { supplyMethod: row.registration.supplyMethod }
            : supplyAssessment?.mode
              ? { supplyMethod: supplyAssessment.mode }
              : {}),
        ...(supplyAssessment ? { supplyAssessmentId: supplyAssessment.id } : {}),
        ...(recommendationMaterials ? { recommendationMaterials } : {}),
        ...(customer?.customerCode ? { customerCode: customer.customerCode } : {}),
        ...(row.createdAt ? { createdAt: row.createdAt } : {}),
        ...(row.registration
          ? {
              registration: {
                ...registrationProjection(row.registration),
                ...(recommendationMaterials ? { recommendationMaterials } : {}),
              },
            }
          : {}),
        businessStatus: this.status(
          {
            ...row,
            ...(review ? { review } : {}),
            ...(supplyAssessment?.mode ? { fulfillmentMode: supplyAssessment.mode } : {}),
          },
          this.downstreamStatus(row.items, downstream),
        ),
        ...(row.planningRejection ? { planningRejection: row.planningRejection } : {}),
        customerId: row.customerId,
        customerName: row.customerName,
        items: row.items.map((item) => ({
          id: item.id,
          type: item.type,
          description: item.description,
          ...(item.demandedKg !== undefined
            ? { demandedKg: item.demandedKg }
            : {
                requestedPieces: item.requestedPieces,
                dimensionsMm: item.dimensionsMm,
                ...(item.grade !== undefined ? { grade: item.grade } : {}),
                ...(item.deliveryInstructions !== undefined
                  ? { deliveryInstructions: item.deliveryInstructions }
                  : {}),
              }),
          allowPartialShipment: item.allowPartialShipment,
        })),
        commercialTerms: row.commercialTerms,
        state: row.state,
        ...(row.declineReason && row.declinedAt
          ? { decline: { reason: row.declineReason, decidedAt: row.declinedAt } }
          : {}),
        ...(review ? { review } : {}),
        ...(row.confirmedAt ? { confirmedAt: row.confirmedAt } : {}),
        ...(row.confirmedAssessmentId ? { confirmedAssessmentId: row.confirmedAssessmentId } : {}),
      };
    }
    if (kind === 'assessments/detail') {
      const row = await this.store.assessment(context, input.assessmentId!);
      if (!row) throw new SalesReadError(404, 'not-found');
      return {
        id: row.id,
        orderId: row.orderId,
        customerId: row.customerId,
        state: row.state,
        ...(row.mode ? { mode: row.mode } : {}),
        ...(row.selections
          ? {
              selections: row.selections.map((item) => ({
                itemId: item.itemId,
                unitIds: [...item.unitIds],
              })),
            }
          : {}),
        ...(row.stock
          ? {
              stock: row.stock.map((item) => ({
                unitId: item.unitId,
                kind: item.kind,
                state: item.state,
                availableKg: item.availableKg,
              })),
            }
          : {}),
        ...(row.observedAt ? { observedAt: row.observedAt } : {}),
        ...(row.makeCandidates ? { makeCandidates: row.makeCandidates } : {}),
        ...(row.lineMethods
          ? { lineMethods: row.lineMethods.map(({ itemId, method }) => ({ itemId, method })) }
          : {}),
      };
    }
    const order = await this.store.order(context, input.orderId!);
    if (!order) throw new SalesReadError(404, 'not-found');
    if (kind === 'assessments/query')
      return this.store.assessments(context, order.id, input.limit, afterId);
    const item = order.items.find((row) => row.id === input.itemId);
    if (!item || !['DRAFT', 'SUBMITTED'].includes(order.state))
      throw new SalesReadError(404, 'not-found');
    this.stockAdmissions.add(context);
    try {
      return await this.stock.discover(context, {
        kind: input.filters.sourceKind ?? item.type,
        limit: input.limit,
        ...(input.filters.unitId ? { unitId: input.filters.unitId } : {}),
        ...(input.filters.internalCode ? { internalCode: input.filters.internalCode } : {}),
        ...(afterId ? { afterId } : {}),
      });
    } finally {
      this.stockAdmissions.delete(context);
    }
  }
}
