import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { JsonObject, TransactionContext } from '@navard/shared-kernel';
import { PostgresProductionExecutionReadStore } from '../../src/infrastructure/postgresql/production-execution-read-store.js';
import {
  PostgresTransactions,
  transactionClient,
} from '../../src/infrastructure/postgresql/transaction.js';
import { withDatabase } from '../support/database-fixture.js';
import { readBarrier } from '../support/inventory-discovery-harness.js';
import { mesAccounts, mesBrowserHarness, mesStations } from '../support/mes-browser-harness.js';
import { planningResponse, planningRows } from '../support/production-planning-browser-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('aggregate MES work rechecks every projected station after its PostgreSQL snapshot releases', async (t) =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    const barrier = readBarrier();
    let pending: Promise<Response> | undefined;
    try {
      const [punch, guillotine] = await Promise.all(
        mesStations.slice(0, 2).map(async (station) => {
          const seeded = await h.released([station], 'MES-REVOKE-' + station);
          return seeded.operations[0]!;
        }),
      );
      assert.ok(punch && guillotine);
      const [earlier, later] = [punch, guillotine].sort((left, right) =>
        left.id === right.id ? 0 : left.id < right.id ? -1 : 1,
      );
      assert.ok(earlier && later);
      const operator = h.client('sales.' + mesAccounts[0]);
      const self = await operator.login();
      await db.owner.query(
        `INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key)
         VALUES ($1,$1,$2,$3)`,
        [installation, self.accountId, guillotine.station],
      );
      const queue = () =>
        operator.call('/production-execution/v1/work/query', {}, undefined, {
          'x-erp-execution-role': 'ACT-OP',
        });
      assert.deepEqual(
        planningRows((await planningResponse(await queue())).items).map((row) => row.operationId),
        [earlier.id, later.id],
      );

      // Pause after the actual RR snapshot releases, before current station
      // authorization. The two observations exercise the real projector and SQL.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const work = PostgresProductionExecutionReadStore.prototype.workForPrincipal;
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const begin = PostgresTransactions.prototype.begin;
      let observed: TransactionContext | undefined;
      let armed = true;
      t.mock.method(
        PostgresProductionExecutionReadStore.prototype,
        'workForPrincipal',
        async function (
          this: PostgresProductionExecutionReadStore,
          ...args: Parameters<typeof work>
        ) {
          const rows = await work.apply(this, args);
          if (armed) {
            assert.deepEqual(
              rows.map((row) => row.operationId),
              [earlier.id, later.id],
            );
            observed = args[0];
          }
          return rows;
        },
      );
      t.mock.method(
        PostgresTransactions.prototype,
        'begin',
        async function (this: PostgresTransactions, ...args: Parameters<typeof begin>) {
          const tx = await begin.apply(this, args);
          if (args[0] !== 'read-snapshot') return tx;
          return {
            ...tx,
            async release(discard?: boolean) {
              await tx.release(discard);
              if (armed && tx.context === observed) {
                armed = false;
                assert.throws(() => transactionClient(tx.context));
                await barrier.enter();
              }
            },
          };
        },
      );
      pending = queue();
      await barrier.ready;
      const revoked = await db.owner.query(
        `DELETE FROM identity.operator_station_grant
         WHERE installation_id=$1 AND authority_scope_id=$1 AND account_id=$2 AND station_key=$3`,
        [installation, self.accountId, earlier.station],
      );
      assert.equal(revoked.rowCount, 1);
      barrier.release();
      const response = await pending;
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: 'forbidden' });
      assert.deepEqual(
        planningRows((await planningResponse(await queue())).items).map((row) => row.operationId),
        [later.id],
      );
    } finally {
      barrier.release();
      await pending?.catch(() => undefined);
      t.mock.restoreAll();
      await h.close();
    }
  }));

void test('manager can reconcile a mixed historical route without inventing an archived station result', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const demand = await h.makeOrder([], { mode: 'MAKE', type: 'SHEET', kg: '110' });
      const source = await h.legacy('110', 'MES-ARCHIVE-110');
      const customer = h.people.customerId;
      const order = randomUUID();
      const allocation = randomUUID();
      const archived = { id: randomUUID(), station: 'PUNCH' };
      const current = { id: randomUUID(), station: 'GUILLOTINE_1M' };
      const run = async (name: string, target: string, payload: JsonObject = {}) =>
        completed(await h.run(h.productionCommand(name, target, payload)), 'accepted');
      await run('DraftProductionOrder', order, {
        salesOrderId: demand.orderId,
        itemId: demand.itemId,
      });
      await run('PlanProductionOrder', order, { route: [archived, current] });
      await run('SetStationInstruction', current.id, {
        expectedRevision: 0,
        instruction: {
          description: 'برش ورق مطابق دستور نمونه',
          mode: 'TRANSFORM',
          input: { kind: 'ISSUED', unitIds: [source.unitId] },
          maxInputKg: '110',
          output: { kind: 'SHEET', description: 'ورق طبق تأیید مسئول تولید' },
        },
      });
      await run('AllocateProductionMaterial', allocation, {
        productionOrderId: order,
        unitId: source.unitId,
        kg: '110',
      });
      // Seed the prior implementation's already-committed release and in-place
      // operation history using the guarded test database and normal SQL transitions.
      // New MES writes below may only append evidence on the unfinished operation.
      await db.owner.query(
        `INSERT INTO sales.make_reference(installation_id,authority_scope,production_order_id,order_id,customer_id,item_id,issuer,subject)
         VALUES ($1,$1,$2,$3,$4,$5,$6,$7)`,
        [
          installation,
          order,
          demand.orderId,
          customer,
          demand.itemId,
          h.planner.principal.issuer,
          h.planner.principal.subject,
        ],
      );
      await db.owner.query(
        "UPDATE sales.sales_order SET state='IN_PRODUCTION' WHERE installation_id=$1 AND authority_scope=$1 AND customer_id=$2 AND order_id=$3",
        [installation, customer, demand.orderId],
      );
      const update = (table: 'production_order' | 'operation', id: string, state: string) =>
        db.owner.query(
          `UPDATE production.${table} SET state=$4,record=jsonb_set(record,'{state}',to_jsonb($4::text))
           WHERE installation_id=$1 AND authority_scope=$1 AND customer_id=$2
           AND ${table === 'operation' ? 'operation_id' : 'order_id'}=$3`,
          [installation, customer, id, state],
        );
      await update('production_order', order, 'RELEASED');
      await run('IssueAllocatedMaterial', allocation);
      await update('production_order', order, 'IN_PROGRESS');
      await update('operation', archived.id, 'IN_PROGRESS');
      await update('operation', archived.id, 'COMPLETED');

      const operator = h.client('sales.' + mesAccounts[1]);
      await operator.login();
      const confirmed = await operator.call(
        '/production-execution/v1/commands',
        h.productionCommand('ConfirmStationInstruction', current.id, {
          revision: 1,
          inputs: [{ unitId: source.unitId, kg: '110' }],
          output: { kg: '110' },
        }),
        customer,
        { 'x-erp-execution-role': 'ACT-OP' },
      );
      assert.equal(confirmed.status, 200, await confirmed.text());
      await run('CompleteProductionOrder', order);
      await run('CloseProductionOrder', order);
      const result = await db.runtime.query<{ state: string }>(
        'SELECT state FROM production.production_order WHERE installation_id=$1 AND order_id=$2',
        [installation, order],
      );
      assert.deepEqual(result.rows, [{ state: 'CLOSED' }]);
      const history = await db.runtime.query<{ operation_id: string; kind: string }>(
        'SELECT operation_id,kind FROM production.station_event WHERE installation_id=$1 AND order_id=$2',
        [installation, order],
      );
      assert.deepEqual(history.rows, [{ operation_id: current.id, kind: 'RESULT' }]);
    } finally {
      await h.close();
    }
  }));
