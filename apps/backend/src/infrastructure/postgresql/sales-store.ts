import {
  readAdministrationPage,
  type AdministrationProjectionReader,
} from './administration-read-store.js';
import type {
  Customer,
  SalesContext,
  SalesStore,
  SalesOrder,
  SalesReview,
  FeasibilityDecision,
  FulfillmentAssessment,
  MakeCandidate,
  StockSelection,
  StockView,
  ReservationCompetitor,
  SalesRosterPrincipal,
  SalesReadInput,
  PlanningDemandFilters,
  SalesItem,
} from '../../modules/sales/index.js';
import { transactionClient } from './transaction.js';
import type { TransactionContext } from '@navard/shared-kernel';
const scope = (ctx: SalesContext) => [
  ctx.actor.installationId,
  ctx.actor.authorityScopeId,
  ctx.actor.customerScope,
];
const orderColumns = `order_id AS id,order_number AS "orderNumber",registration,created_at AS "createdAt",CASE WHEN planning_rejected_at IS NOT NULL THEN jsonb_build_object('reason',planning_rejection_reason,'rejectedAt',to_char(planning_rejected_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) END AS "planningRejection",customer_id AS "customerId",customer_name AS "customerName",items,commercial_terms AS "commercialTerms",binding,state,confirmed_at AS "confirmedAt",confirmed_assessment_id AS "confirmedAssessmentId",decline_reason AS "declineReason",declined_at AS "declinedAt"`;
const assessmentColumns = `assessment_id AS id,order_id AS "orderId",customer_id AS "customerId",order_binding AS "orderBinding",binding,state,fulfillment_mode AS mode,selections,stock,observed_at AS "observedAt",make_candidates AS "makeCandidates",line_methods AS "lineMethods"`;
const reviewColumns = `r.review_id AS "reviewId",r.order_id AS "orderId",r.category,r.reason,r.referred_at AS "referredAt",r.decision,r.decision_reason AS "decisionReason",r.decided_at AS "decidedAt"`;
type ReviewRow = Omit<SalesReview, 'referredAt' | 'resolution'> & {
  referredAt: Date;
  decision: FeasibilityDecision | null;
  decisionReason: string | null;
  decidedAt: Date | null;
};
function salesReview(row: ReviewRow): SalesReview {
  return {
    reviewId: row.reviewId,
    orderId: row.orderId,
    category: row.category,
    reason: row.reason,
    referredAt: row.referredAt.toISOString(),
    ...(row.decision && row.decisionReason && row.decidedAt
      ? {
          resolution: {
            decision: row.decision,
            reason: row.decisionReason,
            decidedAt: row.decidedAt.toISOString(),
          },
        }
      : {}),
  };
}
function record<T>(row: object | undefined): T | undefined {
  if (!row) return undefined;
  return Object.fromEntries(
    Object.entries(row)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
  ) as T;
}
/** All resource lookups bind installation, authority AND customer; only Sales writes these records. */
/** Sales-owned customer roster; the calling identity port authenticates staff. */
export async function readStaffCustomers(
  installation: string,
  authority: string,
  afterId: string | undefined,
  take: number,
  customerId: string | undefined,
  tx: TransactionContext,
): Promise<{ customerId: string }[]> {
  return (
    await transactionClient(tx).query<{ customerId: string }>(
      `SELECT customer_id AS "customerId" FROM sales.customer
     WHERE installation_id=$1 AND authority_scope=$2
     AND ($3::uuid IS NULL OR customer_id>$3::uuid)
     AND ($4::uuid IS NULL OR customer_id=$4::uuid)
     ORDER BY customer_id LIMIT $5`,
      [installation, authority, afterId ?? null, customerId ?? null, take],
    )
  ).rows;
}
export class PostgresSalesStore implements SalesStore {
  async rejectPlanningOrder(ctx: SalesContext, id: string, reason: string) {
    const result = await transactionClient(ctx.transaction).query<SalesOrder>(
      `UPDATE sales.sales_order SET planning_rejection_reason=$5,planning_rejected_at=clock_timestamp()
       WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4
       AND planning_rejected_at IS NULL AND state IN('DRAFT','SUBMITTED','CONFIRMED') RETURNING ${orderColumns}`,
      [...scope(ctx), id, reason],
    );
    return record<SalesOrder>(result.rows[0]);
  }
  async declineOrder(ctx: SalesContext, id: string, reason: string) {
    const result = await transactionClient(ctx.transaction).query<SalesOrder>(
      `UPDATE sales.sales_order SET state='DECLINED',decline_reason=$5,declined_at=clock_timestamp()
       WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND state IN('DRAFT','SUBMITTED')
       RETURNING ${orderColumns}`,
      [...scope(ctx), id, reason],
    );
    return record<SalesOrder>(result.rows[0]);
  }
  async referOrder(
    ctx: SalesContext,
    review: Pick<SalesReview, 'orderId' | 'reviewId' | 'category' | 'reason'>,
  ) {
    const row = (
      await transactionClient(ctx.transaction).query<ReviewRow>(
        `INSERT INTO sales.order_review AS r(installation_id,authority_scope,customer_id,order_id,review_id,category,reason)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${reviewColumns}`,
        [...scope(ctx), review.orderId, review.reviewId, review.category, review.reason],
      )
    ).rows[0];
    return row ? salesReview(row) : undefined;
  }
  async resolveReview(
    ctx: SalesContext,
    orderId: string,
    reviewId: string,
    decision: FeasibilityDecision,
    reason: string,
  ) {
    const row = (
      await transactionClient(ctx.transaction).query<ReviewRow>(
        `UPDATE sales.order_review r SET decision=$6,decision_reason=$7,decided_at=clock_timestamp()
       WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND review_id=$5 AND decision IS NULL
       RETURNING ${reviewColumns}`,
        [...scope(ctx), orderId, reviewId, decision, reason],
      )
    ).rows[0];
    return row ? salesReview(row) : undefined;
  }
  async review(ctx: SalesContext, orderId: string, reviewId?: string) {
    const row = (
      await transactionClient(ctx.transaction).query<ReviewRow>(
        `SELECT ${reviewColumns} FROM sales.order_review r
       WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND ($5::uuid IS NULL OR review_id=$5)
       ORDER BY (decision IS NOT NULL),referred_at DESC,review_id DESC LIMIT 1`,
        [...scope(ctx), orderId, reviewId ?? null],
      )
    ).rows[0];
    return row ? salesReview(row) : undefined;
  }
  async pendingReviews(ctx: SalesContext, afterId: string | undefined, take: number) {
    return (
      await transactionClient(ctx.transaction).query<ReviewRow>(
        `SELECT ${reviewColumns} FROM sales.order_review r JOIN sales.sales_order o USING(installation_id,authority_scope,customer_id,order_id)
       WHERE r.installation_id=$1 AND r.authority_scope=$2 AND r.customer_id=$3 AND r.decision IS NULL
       AND o.state IN('DRAFT','SUBMITTED') AND ($4::uuid IS NULL OR r.review_id>$4)
       ORDER BY r.review_id LIMIT $5`,
        [...scope(ctx), afterId ?? null, take],
      )
    ).rows.map(salesReview);
  }
  async createCustomer(ctx: SalesContext, customer: Customer & { customerCode: string }) {
    const result = await transactionClient(ctx.transaction).query(
      `INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name,customer_code)
       VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [
        ctx.actor.installationId,
        ctx.actor.authorityScopeId,
        customer.id,
        customer.displayName,
        customer.customerCode,
      ],
    );
    return result.rowCount === 1;
  }
  async planningOrders(
    ctx: SalesContext,
    orderId: string | undefined,
    afterId: string | undefined,
    take: number,
    filters: PlanningDemandFilters = {},
  ) {
    return this.planningOrderPage(ctx.transaction, scope(ctx), orderId, afterId, take, filters);
  }
  async planningOrdersForPrincipal(
    principal: SalesRosterPrincipal,
    tx: TransactionContext,
    orderId: string | undefined,
    afterId: string | undefined,
    take: number,
    filters: PlanningDemandFilters,
  ) {
    return this.planningOrderPage(
      tx,
      [principal.installationId, principal.authorityScopeId, null],
      orderId,
      afterId,
      take,
      filters,
      principal,
    );
  }
  /** Organization-wide read-only supervision; caller admits current ACT-SEC.
   * Reuses the exact owner demand classification without minting a PLAN principal. */
  async planningOrdersForAdministrator(
    installationId: string,
    authorityScopeId: string,
    tx: TransactionContext,
    afterId: string | undefined,
    take: number,
    filters: PlanningDemandFilters,
  ) {
    return this.planningOrderPage(
      tx,
      [installationId, authorityScopeId, null],
      undefined,
      afterId,
      take,
      filters,
      undefined,
      true,
    );
  }
  private async planningOrderPage(
    tx: TransactionContext,
    customerScope: unknown[],
    orderId: string | undefined,
    afterId: string | undefined,
    take: number,
    filters: PlanningDemandFilters,
    principal?: SalesRosterPrincipal,
    administrator = false,
  ) {
    const result = await transactionClient(tx).query<{
      orderId: string;
      orderNumber: string;
      customerId: string;
      state: string;
      confirmedAt: Date;
      incomingAt: Date;
      validBinding: boolean;
      productionAuthorized: boolean;
      customerName: string;
      customerCode: string | null;
      items: readonly SalesItem[];
      proposalCount: number;
      review: SalesReview | null;
      planningRejection: { reason: string; rejectedAt: string } | null;
    }>(
      `SELECT o.order_id AS "orderId",o.order_number AS "orderNumber",o.customer_id AS "customerId",o.state,
       coalesce(o.confirmed_at,r.referred_at,o.planning_rejected_at,o.declined_at) AS "confirmedAt",
       coalesce(r.referred_at,o.confirmed_at,o.planning_rejected_at,o.declined_at) AS "incomingAt",true AS "validBinding",
       (o.state IN('CONFIRMED','IN_PRODUCTION') AND a.state='RECORDED' AND a.fulfillment_mode IN('MAKE','MIXED') AND a.order_binding=o.binding AND o.planning_rejected_at IS NULL) IS TRUE AS "productionAuthorized",
       o.customer_name AS "customerName",c.customer_code AS "customerCode",CASE WHEN a.fulfillment_mode='MIXED' THEN (SELECT jsonb_agg(i.item ORDER BY i.ordinality) FROM jsonb_array_elements(o.items) WITH ORDINALITY i(item,ordinality) WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(a.line_methods) m WHERE m->>'itemId'=i.item->>'id' AND m->>'method'='MAKE')) ELSE o.items END AS items,
       coalesce(jsonb_array_length(a.make_candidates),0) AS "proposalCount",
       CASE WHEN r.review_id IS NOT NULL THEN jsonb_build_object('reviewId',r.review_id,'orderId',r.order_id,'category',r.category,'reason',r.reason,'referredAt',r.referred_at) ||
        CASE WHEN r.decision IS NOT NULL THEN jsonb_build_object('resolution',jsonb_build_object('decision',r.decision,'reason',r.decision_reason,'decidedAt',r.decided_at)) ELSE '{}'::jsonb END END AS review,
       CASE WHEN o.planning_rejected_at IS NOT NULL THEN jsonb_build_object('reason',o.planning_rejection_reason,'rejectedAt',o.planning_rejected_at) END AS "planningRejection"
       FROM sales.sales_order o
       LEFT JOIN LATERAL(SELECT a.* FROM sales.fulfillment_assessment a
        WHERE (a.installation_id,a.authority_scope,a.customer_id,a.order_id)=(o.installation_id,o.authority_scope,o.customer_id,o.order_id)
        AND (a.assessment_id=o.confirmed_assessment_id OR (o.confirmed_assessment_id IS NULL AND a.state='RECORDED' AND a.fulfillment_mode='MAKE' AND a.order_binding=o.binding))
        ORDER BY a.observed_at DESC,a.assessment_id DESC LIMIT 1) a ON true
       JOIN sales.customer c ON (c.installation_id,c.authority_scope,c.customer_id)=(o.installation_id,o.authority_scope,o.customer_id)
       LEFT JOIN LATERAL(SELECT * FROM sales.order_review r WHERE (r.installation_id,r.authority_scope,r.customer_id,r.order_id)=(o.installation_id,o.authority_scope,o.customer_id,o.order_id) ORDER BY r.referred_at DESC,r.review_id DESC LIMIT 1) r ON true
       WHERE o.installation_id=$1 AND o.authority_scope=$2 AND ($3::uuid IS NULL OR o.customer_id=$3)
       AND ($13::boolean OR $3::uuid IS NOT NULL OR EXISTS(SELECT 1 FROM identity.role_grant g
         JOIN identity.account p USING(installation_id,account_id) JOIN identity.session ss USING(installation_id,account_id)
         WHERE g.installation_id=o.installation_id AND g.authority_scope_id=o.authority_scope AND g.customer_scope=''
         AND g.actor_role='ACT-PLAN' AND g.account_id=$9 AND p.person_id=$10 AND ss.token_digest=$11
         AND p.enabled AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND ss.last_seen_at>clock_timestamp()-interval '30 minutes'))
       AND (CASE WHEN $12::boolean THEN o.planning_rejected_at IS NOT NULL
         ELSE o.planning_rejected_at IS NULL AND ((o.state IN('CONFIRMED','IN_PRODUCTION') AND a.state='RECORDED' AND a.fulfillment_mode IN('MAKE','MIXED') AND a.order_binding=o.binding)
           OR (o.state IN('DRAFT','SUBMITTED') AND r.review_id IS NOT NULL AND r.decision IS NULL)) END)
       AND ($4::uuid IS NULL OR o.order_id=$4) AND ($5::uuid IS NULL OR o.order_id>$5)
       AND ($7::text IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(o.items) i WHERE i->>'type'=$7 AND (a.fulfillment_mode IS DISTINCT FROM 'MIXED' OR EXISTS(SELECT 1 FROM jsonb_array_elements(a.line_methods) m WHERE m->>'itemId'=i->>'id' AND m->>'method'='MAKE'))))
       AND ($8::text IS NULL OR strpos(lower(o.order_number),lower($8))>0 OR strpos(lower(o.customer_name),lower($8))>0 OR strpos(lower(c.customer_code),lower($8))>0
         OR EXISTS(SELECT 1 FROM jsonb_array_elements(o.items) i WHERE (strpos(lower(i->>'description'),lower($8))>0 OR strpos(lower(i->>'grade'),lower($8))>0) AND (a.fulfillment_mode IS DISTINCT FROM 'MIXED' OR EXISTS(SELECT 1 FROM jsonb_array_elements(a.line_methods) m WHERE m->>'itemId'=i->>'id' AND m->>'method'='MAKE'))))
       ORDER BY o.order_id LIMIT $6`,
      [
        ...customerScope,
        orderId ?? null,
        afterId ?? null,
        take,
        filters.itemType ?? null,
        filters.search ?? null,
        principal?.accountId ?? null,
        principal?.personId ?? null,
        principal?.sessionDigest ?? null,
        filters.history === true,
        administrator,
      ],
    );
    return result.rows.map(
      ({ customerCode, confirmedAt, incomingAt, review, planningRejection, ...row }) => ({
        ...row,
        confirmedAt: confirmedAt.toISOString(),
        incomingAt: incomingAt.toISOString(),
        ...(customerCode ? { customerCode } : {}),
        ...(review ? { review } : {}),
        ...(planningRejection ? { planningRejection } : {}),
      }),
    );
  }

  async shippingOrders(
    ctx: SalesContext,
    orderId: string | undefined,
    afterId: string | undefined,
    take: number,
  ) {
    const result = await transactionClient(ctx.transaction).query<{
      orderId: string;
      confirmedAt: Date;
    }>(
      `SELECT o.order_id AS "orderId",o.confirmed_at AS "confirmedAt" FROM sales.sales_order o
       JOIN sales.fulfillment_assessment a ON (a.installation_id,a.authority_scope,a.assessment_id)=(o.installation_id,o.authority_scope,o.confirmed_assessment_id)
       WHERE o.installation_id=$1 AND o.authority_scope=$2 AND o.customer_id=$3
       AND (o.state='CONFIRMED' OR (o.state='IN_PRODUCTION' AND a.fulfillment_mode='MIXED'))
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(o.items) i WHERE NOT (i ? 'demandedKg') AND (a.fulfillment_mode IS DISTINCT FROM 'MIXED' OR EXISTS(SELECT 1 FROM jsonb_array_elements(a.line_methods) m WHERE m->>'itemId'=i->>'id' AND m->>'method'='STOCK')))
       AND ($4::uuid IS NULL OR o.order_id=$4) AND ($5::uuid IS NULL OR o.order_id>$5)
       ORDER BY o.order_id LIMIT $6`,
      [...scope(ctx), orderId ?? null, afterId ?? null, take],
    );
    return result.rows.map((r) => ({
      orderId: r.orderId,
      confirmedAt: r.confirmedAt.toISOString(),
    }));
  }
  /** Same-snapshot read-only intersection. Identity mints the private principal;
   * SQL scopes current exact grants before Sales labels, ordering and LIMIT. */
  async customers(
    p: SalesRosterPrincipal,
    tx: TransactionContext,
    afterId: string | undefined,
    take: number,
    search?: string,
    role: 'ACT-SALES' | 'ACT-PLAN' = 'ACT-SALES',
    customerId?: string,
  ) {
    return (
      await transactionClient(tx).query<{
        customerId: string;
        displayName: string;
        customerCode: string | null;
      }>(
        `SELECT c.customer_id AS "customerId",c.display_name AS "displayName",c.customer_code AS "customerCode" FROM sales.customer c
       WHERE c.installation_id=$1 AND c.authority_scope=$2 AND ($6::uuid IS NULL OR c.customer_id>$6::uuid)
       AND ($8::text IS NULL OR strpos(lower(c.display_name),lower($8::text))>0
         OR strpos(lower(c.customer_code),lower($8::text))>0)
       AND ($10::uuid IS NULL OR c.customer_id=$10)
       AND EXISTS(SELECT 1 FROM identity.role_grant g JOIN identity.account a USING(installation_id,account_id)
         JOIN identity.session s USING(installation_id,account_id) WHERE g.installation_id=c.installation_id AND g.authority_scope_id=c.authority_scope
         AND g.account_id=$3 AND a.person_id=$4 AND s.token_digest=$5 AND g.actor_role=$9 AND g.customer_scope=''
         AND a.enabled AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.last_seen_at>clock_timestamp()-interval '30 minutes')
       ORDER BY c.customer_id LIMIT $7`,
        [
          p.installationId,
          p.authorityScopeId,
          p.accountId,
          p.personId,
          p.sessionDigest,
          afterId ?? null,
          take,
          search ?? null,
          role,
          customerId ?? null,
        ],
      )
    ).rows.map((row) => ({
      customerId: row.customerId,
      displayName: row.displayName,
      ...(row.customerCode === null ? {} : { customerCode: row.customerCode }),
    }));
  }
  async orders(ctx: SalesContext, input: SalesReadInput, afterId?: string) {
    const rows = await transactionClient(ctx.transaction).query<{
      orderId: string;
      orderNumber: string;
      customerId: string;
      customerName: string;
      customerCode?: string;
      state: string;
      review?: SalesReview;
      itemCount: number;
      items: readonly SalesItem[];
      createdAt: string;
      registration?: NonNullable<SalesOrder['registration']>;
      planningRejection?: SalesOrder['planningRejection'];
      confirmedAt?: string;
      confirmedAssessmentId?: string;
      fulfillmentMode?: string;
    }>(
      `SELECT o.order_id AS "orderId",o.order_number AS "orderNumber",o.customer_id AS "customerId",o.customer_name AS "customerName",c.customer_code AS "customerCode",o.state,
       CASE WHEN o.registration IS NOT NULL AND o.registration->>'stage'<>'FINALIZED' THEN jsonb_array_length(o.registration->'lines') ELSE jsonb_array_length(o.items) END AS "itemCount",
       o.items,o.registration,
       CASE WHEN r.review_id IS NOT NULL THEN jsonb_build_object('reviewId',r.review_id,'orderId',r.order_id,'category',r.category,'reason',r.reason,'referredAt',r.referred_at) || CASE WHEN r.decision IS NOT NULL THEN jsonb_build_object('resolution',jsonb_build_object('decision',r.decision,'reason',r.decision_reason,'decidedAt',r.decided_at)) ELSE '{}'::jsonb END END AS review,
       o.created_at AS "createdAt",o.confirmed_at AS "confirmedAt",o.confirmed_assessment_id AS "confirmedAssessmentId",a.fulfillment_mode AS "fulfillmentMode",
       CASE WHEN o.planning_rejected_at IS NOT NULL THEN jsonb_build_object('reason',o.planning_rejection_reason,'rejectedAt',o.planning_rejected_at) END AS "planningRejection"
       FROM sales.sales_order o JOIN sales.customer c ON (c.installation_id,c.authority_scope,c.customer_id)=(o.installation_id,o.authority_scope,o.customer_id)
       LEFT JOIN sales.fulfillment_assessment a ON (a.installation_id,a.authority_scope,a.customer_id,a.assessment_id)=(o.installation_id,o.authority_scope,o.customer_id,o.confirmed_assessment_id)
       LEFT JOIN LATERAL(SELECT r.* FROM sales.order_review r WHERE (r.installation_id,r.authority_scope,r.customer_id,r.order_id)=(o.installation_id,o.authority_scope,o.customer_id,o.order_id) ORDER BY r.referred_at DESC,r.review_id DESC LIMIT 1) r ON true
       WHERE o.installation_id=$1 AND o.authority_scope=$2 AND o.customer_id=$3
       AND coalesce(o.registration->>'stage','')<>'DISCARDED'
       AND ($4::uuid IS NULL OR (o.created_at,o.order_id)<(SELECT prior.created_at,prior.order_id FROM sales.sales_order prior WHERE prior.installation_id=$1 AND prior.authority_scope=$2 AND prior.customer_id=$3 AND prior.order_id=$4))
       AND ($5::uuid IS NULL OR o.order_id=$5) AND ($6::text IS NULL OR o.state=$6)
       AND ($7::text IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN o.registration IS NOT NULL AND o.registration->>'stage'<>'FINALIZED' THEN o.registration->'lines' ELSE o.items END) i WHERE i->>'type'=$7))
       AND ($9::text IS NULL OR strpos(lower(o.order_number),lower($9))>0)
       ORDER BY o.created_at DESC,o.order_id DESC LIMIT $8`,
      [
        ...scope(ctx),
        afterId ?? null,
        input.filters.orderId ?? null,
        input.filters.state ?? null,
        input.filters.itemType ?? null,
        input.limit + 1,
        input.filters.orderNumber ?? null,
      ],
    );
    return rows.rows.map((row) => record<typeof row>(row)!);
  }
  async assessments(ctx: SalesContext, orderId: string, limit: number, afterId?: string) {
    const rows = await transactionClient(ctx.transaction).query<{
      assessmentId: string;
      orderId: string;
      customerId: string;
      state: string;
      mode?: string;
      observedAt?: string;
    }>(
      `SELECT assessment_id AS "assessmentId",order_id AS "orderId",customer_id AS "customerId",state,
       CASE WHEN state='RECORDED' THEN fulfillment_mode END AS mode,observed_at AS "observedAt"
       FROM sales.fulfillment_assessment WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4
       AND ($5::uuid IS NULL OR assessment_id>$5::uuid) ORDER BY assessment_id LIMIT $6`,
      [...scope(ctx), orderId, afterId ?? null, limit + 1],
    );
    return rows.rows.map((row) => record<typeof row>(row)!);
  }
  async reservationOrder(
    ctx: SalesContext,
    id: string,
    customerId: string,
  ): Promise<SalesOrder | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          'SELECT ' +
            orderColumns +
            ' FROM sales.sales_order WHERE installation_id=$1 AND authority_scope=$2 AND order_id=$3 AND customer_id=$4',
          [ctx.actor.installationId, ctx.actor.authorityScopeId, id, customerId],
        )
      ).rows[0],
    );
  }
  async reservationAssessment(
    ctx: SalesContext,
    id: string,
    customerId: string,
  ): Promise<FulfillmentAssessment | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          'SELECT ' +
            assessmentColumns +
            ' FROM sales.fulfillment_assessment WHERE installation_id=$1 AND authority_scope=$2 AND assessment_id=$3 AND customer_id=$4',
          [ctx.actor.installationId, ctx.actor.authorityScopeId, id, customerId],
        )
      ).rows[0],
    );
  }
  async reservationCompetitors(
    ctx: SalesContext,
    orderId: string,
    customerId: string,
    unitId: string,
  ): Promise<readonly ReservationCompetitor[]> {
    const result = await transactionClient(ctx.transaction).query<ReservationCompetitor>(
      `SELECT other_order.order_id AS "orderId",item->>'id' AS "itemId",item->>'demandedKg' AS "demandedKg"
      FROM sales.sales_order own JOIN sales.fulfillment_assessment own_a ON own_a.installation_id=own.installation_id AND own_a.authority_scope=own.authority_scope AND own_a.assessment_id=own.confirmed_assessment_id
      JOIN sales.sales_order other_order ON other_order.installation_id=own.installation_id AND other_order.authority_scope=own.authority_scope
      JOIN sales.fulfillment_assessment a ON a.installation_id=other_order.installation_id AND a.authority_scope=other_order.authority_scope AND a.assessment_id=other_order.confirmed_assessment_id
      CROSS JOIN LATERAL jsonb_array_elements(other_order.items) item
      WHERE own.installation_id=$1 AND own.authority_scope=$2 AND own.order_id=$3 AND own.customer_id=$4
      AND (own.state='CONFIRMED' OR (own.state='IN_PRODUCTION' AND own_a.fulfillment_mode='MIXED'))
      AND (other_order.state='CONFIRMED' OR (other_order.state='IN_PRODUCTION' AND a.fulfillment_mode='MIXED'))
      AND (other_order.confirmed_at,other_order.order_id)<(own.confirmed_at,own.order_id)
      AND EXISTS(SELECT 1 FROM jsonb_array_elements(a.selections) selection WHERE selection->>'itemId'=item->>'id' AND selection->'unitIds' ? $5)
      ORDER BY other_order.confirmed_at,other_order.order_id`,
      [ctx.actor.installationId, ctx.actor.authorityScopeId, orderId, customerId, unitId],
    );
    return result.rows;
  }
  async lockOrder(ctx: SalesContext, id: string) {
    await transactionClient(ctx.transaction).query<Record<string, unknown>>(
      'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      [JSON.stringify(['sales-order', ctx.actor.installationId, ctx.actor.authorityScopeId, id])],
    );
  }
  async lockAssessment(ctx: SalesContext, id: string) {
    await transactionClient(ctx.transaction).query<Record<string, unknown>>(
      'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      [
        JSON.stringify([
          'sales-assessment',
          ctx.actor.installationId,
          ctx.actor.authorityScopeId,
          id,
        ]),
      ],
    );
  }
  productionOrder(
    ctx: SalesContext,
    id: string,
    customerId: string,
  ): Promise<SalesOrder | undefined> {
    return this.reservationOrder(ctx, id, customerId);
  }
  async planningAssessment(ctx: SalesContext, orderId: string) {
    return record<FulfillmentAssessment>(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          `SELECT ${assessmentColumns} FROM sales.fulfillment_assessment a
       WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4
       AND state='RECORDED' AND fulfillment_mode='MAKE'
       AND order_binding=(SELECT binding FROM sales.sales_order o WHERE (o.installation_id,o.authority_scope,o.customer_id,o.order_id)=(a.installation_id,a.authority_scope,a.customer_id,a.order_id))
       ORDER BY observed_at DESC,assessment_id DESC LIMIT 1`,
          [...scope(ctx), orderId],
        )
      ).rows[0],
    );
  }
  async recordMakeAssessment(
    ctx: SalesContext,
    id: string,
    candidates?: readonly MakeCandidate[],
  ): Promise<FulfillmentAssessment | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          "UPDATE sales.fulfillment_assessment SET state='RECORDED',fulfillment_mode='MAKE',observed_at=clock_timestamp(),make_candidates=$5::jsonb WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND assessment_id=$4 AND state='DRAFT' RETURNING " +
            assessmentColumns,
          [...scope(ctx), id, candidates === undefined ? null : JSON.stringify(candidates)],
        )
      ).rows[0],
    );
  }
  async recordMixedAssessment(
    ctx: SalesContext,
    id: string,
    lineMethods: readonly { itemId: string; method: 'MAKE' | 'STOCK' }[],
    selections: readonly StockSelection[],
    stock: readonly StockView[],
  ): Promise<FulfillmentAssessment | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          "UPDATE sales.fulfillment_assessment SET state='RECORDED',fulfillment_mode='MIXED',line_methods=$5::jsonb,selections=$6::jsonb,stock=$7::jsonb,observed_at=clock_timestamp() WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND assessment_id=$4 AND state='DRAFT' RETURNING " +
            assessmentColumns,
          [
            ...scope(ctx),
            id,
            JSON.stringify(lineMethods),
            JSON.stringify(selections),
            JSON.stringify(stock),
          ],
        )
      ).rows[0],
    );
  }
  async startMake(
    ctx: SalesContext,
    orderId: string,
    productionOrderId: string,
    itemId: string,
  ): Promise<boolean> {
    const client = transactionClient(ctx.transaction);
    await client.query(
      'INSERT INTO sales.make_reference(installation_id,authority_scope,order_id,customer_id,production_order_id,item_id,issuer,subject) VALUES($1,$2,$4,$3,$5,$6,$7,$8) ON CONFLICT(installation_id,authority_scope,production_order_id) DO NOTHING',
      [
        ...scope(ctx),
        orderId,
        productionOrderId,
        itemId,
        ctx.actor.principal.issuer,
        ctx.actor.principal.subject,
      ],
    );
    const match = (
      await client.query(
        'SELECT 1 FROM sales.make_reference WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND production_order_id=$5 AND item_id=$6',
        [...scope(ctx), orderId, productionOrderId, itemId],
      )
    ).rowCount;
    if (match !== 1) return false;
    await client.query(
      "UPDATE sales.sales_order SET state='IN_PRODUCTION' WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND state='CONFIRMED'",
      [...scope(ctx), orderId],
    );
    return true;
  }
  async customer(ctx: SalesContext, id: string): Promise<Customer | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          'SELECT customer_id AS id,display_name AS "displayName",customer_code AS "customerCode" FROM sales.customer WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND customer_id=$4',
          [...scope(ctx), id],
        )
      ).rows[0],
    );
  }
  async order(ctx: SalesContext, id: string): Promise<SalesOrder | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          'SELECT ' +
            orderColumns +
            ' FROM sales.sales_order WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4',
          [...scope(ctx), id],
        )
      ).rows[0],
    );
  }
  async createOrder(ctx: SalesContext, r: SalesOrder) {
    await transactionClient(ctx.transaction).query<Record<string, unknown>>(
      `INSERT INTO sales.sales_order(installation_id,authority_scope,customer_id,order_id,customer_name,items,commercial_terms,binding,state,issuer,subject,registration) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,'DRAFT',$9,$10,$11::jsonb)`,
      [
        ...scope(ctx),
        r.id,
        r.customerName,
        JSON.stringify(r.items),
        r.commercialTerms,
        r.binding,
        ctx.actor.principal.issuer,
        ctx.actor.principal.subject,
        r.registration ? JSON.stringify(r.registration) : null,
      ],
    );
  }
  async saveRegistration(
    ctx: SalesContext,
    id: string,
    expectedRevision: number,
    registration: NonNullable<SalesOrder['registration']>,
    finalized?: { items: readonly SalesItem[]; binding: string },
  ) {
    const result = await transactionClient(ctx.transaction).query<SalesOrder>(
      `UPDATE sales.sales_order SET registration=$6::jsonb,items=coalesce($7::jsonb,items),binding=coalesce($8::text,binding)
       WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND state='DRAFT'
       AND registration->>'revision'=$5::text AND registration->>'stage' NOT IN('FINALIZED','DISCARDED') RETURNING ${orderColumns}`,
      [
        ...scope(ctx),
        id,
        String(expectedRevision),
        JSON.stringify(registration),
        finalized ? JSON.stringify(finalized.items) : null,
        finalized?.binding ?? null,
      ],
    );
    return record<SalesOrder>(result.rows[0]);
  }
  async submitOrder(ctx: SalesContext, id: string) {
    return (
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          "UPDATE sales.sales_order SET state='SUBMITTED' WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND state='DRAFT'",
          [...scope(ctx), id],
        )
      ).rowCount === 1
    );
  }
  async confirmOrder(
    ctx: SalesContext,
    id: string,
    assessmentId: string,
  ): Promise<SalesOrder | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          "UPDATE sales.sales_order SET state='CONFIRMED',confirmed_at=clock_timestamp(),confirmed_assessment_id=$5 WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 AND state='SUBMITTED' RETURNING " +
            orderColumns,
          [...scope(ctx), id, assessmentId],
        )
      ).rows[0],
    );
  }
  async assessment(ctx: SalesContext, id: string): Promise<FulfillmentAssessment | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          'SELECT ' +
            assessmentColumns +
            ' FROM sales.fulfillment_assessment WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND assessment_id=$4',
          [...scope(ctx), id],
        )
      ).rows[0],
    );
  }
  async createAssessment(ctx: SalesContext, r: FulfillmentAssessment) {
    await transactionClient(ctx.transaction).query<Record<string, unknown>>(
      "INSERT INTO sales.fulfillment_assessment(installation_id,authority_scope,customer_id,assessment_id,order_id,order_binding,binding,state) VALUES($1,$2,$3,$4,$5,$6,$7,'DRAFT')",
      [...scope(ctx), r.id, r.orderId, r.orderBinding, r.binding],
    );
  }
  async recordAssessment(
    ctx: SalesContext,
    id: string,
    selections: readonly StockSelection[],
    stock: readonly StockView[],
  ): Promise<FulfillmentAssessment | undefined> {
    return record(
      (
        await transactionClient(ctx.transaction).query<Record<string, unknown>>(
          "UPDATE sales.fulfillment_assessment SET state='RECORDED',selections=$5::jsonb,stock=$6::jsonb,observed_at=clock_timestamp() WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND assessment_id=$4 AND state='DRAFT' RETURNING " +
            assessmentColumns,
          [...scope(ctx), id, JSON.stringify(selections), JSON.stringify(stock)],
        )
      ).rows[0],
    );
  }
}

// MAN-01-FR-001: published bounded owner read projections, no mutation authority.
export const readAdministrationCustomers: AdministrationProjectionReader = (actor, tx, input) =>
  readAdministrationPage(
    actor,
    tx,
    input,
    `SELECT customer_id AS id,display_name AS name,customer_code AS code FROM sales.customer WHERE installation_id=$1 AND authority_scope=$2`,
  );
export const readAdministrationSales: AdministrationProjectionReader = (actor, tx, input) =>
  readAdministrationPage(
    actor,
    tx,
    input,
    `SELECT order_id AS id,customer_name AS customer,state,jsonb_array_length(items)::text AS items,customer_id::text AS "customerId" FROM sales.sales_order WHERE installation_id=$1 AND authority_scope=$2`,
  );

import type { FinalWeighingContext } from '../../modules/sales/index.js';
import type { FinalWeighingOrder as Order } from '../../modules/sales/index.js';
const finalWeighingScope = (ctx: FinalWeighingContext) => [
  ctx.actor.installationId,
  ctx.actor.authorityScopeId,
];
/** Sales-owned demand snapshot, without customer or commercial details. */
export class FinalWeighingSalesRead {
  async candidates(ctx: FinalWeighingContext, after?: string): Promise<string[]> {
    return (
      await transactionClient(ctx.transaction).query<{ id: string }>(
        `SELECT order_number AS id FROM sales.sales_order WHERE installation_id=$1 AND authority_scope=$2 AND (state IN ('CONFIRMED','IN_PRODUCTION') OR EXISTS (SELECT 1 FROM sales.final_weighing w WHERE (w.installation_id,w.authority_scope,w.order_id)=(sales_order.installation_id,sales_order.authority_scope,sales_order.order_id))) AND ($3::text IS NULL OR order_number COLLATE "C">$3::text COLLATE "C") ORDER BY order_number COLLATE "C" LIMIT 51`,
        [...finalWeighingScope(ctx), after ?? null],
      )
    ).rows.map((x) => x.id);
  }
  async idByNumber(ctx: FinalWeighingContext, number: string): Promise<string | undefined> {
    return (
      await transactionClient(ctx.transaction).query<{ id: string }>(
        'SELECT order_id AS id FROM sales.sales_order WHERE installation_id=$1 AND authority_scope=$2 AND order_number=$3',
        [...finalWeighingScope(ctx), number],
      )
    ).rows[0]?.id;
  }
  async order(ctx: FinalWeighingContext, id: string): Promise<Order | undefined> {
    return (
      await transactionClient(ctx.transaction).query<Order>(
        `SELECT o.order_id AS "orderId",o.customer_id AS "customerId",o.order_number AS "orderNumber",o.items,a.fulfillment_mode AS mode,a.line_methods AS "lineMethods",a.selections,o.binding FROM sales.sales_order o JOIN sales.fulfillment_assessment a ON (a.installation_id,a.authority_scope,a.assessment_id,a.order_id,a.customer_id)=(o.installation_id,o.authority_scope,o.confirmed_assessment_id,o.order_id,o.customer_id) WHERE o.installation_id=$1 AND o.authority_scope=$2 AND o.order_id=$3 AND o.state IN ('CONFIRMED','IN_PRODUCTION') AND a.state='RECORDED' AND a.order_binding=o.binding`,
        [...finalWeighingScope(ctx), id],
      )
    ).rows[0];
  }
}
