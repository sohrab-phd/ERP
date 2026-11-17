import type {
  ProductionReadContext,
  ProductionReadInput,
  ProductionReadStore,
  ProductionOrder,
  ProductionOperation,
  MaterialAllocation,
  ProductionReferralRead,
} from '../../modules/production/index.js';
import { transactionClient } from './transaction.js';
const scope = (ctx: ProductionReadContext) => [
  ctx.actor.installationId,
  ctx.actor.authorityScopeId,
  ctx.actor.customerScope,
];
/** Production-owned SELECT projection; historical and current routes remain separate. */
export class PostgresProductionReadStore implements ProductionReadStore {
  async list(ctx: ProductionReadContext, input: ProductionReadInput, afterId?: string) {
    const f = input.filters;
    return (
      await transactionClient(ctx.transaction).query<{ record: ProductionOrder }>(
        `SELECT record FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3
       AND ($4::uuid IS NULL OR order_id=$4) AND ($5::uuid IS NULL OR sales_order_id=$5) AND ($6::uuid IS NULL OR item_id=$6)
       AND ($7::text IS NULL OR state=$7) AND ($8::uuid IS NULL OR order_id>$8) ORDER BY order_id LIMIT $9`,
        [
          ...scope(ctx),
          f.productionOrderId ?? null,
          f.orderId ?? null,
          f.itemId ?? null,
          f.state ?? null,
          afterId ?? null,
          input.limit + 1,
        ],
      )
    ).rows.map((r) => r.record);
  }
  async order(ctx: ProductionReadContext, id: string) {
    return (
      await transactionClient(ctx.transaction).query<{ record: ProductionOrder }>(
        'SELECT record FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4',
        [...scope(ctx), id],
      )
    ).rows[0]?.record;
  }
  async operations(ctx: ProductionReadContext, ids: readonly string[]) {
    return (
      await transactionClient(ctx.transaction).query<{ record: ProductionOperation }>(
        'SELECT record FROM production.operation WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND operation_id=ANY($4::uuid[]) LIMIT 17',
        [...scope(ctx), ids],
      )
    ).rows.map((r) => r.record);
  }
  async allocations(ctx: ProductionReadContext, id: string, take: number, afterId?: string) {
    return (
      await transactionClient(ctx.transaction).query<{ record: MaterialAllocation }>(
        'SELECT record FROM production.allocation WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND ($5::uuid IS NULL OR allocation_id>$5) ORDER BY allocation_id LIMIT $6',
        [...scope(ctx), id, afterId ?? null, take],
      )
    ).rows.map((r) => r.record);
  }
  async referrals(ctx: ProductionReadContext, id: string, ids: readonly string[]) {
    return (
      await transactionClient(ctx.transaction).query<ProductionReferralRead>(
        `SELECT fact_id AS id,operation_id AS "operationId",data->>'nextOperationId' AS "nextOperationId",
       jsonb_build_object('issuer',issuer,'subject',subject,'role',actor_role) AS actor,
       to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "occurredAt"
       FROM production.source_fact WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4
       AND kind='REFERRAL' AND operation_id=ANY($5::uuid[]) ORDER BY occurred_at,fact_id LIMIT 1025`,
        [...scope(ctx), id, ids],
      )
    ).rows;
  }
}
