import { BusinessRejection, validUuid } from '@navard/shared-kernel';
import type {
  ProductionStore,
  ProductionTraceContext,
  ProductionTraceFact,
  ProductionTraceSourcePort,
  ProductionContext,
  ProductionOrder,
  ProductionOperation as Operation,
  MaterialAllocation as Allocation,
  ProductionFact,
  StationEvent,
  StationEventKind,
  StationInstructionRevision,
  Station,
} from '../../modules/production/index.js';
import type { JsonObject } from '@navard/shared-kernel';
import type {
  FinalWeighingContext,
  FinalWeighingOrder,
  FinalWeighingUnit,
} from '../../modules/sales/index.js';
import { transactionClient } from './transaction.js';
const scope = (c: ProductionContext) => [
  c.actor.installationId,
  c.actor.authorityScopeId,
  c.actor.customerScope,
];
export class PostgresProductionStore implements ProductionStore, ProductionTraceSourcePort {
  async fulfillmentDeclaration(c: ProductionContext, salesOrderId: string, itemId: string) {
    return (
      await transactionClient(c.transaction).query<{ orderBinding: string; evidence: JsonObject }>(
        'SELECT order_binding AS "orderBinding",evidence FROM production.fulfillment_declaration WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND sales_order_id=$4 AND item_id=$5',
        [...scope(c), salesOrderId, itemId],
      )
    ).rows[0];
  }
  async fulfillmentOrders(c: ProductionContext, salesOrderId: string, itemId: string) {
    return (
      await transactionClient(c.transaction).query<{ record: ProductionOrder }>(
        'SELECT record FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND sales_order_id=$4 AND item_id=$5 ORDER BY order_id',
        [...scope(c), salesOrderId, itemId],
      )
    ).rows.map((row) => row.record);
  }
  async saveFulfillmentDeclaration(
    c: ProductionContext,
    salesOrderId: string,
    itemId: string,
    orderBinding: string,
    evidence: JsonObject,
  ) {
    await transactionClient(c.transaction).query(
      'INSERT INTO production.fulfillment_declaration(installation_id,authority_scope,customer_id,sales_order_id,item_id,order_binding,evidence,issuer,subject) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)',
      [
        ...scope(c),
        salesOrderId,
        itemId,
        orderBinding,
        JSON.stringify(evidence),
        c.actor.principal.issuer,
        c.actor.principal.subject,
      ],
    );
  }
  async conversionEligible(c: ProductionContext, stationId: string, operator: boolean) {
    const db = transactionClient(c.transaction);
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      JSON.stringify(['station-catalog', c.actor.installationId, c.actor.authorityScopeId]),
    ]);
    const station = await db.query(
      `SELECT s.station_id FROM production.station_catalog s WHERE s.installation_id=$1 AND s.authority_scope=$2 AND s.station_id=$3 AND s.active AND NOT EXISTS(SELECT 1 FROM production.operation o WHERE o.installation_id=s.installation_id AND o.authority_scope=s.authority_scope AND o.record->>'station'=s.station_id AND o.state='IN_PROGRESS')`,
      [c.actor.installationId, c.actor.authorityScopeId, stationId],
    );
    if (!station.rowCount) return false;
    if (!operator) return true;
    return (
      (
        await db.query(
          `SELECT r.assignment_id FROM production.station_responsibility r JOIN identity.account a ON a.installation_id=r.installation_id AND a.account_id=r.account_id JOIN identity.operator_station_grant g ON g.installation_id=r.installation_id AND g.authority_scope_id=r.authority_scope AND g.account_id=r.account_id AND g.station_key=r.station WHERE r.installation_id=$1 AND r.authority_scope=$2 AND r.station=$3 AND r.ended_at IS NULL AND a.person_id::text=$4 AND a.enabled FOR SHARE OF r`,
          [c.actor.installationId, c.actor.authorityScopeId, stationId, c.actor.principal.subject],
        )
      ).rowCount === 1
    );
  }

  async validateActiveStations(c: ProductionContext, stationIds: readonly string[]) {
    const client = transactionClient(c.transaction);
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      JSON.stringify(['station-catalog', c.actor.installationId, c.actor.authorityScopeId]),
    ]);
    const distinct = [...new Set(stationIds)];
    const result = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM production.station_catalog
       WHERE installation_id=$1 AND authority_scope=$2 AND active AND station_id=ANY($3::text[])`,
      [c.actor.installationId, c.actor.authorityScopeId, distinct],
    );
    return result.rows[0]?.count === distinct.length;
  }
  async holdsStationResponsibility(c: ProductionContext, station: Station) {
    const result = await transactionClient(c.transaction).query(
      `SELECT r.assignment_id FROM production.station_responsibility r JOIN production.station_catalog s ON s.installation_id=r.installation_id AND s.authority_scope=r.authority_scope AND s.station_id=r.station AND s.active JOIN identity.account a ON a.installation_id=r.installation_id AND a.account_id=r.account_id
       WHERE r.installation_id=$1 AND r.authority_scope=$2 AND r.station=$3 AND r.ended_at IS NULL AND a.person_id::text=$4 AND a.enabled
       FOR SHARE OF r`,
      [c.actor.installationId, c.actor.authorityScopeId, station, c.actor.principal.subject],
    );
    return result.rowCount === 1;
  }
  async manageStationResponsibility(c: ProductionContext) {
    const client = transactionClient(c.transaction);
    const fail = (
      family: 'GUARD_INVARIANT' | 'GUARD_CONFLICT' | 'GUARD_STATE' | 'GUARD_ACTOR',
      message: string,
    ): never => {
      throw new BusinessRejection({ family, message });
    };
    const scope = [c.actor.installationId, c.actor.authorityScopeId];
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      JSON.stringify(['station-catalog', ...scope]),
    ]);
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      JSON.stringify(['station-responsibility', ...scope]),
    ]);
    const set = c.request.command === 'SetStationResponsibility';
    const payload = c.request.payload;
    let active;
    if (set) {
      if (
        Object.keys(payload).sort().join() !== 'expectedAssignmentId,operatorAccountId,station' ||
        typeof payload.station !== 'string' ||
        typeof payload.operatorAccountId !== 'string' ||
        !validUuid(payload.operatorAccountId) ||
        (payload.expectedAssignmentId !== null && !validUuid(payload.expectedAssignmentId))
      )
        fail('GUARD_INVARIANT', 'Invalid station assignment');
      active = (
        await client.query<{
          assignment_id: string;
          station: string;
          account_id: string;
          assigned_at: Date;
        }>(
          'SELECT assignment_id,station,account_id,assigned_at FROM production.station_responsibility WHERE installation_id=$1 AND authority_scope=$2 AND station=$3 AND ended_at IS NULL FOR UPDATE',
          [...scope, payload.station],
        )
      ).rows[0];
      if ((active?.assignment_id ?? null) !== payload.expectedAssignmentId)
        fail('GUARD_CONFLICT', 'Station assignment changed');
      const eligible = await client.query(
        `SELECT a.account_id FROM identity.account a JOIN identity.role_grant g USING(installation_id,account_id)
        JOIN identity.operator_station_grant s USING(installation_id,account_id)
        JOIN production.station_catalog catalog ON catalog.installation_id=s.installation_id AND catalog.authority_scope=s.authority_scope_id AND catalog.station_id=s.station_key AND catalog.active
        WHERE a.installation_id=$1 AND a.account_id=$3 AND a.enabled AND NOT a.locked AND NOT a.password_change_required
          AND g.authority_scope_id=$2 AND g.actor_role='ACT-OP' AND g.customer_scope=''
          AND s.authority_scope_id=$2 AND s.station_key=$4`,
        [...scope, payload.operatorAccountId, payload.station],
      );
      if (eligible.rowCount !== 1) fail('GUARD_ACTOR', 'Operator not eligible for this station');
      const other = await client.query(
        'SELECT assignment_id FROM production.station_responsibility WHERE installation_id=$1 AND authority_scope=$2 AND account_id=$3 AND ended_at IS NULL AND station<>$4',
        [...scope, payload.operatorAccountId, payload.station],
      );
      if (other.rowCount)
        fail('GUARD_CONFLICT', 'Operator already responsible for another station');
      const progress = await client.query(
        `SELECT 1 FROM production.operation op JOIN production.production_order p USING(installation_id,authority_scope,customer_id,order_id)
        WHERE op.installation_id=$1 AND op.authority_scope=$2 AND op.record->>'station'=$3 AND op.state='IN_PROGRESS'
          AND p.state IN ('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED')
          AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',op.operation_id::text)) LIMIT 1`,
        [...scope, payload.station],
      );
      if (progress.rowCount)
        fail('GUARD_STATE', 'Routine station assignment is unavailable during an in-progress task');
    } else {
      if (Object.keys(payload).length)
        fail('GUARD_INVARIANT', 'Unexpected station assignment fields');
      active = (
        await client.query<{
          assignment_id: string;
          station: string;
          account_id: string;
          assigned_at: Date;
        }>(
          'SELECT assignment_id,station,account_id,assigned_at FROM production.station_responsibility WHERE installation_id=$1 AND authority_scope=$2 AND assignment_id=$3 AND ended_at IS NULL FOR UPDATE',
          [...scope, c.request.target.id],
        )
      ).rows[0];
      if (!active) fail('GUARD_STATE', 'Active station responsibility required');
    }
    if (active) {
      const progress = await client.query(
        `SELECT 1 FROM production.operation op JOIN production.production_order p USING(installation_id,authority_scope,customer_id,order_id)
        WHERE op.installation_id=$1 AND op.authority_scope=$2 AND op.record->>'station'=$3 AND op.state='IN_PROGRESS'
          AND p.state IN ('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED')
          AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',op.operation_id::text)) LIMIT 1`,
        [...scope, active.station],
      );
      if (progress.rowCount)
        fail('GUARD_STATE', 'Routine reassignment is unavailable during an in-progress task');
      await client.query(
        'UPDATE production.station_responsibility SET ended_at=clock_timestamp(),end_issuer=$4,end_subject=$5 WHERE installation_id=$1 AND authority_scope=$2 AND assignment_id=$3',
        [...scope, active.assignment_id, c.actor.principal.issuer, c.actor.principal.subject],
      );
    }
    if (set) {
      const inserted = await client.query<{ assigned_at: Date }>(
        `INSERT INTO production.station_responsibility(installation_id,authority_scope,assignment_id,station,account_id,issuer,subject)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING assigned_at`,
        [
          ...scope,
          c.request.target.id,
          payload.station,
          payload.operatorAccountId,
          c.actor.principal.issuer,
          c.actor.principal.subject,
        ],
      );
      return {
        assignmentId: c.request.target.id,
        station: payload.station as string,
        accountId: payload.operatorAccountId as string,
        assignedAt: inserted.rows[0]!.assigned_at.toISOString(),
      };
    }
    if (!active) return fail('GUARD_STATE', 'Active station responsibility required');
    return {
      assignmentId: active.assignment_id,
      station: active.station,
      accountId: active.account_id,
      assignedAt: active.assigned_at.toISOString(),
      endedAt: (
        await client.query<{ ended_at: Date }>(
          'SELECT ended_at FROM production.station_responsibility WHERE installation_id=$1 AND authority_scope=$2 AND assignment_id=$3',
          [...scope, active.assignment_id],
        )
      ).rows[0]!.ended_at.toISOString(),
    };
  }
  async hasTaskDispatch(
    c: ProductionContext,
    order: ProductionOrder,
    predecessor: Operation,
    target: Operation,
  ) {
    const result = await transactionClient(c.transaction).query<{ found: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM production.task_dispatch WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND route_version=$5 AND predecessor_id=$6 AND target_id=$7 AND branch_id IS NOT DISTINCT FROM $8::uuid) AS found`,
      [
        ...scope(c),
        order.id,
        order.routeVersion,
        predecessor.id,
        target.id,
        order.route[target.index]?.branchId ?? null,
      ],
    );
    return result.rows[0]?.found === true;
  }
  async saveTaskDispatch(
    c: ProductionContext,
    order: ProductionOrder,
    predecessor: Operation,
    target: Operation,
    kind: 'DISPATCH' | 'RESUMPTION',
  ) {
    await transactionClient(c.transaction).query(
      `INSERT INTO production.task_dispatch(installation_id,authority_scope,customer_id,order_id,route_version,predecessor_id,target_id,branch_id,issuer,subject,authorization_kind) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        ...scope(c),
        order.id,
        order.routeVersion,
        predecessor.id,
        target.id,
        order.route[target.index]?.branchId ?? null,
        c.actor.principal.issuer,
        c.actor.principal.subject,
        kind,
      ],
    );
  }
  async stationInstruction(c: ProductionContext, op: Operation) {
    const result = await transactionClient(c.transaction).query<{
      value: StationInstructionRevision;
    }>(
      `SELECT instruction || jsonb_build_object('revision',revision) AS value FROM production.station_instruction
       WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND operation_id=$5
       ORDER BY revision DESC LIMIT 1`,
      [...scope(c), op.productionOrderId, op.id],
    );
    return result.rows[0]?.value;
  }
  async saveStationInstruction(
    c: ProductionContext,
    op: Operation,
    value: StationInstructionRevision,
  ) {
    const { revision, ...instruction } = value;
    await transactionClient(c.transaction).query(
      `INSERT INTO production.station_instruction(installation_id,authority_scope,customer_id,order_id,operation_id,revision,instruction,issuer,subject)
       VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)`,
      [
        ...scope(c),
        op.productionOrderId,
        op.id,
        revision,
        JSON.stringify(instruction),
        c.actor.principal.issuer,
        c.actor.principal.subject,
      ],
    );
  }
  async stationEvent(c: ProductionContext, op: Operation) {
    const result = await transactionClient(c.transaction).query<
      Omit<StationEvent, 'occurredAt'> & { occurredAt: Date }
    >(
      `SELECT event_no::text AS "eventId",revision,kind,data,occurred_at AS "occurredAt",jsonb_build_object('issuer',issuer,'subject',subject,'role',actor_role) AS actor
       FROM production.station_event
       WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND operation_id=$5
       ORDER BY event_no DESC LIMIT 1`,
      [...scope(c), op.productionOrderId, op.id],
    );
    const row = result.rows[0];
    return row ? { ...row, occurredAt: row.occurredAt.toISOString() } : undefined;
  }
  async saveStationEvent(
    c: ProductionContext,
    op: Operation,
    revision: number,
    kind: StationEventKind,
    data: JsonObject,
  ) {
    await transactionClient(c.transaction).query(
      `INSERT INTO production.station_event(installation_id,authority_scope,customer_id,order_id,operation_id,revision,kind,data,issuer,subject,actor_role)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11)`,
      [
        ...scope(c),
        op.productionOrderId,
        op.id,
        revision,
        kind,
        JSON.stringify(data),
        c.actor.principal.issuer,
        c.actor.principal.subject,
        c.actor.actorRole,
      ],
    );
  }
  async traceSources(
    c: ProductionTraceContext,
    kind: 'UNIT' | 'FACT' | 'OPERATION' | 'ORDER' | 'BATCH' | 'SALES_ORDER',
    id: string,
  ): Promise<readonly ProductionTraceFact[]> {
    if (!validUuid(c.customerId))
      throw new BusinessRejection({ family: 'GUARD_ACTOR', message: 'Trace customer required' });
    const response = await transactionClient(c.transaction).query<ProductionTraceFact>(
      `SELECT f.fact_id AS id,f.kind,f.data,f.operation_id AS "operationId",f.order_id AS "productionOrderId",p.sales_order_id AS "salesOrderId",f.occurred_at AS "occurredAt"
       FROM production.source_fact f JOIN production.production_order p USING(installation_id,authority_scope,customer_id,order_id)
       WHERE f.installation_id=$1 AND f.authority_scope=$2 AND f.customer_id=$3::uuid
       AND (f.kind IN('CONSUMPTION','OUTPUT','RESIDUAL','SCRAP','FINALIZED') OR ($5<>'UNIT' AND f.kind IN('ENTRY','REFERRAL','DECLARATION')))
       AND (($5='UNIT' AND (f.data->>'unitId'=$4 OR f.data->>'sourceUnitId'=$4 OR f.data->'sourceUnitIds' @> jsonb_build_array($4::text)))
         OR ($5='FACT' AND f.fact_id=$4::uuid) OR ($5='OPERATION' AND f.operation_id=$4::uuid)
         OR ($5='ORDER' AND f.order_id=$4::uuid) OR ($5='BATCH' AND f.data->>'productBatchId'=$4)
         OR ($5='SALES_ORDER' AND p.sales_order_id=$4::uuid))
       ORDER BY f.occurred_at,f.fact_id LIMIT 257`,
      [c.actor.installationId, c.actor.authorityScopeId, c.customerId, id, kind],
    );
    return response.rows.map((row) => ({
      ...row,
      occurredAt: new Date(row.occurredAt).toISOString(),
    }));
  }

  async batch(c: ProductionContext, id: string, orderId: string, operationId: string) {
    await transactionClient(c.transaction).query(
      'INSERT INTO production.product_batch(installation_id,authority_scope,customer_id,batch_id,order_id,operation_id) VALUES($1,$2,$3,$4,$5,$6)',
      [...scope(c), id, orderId, operationId],
    );
  }

  async lockSalesOrder(c: ProductionContext, id: string) {
    await transactionClient(c.transaction).query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      [JSON.stringify(['sales-order', c.actor.installationId, c.actor.authorityScopeId, id])],
    );
  }
  async hasOrderForSales(c: ProductionContext, salesOrderId: string) {
    const result = await transactionClient(c.transaction).query<{ found: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND sales_order_id=$4) AS found`,
      [...scope(c), salesOrderId],
    );
    return result.rows[0]!.found;
  }
  async hasUnfinishedOrderForLine(c: ProductionContext, salesOrderId: string, itemId: string) {
    const result = await transactionClient(c.transaction).query<{ found: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM production.production_order
        WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3
        AND sales_order_id=$4 AND item_id=$5
        AND state IN ('DRAFT','PLANNED','RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED')) AS found`,
      [...scope(c), salesOrderId, itemId],
    );
    return result.rows[0]!.found;
  }
  async lockOrder(c: ProductionContext, id: string) {
    await transactionClient(c.transaction).query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      [JSON.stringify(['production-order', c.actor.installationId, c.actor.authorityScopeId, id])],
    );
  }
  private async read<T>(
    c: ProductionContext,
    table: 'production_order' | 'operation' | 'allocation',
    column: string,
    id: string,
  ): Promise<T | undefined> {
    const r = await transactionClient(c.transaction).query<{ record: T }>(
      'SELECT record FROM production.' +
        table +
        ' WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND ' +
        column +
        '=$4',
      [...scope(c), id],
    );
    return r.rows[0]?.record;
  }
  order(c: ProductionContext, id: string) {
    return this.read<ProductionOrder>(c, 'production_order', 'order_id', id);
  }
  operation(c: ProductionContext, id: string) {
    return this.read<Operation>(c, 'operation', 'operation_id', id);
  }
  allocation(c: ProductionContext, id: string) {
    return this.read<Allocation>(c, 'allocation', 'allocation_id', id);
  }
  async operations(c: ProductionContext, id: string) {
    return (
      await transactionClient(c.transaction).query<{ record: Operation }>(
        "SELECT record FROM production.operation WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND operation_id IN (SELECT (step->>'id')::uuid FROM production.production_order p CROSS JOIN LATERAL jsonb_array_elements(p.record->'route') step WHERE p.installation_id=$1 AND p.authority_scope=$2 AND p.customer_id=$3 AND p.order_id=$4) ORDER BY (record->>'index')::int",
        [...scope(c), id],
      )
    ).rows.map((r) => r.record);
  }
  async allocations(c: ProductionContext, id: string) {
    return (
      await transactionClient(c.transaction).query<{ record: Allocation }>(
        'SELECT record FROM production.allocation WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 ORDER BY allocation_id',
        [...scope(c), id],
      )
    ).rows.map((r) => r.record);
  }
  async saveOrder(c: ProductionContext, o: ProductionOrder, create = false) {
    const client = transactionClient(c.transaction);
    if (create)
      await client.query(
        'INSERT INTO production.production_order(installation_id,authority_scope,customer_id,order_id,sales_order_id,item_id,record,state) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)',
        [...scope(c), o.id, o.salesOrderId, o.itemId, JSON.stringify(o), o.state],
      );
    else
      await client.query(
        'UPDATE production.production_order SET record=$5::jsonb,state=$6 WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4',
        [...scope(c), o.id, JSON.stringify(o), o.state],
      );
    if (o.state === 'PLANNED')
      await client.query(
        'INSERT INTO production.route_snapshot(installation_id,authority_scope,order_id,version,route) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT DO NOTHING',
        [
          c.actor.installationId,
          c.actor.authorityScopeId,
          o.id,
          o.routeVersion,
          JSON.stringify(o.route),
        ],
      );
  }
  async saveOperation(c: ProductionContext, o: Operation, create = false) {
    const client = transactionClient(c.transaction);
    if (o.state === 'IN_PROGRESS') {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        JSON.stringify(['station-catalog', c.actor.installationId, c.actor.authorityScopeId]),
      ]);
      if (
        (
          await client.query(
            "SELECT instruction_id FROM inventory.conversion_instruction WHERE installation_id=$1 AND authority_scope=$2 AND station_id=$3 AND state<>'COMPLETED'",
            [c.actor.installationId, c.actor.authorityScopeId, o.station],
          )
        ).rowCount
      )
        throw new BusinessRejection({
          family: 'GUARD_CONFLICT',
          message: 'Station has unfinished internal conversion',
        });
    }
    if (create)
      await client.query(
        'INSERT INTO production.operation(installation_id,authority_scope,customer_id,operation_id,order_id,record,state) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)',
        [...scope(c), o.id, o.productionOrderId, JSON.stringify(o), o.state],
      );
    else
      await client.query(
        'UPDATE production.operation SET record=$5::jsonb,state=$6 WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND operation_id=$4',
        [...scope(c), o.id, JSON.stringify(o), o.state],
      );
  }
  async saveAllocation(c: ProductionContext, a: Allocation, create = false) {
    const client = transactionClient(c.transaction);
    if (create)
      await client.query(
        'INSERT INTO production.allocation(installation_id,authority_scope,customer_id,allocation_id,order_id,record,state) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)',
        [...scope(c), a.id, a.productionOrderId, JSON.stringify(a), a.state],
      );
    else
      await client.query(
        'UPDATE production.allocation SET record=$5::jsonb,state=$6 WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND allocation_id=$4',
        [...scope(c), a.id, JSON.stringify(a), a.state],
      );
  }
  async facts(c: ProductionContext, id: string) {
    const r = await transactionClient(c.transaction).query<ProductionFact>(
      'SELECT fact_id AS id,order_id AS "productionOrderId",operation_id AS "operationId",kind,data,jsonb_build_object(\'issuer\',issuer,\'subject\',subject,\'role\',actor_role) AS actor,occurred_at AS "occurredAt" FROM production.source_fact WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 ORDER BY occurred_at,fact_id',
      [...scope(c), id],
    );
    return r.rows.map((x) => ({ ...x, occurredAt: new Date(x.occurredAt!).toISOString() }));
  }
  async fact(c: ProductionContext, f: ProductionFact) {
    await transactionClient(c.transaction).query(
      'INSERT INTO production.source_fact(installation_id,authority_scope,customer_id,fact_id,order_id,operation_id,kind,data,issuer,subject,command_key,actor_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12)',
      [
        ...scope(c),
        f.id,
        f.productionOrderId,
        f.operationId,
        f.kind,
        JSON.stringify(f.data),
        c.actor.principal.issuer,
        f.actor.subject,
        c.request.idempotency_key,
        f.actor.role,
      ],
    );
  }
}

type DeclaredOrder = { orderId: string; factIds: string[] };
type Source = { orderId: string; itemId: string; factId: string; kind: string; data: JsonObject };

/** Production-owned exact declaration and immutable final-product source read. */
export class FinalWeighingProductionRead {
  async completed(
    ctx: FinalWeighingContext,
    order: FinalWeighingOrder,
  ): Promise<FinalWeighingUnit[] | undefined> {
    const client = transactionClient(ctx.transaction);
    const args = [
      ctx.actor.installationId,
      ctx.actor.authorityScopeId,
      order.customerId,
      order.orderId,
    ];
    const declarations = await client.query<{
      itemId: string;
      orderBinding: string;
      evidence: JsonObject;
    }>(
      'SELECT item_id AS "itemId",order_binding AS "orderBinding",evidence FROM production.fulfillment_declaration WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND sales_order_id=$4 ORDER BY item_id',
      args,
    );
    if (declarations.rows.length !== order.items.length) return;
    const expected = new Map<string, { itemId: string; factIds: string[] }>();
    for (const item of order.items) {
      const declaration = declarations.rows.find((row) => row.itemId === item.id);
      if (
        !declaration ||
        declaration.orderBinding !== order.binding ||
        !Array.isArray(declaration.evidence.orders) ||
        !declaration.evidence.orders.length
      )
        return;
      for (const value of declaration.evidence.orders) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return;
        const row = value as unknown as DeclaredOrder;
        if (
          !validUuid(row.orderId) ||
          !Array.isArray(row.factIds) ||
          row.factIds.some((id) => !validUuid(id)) ||
          new Set(row.factIds).size !== row.factIds.length ||
          expected.has(row.orderId)
        )
          return;
        expected.set(row.orderId, { itemId: item.id, factIds: row.factIds });
      }
    }
    const orders = await client.query<{ id: string; itemId: string; state: string }>(
      'SELECT order_id AS id,item_id AS "itemId",state FROM production.production_order WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND sales_order_id=$4 ORDER BY order_id',
      args,
    );
    if (
      orders.rows.length !== expected.size ||
      orders.rows.some(
        (row) =>
          !['COMPLETED', 'CLOSED'].includes(row.state) ||
          expected.get(row.id)?.itemId !== row.itemId,
      )
    )
      return;
    const facts = await client.query<Source>(
      `SELECT p.order_id AS "orderId",p.item_id AS "itemId",f.fact_id AS "factId",f.kind,f.data
       FROM production.production_order p JOIN production.source_fact f USING(installation_id,authority_scope,customer_id,order_id)
       WHERE p.installation_id=$1 AND p.authority_scope=$2 AND p.customer_id=$3 AND p.sales_order_id=$4
       ORDER BY p.item_id,p.order_id,f.fact_id`,
      args,
    );
    for (const [id, evidence] of expected) {
      const actual = facts.rows
        .filter((fact) => fact.orderId === id)
        .map((fact) => fact.factId)
        .sort();
      const declared = [...evidence.factIds].sort();
      if (actual.length !== declared.length || actual.some((value, i) => value !== declared[i]))
        return;
    }
    const products: FinalWeighingUnit[] = [];
    for (const fact of facts.rows) {
      if (
        fact.kind !== 'OUTPUT' ||
        !validUuid(fact.data.unitId) ||
        typeof fact.data.kg !== 'string' ||
        !/^[1-9][0-9]{0,19}$/u.test(fact.data.kg)
      )
        continue;
      const isFinal = fact.data.disposition === 'FINAL';
      const finalization =
        fact.data.disposition === 'WIP'
          ? facts.rows.find(
              (other) =>
                other.orderId === fact.orderId &&
                other.kind === 'FINALIZED' &&
                other.data.unitId === fact.data.unitId,
            )
          : undefined;
      if (isFinal || finalization)
        products.push({
          itemId: fact.itemId,
          unitId: fact.data.unitId,
          kg: fact.data.kg,
          sourceId: fact.factId,
          ...(finalization ? { finalizationId: finalization.factId } : {}),
        });
    }
    if (
      !products.length ||
      new Set(products.map((value) => value.unitId)).size !== products.length ||
      orders.rows.some(
        (entry) =>
          !products.some(
            (product) =>
              product.itemId === entry.itemId &&
              facts.rows.some(
                (fact) => fact.factId === product.sourceId && fact.orderId === entry.id,
              ),
          ),
      )
    )
      return;
    return products;
  }
}
