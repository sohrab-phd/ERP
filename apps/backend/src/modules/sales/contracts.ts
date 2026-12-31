import type {
  CommandRequest,
  ExecutionContext,
  TransactionContext,
  JsonObject,
} from '@navard/shared-kernel';

export const salesTypes = ['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'] as const;
export const reviewCategories = ['TECHNICAL', 'MATERIAL', 'CAPACITY'] as const;
export const feasibilityDecisions = ['FEASIBLE', 'NOT_FEASIBLE'] as const;
export type ReviewCategory = (typeof reviewCategories)[number];
export type FeasibilityDecision = (typeof feasibilityDecisions)[number];
export interface SalesReview {
  reviewId: string;
  orderId: string;
  category: ReviewCategory;
  reason: string;
  referredAt: string;
  resolution?: { decision: FeasibilityDecision; reason: string; decidedAt: string };
}
export type SalesType = (typeof salesTypes)[number];
export interface SalesContext {
  actor: ExecutionContext;
  request: CommandRequest;
  transaction: TransactionContext;
}
export interface Customer {
  id: string;
  displayName: string;
  customerCode?: string;
}
export interface PlanningDemandFilters {
  search?: string;
  itemType?: string;
  history?: boolean;
}
interface SalesItemBase {
  id: string;
  type: SalesType;
  description: string;
  allowPartialShipment: boolean;
}
export interface LegacySalesItem extends SalesItemBase {
  demandedKg: string;
  requestedPieces?: never;
  dimensionsMm?: never;
  grade?: never;
  deliveryInstructions?: never;
}
export interface PieceSalesItem extends SalesItemBase {
  demandedKg?: never;
  requestedPieces: string;
  dimensionsMm: { thickness?: string; width?: string; length?: string };
  grade?: string;
  deliveryInstructions?: string;
}
export type SalesItem = LegacySalesItem | PieceSalesItem;
export interface SalesRegistration {
  revision: number;
  stage: 'SPECIFICATIONS' | 'SUPPLY' | 'REVIEW' | 'FINALIZED' | 'DISCARDED';
  lines: readonly JsonObject[];
  recommendations: readonly { itemId: string; unitIds: readonly string[] }[];
  supplyMethod: 'MAKE' | 'DELEGATE' | 'STOCK';
}
export interface SalesOrder {
  id: string;
  orderNumber?: string;
  registration?: SalesRegistration;
  createdAt?: string;
  planningRejection?: { reason: string; rejectedAt: string };
  customerId: string;
  customerName: string;
  items: readonly SalesItem[];
  commercialTerms: 'NOT_SUPPLIED';
  binding: string;
  state: 'DRAFT' | 'SUBMITTED' | 'CONFIRMED' | 'IN_PRODUCTION' | 'DECLINED';
  declineReason?: string;
  declinedAt?: string;
  confirmedAt?: string;
  confirmedAssessmentId?: string;
}
export interface StockSelection {
  itemId: string;
  unitIds: readonly string[];
}
export interface StockView {
  unitId: string;
  kind: string;
  state: string;
  availableKg: string;
  material?: SourceMaterialDetail;
}
export interface SourceMaterialDetail {
  materialName?: string;
  internalCode?: string;
  productCode?: string;
  widthM?: string;
  thicknessMm?: string;
  lengthM?: string;
  grade?: string;
  color?: string;
  locationId: string;
  locationLabel?: string;
  onHandKg: string;
  reservedKg: string;
}
export interface MakeCandidate {
  itemId: string;
  unitId: string;
  kind: SalesType;
  availableKg: string;
}
export interface FulfillmentAssessment {
  id: string;
  orderId: string;
  orderBinding: string;
  customerId: string;
  binding: string;
  state: 'DRAFT' | 'RECORDED';
  mode?: 'STOCK' | 'MAKE' | 'MIXED';
  lineMethods?: readonly { itemId: string; method: 'MAKE' | 'STOCK' }[];
  selections?: readonly StockSelection[];
  stock?: readonly StockView[];
  makeCandidates?: readonly MakeCandidate[];
  observedAt?: string;
}
/** Sales-owned persistence; all lookups are customer-scoped on the supplied transaction. */
export interface SalesStore {
  createCustomer?(
    context: SalesContext,
    customer: Customer & { customerCode: string },
  ): Promise<boolean>;
  planningOrders?(
    context: SalesContext,
    orderId: string | undefined,
    afterId: string | undefined,
    take: number,
    filters?: PlanningDemandFilters,
  ): Promise<
    readonly {
      orderId: string;
      orderNumber?: string;
      incomingAt?: string;
      productionAuthorized?: boolean;
      review?: SalesReview;
      planningRejection?: { reason: string; rejectedAt: string };
      state: string;
      confirmedAt: string;
      validBinding: boolean;
      customerName: string;
      customerCode?: string;
      items: readonly SalesItem[];
      proposalCount: number;
    }[]
  >;
  shippingOrders?(
    context: SalesContext,
    orderId: string | undefined,
    afterId: string | undefined,
    take: number,
  ): Promise<readonly { orderId: string; confirmedAt: string }[]>;
  lockOrder(context: SalesContext, id: string): Promise<void>;
  reservationOrder?(
    context: SalesContext,
    id: string,
    customerId: string,
  ): Promise<SalesOrder | undefined>;
  planningAssessment?(
    context: SalesContext,
    orderId: string,
  ): Promise<FulfillmentAssessment | undefined>;
  reservationAssessment?(
    context: SalesContext,
    id: string,
    customerId: string,
  ): Promise<FulfillmentAssessment | undefined>;
  reservationCompetitors?(
    context: SalesContext,
    orderId: string,
    customerId: string,
    unitId: string,
  ): Promise<readonly ReservationCompetitor[]>;
  productionOrder?(
    context: SalesContext,
    id: string,
    customerId: string,
  ): Promise<SalesOrder | undefined>;
  startMake?(
    context: SalesContext,
    orderId: string,
    productionOrderId: string,
    itemId: string,
  ): Promise<boolean>;
  recordMakeAssessment?(
    context: SalesContext,
    id: string,
    candidates?: readonly MakeCandidate[],
  ): Promise<FulfillmentAssessment | undefined>;
  recordMixedAssessment?(
    context: SalesContext,
    id: string,
    lineMethods: readonly { itemId: string; method: 'MAKE' | 'STOCK' }[],
    selections: readonly StockSelection[],
    stock: readonly StockView[],
  ): Promise<FulfillmentAssessment | undefined>;
  customer(context: SalesContext, id: string): Promise<Customer | undefined>;
  order(context: SalesContext, id: string): Promise<SalesOrder | undefined>;
  createOrder(context: SalesContext, order: SalesOrder): Promise<void>;
  saveRegistration?(
    context: SalesContext,
    id: string,
    expectedRevision: number,
    registration: SalesRegistration,
    finalized?: { items: readonly SalesItem[]; binding: string },
  ): Promise<SalesOrder | undefined>;
  submitOrder(context: SalesContext, id: string): Promise<boolean>;
  rejectPlanningOrder?(
    context: SalesContext,
    id: string,
    reason: string,
  ): Promise<SalesOrder | undefined>;
  declineOrder?(context: SalesContext, id: string, reason: string): Promise<SalesOrder | undefined>;
  referOrder?(
    context: SalesContext,
    review: Pick<SalesReview, 'orderId' | 'reviewId' | 'category' | 'reason'>,
  ): Promise<SalesReview | undefined>;
  resolveReview?(
    context: SalesContext,
    orderId: string,
    reviewId: string,
    decision: FeasibilityDecision,
    reason: string,
  ): Promise<SalesReview | undefined>;
  review?(
    context: SalesContext,
    orderId: string,
    reviewId?: string,
  ): Promise<SalesReview | undefined>;
  pendingReviews?(
    context: SalesContext,
    afterId: string | undefined,
    take: number,
  ): Promise<readonly SalesReview[]>;
  confirmOrder(
    context: SalesContext,
    id: string,
    assessmentId: string,
  ): Promise<SalesOrder | undefined>;
  lockAssessment(context: SalesContext, id: string): Promise<void>;
  assessment(context: SalesContext, id: string): Promise<FulfillmentAssessment | undefined>;
  createAssessment(context: SalesContext, assessment: FulfillmentAssessment): Promise<void>;
  recordAssessment(
    context: SalesContext,
    id: string,
    selections: readonly StockSelection[],
    stock: readonly StockView[],
  ): Promise<FulfillmentAssessment | undefined>;
}
/** Inventory availability is a read; it neither reserves nor guarantees future stock. */
export interface InventorySalesPort {
  readMakeSourceDetails?(
    context: SalesContext,
    unitIds: readonly string[],
  ): Promise<
    readonly {
      unitId: string;
      kind: string;
      material: Omit<SourceMaterialDetail, 'onHandKg' | 'reservedKg'>;
    }[]
  >;
  readStock(context: SalesContext, unitIds: readonly string[]): Promise<readonly StockView[]>;
  readMakeCandidates?(
    context: SalesContext,
    unitIds: readonly string[],
  ): Promise<readonly StockView[]>;
}
export interface ReservationCompetitor {
  orderId: string;
  itemId: string;
  demandedKg: string;
}
export interface ReservationDemandView {
  id: string;
  customerId: string;
  binding: string;
  confirmedAt: string;
  items: readonly { id: string; type: string; demandedKg: string; allowPartialShipment: boolean }[];
  selections: readonly StockSelection[];
}
/** Narrow confirmed STOCK projection for the separately admitted Reservation reader. */
export interface ReservationReadDemand {
  orderId: string;
  customerId: string;
  confirmedAssessmentId: string;
  confirmedAt: string;
  items: readonly LegacySalesItem[];
  selections: readonly StockSelection[];
}
export interface ProductionDemandView {
  id: string;
  customerId: string;
  binding: string;
  confirmedAt: string;
  items: readonly (Pick<SalesItem, 'id' | 'type' | 'allowPartialShipment'> &
    (
      | { demandedKg: string; requestedPieces?: never }
      | { requestedPieces: string; demandedKg?: never }
    ))[];
}
export interface SalesPolicy {
  canReadRegistrationMaterials?(context: SalesContext): Promise<boolean>;
  canRejectPlanningOrder?(context: SalesContext, orderId: string): Promise<boolean>;
  canResolveReview?(context: SalesContext): Promise<boolean>;
  grantCreatedCustomer?(context: SalesContext, customerId: string): Promise<boolean>;
  canReadPlanning?(context: SalesContext): Promise<boolean>;
  canReadExecution?(context: SalesContext): Promise<boolean>;
  canReadShipping?(context: SalesContext): Promise<boolean>;
  canReadReservationDemand?(context: SalesContext): Promise<boolean>;
  canRecordInvoiceEvidence?(context: SalesContext): Promise<boolean>;
  canAccess(context: SalesContext, customerId: string): Promise<boolean>;
  canReserve?(context: SalesContext, customerId: string): Promise<boolean>;
  canShip?(context: SalesContext, customerId: string): Promise<boolean>;
  canProduce?(context: SalesContext, customerId: string): Promise<boolean>;
  canStartMake?(
    context: SalesContext,
    salesOrderId: string,
    productionOrderId: string,
    itemId: string,
  ): Promise<boolean>;
}
