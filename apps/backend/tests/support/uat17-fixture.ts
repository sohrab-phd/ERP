import { randomUUID } from 'node:crypto';
import { mesBrowserHarness } from './mes-browser-harness.js';
import { productionCommand } from './production-harness.js';
import { completed, installation } from './receipt-harness.js';
import type { DatabaseFixture } from './database-fixture.js';
import { shippingCommand } from './shipping-harness.js';
import { follow } from './sales-harness.js';

/** Prepare real owner facts for the representative measured production order. */
export async function uat17Production(db: DatabaseFixture, partial = false) {
  const h = await mesBrowserHarness(db);
  try {
    const account = await db.owner.query<{ account_id: string }>(
      'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
      [installation, 'sales.mes-punch'],
    );
    completed(
      await h.run(
        productionCommand('SetStationResponsibility', randomUUID(), {
          station: 'PUNCH',
          operatorAccountId: account.rows[0]!.account_id,
          expectedAssignmentId: null,
        }),
      ),
      'accepted',
    );
    const f = await h.released(
      ['PUNCH'],
      'UAT17-SYNTHETIC',
      partial ? '100' : '1030',
      partial ? '100' : '1030',
      '1000',
    );
    const op = f.operations[0]!;
    const operator = await h.app.identity.context(
      h.people.tokens.get('mes-punch')!,
      'ACT-OP',
      h.people.customerId,
    );
    completed(
      await h.run(productionCommand('BeginStationInstruction', op.id, { revision: 1 }), operator),
      'accepted',
    );
    completed(
      await h.run(
        productionCommand('ConfirmStationInstruction', op.id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: partial ? '100' : '1030' }],
          output: { kg: partial ? '100' : '990' },
          ...(partial ? {} : { remainder: [{ sourceUnitId: f.source.unitId, kg: '40' }] }),
        }),
        operator,
      ),
      'accepted',
    );
    if (!partial) {
      const reported = await db.owner.query<{ event_no: string }>(
        "SELECT event_no::text FROM production.station_event WHERE operation_id=$1 AND kind='RESULT_REPORTED'",
        [op.id],
      );
      completed(
        await h.run(
          productionCommand('ClassifyStationMaterial', op.id, {
            revision: 1,
            expectedResultEventId: reported.rows[0]!.event_no,
            residuals: [{ sourceUnitId: f.source.unitId, kg: '30' }],
            scraps: [{ sourceUnitId: f.source.unitId, kg: '10' }],
          }),
        ),
        'accepted',
      );
    }
    completed(await h.run(productionCommand('CompleteProductionOrder', f.orderId)), 'accepted');
    return { h, f };
  } catch (error) {
    await h.close();
    throw error;
  }
}

/** Prepare physically packed stock through the existing Shipping/Inventory owners. */
export async function uat17Stock(db: DatabaseFixture) {
  const h = await mesBrowserHarness(db);
  try {
    const unit = await h.fixture.stock('1000');
    const order = await h.fixture.order([unit], { demandedKg: '1000' });
    const claim = await h.fixture.claim(order.orderId, order.itemId, unit, '1000');
    const pack = shippingCommand('DraftPackage', 'package', {
      orderId: order.orderId,
      reservationIds: [claim.target.id],
    });
    const ship = (input: object) => h.fixture.app.command(JSON.stringify(input), h.fixture.ship);
    completed(await ship(pack), 'accepted');
    completed(await ship(follow(pack, 'PackPackage')), 'accepted');
    return { h, order, unit, pack };
  } catch (error) {
    await h.close();
    throw error;
  }
}
