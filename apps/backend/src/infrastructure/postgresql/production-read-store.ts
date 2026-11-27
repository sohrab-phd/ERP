import type {
  ProductionReadContext,
  ProductionReadInput,
  ProductionReadStore,
  ProductionOrder,
  ProductionOperation,
  StationInstructionRevision,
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
  async relatedOrders(ctx: ProductionReadContext, salesOrderIds: readonly string[]) {
    return (
      await transactionClient(ctx.transaction).query<{
        salesOrderId: string;
        id: string;
        itemId: string;
        state: string;
      }>(
        `SELECT sales_order_id AS "salesOrderId",order_id AS id,item_id AS "itemId",state
       FROM (SELECT sales_order_id,order_id,item_id,state,
                    row_number() OVER(PARTITION BY sales_order_id ORDER BY (state IN ('CLOSED','COMPLETED')),order_id) AS position
             FROM production.production_order
             WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND sales_order_id=ANY($4::uuid[])) o
       WHERE position<=9 ORDER BY sales_order_id,position`,
        [...scope(ctx), salesOrderIds],
      )
    ).rows;
  }
  async list(ctx: ProductionReadContext, input: ProductionReadInput, afterId?: string) {
    const f = input.filters;
    return (
      await transactionClient(ctx.transaction).query<{ record: ProductionOrder }>(
        `SELECT record FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3
       AND ($4::uuid IS NULL OR order_id=$4) AND ($5::uuid IS NULL OR sales_order_id=$5) AND ($6::uuid IS NULL OR item_id=$6)
       AND ($7::text[] IS NULL OR state=ANY($7)) AND ($8::uuid IS NULL OR order_id>$8) ORDER BY order_id LIMIT $9`,
        [
          ...scope(ctx),
          f.productionOrderId ?? null,
          f.orderId ?? null,
          f.itemId ?? null,
          f.states ?? (f.state ? [f.state] : null),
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
      await transactionClient(ctx.transaction).query<{
        record: ProductionOperation & { instruction?: StationInstructionRevision };
      }>(
        `SELECT op.record || coalesce((SELECT jsonb_build_object('instruction',s.instruction || jsonb_build_object('revision',s.revision))
         FROM production.station_instruction s WHERE (s.installation_id,s.authority_scope,s.customer_id,s.order_id,s.operation_id)=
         (op.installation_id,op.authority_scope,op.customer_id,op.order_id,op.operation_id) ORDER BY s.revision DESC LIMIT 1),'{}'::jsonb) AS record
         FROM production.operation op WHERE op.installation_id=$1 AND op.authority_scope=$2 AND op.customer_id=$3
         AND op.operation_id=ANY($4::uuid[]) LIMIT 17`,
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
