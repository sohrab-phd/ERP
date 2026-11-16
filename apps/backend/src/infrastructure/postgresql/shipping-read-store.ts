import type {
  ShippingReadContext,
  ShippingReadInput,
  ShippingReadEntry,
  ShippingReadDocument,
  ShippingReadStore,
} from '../../modules/shipping/index.js';
import { transactionClient } from './transaction.js';
const scope = (ctx: ShippingReadContext) => [
  ctx.actor.installationId,
  ctx.actor.authorityScopeId,
  ctx.actor.customerScope,
];
function document(r: Record<string, unknown>): ShippingReadDocument {
  return Object.fromEntries(
    Object.entries(r)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
  ) as unknown as ShippingReadDocument;
}
function columns(kind: 'package' | 'shipment') {
  return (
    kind +
    '_id AS id,order_id AS "orderId",state,created_at AS "createdAt",updated_at AS "updatedAt",issuer AS "actorIssuer",subject AS "actorSubject",' +
    (kind === 'package'
      ? 'shipment_id AS "shipmentId"'
      : 'dispatched_at AS "dispatchedAt",dispatch_issuer AS "dispatchIssuer",dispatch_subject AS "dispatchSubject"')
  );
}
/** Shipping-owned bounded SELECT projections. No Inventory or Sales table access. */
export class PostgresShippingReadStore implements ShippingReadStore {
  async list(
    ctx: ShippingReadContext,
    kind: 'package' | 'shipment',
    input: ShippingReadInput,
    afterId?: string,
  ) {
    const table = kind === 'package' ? 'shipping.package' : 'shipping.shipment';
    const values: unknown[] = [
      ...scope(ctx),
      afterId ?? null,
      input.filters.orderId ?? null,
      (kind === 'package' ? input.filters.packageId : input.filters.shipmentId) ?? null,
      input.filters.state ?? null,
      input.limit + 1,
    ];
    let extra = '';
    if (kind === 'package' && input.filters.shipmentId) {
      values.push(input.filters.shipmentId);
      extra = ' AND shipment_id=$9::uuid';
    }
    const rows = await transactionClient(ctx.transaction).query<Record<string, unknown>>(
      'SELECT ' +
        columns(kind) +
        ' FROM ' +
        table +
        ' WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 ' +
        'AND ($4::uuid IS NULL OR ' +
        kind +
        '_id>$4) AND ($5::uuid IS NULL OR order_id=$5) ' +
        'AND ($6::uuid IS NULL OR ' +
        kind +
        '_id=$6) AND ($7::text IS NULL OR state=$7)' +
        extra +
        ' ORDER BY ' +
        kind +
        '_id LIMIT $8',
      values,
    );
    return rows.rows.map(document);
  }
  async document(ctx: ShippingReadContext, kind: 'package' | 'shipment', id: string) {
    const table = kind === 'package' ? 'shipping.package' : 'shipping.shipment';
    const r = await transactionClient(ctx.transaction).query<Record<string, unknown>>(
      'SELECT ' +
        columns(kind) +
        ' FROM ' +
        table +
        ' WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND ' +
        kind +
        '_id=$4',
      [...scope(ctx), id],
    );
    return r.rows[0] ? document(r.rows[0]) : undefined;
  }
  async packages(ctx: ShippingReadContext, shipmentId: string) {
    return (
      await transactionClient(ctx.transaction).query<Record<string, unknown>>(
        'SELECT ' +
          columns('package') +
          ' FROM shipping.package WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND shipment_id=$4 ORDER BY package_id LIMIT 33',
        [...scope(ctx), shipmentId],
      )
    ).rows.map(document);
  }
  async contents(
    ctx: ShippingReadContext,
    packageId: string,
  ): Promise<readonly ShippingReadEntry[]> {
    return (
      await transactionClient(ctx.transaction).query<ShippingReadEntry>(
        'SELECT c.package_id AS "packageId",c.reservation_id AS "reservationId",c.unit_id AS "unitId",c.item_id AS "itemId",c.kg::text AS kg ' +
          'FROM shipping.package_content c JOIN shipping.package p USING(installation_id,authority_scope,package_id) ' +
          'WHERE p.installation_id=$1 AND p.authority_scope=$2 AND p.customer_id=$3 AND p.package_id=$4 ORDER BY c.reservation_id LIMIT 33',
        [...scope(ctx), packageId],
      )
    ).rows;
  }
  async dispatch(
    ctx: ShippingReadContext,
    shipmentId: string,
  ): Promise<readonly ShippingReadEntry[]> {
    return (
      await transactionClient(ctx.transaction).query<ShippingReadEntry>(
        'SELECT d.package_id AS "packageId",d.reservation_id AS "reservationId",d.unit_id AS "unitId",d.item_id AS "itemId",d.kg::text AS kg ' +
          'FROM shipping.dispatch d JOIN shipping.shipment s USING(installation_id,authority_scope,shipment_id) ' +
          "WHERE s.installation_id=$1 AND s.authority_scope=$2 AND s.customer_id=$3 AND s.shipment_id=$4 AND s.state='DISPATCHED' ORDER BY d.reservation_id LIMIT 33",
        [...scope(ctx), shipmentId],
      )
    ).rows;
  }
  async shipped(ctx: ShippingReadContext, orderId: string) {
    return (
      await transactionClient(ctx.transaction).query<{ itemId: string; kg: string }>(
        'SELECT d.item_id AS "itemId",d.kg::text AS kg FROM shipping.dispatch d JOIN shipping.shipment s USING(installation_id,authority_scope,shipment_id) ' +
          "WHERE s.installation_id=$1 AND s.authority_scope=$2 AND s.customer_id=$3 AND s.order_id=$4 AND s.state='DISPATCHED' ORDER BY d.shipment_id,d.unit_id LIMIT 10001",
        [...scope(ctx), orderId],
      )
    ).rows;
  }
  async occupied(ctx: ShippingReadContext, unitIds: readonly string[]) {
    const rows = (
      await transactionClient(ctx.transaction).query<{
        unitId: string;
        packageId: string;
        shipmentId?: string | null;
      }>(
        'SELECT c.unit_id AS "unitId",c.package_id AS "packageId",p.shipment_id AS "shipmentId" ' +
          'FROM shipping.package_content c JOIN shipping.package p USING(installation_id,authority_scope,package_id) ' +
          "WHERE p.installation_id=$1 AND p.authority_scope=$2 AND p.customer_id=$3 AND c.unit_id=ANY($4::uuid[]) AND c.active AND p.state IN ('PACKED','ASSIGNED_TO_SHIPMENT') ORDER BY c.unit_id LIMIT 52",
        [...scope(ctx), unitIds],
      )
    ).rows;
    return rows.map((r) => ({
      unitId: r.unitId,
      packageId: r.packageId,
      ...(r.shipmentId ? { shipmentId: r.shipmentId } : {}),
    }));
  }
}
