import { randomUUID } from 'node:crypto';
import type { JsonObject } from '@navard/shared-kernel';
import type { Station } from '../../src/modules/production/index.js';
import type { DatabaseFixture } from './database-fixture.js';
import { productionPlanningHarness } from './production-planning-browser-harness.js';
import { completed, installation } from './receipt-harness.js';

export const mesStations = ['PUNCH', 'GUILLOTINE_1M', 'ANGLE_SHEAR'] as const;
export const mesAccounts = ['mes-punch', 'mes-guillotine', 'mes-angle'] as const;
export const blockedReason = 'دستگاه برای ادامهٔ کار آماده نیست';
export const resolvedReason = 'توقف بررسی شد و دستور بدون تغییر برای ادامه آماده است';

export async function mesBrowserHarness(db: DatabaseFixture) {
  const h = await productionPlanningHarness(db);
  try {
    for (const [index, account] of mesAccounts.entries()) {
      await h.people.person(account, 'ACT-OP', h.people.customerId);
      await db.owner.query(
        `UPDATE identity.role_grant g SET authority_scope_id=$1
         FROM identity.account a WHERE (g.installation_id,g.account_id)=(a.installation_id,a.account_id)
         AND a.installation_id=$1 AND a.username=$2 AND g.actor_role='ACT-OP'`,
        [installation, 'sales.' + account],
      );
      await db.owner.query(
        `INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key)
         SELECT installation_id,$1,account_id,$3 FROM identity.account WHERE installation_id=$1 AND username=$2`,
        [installation, 'sales.' + account, mesStations[index]],
      );
    }
  } catch (error) {
    await h.close();
    throw error;
  }

  async function released(
    stations: readonly Station[] = mesStations,
    sourceCode = 'MES-COIL-500',
    sourceKg = '500',
    plannedKg = '110',
    demandKg = '110',
  ) {
    const demand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: demandKg });
    const orderId = randomUUID();
    const operations = stations.map((station) => ({ id: randomUUID(), station }));
    const source = await h.legacy(sourceKg, sourceCode);
    const allocationId = randomUUID();
    const destination = randomUUID();
    const run = async (command: string, targetId: string, payload: JsonObject = {}) =>
      completed(await h.run(h.productionCommand(command, targetId, payload)), 'accepted');
    await run('DraftProductionOrder', orderId, {
      salesOrderId: demand.orderId,
      itemId: demand.itemId,
    });
    await run('PlanProductionOrder', orderId, { expectedRouteVersion: 0, route: operations });
    await run('AllocateProductionMaterial', allocationId, {
      productionOrderId: orderId,
      unitId: source.unitId,
      kg: plannedKg,
    });
    for (const [index, op] of operations.entries()) {
      const process = stations.length > 1 && index === 0;
      const predecessor = index >= 2;
      await run('SetStationInstruction', op.id, {
        expectedRevision: 0,
        instruction: {
          description: process
            ? 'بررسی و آماده‌سازی کلاف بدون تغییر هویت ماده'
            : 'برش ورق طبق دستور ثبت‌شده',
          mode: process ? 'PROCESS' : 'TRANSFORM',
          input: predecessor
            ? { kind: 'PREDECESSOR' }
            : { kind: 'ISSUED', unitIds: [source.unitId] },
          ...(process
            ? {}
            : {
                maxInputKg: predecessor ? (plannedKg === '110' ? '100' : plannedKg) : plannedKg,
                output: {
                  kind: 'SHEET',
                  description: 'ورق مطابق مشخصات سفارش',
                  dimensionsMm: { thickness: '1', width: '500', length: '1000' },
                  locationId: destination,
                },
              }),
        },
      });
    }
    await run('ReleaseProductionOrder', orderId, { expectedRouteVersion: 1 });
    await run('IssueAllocatedMaterial', allocationId, {
      expectedUnitId: source.unitId,
      expectedPhysicalKg: sourceKg,
    });
    return { orderId, demand, operations, source, allocationId, destination };
  }

  return { ...h, released };
}

export async function mesFacts(db: DatabaseFixture, orderId: string) {
  return (
    await db.runtime.query<{ operationId: string; kind: string; data: JsonObject }>(
      `SELECT operation_id AS "operationId", kind, data FROM production.source_fact
       WHERE order_id=$1 AND kind IN ('CONSUMPTION','OUTPUT','RESIDUAL','SCRAP','FINALIZED')
       ORDER BY operation_id, kind, fact_id`,
      [orderId],
    )
  ).rows;
}

export async function mesInventory(db: DatabaseFixture, unitId: string) {
  return (
    await db.runtime.query<{ state: string; kg: string; reserved: string; ledger: number }>(
      `SELECT u.state,b.on_hand::text AS kg,b.reserved::text AS reserved,
       (SELECT count(*)::int FROM inventory.ledger l WHERE l.installation_id=u.installation_id
        AND l.authority_scope=u.authority_scope AND l.unit_id=u.unit_id) AS ledger
       FROM inventory.unit u JOIN inventory.balance b USING(installation_id,authority_scope,unit_id) WHERE u.unit_id=$1`,
      [unitId],
    )
  ).rows[0];
}
