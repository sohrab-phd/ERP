import type {
  ProductionActivity,
  ProductionActivityContext,
  ProductionActivityStore,
} from '../../modules/identity/index.js';
import { transactionClient } from './transaction.js';

/** Identity/audit-owned SELECT of original accepted Production decisions only. */
export class PostgresProductionActivityReadStore implements ProductionActivityStore {
  async accepted(
    ctx: ProductionActivityContext,
    orderId: string,
    operationIds: readonly string[],
    afterId: string | undefined,
    take: number,
  ): Promise<readonly ProductionActivity[]> {
    return (
      await transactionClient(ctx.transaction).query<ProductionActivity>(
        `SELECT event_id AS id,$4::text AS "productionOrderId",
       CASE WHEN fact_identity=ANY($5::text[]) THEN fact_identity ELSE NULL END AS "operationId",
       command AS kind,jsonb_strip_nulls(jsonb_build_object('issuer',principal_issuer,'subject',principal_subject,'role',actor_role,'displayName',
       (SELECT a.username FROM identity.account a WHERE a.installation_id=kernel.audit_event.installation_id AND a.person_id::text=kernel.audit_event.principal_subject))) AS actor,
       to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "occurredAt"
       FROM kernel.audit_event
       WHERE installation_id=$1 AND authority_scope_id=$2 AND customer_scope=$3
       AND event_kind='AUD-CMD-ACCEPTED'
       AND ((fact_identity=$4 AND command IN ('StartProductionOrder','CompleteOperationPartial','CompleteProductionOrder','CloseProductionOrder'))
         OR (fact_identity=ANY($5::text[]) AND command IN ('StartProductionOperation','CompleteProductionOperation','BeginStationInstruction','ConfirmStationInstruction','BlockStationInstruction','ResolveStationInstruction')))
       AND ($6::uuid IS NULL OR event_id>$6) ORDER BY event_id LIMIT $7`,
        [
          ctx.actor.installationId,
          ctx.actor.authorityScopeId,
          ctx.actor.customerScope,
          orderId,
          operationIds,
          afterId ?? null,
          take,
        ],
      )
    ).rows.map((row) =>
      row.operationId === null
        ? {
            id: row.id,
            productionOrderId: row.productionOrderId,
            kind: row.kind,
            actor: row.actor,
            occurredAt: row.occurredAt,
          }
        : row,
    );
  }
}
