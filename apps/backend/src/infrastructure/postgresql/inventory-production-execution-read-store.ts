import type {
  InventoryExecutionContext,
  InventoryExecutionReadStore,
  InventoryExecutionCandidate,
} from '../../modules/inventory/index.js';
import { transactionClient } from './transaction.js';
/** Inventory-owned SELECT projection. Only currently issued material for the exact order/customer is visible. */
export class PostgresInventoryExecutionReadStore implements InventoryExecutionReadStore {
  async candidates(
    ctx: InventoryExecutionContext,
    orderId: string,
    afterId: string | undefined,
    take: number,
    authorizedIds?: readonly string[],
  ) {
    return (
      await transactionClient(ctx.transaction).query<InventoryExecutionCandidate>(
        `SELECT u.unit_id AS "unitId",u.kind,u.location_id AS "locationId",u.state,u.customer_scope AS "customerScope",
       coalesce(inbound.internal_system_code,lot.internal_code) AS "internalCode",coalesce(inbound.product_number,lot.product_code) AS "productCode",
       coalesce(t.on_hand,0)::text AS "onHand",coalesce(t.reserved,0)::text AS reserved,
       b.on_hand::text AS "balanceOnHand",b.reserved::text AS "balanceReserved",t.n::int AS "evidenceCount",
       CASE WHEN o.disposition='WIP' THEN 'WIP' ELSE 'ISSUED' END AS source,o.kg::text AS "originKg",
       EXISTS(SELECT 1 FROM inventory.reservation r WHERE r.installation_id=u.installation_id AND r.authority_scope=u.authority_scope AND r.unit_id=u.unit_id AND r.state='ACTIVE') AS "hasReservation"
       FROM inventory.production_issue i JOIN inventory.unit u USING(installation_id,authority_scope,unit_id)
       LEFT JOIN inventory.material_lot lot USING(installation_id,authority_scope,unit_id)
       LEFT JOIN inventory.inbound_unit_origin inbound USING(installation_id,authority_scope,unit_id)
       LEFT JOIN inventory.balance b USING(installation_id,authority_scope,unit_id)
       LEFT JOIN inventory.production_origin o ON o.installation_id=i.installation_id AND o.authority_scope=i.authority_scope AND o.unit_id=i.unit_id AND o.production_order_id=i.production_order_id AND o.customer_id=i.customer_id
       LEFT JOIN LATERAL(SELECT sum(l.on_hand_delta) AS on_hand,sum(l.reserved_delta) AS reserved,count(*) AS n
         FROM(SELECT on_hand_delta,reserved_delta FROM inventory.ledger WHERE installation_id=u.installation_id AND authority_scope=u.authority_scope AND unit_id=u.unit_id LIMIT 10001) l) t ON true
       WHERE i.installation_id=$1 AND i.authority_scope=$2 AND i.customer_id=$3 AND i.production_order_id=$4 AND i.state='ACTIVE'
       AND (u.customer_scope='' OR u.customer_scope=$3::text) AND u.state IN('ISSUED_TO_PRODUCTION','PARTIALLY_CONSUMED')
       AND ($7::uuid[] IS NULL OR u.unit_id=ANY($7::uuid[])) AND ($5::uuid IS NULL OR u.unit_id>$5) ORDER BY u.unit_id LIMIT $6`,
        [
          ctx.actor.installationId,
          ctx.actor.authorityScopeId,
          ctx.actor.customerScope,
          orderId,
          afterId ?? null,
          take,
          authorizedIds ?? null,
        ],
      )
    ).rows;
  }
}
