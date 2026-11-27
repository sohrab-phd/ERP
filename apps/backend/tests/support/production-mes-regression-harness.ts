import { randomUUID } from 'node:crypto';
import type { JsonObject } from '@navard/shared-kernel';
import type { Station } from '../../src/modules/production/index.js';
import type { DatabaseFixture } from './database-fixture.js';
import { completed, installation } from './receipt-harness.js';
import { productionApp, productionCommand } from './production-harness.js';

export async function productionMesRegressionApp(db: DatabaseFixture) {
  const h = await productionApp(db);
  try {
    await db.owner.query(
      `INSERT INTO identity.operator_station_grant
        (installation_id, authority_scope_id, account_id, station_key)
       SELECT installation_id, installation_id, account_id, station_key
       FROM identity.account CROSS JOIN unnest($2::text[]) AS s(station_key)
       WHERE installation_id=$1 AND username=ANY($3::text[])
       ON CONFLICT DO NOTHING`,
      [
        installation,
        ['PUNCH', 'GUILLOTINE_1M', 'ANGLE_SHEAR'],
        ['sales.operator', 'sales.other-op', 'sales.manager', 'sales.foreign-op'],
      ],
    );
  } catch (error) {
    await h.app.stop();
    throw error;
  }

  async function prepare(
    options: {
      source?: string;
      kg?: string;
      additional?: readonly { unitId: string; kg: string }[];
      issue?: boolean;
      handoff?: boolean;
    } = {},
  ) {
    const demand = await h.demand();
    const orderId = randomUUID();
    const locationId = randomUUID();
    const kg = options.kg ?? '110';
    const source = options.source ?? (await h.stock(kg));
    const sources = [{ unitId: source, kg }, ...(options.additional ?? [])];
    const stations: Station[] = options.handoff
      ? ['PUNCH', 'GUILLOTINE_1M', 'ANGLE_SHEAR']
      : ['PUNCH'];
    const route = stations.map((station) => ({ id: randomUUID(), station }));
    const issueRequests = [];
    const allocationId = randomUUID();
    const run = async (command: string, id: string, payload: JsonObject = {}) =>
      completed(await h.run(productionCommand(command, id, payload), h.planner), 'accepted');
    await run('DraftProductionOrder', orderId, demand);
    await run('PlanProductionOrder', orderId, { expectedRouteVersion: 0, route });
    for (const [index, material] of sources.entries()) {
      const id = index === 0 ? allocationId : randomUUID();
      await run('AllocateProductionMaterial', id, { productionOrderId: orderId, ...material });
      issueRequests.push(productionCommand('IssueAllocatedMaterial', id));
    }
    for (const [index, operation] of route.entries()) {
      await run('SetStationInstruction', operation.id, {
        expectedRevision: 0,
        instruction: {
          description: 'دستور ثبت‌شده برای آزمون تولید',
          ...(index === 0
            ? {
                mode: 'TRANSFORM',
                input: { kind: 'ISSUED', unitIds: sources.map((material) => material.unitId) },
                maxInputKg: options.additional ? '110' : kg,
              }
            : { mode: 'PROCESS', input: { kind: 'PREDECESSOR' } }),
          ...(index === 1
            ? {}
            : { output: { kind: 'SHEET', description: 'ورق تولیدی', locationId } }),
        },
      });
    }
    await run('ReleaseProductionOrder', orderId, { expectedRouteVersion: 1 });
    if (options.issue !== false)
      for (const request of issueRequests) completed(await h.run(request, h.planner), 'accepted');
    return {
      orderId,
      ops: route.map((step) => step.id),
      source,
      allocationId,
      issue: issueRequests[0]!,
    };
  }

  function begin(operationId: string) {
    return productionCommand('BeginStationInstruction', operationId, { revision: 1 });
  }

  function confirm(
    operationId: string,
    source?: string,
    consumed = '110',
    output = '110',
    scrap?: string,
  ) {
    return productionCommand('ConfirmStationInstruction', operationId, {
      revision: 1,
      ...(source === undefined
        ? {}
        : {
            inputs: [{ unitId: source, kg: consumed }],
            output: { kg: output },
            ...(scrap === undefined ? {} : { scrap: [{ kg: scrap, sourceUnitId: source }] }),
          }),
    });
  }

  async function revokeStation(actor: typeof h.operator, station: Station = 'PUNCH') {
    assertSingleAffected(
      (
        await db.owner.query(
          `DELETE FROM identity.operator_station_grant g USING identity.account a
         WHERE (g.installation_id,g.account_id)=(a.installation_id,a.account_id)
           AND g.authority_scope_id=$1 AND a.person_id=$2 AND g.station_key=$3`,
          [installation, actor.principal.subject, station],
        )
      ).rowCount,
    );
  }

  return { ...h, prepare, begin, confirm, revokeStation };
}

function assertSingleAffected(count: number | null) {
  if (count !== 1) throw new Error('Expected one matching station assignment');
}
