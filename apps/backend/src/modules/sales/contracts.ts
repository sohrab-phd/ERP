import type { CommandRequest, ExecutionContext, TransactionContext } from '@navard/shared-kernel';

export const salesTypes = ['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'] as const;
export type SalesType = (typeof salesTypes)[number];
export interface SalesContext {
  actor: ExecutionContext;
  request: CommandRequest;
  transaction: TransactionContext;
}
export interface Customer {
  id: string;
  displayName: string;
}
export interface SalesItem {
  id: string;
  type: SalesType;
  description: string;
  demandedKg: string;
  allowPartialShipment: boolean;
}
export interface SalesOrder {
  id: string;
  customerId: string;
  customerName: string;
  items: readonly SalesItem[];
  commercialTerms: 'NOT_SUPPLIED';
  binding: string;
  state: 'DRAFT' | 'SUBMITTED' | 'CONFIRMED' | 'IN_PRODUCTION';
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
}
export interface FulfillmentAssessment {
  id: string;
  orderId: string;
  orderBinding: string;
  customerId: string;
  binding: string;
  state: 'DRAFT' | 'RECORDED';
  mode?: 'STOCK' | 'MAKE';
  selections?: readonly StockSelection[];
  stock?: readonly StockView[];
  observedAt?: string;
}
/** Sales-owned persistence; all lookups are customer-scoped on the supplied transaction. */
export interface SalesStore {
  planningOrders?(
    context: SalesContext,
    orderId: string | undefined,
    afterId: string | undefined,
    take: number,
  ): Promise<
    readonly { orderId: string; state: string; confirmedAt: string; validBinding: boolean }[]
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
  ): Promise<FulfillmentAssessment | undefined>;
  customer(context: SalesContext, id: string): Promise<Customer | undefined>;
  order(context: SalesContext, id: string): Promise<SalesOrder | undefined>;
  createOrder(context: SalesContext, order: SalesOrder): Promise<void>;
  submitOrder(context: SalesContext, id: string): Promise<boolean>;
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
  readStock(context: SalesContext, unitIds: readonly string[]): Promise<readonly StockView[]>;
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
  items: readonly SalesItem[];
  selections: readonly StockSelection[];
}
export interface ProductionDemandView {
  id: string;
  customerId: string;
  binding: string;
  confirmedAt: string;
  items: readonly { id: string; type: string; demandedKg: string; allowPartialShipment: boolean }[];
}
export interface SalesPolicy {
  canReadPlanning?(context: SalesContext): Promise<boolean>;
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
