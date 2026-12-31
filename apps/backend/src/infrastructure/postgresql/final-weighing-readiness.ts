import type { JsonObject } from '@navard/shared-kernel';
import type {
  FinalWeighingContext,
  FinalWeighingReadyOrder,
  FinalWeighingOwnerReads,
} from '../../modules/sales/index.js';
/** Caller holds the common Sales-order lock during command execution. */
export class PostgresFinalWeighingReadiness {
  constructor(private readonly reads: FinalWeighingOwnerReads) {}
  candidateIds(ctx: FinalWeighingContext, after?: string) {
    return this.reads.sales.candidates(ctx, after);
  }
  async lockAndRead(ctx: FinalWeighingContext, id: string) {
    return this.load(ctx, id, true);
  }
  async read(ctx: FinalWeighingContext, id: string) {
    return this.load(ctx, id, false);
  }
  private async load(
    ctx: FinalWeighingContext,
    id: string,
    lock: boolean,
  ): Promise<FinalWeighingReadyOrder | undefined> {
    const order = await this.reads.sales.order(ctx, id);
    if (
      !order ||
      !order.orderNumber ||
      !Array.isArray(order.items) ||
      !order.items.length ||
      order.items.length > 8 ||
      !['MAKE', 'STOCK', 'MIXED'].includes(order.mode)
    )
      return;
    // The Production owner supplies only declared, completed product evidence.
    if (
      order.mode === 'MIXED' &&
      (!order.lineMethods ||
        order.lineMethods.length !== order.items.length ||
        new Set(order.lineMethods.map((line) => line.itemId)).size !== order.items.length ||
        order.items.some(
          (item) =>
            !order.lineMethods!.some(
              (line) => line.itemId === item.id && ['MAKE', 'STOCK'].includes(line.method),
            ),
        ) ||
        !order.lineMethods.some((line) => line.method === 'MAKE') ||
        !order.lineMethods.some((line) => line.method === 'STOCK'))
    )
      return;
    const makeItems = order.items.filter(
      (item) =>
        order.mode === 'MAKE' ||
        (order.mode === 'MIXED' &&
          order.lineMethods!.some((line) => line.itemId === item.id && line.method === 'MAKE')),
    );
    const stockItems = order.items.filter(
      (item) =>
        order.mode === 'STOCK' ||
        (order.mode === 'MIXED' &&
          order.lineMethods!.some((line) => line.itemId === item.id && line.method === 'STOCK')),
    );
    const make = makeItems.length
      ? await this.reads.production.completed(ctx, { ...order, mode: 'MAKE', items: makeItems })
      : [];
    const stock = stockItems.length
      ? await this.reads.shipping.packed(ctx, { ...order, mode: 'STOCK', items: stockItems })
      : [];
    if (!make || !stock) return;
    const units = [...make, ...stock];
    if (!units || !(await this.reads.inventory.verify(ctx, order, units, lock))) return;
    // The existing reservation contract caps each line at its demanded kg.
    // All current packed claims must cover that complete demand, not merely
    // match units that were observed at assessment time.
    if (
      stockItems.some(
        (item) =>
          !item.demandedKg ||
          !/^[1-9][0-9]{0,19}$/u.test(item.demandedKg) ||
          units
            .filter((unit) => unit.itemId === item.id)
            .reduce((sum, unit) => sum + BigInt(unit.kg), 0n) !== BigInt(item.demandedKg),
      )
    )
      return;
    const products = order.items.map((item) => ({
      itemId: item.id,
      description: item.description,
      ...(item.demandedKg ? { orderedKg: item.demandedKg } : {}),
      referenceKg: units
        .filter((x) => x.itemId === item.id)
        .reduce((sum, x) => sum + BigInt(x.kg), 0n)
        .toString(),
    }));
    if (products.some((p) => p.referenceKg === '0')) return;
    const referenceKg = units.reduce((sum, x) => sum + BigInt(x.kg), 0n).toString();
    return {
      orderId: order.orderId,
      customerId: order.customerId,
      orderNumber: order.orderNumber,
      products,
      referenceKg,
      referenceKind:
        order.mode === 'MAKE'
          ? 'PRODUCTION_OUTPUT'
          : order.mode === 'STOCK'
            ? 'PACKED_STOCK'
            : 'MIXED',
      sourceBinding: {
        mode: order.mode,
        ...(order.mode === 'MIXED' ? { lineMethods: order.lineMethods } : {}),
        orderBinding: order.binding,
        units,
      } as unknown as JsonObject,
    };
  }
}
