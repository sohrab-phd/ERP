import type { FinalWeighingContext } from './final-weighing.js';

export type FinalWeighingOrder = {
  orderId: string;
  customerId: string;
  orderNumber: string;
  items: { id: string; description: string; demandedKg?: string }[];
  mode: 'MAKE' | 'STOCK' | 'MIXED';
  lineMethods?: { itemId: string; method: 'MAKE' | 'STOCK' }[] | null;
  selections: { itemId: string; unitIds: string[] }[] | null;
  binding: string;
};
export type FinalWeighingUnit = {
  itemId: string;
  unitId: string;
  kg: string;
  reservationId?: string;
  sourceId: string;
  finalizationId?: string;
};
export interface FinalWeighingOwnerReads {
  sales: {
    candidates(ctx: FinalWeighingContext, after?: string): Promise<string[]>;
    order(ctx: FinalWeighingContext, id: string): Promise<FinalWeighingOrder | undefined>;
  };
  shipping: {
    packed(
      ctx: FinalWeighingContext,
      order: FinalWeighingOrder,
    ): Promise<FinalWeighingUnit[] | undefined>;
  };
  production: {
    completed(
      ctx: FinalWeighingContext,
      order: FinalWeighingOrder,
    ): Promise<FinalWeighingUnit[] | undefined>;
  };
  inventory: {
    verify(
      ctx: FinalWeighingContext,
      order: FinalWeighingOrder,
      units: FinalWeighingUnit[],
      lock: boolean,
    ): Promise<boolean>;
  };
}
