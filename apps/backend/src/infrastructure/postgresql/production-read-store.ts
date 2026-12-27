import {
  readAdministrationPage,
  type AdministrationProjectionReader,
} from './administration-read-store.js';
import type {
  ProductionReadContext,
  ProductionReadInput,
  ProductionReadStore,
  ProductionOrder,
  ProductionOperation,
  StationInstructionRevision,
  MaterialAllocation,
  ProductionReferralRead,
  Station,
} from '../../modules/production/index.js';
import { transactionClient } from './transaction.js';
import type { TransactionContext } from '@navard/shared-kernel';
import type { PlanningBrowserPrincipal } from '../../modules/identity/index.js';
const scope = (ctx: ProductionReadContext) => [
  ctx.actor.installationId,
  ctx.actor.authorityScopeId,
  ctx.actor.customerScope,
];
/** Production-owned SELECT projection; historical and current routes remain separate. */
export class PostgresProductionReadStore implements ProductionReadStore {
  async stationResponsibilities(
    principal: PlanningBrowserPrincipal,
    tx: TransactionContext,
    afterId: string | undefined,
    take: number,
  ) {
    const client = transactionClient(tx);
    const rows = await client.query<{
      station: Station;
      displayName: string;
      active: boolean;
      assignmentId: string | null;
      operatorAccountId: string | null;
      operatorUsername: string | null;
      operatorDisplayName: string | null;
      assignedAt: Date | null;
      observedSessionActive: boolean;
      stationEntryAt: Date | null;
      pendingTaskCount: number;
    }>(
      `SELECT s.station_id AS station,s.display_name AS "displayName",s.active,r.assignment_id AS "assignmentId",r.account_id AS "operatorAccountId",a.username AS "operatorUsername",a.display_name AS "operatorDisplayName",r.assigned_at AS "assignedAt",
      EXISTS(SELECT 1 FROM identity.session se WHERE se.installation_id=$1 AND se.account_id=r.account_id AND se.revoked_at IS NULL AND se.expires_at>clock_timestamp() AND se.last_seen_at>clock_timestamp()-interval '30 minutes') AS "observedSessionActive",
      (SELECT max(f.occurred_at) FROM production.source_fact f JOIN production.operation o ON (o.installation_id,o.authority_scope,o.operation_id)=(f.installation_id,f.authority_scope,f.operation_id) WHERE f.installation_id=$1 AND f.authority_scope=$2 AND f.subject=a.person_id::text AND f.kind='ENTRY' AND o.record->>'station'=s.station_id AND f.occurred_at>=r.assigned_at) AS "stationEntryAt",
      (SELECT count(*)::int FROM production.operation o JOIN production.production_order p USING(installation_id,authority_scope,customer_id,order_id) WHERE o.installation_id=$1 AND o.authority_scope=$2 AND o.record->>'station'=s.station_id AND o.state<>'COMPLETED' AND p.state IN ('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED') AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',o.operation_id::text))) AS "pendingTaskCount"
      FROM production.station_catalog s LEFT JOIN production.station_responsibility r ON r.installation_id=s.installation_id AND r.authority_scope=s.authority_scope AND r.station=s.station_id AND r.ended_at IS NULL LEFT JOIN identity.account a ON a.installation_id=r.installation_id AND a.account_id=r.account_id WHERE s.installation_id=$1 AND s.authority_scope=$2 AND ($3::text IS NULL OR s.station_id COLLATE "C">$3 COLLATE "C") ORDER BY s.station_id COLLATE "C" LIMIT $4`,
      [principal.installationId, principal.authorityScopeId, afterId ?? null, take],
    );
    const items = [];
    for (const row of rows.rows) {
      const eligible = await client.query<{
        accountId: string;
        username: string;
        displayName: string | null;
      }>(
        `SELECT a.account_id AS "accountId",a.username,a.display_name AS "displayName" FROM identity.account a JOIN identity.role_grant g USING(installation_id,account_id) JOIN identity.operator_station_grant sg USING(installation_id,account_id) WHERE a.installation_id=$1 AND g.authority_scope_id=$2 AND sg.authority_scope_id=$2 AND sg.station_key=$3 AND g.actor_role='ACT-OP' AND g.customer_scope='' AND a.enabled AND NOT a.locked AND NOT a.enrollment_pending AND NOT a.password_change_required AND NOT EXISTS (SELECT 1 FROM production.station_responsibility other WHERE other.installation_id=$1 AND other.authority_scope=$2 AND other.account_id=a.account_id AND other.ended_at IS NULL AND other.station<>$3) ORDER BY a.username LIMIT 201`,
        [principal.installationId, principal.authorityScopeId, row.station],
      );
      if (eligible.rows.length > 200)
        throw new Error('Station eligible operator list exceeds bound');
      items.push({ ...row, eligibleOperators: eligible.rows });
    }
    return items;
  }
  async pendingDispatches(
    principal: PlanningBrowserPrincipal,
    tx: TransactionContext,
    afterId: string | undefined,
    take: number,
  ) {
    const rows = await transactionClient(tx).query<{
      id: string;
      productionOrderId: string;
      customerId: string;
      routeVersion: number;
      branchId: string | null;
      branchName: string | null;
      predecessorId: string;
      predecessorStation: string;
      destinationStation: string;
      completedAt: Date;
      authorizationKind: string;
      salesOrderId: string;
      predecessorDescription: string | null;
      destinationDescription: string | null;
    }>(
      `SELECT dest.operation_id AS id,p.order_id AS "productionOrderId",p.customer_id AS "customerId",
       (p.record->>'routeVersion')::int AS "routeVersion", edge.target->>'branchId' AS "branchId",
       (SELECT b->>'name' FROM jsonb_array_elements(coalesce(p.record->'branches','[]'::jsonb)) b
        WHERE b->>'id'=edge.target->>'branchId' LIMIT 1) AS "branchName",
       prev.operation_id AS "predecessorId",prev.record->>'station' AS "predecessorStation",dest.record->>'station' AS "destinationStation",
       ev.occurred_at AS "completedAt", CASE WHEN dest.state='IN_PROGRESS' THEN 'RESUMPTION' ELSE 'DISPATCH' END AS "authorizationKind",
       p.sales_order_id AS "salesOrderId",
       (SELECT i.instruction->>'description' FROM production.station_instruction i WHERE (i.installation_id,i.authority_scope,i.customer_id,i.order_id,i.operation_id)=(p.installation_id,p.authority_scope,p.customer_id,p.order_id,prev.operation_id) ORDER BY i.revision DESC LIMIT 1) AS "predecessorDescription",
       (SELECT i.instruction->>'description' FROM production.station_instruction i WHERE (i.installation_id,i.authority_scope,i.customer_id,i.order_id,i.operation_id)=(p.installation_id,p.authority_scope,p.customer_id,p.order_id,dest.operation_id) ORDER BY i.revision DESC LIMIT 1) AS "destinationDescription"
     FROM production.production_order p
     CROSS JOIN LATERAL jsonb_array_elements(p.record->'route') WITH ORDINALITY AS edge(target,position)
     JOIN LATERAL (SELECT r.value AS predecessor FROM jsonb_array_elements(p.record->'route') WITH ORDINALITY r(value,position)
       WHERE r.position<edge.position AND r.value->>'branchId' IS NOT DISTINCT FROM edge.target->>'branchId'
       ORDER BY r.position DESC LIMIT 1) prior ON true
     JOIN production.operation dest ON (dest.installation_id,dest.authority_scope,dest.customer_id,dest.order_id,dest.operation_id)=
       (p.installation_id,p.authority_scope,p.customer_id,p.order_id,(edge.target->>'id')::uuid)
     JOIN production.operation prev ON (prev.installation_id,prev.authority_scope,prev.customer_id,prev.order_id,prev.operation_id)=
       (p.installation_id,p.authority_scope,p.customer_id,p.order_id,(prior.predecessor->>'id')::uuid)
     JOIN LATERAL (SELECT coalesce(
       (SELECT e.occurred_at FROM production.station_event e
        WHERE (e.installation_id,e.authority_scope,e.customer_id,e.order_id,e.operation_id)=(p.installation_id,p.authority_scope,p.customer_id,p.order_id,prev.operation_id)
        AND e.kind='RESULT' ORDER BY e.event_no DESC LIMIT 1),
       (SELECT min(k.completed_at) FROM kernel.command_outcome k
        WHERE NOT (p.record ? 'branches') AND k.installation_id=p.installation_id
         AND k.authority_scope_id=p.authority_scope AND k.command='CompleteProductionOperation'
         AND k.target_kind='production-operation' AND k.target_id=prev.operation_id::text
         AND k.outcome_kind='ACCEPTED' AND k.result->>'event'='ProductionOperationCompleted'
         AND k.result->'data'->>'id'=prev.operation_id::text
         AND k.result->'data'->>'productionOrderId'=p.order_id::text
         AND k.result->'data'->>'customerId'=p.customer_id::text
        HAVING count(*)=1)
       ) AS occurred_at) ev ON ev.occurred_at IS NOT NULL
     WHERE p.installation_id=$1 AND p.authority_scope=$2 AND p.state IN ('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED')
       AND prev.state='COMPLETED' AND dest.state IN ('PLANNED','IN_PROGRESS') AND ($6::uuid IS NULL OR dest.operation_id>$6)
       AND EXISTS (SELECT 1 FROM identity.role_grant g JOIN identity.account a USING(installation_id,account_id)
         JOIN identity.session s USING(installation_id,account_id)
         WHERE g.installation_id=p.installation_id AND g.authority_scope_id=p.authority_scope AND g.customer_scope=''
           AND g.actor_role='ACT-PLAN' AND g.account_id=$3 AND a.person_id=$4 AND s.token_digest=$5
           AND a.enabled AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.last_seen_at>clock_timestamp()-interval '30 minutes')
       AND NOT EXISTS (SELECT 1 FROM production.task_dispatch d WHERE
         (d.installation_id,d.authority_scope,d.customer_id,d.order_id,d.route_version,d.predecessor_id,d.target_id)=
         (p.installation_id,p.authority_scope,p.customer_id,p.order_id,(p.record->>'routeVersion')::int,prev.operation_id,dest.operation_id))
     ORDER BY dest.operation_id LIMIT $7`,
      [
        principal.installationId,
        principal.authorityScopeId,
        principal.accountId,
        principal.personId,
        principal.sessionDigest,
        afterId ?? null,
        take,
      ],
    );
    return rows.rows.map(({ completedAt, branchId, branchName, ...row }) => ({
      ...row,
      ...(branchId ? { branchId } : {}),
      ...(branchName ? { branchName } : {}),
      completedAt: completedAt.toISOString(),
    }));
  }
  async salesOrders(ctx: ProductionReadContext, ids: readonly string[]) {
    return (
      await transactionClient(ctx.transaction).query<{
        id: string;
        salesOrderId: string;
        itemId: string;
        state: string;
      }>(
        `SELECT order_id AS id,sales_order_id AS "salesOrderId",item_id AS "itemId",state
      FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2
      AND customer_id=$3 AND sales_order_id=ANY($4::uuid[])`,
        [...scope(ctx), ids],
      )
    ).rows;
  }
  async blockedOrders(ctx: ProductionReadContext, ids: readonly string[]) {
    return (
      await transactionClient(ctx.transaction).query<{ id: string }>(
        `SELECT DISTINCT order_id AS id FROM (
         SELECT DISTINCT ON(order_id,operation_id) order_id,kind
         FROM production.station_event
         WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=ANY($4::uuid[])
         ORDER BY order_id,operation_id,event_no DESC
       ) latest WHERE kind='BLOCKED'`,
        [...scope(ctx), ids],
      )
    ).rows.map((row) => row.id);
  }
  async processedItems(ctx: ProductionReadContext, salesOrderIds: readonly string[]) {
    const rows = (
      await transactionClient(ctx.transaction).query<{
        record: ProductionOrder;
        results: Record<string, string | null> | null;
      }>(
        `SELECT p.record,(SELECT jsonb_object_agg(e.operation_id,e.data->>'actualPieces')
        FROM production.station_event e WHERE (e.installation_id,e.authority_scope,e.customer_id,e.order_id)=
        (p.installation_id,p.authority_scope,p.customer_id,p.order_id) AND e.kind='RESULT') AS results
       FROM production.production_order p
       WHERE p.installation_id=$1 AND p.authority_scope=$2 AND p.customer_id=$3 AND p.sales_order_id=ANY($4::uuid[])`,
        [...scope(ctx), salesOrderIds],
      )
    ).rows;
    const progress = new Map<
      string,
      { salesOrderId: string; itemId: string; active: boolean; pieces: bigint; known: boolean }
    >();
    for (const { record: order, results } of rows) {
      const key = order.salesOrderId + ':' + order.itemId;
      const row = progress.get(key) ?? {
        salesOrderId: order.salesOrderId,
        itemId: order.itemId,
        active: false,
        pieces: 0n,
        known: true,
      };
      if (!['COMPLETED', 'CLOSED'].includes(order.state)) row.active = true;
      else {
        const leaves = order.branches
          ? order.branches.map(
              (branch) => order.route.filter((op) => op.branchId === branch.id).at(-1)?.id,
            )
          : [order.route.at(-1)?.id];
        if (
          !leaves.length ||
          leaves.some((id) => !id || !results?.[id] || !/^[1-9][0-9]{0,19}$/u.test(results[id]))
        )
          row.known = false;
        else for (const leaf of leaves) row.pieces += BigInt(results![leaf!]!);
      }
      progress.set(key, row);
    }
    return [...progress.values()].map(({ known, pieces, ...row }) => ({
      ...row,
      ...(known && !row.active ? { completedPieces: pieces.toString() } : {}),
    }));
  }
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
        record: ProductionOperation & {
          instruction?: StationInstructionRevision;
          blockedEventId?: string;
        };
      }>(
        `SELECT op.record || coalesce((SELECT jsonb_build_object('instruction',s.instruction || jsonb_build_object('revision',s.revision))
         FROM production.station_instruction s WHERE (s.installation_id,s.authority_scope,s.customer_id,s.order_id,s.operation_id)=
         (op.installation_id,op.authority_scope,op.customer_id,op.order_id,op.operation_id) ORDER BY s.revision DESC LIMIT 1),'{}'::jsonb)
         || coalesce((SELECT CASE WHEN e.kind='BLOCKED' THEN jsonb_build_object('blockedEventId',e.event_no::text,'blockedReport',jsonb_build_object('data',e.data,'occurredAt',e.occurred_at)) ELSE '{}'::jsonb END
         FROM production.station_event e WHERE (e.installation_id,e.authority_scope,e.customer_id,e.order_id,e.operation_id)=
         (op.installation_id,op.authority_scope,op.customer_id,op.order_id,op.operation_id) ORDER BY e.event_no DESC LIMIT 1),'{}'::jsonb) AS record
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

// MAN-01-FR-001: published bounded owner read projections, no mutation authority.
export const readAdministrationProduction: AdministrationProjectionReader = (actor, tx, input) =>
  readAdministrationPage(
    actor,
    tx,
    input,
    `SELECT order_id AS id,state,sales_order_id::text AS "salesOrderId",customer_id::text AS "customerId" FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2`,
  );
export const readAdministrationStations: AdministrationProjectionReader = (actor, tx, input) =>
  readAdministrationPage(
    actor,
    tx,
    input,
    `SELECT operation_id AS id,record->>'station' AS station,state,order_id::text AS "orderId" FROM production.operation WHERE installation_id=$1 AND authority_scope=$2`,
  );
export const readAdministrationExecution: AdministrationProjectionReader = (actor, tx, input) =>
  readAdministrationPage(
    actor,
    tx,
    input,
    `SELECT fact_id AS id,kind,order_id::text AS "orderId",operation_id::text AS "operationId",data->>'kg' AS kg,occurred_at::text AS date FROM production.source_fact WHERE installation_id=$1 AND authority_scope=$2`,
  );
export const readAdministrationResiduals: AdministrationProjectionReader = (actor, tx, input) =>
  readAdministrationPage(
    actor,
    tx,
    input,
    `SELECT fact_id AS id,kind,order_id::text AS "orderId",data->>'kg' AS kg,occurred_at::text AS date FROM production.source_fact WHERE installation_id=$1 AND authority_scope=$2 AND kind IN('RESIDUAL','SCRAP')`,
  );
