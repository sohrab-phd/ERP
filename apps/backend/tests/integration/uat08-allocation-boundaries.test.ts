import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { productionApp, productionCommand, productionCounts } from '../support/production-harness.js';
import { completed, installation, receiptCommand, receiptHarness } from '../support/receipt-harness.js';
import { reservationCommand } from '../support/reservation-harness.js';
import { IdentityService } from '../../src/modules/identity/index.js';
import { PostgresIdentityStore } from '../../src/infrastructure/postgresql/identity-store.js';

void test('allocation denies operators, releases unissued states and never consumes stock on plan, assignment or issue', async () =>
  withDatabase(async (db) => {
    const h = await productionApp(db);
    try {
      const f = await h.prepare({ issue: false });
      const initial = await productionCounts(db);
      const before = (await db.owner.query('SELECT allocation_id,state,record FROM production.allocation ORDER BY allocation_id')).rows;
      const unitBefore = (await db.owner.query('SELECT * FROM inventory.unit WHERE unit_id=$1', [f.source])).rows;
      const balanceBefore = (await db.owner.query('SELECT * FROM inventory.balance WHERE unit_id=$1', [f.source])).rows;
      for (const command of [
        productionCommand('PlanMaterialAllocation', randomUUID(), { productionOrderId: f.orderId, kg: '1' }),
        productionCommand('AllocateProductionMaterial', randomUUID(), { productionOrderId: f.orderId, unitId: f.source, kg: '1' }),
        productionCommand('AssignMaterialAllocation', f.allocationId, { unitId: f.source }),
        productionCommand('IssueAllocatedMaterial', f.allocationId),
        productionCommand('ReleaseMaterialAllocation', f.allocationId),
      ]) assert.equal((await h.run(command, h.operator)).status, 'admission-denied', command.command);
      assert.deepEqual((await db.owner.query('SELECT allocation_id,state,record FROM production.allocation ORDER BY allocation_id')).rows, before);
      assert.deepEqual((await db.owner.query('SELECT * FROM inventory.unit WHERE unit_id=$1', [f.source])).rows, unitBefore);
      assert.deepEqual((await db.owner.query('SELECT * FROM inventory.balance WHERE unit_id=$1', [f.source])).rows, balanceBefore);
      assert.equal((await productionCounts(db)).ledger, initial.ledger);
      assert.equal((await productionCounts(db)).facts, initial.facts);
      const planned = randomUUID();
      completed(await h.run(productionCommand('PlanMaterialAllocation', planned, { productionOrderId: f.orderId, kg: '40' })), 'accepted');
      completed(await h.run(productionCommand('ReleaseMaterialAllocation', planned)), 'accepted');
      completed(await h.run(productionCommand('AssignMaterialAllocation', planned, { unitId: f.source })), 'rejected', 'GUARD_STATE');
      const partial = randomUUID();
      completed(await h.run(productionCommand('PlanMaterialAllocation', partial, { productionOrderId: f.orderId, kg: '40' })), 'accepted');
      completed(await h.run(productionCommand('AssignMaterialAllocation', partial, { unitId: f.source })), 'accepted');
      completed(await h.run(productionCommand('ReleaseMaterialAllocation', partial)), 'accepted');
      const assigned = randomUUID();
      completed(await h.run(productionCommand('PlanMaterialAllocation', assigned, { productionOrderId: f.orderId, kg: '110' })), 'accepted');
      completed(await h.run(productionCommand('AssignMaterialAllocation', assigned, { unitId: f.source })), 'accepted');
      completed(await h.run(productionCommand('ReleaseMaterialAllocation', assigned)), 'accepted');
      assert.deepEqual((await db.owner.query('SELECT state FROM production.allocation WHERE allocation_id=ANY($1::uuid[]) ORDER BY state', [[planned, assigned]])).rows, [{ state: 'RELEASED' }, { state: 'RELEASED' }]);
      assert.equal((await productionCounts(db)).ledger, initial.ledger);
      assert.deepEqual((await db.owner.query('SELECT * FROM inventory.balance WHERE unit_id=$1', [f.source])).rows, balanceBefore);
      completed(await h.run(f.issue), 'accepted');
      assert.equal((await productionCounts(db)).ledger, initial.ledger);
      assert.deepEqual((await db.owner.query('SELECT * FROM inventory.balance WHERE unit_id=$1', [f.source])).rows, balanceBefore);
      completed(await h.run(productionCommand('ReleaseMaterialAllocation', f.allocationId)), 'rejected', 'GUARD_STATE');
      assert.equal((await productionCounts(db)).ledger, initial.ledger);
    } finally { await h.app.stop(); }
  }));

void test('foreign installation material cannot be assigned or reserved by local staff', async () =>
  withDatabase(async (db) => {
    const h = await productionApp(db);
    try {
      const factory = randomUUID(), account = randomUUID(), username = `uat08-${randomUUID()}`;
      await db.owner.query("INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) SELECT $1,$2,$3,$4,password_hash FROM identity.account WHERE installation_id=$5 AND username='receipt.act-wh'", [factory, account, randomUUID(), username, installation]);
      await db.owner.query("INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-WH','')", [factory, account]);
      const identity = new IdentityService(new PostgresIdentityStore(db.runtime), db.transactions, factory, factory);
      const token = (await identity.login(username, 'synthetic receipt individual password')).token;
      const receipt = completed(await receiptHarness(db, identity).run(receiptCommand(), await identity.context(token, 'ACT-WH')), 'accepted');
      const foreign = String((receipt.result.data as { unitId: string }).unitId);
      const f = await h.prepare({ issue: false });
      const local = await h.stock();
      const order = await h.order([local]);
      const id = randomUUID();
      completed(await h.run(productionCommand('PlanMaterialAllocation', id, { productionOrderId: f.orderId, kg: '1' })), 'accepted');
      const ledger = (await productionCounts(db)).ledger;
      const foreignUnit = (await db.owner.query('SELECT * FROM inventory.unit WHERE unit_id=$1', [foreign])).rows;
      const foreignBalance = (await db.owner.query('SELECT * FROM inventory.balance WHERE unit_id=$1', [foreign])).rows;
      assert.equal(foreignUnit.length, 1);
      assert.equal(foreignBalance.length, 1);
      const requests = (await db.owner.query('SELECT count(*)::int AS n FROM inventory.reservation_request')).rows[0]?.n;
      const assignment = await h.run(productionCommand('AssignMaterialAllocation', id, { unitId: foreign }));
      completed(assignment, 'rejected', 'GUARD_ACTOR');
      const reservation = await h.salesRun(reservationCommand(order.orderId, order.itemId, foreign, '1'));
      completed(reservation, 'rejected', 'GUARD_INVARIANT');
      assert.equal((await productionCounts(db)).ledger, ledger);
      assert.equal((await db.owner.query('SELECT state FROM production.allocation WHERE allocation_id=$1', [id])).rows[0]?.state, 'PLANNED');
      assert.deepEqual((await db.owner.query('SELECT * FROM inventory.unit WHERE unit_id=$1', [foreign])).rows, foreignUnit);
      assert.deepEqual((await db.owner.query('SELECT * FROM inventory.balance WHERE unit_id=$1', [foreign])).rows, foreignBalance);
      assert.equal((await db.owner.query('SELECT count(*)::int AS n FROM inventory.reservation_request')).rows[0]?.n, requests);
    } finally { await h.app.stop(); }
  }));
