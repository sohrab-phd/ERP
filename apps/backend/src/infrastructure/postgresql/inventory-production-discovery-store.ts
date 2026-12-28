import type {
  InventoryProductionDiscoveryStore,
  ProductionMaterialReadContext,
  ProductionMaterialCandidate,
  ProductionMaterialFilters,
  ProductionSourceEvidence,
} from '../../modules/inventory/index.js';
import { transactionClient } from './transaction.js';

const materialDetails = `coalesce(p.internal_system_code,l.internal_code) AS "internalCode",
  coalesce(p.product_number,l.product_code) AS "productCode",coalesce(r.width_m,((s.dimensions_mm->>'width')::numeric/1000)::text) AS "widthM",coalesce(r.thickness_mm,s.dimensions_mm->>'thickness') AS "thicknessMm",coalesce(r.length_m,((s.dimensions_mm->>'length')::numeric/1000)::text) AS "lengthM",r.grade,r.color`;
const materialOrigins = `LEFT JOIN inventory.material_lot l USING(installation_id,authority_scope,unit_id)
  LEFT JOIN inventory.inbound_unit_origin p USING(installation_id,authority_scope,unit_id)
  LEFT JOIN inventory.conversion_sheet s USING(installation_id,authority_scope,unit_id)
  LEFT JOIN procurement.sales_source_specs r ON (r.installation_id,r.authority_scope,r.arrival_id,r.received_unit_id)=(p.installation_id,p.authority_scope,p.arrival_id,p.received_unit_id)`;
const ledgerEvidence = `LEFT JOIN LATERAL (SELECT sum(l.on_hand_delta) AS on_hand,sum(l.reserved_delta) AS reserved,count(*) AS n
  FROM (SELECT on_hand_delta,reserved_delta FROM inventory.ledger
    WHERE installation_id=u.installation_id AND authority_scope=u.authority_scope AND unit_id=u.unit_id LIMIT 10001) l) t ON true`;

/** Inventory-owned bounded SELECT projection. Physical ownership is never disclosed. */
export class PostgresInventoryProductionDiscoveryStore implements InventoryProductionDiscoveryStore {
  async sourceEvidence(
    ctx: ProductionMaterialReadContext,
    orderId: string,
    unitIds: readonly string[],
  ) {
    return (
      await transactionClient(ctx.transaction).query<ProductionSourceEvidence>(
        `SELECT u.unit_id AS "unitId",u.kind,u.location_id AS "locationId",${materialDetails},
        CASE WHEN u.state='AVAILABLE' AND t.n BETWEEN 1 AND 10000 AND t.on_hand=b.on_hand AND t.reserved=b.reserved AND t.on_hand>0 AND t.reserved=0
          AND NOT EXISTS(SELECT 1 FROM inventory.reservation cr WHERE (cr.installation_id,cr.authority_scope,cr.unit_id)=(u.installation_id,u.authority_scope,u.unit_id) AND cr.state='ACTIVE')
          AND NOT EXISTS(SELECT 1 FROM inventory.production_issue ci WHERE (ci.installation_id,ci.authority_scope,ci.unit_id)=(u.installation_id,u.authority_scope,u.unit_id) AND ci.state='ACTIVE')
          THEN t.on_hand::text END AS "physicalKg",i.kg::text AS "physicalIssuedKg",i.state AS custody,i.issued_at AS "issuedAt"
       FROM inventory.unit u LEFT JOIN inventory.balance b USING(installation_id,authority_scope,unit_id)
       ${materialOrigins}
       LEFT JOIN inventory.production_issue i ON (i.installation_id,i.authority_scope,i.unit_id,i.production_order_id,i.customer_id)=(u.installation_id,u.authority_scope,u.unit_id,$4::uuid,$3::text::uuid)
       ${ledgerEvidence}
       WHERE u.installation_id=$1 AND u.authority_scope=$2 AND (u.customer_scope='' OR u.customer_scope=$3::text)
       AND u.unit_id=ANY($5::uuid[])`,
        [
          ctx.actor.installationId,
          ctx.actor.authorityScopeId,
          ctx.actor.customerScope,
          orderId,
          unitIds,
        ],
      )
    ).rows;
  }
  async candidates(
    ctx: ProductionMaterialReadContext,
    unitId: string | undefined,
    afterId: string | undefined,
    take: number,
    filters: ProductionMaterialFilters = {},
  ): Promise<readonly ProductionMaterialCandidate[]> {
    return (
      await transactionClient(ctx.transaction).query<ProductionMaterialCandidate>(
        `SELECT u.unit_id AS "unitId",u.kind,u.location_id AS "locationId",u.state,u.customer_scope AS "customerScope",
       coalesce(t.on_hand,0)::text AS "onHand",coalesce(t.reserved,0)::text AS reserved,
       b.on_hand::text AS "balanceOnHand",b.reserved::text AS "balanceReserved",t.n::int AS "evidenceCount",
       false AS "hasReservation",false AS "hasIssue",${materialDetails}
       FROM inventory.unit u LEFT JOIN inventory.balance b USING(installation_id,authority_scope,unit_id)
       ${materialOrigins}
       ${ledgerEvidence}
       WHERE u.installation_id=$1 AND u.authority_scope=$2 AND (u.customer_scope='' OR u.customer_scope=$3) AND u.state='AVAILABLE'
       AND ($4::uuid IS NULL OR u.unit_id=$4) AND ($5::uuid IS NULL OR u.unit_id>$5)
       AND ($7::text IS NULL OR coalesce(p.internal_system_code,l.internal_code) COLLATE "C"=$7 COLLATE "C")
       AND ($8::text IS NULL OR u.kind=$8)
       AND ($9::numeric IS NULL OR r.width_m::numeric=$9)
       AND ($10::numeric IS NULL OR r.thickness_mm::numeric=$10)
       AND ($11::numeric IS NULL OR r.length_m::numeric=$11)
       AND ($12::text IS NULL OR r.grade COLLATE "C"=$12 COLLATE "C")
       AND ($13::uuid[] IS NULL OR u.unit_id=ANY($13))
       AND NOT EXISTS(SELECT 1 FROM inventory.reservation r WHERE (r.installation_id,r.authority_scope,r.unit_id)=(u.installation_id,u.authority_scope,u.unit_id) AND r.state='ACTIVE')
       AND NOT EXISTS(SELECT 1 FROM inventory.production_issue i WHERE (i.installation_id,i.authority_scope,i.unit_id)=(u.installation_id,u.authority_scope,u.unit_id) AND i.state='ACTIVE')
       AND (b.unit_id IS NULL OR t.n>10000 OR coalesce(t.on_hand,0) IS DISTINCT FROM b.on_hand OR coalesce(t.reserved,0) IS DISTINCT FROM b.reserved OR (t.on_hand>0 AND t.reserved=0))
       ORDER BY u.unit_id LIMIT $6`,
        [
          ctx.actor.installationId,
          ctx.actor.authorityScopeId,
          ctx.actor.customerScope,
          unitId ?? null,
          afterId ?? null,
          take,
          filters.internalCode ?? null,
          filters.kind ?? null,
          filters.widthM ?? null,
          filters.thicknessMm ?? null,
          filters.lengthM ?? null,
          filters.grade ?? null,
          filters.unitIds ?? null,
        ],
      )
    ).rows;
  }
}
