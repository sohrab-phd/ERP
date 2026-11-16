import { validUuid, type ExecutionContext, type TransactionContext } from '@navard/shared-kernel';
import { Kg } from './quantity.js';
import { shipmentEffectId } from './shipping.js';
export interface InventoryShippingReadContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface InventoryShippingReadEntry {
  reservationId: string;
  unitId: string;
  itemId: string;
  kg: string;
}
export interface InventoryShippingEvidence extends InventoryShippingReadEntry {
  orderId: string;
  state: string;
  unitState: string | null;
  unitScope: string | null;
  activeClaimId: string | null;
  claimUnitId: string | null;
  claimDemandId: string | null;
  claimKg: string | null;
  claimState: string | null;
  onHand: string;
  reserved: string;
  ledgerRows: number;
  balanceOnHand: string | null;
  balanceReserved: string | null;
  dispatchId: string | null;
  consumeEffectId: string | null;
  outEffectId: string | null;
  validConsumed: boolean;
}
export interface InventoryShippingReadStore {
  requests(
    ctx: InventoryShippingReadContext,
    orderId: string,
    afterId: string | undefined,
    take: number,
  ): Promise<readonly { reservationId: string }[]>;
  evidence(
    ctx: InventoryShippingReadContext,
    orderId: string,
    ids: readonly string[],
  ): Promise<readonly InventoryShippingEvidence[]>;
}
export class InventoryShippingReadError extends Error {
  constructor() {
    super('Inventory Shipping evidence unavailable');
  }
}
const fail = (): never => {
  throw new InventoryShippingReadError();
};
/** Internal owner port only. No general Inventory browsing or posting capability. */
export class InventoryShippingReads {
  constructor(
    private readonly store: InventoryShippingReadStore,
    private readonly admitted: (ctx: InventoryShippingReadContext) => boolean,
  ) {}
  private guard(ctx: InventoryShippingReadContext, orderId: string) {
    if (
      !this.admitted(ctx) ||
      ctx.actor.actorRole !== 'ACT-SHIP' ||
      ctx.actor.temporary === true ||
      !validUuid(ctx.actor.customerScope) ||
      !validUuid(orderId)
    )
      fail();
  }
  private check(ctx: InventoryShippingReadContext, r: InventoryShippingEvidence) {
    if (
      ![r.reservationId, r.orderId, r.unitId, r.itemId].every(validUuid) ||
      (r.unitScope !== '' && r.unitScope !== ctx.actor.customerScope) ||
      !r.unitState ||
      r.activeClaimId !== r.reservationId ||
      r.claimUnitId !== r.unitId ||
      r.claimDemandId !== r.orderId ||
      r.claimKg === null ||
      Kg.parse(r.claimKg).compare(Kg.parse(r.kg)) !== 0 ||
      r.balanceOnHand === null ||
      r.balanceReserved === null ||
      r.ledgerRows > 10000 ||
      r.ledgerRows < 1 ||
      Kg.parse(r.balanceOnHand).compare(Kg.parse(r.onHand)) !== 0 ||
      Kg.parse(r.balanceReserved).compare(Kg.parse(r.reserved)) !== 0 ||
      Kg.parse(r.onHand).compare(Kg.zero()) < 0 ||
      Kg.parse(r.reserved).compare(Kg.zero()) < 0 ||
      Kg.parse(r.reserved).compare(Kg.parse(r.onHand)) > 0
    )
      fail();
  }
  async reservations(
    ctx: InventoryShippingReadContext,
    orderId: string,
    afterId: string | undefined,
    take: number,
  ) {
    this.guard(ctx, orderId);
    if (![11, 26, 51].includes(take) || (afterId !== undefined && !validUuid(afterId))) fail();
    const requests = await this.store.requests(ctx, orderId, afterId, take);
    if (
      requests.length > take ||
      requests.some((r) => !validUuid(r.reservationId)) ||
      new Set(requests.map((r) => r.reservationId)).size !== requests.length
    )
      fail();
    if (!requests.length) return [];
    const rows = await this.store.evidence(
      ctx,
      orderId,
      requests.map((r) => r.reservationId),
    );
    if (
      rows.length !== requests.length ||
      new Set(rows.map((r) => r.reservationId)).size !== rows.length
    )
      fail();
    return requests.map((request) => {
      const r = rows.find((r) => r.reservationId === request.reservationId);
      if (!r || r.orderId !== orderId) return fail();
      this.check(ctx, r);
      if (r.state !== 'ACTIVE' || r.claimState !== 'ACTIVE') fail();
      let reason: string | undefined;
      if (!/^[1-9][0-9]{0,19}$/u.test(r.kg) || r.kg.endsWith('\n')) reason = 'NOT_WHOLE_KG';
      else if (
        Kg.parse(r.kg).compare(Kg.parse(r.onHand)) !== 0 ||
        Kg.parse(r.kg).compare(Kg.parse(r.reserved)) !== 0
      )
        reason = 'PARTIAL_UNIT';
      else if (r.unitState === 'PACKED') reason = 'ALREADY_PACKED';
      else if (r.unitState !== 'RESERVED') reason = 'UNIT_STATE';
      return {
        reservationId: r.reservationId,
        unitId: r.unitId,
        itemId: r.itemId,
        kg: r.kg,
        state: 'ACTIVE' as const,
        unitState: r.unitState!,
        eligible: !reason,
        ...(reason ? { reason } : {}),
      };
    });
  }
  async verifyDispatch(
    ctx: InventoryShippingReadContext,
    orderId: string,
    shipmentId: string,
    entries: readonly InventoryShippingReadEntry[],
  ) {
    this.guard(ctx, orderId);
    if (
      !validUuid(shipmentId) ||
      entries.length < 1 ||
      entries.length > 32 ||
      new Set(entries.map((e) => e.reservationId)).size !== entries.length ||
      entries.some((e) => !validUuid(e.reservationId))
    )
      fail();
    const rows = await this.store.evidence(
      ctx,
      orderId,
      entries.map((e) => e.reservationId),
    );
    if (
      rows.length !== entries.length ||
      new Set(rows.map((r) => r.reservationId)).size !== rows.length
    )
      fail();
    for (const e of entries) {
      const r = rows.find((r) => r.reservationId === e.reservationId);
      if (!r) return fail();
      this.check(ctx, r);
      if (
        r.orderId !== orderId ||
        r.unitId !== e.unitId ||
        r.itemId !== e.itemId ||
        r.kg !== e.kg ||
        r.state !== 'CONSUMED' ||
        r.claimState !== 'CONSUMED' ||
        r.unitState !== 'SHIPPED' ||
        r.dispatchId !== shipmentId ||
        !r.validConsumed ||
        r.consumeEffectId !== shipmentEffectId(shipmentId, r.unitId, 'RELEASE') ||
        r.outEffectId !== shipmentEffectId(shipmentId, r.unitId, 'STOCK_OUT') ||
        Kg.parse(r.onHand).compare(Kg.zero()) !== 0 ||
        Kg.parse(r.reserved).compare(Kg.zero()) !== 0
      )
        fail();
    }
  }
}
