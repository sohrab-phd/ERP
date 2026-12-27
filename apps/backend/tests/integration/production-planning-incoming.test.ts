import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningResponse,
  planningRows,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';
import { salesCommand } from '../support/sales-harness.js';

type StoredRow = {
  n: number;
  state: string;
  record: { route: unknown[]; unitId: string; kg: string };
};

void test('Only authoritative unfinished piece demand returns completed orders to new; closed short orders retain their remainder', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      await h.people.person('incoming-piece-operator', 'ACT-OP', h.people.customerId);
      await db.owner.query(
        `UPDATE identity.role_grant g SET authority_scope_id=$1 FROM identity.account a WHERE (g.installation_id,g.account_id)=(a.installation_id,a.account_id) AND a.username='sales.incoming-piece-operator'`,
        [installation],
      );
      await db.owner.query(
        `INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) SELECT installation_id,$1,account_id,'PUNCH' FROM identity.account WHERE username='sales.incoming-piece-operator'`,
        [installation],
      );
      const operator = await h.app.identity.context(
        h.people.tokens.get('incoming-piece-operator')!,
        'ACT-OP',
        h.people.customerId,
      );
      const account = await db.owner.query<{ account_id: string }>(
        'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
        [installation, 'sales.incoming-piece-operator'],
      );
      assert.ok(account.rows[0]);
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'PUNCH',
            operatorAccountId: account.rows[0].account_id,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const seller = await h.app.identity.context(
        h.people.tokens.get('first')!,
        'ACT-SALES',
        h.people.customerId,
      );
      const client = h.client();
      await client.login();
      const queue = async () =>
        planningRows(
          (
            await planningResponse(
              await client.call('/production/v1/demand/query', {}, h.people.customerId),
            )
          ).items,
        );
      async function completedPieces(actual?: string) {
        const itemId = randomUUID(),
          orderId = randomUUID(),
          op = randomUUID(),
          allocation = randomUUID();
        const sale = salesCommand(h.people.customerId, {
          command: 'ApproveMakeDemand',
          payload: {
            customerId: h.people.customerId,
            assessmentId: randomUUID(),
            items: [
              {
                id: itemId,
                type: 'SHEET',
                requestedPieces: '12',
                dimensionsMm: { thickness: '1', width: '500', length: '1000' },
                description: 'Measured remaining demand fixture',
                allowPartialShipment: true,
              },
            ],
            candidates: [],
          },
        });
        completed(await h.app.command(JSON.stringify(sale), seller), 'accepted');
        const source = await h.legacy('110', 'INCOMING-PIECES-' + randomUUID());
        const run = async (
          command: string,
          id: string,
          payload: Parameters<typeof productionCommand>[2] = {},
        ) => completed(await h.run(productionCommand(command, id, payload)), 'accepted');
        await run('DraftProductionOrder', orderId, {
          salesOrderId: sale.target.id,
          itemId,
          materialBasis: { plannedInputKg: '110', basis: 'Measured input planning fixture' },
        });
        await run('PlanProductionOrder', orderId, { route: [{ id: op, station: 'PUNCH' }] });
        await run('AllocateProductionMaterial', allocation, {
          productionOrderId: orderId,
          unitId: source.unitId,
          kg: '110',
        });
        await run('SetStationInstruction', op, {
          expectedRevision: 0,
          instruction: {
            description: 'Measured terminal count',
            mode: 'TRANSFORM',
            input: { kind: 'ISSUED', unitIds: [source.unitId] },
            maxInputKg: '110',
            output: {
              kind: 'SHEET',
              description: 'Measured sheets',
              ...(actual ? { pieces: actual } : {}),
            },
          },
        });
        await run('ReleaseProductionOrder', orderId);
        await run('IssueAllocatedMaterial', allocation);
        if (actual === '8') {
          completed(
            await h.run(
              productionCommand('BlockStationInstruction', op, {
                revision: 1,
                reasonCode: 'MACHINE_FAILURE',
                reason: 'Measured fixture temporarily blocked',
              }),
              operator,
            ),
            'accepted',
          );
          const state = async () =>
            planningRows(
              (
                await planningResponse(
                  await client.call(
                    '/production/v1/orders/query',
                    { filters: { productionOrderId: orderId } },
                    h.people.customerId,
                  ),
                )
              ).items,
            )[0];
          assert.equal((await state())?.blocked, true);
          const blocked = await db.owner.query<{ event_no: string }>(
            "SELECT event_no::text FROM production.station_event WHERE operation_id=$1 AND kind='BLOCKED' ORDER BY event_no DESC LIMIT 1",
            [op],
          );
          assert.ok(blocked.rows[0]);
          await run('ResolveStationInstruction', op, {
            revision: 1,
            expectedBlockedEventId: blocked.rows[0].event_no,
            reason: 'Fixture ready to proceed',
          });
          assert.equal((await state())?.blocked, false);
        }
        completed(
          await h.run(
            productionCommand('ConfirmStationInstruction', op, {
              revision: 1,
              inputs: [{ unitId: source.unitId, kg: '110' }],
              output: { kg: '110', ...(actual ? { pieces: actual } : {}) },
            }),
            operator,
          ),
          'accepted',
        );
        await run('CompleteProductionOrder', orderId);
        return { salesOrderId: sale.target.id, orderId, itemId, run };
      }
      const short = await completedPieces('8');
      const remainder = (await queue()).find((row) => row.orderId === short.salesOrderId);
      assert.ok(remainder);
      assert.equal(planningRows(remainder.items)[0]?.requestedPieces, '12');
      assert.equal(planningRows(remainder.items)[0]?.remainingRequestedPieces, '4');
      await short.run('CloseProductionOrder', short.orderId);
      assert.equal(
        planningRows((await queue()).find((row) => row.orderId === short.salesOrderId)!.items)[0]
          ?.remainingRequestedPieces,
        '4',
      );
      const detail = await planningResponse(
        await client.call(
          '/production/v1/demand/detail',
          { orderId: short.salesOrderId },
          h.people.customerId,
        ),
      );
      assert.equal(planningRows(detail.items)[0]?.remainingRequestedPieces, '4');
      await short.run('DraftProductionOrder', randomUUID(), {
        salesOrderId: short.salesOrderId,
        itemId: short.itemId,
        materialBasis: { plannedInputKg: '40', basis: 'Remaining four measured pieces' },
      });
      assert.ok(
        !(await queue()).some((row) => row.orderId === short.salesOrderId),
        'Active follow-up duplicated outstanding demand',
      );
      const full = await completedPieces('12');
      assert.ok(
        !(await queue()).some((row) => row.orderId === full.salesOrderId),
        'Fully produced demand appeared new',
      );
      const unknown = await completedPieces();
      assert.ok(
        !(await queue()).some((row) => row.orderId === unknown.salesOrderId),
        'Unknown historical piece output was inferred as remaining',
      );
    } finally {
      await h.close();
    }
  }));

void test('Initial Planning review accepts multiple physical units atomically and rolls all selections back if a later unit fails', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const demand = await h.demand();
      const sources = await Promise.all([
        h.legacy('55', 'INCOMING-MULTI-A-' + randomUUID()),
        h.legacy('55', 'INCOMING-MULTI-B-' + randomUUID()),
      ]);
      const initialMaterials = sources.map((source) => ({
        allocationId: randomUUID(),
        unitId: source.unitId,
        kg: '55',
      }));
      const orderId = randomUUID();
      const input = productionCommand('DraftProductionOrder', orderId, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
        initialOnly: true,
        initialMaterials,
      });
      completed(await h.run(input), 'accepted');
      const allocations = (
        await db.runtime.query<StoredRow>(
          'SELECT state,record FROM production.allocation WHERE order_id=$1',
          [orderId],
        )
      ).rows;
      assert.equal(allocations.length, 2);
      assert.ok(allocations.every((row) => row.state === 'ASSIGNED' && row.record.kg === '55'));
      assert.deepEqual(
        allocations.map((row) => row.record.unitId).sort(),
        sources.map((row) => row.unitId).sort(),
      );
      const second = await h.demand();
      const failedOrder = randomUUID();
      completed(
        await h.run(
          productionCommand('DraftProductionOrder', failedOrder, {
            salesOrderId: second.orderId,
            itemId: second.itemId,
            initialOnly: true,
            initialMaterials: initialMaterials.map((entry, i) => ({
              ...entry,
              allocationId: randomUUID(),
              kg: i ? '56' : '55',
            })),
          }),
        ),
        'rejected',
        'GUARD_INVARIANT',
      );
      assert.equal(
        (
          await db.runtime.query<StoredRow>(
            'SELECT count(*)::int n FROM production.production_order WHERE order_id=$1',
            [failedOrder],
          )
        ).rows[0]?.n,
        0,
      );
      assert.equal(
        (
          await db.runtime.query<StoredRow>(
            'SELECT count(*)::int n FROM production.allocation WHERE order_id=$1',
            [failedOrder],
          )
        ).rows[0]?.n,
        0,
      );
      assert.equal(
        (
          await db.runtime.query<StoredRow>(
            'SELECT count(*)::int n FROM inventory.production_issue',
          )
        ).rows[0]?.n,
        0,
      );
      assert.equal(
        (
          await db.runtime.query<StoredRow>(
            'SELECT count(*)::int n FROM production.operation WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]?.n,
        0,
      );
    } finally {
      await h.close();
    }
  }));

void test('Initial Planning material acceptance is atomic, replayable and does not issue stock or activate operations', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const demand = await h.demand();
      const source = await h.legacy('110', 'INCOMING-' + randomUUID());
      const orderId = randomUUID(),
        allocationId = randomUUID();
      const before = (
        await db.runtime.query<StoredRow>('SELECT count(*)::int n FROM inventory.ledger')
      ).rows[0];
      const input = productionCommand('DraftProductionOrder', orderId, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
        initialOnly: true,
        initialMaterial: { allocationId, unitId: source.unitId, kg: '70' },
      });
      completed(await h.run(input), 'accepted');
      completed(await h.run(input), 'accepted');
      const orders = (
        await db.runtime.query<StoredRow>(
          'SELECT state,record FROM production.production_order WHERE order_id=$1',
          [orderId],
        )
      ).rows;
      assert.equal(orders.length, 1);
      assert.equal(orders[0]?.state, 'DRAFT');
      assert.deepEqual(orders[0]?.record.route, []);
      const allocation = (
        await db.runtime.query<StoredRow>(
          'SELECT state,record FROM production.allocation WHERE allocation_id=$1',
          [allocationId],
        )
      ).rows;
      assert.equal(allocation.length, 1);
      assert.equal(allocation[0]?.state, 'ASSIGNED');
      assert.equal(allocation[0]?.record.unitId, source.unitId);
      assert.equal(allocation[0]?.record.kg, '70');
      assert.equal(
        (
          await db.runtime.query<StoredRow>(
            'SELECT count(*)::int n FROM production.operation WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]?.n,
        0,
      );
      assert.equal(
        (
          await db.runtime.query<StoredRow>(
            'SELECT count(*)::int n FROM inventory.production_issue WHERE unit_id=$1',
            [source.unitId],
          )
        ).rows[0]?.n,
        0,
      );
      assert.deepEqual(
        (await db.runtime.query<StoredRow>('SELECT count(*)::int n FROM inventory.ledger')).rows[0],
        before,
      );
      assert.equal(
        (
          await db.runtime.query<StoredRow>('SELECT state FROM inventory.unit WHERE unit_id=$1', [
            source.unitId,
          ])
        ).rows[0]?.state,
        'AVAILABLE',
      );
      const client = h.client();
      await client.login();
      const incoming = planningRows(
        (
          await planningResponse(
            await client.call('/production/v1/demand/query', {}, h.people.customerId),
          )
        ).items,
      );
      assert.ok(
        !incoming.some((row) => row.orderId === demand.orderId),
        'Processed demand remained new',
      );
      const duplicate = productionCommand('DraftProductionOrder', randomUUID(), input.payload);
      completed(await h.run(duplicate), 'rejected', 'GUARD_CONFLICT');
    } finally {
      await h.close();
    }
  }));

void test('Unavailable or oversized initial material rolls back the complete draft and allocation bundle', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const demand = await h.demand();
      const source = await h.legacy('20', 'INCOMING-LOW-' + randomUUID());
      const orderId = randomUUID(),
        allocationId = randomUUID();
      const input = productionCommand('DraftProductionOrder', orderId, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
        initialOnly: true,
        initialMaterial: { allocationId, unitId: source.unitId, kg: '21' },
      });
      const first = completed(await h.run(input), 'rejected', 'GUARD_INVARIANT');
      const replay = completed(await h.run(input), 'rejected', 'GUARD_INVARIANT');
      assert.equal(replay.replayed, true);
      assert.equal(replay.executionId, first.executionId);
      assert.deepEqual(replay.result, first.result);
      assert.equal(
        (
          await db.runtime.query<StoredRow>(
            'SELECT count(*)::int n FROM production.production_order WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]?.n,
        0,
      );
      assert.equal(
        (
          await db.runtime.query<StoredRow>(
            'SELECT count(*)::int n FROM production.allocation WHERE allocation_id=$1',
            [allocationId],
          )
        ).rows[0]?.n,
        0,
      );
      const client = h.client();
      await client.login();
      const incoming = planningRows(
        (
          await planningResponse(
            await client.call('/production/v1/demand/query', {}, h.people.customerId),
          )
        ).items,
      );
      assert.ok(
        incoming.some((row) => row.orderId === demand.orderId),
        'Rejected bundle consumed legitimate incoming demand',
      );
    } finally {
      await h.close();
    }
  }));
