import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withDatabase, type DatabaseFixture } from './database-fixture.js';
import { createP4cFixture } from './p4c-browser-fixture.js';
import { reservationCommand, activate } from './reservation-harness.js';
import { shippingCommand, shippingCounts } from './shipping-harness.js';
import { completed, installation } from './receipt-harness.js';

/** Ordinary native host and accepted owner commands, shared by E2E and D2. */
export async function createP4dFixture(db: DatabaseFixture) {
  const f = await createP4cFixture(db),
    h = f.h;
  try {
    await h.people.person('p4d-only', 'ACT-SHIP');
    await h.people.person('p4d-foreign', 'ACT-SHIP', h.people.otherCustomerId);
    await db.owner.query(
      "UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1 AND actor_role='ACT-SHIP'",
      [installation],
    );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-SHIP',c.id FROM identity.account CROSS JOIN (VALUES($2::text),($3::text)) c(id) WHERE installation_id=$1 AND username='sales.first' ON CONFLICT DO NOTHING",
      [installation, h.people.customerId, h.people.otherCustomerId],
    );
    const ship = await h.app.identity.context(
      h.people.tokens.get('p4d-only')!,
      'ACT-SHIP',
      h.people.customerId,
    );
    const run = async (input: ReturnType<typeof shippingCommand>) =>
      completed(await h.app.command(JSON.stringify(input), ship), 'accepted');
    async function claim(order: { orderId: string; itemId: string; unitId: string; kg?: string }) {
      const request = reservationCommand(
        order.orderId,
        order.itemId,
        order.unitId,
        order.kg ?? '11',
      );
      completed(await h.run(request), 'accepted');
      completed(await h.run(activate(request)), 'accepted');
      return { ...order, reservationId: request.target.id };
    }
    const main = await claim(f.refs.main),
      recovery = await claim(f.refs.recovery),
      big = await claim(f.refs.big);
    const partialUnits = [
      await h.legacy('11', 'P4D-PARTIAL-' + randomUUID()),
      await h.legacy('11', 'P4D-PARTIAL-' + randomUUID()),
    ];
    const partialOrder = await h.makeOrder(
      partialUnits.map((u) => u.unitId),
      { kg: '22' },
    );
    const partial = {
      ...(await claim({ ...partialOrder, unitId: partialUnits[0]!.unitId, kg: '11' })),
      secondUnitId: partialUnits[1]!.unitId,
    };
    const units = await Promise.all(
      ['7', '4'].map(async (kg) => ({ ...(await h.legacy(kg, 'P4D-MULTI-' + randomUUID())), kg })),
    );
    const multiOrder = await h.fixture.order(
      units.map((u) => u.unitId),
      { demandedKg: '11', partial: false },
    );
    const multi = {
      ...multiOrder,
      reservations: await Promise.all(
        units.map((u) => claim({ ...multiOrder, unitId: u.unitId, kg: u.kg })),
      ),
    };
    const lookupSource = await claim(await f.stockOrder());
    const lookupPack = shippingCommand('DraftPackage', 'package', {
      orderId: lookupSource.orderId,
      reservationIds: [lookupSource.reservationId],
    });
    await run(lookupPack);
    await run({
      ...lookupPack,
      command: 'PackPackage',
      idempotency_key: randomUUID(),
      payload: {},
    });
    const lookupShipment = shippingCommand('DraftShipment', 'shipment', {
      orderId: lookupSource.orderId,
    });
    await run(lookupShipment);
    await run({
      ...lookupPack,
      command: 'AssignPackageToShipment',
      idempotency_key: randomUUID(),
      payload: { shipmentId: lookupShipment.target.id },
    });
    const refs = {
      ...f.refs,
      main,
      recovery,
      big,
      partial,
      multi,
      lookup: {
        ...lookupSource,
        packageId: lookupPack.target.id,
        shipmentId: lookupShipment.target.id,
      },
    };
    return { ...f, h, refs, ship, run, claim, stats: () => shippingCounts(db) };
  } catch (error) {
    await f.close();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await withDatabase(async (db) => {
    const f = await createP4dFixture(db);
    try {
      console.log(
        JSON.stringify({ ready: true, origin: f.h.origin, refs: f.refs, initial: await f.stats() }),
      );
      for await (const line of createInterface({ input: process.stdin })) {
        const input = JSON.parse(line) as { id: number; command: string };
        try {
          let result: unknown = true;
          if (input.command === 'stats') result = await f.stats();
          else if (input.command === 'revoke')
            await db.owner.query(
              "DELETE FROM identity.role_grant WHERE installation_id=$1 AND actor_role='ACT-SHIP' AND customer_scope=$2 AND account_id IN (SELECT account_id FROM identity.account WHERE username='sales.p4d-only')",
              [installation, f.refs.customerA],
            );
          else if (input.command === 'restore')
            await db.owner.query(
              "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-SHIP',$2 FROM identity.account WHERE installation_id=$1 AND username='sales.p4d-only' ON CONFLICT DO NOTHING",
              [installation, f.refs.customerA],
            );
          else if (input.command === 'expire')
            await db.owner.query(
              "UPDATE identity.session SET created_at=clock_timestamp()-interval '32 minutes',last_seen_at=clock_timestamp()-interval '31 minutes' WHERE installation_id=$1 AND account_id IN (SELECT account_id FROM identity.account WHERE username='sales.p4d-only')",
              [installation],
            );
          else if (input.command === 'stop') {
            console.log(JSON.stringify({ id: input.id, result: true }));
            break;
          } else assert.fail('Unknown bounded fixture operation');
          console.log(JSON.stringify({ id: input.id, result }));
        } catch {
          console.log(
            JSON.stringify({ id: input.id, error: 'Fixture control failed: ' + input.command }),
          );
        }
      }
    } finally {
      await f.close();
    }
  });
}
