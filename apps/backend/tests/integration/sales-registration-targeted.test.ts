import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { withDatabase, type DatabaseFixture } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningObject,
  planningRows,
  planningResponse,
} from '../support/production-planning-browser-harness.js';
import { salesCommand } from '../support/sales-harness.js';

const line = (id = randomUUID()) => ({
  id,
  type: 'SHEET',
  description: 'Synthetic registration sheet',
  requestedPieces: '12',
  dimensionsMm: { thickness: '1', width: '500', length: '1000' },
  grade: 'ST37',
  allowPartialShipment: false,
});

void test('Sales material search covers names and partial codes literally and keeps foreign inventory outside scope', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      await sale.login();
      const received = await h.i2(),
        special = await h.legacy('11', 'QA%_LITERAL-' + randomUUID());
      await h.legacy('12', 'QAxxLITERAL-' + randomUUID());
      const foreign = await h.differentlyScopedStock(randomUUID());
      const materials = async (filters: Record<string, string>) =>
        planningRows(
          (
            await planningResponse(
              await sale.call(
                '/sales/v1/materials/query',
                { filters: { sourceKind: 'COIL', ...filters } },
                h.people.customerId,
              ),
            )
          ).items,
        );
      const current = (await materials({ internalCode: received.codes[0]! }))[0]!;
      assert.equal(typeof current.materialName, 'string');
      assert.ok(String(current.materialName).trim());
      assert.ok(
        (await materials({ search: String(current.materialName) })).some(
          (row) => row.unitId === current.unitId,
        ),
      );
      assert.ok(
        (await materials({ search: received.codes[0]!.slice(0, -3).toLowerCase() })).some(
          (row) => row.unitId === current.unitId,
        ),
      );
      assert.deepEqual(
        (await materials({ search: '%' })).map((row) => row.unitId),
        [special.unitId],
      );
      assert.deepEqual(
        (await materials({ search: '_LITERAL' })).map((row) => row.unitId),
        [special.unitId],
      );
      assert.deepEqual(await materials({ search: foreign.code }), []);
      assert.deepEqual(
        await materials({ sourceKind: 'SHEET' }),
        [],
        'An empty authorized category must remain a successful empty result',
      );
    } finally {
      await h.close();
    }
  }));

void test('Final registration revalidates a recommended source and rolls back commercial finalization if it became issued', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      await sale.login();
      const source = await h.legacy('110', 'REG-STALE-' + randomUUID()),
        item = line();
      const init = salesCommand(h.people.customerId, {
        command: 'InitializeSalesRegistration',
        payload: { customerId: h.people.customerId },
      });
      const call = (input: object) => sale.call('/sales/v1/commands', input, h.people.customerId);
      const historicalItem = line();
      const historical = salesCommand(h.people.customerId, {
        command: 'ApproveMakeDemand',
        payload: {
          customerId: h.people.customerId,
          assessmentId: randomUUID(),
          items: [historicalItem],
          candidates: [{ itemId: historicalItem.id, unitId: source.unitId, kind: 'COIL' }],
        },
      });
      const historicalAccepted = await call(historical);
      assert.equal(historicalAccepted.status, 200, JSON.stringify(await historicalAccepted.json()));
      assert.equal((await call(init)).status, 200);
      for (const [index, stage] of ['SUPPLY', 'REVIEW'].entries())
        assert.equal(
          (
            await call({
              ...init,
              command: 'SaveSalesRegistration',
              idempotency_key: randomUUID(),
              payload: {
                expectedRevision: index + 1,
                stage,
                lines: [item],
                recommendations: [{ itemId: item.id, unitIds: [source.unitId] }],
                supplyMethod: 'MAKE',
              },
            })
          ).status,
          200,
        );
      await h.prepare({ source: source.unitId, issue: true });
      const before = await stockFingerprint(db);
      const finalize = {
        ...init,
        command: 'FinalizeSalesRegistration',
        idempotency_key: randomUUID(),
        payload: { expectedRevision: 3, assessmentId: randomUUID() },
      };
      const response = await call(finalize);
      assert.equal(response.status, 422, JSON.stringify(await response.json()));
      const replay = await call(finalize);
      assert.equal(replay.status, 422);
      assert.equal(planningObject(await replay.json()).replayed, true);
      const detail = await planningResponse(
        await sale.call(
          '/sales/v1/orders/detail',
          { orderId: init.target.id },
          h.people.customerId,
        ),
      );
      assert.equal(detail.state, 'DRAFT');
      assert.equal(planningObject(detail.registration).stage, 'REVIEW');
      assert.equal(planningObject(detail.registration).revision, 3);
      assert.equal(planningRows(detail.recommendationMaterials)[0]?.eligible, false);
      assert.equal(planningRows(detail.recommendationMaterials)[0]?.internalCode, source.code);
      const historicalRead = await planningResponse(
        await sale.call(
          '/sales/v1/orders/detail',
          { orderId: historical.target.id },
          h.people.customerId,
        ),
      );
      assert.equal(historicalRead.registration, undefined);
      assert.equal(planningRows(historicalRead.recommendationMaterials)[0]?.eligible, false);
      assert.equal(
        planningRows(historicalRead.recommendationMaterials)[0]?.internalCode,
        source.code,
      );
      assert.equal(
        (
          await db.runtime.query<{ n: number }>(
            'SELECT count(*)::int n FROM sales.fulfillment_assessment WHERE order_id=$1',
            [init.target.id],
          )
        ).rows[0]!.n,
        0,
      );
      assert.deepEqual(await stockFingerprint(db), before);
    } finally {
      await h.close();
    }
  }));

void test('Registration transition guards preserve partial drafts and accepted historical Unicode descriptions above 8192 bytes', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      await sale.login();
      const customer = h.people.customerId,
        description = '🌿'.repeat(2000);
      const legacy = salesCommand(customer, {
        payload: {
          customerId: customer,
          items: [
            {
              id: randomUUID(),
              type: 'SHEET',
              description,
              demandedKg: '11',
              allowPartialShipment: false,
            },
            {
              id: randomUUID(),
              type: 'SHEET',
              description,
              demandedKg: '12',
              allowPartialShipment: false,
            },
          ],
        },
      });
      assert.ok(Buffer.byteLength(JSON.stringify(legacy.payload)) > 8192);
      const legacyResponse = await sale.call('/sales/v1/commands', legacy, customer);
      assert.equal(legacyResponse.status, 200, JSON.stringify(await legacyResponse.json()));
      const legacyRead = await planningResponse(
        await sale.call('/sales/v1/orders/detail', { orderId: legacy.target.id }, customer),
      );
      assert.equal(planningRows(legacyRead.items)[0]?.description, description);
      const init = salesCommand(customer, {
        command: 'InitializeSalesRegistration',
        payload: { customerId: customer },
      });
      const call = (command: string, payload: object = {}) =>
        sale.call(
          '/sales/v1/commands',
          { ...init, command, payload, idempotency_key: randomUUID() },
          customer,
        );
      assert.equal((await sale.call('/sales/v1/commands', init, customer)).status, 200);
      const lines = [
        { ...line(), description },
        { ...line(), description },
      ];
      const save = (stage: string, expectedRevision: number, extra: object = {}) =>
        call('SaveSalesRegistration', {
          stage,
          expectedRevision,
          lines,
          recommendations: [],
          supplyMethod: 'MAKE',
          ...extra,
        });
      assert.equal(
        (await save('REVIEW', 1)).status,
        422,
        'Registration skipped persisted supply stage',
      );
      assert.equal(
        (await save('SPECIFICATIONS', 1, { unknownAuthority: true })).status,
        403,
        'Unknown authority fields must be denied before command admission',
      );
      assert.equal(
        (await call('SubmitSalesOrder')).status,
        422,
        'Legacy submission bypassed incomplete registration',
      );
      assert.equal(
        (
          await call('FinalizeSalesRegistration', {
            expectedRevision: 1,
            assessmentId: randomUUID(),
          })
        ).status,
        422,
      );
      assert.equal((await save('SPECIFICATIONS', 1)).status, 200);
      assert.equal((await save('SUPPLY', 2)).status, 200);
      assert.equal(
        (
          await call('FinalizeSalesRegistration', {
            expectedRevision: 3,
            assessmentId: randomUUID(),
          })
        ).status,
        422,
      );
      assert.equal((await save('REVIEW', 3)).status, 200);
      const result = await call('FinalizeSalesRegistration', {
        expectedRevision: 4,
        assessmentId: randomUUID(),
      });
      assert.equal(result.status, 200, JSON.stringify(await result.json()));
      const persisted = await planningResponse(
        await sale.call('/sales/v1/orders/detail', { orderId: init.target.id }, customer),
      );
      assert.equal(persisted.state, 'CONFIRMED');
      assert.deepEqual(
        planningRows(persisted.items).map((item) => item.description),
        [description, description],
      );
    } finally {
      await h.close();
    }
  }));
async function stockFingerprint(db: DatabaseFixture) {
  return (
    await db.owner.query<{ state: unknown }>(`SELECT jsonb_build_object(
    'balances',(SELECT jsonb_agg(to_jsonb(b) ORDER BY installation_id,authority_scope,unit_id) FROM inventory.balance b),
    'ledger',(SELECT jsonb_agg(to_jsonb(l) ORDER BY installation_id,authority_scope,ledger_id) FROM inventory.ledger l),
    'reservations',(SELECT count(*) FROM inventory.reservation),
    'requests',(SELECT count(*) FROM inventory.reservation_request),
    'allocations',(SELECT count(*) FROM production.allocation),
    'issues',(SELECT count(*) FROM inventory.production_issue),
    'production',(SELECT count(*) FROM production.production_order)) AS state`)
  ).rows[0]!.state;
}

void test('Customer order search uses persistent SO references and newest-first server pagination without duplicates', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      await sale.login();
      const created: { orderId: string; orderNumber: string }[] = [];
      for (let index = 0; index < 12; index++) {
        const init = salesCommand(h.people.customerId, {
          command: 'InitializeSalesRegistration',
          payload: { customerId: h.people.customerId },
        });
        const response = await sale.call('/sales/v1/commands', init, h.people.customerId);
        assert.equal(response.status, 200, JSON.stringify(await response.json()));
        const save = {
          ...init,
          command: 'SaveSalesRegistration',
          idempotency_key: randomUUID(),
          payload: {
            expectedRevision: 1,
            stage: 'SPECIFICATIONS',
            lines: [{ id: randomUUID(), type: 'SHEET', description: 'Newest order ' + index }],
            recommendations: [],
            supplyMethod: 'MAKE',
          },
        };
        const saved = await sale.call('/sales/v1/commands', save, h.people.customerId);
        assert.equal(saved.status, 200, JSON.stringify(await saved.json()));
        const detail = await planningResponse(
          await sale.call(
            '/sales/v1/orders/detail',
            { orderId: init.target.id },
            h.people.customerId,
          ),
        );
        created.push({ orderId: init.target.id, orderNumber: String(detail.orderNumber) });
      }
      // A late-imported historical row has a newer business sequence but an older
      // authoritative creation time. List ordering must follow creation time.
      const historicalId = randomUUID();
      await db.owner.query(
        `INSERT INTO sales.sales_order(installation_id,authority_scope,order_id,customer_id,customer_name,items,binding,state,issuer,subject,created_at)
        SELECT installation_id,authority_scope,$2,customer_id,customer_name,$3::jsonb,'Synthetic historical chronology fixture','DRAFT',issuer,subject,'2000-01-01T00:00:00Z'::timestamptz
        FROM sales.sales_order WHERE order_id=$1`,
        [
          created[0]!.orderId,
          historicalId,
          JSON.stringify([
            {
              id: randomUUID(),
              type: 'SHEET',
              demandedKg: '1',
              description: 'Synthetic historical order',
              allowPartialShipment: false,
            },
          ]),
        ],
      );
      const first = await planningResponse(
        await sale.call('/sales/v1/orders/query', { limit: 10 }, h.people.customerId),
      );
      assert.deepEqual(
        planningRows(first.items).map((row) => row.orderId),
        created
          .slice(2)
          .reverse()
          .map((row) => row.orderId),
      );
      assert.equal(typeof first.nextCursor, 'string');
      const second = await planningResponse(
        await sale.call(
          '/sales/v1/orders/query',
          { limit: 10, cursor: first.nextCursor },
          h.people.customerId,
        ),
      );
      assert.deepEqual(
        planningRows(second.items).map((row) => row.orderId),
        [
          ...created
            .slice(0, 2)
            .reverse()
            .map((row) => row.orderId),
          historicalId,
        ],
      );
      assert.equal(second.nextCursor, undefined);
      assert.equal(
        new Set(
          [...planningRows(first.items), ...planningRows(second.items)].map((row) => row.orderId),
        ).size,
        13,
      );
      const selected = created[4]!;
      const found = await planningResponse(
        await sale.call(
          '/sales/v1/orders/query',
          { filters: { orderNumber: selected.orderNumber } },
          h.people.customerId,
        ),
      );
      assert.deepEqual(
        planningRows(found.items).map((row) => row.orderId),
        [selected.orderId],
      );
      assert.equal(planningRows(found.items)[0]?.orderNumber, selected.orderNumber);
    } finally {
      await h.close();
    }
  }));

void test('Sales registration persists valid partial information and every stage, finalizes the same SO once and hands off without inventory effects', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      await sale.login();
      const source = await h.legacy('110', 'REGISTRATION-' + randomUUID());
      const before = await stockFingerprint(db);
      const initialize = salesCommand(h.people.customerId, {
        command: 'InitializeSalesRegistration',
        payload: { customerId: h.people.customerId },
      });
      const orderId = initialize.target.id;
      const command = async (input: object, expected = 200) => {
        const response = await sale.call('/sales/v1/commands', input, h.people.customerId);
        const result = planningObject(await response.json());
        assert.equal(response.status, expected, JSON.stringify(result));
        return result;
      };
      const request = (name: string, payload: Record<string, unknown>) => ({
        ...initialize,
        command: name,
        idempotency_key: randomUUID(),
        payload,
      });
      const detail = async () =>
        planningResponse(
          await sale.call('/sales/v1/orders/detail', { orderId }, h.people.customerId),
        );
      const initialized = await command(initialize);
      assert.equal(planningObject(await command(initialize)).replayed, true);
      const initial = await detail();
      assert.match(String(initial.orderNumber), /^SO-[0-9]{8,20}$/u);
      assert.equal(initial.state, 'DRAFT');
      assert.equal(planningObject(initial.registration).stage, 'SPECIFICATIONS');
      const first = line(),
        second = line();
      const save = (
        expectedRevision: number,
        stage: string,
        lines: object[],
        recommendations: object[] = [],
        supplyMethod = 'MAKE',
      ) =>
        command(
          request('SaveSalesRegistration', {
            expectedRevision,
            stage,
            lines,
            recommendations,
            supplyMethod,
          }),
        );
      await save(1, 'SPECIFICATIONS', [
        { id: first.id, type: 'SHEET', description: 'Partial specification retained' },
      ]);
      const reconnected = h.client('sales.first');
      await reconnected.login();
      const resumed = await planningResponse(
        await reconnected.call('/sales/v1/orders/detail', { orderId }, h.people.customerId),
      );
      assert.equal(resumed.orderNumber, initial.orderNumber);
      assert.equal(
        planningRows(planningObject(resumed.registration).lines)[0]?.description,
        'Partial specification retained',
      );
      assert.equal(planningObject(resumed.registration).revision, 2);
      await save(2, 'SUPPLY', [first, second], [], 'DELEGATE');
      assert.equal(planningObject((await detail()).registration).stage, 'SUPPLY');
      const recommendations = [
        { itemId: first.id, unitIds: [source.unitId] },
        { itemId: second.id, unitIds: [] },
      ];
      await save(3, 'REVIEW', [first, second], recommendations, 'MAKE');
      const review = await detail();
      assert.equal(planningObject(review.registration).revision, 4);
      assert.equal(planningObject(review.registration).stage, 'REVIEW');
      assert.deepEqual(planningObject(review.registration).recommendations, recommendations);
      assert.deepEqual(await stockFingerprint(db), before);
      const finalize = request('FinalizeSalesRegistration', {
        expectedRevision: 4,
        assessmentId: randomUUID(),
      });
      const accepted = await command(finalize);
      const replay = await command(finalize);
      assert.equal(replay.replayed, true);
      assert.equal(replay.executionId, accepted.executionId);
      const complete = await detail();
      assert.equal(complete.id, orderId);
      assert.equal(complete.orderNumber, initial.orderNumber);
      assert.equal(complete.state, 'CONFIRMED');
      await command(
        request('SaveSalesRegistration', {
          expectedRevision: 4,
          stage: 'SPECIFICATIONS',
          lines: [first],
          recommendations: [],
          supplyMethod: 'MAKE',
        }),
        422,
      );
      assert.equal(planningRows(complete.items).length, 2);
      assert.equal(
        (
          await db.runtime.query<{ n: number }>(
            'SELECT count(*)::int n FROM sales.sales_order WHERE order_id=$1',
            [orderId],
          )
        ).rows[0]!.n,
        1,
      );
      const planner = h.client();
      await planner.login();
      const incoming = await planningResponse(
        await planner.call('/production/v1/demand/detail', { orderId }, h.people.customerId),
      );
      assert.equal(incoming.orderNumber, initial.orderNumber);
      assert.equal(incoming.productionAuthorized, true);
      assert.equal(planningRows(incoming.items).length, 2);
      assert.equal(planningRows(incoming.makeCandidates)[0]?.itemId, first.id);
      assert.deepEqual(await stockFingerprint(db), before);
      assert.ok(initialized.executionId);
    } finally {
      await h.close();
    }
  }));

void test('Sales safely delegates material choice without recommendations and rejects unsafe dimensional STOCK or nonexistent sources', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      await sale.login();
      const before = await stockFingerprint(db);
      const initialize = salesCommand(h.people.customerId, {
        command: 'InitializeSalesRegistration',
        payload: { customerId: h.people.customerId },
      });
      const call = (input: object) => sale.call('/sales/v1/commands', input, h.people.customerId);
      assert.equal((await call(initialize)).status, 200);
      const item = line();
      const save = (
        stage: string,
        expectedRevision: number,
        supplyMethod: string,
        recommendations: object[] = [],
      ) => ({
        ...initialize,
        command: 'SaveSalesRegistration',
        idempotency_key: randomUUID(),
        payload: { expectedRevision, stage, lines: [item], recommendations, supplyMethod },
      });
      assert.equal((await call(save('SUPPLY', 1, 'STOCK'))).status, 422);
      assert.equal(
        (await call(save('SUPPLY', 1, 'MAKE', [{ itemId: item.id, unitIds: [randomUUID()] }])))
          .status,
        422,
      );
      assert.equal((await call(save('SUPPLY', 1, 'DELEGATE'))).status, 200);
      assert.equal((await call(save('REVIEW', 2, 'DELEGATE'))).status, 200);
      const final = {
        ...initialize,
        command: 'FinalizeSalesRegistration',
        idempotency_key: randomUUID(),
        payload: { expectedRevision: 3, assessmentId: randomUUID() },
      };
      const response = await call(final);
      assert.equal(response.status, 200, JSON.stringify(await response.json()));
      const planner = h.client();
      await planner.login();
      const incoming = await planningResponse(
        await planner.call(
          '/production/v1/demand/detail',
          { orderId: initialize.target.id },
          h.people.customerId,
        ),
      );
      assert.equal(
        incoming.productionAuthorized,
        false,
        'Delegating the supply decision must not bypass Sales authorization',
      );
      assert.equal(incoming.state, 'SUBMITTED');
      assert.deepEqual(incoming.makeCandidates ?? [], []);
      const review = planningObject(incoming.review);
      const reviewed = await planner.call(
        '/production/v1/commands',
        {
          ...initialize,
          command: 'ResolveSalesOrderReview',
          idempotency_key: randomUUID(),
          payload: {
            reviewId: review.reviewId,
            decision: 'FEASIBLE',
            reason: 'Synthetic technical review accepted',
          },
        },
        h.people.customerId,
      );
      assert.equal(reviewed.status, 200, JSON.stringify(await reviewed.json()));
      const referredDetail = await planningResponse(
        await sale.call(
          '/sales/v1/orders/detail',
          { orderId: initialize.target.id },
          h.people.customerId,
        ),
      );
      const confirmed = await call({
        ...initialize,
        command: 'ConfirmSalesOrder',
        idempotency_key: randomUUID(),
        payload: { assessmentId: referredDetail.supplyAssessmentId },
      });
      assert.equal(confirmed.status, 200, JSON.stringify(await confirmed.json()));
      const confirmedDetail = await planningResponse(
        await sale.call(
          '/sales/v1/orders/detail',
          { orderId: initialize.target.id },
          h.people.customerId,
        ),
      );
      assert.equal(
        confirmedDetail.supplyMethod,
        'MAKE',
        'Resolved and Sales-confirmed delegation retained an obsolete effective supply method',
      );
      assert.equal(planningObject(confirmedDetail.businessStatus).code, 'WAITING_PLANNING');
      const noRec = {
        ...initialize,
        idempotency_key: randomUUID(),
        target: { kind: 'sales-order', id: randomUUID() },
      };
      assert.equal((await call(noRec)).status, 200);
      for (const [index, stage] of ['SUPPLY', 'REVIEW'].entries()) {
        assert.equal(
          (
            await call({
              ...noRec,
              command: 'SaveSalesRegistration',
              idempotency_key: randomUUID(),
              payload: {
                expectedRevision: index + 1,
                stage,
                lines: [line()],
                recommendations: [],
                supplyMethod: 'MAKE',
              },
            })
          ).status,
          200,
        );
      }
      assert.equal(
        (
          await call({
            ...noRec,
            command: 'FinalizeSalesRegistration',
            idempotency_key: randomUUID(),
            payload: { expectedRevision: 3, assessmentId: randomUUID() },
          })
        ).status,
        200,
      );
      const independent = await planningResponse(
        await planner.call(
          '/production/v1/demand/detail',
          { orderId: noRec.target.id },
          h.people.customerId,
        ),
      );
      assert.equal(independent.productionAuthorized, true);
      assert.deepEqual(independent.makeCandidates ?? [], []);
      assert.deepEqual(await stockFingerprint(db), before);
    } finally {
      await h.close();
    }
  }));

void test('Sales draft revisions serialize concurrent saves, enforce staff roles and discard only empty registration', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first'),
        foreign = h.client('sales.foreign'),
        planner = h.client();
      await sale.login();
      await foreign.login();
      await planner.login();
      const initialize = salesCommand(h.people.customerId, {
        command: 'InitializeSalesRegistration',
        payload: { customerId: h.people.customerId },
      });
      const call = (input: object) => sale.call('/sales/v1/commands', input, h.people.customerId);
      assert.equal((await call(initialize)).status, 200);
      const save = (description: string) => ({
        ...initialize,
        command: 'SaveSalesRegistration',
        idempotency_key: randomUUID(),
        payload: {
          expectedRevision: 1,
          stage: 'SPECIFICATIONS',
          lines: [{ id: randomUUID(), type: 'SHEET', description }],
          recommendations: [],
          supplyMethod: 'MAKE',
        },
      });
      const results = await Promise.all([
        call(save('First concurrent edit')),
        call(save('Second concurrent edit')),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 422]);
      const discard = {
        ...initialize,
        command: 'DiscardSalesRegistration',
        idempotency_key: randomUUID(),
        payload: { expectedRevision: 2 },
      };
      assert.equal(
        (await call(discard)).status,
        422,
        'Nonempty registration was silently discarded',
      );
      assert.equal(
        (
          await foreign.call(
            '/sales/v1/orders/detail',
            { orderId: initialize.target.id },
            h.people.customerId,
          )
        ).status,
        200,
        'Organizational Sales staff must retain authorized access across customers',
      );
      assert.equal(
        (
          await planner.call(
            '/sales/v1/commands',
            save('Planning is not Sales'),
            h.people.customerId,
          )
        ).status,
        403,
      );
      const empty = {
        ...initialize,
        idempotency_key: randomUUID(),
        target: { kind: 'sales-order', id: randomUUID() },
      };
      assert.equal((await call(empty)).status, 200);
      assert.equal(
        (
          await call({
            ...empty,
            command: 'DiscardSalesRegistration',
            idempotency_key: randomUUID(),
            payload: { expectedRevision: 1 },
          })
        ).status,
        200,
      );
      const list = await planningResponse(
        await sale.call('/sales/v1/orders/query', {}, h.people.customerId),
      );
      assert.ok(planningRows(list.items).some((row) => row.orderId === initialize.target.id));
      assert.ok(!planningRows(list.items).some((row) => row.orderId === empty.target.id));
      assert.equal(
        (
          await db.runtime.query<{ n: number }>(
            'SELECT count(*)::int n FROM production.production_order',
          )
        ).rows[0]!.n,
        0,
      );
    } finally {
      await h.close();
    }
  }));
