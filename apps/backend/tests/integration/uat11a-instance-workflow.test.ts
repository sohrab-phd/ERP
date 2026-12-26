import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { JsonObject } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesFacts, mesInventory } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import { planningResponse, planningRows } from '../support/production-planning-browser-harness.js';

void test('two administered same-type physical stations isolate execution and require explicit successor dispatch', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      await h.people.person('uat11a-admin', 'ACT-SEC');
      await db.owner.query(
        "UPDATE identity.role_grant SET authority_scope_id=installation_id WHERE actor_role='ACT-SEC'",
      );
      const admin = h.people.tokens.get('uat11a-admin')!;
      const adminActor = await h.app.identity.context(admin, 'ACT-SEC');
      const stations = [randomUUID(), randomUUID()];
      for (const [index, station] of stations.entries()) {
        completed(
          await h.app.command(
            JSON.stringify({
              command: 'SavePhysicalStation',
              contract_version: 1,
              idempotency_key: randomUUID(),
              target: { kind: 'physical-station', id: station },
              payload: {
                displayName: `Synthetic punch ${index + 1}`,
                operationType: 'PUNCH',
                active: true,
                expectedRevision: null,
              },
              preconditions: {},
            }),
            adminActor,
          ),
          'accepted',
        );
      }
      const actors = [];
      for (const [index, station] of stations.entries()) {
        const username = `uat11a.operator.${index + 1}`;
        const initial = 'synthetic initial passphrase';
        const personal = 'synthetic personal passphrase';
        const account = await h.app.identity.createAccount(admin, {
          username,
          displayName: `Synthetic operator ${index + 1}`,
          password: initial,
        });
        await h.app.identity.setGrant(admin, {
          accountId: account.accountId,
          actorRole: 'ACT-OP',
          enabled: true,
        });
        const first = (await h.app.identity.login(username, initial)).token;
        await h.app.identity.changePassword(first, {
          currentPassword: initial,
          newPassword: personal,
        });
        const token = (await h.app.identity.login(username, personal)).token;
        await h.app.identity.setOperatorStation(admin, {
          accountId: account.accountId,
          station,
          enabled: true,
        });
        completed(
          await h.run(
            productionCommand('SetStationResponsibility', randomUUID(), {
              station,
              operatorAccountId: account.accountId,
              expectedAssignmentId: null,
            }),
          ),
          'accepted',
        );
        actors.push(await h.app.identity.context(token, 'ACT-OP', h.people.customerId));
      }
      const [stationA, stationB] = stations;
      const [actorA, actorB] = actors;
      assert.ok(stationA && stationB && actorA && actorB);
      const secondOrder = await h.released(
        [stationB],
        'UAT11A-OTHER-' + randomUUID(),
        '110',
        '110',
      );
      const demand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '110' });
      const orderId = randomUUID(),
        source = await h.legacy('110', 'UAT11A-CHAIN-' + randomUUID());
      const allocation = randomUUID(),
        firstOperation = randomUUID(),
        successor = randomUUID();
      const manager = async (command: string, id: string, payload: JsonObject = {}) =>
        completed(await h.run(productionCommand(command, id, payload)), 'accepted');
      await manager('DraftProductionOrder', orderId, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
      });
      await manager('PlanProductionOrder', orderId, {
        expectedRouteVersion: 0,
        route: [
          { id: firstOperation, station: stationA },
          { id: successor, station: stationB },
        ],
      });
      await manager('AllocateProductionMaterial', allocation, {
        productionOrderId: orderId,
        unitId: source.unitId,
        kg: '110',
      });
      await manager('SetStationInstruction', firstOperation, {
        expectedRevision: 0,
        instruction: {
          description: 'Measured first station work',
          mode: 'TRANSFORM',
          input: { kind: 'ISSUED', unitIds: [source.unitId] },
          maxInputKg: '110',
          output: { kind: 'SHEET', description: 'Synthetic sheet', locationId: randomUUID() },
        },
      });
      await manager('SetStationInstruction', successor, {
        expectedRevision: 0,
        instruction: {
          description: 'Subsequent processing',
          mode: 'PROCESS',
          input: { kind: 'PREDECESSOR' },
          output: { kind: 'SHEET', description: 'Synthetic final sheet' },
        },
      });
      await manager('ReleaseProductionOrder', orderId, { expectedRouteVersion: 1 });
      await manager('IssueAllocatedMaterial', allocation, {
        expectedUnitId: source.unitId,
        expectedPhysicalKg: '110',
      });
      assert.equal(
        (
          await h.run(
            productionCommand('BeginStationInstruction', firstOperation, { revision: 1 }),
            actorB,
          )
        ).status,
        'admission-denied',
      );
      assert.equal(
        (
          await h.run(
            productionCommand('BeginStationInstruction', secondOrder.operations[0]!.id, {
              revision: 1,
            }),
            actorA,
          )
        ).status,
        'admission-denied',
      );
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', firstOperation, { revision: 1 }),
          actorA,
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', secondOrder.operations[0]!.id, {
            revision: 1,
          }),
          actorB,
        ),
        'accepted',
      );
      const measured = productionCommand('ConfirmStationInstruction', firstOperation, {
        revision: 1,
        inputs: [{ unitId: source.unitId, kg: '110' }],
        output: { kg: '110' },
      });
      completed(await h.run(measured, actorA), 'accepted');
      const facts = await mesFacts(db, orderId);
      const outputId = facts.find((fact) => fact.kind === 'OUTPUT')?.data.unitId;
      assert.ok(typeof outputId === 'string' && outputId.length > 0);
      completed(
        await h.app.command(
          JSON.stringify({
            command: 'SavePhysicalStation',
            contract_version: 1,
            idempotency_key: randomUUID(),
            target: { kind: 'physical-station', id: stationA },
            payload: {
              displayName: 'Renamed station',
              operationType: 'PUNCH',
              active: true,
              expectedRevision: 1,
            },
            preconditions: {},
          }),
          adminActor,
        ),
        'accepted',
      );
      assert.equal(
        (
          await db.owner.query<{ station: string }>(
            "SELECT record->>'station' AS station FROM production.operation WHERE operation_id=$1",
            [firstOperation],
          )
        ).rows[0]?.station,
        stationA,
      );
      assert.equal(completed(await h.run(measured, actorA), 'accepted').replayed, true);
      assert.equal((await h.run(measured, actorB)).status, 'admission-denied');
      assert.deepEqual(await mesFacts(db, orderId), facts);
      assert.equal((await mesInventory(db, source.unitId))?.kg, '0');
      const taskDispatches = await db.owner.query(
        'SELECT 1 FROM production.task_dispatch WHERE order_id=$1',
        [orderId],
      );
      assert.equal(taskDispatches.rowCount, 0);
      const client = h.client();
      await client.login();
      const pending = await planningResponse(
        await client.call('/production/v1/dispatches/query', { limit: 25 }, undefined),
      );
      assert.ok(planningRows(pending.items).some((row) => row.id === successor));
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', successor, { revision: 1 }),
          actorB,
        ),
        'rejected',
      );
      await manager('DispatchStationTask', firstOperation, {
        nextOperationId: successor,
        expectedRouteVersion: 1,
      });
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', successor, { revision: 1 }),
          actorB,
        ),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', successor, { revision: 1 }),
          actorB,
        ),
        'accepted',
      );
      const reconciliation = await db.owner.query<{ matches: boolean }>(
        `SELECT b.on_hand = sum(l.on_hand_delta) AS matches FROM inventory.balance b
         JOIN inventory.ledger l USING (installation_id,authority_scope,unit_id)
         WHERE b.unit_id=ANY($1::uuid[]) GROUP BY b.unit_id,b.on_hand`,
        [[source.unitId, outputId]],
      );
      assert.equal(reconciliation.rowCount, 2);
      assert.ok(reconciliation.rows.every((row) => row.matches));
      const sales = h.client('sales.first');
      await sales.login();
      for (const [direction, root] of [
        ['forward', source.unitId],
        ['backward', outputId],
      ]) {
        const response = await sales.call(
          `/genealogy/${direction}/unit/${root}`,
          undefined,
          h.people.customerId,
          { 'x-erp-role': 'ACT-SALES' },
        );
        assert.equal(response.status, 200);
        const trace = (await response.json()) as {
          data: { nodes: { id: string }[]; edges: { kind: string; kg?: string }[] };
        };
        assert.ok(trace.data.nodes.some((node) => node.id === source.unitId));
        assert.ok(trace.data.nodes.some((node) => node.id === outputId));
        assert.ok(trace.data.edges.some((edge) => edge.kind === 'OUTPUT' && edge.kg === '110'));
      }
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', secondOrder.operations[0]!.id, {
            revision: 1,
            inputs: [{ unitId: secondOrder.source.unitId, kg: '110' }],
            output: { kg: '110' },
          }),
          actorB,
        ),
        'accepted',
      );
      assert.equal((await mesInventory(db, secondOrder.source.unitId))?.kg, '0');
      const rows = await db.owner.query<{ station: string; account_id: string }>(
        'SELECT station,account_id FROM production.station_responsibility WHERE installation_id=$1 AND station=ANY($2::text[]) AND ended_at IS NULL',
        [installation, stations],
      );
      assert.equal(rows.rowCount, 2);
      assert.notEqual(rows.rows[0]!.account_id, rows.rows[1]!.account_id);
      const beforeRevokedReplay = await mesFacts(db, orderId);
      await h.app.identity.setOperatorStation(admin, {
        accountId: rows.rows.find((row) => row.station === stationA)!.account_id,
        station: stationA,
        enabled: false,
      });
      assert.equal((await h.run(measured, actorA)).status, 'admission-denied');
      assert.deepEqual(await mesFacts(db, orderId), beforeRevokedReplay);
    } finally {
      await h.close();
    }
  }));
