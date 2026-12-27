import type {
  ExecutionReadContext,
  ExecutionReadInput,
  ExecutionReadStore,
  ExecutionWork,
  ProductionMaterialAuthorization,
  ExecutionActivity,
  ExecutionStationEvidence,
  ProductionOrder,
  ProductionOperation,
} from '../../modules/production/index.js';
import { transactionClient } from './transaction.js';
import type { TransactionContext } from '@navard/shared-kernel';
const scope = (c: ExecutionReadContext) => [
  c.actor.installationId,
  c.actor.authorityScopeId,
  c.actor.customerScope,
];
/** Production-owned SELECTs. Filtering is applied before bounded keyset paging. */
export class PostgresProductionExecutionReadStore implements ExecutionReadStore {
  async currentStation(
    principal: { installationId: string; authorityScopeId: string; accountId: string },
    tx: TransactionContext,
  ) {
    return (
      await transactionClient(tx).query<{
        station: string;
        displayName: string;
        assignmentId: string;
        assignedAt: Date;
      }>(
        `SELECT r.station,c.display_name AS "displayName",r.assignment_id AS "assignmentId",r.assigned_at AS "assignedAt" FROM production.station_responsibility r JOIN production.station_catalog c ON c.installation_id=r.installation_id AND c.authority_scope=r.authority_scope AND c.station_id=r.station AND c.active JOIN identity.account a ON a.installation_id=r.installation_id AND a.account_id=r.account_id JOIN identity.role_grant g ON g.installation_id=r.installation_id AND g.account_id=r.account_id JOIN identity.operator_station_grant sg ON sg.installation_id=r.installation_id AND sg.account_id=r.account_id WHERE r.installation_id=$1 AND r.authority_scope=$2 AND r.account_id=$3 AND r.ended_at IS NULL AND g.authority_scope_id=$2 AND g.actor_role='ACT-OP' AND g.customer_scope='' AND sg.authority_scope_id=$2 AND sg.station_key=r.station AND a.enabled AND NOT a.locked AND NOT a.enrollment_pending AND NOT a.password_change_required`,
        [principal.installationId, principal.authorityScopeId, principal.accountId],
      )
    ).rows[0];
  }
  async operationalStations(ctx: ExecutionReadContext) {
    return (
      await transactionClient(ctx.transaction).query<{ station: string }>(
        `SELECT r.station FROM production.station_responsibility r JOIN production.station_catalog c ON c.installation_id=r.installation_id AND c.authority_scope=r.authority_scope AND c.station_id=r.station AND c.active JOIN identity.account a ON a.installation_id=r.installation_id AND a.account_id=r.account_id JOIN identity.operator_station_grant sg ON sg.installation_id=r.installation_id AND sg.account_id=r.account_id WHERE r.installation_id=$1 AND r.authority_scope=$2 AND a.person_id::text=$3 AND r.ended_at IS NULL AND sg.authority_scope_id=$2 AND sg.station_key=r.station AND a.enabled AND NOT a.locked`,
        [ctx.actor.installationId, ctx.actor.authorityScopeId, ctx.actor.principal.subject],
      )
    ).rows.map((r) => r.station);
  }
  async dispatches(ctx: ExecutionReadContext, orderId: string, routeVersion: number) {
    return (
      await transactionClient(ctx.transaction).query<{
        targetId: string;
        predecessorId: string;
        branchId: string | null;
      }>(
        'SELECT target_id AS "targetId",predecessor_id AS "predecessorId",branch_id AS "branchId" FROM production.task_dispatch WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND route_version=$5',
        [...scope(ctx), orderId, routeVersion],
      )
    ).rows;
  }
  async stationEvidence(
    ctx: ExecutionReadContext,
    orderId: string,
    operationIds: readonly string[],
  ) {
    return (
      await transactionClient(ctx.transaction).query<ExecutionStationEvidence>(
        `SELECT targeted.operation_id AS "operationId", instruction.instruction, event.evidence AS "latestEvent",
       (SELECT jsonb_build_object('data',e.data,'occurredAt',e.occurred_at) FROM production.station_event e
        WHERE (e.installation_id,e.authority_scope,e.customer_id,e.order_id,e.operation_id)=($1,$2,$3,$4,targeted.operation_id) AND e.kind='BLOCKED' ORDER BY e.event_no DESC LIMIT 1) AS "lastBlocked",
       EXISTS(SELECT 1 FROM production.source_fact f WHERE f.installation_id=$1 AND f.authority_scope=$2 AND f.customer_id=$3 AND f.order_id=$4
         AND f.operation_id=targeted.operation_id AND f.kind='ENTRY') AS "arrivalRecorded"
       FROM unnest($5::uuid[]) AS targeted(operation_id)
       LEFT JOIN LATERAL(SELECT s.instruction || jsonb_build_object('revision',s.revision) AS instruction FROM production.station_instruction s
         WHERE s.installation_id=$1 AND s.authority_scope=$2 AND s.customer_id=$3 AND s.order_id=$4 AND s.operation_id=targeted.operation_id
         ORDER BY s.revision DESC LIMIT 1) instruction ON true
       LEFT JOIN LATERAL(SELECT jsonb_strip_nulls(jsonb_build_object('eventId',e.event_no::text,'kind',e.kind,'data',e.data,'occurredAt',e.occurred_at,'operator',a.username)) AS evidence
         FROM production.station_event e LEFT JOIN identity.account a ON a.installation_id=e.installation_id AND a.person_id::text=e.subject
         WHERE e.installation_id=$1 AND e.authority_scope=$2 AND e.customer_id=$3 AND e.order_id=$4 AND e.operation_id=targeted.operation_id
         ORDER BY e.event_no DESC LIMIT 1) event ON true`,
        [...scope(ctx), orderId, operationIds],
      )
    ).rows;
  }
  async stationSources(
    ctx: ExecutionReadContext,
    orderId: string,
    source: 'ISSUED' | 'PREDECESSOR',
    previousId?: string,
  ) {
    const result = await transactionClient(ctx.transaction).query<{ unitId: string }>(
      source === 'ISSUED'
        ? `SELECT DISTINCT record->>'unitId' AS "unitId" FROM production.allocation WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3
         AND order_id=$4 AND state='ISSUED' AND record ? 'unitId' ORDER BY "unitId" LIMIT 101`
        : `WITH result AS (SELECT data->'handoffUnitIds' AS units FROM production.station_event WHERE installation_id=$1 AND authority_scope=$2
         AND customer_id=$3 AND order_id=$4 AND operation_id=$5 AND kind='RESULT' ORDER BY event_no DESC LIMIT 1)
       SELECT jsonb_array_elements_text(units) AS "unitId" FROM result
       UNION SELECT f.data->>'unitId' AS "unitId" FROM production.source_fact f WHERE f.installation_id=$1 AND f.authority_scope=$2
         AND f.customer_id=$3 AND f.order_id=$4 AND f.operation_id=$5 AND f.kind='OUTPUT' AND f.data->>'disposition'='WIP'
         AND NOT EXISTS(SELECT 1 FROM result) LIMIT 101`,
      [...scope(ctx), orderId, ...(source === 'PREDECESSOR' ? [previousId] : [])],
    );
    return result.rows.map(({ unitId }) => unitId);
  }
  async work(
    ctx: ExecutionReadContext,
    input: ExecutionReadInput,
    afterId?: string,
    allowedStations?: readonly string[],
  ) {
    return this.workPage(
      ctx.transaction,
      scope(ctx),
      ctx.actor.actorRole,
      input,
      afterId,
      allowedStations,
    );
  }
  async workForPrincipal(
    tx: TransactionContext,
    principal: {
      installationId: string;
      authorityScopeId: string;
      actorRole: string;
      accountId: string;
      personId: string;
      sessionDigest: string;
    },
    input: ExecutionReadInput,
    afterId?: string,
  ) {
    return this.workPage(
      tx,
      [principal.installationId, principal.authorityScopeId, null],
      principal.actorRole,
      input,
      afterId,
      undefined,
      principal,
    );
  }
  private async workPage(
    tx: TransactionContext,
    scopeValues: unknown[],
    role: string,
    input: ExecutionReadInput,
    afterId?: string,
    allowedStations?: readonly string[],
    principal?: { accountId: string; personId: string; sessionDigest: string },
  ) {
    return (
      await transactionClient(tx).query<ExecutionWork & { customerId: string }>(
        `WITH tasks AS(SELECT op.operation_id AS "operationId",p.order_id AS "productionOrderId",p.sales_order_id AS "salesOrderId",p.item_id AS "itemId",p.customer_id AS "customerId",
       op.record->>'station' AS station,(op.record->>'index')::int AS index,op.state,p.state AS "orderState",
       p.record->'route'->((op.record->>'index')::int)->>'branchId' AS "branchId",(p.record->>'routeVersion')::int AS "routeVersion",
       (SELECT prior.operation_id FROM production.operation prior
        WHERE (prior.installation_id,prior.authority_scope,prior.customer_id,prior.order_id)=(p.installation_id,p.authority_scope,p.customer_id,p.order_id)
        AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',prior.operation_id::text))
        AND (prior.record->>'index')::int<(op.record->>'index')::int
        AND (p.record->'route'->((prior.record->>'index')::int)->>'branchId') IS NOT DISTINCT FROM (p.record->'route'->((op.record->>'index')::int)->>'branchId')
        ORDER BY (prior.record->>'index')::int DESC LIMIT 1) AS "predecessorId",
       (SELECT s.instruction || jsonb_build_object('revision',s.revision) FROM production.station_instruction s
        WHERE (s.installation_id,s.authority_scope,s.customer_id,s.order_id,s.operation_id)=(p.installation_id,p.authority_scope,p.customer_id,p.order_id,op.operation_id)
        ORDER BY s.revision DESC LIMIT 1) AS instruction,
       coalesce((SELECT e.kind='RESULT_REPORTED' FROM production.station_event e
        WHERE (e.installation_id,e.authority_scope,e.customer_id,e.order_id,e.operation_id)=(p.installation_id,p.authority_scope,p.customer_id,p.order_id,op.operation_id)
        ORDER BY e.event_no DESC LIMIT 1),false) AS "pendingClassification",
       coalesce((SELECT e.kind='BLOCKED' FROM production.station_event e
        WHERE (e.installation_id,e.authority_scope,e.customer_id,e.order_id,e.operation_id)=(p.installation_id,p.authority_scope,p.customer_id,p.order_id,op.operation_id)
        AND e.kind IN('BLOCKED','RESOLVED','RESULT') ORDER BY e.event_no DESC LIMIT 1),false) AS blocked,
       NOT EXISTS(SELECT 1 FROM production.operation prior WHERE prior.installation_id=p.installation_id AND prior.authority_scope=p.authority_scope AND prior.customer_id=p.customer_id AND prior.order_id=p.order_id AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',prior.operation_id::text)) AND (prior.record->>'index')::int<(op.record->>'index')::int
       AND (p.record->'route'->((prior.record->>'index')::int)->>'branchId') IS NOT DISTINCT FROM (p.record->'route'->((op.record->>'index')::int)->>'branchId') AND prior.state<>'COMPLETED') AS "predecessorComplete"
       FROM production.production_order p JOIN production.operation op ON op.installation_id=p.installation_id AND op.authority_scope=p.authority_scope AND op.customer_id=p.customer_id AND op.order_id=p.order_id
       WHERE p.installation_id=$1 AND p.authority_scope=$2 AND ($3::uuid IS NULL OR p.customer_id=$3)
       AND ($3::uuid IS NOT NULL OR EXISTS(SELECT 1 FROM identity.role_grant g JOIN identity.account a USING(installation_id,account_id)
         JOIN identity.session s USING(installation_id,account_id) WHERE g.installation_id=p.installation_id AND g.authority_scope_id=p.authority_scope
         AND g.customer_scope='' AND g.actor_role=$9 AND g.account_id=$11 AND a.person_id=$12 AND s.token_digest=$13
         AND a.enabled AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.last_seen_at>clock_timestamp()-interval '30 minutes'))
       AND ($9<>'ACT-OP' OR ($3::uuid IS NOT NULL AND op.record->>'station'=ANY($10::text[])) OR ($3::uuid IS NULL AND EXISTS(
         SELECT 1 FROM identity.operator_station_grant sg WHERE sg.installation_id=p.installation_id AND sg.authority_scope_id=p.authority_scope
         AND sg.account_id=$11 AND sg.station_key=op.record->>'station' AND EXISTS (SELECT 1 FROM production.station_responsibility r WHERE r.installation_id=p.installation_id AND r.authority_scope=p.authority_scope AND r.account_id=$11 AND r.station=sg.station_key AND r.ended_at IS NULL))))
       AND (p.state IN('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED','COMPLETED') OR ($9='ACT-PLAN' AND p.state='CLOSED'))
       AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',op.operation_id::text,'station',op.record->>'station'))
       AND ($4::text IS NULL OR op.record->>'station'=$4) AND ($5::text IS NULL OR op.state=$5) AND ($6::uuid IS NULL OR p.order_id=$6)
       AND ($15::uuid IS NULL OR op.operation_id=$15) AND ($7::uuid IS NULL OR op.operation_id>$7)), readiness AS(SELECT tasks.*,
       ("predecessorId" IS NULL OR EXISTS (SELECT 1 FROM production.task_dispatch d WHERE
         (d.installation_id,d.authority_scope,d.customer_id,d.order_id,d.route_version,d.predecessor_id,d.target_id)=
         ($1,$2,tasks."customerId",tasks."productionOrderId",tasks."routeVersion",tasks."predecessorId",tasks."operationId")
         AND d.branch_id::text IS NOT DISTINCT FROM tasks."branchId")) AS "dispatchAuthorized",
       CASE WHEN instruction->'input'->>'kind'='ISSUED' THEN EXISTS(SELECT 1 FROM production.allocation a
         WHERE a.installation_id=$1 AND a.authority_scope=$2 AND a.customer_id=tasks."customerId" AND a.order_id=tasks."productionOrderId" AND a.state='ISSUED'
         AND (instruction->'input'->'unitIds' IS NULL OR instruction->'input'->'unitIds' ? (a.record->>'unitId')))
       WHEN instruction->'input'->>'kind'='PREDECESSOR' THEN "predecessorComplete" AND EXISTS(SELECT 1 FROM production.operation prior
         WHERE prior.installation_id=$1 AND prior.authority_scope=$2 AND prior.customer_id=tasks."customerId" AND prior.order_id=tasks."productionOrderId"
         AND prior.operation_id=tasks."predecessorId" AND prior.state='COMPLETED' AND
         (EXISTS(SELECT 1 FROM production.station_event e WHERE (e.installation_id,e.authority_scope,e.customer_id,e.order_id,e.operation_id)=
           (prior.installation_id,prior.authority_scope,prior.customer_id,prior.order_id,prior.operation_id) AND e.kind='RESULT' AND jsonb_array_length(e.data->'handoffUnitIds')>0)
          OR EXISTS(SELECT 1 FROM production.source_fact f WHERE (f.installation_id,f.authority_scope,f.customer_id,f.order_id,f.operation_id)=
           (prior.installation_id,prior.authority_scope,prior.customer_id,prior.order_id,prior.operation_id) AND f.kind='OUTPUT' AND f.data->>'disposition'='WIP')))
       ELSE false END AS "inputReady" FROM tasks)
       SELECT "operationId","productionOrderId","salesOrderId","itemId","customerId",station,index,state,"orderState",
       "branchId",instruction,blocked,"pendingClassification","predecessorComplete","dispatchAuthorized","inputReady" FROM readiness WHERE $14::text IS NULL OR CASE $14
       WHEN 'READY' THEN state='PLANNED' AND NOT blocked AND instruction IS NOT NULL AND "predecessorComplete" AND "dispatchAuthorized" AND "inputReady"
       WHEN 'ACTIVE' THEN state='IN_PROGRESS' AND NOT blocked AND "dispatchAuthorized"
       WHEN 'BLOCKED' THEN blocked
       WHEN 'WAITING' THEN state<>'COMPLETED' AND NOT blocked AND (instruction IS NULL OR NOT "predecessorComplete" OR NOT "dispatchAuthorized" OR NOT "inputReady")
       WHEN 'DONE' THEN state='COMPLETED' ELSE false END ORDER BY "operationId" LIMIT $8`,
        [
          ...scopeValues,
          input.filters.station ?? null,
          input.filters.state ?? null,
          input.filters.productionOrderId ?? null,
          afterId ?? null,
          input.limit + 1,
          role,
          allowedStations ?? null,
          principal?.accountId ?? null,
          principal?.personId ?? null,
          principal?.sessionDigest ?? null,
          input.filters.view ?? null,
          input.filters.operationId ?? null,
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
