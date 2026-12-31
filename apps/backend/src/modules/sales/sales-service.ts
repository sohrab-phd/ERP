import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import {
  BusinessRejection,
  TechnicalError,
  canonicalJson,
  freezeJson,
  isJsonObject,
  parseBoundedJson,
  validUnicode,
  validUuid,
  validIdempotencyKey,
  validateContext,
  type CommandContract,
  type CommandDecision,
  type CommandRequest,
  type ExecutionContext,
  type GuardFamily,
  type JsonObject,
  type JsonValue,
  type TransactionContext,
} from '@navard/shared-kernel';
import {
  salesTypes,
  reviewCategories,
  feasibilityDecisions,
  type ReviewCategory,
  type FeasibilityDecision,
  type SalesType,
  type SalesContext,
  type SalesItem,
  type LegacySalesItem,
  type PieceSalesItem,
  type SalesOrder,
  type FulfillmentAssessment,
  type MakeCandidate,
  type SalesStore,
  type SalesPolicy,
  type InventorySalesPort,
  type StockSelection,
  type StockView,
  type SalesRegistration,
  type SourceMaterialDetail,
  type ReservationDemandView,
  type ReservationReadDemand,
  type ReservationCompetitor,
  type ProductionDemandView,
  type PlanningDemandFilters,
} from './contracts.js';

const commands = [
  'InitializeSalesRegistration',
  'SaveSalesRegistration',
  'FinalizeSalesRegistration',
  'DiscardSalesRegistration',
  'CreateSalesCustomer',
  'DraftSalesOrder',
  'ApproveMakeDemand',
  'SubmitSalesOrder',
  'DraftFulfillmentAssessment',
  'RecordFulfillmentStock',
  'RecordFulfillmentMake',
  'RecordFulfillmentMixed',
  'ConfirmSalesOrder',
  'DeclineSalesOrder',
  'ReferSalesOrder',
  'ResolveSalesOrderReview',
  'RejectPlanningOrder',
] as const;
const itemNames = ['id', 'type', 'description', 'allowPartialShipment'];
const pieceFields = ['requestedPieces', 'dimensionsMm', 'grade', 'deliveryInstructions'];
const dimensions = ['thickness', 'width', 'length'] as const;
function reject(family: GuardFamily, message: string): never {
  throw new BusinessRejection({ family, message });
}
function names(object: JsonObject, allowed: readonly string[]): void {
  if (Object.keys(object).some((name) => !allowed.includes(name)))
    reject('GUARD_INVARIANT', 'Unexpected Sales field');
}
function decisionReason(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    !validUnicode(value) ||
    /[\u0000-\u001f\u007f-\u009f]/u.test(value) ||
    [...value].length > 240
  )
    reject('GUARD_INVARIANT', 'Invalid Sales decision reason');
  return value.trim();
}
function text(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    !validUnicode(value) ||
    /[\u0000-\u001f\u007f]/u.test(value) ||
    Buffer.byteLength(value, 'utf8') > 128
  )
    reject('GUARD_INVARIANT', 'Invalid Sales customer name');
}
function description(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    !validUnicode(value) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value) ||
    [...value].length > 2000
  )
    reject('GUARD_INVARIANT', 'Invalid Sales description');
}
function wholeKg(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,19}$/u.test(value) || value.endsWith('\n'))
    reject('GUARD_INVARIANT', 'Demand must be a positive whole-kg string');
}
function legacyItems(items: readonly SalesItem[]): items is readonly LegacySalesItem[] {
  return items.every((item) => item.demandedKg !== undefined);
}
function pieceDemand(
  raw: JsonObject,
  type: SalesType,
): Omit<PieceSalesItem, keyof SalesItemBaseProjection> {
  const { requestedPieces, dimensionsMm, grade, deliveryInstructions } = raw;
  if (
    typeof requestedPieces !== 'string' ||
    !/^[1-9][0-9]{0,19}$/u.test(requestedPieces) ||
    requestedPieces.endsWith('\n')
  )
    reject('GUARD_INVARIANT', 'Demand pieces must be a positive integer string');
  if (dimensionsMm === undefined || !isJsonObject(dimensionsMm))
    reject('GUARD_INVARIANT', 'Invalid demand dimensions');
  const allowed =
    type === 'SHEET' || type === 'COIL'
      ? dimensions
      : type === 'ANGLE' || type === 'BEAM'
        ? ['length']
        : [];
  names(dimensionsMm, allowed);
  const required =
    type === 'SHEET' ? dimensions : type === 'COIL' ? (['thickness', 'width'] as const) : [];
  if (required.some((field) => !Object.hasOwn(dimensionsMm, field)))
    reject('GUARD_INVARIANT', 'Required demand dimensions are missing');
  const exact: PieceSalesItem['dimensionsMm'] = {};
  for (const name of dimensions) {
    if (!Object.hasOwn(dimensionsMm, name)) continue;
    const value = dimensionsMm[name];
    if (
      typeof value !== 'string' ||
      !/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,6})?$/u.test(value) ||
      value.endsWith('\n') ||
      !/[1-9]/u.test(value)
    )
      reject('GUARD_INVARIANT', 'Demand dimensions must be positive exact millimetres');
    exact[name] = value;
  }
  if (
    grade !== undefined &&
    (typeof grade !== 'string' ||
      !grade.trim() ||
      !validUnicode(grade) ||
      /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(grade) ||
      Buffer.byteLength(grade) > 128)
  )
    reject('GUARD_INVARIANT', 'Invalid demand grade');
  if (
    deliveryInstructions !== undefined &&
    (typeof deliveryInstructions !== 'string' ||
      !deliveryInstructions.trim() ||
      !validUnicode(deliveryInstructions) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(deliveryInstructions) ||
      [...deliveryInstructions].length > 1000)
  )
    reject('GUARD_INVARIANT', 'Invalid delivery instructions');
  return {
    requestedPieces,
    dimensionsMm: Object.freeze(exact),
    ...(typeof grade === 'string' ? { grade } : {}),
    ...(typeof deliveryInstructions === 'string' ? { deliveryInstructions } : {}),
  };
}
type SalesItemBaseProjection = Pick<
  SalesItem,
  'id' | 'type' | 'description' | 'allowPartialShipment'
>;
export function parseSalesOrderInput(payload: JsonObject): {
  customerId: string;
  items: readonly SalesItem[];
} {
  names(payload, ['customerId', 'items']);
  if (
    !validUuid(payload.customerId) ||
    !Array.isArray(payload.items) ||
    payload.items.length === 0 ||
    payload.items.length > 8
  )
    reject('GUARD_INVARIANT', 'Invalid Sales demand');
  const ids = new Set<string>();
  const items: SalesItem[] = [];
  for (const raw of payload.items as readonly JsonValue[]) {
    if (!isJsonObject(raw)) reject('GUARD_INVARIANT', 'Invalid Sales item');
    const byMass = Object.hasOwn(raw, 'demandedKg');
    names(raw, [...itemNames, ...(byMass ? ['demandedKg'] : pieceFields)]);
    if (
      !validUuid(raw.id) ||
      ids.has(raw.id) ||
      typeof raw.type !== 'string' ||
      !salesTypes.includes(raw.type as SalesType) ||
      typeof raw.allowPartialShipment !== 'boolean'
    )
      reject('GUARD_INVARIANT', 'Invalid Sales item');
    description(raw.description);
    ids.add(raw.id);
    const base = {
      id: raw.id,
      type: raw.type as SalesType,
      description: raw.description,
      allowPartialShipment: raw.allowPartialShipment,
    };
    if (byMass) {
      wholeKg(raw.demandedKg);
      items.push(Object.freeze({ ...base, demandedKg: raw.demandedKg }));
    } else items.push(Object.freeze({ ...base, ...pieceDemand(raw, base.type) }));
  }
  return Object.freeze({ customerId: payload.customerId, items: Object.freeze(items) });
}
export function parseStockSelections(payload: JsonObject): readonly StockSelection[] {
  names(payload, ['selections']);
  if (
    !Array.isArray(payload.selections) ||
    payload.selections.length === 0 ||
    payload.selections.length > 8
  )
    reject('GUARD_INVARIANT', 'Invalid stock selections');
  const itemIds = new Set<string>();
  const unitIds = new Set<string>();
  const selections: StockSelection[] = [];
  for (const raw of payload.selections as readonly JsonValue[]) {
    if (!isJsonObject(raw)) reject('GUARD_INVARIANT', 'Invalid stock selection');
    names(raw, ['itemId', 'unitIds']);
    if (
      !validUuid(raw.itemId) ||
      itemIds.has(raw.itemId) ||
      !Array.isArray(raw.unitIds) ||
      raw.unitIds.length === 0 ||
      raw.unitIds.length > 16
    )
      reject('GUARD_INVARIANT', 'Invalid stock selection');
    itemIds.add(raw.itemId);
    const selected: string[] = [];
    for (const unitId of raw.unitIds) {
      if (!validUuid(unitId) || unitIds.has(unitId))
        reject('GUARD_INVARIANT', 'Unit cannot cover multiple demand items');
      unitIds.add(unitId);
      selected.push(unitId);
    }
    selections.push(Object.freeze({ itemId: raw.itemId, unitIds: Object.freeze(selected.sort()) }));
  }
  if (unitIds.size > 16) reject('GUARD_INVARIANT', 'Too many selected stock units');
  return Object.freeze(selections.sort((a, b) => a.itemId.localeCompare(b.itemId)));
}
function parseMakeCandidates(
  payload: JsonObject,
  order: SalesOrder,
): Omit<MakeCandidate, 'availableKg'>[] {
  names(payload, ['candidates']);
  if (payload.candidates === undefined) return [];
  if (
    !Array.isArray(payload.candidates) ||
    payload.candidates.length < 1 ||
    payload.candidates.length > 16
  )
    reject('GUARD_INVARIANT', 'Invalid MAKE source candidates');
  const itemIds = new Set(order.items.map((item) => item.id));
  const proposedPairs = new Set<string>();
  return (payload.candidates as readonly JsonValue[]).map((row) => {
    if (!isJsonObject(row)) reject('GUARD_INVARIANT', 'Invalid MAKE source candidate');
    names(row, ['itemId', 'unitId', 'kind']);
    if (
      !validUuid(row.itemId) ||
      !itemIds.has(row.itemId) ||
      !validUuid(row.unitId) ||
      !salesTypes.includes(row.kind as SalesType)
    )
      reject('GUARD_INVARIANT', 'Invalid MAKE source candidate');
    const key = row.itemId + '/' + row.unitId;
    if (proposedPairs.has(key)) reject('GUARD_INVARIANT', 'Duplicate MAKE source candidate');
    proposedPairs.add(key);
    return { itemId: row.itemId, unitId: row.unitId, kind: row.kind as SalesType };
  });
}
function snapshot(supplied: SalesContext): SalesContext {
  validateContext(supplied.actor);
  const actor =
    Object.isFrozen(supplied.actor) && Object.isFrozen(supplied.actor.principal)
      ? supplied.actor
      : Object.freeze({
          ...supplied.actor,
          principal: Object.freeze({ ...supplied.actor.principal }),
        });
  return Object.freeze({
    actor,
    transaction: supplied.transaction,
    request: Object.freeze({
      ...supplied.request,
      target: Object.freeze({ ...supplied.request.target }),
      payload: freezeJson(parseBoundedJson(canonicalJson(supplied.request.payload))) as JsonObject,
      preconditions: freezeJson(
        parseBoundedJson(canonicalJson(supplied.request.preconditions)),
      ) as JsonObject,
    }),
  });
}
function binding(value: unknown): string {
  return canonicalJson(value as JsonObject).toString('utf8');
}
function frozen<T>(value: T): T {
  return freezeJson(parseBoundedJson(canonicalJson(value as JsonObject))) as T;
}
function validTime(value: string | undefined): boolean {
  return (
    value !== undefined &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}
/** Compare public Inventory NUMERIC(38,18) quantities exactly; no cross-owner implementation import. */
function scaled(value: string): bigint {
  const match = /^(0|[1-9][0-9]{0,19})(?:\.([0-9]{1,18}))?$/u.exec(value);
  if (!match || match[0] !== value) throw new TechnicalError('incompatible');
  return BigInt(match[1]!) * 10n ** 18n + BigInt((match[2] ?? '').padEnd(18, '0'));
}

export class SalesService {
  private readonly makeReadAdmissions = new WeakSet<object>();
  constructor(
    private readonly store: SalesStore,
    private readonly inventory: InventorySalesPort,
    private readonly policy: SalesPolicy,
  ) {}
  makeCandidateReadAllowed(context: object): boolean {
    return this.makeReadAdmissions.has(context);
  }
  private async currentMakeSources(
    context: SalesContext,
    candidates: readonly Omit<MakeCandidate, 'availableKg'>[],
  ): Promise<Map<string, StockView>> {
    if (!this.inventory.readMakeCandidates) throw new TechnicalError('incompatible');
    this.makeReadAdmissions.add(context);
    try {
      const ids = [...new Set(candidates.map((row) => row.unitId))];
      const observed = await this.inventory.readMakeCandidates(context, ids);
      return new Map(observed.map((row) => [row.unitId, row]));
    } finally {
      this.makeReadAdmissions.delete(context);
    }
  }
  contracts(): CommandContract[] {
    const scalar = { type: 'scalar' as const };
    const orderItems = {
      type: 'array',
      element: {
        type: 'object',
        fields: {
          ...Object.fromEntries(
            [...itemNames, 'demandedKg', ...pieceFields].map((name) => [name, scalar]),
          ),
          dimensionsMm: {
            type: 'object',
            fields: { thickness: scalar, width: scalar, length: scalar },
          },
        },
      },
    } as const;
    const makeCandidates = {
      type: 'array',
      element: { type: 'object', fields: { itemId: scalar, unitId: scalar, kind: scalar } },
    } as const;
    const hiddenCollision = () =>
      Promise.resolve({
        family: 'GUARD_ACTOR' as const,
        message: 'Sales resource unavailable',
      });
    const shape: Record<string, CommandContract['payloadShape']> = {
      InitializeSalesRegistration: { customerId: scalar },
      SaveSalesRegistration: {
        expectedRevision: scalar,
        stage: scalar,
        lines: orderItems,
        supplyMethod: scalar,
        recommendations: {
          type: 'array',
          element: {
            type: 'object',
            fields: { itemId: scalar, unitIds: { type: 'array', element: scalar } },
          },
        },
      },
      FinalizeSalesRegistration: { expectedRevision: scalar, assessmentId: scalar },
      DiscardSalesRegistration: { expectedRevision: scalar },
      CreateSalesCustomer: { customerCode: scalar, displayName: scalar },
      DraftSalesOrder: {
        customerId: scalar,
        items: orderItems,
      },
      ApproveMakeDemand: {
        customerId: scalar,
        items: orderItems,
        assessmentId: scalar,
        candidates: makeCandidates,
      },
      SubmitSalesOrder: {},
      DraftFulfillmentAssessment: { orderId: scalar },
      RecordFulfillmentStock: {
        selections: {
          type: 'array',
          element: {
            type: 'object',
            fields: { itemId: scalar, unitIds: { type: 'array', element: scalar } },
          },
        },
      },
      RecordFulfillmentMake: { candidates: makeCandidates },
      RecordFulfillmentMixed: {
        lineMethods: {
          type: 'array',
          element: { type: 'object', fields: { itemId: scalar, method: scalar } },
        },
        selections: {
          type: 'array',
          element: {
            type: 'object',
            fields: { itemId: scalar, unitIds: { type: 'array', element: scalar } },
          },
        },
      },
      ConfirmSalesOrder: { assessmentId: scalar },
      DeclineSalesOrder: { reason: scalar },
      RejectPlanningOrder: { reason: scalar },
      ReferSalesOrder: { category: scalar, reason: scalar },
      ResolveSalesOrderReview: { reviewId: scalar, decision: scalar, reason: scalar },
    };
    return commands.map((command) => ({
      command,
      version: 1,
      active: true,
      payloadShape: shape[command]!,
      preconditionsShape: {},
      execute: (request, actor, transaction) => this.execute(request, actor, transaction),
      // A foreign customer's document UUID is hidden by owner lookups. Its global
      // identity collision remains a durable, non-disclosing actor rejection.
      constraintRejections: {
        ...(command === 'DraftSalesOrder' ||
        command === 'ApproveMakeDemand' ||
        command === 'InitializeSalesRegistration'
          ? { sales_order_pkey: hiddenCollision }
          : {}),
        ...(command === 'DraftFulfillmentAssessment' || command === 'ApproveMakeDemand'
          ? { fulfillment_assessment_pkey: hiddenCollision }
          : {}),
      },
    }));
  }
  private async authorize(context: SalesContext, customerId: string): Promise<void> {
    if (
      context.actor.actorRole !== 'ACT-SALES' ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      context.actor.customerScope !== customerId ||
      !(await this.policy.canAccess(context, customerId))
    )
      reject('GUARD_ACTOR', 'Current customer-scoped Sales permission required');
  }
  private async requireOrder(context: SalesContext, id: string): Promise<SalesOrder> {
    const order = await this.store.order(context, id);
    if (!order) reject('GUARD_ACTOR', 'Sales resource unavailable');
    await this.authorize(context, order.customerId);
    if (order.planningRejection) reject('GUARD_STATE', 'Planning rejected this order');
    if (order.registration && order.registration.stage !== 'FINALIZED')
      reject('GUARD_STATE', 'Complete the saved Sales registration first');
    return order;
  }
  private async requireAssessment(
    context: SalesContext,
    id: string,
  ): Promise<FulfillmentAssessment> {
    const assessment = await this.store.assessment(context, id);
    if (!assessment) reject('GUARD_ACTOR', 'Sales resource unavailable');
    await this.authorize(context, assessment.customerId);
    return assessment;
  }
  async execute(
    request: CommandRequest,
    actor: ExecutionContext,
    transaction: TransactionContext,
  ): Promise<CommandDecision> {
    const context = snapshot({ request, actor, transaction });
    const admitted = context.request;
    const kind =
      admitted.command === 'CreateSalesCustomer'
        ? 'sales-customer'
        : admitted.command === 'DraftFulfillmentAssessment' ||
            admitted.command === 'RecordFulfillmentStock' ||
            admitted.command === 'RecordFulfillmentMake' ||
            admitted.command === 'RecordFulfillmentMixed'
          ? 'fulfillment-assessment'
          : 'sales-order';
    if (
      !commands.includes(admitted.command as (typeof commands)[number]) ||
      admitted.contract_version !== 1 ||
      admitted.target.kind !== kind ||
      !validUuid(admitted.target.id) ||
      !validIdempotencyKey(admitted.idempotency_key) ||
      Object.keys(admitted.preconditions).length !== 0
    )
      reject('GUARD_INVARIANT', 'Invalid Sales command');
    if (admitted.command === 'RejectPlanningOrder') return this.rejectPlanningOrder(context);
    if (admitted.command === 'ResolveSalesOrderReview') return this.resolveReview(context);
    await this.authorize(context, context.actor.customerScope ?? '');
    switch (admitted.command) {
      case 'InitializeSalesRegistration':
        return this.initializeRegistration(context);
      case 'SaveSalesRegistration':
        return this.saveRegistration(context);
      case 'FinalizeSalesRegistration':
        return this.finalizeRegistration(context);
      case 'DiscardSalesRegistration':
        return this.discardRegistration(context);
      case 'CreateSalesCustomer':
        return this.createCustomer(context);
      case 'DraftSalesOrder':
        return this.draftOrder(context);
      case 'ApproveMakeDemand':
        return this.approveMakeDemand(context);
      case 'SubmitSalesOrder':
        return this.submit(context);
      case 'DraftFulfillmentAssessment':
        return this.draftAssessment(context);
      case 'RecordFulfillmentStock':
        return this.recordStock(context);
      case 'RecordFulfillmentMake':
        return this.recordMake(context);
      case 'RecordFulfillmentMixed':
        return this.recordMixed(context);
      case 'ConfirmSalesOrder':
        return this.confirm(context);
      case 'DeclineSalesOrder':
      case 'ReferSalesOrder':
        return this.orderDecision(context, admitted.command === 'DeclineSalesOrder');
      default:
        throw new TechnicalError('incompatible');
    }
  }
  /** One externally admitted, auditable decision using the existing Sales transitions.
   * Tentative order and assessment writes share the kernel handler savepoint.
   */
  private async approveMakeDemand(context: SalesContext): Promise<CommandDecision> {
    const payload = context.request.payload;
    names(payload, ['customerId', 'items', 'assessmentId', 'candidates']);
    const { customerId, items, assessmentId, candidates } = payload;
    if (!validUuid(assessmentId) || !Array.isArray(candidates))
      reject('GUARD_INVARIANT', 'Invalid MAKE approval references');
    const order = context.request.target;
    const assessment = { kind: 'fulfillment-assessment', id: assessmentId };
    const step = (
      command: string,
      target: CommandRequest['target'],
      input: JsonObject,
    ): SalesContext => ({
      ...context,
      request: { ...context.request, command, target, payload: input },
    });
    await this.draftOrder(
      step('DraftSalesOrder', order, { customerId: customerId ?? null, items: items ?? null }),
    );
    await this.submit(step('SubmitSalesOrder', order, {}));
    await this.draftAssessment(
      step('DraftFulfillmentAssessment', assessment, { orderId: order.id }),
    );
    await this.recordMake(
      step('RecordFulfillmentMake', assessment, candidates.length ? { candidates } : {}),
    );
    return this.confirm(step('ConfirmSalesOrder', order, { assessmentId }));
  }
  private async orderDecision(context: SalesContext, decline: boolean): Promise<CommandDecision> {
    const payload = context.request.payload;
    names(payload, decline ? ['reason'] : ['category', 'reason']);
    const reason = decisionReason(payload.reason);
    const id = context.request.target.id;
    await this.store.lockOrder(context, id);
    const order = await this.requireOrder(context, id);
    if (order.state !== 'DRAFT' && order.state !== 'SUBMITTED')
      reject('GUARD_STATE', 'Only an unconfirmed Sales order can receive this decision');
    const data = { orderId: id, customerId: order.customerId };
    if (decline) {
      if (!this.store.declineOrder) throw new TechnicalError('incompatible');
      const rejected = await this.store.declineOrder(context, id, reason);
      if (rejected?.state !== 'DECLINED' || !validTime(rejected.declinedAt))
        throw new TechnicalError('incompatible');
      return {
        outcome: 'accepted',
        factIdentity: id,
        sourceState: order.state,
        targetState: 'DECLINED',
        event: 'SalesOrderDeclined',
        data: { ...data, state: 'DECLINED', decidedAt: rejected.declinedAt! },
      };
    }
    const category = payload.category as ReviewCategory;
    if (!reviewCategories.includes(category))
      reject('GUARD_INVARIANT', 'Invalid Sales review category');
    if (!this.store.review || !this.store.referOrder) throw new TechnicalError('incompatible');
    const outstanding = await this.store.review(context, id);
    if (outstanding && !outstanding.resolution)
      reject('GUARD_CONFLICT', 'Planning review already pending for the Sales order');
    const review = await this.store.referOrder(context, {
      orderId: id,
      reviewId: randomUUID(),
      category,
      reason,
    });
    if (!review || !validTime(review.referredAt)) throw new TechnicalError('incompatible');
    return {
      outcome: 'accepted',
      factIdentity: review.reviewId,
      sourceState: order.state,
      targetState: order.state,
      event: 'SalesOrderReferred',
      data: { ...data, reviewId: review.reviewId, category, referredAt: review.referredAt },
    };
  }
  private async rejectPlanningOrder(context: SalesContext): Promise<CommandDecision> {
    if (
      context.actor.actorRole !== 'ACT-PLAN' ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      !(await this.policy.canResolveReview?.(context))
    )
      reject('GUARD_ACTOR', 'Current customer-scoped Planning permission required');
    names(context.request.payload, ['reason']);
    const reason = decisionReason(context.request.payload.reason);
    const id = context.request.target.id;
    await this.store.lockOrder(context, id);
    const order = await this.store.order(context, id);
    if (!order || !(await this.policy.canResolveReview?.(context)))
      reject('GUARD_ACTOR', 'Sales order unavailable');
    if (order.planningRejection || !['DRAFT', 'SUBMITTED', 'CONFIRMED'].includes(order.state))
      reject('GUARD_STATE', 'Only an open initial Planning review can be rejected');
    if (order.state === 'CONFIRMED') {
      const assessment = order.confirmedAssessmentId
        ? await this.store.reservationAssessment?.(
            context,
            order.confirmedAssessmentId,
            order.customerId,
          )
        : undefined;
      if (
        !assessment ||
        assessment.state !== 'RECORDED' ||
        assessment.mode !== 'MAKE' ||
        assessment.orderBinding !== order.binding
      )
        reject('GUARD_STATE', 'Confirmed MAKE demand required');
    }
    const review = await this.store.review?.(context, id);
    if (order.state !== 'CONFIRMED' && (!review || review.resolution))
      reject('GUARD_STATE', 'Sales referral required for an unconfirmed order');
    if (!(await this.policy.canRejectPlanningOrder?.(context, id)))
      reject('GUARD_STATE', 'Existing production must be handled through its lifecycle');
    if (!this.store.rejectPlanningOrder) throw new TechnicalError('incompatible');
    const rejected = await this.store.rejectPlanningOrder(context, id, reason);
    if (!rejected?.planningRejection || !validTime(rejected.planningRejection.rejectedAt))
      throw new TechnicalError('incompatible');
    return {
      outcome: 'accepted',
      factIdentity: id,
      sourceState: order.state,
      targetState: order.state,
      event: 'PlanningOrderRejected',
      data: {
        orderId: id,
        customerId: order.customerId,
        reason,
        rejectedAt: rejected.planningRejection.rejectedAt,
      },
    };
  }
  private async resolveReview(context: SalesContext): Promise<CommandDecision> {
    if (
      context.actor.actorRole !== 'ACT-PLAN' ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      !(await this.policy.canResolveReview?.(context))
    )
      reject('GUARD_ACTOR', 'Current customer-scoped Planning permission required');
    const payload = context.request.payload;
    names(payload, ['reviewId', 'decision', 'reason']);
    const reason = decisionReason(payload.reason);
    const decision = payload.decision as FeasibilityDecision;
    if (!validUuid(payload.reviewId) || !feasibilityDecisions.includes(decision))
      reject('GUARD_INVARIANT', 'Invalid Sales review resolution');
    const orderId = context.request.target.id;
    await this.store.lockOrder(context, orderId);
    const order = await this.store.order(context, orderId);
    if (!order || !(await this.policy.canResolveReview?.(context)))
      reject('GUARD_ACTOR', 'Sales review unavailable');
    if (order.planningRejection || (order.state !== 'DRAFT' && order.state !== 'SUBMITTED'))
      reject('GUARD_STATE', 'Only an unconfirmed Sales order can receive this review');
    if (!this.store.review || !this.store.resolveReview) throw new TechnicalError('incompatible');
    const review = await this.store.review(context, orderId, payload.reviewId);
    if (!review) reject('GUARD_ACTOR', 'Sales review unavailable');
    if (review.resolution) reject('GUARD_STATE', 'Planning review was already resolved');
    const resolved = await this.store.resolveReview(
      context,
      orderId,
      review.reviewId,
      decision,
      reason,
    );
    if (!resolved?.resolution || !validTime(resolved.resolution.decidedAt))
      throw new TechnicalError('incompatible');
    return {
      outcome: 'accepted',
      factIdentity: review.reviewId,
      sourceState: order.state,
      targetState: order.state,
      event: 'SalesOrderReviewResolved',
      data: {
        orderId,
        reviewId: review.reviewId,
        customerId: order.customerId,
        decision,
        decidedAt: resolved.resolution.decidedAt,
      },
    };
  }
  private registrationResult(order: SalesOrder, event: string): CommandDecision {
    return {
      outcome: 'accepted',
      factIdentity: order.id,
      targetState: order.state,
      event,
      data: {
        orderId: order.id,
        customerId: order.customerId,
        state: order.state,
        ...(order.orderNumber ? { orderNumber: order.orderNumber } : {}),
        ...(order.registration
          ? { revision: order.registration.revision, stage: order.registration.stage }
          : {}),
      },
    };
  }
  private async initializeRegistration(context: SalesContext): Promise<CommandDecision> {
    names(context.request.payload, ['customerId']);
    const customerId = context.request.payload.customerId;
    if (!validUuid(customerId)) reject('GUARD_INVARIANT', 'Invalid Sales registration customer');
    await this.authorize(context, customerId);
    const id = context.request.target.id;
    await this.store.lockOrder(context, id);
    await this.authorize(context, customerId);
    if (await this.store.order(context, id))
      reject('GUARD_IDEMPOTENT_DUP', 'Sales registration already exists');
    const customer = await this.store.customer(context, customerId);
    if (!customer) reject('GUARD_ACTOR', 'Sales customer unavailable');
    const registration: SalesRegistration = {
      revision: 1,
      stage: 'SPECIFICATIONS',
      lines: [],
      recommendations: [],
      supplyMethod: 'MAKE',
    };
    await this.store.createOrder(context, {
      id,
      customerId,
      customerName: customer.displayName,
      items: [],
      commercialTerms: 'NOT_SUPPLIED',
      binding: binding({ customerId, items: [] }),
      state: 'DRAFT',
      registration,
    });
    const created = await this.store.order(context, id);
    if (!created?.registration || !created.orderNumber) throw new TechnicalError('incompatible');
    return this.registrationResult(created, 'SalesRegistrationInitialized');
  }
  private async registrationOrder(
    context: SalesContext,
  ): Promise<SalesOrder & { registration: SalesRegistration }> {
    const id = context.request.target.id;
    await this.store.lockOrder(context, id);
    const order = await this.store.order(context, id);
    if (!order) reject('GUARD_ACTOR', 'Sales registration unavailable');
    await this.authorize(context, order.customerId);
    const expected = context.request.payload.expectedRevision;
    if (!Number.isSafeInteger(expected) || Number(expected) < 1 || Number(expected) > 999999998)
      reject('GUARD_INVARIANT', 'Invalid Sales registration revision');
    if (
      order.state !== 'DRAFT' ||
      !order.registration ||
      ['FINALIZED', 'DISCARDED'].includes(order.registration.stage) ||
      order.planningRejection
    )
      reject('GUARD_STATE', 'Open Sales registration required');
    if (order.registration.revision !== expected)
      reject('GUARD_CONFLICT', 'Sales registration changed; reload current progress');
    return order as SalesOrder & { registration: SalesRegistration };
  }
  private registrationLines(value: unknown): readonly JsonObject[] {
    if (!Array.isArray(value) || value.length > 8)
      reject('GUARD_INVARIANT', 'Invalid registration lines');
    const ids = new Set<string>();
    return (value as readonly JsonValue[]).map((raw) => {
      if (!isJsonObject(raw)) reject('GUARD_INVARIANT', 'Invalid registration line');
      names(raw, [...itemNames, 'demandedKg', ...pieceFields]);
      if (!validUuid(raw.id) || ids.has(raw.id))
        reject('GUARD_INVARIANT', 'Invalid registration line identity');
      ids.add(raw.id);
      if (raw.type !== undefined && !salesTypes.includes(raw.type as SalesType))
        reject('GUARD_INVARIANT', 'Invalid registration category');
      if (raw.allowPartialShipment !== undefined && typeof raw.allowPartialShipment !== 'boolean')
        reject('GUARD_INVARIANT', 'Invalid partial shipment preference');
      for (const key of [
        'description',
        'requestedPieces',
        'demandedKg',
        'grade',
        'deliveryInstructions',
      ] as const) {
        const text = raw[key];
        if (text === undefined) continue;
        if (
          typeof text !== 'string' ||
          !validUnicode(text) ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(text) ||
          (key === 'description'
            ? [...text].length > 2000
            : key === 'deliveryInstructions'
              ? [...text].length > 1000
              : key === 'grade'
                ? Buffer.byteLength(text) > 128 ||
                  /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(text)
                : text.length > 20 || !/^[0-9]*$/u.test(text))
        )
          reject('GUARD_INVARIANT', 'Invalid partial registration field');
      }
      if (raw.dimensionsMm !== undefined) {
        if (!isJsonObject(raw.dimensionsMm))
          reject('GUARD_INVARIANT', 'Invalid partial dimensions');
        names(raw.dimensionsMm, dimensions);
        for (const dimension of Object.values(raw.dimensionsMm))
          if (
            typeof dimension !== 'string' ||
            dimension.length > 32 ||
            !/^[0-9.]*$/u.test(dimension)
          )
            reject('GUARD_INVARIANT', 'Invalid partial dimension');
      }
      return raw;
    });
  }
  private registrationRecommendations(
    value: unknown,
    lines: readonly JsonObject[],
  ): SalesRegistration['recommendations'] {
    if (!Array.isArray(value) || value.length > 8)
      reject('GUARD_INVARIANT', 'Invalid material recommendations');
    const ids = new Set(lines.map((line) => line.id));
    const seen = new Set<string>();
    let count = 0;
    return (value as readonly JsonValue[]).map((raw) => {
      if (!isJsonObject(raw)) reject('GUARD_INVARIANT', 'Invalid material recommendation');
      names(raw, ['itemId', 'unitIds']);
      if (
        !validUuid(raw.itemId) ||
        !ids.has(raw.itemId) ||
        seen.has(raw.itemId) ||
        !Array.isArray(raw.unitIds)
      )
        reject('GUARD_INVARIANT', 'Invalid recommendation line');
      seen.add(raw.itemId);
      const units = raw.unitIds;
      if (
        units.some((id) => !validUuid(id)) ||
        new Set(units).size !== units.length ||
        (count += units.length) > 16
      )
        reject('GUARD_INVARIANT', 'Invalid recommended material identities');
      return { itemId: raw.itemId, unitIds: units as string[] };
    });
  }
  /** Read-only browser projection: admission was already scoped by Identity and Sales. */
  async registrationMaterialsRead(
    context: SalesContext,
    refs: SalesRegistration['recommendations'],
  ) {
    if (
      context.actor.actorRole !== 'ACT-SALES' ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      context.request.command !== 'orders/detail' ||
      !(await this.policy.canReadRegistrationMaterials?.(context))
    )
      reject('GUARD_ACTOR', 'Current scoped Sales read admission required');
    const order = await this.store.order(context, context.request.target.id);
    if (!order) reject('GUARD_ACTOR', 'Sales order unavailable');
    const assessment = order.confirmedAssessmentId
      ? await this.store.assessment(context, order.confirmedAssessmentId)
      : await this.store.planningAssessment?.(context, order.id);
    const allowed = new Set(
      order.registration?.recommendations.flatMap((row) =>
        row.unitIds.map((unitId) => row.itemId + '/' + unitId),
      ) ?? [],
    );
    if (
      assessment?.state === 'RECORDED' &&
      assessment.mode === 'MAKE' &&
      assessment.orderId === order.id &&
      assessment.orderBinding === order.binding
    )
      for (const nomination of assessment.makeCandidates ?? [])
        allowed.add(nomination.itemId + '/' + nomination.unitId);
    if (refs.some((row) => row.unitIds.some((unitId) => !allowed.has(row.itemId + '/' + unitId))))
      reject('GUARD_ACTOR', 'Material is not nominated on this Sales order');
    return this.registrationMaterialProjection(context, refs, true);
  }
  async registrationMaterials(context: SalesContext, refs: SalesRegistration['recommendations']) {
    await this.authorize(context, context.actor.customerScope ?? '');
    return this.registrationMaterialProjection(context, refs);
  }
  private async registrationMaterialProjection(
    context: SalesContext,
    refs: SalesRegistration['recommendations'],
    includeHistorical = false,
  ): Promise<
    readonly (Partial<SourceMaterialDetail> & {
      itemId: string;
      unitId: string;
      eligible: boolean;
      kind?: string;
      state?: string;
      availableKg?: string;
    })[]
  > {
    const candidates = refs.flatMap((row) =>
      row.unitIds.map((unitId) => ({ itemId: row.itemId, unitId, kind: 'OTHER' as const })),
    );
    const live = candidates.length
      ? await this.currentMakeSources(context, candidates)
      : new Map<string, StockView>();
    const unavailable = [
      ...new Set(candidates.filter((row) => !live.has(row.unitId)).map((row) => row.unitId)),
    ];
    const historical = new Map<
      string,
      { kind: string; material: Omit<SourceMaterialDetail, 'onHandKg' | 'reservedKg'> }
    >();
    if (includeHistorical && unavailable.length && this.inventory.readMakeSourceDetails) {
      this.makeReadAdmissions.add(context);
      try {
        for (const source of await this.inventory.readMakeSourceDetails(context, unavailable))
          historical.set(source.unitId, source);
      } finally {
        this.makeReadAdmissions.delete(context);
      }
    }
    return candidates.map((row) => {
      const unit = live.get(row.unitId);
      const previous = historical.get(row.unitId);
      return {
        itemId: row.itemId,
        unitId: row.unitId,
        eligible: !!unit,
        ...(unit
          ? { kind: unit.kind, state: unit.state, availableKg: unit.availableKg, ...unit.material }
          : previous
            ? { kind: previous.kind, ...previous.material }
            : {}),
      };
    });
  }
  private async saveRegistration(context: SalesContext): Promise<CommandDecision> {
    names(context.request.payload, [
      'expectedRevision',
      'stage',
      'lines',
      'recommendations',
      'supplyMethod',
    ]);
    const order = await this.registrationOrder(context),
      payload = context.request.payload;
    const stage = payload.stage as SalesRegistration['stage'],
      method = payload.supplyMethod as SalesRegistration['supplyMethod'];
    if (
      !['SPECIFICATIONS', 'SUPPLY', 'REVIEW'].includes(stage) ||
      !['MAKE', 'DELEGATE', 'STOCK'].includes(method)
    )
      reject('GUARD_INVARIANT', 'Invalid registration stage or supply decision');
    const indexes = ['SPECIFICATIONS', 'SUPPLY', 'REVIEW'];
    if (Math.abs(indexes.indexOf(stage) - indexes.indexOf(order.registration.stage)) > 1)
      reject('GUARD_STATE', 'Use the next or previous registration stage');
    const lines = this.registrationLines(payload.lines),
      recommendations = this.registrationRecommendations(payload.recommendations, lines);
    if (stage !== 'SPECIFICATIONS') {
      const input = parseSalesOrderInput({
        customerId: order.customerId,
        items: lines,
      });
      if (method === 'STOCK' && input.items.some((item) => item.requestedPieces !== undefined))
        reject('GUARD_STATE', 'Direct dimensional stock matching is not supported');
    }
    if (recommendations.some((r) => r.unitIds.length)) {
      const materials = await this.registrationMaterials(context, recommendations);
      if (materials.some((row) => !row.eligible))
        reject('GUARD_CONFLICT', 'Recommended material is no longer available');
    }
    const registration: SalesRegistration = {
      revision: order.registration.revision + 1,
      stage,
      lines,
      recommendations,
      supplyMethod: method,
    };
    if (!this.store.saveRegistration) throw new TechnicalError('incompatible');
    const saved = await this.store.saveRegistration(
      context,
      order.id,
      order.registration.revision,
      registration,
    );
    if (!saved) reject('GUARD_CONFLICT', 'Sales registration changed');
    return this.registrationResult(saved, 'SalesRegistrationSaved');
  }
  private async discardRegistration(context: SalesContext): Promise<CommandDecision> {
    names(context.request.payload, ['expectedRevision']);
    const order = await this.registrationOrder(context);
    if (order.registration.lines.length)
      reject('GUARD_STATE', 'Only an empty registration may be discarded');
    if (!this.store.saveRegistration) throw new TechnicalError('incompatible');
    const saved = await this.store.saveRegistration(
      context,
      order.id,
      order.registration.revision,
      { ...order.registration, revision: order.registration.revision + 1, stage: 'DISCARDED' },
    );
    if (!saved) reject('GUARD_CONFLICT', 'Sales registration changed');
    return this.registrationResult(saved, 'SalesRegistrationDiscarded');
  }
  private async finalizeRegistration(context: SalesContext): Promise<CommandDecision> {
    names(context.request.payload, ['expectedRevision', 'assessmentId']);
    const order = await this.registrationOrder(context);
    if (order.registration.stage !== 'REVIEW')
      reject('GUARD_STATE', 'Registration review required');
    const assessmentId = context.request.payload.assessmentId;
    if (!validUuid(assessmentId)) reject('GUARD_INVARIANT', 'Invalid registration assessment');
    const input = parseSalesOrderInput({
      customerId: order.customerId,
      items: order.registration.lines,
    });
    if (
      order.registration.supplyMethod === 'STOCK' &&
      input.items.some((item) => item.requestedPieces !== undefined)
    )
      reject('GUARD_STATE', 'Direct dimensional stock matching is not supported');
    const canonical = binding({ ...input, commercialTerms: 'NOT_SUPPLIED' });
    const bound =
      Buffer.byteLength(canonical) <= 8192
        ? canonical
        : 'sales-order-v1-sha256:' + createHash('sha256').update(canonical, 'utf8').digest('hex');
    if (!this.store.saveRegistration) throw new TechnicalError('incompatible');
    const saved = await this.store.saveRegistration(
      context,
      order.id,
      order.registration.revision,
      { ...order.registration, revision: order.registration.revision + 1, stage: 'FINALIZED' },
      { items: input.items, binding: bound },
    );
    if (!saved) reject('GUARD_CONFLICT', 'Sales registration changed');
    const step = (
      command: string,
      target: CommandRequest['target'],
      payload: JsonObject,
    ): SalesContext => ({ ...context, request: { ...context.request, command, target, payload } });
    const target = { kind: 'fulfillment-assessment', id: assessmentId };
    await this.submit(step('SubmitSalesOrder', context.request.target, {}));
    await this.draftAssessment(step('DraftFulfillmentAssessment', target, { orderId: order.id }));
    if (order.registration.supplyMethod === 'STOCK') {
      await this.recordStock(
        step('RecordFulfillmentStock', target, {
          selections: order.registration.recommendations.map((r) => ({
            itemId: r.itemId,
            unitIds: [...r.unitIds],
          })),
        }),
      );
    } else {
      const materials = await this.registrationMaterials(
        context,
        order.registration.recommendations,
      );
      if (materials.some((row) => !row.eligible))
        reject('GUARD_CONFLICT', 'Recommended material is no longer available');
      const candidates = materials.map((row) => ({
        itemId: row.itemId,
        unitId: row.unitId,
        kind: row.kind!,
      }));
      await this.recordMake(
        step('RecordFulfillmentMake', target, candidates.length ? { candidates } : {}),
      );
    }
    if (order.registration.supplyMethod === 'DELEGATE') {
      const decision = await this.orderDecision(
        step('ReferSalesOrder', context.request.target, {
          category: 'TECHNICAL',
          reason: 'بررسی و انتخاب روش تأمین به مدیر تولید واگذار شده است',
        }),
        false,
      );
      return decision.outcome === 'accepted'
        ? { ...decision, event: 'SalesRegistrationReferred' }
        : decision;
    }
    const decision = await this.confirm(
      step('ConfirmSalesOrder', context.request.target, { assessmentId }),
    );
    return decision.outcome === 'accepted'
      ? { ...decision, event: 'SalesRegistrationFinalized' }
      : decision;
  }
  private async createCustomer(context: SalesContext): Promise<CommandDecision> {
    const payload = context.request.payload;
    names(payload, ['displayName', 'customerCode']);
    const displayName = typeof payload.displayName === 'string' ? payload.displayName.trim() : '';
    text(displayName);
    if (/[\u0080-\u009f\u2028\u2029]/u.test(displayName))
      reject('GUARD_INVARIANT', 'Invalid Sales customer name');
    const rawCode = typeof payload.customerCode === 'string' ? payload.customerCode.trim() : '';
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/u.test(rawCode))
      reject('GUARD_INVARIANT', 'Invalid Sales customer code');
    const customerCode = rawCode.toUpperCase();
    const id = context.request.target.id;
    if (!this.store.createCustomer || !this.policy.grantCreatedCustomer)
      throw new TechnicalError('incompatible');
    if (!(await this.store.createCustomer(context, { id, displayName, customerCode })))
      reject('GUARD_CONFLICT', 'Sales customer cannot be created with these details');
    if (!(await this.policy.grantCreatedCustomer(context, id)))
      reject('GUARD_CONFLICT', 'Sales customer cannot be created with these details');
    return {
      outcome: 'accepted',
      factIdentity: id,
      targetState: 'ACTIVE',
      event: 'SalesCustomerCreated',
      data: { customerId: id, displayName, customerCode, state: 'ACTIVE' },
    };
  }
  private async draftOrder(context: SalesContext): Promise<CommandDecision> {
    const input = parseSalesOrderInput(context.request.payload);
    await this.authorize(context, input.customerId);
    const id = context.request.target.id;
    const canonicalDemand = binding({ ...input, commercialTerms: 'NOT_SUPPLIED' });
    // Keep existing canonical bindings intact. A digest commits to the entire
    // expanded snapshot without widening downstream order-binding columns.
    const bound =
      Buffer.byteLength(canonicalDemand) <= 8192
        ? canonicalDemand
        : 'sales-order-v1-sha256:' +
          createHash('sha256').update(canonicalDemand, 'utf8').digest('hex');
    await this.store.lockOrder(context, id);
    await this.authorize(context, input.customerId);
    const previous = await this.store.order(context, id);
    if (previous) {
      if (previous.customerId !== input.customerId)
        reject('GUARD_ACTOR', 'Sales resource unavailable');
      if (previous.binding !== bound)
        reject('GUARD_CONFLICT', 'Order identity already binds different demand');
      reject('GUARD_IDEMPOTENT_DUP', 'Sales order already exists');
    }
    const customer = await this.store.customer(context, input.customerId);
    if (!customer || customer.id !== input.customerId)
      reject('GUARD_ACTOR', 'Sales resource unavailable');
    text(customer.displayName);
    await this.store.createOrder(context, {
      id,
      ...input,
      customerName: customer.displayName,
      binding: bound,
      commercialTerms: 'NOT_SUPPLIED',
      state: 'DRAFT',
    });
    return {
      outcome: 'accepted',
      factIdentity: id,
      targetState: 'DRAFT',
      event: 'SalesOrderDrafted',
      data: { orderId: id, customerId: input.customerId, state: 'DRAFT' },
    };
  }
  private async submit(context: SalesContext): Promise<CommandDecision> {
    names(context.request.payload, []);
    const id = context.request.target.id;
    await this.store.lockOrder(context, id);
    await this.authorize(context, context.actor.customerScope!);
    const order = await this.requireOrder(context, id);
    if (order.state === 'SUBMITTED' || order.state === 'CONFIRMED')
      reject('GUARD_IDEMPOTENT_DUP', 'Sales order already submitted');
    if (order.state !== 'DRAFT' || order.items.length === 0)
      reject('GUARD_STATE', 'Order cannot be submitted');
    if (!(await this.store.submitOrder(context, id))) throw new TechnicalError('incompatible');
    return {
      outcome: 'accepted',
      factIdentity: id,
      sourceState: 'DRAFT',
      targetState: 'SUBMITTED',
      event: 'SalesOrderSubmitted',
      data: { orderId: id, customerId: order.customerId, state: 'SUBMITTED' },
    };
  }
  private async draftAssessment(context: SalesContext): Promise<CommandDecision> {
    names(context.request.payload, ['orderId']);
    const orderId = context.request.payload.orderId;
    if (!validUuid(orderId)) reject('GUARD_INVARIANT', 'Invalid assessment order');
    const id = context.request.target.id;
    await this.store.lockOrder(context, orderId);
    await this.store.lockAssessment(context, id);
    await this.authorize(context, context.actor.customerScope!);
    const order = await this.requireOrder(context, orderId);
    const bound = binding({ orderId });
    const previous = await this.store.assessment(context, id);
    if (previous) {
      if (previous.customerId !== order.customerId)
        reject('GUARD_ACTOR', 'Sales resource unavailable');
      if (previous.binding !== bound)
        reject('GUARD_CONFLICT', 'Assessment identity already binds another order');
      reject('GUARD_IDEMPOTENT_DUP', 'Assessment already exists');
    }
    if (order.state !== 'DRAFT' && order.state !== 'SUBMITTED')
      reject('GUARD_STATE', 'Order no longer accepts an assessment');
    await this.store.createAssessment(context, {
      id,
      orderId,
      orderBinding: order.binding,
      customerId: order.customerId,
      binding: bound,
      state: 'DRAFT',
    });
    return {
      outcome: 'accepted',
      factIdentity: id,
      targetState: 'DRAFT',
      event: 'FulfillmentAssessmentDrafted',
      data: { assessmentId: id, orderId, customerId: order.customerId, state: 'DRAFT' },
    };
  }
  private async stockEvidence(
    context: SalesContext,
    order: SalesOrder,
    selections: readonly StockSelection[],
  ): Promise<readonly StockView[]> {
    const items = order.items;
    if (!legacyItems(items)) reject('GUARD_STATE', 'Stock fulfillment requires measured kg demand');
    if (
      selections.length !== items.length ||
      selections.some((selection) => !items.some((item) => item.id === selection.itemId))
    )
      reject('GUARD_INVARIANT', 'Stock assessment must cover each demand item once');
    const unitIds = selections.flatMap((selection) => [...selection.unitIds]).sort();
    const returned = await this.inventory.readStock(context, unitIds);
    const stock = returned.map((row) =>
      Object.freeze({
        unitId: row.unitId,
        kind: row.kind,
        state: row.state,
        availableKg: row.availableKg,
      }),
    );
    if (
      stock.length !== unitIds.length ||
      new Set(stock.map((row) => row.unitId)).size !== stock.length ||
      stock.some((row) => !unitIds.includes(row.unitId))
    )
      reject('GUARD_INVARIANT', 'Selected stock is unavailable');
    for (const selection of selections) {
      const item = items.find((value) => value.id === selection.itemId)!;
      let available = 0n;
      for (const id of selection.unitIds) {
        const row = stock.find((value) => value.unitId === id)!;
        if (row.kind !== item.type || row.state !== 'AVAILABLE')
          reject('GUARD_INVARIANT', 'Selected stock does not match demand');
        const quantity = scaled(row.availableKg);
        if (quantity <= 0n) reject('GUARD_INVARIANT', 'Selected stock has no available kg');
        available += quantity;
      }
      if (available < BigInt(item.demandedKg) * 10n ** 18n)
        reject('GUARD_INVARIANT', 'Insufficient observed stock');
    }
    return Object.freeze(stock.sort((a, b) => a.unitId.localeCompare(b.unitId)));
  }
  private async recordMixed(context: SalesContext): Promise<CommandDecision> {
    names(context.request.payload, ['lineMethods', 'selections']);
    const raw = context.request.payload.lineMethods;
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > 8)
      reject('GUARD_INVARIANT', 'Each mixed order line needs one supply method');
    const methods: { itemId: string; method: 'MAKE' | 'STOCK' }[] = [];
    for (const value of raw as readonly JsonValue[]) {
      if (!isJsonObject(value)) reject('GUARD_INVARIANT', 'Invalid mixed supply line');
      names(value, ['itemId', 'method']);
      if (!validUuid(value.itemId) || (value.method !== 'MAKE' && value.method !== 'STOCK'))
        reject('GUARD_INVARIANT', 'Invalid mixed supply line');
      methods.push({ itemId: value.itemId, method: value.method });
    }
    if (
      new Set(methods.map((value) => value.itemId)).size !== methods.length ||
      !methods.some((value) => value.method === 'MAKE') ||
      !methods.some((value) => value.method === 'STOCK')
    )
      reject('GUARD_INVARIANT', 'Mixed supply needs distinct MAKE and STOCK lines');
    methods.sort((a, b) => a.itemId.localeCompare(b.itemId));
    const selections = parseStockSelections({
      selections: context.request.payload.selections ?? null,
    });
    const initial = await this.requireAssessment(context, context.request.target.id);
    await this.store.lockOrder(context, initial.orderId);
    await this.store.lockAssessment(context, initial.id);
    await this.authorize(context, initial.customerId);
    const assessment = await this.requireAssessment(context, initial.id);
    const order = await this.requireOrder(context, assessment.orderId);
    if (
      assessment.state !== 'DRAFT' ||
      !['DRAFT', 'SUBMITTED'].includes(order.state) ||
      assessment.orderBinding !== order.binding
    )
      reject('GUARD_STATE', 'Assessment cannot be recorded');
    if (
      methods.length !== order.items.length ||
      methods.some((method) => !order.items.some((item) => item.id === method.itemId))
    )
      reject('GUARD_INVARIANT', 'Mixed supply must cover every order line');
    const stockIds = new Set(
      methods.filter((method) => method.method === 'STOCK').map((method) => method.itemId),
    );
    const items = order.items.filter((item) => stockIds.has(item.id));
    const stock = await this.stockEvidence(context, { ...order, items }, selections);
    if (!this.store.recordMixedAssessment) throw new TechnicalError('incompatible');
    await this.authorize(context, order.customerId);
    const recorded = await this.store.recordMixedAssessment(
      context,
      assessment.id,
      methods,
      selections,
      stock,
    );
    if (
      !recorded ||
      recorded.state !== 'RECORDED' ||
      recorded.mode !== 'MIXED' ||
      !validTime(recorded.observedAt)
    )
      throw new TechnicalError('incompatible');
    return {
      outcome: 'accepted',
      factIdentity: assessment.id,
      sourceState: 'DRAFT',
      targetState: 'RECORDED',
      event: 'FulfillmentMixedRecorded',
      data: {
        assessmentId: assessment.id,
        orderId: order.id,
        customerId: order.customerId,
        state: 'RECORDED',
        mode: 'MIXED',
        observedAt: recorded.observedAt!,
      },
    };
  }
  private async recordStock(context: SalesContext): Promise<CommandDecision> {
    const selections = parseStockSelections(context.request.payload);
    const id = context.request.target.id;
    const initial = await this.requireAssessment(context, id);
    await this.store.lockOrder(context, initial.orderId);
    await this.store.lockAssessment(context, id);
    await this.authorize(context, initial.customerId);
    const assessment = await this.requireAssessment(context, id);
    const order = await this.requireOrder(context, assessment.orderId);
    if (assessment.state === 'RECORDED') {
      if (assessment.mode === 'MAKE') reject('GUARD_CONFLICT', 'Assessment already records MAKE');
      if (binding(assessment.selections) !== binding(selections))
        reject('GUARD_CONFLICT', 'Recorded stock assessment is immutable');
      reject('GUARD_IDEMPOTENT_DUP', 'Stock assessment already recorded');
    }
    if (
      assessment.state !== 'DRAFT' ||
      (order.state !== 'DRAFT' && order.state !== 'SUBMITTED') ||
      assessment.orderBinding !== order.binding
    )
      reject('GUARD_STATE', 'Assessment cannot be recorded');
    const stock = await this.stockEvidence(context, order, selections);
    await this.authorize(context, order.customerId);
    const recorded = await this.store.recordAssessment(context, id, selections, stock);
    if (!recorded || recorded.state !== 'RECORDED' || !validTime(recorded.observedAt))
      throw new TechnicalError('incompatible');
    return {
      outcome: 'accepted',
      factIdentity: id,
      sourceState: 'DRAFT',
      targetState: 'RECORDED',
      event: 'FulfillmentStockRecorded',
      data: {
        assessmentId: id,
        customerId: order.customerId,
        orderId: order.id,
        state: 'RECORDED',
        observedAt: recorded.observedAt!,
      },
    };
  }
  private async recordMake(context: SalesContext): Promise<CommandDecision> {
    const id = context.request.target.id;
    const initial = await this.requireAssessment(context, id);
    await this.store.lockOrder(context, initial.orderId);
    await this.store.lockAssessment(context, id);
    const assessment = await this.requireAssessment(context, id);
    const order = await this.requireOrder(context, assessment.orderId);
    if (assessment.state === 'RECORDED') {
      reject(
        assessment.mode === 'MAKE' ? 'GUARD_IDEMPOTENT_DUP' : 'GUARD_CONFLICT',
        'Assessment already recorded',
      );
    }
    if (
      (order.state !== 'DRAFT' && order.state !== 'SUBMITTED') ||
      assessment.orderBinding !== order.binding
    )
      reject('GUARD_STATE', 'Assessment cannot be recorded');
    if (!this.store.recordMakeAssessment) throw new TechnicalError('incompatible');
    const chosen = parseMakeCandidates(context.request.payload, order);
    let candidates: MakeCandidate[] | undefined;
    if (chosen.length) {
      const live = await this.currentMakeSources(context, chosen);
      candidates = chosen.map((row) => {
        const unit = live.get(row.unitId);
        if (
          !unit ||
          unit.kind !== row.kind ||
          unit.state !== 'AVAILABLE' ||
          scaled(unit.availableKg) <= 0n
        )
          reject('GUARD_CONFLICT', 'MAKE source candidate is no longer eligible');
        return { ...row, availableKg: unit.availableKg };
      });
    }
    const recorded = await this.store.recordMakeAssessment(context, id, candidates);
    if (
      !recorded ||
      recorded.state !== 'RECORDED' ||
      recorded.mode !== 'MAKE' ||
      !validTime(recorded.observedAt)
    )
      throw new TechnicalError('incompatible');
    return {
      outcome: 'accepted',
      factIdentity: id,
      sourceState: 'DRAFT',
      targetState: 'RECORDED',
      event: 'FulfillmentMakeRecorded',
      data: {
        assessmentId: id,
        orderId: order.id,
        customerId: order.customerId,
        state: 'RECORDED',
        mode: 'MAKE',
        observedAt: recorded.observedAt!,
        ...(candidates ? { candidateCount: candidates.length } : {}),
      },
    };
  }
  private async confirm(context: SalesContext): Promise<CommandDecision> {
    names(context.request.payload, ['assessmentId']);
    const assessmentId = context.request.payload.assessmentId;
    if (!validUuid(assessmentId)) reject('GUARD_INVARIANT', 'Invalid confirmation assessment');
    const id = context.request.target.id;
    await this.store.lockOrder(context, id);
    await this.store.lockAssessment(context, assessmentId);
    await this.authorize(context, context.actor.customerScope!);
    const order = await this.requireOrder(context, id);
    if (order.state === 'CONFIRMED' || order.state === 'IN_PRODUCTION') {
      if (order.confirmedAssessmentId !== assessmentId)
        reject('GUARD_CONFLICT', 'Order already confirmed against another assessment');
      reject('GUARD_IDEMPOTENT_DUP', 'Order already confirmed');
    }
    if (order.state !== 'SUBMITTED')
      reject('GUARD_STATE', 'Only submitted demand may be confirmed');
    const review = await this.store.review?.(context, id);
    if (review && !review.resolution) reject('GUARD_STATE', 'Planning review is still pending');
    const assessment = await this.requireAssessment(context, assessmentId);
    if (
      assessment.state !== 'RECORDED' ||
      assessment.orderId !== id ||
      assessment.orderBinding !== order.binding ||
      ((assessment.mode ?? 'STOCK') === 'STOCK' && (!assessment.selections || !assessment.stock)) ||
      !validTime(assessment.observedAt)
    )
      reject('GUARD_STATE', 'Matching recorded assessment required');
    if ((assessment.mode ?? 'STOCK') === 'STOCK')
      await this.stockEvidence(context, order, assessment.selections!);
    else if (assessment.mode === 'MIXED') {
      if (
        !assessment.lineMethods ||
        !assessment.selections ||
        !assessment.stock ||
        assessment.lineMethods.length !== order.items.length ||
        new Set(assessment.lineMethods.map((line) => line.itemId)).size !== order.items.length ||
        order.items.some(
          (item) => !assessment.lineMethods!.some((line) => line.itemId === item.id),
        ) ||
        !assessment.lineMethods.some((line) => line.method === 'MAKE') ||
        !assessment.lineMethods.some((line) => line.method === 'STOCK')
      )
        reject('GUARD_STATE', 'Matching mixed assessment required');
      const stockIds = new Set(
        assessment.lineMethods.filter((line) => line.method === 'STOCK').map((line) => line.itemId),
      );
      await this.stockEvidence(
        context,
        { ...order, items: order.items.filter((item) => stockIds.has(item.id)) },
        assessment.selections,
      );
    } else if (assessment.makeCandidates?.length) {
      const live = await this.currentMakeSources(context, assessment.makeCandidates);
      if (
        assessment.makeCandidates.some(
          (candidate) => live.get(candidate.unitId)?.kind !== candidate.kind,
        )
      )
        reject('GUARD_CONFLICT', 'MAKE source candidate is no longer eligible');
    }
    await this.authorize(context, order.customerId);
    const confirmed = await this.store.confirmOrder(context, id, assessmentId);
    if (
      !confirmed ||
      confirmed.state !== 'CONFIRMED' ||
      confirmed.confirmedAssessmentId !== assessmentId ||
      !validTime(confirmed.confirmedAt)
    )
      throw new TechnicalError('incompatible');
    return {
      outcome: 'accepted',
      factIdentity: id,
      sourceState: 'SUBMITTED',
      targetState: 'CONFIRMED',
      event: 'SalesOrderConfirmed',
      data: {
        orderId: id,
        assessmentId,
        customerId: order.customerId,
        state: 'CONFIRMED',
        confirmedAt: confirmed.confirmedAt!,
      },
    };
  }
  /** Inventory calls this read port; no stock mutation or forged customer context. */
  private async confirmedDemand(
    supplied: SalesContext,
    orderId: string,
    customerId: string,
    permits: ((ctx: SalesContext, customerId: string) => Promise<boolean>) | undefined,
  ): Promise<ReservationDemandView | undefined> {
    const context = snapshot(supplied);
    if (
      !validUuid(orderId) ||
      !validUuid(customerId) ||
      !permits ||
      !(await permits(context, customerId))
    )
      reject('GUARD_ACTOR', 'Reservation demand access denied');
    if (!this.store.reservationOrder || !this.store.reservationAssessment)
      throw new TechnicalError('incompatible');
    const order = await this.store.reservationOrder(context, orderId, customerId);
    if (
      !order ||
      !['CONFIRMED', 'IN_PRODUCTION'].includes(order.state) ||
      !order.confirmedAssessmentId ||
      !validTime(order.confirmedAt)
    )
      return undefined;
    const assessment = await this.store.reservationAssessment(
      context,
      order.confirmedAssessmentId,
      customerId,
    );
    if (assessment?.mode === 'MAKE') return undefined;
    if (
      !assessment ||
      assessment.state !== 'RECORDED' ||
      assessment.orderId !== order.id ||
      assessment.orderBinding !== order.binding ||
      !assessment.selections
    )
      throw new TechnicalError('incompatible');
    // Mixed stock is admitted only to the existing reservation and package
    // preparation owners. It never creates shipment or dispatch authority.
    if (
      assessment.mode === 'MIXED' &&
      ![
        'RequestReservation',
        'ActivateReservation',
        'GetReservation',
        'DraftPackage',
        'PackPackage',
        'UnpackPackage',
      ].includes(context.request.command)
    )
      return undefined;
    if (assessment.mode !== 'MIXED' && order.state !== 'CONFIRMED') return undefined;
    const stockIds =
      assessment.mode === 'MIXED'
        ? new Set(
            assessment.lineMethods
              ?.filter((line) => line.method === 'STOCK')
              .map((line) => line.itemId) ?? [],
          )
        : new Set(order.items.map((item) => item.id));
    const stockItems = order.items.filter((item) => stockIds.has(item.id));
    if (!stockItems.length || !legacyItems(stockItems)) return undefined;
    if (!(await permits(context, customerId)))
      reject('GUARD_ACTOR', 'Reservation demand access denied');
    return frozen({
      id: order.id,
      customerId: order.customerId,
      binding: order.binding,
      confirmedAt: order.confirmedAt!,
      items: stockItems.map(({ id, type, demandedKg, allowPartialShipment }) => ({
        id,
        type,
        demandedKg: demandedKg!,
        allowPartialShipment,
      })),
      selections: assessment.selections,
    });
  }
  async reservationReadDemand(
    context: SalesContext,
    orderId: string,
  ): Promise<ReservationReadDemand | undefined> {
    if (!validUuid(orderId) || !(await this.policy.canReadReservationDemand?.(context)))
      reject('GUARD_ACTOR', 'Reservation read admission required');
    const order = await this.store.order(context, orderId);
    if (
      !order ||
      !['CONFIRMED', 'IN_PRODUCTION'].includes(order.state) ||
      !order.confirmedAssessmentId ||
      !validTime(order.confirmedAt)
    )
      return undefined;
    const assessment = await this.store.assessment(context, order.confirmedAssessmentId);
    if (assessment?.mode === 'MAKE') return undefined;
    if (
      !assessment ||
      assessment.state !== 'RECORDED' ||
      !['STOCK', 'MIXED'].includes(assessment.mode ?? '') ||
      assessment.orderId !== order.id ||
      assessment.orderBinding !== order.binding ||
      !assessment.selections
    )
      throw new TechnicalError('incompatible');
    if (assessment.mode !== 'MIXED' && order.state !== 'CONFIRMED') return undefined;
    const stockIds =
      assessment.mode === 'MIXED'
        ? new Set(
            assessment.lineMethods
              ?.filter((line) => line.method === 'STOCK')
              .map((line) => line.itemId) ?? [],
          )
        : new Set(order.items.map((item) => item.id));
    const items = order.items.filter((item) => stockIds.has(item.id));
    if (!items.length || !legacyItems(items)) return undefined;
    return frozen({
      orderId: order.id,
      customerId: order.customerId,
      confirmedAssessmentId: order.confirmedAssessmentId,
      confirmedAt: order.confirmedAt!,
      items,
      selections: assessment.selections,
    });
  }
  async reservationDemand(
    context: SalesContext,
    orderId: string,
    customerId: string,
  ): Promise<ReservationDemandView | undefined> {
    return this.confirmedDemand(
      context,
      orderId,
      customerId,
      this.policy.canReserve?.bind(this.policy),
    );
  }
  /** Shipping receives confirmed demand only; no permission to mutate Sales state. */
  async shippingDemand(
    context: SalesContext,
    orderId: string,
    customerId: string,
  ): Promise<ReservationDemandView | undefined> {
    return this.confirmedDemand(
      context,
      orderId,
      customerId,
      this.policy.canShip?.bind(this.policy),
    );
  }
  /** Independently admitted read-only Shipping projection; never grants Sales commands. */
  async shippingRead(
    context: SalesContext,
    kind: 'orders' | 'order' | 'customer',
    id: string | undefined,
    afterId?: string,
    take = 26,
  ): Promise<unknown> {
    if ((kind !== 'orders' && !validUuid(id)) || !(await this.policy.canReadShipping?.(context)))
      reject('GUARD_ACTOR', 'Shipping read admission required');
    if (kind === 'customer') {
      if (id !== context.actor.customerScope) reject('GUARD_ACTOR', 'Shipping customer differs');
      const customer = await this.store.customer(context, id!);
      return { customerId: id, displayName: customer?.displayName ?? id };
    }
    if (kind === 'orders') {
      if (!this.store.shippingOrders || ![11, 26, 51].includes(take))
        throw new TechnicalError('incompatible');
      return this.store.shippingOrders(context, id, afterId, take);
    }
    const order = await this.store.order(context, id!);
    if (
      !order ||
      !['CONFIRMED', 'IN_PRODUCTION'].includes(order.state) ||
      !order.confirmedAssessmentId ||
      !validTime(order.confirmedAt)
    )
      return undefined;
    const assessment = await this.store.assessment(context, order.confirmedAssessmentId);
    if (
      !assessment ||
      assessment.state !== 'RECORDED' ||
      assessment.orderBinding !== order.binding ||
      assessment.orderId !== order.id
    )
      return undefined;
    if (order.state !== 'CONFIRMED' && assessment.mode !== 'MIXED') return undefined;
    const items =
      assessment.mode === 'MIXED'
        ? order.items.filter((item) =>
            assessment.lineMethods?.some(
              (line) => line.itemId === item.id && line.method === 'STOCK',
            ),
          )
        : order.items;
    if (!items.length || !legacyItems(items)) return undefined;
    return frozen({
      orderId: order.id,
      confirmedAt: order.confirmedAt!,
      items: items.map(({ id, demandedKg, allowPartialShipment }) => ({
        itemId: id,
        demandedKg,
        allowPartialShipment,
      })),
    });
  }
  async planningReviewRead(
    context: SalesContext,
    orderId: string | undefined,
    reviewId: string | undefined,
    afterId?: string,
    take = 26,
  ): Promise<unknown> {
    if (
      context.actor.actorRole !== 'ACT-PLAN' ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      !(await this.policy.canReadPlanning?.(context))
    )
      reject('GUARD_ACTOR', 'Planning read admission required');
    if (orderId === undefined && reviewId === undefined) {
      if (
        !this.store.pendingReviews ||
        ![11, 26, 51].includes(take) ||
        (afterId !== undefined && !validUuid(afterId))
      )
        throw new TechnicalError('incompatible');
      return this.store.pendingReviews(context, afterId, take);
    }
    if (!this.store.review || !validUuid(orderId) || !validUuid(reviewId))
      throw new TechnicalError('incompatible');
    const order = await this.store.order(context, orderId);
    if (!order) return undefined;
    const review = await this.store.review(context, orderId, reviewId);
    if (!review) return undefined;
    return { ...review, customerId: order.customerId, state: order.state, items: order.items };
  }
  /** Narrow browser-only MAKE projection; no Sales write authority is conferred. */
  async planningRead(
    context: SalesContext,
    kind: 'customer' | 'orders' | 'order' | 'reference',
    id: string | undefined,
    afterId?: string,
    take = 26,
    filters?: PlanningDemandFilters,
  ): Promise<unknown> {
    if (
      context.actor.actorRole !== 'ACT-PLAN' ||
      context.actor.temporary === true ||
      !validUuid(context.actor.customerScope) ||
      !(await this.policy.canReadPlanning?.(context)) ||
      (id !== undefined && !validUuid(id)) ||
      (afterId !== undefined && !validUuid(afterId))
    )
      reject('GUARD_ACTOR', 'Planning read admission required');
    if (kind === 'customer') {
      if (id !== context.actor.customerScope) reject('GUARD_ACTOR', 'Planning customer differs');
      const customer = await this.store.customer(context, id);
      return {
        customerId: id,
        displayName: customer?.displayName ?? id,
        ...(customer?.customerCode ? { customerCode: customer.customerCode } : {}),
      };
    }
    if (kind === 'orders') {
      if (!this.store.planningOrders || ![11, 26, 51].includes(take))
        throw new TechnicalError('incompatible');
      const rows = await this.store.planningOrders(context, id, afterId, take, filters);
      if (rows.some((r) => r.validBinding !== true)) throw new TechnicalError('incompatible');
      return rows.map((row) => ({
        orderId: row.orderId,
        orderNumber: row.orderNumber,
        state: row.state,
        confirmedAt: row.confirmedAt,
        incomingAt: row.incomingAt,
        productionAuthorized: row.productionAuthorized,
        ...(row.review ? { review: row.review } : {}),
        ...(row.planningRejection ? { planningRejection: row.planningRejection } : {}),
        customerName: row.customerName,
        ...(row.customerCode ? { customerCode: row.customerCode } : {}),
        items: row.items,
        proposalCount: row.proposalCount,
        customerId: context.actor.customerScope,
        supplyMethod: 'MAKE',
      }));
    }

    if (kind === 'reference') {
      if (!validUuid(id)) throw new TechnicalError('incompatible');
      const order = await this.store.order(context, id);
      if (!order) return undefined;
      const assessment = order.confirmedAssessmentId
        ? await this.store.reservationAssessment?.(
            context,
            order.confirmedAssessmentId,
            context.actor.customerScope,
          )
        : undefined;
      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        customerName: order.customerName,
        items:
          assessment?.mode === 'MIXED'
            ? order.items.filter((item) =>
                assessment.lineMethods?.some(
                  (line) => line.itemId === item.id && line.method === 'MAKE',
                ),
              )
            : order.items,
        proposalCount: assessment?.makeCandidates?.length ?? 0,
        ...(order.planningRejection ? { planningRejection: order.planningRejection } : {}),
      };
    }
    if (kind !== 'order' || !validUuid(id) || !this.store.reservationAssessment)
      throw new TechnicalError('incompatible');
    const order = await this.store.order(context, id);
    if (!order) return undefined;
    const review = await this.store.review?.(context, id);
    const assessment = order.confirmedAssessmentId
      ? await this.store.reservationAssessment(
          context,
          order.confirmedAssessmentId,
          context.actor.customerScope,
        )
      : await this.store.planningAssessment?.(context, id);
    const productionAuthorized = !!(
      assessment &&
      ['CONFIRMED', 'IN_PRODUCTION'].includes(order.state) &&
      assessment.state === 'RECORDED' &&
      (assessment.mode === 'MAKE' || assessment.mode === 'MIXED') &&
      assessment.orderId === order.id &&
      assessment.orderBinding === order.binding &&
      !order.planningRejection
    );
    if (!productionAuthorized && !review && !order.planningRejection && order.state !== 'DECLINED')
      return undefined;
    const candidates = assessment?.makeCandidates;
    const customer = await this.store.customer(context, order.customerId);
    const live = candidates?.length
      ? await this.currentMakeSources(context, candidates)
      : undefined;
    const staleIds = [
      ...new Set(
        candidates
          ?.filter((candidate) => !live?.has(candidate.unitId))
          .map((candidate) => candidate.unitId),
      ),
    ];
    const historical = new Map<
      string,
      {
        kind: string;
        material: Omit<NonNullable<StockView['material']>, 'onHandKg' | 'reservedKg'>;
      }
    >();
    if (staleIds.length && this.inventory.readMakeSourceDetails) {
      this.makeReadAdmissions.add(context);
      try {
        for (const row of await this.inventory.readMakeSourceDetails(context, staleIds))
          historical.set(row.unitId, row);
      } finally {
        this.makeReadAdmissions.delete(context);
      }
    }
    return frozen({
      orderId: order.id,
      orderNumber: order.orderNumber,
      productionAuthorized,
      ...(review ? { review } : {}),
      ...(order.planningRejection ? { planningRejection: order.planningRejection } : {}),
      incomingAt: review?.referredAt ?? order.confirmedAt ?? order.planningRejection?.rejectedAt,
      customerId: order.customerId,
      customerName: order.customerName,
      ...(customer?.customerCode ? { customerCode: customer.customerCode } : {}),
      state: order.state,
      confirmedAt: order.confirmedAt ?? review?.referredAt ?? order.planningRejection?.rejectedAt,
      ...(assessment ? { assessmentId: assessment.id } : {}),
      supplyMethod: 'MAKE',
      ...(!legacyItems(order.items) ? { massStatus: 'REQUIRES_TECHNICAL_ASSESSMENT' } : {}),
      ...(assessment?.observedAt ? { assessmentObservedAt: assessment.observedAt } : {}),
      ...(candidates?.length
        ? {
            makeCandidates: candidates.map((candidate) => {
              const unit = live?.get(candidate.unitId);
              const previous = historical.get(candidate.unitId);
              return {
                ...candidate,
                eligible: unit?.kind === candidate.kind,
                ...(unit?.kind === candidate.kind
                  ? { currentAvailableKg: unit.availableKg, ...unit.material }
                  : previous?.kind === candidate.kind
                    ? previous.material
                    : {}),
              };
            }),
          }
        : {}),
      items:
        assessment?.mode === 'MIXED'
          ? order.items.filter((item) =>
              assessment.lineMethods?.some(
                (line) => line.itemId === item.id && line.method === 'MAKE',
              ),
            )
          : order.items,
    });
  }
  /** Narrow MAKE demand port; never trusts finished-stock availability or changes Sales on registration. */
  async executionReference(
    context: SalesContext,
    orderId: string,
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
  > {
    if (
      !validUuid(orderId) ||
      !validUuid(itemId) ||
      !this.policy.canReadExecution ||
      !(await this.policy.canReadExecution(context))
    )
      reject('GUARD_ACTOR', 'Execution read admission required');
    const order = await this.store.order(context, orderId),
      item = order?.items.find((row) => row.id === itemId);
    if (
      !order ||
      !item ||
      order.customerId !== context.actor.customerScope ||
      !['CONFIRMED', 'IN_PRODUCTION'].includes(order.state)
    )
      return undefined;
    return frozen({
      customerName: order.customerName,
      description: item.description,
      type: item.type,
      ...(item.requestedPieces !== undefined
        ? { requestedPieces: item.requestedPieces, dimensionsMm: item.dimensionsMm }
        : { demandedKg: item.demandedKg }),
    });
  }
  async productionDemand(
    supplied: SalesContext,
    orderId: string,
    customerId: string,
  ): Promise<ProductionDemandView | undefined> {
    const context = snapshot(supplied);
    if (
      !validUuid(orderId) ||
      !validUuid(customerId) ||
      context.actor.temporary === true ||
      !['ACT-PLAN', 'ACT-OP'].includes(context.actor.actorRole) ||
      context.actor.customerScope !== customerId ||
      !this.policy.canProduce ||
      !(await this.policy.canProduce(context, customerId))
    )
      reject('GUARD_ACTOR', 'Production demand access denied');
    if (!this.store.productionOrder || !this.store.reservationAssessment)
      throw new TechnicalError('incompatible');
    const order = await this.store.productionOrder(context, orderId, customerId);
    if (
      !order ||
      order.planningRejection !== undefined ||
      !['CONFIRMED', 'IN_PRODUCTION'].includes(order.state) ||
      !order.confirmedAssessmentId ||
      !validTime(order.confirmedAt)
    )
      return undefined;
    const assessment = await this.store.reservationAssessment(
      context,
      order.confirmedAssessmentId,
      customerId,
    );
    if (
      !assessment ||
      assessment.state !== 'RECORDED' ||
      !['MAKE', 'MIXED'].includes(assessment.mode ?? '')
    )
      return undefined;
    if (assessment.orderId !== order.id || assessment.orderBinding !== order.binding)
      throw new TechnicalError('incompatible');
    if (!(await this.policy.canProduce(context, customerId)))
      reject('GUARD_ACTOR', 'Production demand access denied');
    return frozen({
      id: order.id,
      customerId: order.customerId,
      binding: order.binding,
      confirmedAt: order.confirmedAt!,
      items: order.items
        .filter(
          (item) =>
            assessment.mode === 'MAKE' ||
            assessment.lineMethods?.some(
              (line) => line.itemId === item.id && line.method === 'MAKE',
            ),
        )
        .map((item) => ({
          id: item.id,
          type: item.type,
          allowPartialShipment: item.allowPartialShipment,
          ...(item.demandedKg !== undefined
            ? { demandedKg: item.demandedKg }
            : { requestedPieces: item.requestedPieces }),
        })),
    });
  }
  /** Sales-owned released-plan reference, in the caller's same transaction; no registration auto-start. */
  async startMake(
    supplied: SalesContext,
    orderId: string,
    productionOrderId: string,
    itemId: string,
  ): Promise<void> {
    const context = snapshot(supplied);
    if (
      context.actor.actorRole !== 'ACT-PLAN' ||
      context.request.command !== 'ReleaseProductionOrder' ||
      context.request.contract_version !== 1 ||
      context.request.target.kind !== 'production-order' ||
      context.request.target.id !== productionOrderId ||
      !validUuid(productionOrderId) ||
      !validUuid(orderId) ||
      !validUuid(itemId) ||
      !this.policy.canStartMake ||
      !(await this.policy.canStartMake(context, orderId, productionOrderId, itemId))
    )
      reject('GUARD_ACTOR', 'Production release authority required');
    await this.store.lockOrder(context, orderId);
    const demand = await this.productionDemand(context, orderId, context.actor.customerScope ?? '');
    if (!demand || !demand.items.some((item) => item.id === itemId))
      reject('GUARD_ACTOR', 'MAKE demand unavailable');
    if (!(await this.policy.canStartMake(context, orderId, productionOrderId, itemId)))
      reject('GUARD_ACTOR', 'Production release admission withdrawn');
    if (!this.store.startMake) throw new TechnicalError('incompatible');
    if (!(await this.store.startMake(context, orderId, productionOrderId, itemId)))
      reject('GUARD_CONFLICT', 'Production reference differs');
  }
  /** Internal minimal contender evidence; never exported through command/query HTTP. Exact PG timestamps remain in SQL. */
  async reservationCompetitors(
    supplied: SalesContext,
    orderId: string,
    customerId: string,
    unitId: string,
  ): Promise<readonly ReservationCompetitor[]> {
    const context = snapshot(supplied);
    if (
      !validUuid(orderId) ||
      !validUuid(customerId) ||
      !validUuid(unitId) ||
      !this.policy.canReserve ||
      !(await this.policy.canReserve(context, customerId))
    )
      reject('GUARD_ACTOR', 'Reservation demand access denied');
    if (!this.store.reservationCompetitors) throw new TechnicalError('incompatible');
    return this.store.reservationCompetitors(context, orderId, customerId, unitId);
  }
  async getOrder(supplied: SalesContext, id: string): Promise<SalesOrder | undefined> {
    const context = snapshot(supplied);
    if (!validUuid(id)) reject('GUARD_INVARIANT', 'Invalid order identity');
    await this.authorize(context, context.actor.customerScope ?? '');
    const order = await this.store.order(context, id);
    if (!order) return undefined;
    await this.authorize(context, order.customerId);
    return frozen(order);
  }
  /** APR-028 minimal org-scoped reference validation, using existing Sales lookup/FK. No Sales state gate or mutation. */
  async invoiceReference(
    supplied: SalesContext,
    orderId: string,
    customerId: string,
  ): Promise<{ id: string; customerId: string } | undefined> {
    const ctx = snapshot(supplied);
    if (
      !validUuid(orderId) ||
      !validUuid(customerId) ||
      ctx.actor.actorRole !== 'ACT-SALES' ||
      ctx.actor.customerScope !== undefined ||
      ctx.actor.temporary === true ||
      ctx.request.command !== 'RecordIssuedInvoiceEvidence' ||
      ctx.request.contract_version !== 1 ||
      ctx.request.target.kind !== 'invoice-evidence' ||
      !validUuid(ctx.request.target.id) ||
      ctx.request.payload.salesOrderId !== orderId ||
      ctx.request.payload.customerId !== customerId ||
      !this.policy.canRecordInvoiceEvidence ||
      !(await this.policy.canRecordInvoiceEvidence(ctx))
    )
      reject('GUARD_ACTOR', 'Invoice evidence reference access denied');
    if (!this.store.reservationOrder) throw new TechnicalError('incompatible');
    const order = await this.store.reservationOrder(ctx, orderId, customerId);
    if (!(await this.policy.canRecordInvoiceEvidence(ctx)))
      reject('GUARD_ACTOR', 'Invoice evidence reference access denied');
    return order ? Object.freeze({ id: order.id, customerId: order.customerId }) : undefined;
  }
  async getAssessment(
    supplied: SalesContext,
    id: string,
  ): Promise<FulfillmentAssessment | undefined> {
    const context = snapshot(supplied);
    if (!validUuid(id)) reject('GUARD_INVARIANT', 'Invalid assessment identity');
    await this.authorize(context, context.actor.customerScope ?? '');
    const assessment = await this.store.assessment(context, id);
    if (!assessment) return undefined;
    await this.authorize(context, assessment.customerId);
    return frozen(assessment);
  }
}
