import type {
  InventoryProductionDiscoveryStore,
  ProductionMaterialReadContext,
  ProductionMaterialCandidate,
} from '../../modules/inventory/index.js';
import { transactionClient } from './transaction.js';

/** Inventory-owned bounded SELECT projection. Physical ownership is never disclosed. */
export class PostgresInventoryProductionDiscoveryStore implements InventoryProductionDiscoveryStore {
  async candidates(
    ctx: ProductionMaterialReadContext,
    unitId: string | undefined,
    afterId: string | undefined,
    take: number,
  ): Promise<readonly ProductionMaterialCandidate[]> {
    return (
      await transactionClient(ctx.transaction).query<ProductionMaterialCandidate>(
        `SELECT u.unit_id AS "unitId",u.kind,u.location_id AS "locationId",u.state,u.customer_scope AS "customerScope",
       coalesce(t.on_hand,0)::text AS "onHand",coalesce(t.reserved,0)::text AS reserved,
       b.on_hand::text AS "balanceOnHand",b.reserved::text AS "balanceReserved",t.n::int AS "evidenceCount",
       false AS "hasReservation",false AS "hasIssue"
       FROM inventory.unit u LEFT JOIN inventory.balance b USING(installation_id,authority_scope,unit_id)
       LEFT JOIN LATERAL (SELECT sum(l.on_hand_delta) AS on_hand,sum(l.reserved_delta) AS reserved,count(*) AS n
         FROM (SELECT on_hand_delta,reserved_delta FROM inventory.ledger
           WHERE installation_id=u.installation_id AND authority_scope=u.authority_scope AND unit_id=u.unit_id LIMIT 10001) l) t ON true
       WHERE u.installation_id=$1 AND u.authority_scope=$2 AND (u.customer_scope='' OR u.customer_scope=$3) AND u.state='AVAILABLE'
       AND ($4::uuid IS NULL OR u.unit_id=$4) AND ($5::uuid IS NULL OR u.unit_id>$5)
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
        ],
      )
    ).rows;
  }
}
