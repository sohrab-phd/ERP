import type {
  InventoryShippingReadContext,
  InventoryShippingEvidence,
  InventoryShippingReadStore,
} from '../../modules/inventory/index.js';
import { transactionClient } from './transaction.js';
const scope = (ctx: InventoryShippingReadContext) => [
  ctx.actor.installationId,
  ctx.actor.authorityScopeId,
  ctx.actor.customerScope,
];
/** Inventory-owned SELECT evidence. Foreign units never become a disclosed projection. */
export class PostgresInventoryShippingReadStore implements InventoryShippingReadStore {
  async requests(
    ctx: InventoryShippingReadContext,
    orderId: string,
    afterId: string | undefined,
    take: number,
  ) {
    return (
      await transactionClient(ctx.transaction).query<{ reservationId: string }>(
        'SELECT reservation_id AS "reservationId" FROM inventory.reservation_request WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 ' +
          "AND order_id=$4 AND state='ACTIVE' AND ($5::uuid IS NULL OR reservation_id>$5) ORDER BY reservation_id LIMIT $6",
        [...scope(ctx), orderId, afterId ?? null, take],
      )
    ).rows;
  }
  async evidence(
    ctx: InventoryShippingReadContext,
    orderId: string,
    ids: readonly string[],
  ): Promise<readonly InventoryShippingEvidence[]> {
    return (
      await transactionClient(ctx.transaction).query<InventoryShippingEvidence>(
        'SELECT r.reservation_id AS "reservationId",r.unit_id AS "unitId",r.item_id AS "itemId",r.order_id AS "orderId",r.kg::text AS kg,r.state,' +
          'u.state AS "unitState",u.customer_scope AS "unitScope",r.active_claim_id AS "activeClaimId",' +
          'c.unit_id AS "claimUnitId",c.demand_id AS "claimDemandId",c.kg::text AS "claimKg",c.state AS "claimState",' +
          'l.on_hand::text AS "onHand",l.reserved::text AS reserved,l.n AS "ledgerRows",' +
          'b.on_hand::text AS "balanceOnHand",b.reserved::text AS "balanceReserved",' +
          'r.dispatch_id AS "dispatchId",r.consume_effect_id AS "consumeEffectId",r.out_effect_id AS "outEffectId",' +
          'COALESCE(r.consumed_at IS NOT NULL AND e.unit_id=r.unit_id AND x.unit_id=r.unit_id AND e.source_fact_id=r.dispatch_id AND x.source_fact_id=r.dispatch_id ' +
          "AND e.command_id='DispatchShipment' AND x.command_id='DispatchShipment' AND e.command_version=1 AND x.command_version=1 " +
          "AND e.actor_role='ACT-SHIP' AND x.actor_role='ACT-SHIP' AND e.executor='ACT-IPS' AND x.executor='ACT-IPS' " +
          'AND e.on_hand_delta=0 AND e.reserved_delta=-r.kg AND x.on_hand_delta=-r.kg AND x.reserved_delta=0 ' +
          'AND e.issuer=x.issuer AND e.subject=x.subject AND e.request_id=x.request_id AND e.idempotency_key=x.idempotency_key,false) AS "validConsumed" ' +
          'FROM inventory.reservation_request r ' +
          'LEFT JOIN inventory.unit u ON u.installation_id=r.installation_id AND u.authority_scope=r.authority_scope AND u.unit_id=r.unit_id ' +
          'LEFT JOIN inventory.reservation c ON c.installation_id=r.installation_id AND c.authority_scope=r.authority_scope AND c.reservation_id=r.reservation_id ' +
          'LEFT JOIN inventory.balance b ON b.installation_id=r.installation_id AND b.authority_scope=r.authority_scope AND b.unit_id=r.unit_id ' +
          'LEFT JOIN inventory.ledger e ON e.installation_id=r.installation_id AND e.authority_scope=r.authority_scope AND e.effect_id=r.consume_effect_id ' +
          'LEFT JOIN inventory.ledger x ON x.installation_id=r.installation_id AND x.authority_scope=r.authority_scope AND x.effect_id=r.out_effect_id ' +
          'LEFT JOIN LATERAL (SELECT COALESCE(sum(t.on_hand_delta),0) AS on_hand,COALESCE(sum(t.reserved_delta),0) AS reserved,count(*)::integer AS n ' +
          'FROM (SELECT on_hand_delta,reserved_delta FROM inventory.ledger v WHERE v.installation_id=r.installation_id AND v.authority_scope=r.authority_scope AND v.unit_id=r.unit_id ORDER BY v.ledger_id LIMIT 10001) t) l ON true ' +
          'WHERE r.installation_id=$1 AND r.authority_scope=$2 AND r.customer_id=$3 AND r.order_id=$4 AND r.reservation_id=ANY($5::uuid[]) ORDER BY r.reservation_id LIMIT 52',
        [...scope(ctx), orderId, ids],
      )
    ).rows;
  }
}
