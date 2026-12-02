import { validUuid } from '@navard/shared-kernel';
import type { ProductionReadContext } from './browser-reads.js';

export type SalesProductionStatus =
  'PLANNING' | 'READY' | 'PRODUCING' | 'BLOCKED' | 'COMPLETED' | 'CLOSED';
export interface SalesProductionProgressStore {
  salesOrders(
    ctx: ProductionReadContext,
    ids: readonly string[],
  ): Promise<
    readonly {
      id: string;
      salesOrderId: string;
      itemId: string;
      state: string;
    }[]
  >;
  blockedOrders(ctx: ProductionReadContext, ids: readonly string[]): Promise<readonly string[]>;
  processedItems(
    ctx: ProductionReadContext,
    ids: readonly string[],
  ): Promise<
    readonly {
      salesOrderId: string;
      itemId: string;
      active?: boolean;
      completedPieces?: string;
    }[]
  >;
}
/** Production-owned, customer-scoped status projection; it grants no Planning or execution authority. */
export class ProductionSalesProgressReads {
  constructor(
    private readonly store: SalesProductionProgressStore,
    private readonly admitted: (ctx: ProductionReadContext) => boolean,
  ) {}
  async query(ctx: ProductionReadContext, orderIds: readonly string[]) {
    if (
      !this.admitted(ctx) ||
      ctx.actor.actorRole !== 'ACT-SALES' ||
      ctx.actor.temporary === true ||
      !validUuid(ctx.actor.customerScope) ||
      orderIds.length > 51 ||
      orderIds.some((id) => !validUuid(id)) ||
      new Set(orderIds).size !== orderIds.length
    )
      throw new Error('Sales production progress unavailable');
    if (!orderIds.length) return [];
    const rows = await this.store.salesOrders(ctx, orderIds);
    const blocked = new Set(
      await this.store.blockedOrders(
        ctx,
        rows.map((row) => row.id),
      ),
    );
    const progress = await this.store.processedItems(ctx, orderIds);
    return orderIds.flatMap((orderId) => {
      const orders = rows.filter((row) => row.salesOrderId === orderId);
      if (!orders.length) return [];
      const states = orders.map((row) => row.state);
      const active = orders.filter((row) => !['COMPLETED', 'CLOSED'].includes(row.state));
      const status: SalesProductionStatus = active.some((row) => blocked.has(row.id))
        ? 'BLOCKED'
        : states.some((state) => ['IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(state))
          ? 'PRODUCING'
          : states.includes('RELEASED')
            ? 'READY'
            : states.some((state) => ['DRAFT', 'PLANNED'].includes(state))
              ? 'PLANNING'
              : states.every((state) => state === 'CLOSED')
                ? 'CLOSED'
                : 'COMPLETED';
      return [
        {
          orderId,
          status,
          coveredItemIds: [...new Set(orders.map((row) => row.itemId))],
          completedItems: progress
            .filter((row) => row.salesOrderId === orderId && row.active === false)
            .map((row) => ({
              itemId: row.itemId,
              ...(row.completedPieces === undefined
                ? {}
                : { completedPieces: row.completedPieces }),
            })),
        },
      ];
    });
  }
}
