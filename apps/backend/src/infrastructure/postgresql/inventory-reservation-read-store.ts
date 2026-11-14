import type {
  ReservationReadContext,
  ReservationReadInput,
  ReservationReadRow,
  ReservationReadStore,
} from '../../modules/inventory/index.js';
import { transactionClient } from './transaction.js';

const columns =
  'reservation_id AS "reservationId",customer_id AS "customerId",order_id AS "orderId",item_id AS "itemId",unit_id AS "unitId",kg::text AS kg,state,confirmed_at AS "confirmedAt",requested_at AS "requestedAt",activated_at AS "activatedAt",consumed_at AS "consumedAt",dispatch_id AS "dispatchId"';
const scope = (ctx: ReservationReadContext) => [
  ctx.actor.installationId,
  ctx.actor.authorityScopeId,
  ctx.actor.customerScope,
];
function row(raw: Record<string, unknown>): ReservationReadRow {
  return Object.fromEntries(
    Object.entries(raw)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
  ) as unknown as ReservationReadRow;
}
/** Inventory-owned SELECT only. Customer predicates precede filters, ordering and aggregation. */
export class PostgresReservationReadStore implements ReservationReadStore {
  async list(
    ctx: ReservationReadContext,
    input: ReservationReadInput,
    afterId?: string,
  ): Promise<readonly ReservationReadRow[]> {
    const values: unknown[] = scope(ctx),
      where = ['installation_id=$1', 'authority_scope=$2', 'customer_id=$3'];
    const parameter = (v: unknown) => {
      values.push(v);
      return '$' + values.length;
    };
    if (input.filters.orderId)
      where.push('order_id=' + parameter(input.filters.orderId) + '::uuid');
    if (input.filters.state) where.push('state=' + parameter(input.filters.state));
    if (afterId) where.push('reservation_id>' + parameter(afterId) + '::uuid');
    const limit = parameter(input.limit + 1);
    return (
      await transactionClient(ctx.transaction).query<Record<string, unknown>>(
        `SELECT ${columns} FROM inventory.reservation_request WHERE ${where.join(' AND ')} ORDER BY reservation_id LIMIT ${limit}`,
        values,
      )
    ).rows.map(row);
  }
  async detail(ctx: ReservationReadContext, id: string): Promise<ReservationReadRow | undefined> {
    const raw = (
      await transactionClient(ctx.transaction).query<Record<string, unknown>>(
        `SELECT ${columns} FROM inventory.reservation_request WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND reservation_id=$4`,
        [...scope(ctx), id],
      )
    ).rows[0];
    return raw ? row(raw) : undefined;
  }
  async totals(
    ctx: ReservationReadContext,
    orderId: string,
  ): Promise<readonly { itemId: string; requestedTotalKg: string }[]> {
    return (
      await transactionClient(ctx.transaction).query<{ itemId: string; requestedTotalKg: string }>(
        'SELECT item_id AS "itemId",sum(kg)::text AS "requestedTotalKg" FROM inventory.reservation_request WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4 GROUP BY item_id LIMIT 9',
        [...scope(ctx), orderId],
      )
    ).rows;
  }
}
