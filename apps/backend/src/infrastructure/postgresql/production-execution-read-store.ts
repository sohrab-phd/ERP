import type {
  ExecutionReadContext,
  ExecutionReadInput,
  ExecutionReadStore,
  ExecutionWork,
  ProductionMaterialAuthorization,
  ExecutionActivity,
  ProductionOrder,
  ProductionOperation,
} from '../../modules/production/index.js';
import { transactionClient } from './transaction.js';
const scope = (c: ExecutionReadContext) => [
  c.actor.installationId,
  c.actor.authorityScopeId,
  c.actor.customerScope,
];
/** Production-owned SELECTs. Filtering is applied before bounded keyset paging. */
export class PostgresProductionExecutionReadStore implements ExecutionReadStore {
  async work(ctx: ExecutionReadContext, input: ExecutionReadInput, afterId?: string) {
    return (
      await transactionClient(ctx.transaction).query<ExecutionWork>(
        `SELECT op.operation_id AS "operationId",p.order_id AS "productionOrderId",p.sales_order_id AS "salesOrderId",p.item_id AS "itemId",
       op.record->>'station' AS station,(op.record->>'index')::int AS index,op.state,p.state AS "orderState",
       NOT EXISTS(SELECT 1 FROM production.operation prior WHERE prior.installation_id=p.installation_id AND prior.authority_scope=p.authority_scope AND prior.customer_id=p.customer_id AND prior.order_id=p.order_id AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',prior.operation_id::text)) AND (prior.record->>'index')::int<(op.record->>'index')::int AND prior.state<>'COMPLETED') AS "predecessorComplete"
       FROM production.production_order p JOIN production.operation op ON op.installation_id=p.installation_id AND op.authority_scope=p.authority_scope AND op.customer_id=p.customer_id AND op.order_id=p.order_id
       WHERE p.installation_id=$1 AND p.authority_scope=$2 AND p.customer_id=$3
       AND (p.state IN('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED') OR ($9::boolean AND p.state='COMPLETED'))
       AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',op.operation_id::text,'station',op.record->>'station'))
       AND ($4::text IS NULL OR op.record->>'station'=$4) AND ($5::text IS NULL OR op.state=$5) AND ($6::uuid IS NULL OR p.order_id=$6)
       AND ($7::uuid IS NULL OR op.operation_id>$7) ORDER BY op.operation_id LIMIT $8`,
        [
          ...scope(ctx),
          input.filters.station ?? null,
          input.filters.state ?? null,
          input.filters.productionOrderId ?? null,
          afterId ?? null,
          input.limit + 1,
          ctx.actor.actorRole === 'ACT-PLAN',
        ],
      )
    ).rows;
  }
  async order(ctx: ExecutionReadContext, id: string) {
    return (
      await transactionClient(ctx.transaction).query<{ record: ProductionOrder }>(
        'SELECT record FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4',
        [...scope(ctx), id],
      )
    ).rows[0]?.record;
  }
  async operations(ctx: ExecutionReadContext, ids: readonly string[]) {
    return (
      await transactionClient(ctx.transaction).query<{ record: ProductionOperation }>(
        'SELECT record FROM production.operation WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND operation_id=ANY($4::uuid[]) LIMIT 17',
        [...scope(ctx), ids],
      )
    ).rows.map((r) => r.record);
  }
  async materialAuthorization(ctx: ExecutionReadContext, id: string, ids: readonly string[]) {
    return (
      await transactionClient(ctx.transaction).query<ProductionMaterialAuthorization>(
        `SELECT unit_id AS "unitId",
       coalesce((SELECT sum((a.record->>'kg')::numeric) FROM production.allocation a WHERE a.installation_id=$1 AND a.authority_scope=$2 AND a.customer_id=$3 AND a.order_id=$4 AND a.state='ISSUED' AND a.record->>'unitId'=unit_id::text),0)::text AS "allocatedKg",
       coalesce((SELECT sum((f.data->>'kg')::numeric) FROM production.source_fact f WHERE f.installation_id=$1 AND f.authority_scope=$2 AND f.customer_id=$3 AND f.order_id=$4 AND f.kind='CONSUMPTION' AND f.data->>'unitId'=unit_id::text),0)::text AS "consumedKg",
       coalesce((SELECT sum((f.data->>'kg')::numeric) FROM production.source_fact f WHERE f.installation_id=$1 AND f.authority_scope=$2 AND f.customer_id=$3 AND f.order_id=$4 AND f.kind='OUTPUT' AND f.data->>'disposition'='WIP' AND f.data->>'unitId'=unit_id::text),0)::text AS "wipKg",
       EXISTS(SELECT 1 FROM production.source_fact f WHERE f.installation_id=$1 AND f.authority_scope=$2 AND f.customer_id=$3 AND f.order_id=$4 AND f.kind='FINALIZED' AND f.data->>'unitId'=unit_id::text) AS finalized
       FROM unnest($5::uuid[]) AS unit_id ORDER BY unit_id`,
        [...scope(ctx), id, ids],
      )
    ).rows;
  }
  async activity(
    ctx: ExecutionReadContext,
    id: string,
    ids: readonly string[],
    afterId: string | undefined,
    take: number,
  ) {
    return (
      await transactionClient(ctx.transaction).query<ExecutionActivity>(
        `SELECT fact_id AS id,order_id AS "productionOrderId",operation_id AS "operationId",kind,
       jsonb_build_object('issuer',issuer,'subject',subject,'role',actor_role) AS actor,
       to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "occurredAt"
       FROM production.source_fact WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND operation_id=ANY($5::uuid[]) AND ($6::uuid IS NULL OR fact_id>$6) ORDER BY fact_id LIMIT $7`,
        [...scope(ctx), id, ids, afterId ?? null, take],
      )
    ).rows;
  }
}
