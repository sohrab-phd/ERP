import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withDatabase, type DatabaseFixture } from './database-fixture.js';
import { productionPlanningHarness } from './production-planning-browser-harness.js';
import { productionCounts } from './production-harness.js';
import { installation } from './receipt-harness.js';
import { completed } from './receipt-harness.js';
import { reservationCommand, activate } from './reservation-harness.js';

/** Synthetic setup only; the actual native host has no fixture/product test endpoints. */
export async function createP5aFixture(db: DatabaseFixture) {
  const h = await productionPlanningHarness(db);
  try {
    const main = await h.demand(),
      recovery = await h.prepare({ release: false, allocation: false }),
      lookup = await h.prepare({ steps: 4 }),
      source = await h.legacy('9007199254740993', 'P5A-CHROME-EXACT');
    const race = await h.prepare(),
      competitor = await h.prepare({ source: race.source });
    const storage = await h.prepare({ release: false, allocation: false });
    const interlock = await h.prepare({ release: false, allocation: false });
    await h.people.person('p5a-multi', 'ACT-PLAN', h.people.customerId);
    await db.owner.query(
      "UPDATE identity.role_grant SET authority_scope_id=$1 WHERE installation_id=$1 AND account_id IN(SELECT account_id FROM identity.account WHERE username='sales.p5a-multi')",
      [installation],
    );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT a.installation_id,a.account_id,$1,v.role,v.scope FROM identity.account a CROSS JOIN(VALUES('ACT-SALES',$2::text),('ACT-SHIP',$2::text),('ACT-WH',''))v(role,scope) WHERE a.installation_id=$1 AND a.username='sales.p5a-multi' ON CONFLICT DO NOTHING",
      [installation, h.people.customerId],
    );
    const shippingUnit = await h.legacy('11', 'P5A-REGRESSION-SHIPPING'),
      stock = await h.makeOrder([shippingUnit.unitId], { kg: '11' });
    const reservation = reservationCommand(stock.orderId, stock.itemId, shippingUnit.unitId, '11');
    completed(await h.app.command(JSON.stringify(reservation), h.actor), 'accepted');
    completed(await h.app.command(JSON.stringify(activate(reservation)), h.actor), 'accepted');
    const refs = {
      customerA: h.people.customerId,
      customerB: h.people.otherCustomerId,
      main,
      recovery,
      lookup,
      source,
      race,
      competitor,
      storage,
      interlock,
      stock,
      runId: randomUUID(),
    };
    async function control(command: string) {
      if (command === 'stats') return productionCounts(db);
      if (command === 'revoke')
        await db.owner.query(
          "DELETE FROM identity.role_grant WHERE installation_id=$1 AND actor_role='ACT-PLAN' AND account_id IN(SELECT account_id FROM identity.account WHERE username='sales.plan')",
          [installation],
        );
      else if (command === 'restore')
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-PLAN',$2 FROM identity.account WHERE installation_id=$1 AND username='sales.plan' ON CONFLICT DO NOTHING",
          [installation, refs.customerA],
        );
      else if (command === 'expire')
        await db.owner.query(
          "UPDATE identity.session SET created_at=clock_timestamp()-interval '32 minutes',last_seen_at=clock_timestamp()-interval '31 minutes' WHERE installation_id=$1 AND account_id IN(SELECT account_id FROM identity.account WHERE username='sales.plan')",
          [installation],
        );
      else throw new Error('Unknown bounded P5a fixture control');
      return true;
    }
    return {
      h,
      refs,
      control,
      stats: async () => ({
        ...(await productionCounts(db)),
        orders: (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int n FROM production.production_order',
          )
        ).rows[0]!.n,
      }),
      winIssueRace: async () => {
        completed(await h.run(competitor.issue), 'accepted');
      },
      close: () => h.close(),
    };
  } catch (error) {
    await h.close();
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await withDatabase(async (db) => {
    const f = await createP5aFixture(db);
    try {
      console.log(JSON.stringify({ ready: true, origin: f.h.origin, refs: f.refs }));
      for await (const line of createInterface({ input: process.stdin })) {
        const input = JSON.parse(line) as { id: number; command: string };
        if (input.command === 'stop') {
          console.log(JSON.stringify({ id: input.id, result: true }));
          break;
        }
        try {
          console.log(JSON.stringify({ id: input.id, result: await f.control(input.command) }));
        } catch {
          console.log(JSON.stringify({ id: input.id, error: 'Bounded fixture control failed' }));
        }
      }
    } finally {
      await f.close();
    }
  });
}
