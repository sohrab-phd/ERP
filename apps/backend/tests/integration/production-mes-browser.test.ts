import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { CommandRequest } from '@navard/shared-kernel';
import { withDatabase, type DatabaseFixture } from '../support/database-fixture.js';
import {
  blockedReason,
  mesAccounts,
  mesBrowserHarness,
  mesFacts,
  mesInventory,
  resolvedReason,
} from '../support/mes-browser-harness.js';
import {
  planningObject,
  planningResponse,
  planningRows,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

async function assignStations(
  db: DatabaseFixture,
  h: Awaited<ReturnType<typeof mesBrowserHarness>>,
  count: number,
) {
  for (const [index, account] of mesAccounts.slice(0, count).entries()) {
    const operator = await db.owner.query<{ account_id: string }>(
      'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
      [installation, 'sales.' + account],
    );
    assert.ok(operator.rows[0]);
    completed(
      await h.run(
        productionCommand('SetStationResponsibility', randomUUID(), {
          station: ['PUNCH', 'GUILLOTINE_1M', 'ANGLE_SHEAR'][index]!,
          operatorAccountId: operator.rows[0].account_id,
          expectedAssignmentId: null,
        }),
      ),
      'accepted',
    );
  }
}

void test('station MES gates permanent scope, preserves a rejected instruction, and hands original and measured WIP to the right successors', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      await assignStations(db, h, 3);
      const f = await h.released();
      const [punch, guillotine, angle] = f.operations;
      assert.ok(punch && guillotine && angle);
      const operators = mesAccounts.map((name) => h.client('sales.' + name));
      for (const operator of operators) await operator.login();
      const manager = h.client();
      await manager.login();
      function call(index: number, suffix: string, body: unknown, scope = true) {
        return (operators[index] ?? manager).call(
          '/production-execution/v1/' + suffix,
          body,
          scope ? h.people.customerId : undefined,
          { 'x-erp-execution-role': index < 0 ? 'ACT-PLAN' : 'ACT-OP' },
        );
      }
      async function execute(index: number, command: CommandRequest) {
        const response = await call(index, 'commands', command);
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
        return planningObject(await response.json());
      }
      async function stationWork(index: number) {
        return planningRows(
          (
            await planningResponse(
              await call(
                index,
                'work/query',
                { filters: { productionOrderId: f.orderId, view: 'READY' } },
                false,
              ),
            )
          ).items,
        );
      }
      const initial = await mesInventory(db, f.source.unitId);
      assert.deepEqual(initial, {
        state: 'ISSUED_TO_PRODUCTION',
        kg: '500',
        reserved: '0',
        ledger: 1,
      });
      assert.deepEqual(
        (await stationWork(0)).map((r) => r.operationId),
        [punch.id],
      );
      assert.deepEqual(
        (await stationWork(1)).map((r) => r.operationId),
        [],
      );
      assert.deepEqual(
        (await stationWork(2)).map((r) => r.operationId),
        [],
      );
      assert.equal((await stationWork(1)).length, 0);
      assert.equal((await stationWork(2)).length, 0);

      const crossStation = await call(
        0,
        'commands',
        productionCommand('ConfirmStationInstruction', guillotine.id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          output: { kg: '110' },
        }),
      );
      assert.ok(
        [403, 422].includes(crossStation.status),
        'A station submitted another station’s valid instruction',
      );
      assert.equal(
        (await call(0, 'work/detail', { productionOrderId: f.orderId, operationId: guillotine.id }))
          .ok,
        false,
      );
      const uncheckedOutput = await call(
        0,
        'commands',
        productionCommand('CompleteProductionOperation', punch.id, {
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          outputs: [
            {
              unitId: randomUUID(),
              kg: '110',
              kind: 'OTHER',
              locationId: f.destination,
              sourceUnitIds: [f.source.unitId],
            },
          ],
          residuals: [],
          scraps: [],
          finalizeUnitIds: [],
        }),
      );
      assert.ok(
        [400, 403, 422].includes(uncheckedOutput.status),
        'Station operator sent an independently defined output',
      );
      const premature = await call(
        1,
        'commands',
        productionCommand('ConfirmStationInstruction', guillotine.id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          output: { kg: '110' },
        }),
      );
      assert.ok(
        [403, 422].includes(premature.status),
        'A successor completed before its predecessor',
      );
      assert.deepEqual(await mesInventory(db, f.source.unitId), initial);
      assert.deepEqual(await mesFacts(db, f.orderId), []);

      const block = productionCommand('BlockStationInstruction', punch.id, {
        revision: 1,
        reasonCode: 'MACHINE_FAILURE',
        reason: blockedReason,
      });
      await execute(0, block);
      const managerQueue = planningRows(
        (await planningResponse(await call(-1, 'work/query', {}, false))).items,
      );
      assert.equal(managerQueue.find((row) => row.operationId === punch.id)?.blocked, true);
      assert.equal((await stationWork(1)).length, 0);
      assert.deepEqual(await mesInventory(db, f.source.unitId), initial);
      const details = await planningResponse(
        await call(-1, 'work/detail', { productionOrderId: f.orderId }),
      );
      assert.ok(
        JSON.stringify(details).includes(blockedReason),
        'Manager does not see the original operator reason',
      );
      await execute(
        -1,
        productionCommand('ResolveStationInstruction', punch.id, {
          revision: 1,
          expectedBlockedEventId: String(
            planningObject(
              planningRows(details.operations).find((row) => row.id === punch.id)?.latestEvent,
            ).eventId,
          ),
          reason: resolvedReason,
        }),
      );
      await execute(0, productionCommand('ConfirmStationInstruction', punch.id, { revision: 1 }));
      assert.equal((await stationWork(1)).length, 0);
      completed(
        await h.run(
          productionCommand('DispatchStationTask', punch.id, {
            nextOperationId: guillotine.id,
            expectedRouteVersion: 1,
          }),
        ),
        'accepted',
      );
      assert.equal((await stationWork(1))[0]?.predecessorComplete, true);
      assert.deepEqual(await mesFacts(db, f.orderId), []);
      assert.deepEqual(await mesInventory(db, f.source.unitId), initial);

      await execute(
        1,
        productionCommand('BeginStationInstruction', guillotine.id, { revision: 1 }),
      );
      const observations =
        'برش آغاز شد و توقف دستگاه رخ داد؛ نتیجه و مصرف هنوز اندازه‌گیری نشده است.';
      const activeBlock = productionCommand('BlockStationInstruction', guillotine.id, {
        revision: 1,
        reasonCode: 'MACHINE_FAILURE',
        reason: blockedReason,
        observations,
      });
      await execute(1, activeBlock);
      const blockedReadback = planningRows(
        (await planningResponse(await call(-1, 'work/detail', { productionOrderId: f.orderId })))
          .operations,
      ).find((row) => row.id === guillotine.id);
      assert.equal(blockedReadback?.state, 'IN_PROGRESS');
      assert.equal(blockedReadback?.blocked, true);
      const blockEvidence = planningObject(blockedReadback?.latestEvent);
      assert.equal(blockEvidence.kind, 'BLOCKED');
      assert.deepEqual(planningObject(blockEvidence.data), {
        reasonCode: 'MACHINE_FAILURE',
        reason: blockedReason,
        started: true,
        observations,
      });
      assert.ok(Number.isFinite(Date.parse(String(blockEvidence.occurredAt))));
      assert.equal(
        (await stationWork(2)).length,
        0,
        'The next station became eligible while work was blocked',
      );
      assert.deepEqual(
        await mesFacts(db, f.orderId),
        [],
        'Started-work observations posted inventory effects',
      );
      assert.deepEqual(await mesInventory(db, f.source.unitId), initial);
      await execute(
        -1,
        productionCommand('ResolveStationInstruction', guillotine.id, {
          revision: 1,
          expectedBlockedEventId: String(blockEvidence.eventId),
          reason: resolvedReason,
        }),
      );

      const wrongInput = await call(
        1,
        'commands',
        productionCommand('ConfirmStationInstruction', guillotine.id, {
          revision: 1,
          inputs: [{ unitId: randomUUID(), kg: '110' }],
          output: { kg: '110' },
        }),
      );
      assert.ok([403, 422].includes(wrongInput.status));
      const transform = productionCommand('ConfirmStationInstruction', guillotine.id, {
        revision: 1,
        inputs: [{ unitId: f.source.unitId, kg: '110' }],
        output: { kg: '100' },
        remainder: [{ sourceUnitId: f.source.unitId, kg: '7' }],
        scrap: [{ sourceUnitId: f.source.unitId, kg: '3' }],
      });
      const accepted = await execute(1, transform);
      const replay = await execute(1, transform);
      assert.equal(replay.replayed, true);
      assert.equal(accepted.executionId, replay.executionId);
      assert.deepEqual(accepted.result, replay.result);
      const middle = await mesFacts(db, f.orderId);
      assert.equal(middle.length, 4);
      assert.ok(middle.every(({ operationId }) => operationId === guillotine.id));
      const intermediate = middle.find(({ kind }) => kind === 'OUTPUT')?.data;
      const offcut = middle.find(({ kind }) => kind === 'RESIDUAL')?.data;
      assert.equal(intermediate?.disposition, 'WIP');
      assert.equal(intermediate?.kg, '100');
      assert.deepEqual(intermediate?.sourceUnitIds, [f.source.unitId]);
      assert.equal(offcut?.sourceUnitId, f.source.unitId);
      assert.equal(offcut?.kg, '7');
      assert.equal(middle.find(({ kind }) => kind === 'SCRAP')?.data.kg, '3');
      assert.equal(typeof intermediate?.unitId, 'string');
      assert.notEqual(offcut?.unitId, f.source.unitId);
      assert.deepEqual(await mesInventory(db, f.source.unitId), {
        ...initial,
        state: 'PARTIALLY_CONSUMED',
        kg: '390',
        ledger: 2,
      });
      assert.equal((await stationWork(2)).length, 0);
      completed(
        await h.run(
          productionCommand('DispatchStationTask', guillotine.id, {
            nextOperationId: angle.id,
            expectedRouteVersion: 1,
          }),
        ),
        'accepted',
      );
      assert.equal((await stationWork(2))[0]?.predecessorComplete, true);
      const nextMaterials = planningRows(
        (
          await planningResponse(
            await call(2, 'materials/query', {
              productionOrderId: f.orderId,
              operationId: angle.id,
            }),
          )
        ).items,
      );
      assert.deepEqual(
        nextMaterials.map((row) => row.unitId),
        [intermediate.unitId],
      );
      await execute(
        2,
        productionCommand('ConfirmStationInstruction', angle.id, {
          revision: 1,
          inputs: [{ unitId: intermediate.unitId!, kg: '100' }],
          output: { kg: '96' },
          scrap: [{ sourceUnitId: intermediate.unitId!, kg: '4' }],
        }),
      );
      const result = await mesFacts(db, f.orderId);
      assert.equal(result.length, 7);
      const final = result.find(
        ({ kind, operationId }) => kind === 'OUTPUT' && operationId === angle.id,
      )?.data;
      assert.equal(final?.disposition, 'FINAL');
      assert.equal(final?.kg, '96');
      assert.equal(
        (await call(-1, 'commands', productionCommand('CompleteProductionOrder', f.orderId)))
          .status,
        422,
        'Unresolved issued material and short output cannot become a completed order',
      );
      assert.deepEqual(final?.sourceUnitIds, [intermediate.unitId]);
      assert.deepEqual(await mesInventory(db, f.source.unitId), {
        ...initial,
        state: 'PARTIALLY_CONSUMED',
        kg: '390',
        ledger: 2,
      });
    } finally {
      await h.close();
    }
  }));

void test('MES preserves exact weighing, optional offcut and scrap variants with no manufactured remainder', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      await assignStations(db, h, 1);
      const punch = h.client('sales.' + mesAccounts[0]);
      await punch.login();
      for (const [output, remainder, scrap] of [
        ['110', undefined, undefined],
        ['103', '7', undefined],
        ['107', undefined, '3'],
        ['100', '7', '3'],
      ] as const) {
        const f = await h.released(['PUNCH'], 'MES-VARIANT-' + output);
        const work = f.operations[0]!;
        const input = productionCommand('ConfirmStationInstruction', work.id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          output: { kg: output },
          ...(remainder ? { remainder: [{ sourceUnitId: f.source.unitId, kg: remainder }] } : {}),
          ...(scrap ? { scrap: [{ sourceUnitId: f.source.unitId, kg: scrap }] } : {}),
        });
        const send = (command: CommandRequest) =>
          punch.call('/production-execution/v1/commands', command, h.people.customerId, {
            'x-erp-execution-role': 'ACT-OP',
          });
        const mismatch = {
          ...input,
          idempotency_key: randomUUID(),
          payload: { ...input.payload, output: { kg: '1' } },
        };
        assert.equal((await send(mismatch)).status, 422);
        assert.deepEqual(await mesFacts(db, f.orderId), []);
        const accepted = await send(input);
        assert.equal(accepted.status, 200, JSON.stringify(await accepted.clone().json()));
        const facts = await mesFacts(db, f.orderId);
        assert.deepEqual(
          new Map(facts.map(({ kind, data }) => [kind, data.kg])),
          new Map([
            ['CONSUMPTION', '110'],
            ['OUTPUT', output],
            ...(remainder ? [['RESIDUAL', remainder] as const] : []),
            ...(scrap ? [['SCRAP', scrap] as const] : []),
          ]),
        );
        assert.equal((await mesInventory(db, f.source.unitId))?.kg, '390');
        assert.equal((await mesInventory(db, f.source.unitId))?.state, 'PARTIALLY_CONSUMED');
      }
    } finally {
      await h.close();
    }
  }));
