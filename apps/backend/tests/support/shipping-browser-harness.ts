import { randomUUID } from 'node:crypto';
import type { DatabaseFixture } from './database-fixture.js';
import { reservationBrowserHarness } from './reservation-browser-harness.js';
import { reservationCommand, activate } from './reservation-harness.js';
import { shippingCommand } from './shipping-harness.js';
import { completed, installation } from './receipt-harness.js';
import { follow } from './sales-harness.js';
import type { CommandRequest } from '@navard/shared-kernel';

/** Real composed cookie app; business setup uses the accepted owner commands. */
export async function shippingBrowserHarness(db: DatabaseFixture) {
  const h = await reservationBrowserHarness(db);
  await h.people.person('dispatch-only', 'ACT-SHIP');
  await h.people.person('dispatch-foreign', 'ACT-SHIP', h.people.otherCustomerId);
  await h.people.person('dispatch-org', 'ACT-SHIP');
  await db.owner.query(
    "UPDATE identity.role_grant g SET customer_scope='ORG' FROM identity.account a WHERE g.installation_id=a.installation_id AND g.account_id=a.account_id AND a.username='sales.dispatch-org'",
  );
  await db.owner.query(
    "UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1 AND actor_role='ACT-SHIP'",
    [installation],
  );
  const ship = await h.app.identity.context(
    h.people.tokens.get('dispatch-only')!,
    'ACT-SHIP',
    h.people.customerId,
  );
  const shipRun = (input: CommandRequest) => h.app.command(JSON.stringify(input), ship);
  async function reserved(kg = '11') {
    const stock = await h.legacy(kg, 'P4D-' + randomUUID());
    const order = await h.makeOrder([stock.unitId], { kg });
    const reservation = reservationCommand(order.orderId, order.itemId, stock.unitId, kg);
    completed(await h.run(reservation), 'accepted');
    completed(await h.run(activate(reservation)), 'accepted');
    return { ...stock, ...order, reservation };
  }
  async function reservedUnits(count: number) {
    if (count < 1 || count > 16) throw new Error('Accepted Sales assessment selects 1-16 Units');
    const units = [];
    for (let n = 0; n < count; n++) units.push(await h.legacy('1', 'P4D-' + randomUUID()));
    const order = await h.makeOrder(
      units.map((u) => u.unitId),
      { kg: String(count) },
    );
    const reservations = [];
    for (const unit of units) {
      const input = reservationCommand(order.orderId, order.itemId, unit.unitId, '1');
      completed(await h.run(input), 'accepted');
      completed(await h.run(activate(input)), 'accepted');
      reservations.push(input);
    }
    return { ...order, units, reservations };
  }
  /** Deliberately anomalous source history in the disposable database. Current
   * Sales confirms at most16 selected Units, so33 cannot be a normal journey.
   * Keep every PostgreSQL constraint/trigger active; do not invent valid claims
   * or treat these synthetic rows as accepted business evidence. */
  async function oversizedShipment(
    blocker: 'UNIT_LIMIT' | 'PACKAGE_LIMIT' | 'PACKAGE_ENTRY_LIMIT',
  ) {
    const own = await reserved();
    const shipment = shippingCommand('DraftShipment', 'shipment', { orderId: own.orderId });
    completed(await shipRun(shipment), 'accepted');
    const entries = Array.from({ length: 33 }, () => ({
      reservationId: randomUUID(),
      unitId: randomUUID(),
    }));
    const groups =
      blocker === 'PACKAGE_ENTRY_LIMIT'
        ? [entries]
        : blocker === 'UNIT_LIMIT'
          ? [entries.slice(0, 32), entries.slice(32)]
          : entries.map((e) => [e]);
    for (const group of groups) {
      const packageId = randomUUID();
      await db.owner.query(
        `INSERT INTO shipping.package(installation_id,authority_scope,package_id,order_id,customer_id,binding,order_binding,state,issuer,subject)
        SELECT installation_id,authority_scope,$2,order_id,customer_id,$3,order_binding,'DRAFT',$4,$5 FROM shipping.shipment WHERE installation_id=$1 AND authority_scope=$1 AND shipment_id=$6`,
        [
          installation,
          packageId,
          JSON.stringify({ reservationIds: group.map((e) => e.reservationId) }),
          ship.principal.issuer,
          ship.principal.subject,
          shipment.target.id,
        ],
      );
      for (const entry of group)
        await db.owner.query(
          'INSERT INTO shipping.package_content(installation_id,authority_scope,package_id,reservation_id,unit_id,item_id,kg) VALUES($1,$1,$2,$3,$4,$5,1)',
          [installation, packageId, entry.reservationId, entry.unitId, own.itemId],
        );
      await db.owner.query(
        "UPDATE shipping.package SET state='PACKED' WHERE installation_id=$1 AND authority_scope=$1 AND package_id=$2",
        [installation, packageId],
      );
      await db.owner.query(
        "UPDATE shipping.package SET state='ASSIGNED_TO_SHIPMENT',shipment_id=$3 WHERE installation_id=$1 AND authority_scope=$1 AND package_id=$2",
        [installation, packageId, shipment.target.id],
      );
    }
    return { ...own, shipment, packageCount: groups.length };
  }
  async function ready(orderId: string, reservationIds: string[]) {
    const pack = shippingCommand('DraftPackage', 'package', { orderId, reservationIds });
    completed(await shipRun(pack), 'accepted');
    completed(await shipRun(follow(pack, 'PackPackage')), 'accepted');
    const shipment = shippingCommand('DraftShipment', 'shipment', { orderId });
    completed(await shipRun(shipment), 'accepted');
    completed(
      await shipRun(follow(pack, 'AssignPackageToShipment', { shipmentId: shipment.target.id })),
      'accepted',
    );
    completed(await shipRun(follow(shipment, 'MarkShipmentReady')), 'accepted');
    completed(await shipRun(follow(shipment, 'StartLoading')), 'accepted');
    return { pack, shipment, dispatch: follow(shipment, 'DispatchShipment') };
  }
  const client = (username = 'sales.dispatch-only') => h.client(username);
  return {
    ...h,
    client,
    reserved,
    reservedUnits,
    oversizedShipment,
    ship,
    shipRun,
    ready,
    shippingCommand,
  };
}
