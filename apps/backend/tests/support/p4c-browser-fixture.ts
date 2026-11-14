import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CommandRequest } from '@navard/shared-kernel';
import { withDatabase, type DatabaseFixture } from './database-fixture.js';
import { reservationBrowserHarness } from './reservation-browser-harness.js';
import { reservationCommand, activate } from './reservation-harness.js';
import { completed, installation } from './receipt-harness.js';
import { browserReceivingLocation } from './browser-harness.js';
import { optionCommand } from './inbound-harness.js';

/** Real owner commands and ordinary composed browser host, never a product test route. */
export async function createP4cFixture(db: DatabaseFixture) {
  const h = await reservationBrowserHarness(db, { receivingLocation: browserReceivingLocation });
  try {
    const customerA = h.people.customerId;
    const customerB = h.people.otherCustomerId;
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,r.role,r.customer FROM identity.account CROSS JOIN (VALUES('ACT-PROC',''),('ACT-WH',''),('ACT-SALES',$2)) r(role,customer) WHERE installation_id=$1 AND username='sales.first' ON CONFLICT DO NOTHING",
      [installation, customerB],
    );
    // Native Receiving requires a configured station and an actual accepted
    // Material Type option; legacy inventory stock does not create catalogues.
    const receivingProc = await h.fixture.app.identity.context(
      h.fixture.warehouse.tokens.get('ACT-PROC')!,
      'ACT-PROC',
    );
    const receivingMaterial = optionCommand('MATERIAL_TYPE', 'COIL');
    completed(
      await h.fixture.app.command(JSON.stringify(receivingMaterial), receivingProc),
      'accepted',
    );
    assert.deepEqual(
      await h.fixture.app.inboundQuery(
        'ListInboundCatalogueOptions',
        { catalogue: 'MATERIAL_TYPE', exactLabel: 'COIL' },
        receivingProc,
      ),
      {
        items: [
          { optionId: receivingMaterial.target.id, catalogue: 'MATERIAL_TYPE', label: 'COIL' },
        ],
      },
    );
    const accepted = async (input: CommandRequest) => completed(await h.run(input), 'accepted');
    const stockOrder = async (kg = '11', demand = kg, kind = 'COIL') => {
      const stock = await h.legacy(kg, 'PRIVATE-P4C-' + randomUUID(), kind);
      const order = await h.makeOrder([stock.unitId], { kg: demand, type: kind });
      return { ...order, unitId: stock.unitId, kg };
    };
    const main = await stockOrder();
    const recovery = await stockOrder();
    const legacyPartial = await stockOrder();
    const partialRequest = reservationCommand(
      legacyPartial.orderId,
      legacyPartial.itemId,
      legacyPartial.unitId,
      '5',
    );
    await accepted(partialRequest);
    const blocked = await stockOrder();
    const partialActive = reservationCommand(blocked.orderId, blocked.itemId, blocked.unitId, '5');
    await accepted(partialActive);
    await accepted(activate(partialActive));
    const blockedRequest = reservationCommand(blocked.orderId, blocked.itemId, blocked.unitId, '6');
    await accepted(blockedRequest);
    completed(await h.run(activate(blockedRequest)), 'rejected');
    const consumed = await stockOrder();
    const consumedRequest = reservationCommand(
      consumed.orderId,
      consumed.itemId,
      consumed.unitId,
      '11',
    );
    await accepted(consumedRequest);
    await accepted(activate(consumedRequest));
    const shipment = await h.fixture.ready(consumed.orderId, [consumedRequest.target.id]);
    completed(
      await h.fixture.app.command(JSON.stringify(shipment.dispatch), h.fixture.ship),
      'accepted',
    );
    const oversized = await stockOrder('11', '5');
    const big = await stockOrder('9007199254740993');
    const source = await h.legacy('110', 'PRIVATE-P4C-FRACTION-' + randomUUID(), 'BEAM');
    const processing = await h.fixture.prepare({ source: source.unitId });
    const fractionResult = h.fixture.complete(
      processing.ops[0]!,
      processing.source,
      '70.5',
      '70.500',
    );
    completed(await h.fixture.run(fractionResult.input), 'accepted');
    const fractional = await h.makeOrder([fractionResult.outId], { kg: '70', type: 'SHEET' });
    const make = await h.makeOrder([], { mode: 'MAKE' });
    const foreignStock = await h.legacy('11', 'PRIVATE-P4C-FOREIGN-' + randomUUID());
    const foreign = await h.makeOrder([foreignStock.unitId], {
      kg: '11',
      customerId: customerB,
      context: h.other,
    });
    const foreignRequest = reservationCommand(
      foreign.orderId,
      foreign.itemId,
      foreignStock.unitId,
      '11',
    );
    completed(await h.run(foreignRequest, h.other), 'accepted');
    // A stable requested row for read-only measurements remains AVAILABLE in Inventory.
    const lookup = await stockOrder();
    const lookupRequest = reservationCommand(lookup.orderId, lookup.itemId, lookup.unitId, '1');
    await accepted(lookupRequest);
    const refs = {
      customerA,
      customerB,
      receivingMaterialOptionId: receivingMaterial.target.id,
      main,
      recovery,
      legacyPartial,
      partialReservation: partialRequest.target.id,
      partialActiveReservation: partialActive.target.id,
      blocked,
      blockedReservation: blockedRequest.target.id,
      consumed,
      consumedReservation: consumedRequest.target.id,
      oversized,
      big,
      fractional: { ...fractional, unitId: fractionResult.outId, kg: '70.500' },
      make,
      foreign,
      foreignReservation: foreignRequest.target.id,
      lookup,
      lookupReservation: lookupRequest.target.id,
    };
    const stats = async () =>
      (
        await db.owner.query<{
          requests: number;
          active: number;
          consumed: number;
          ledger: number;
          outcomes: number;
          audits: number;
          arrivals: number;
          units: number;
        }>(
          "SELECT (SELECT count(*)::int FROM inventory.reservation_request) AS requests,(SELECT count(*)::int FROM inventory.reservation WHERE state='ACTIVE') AS active,(SELECT count(*)::int FROM inventory.reservation WHERE state='CONSUMED') AS consumed,(SELECT count(*)::int FROM inventory.ledger) AS ledger,(SELECT count(*)::int FROM kernel.command_outcome) AS outcomes,(SELECT count(*)::int FROM kernel.audit_event) AS audits,(SELECT count(*)::int FROM procurement.inbound_arrival) AS arrivals,(SELECT count(*)::int FROM inventory.unit) AS units",
        )
      ).rows[0]!;
    return { h, refs, stockOrder, stats, close: () => h.close() };
  } catch (error) {
    await h.close();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const realNow = Date.now.bind(Date);
  let offset = 0;
  Date.now = () => realNow() + offset;
  await withDatabase(async (db) => {
    const f = await createP4cFixture(db);
    try {
      console.log(
        JSON.stringify({ ready: true, origin: f.h.origin, refs: f.refs, initial: await f.stats() }),
      );
      const commands = createInterface({ input: process.stdin });
      for await (const line of commands) {
        const input = JSON.parse(line) as { id: number; command: string };
        try {
          let result: unknown = true;
          if (input.command === 'stats') result = await f.stats();
          else if (input.command === 'cursor-expire') offset += 301000;
          else if (input.command === 'cursor-reset') offset = 0;
          else if (input.command === 'revoke-a')
            await db.owner.query(
              "DELETE FROM identity.role_grant WHERE installation_id=$1 AND authority_scope_id=$1 AND actor_role='ACT-SALES' AND customer_scope=$2 AND account_id IN (SELECT account_id FROM identity.account WHERE installation_id=$1 AND username='sales.first')",
              [installation, f.refs.customerA],
            );
          else if (input.command === 'restore-a')
            await db.owner.query(
              "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-SALES',$2 FROM identity.account WHERE installation_id=$1 AND username='sales.first' ON CONFLICT DO NOTHING",
              [installation, f.refs.customerA],
            );
          else if (input.command === 'expire')
            await db.owner.query(
              "UPDATE identity.session SET created_at=clock_timestamp()-interval '32 minutes',last_seen_at=clock_timestamp()-interval '31 minutes' WHERE installation_id=$1 AND account_id IN (SELECT account_id FROM identity.account WHERE installation_id=$1 AND username='sales.first')",
              [installation],
            );
          else if (input.command === 'stop') {
            console.log(JSON.stringify({ id: input.id, result: true }));
            break;
          } else assert.fail('Unknown bounded fixture control');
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
