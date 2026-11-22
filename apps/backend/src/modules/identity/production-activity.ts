import { validUuid, type ExecutionContext, type TransactionContext } from '@navard/shared-kernel';

export interface ProductionActivityContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface ProductionActivity {
  id: string;
  productionOrderId: string;
  operationId?: string;
  kind: string;
  actor: { issuer: string; subject: string; role: string };
  /** Original accepted decision time, not a physical observation timestamp. */
  occurredAt: string;
}
export interface ProductionActivityStore {
  accepted(
    ctx: ProductionActivityContext,
    orderId: string,
    operationIds: readonly string[],
    afterId: string | undefined,
    take: number,
  ): Promise<readonly ProductionActivity[]>;
}
/** Narrow audit-owner projection; no command payloads, sessions or grant roster. */
export class ProductionActivityService {
  constructor(
    private readonly store: ProductionActivityStore,
    private readonly admitted: (ctx: ProductionActivityContext, orderId: string) => boolean,
  ) {}
  async activity(
    ctx: ProductionActivityContext,
    orderId: string,
    operationIds: readonly string[],
    afterId: string | undefined,
    take: number,
  ): Promise<readonly ProductionActivity[]> {
    if (
      !this.admitted(ctx, orderId) ||
      !['ACT-OP', 'ACT-PLAN'].includes(ctx.actor.actorRole) ||
      !validUuid(ctx.actor.customerScope) ||
      !validUuid(orderId) ||
      operationIds.length > 16 ||
      operationIds.some((id) => !validUuid(id)) ||
      !Number.isInteger(take) ||
      take < 2 ||
      take > 101 ||
      (afterId !== undefined && !validUuid(afterId))
    )
      throw new Error('Execution activity unavailable');
    const rows = await this.store.accepted(ctx, orderId, operationIds, afterId, take);
    let previous = afterId ?? '';
    for (const row of rows) {
      if (
        !validUuid(row.id) ||
        row.id <= previous ||
        row.productionOrderId !== orderId ||
        (row.operationId !== undefined && !operationIds.includes(row.operationId)) ||
        !validUuid(row.actor.subject) ||
        row.actor.issuer !== `local:${ctx.actor.installationId}` ||
        !['ACT-OP', 'ACT-PLAN'].includes(row.actor.role) ||
        !Number.isFinite(Date.parse(row.occurredAt))
      )
        throw new Error('Execution activity unavailable');
      previous = row.id;
    }
    if (rows.length > take) throw new Error('Execution activity unavailable');
    return rows;
  }
}
