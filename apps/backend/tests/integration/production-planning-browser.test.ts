import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import {
  productionPlanningHarness,
  planningObject,
  planningRows,
  planningResponse,
} from '../support/production-planning-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { follow, salesCommand } from '../support/sales-harness.js';

void test('Planning incoming work queue uses the live exact customer grant intersection', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client();
      await client.login();
      const local = await h.demand();
      const foreign = await h.demand(true);
      const reads = (input: object = {}) => client.call('/production/v1/demand/query', input);
      const ids = (response: Response) =>
        planningResponse(response).then((page) =>
          planningRows(page.items).map((row) => row.orderId),
        );
      assert.deepEqual(await ids(await reads()), [local.orderId]);
      assert.deepEqual(await ids(await reads({ filters: { orderId: foreign.orderId } })), []);
      assert.equal(
        (
          await client.call(
            '/production/v1/demand/detail',
            { orderId: foreign.orderId },
            h.people.otherCustomerId,
          )
        ).status,
        403,
      );
      await db.owner.query(
        `INSERT INTO identity.role_grant (installation_id,account_id,authority_scope_id,actor_role,customer_scope)
        SELECT installation_id,account_id,installation_id,'ACT-PLAN',$1 FROM identity.account WHERE username='sales.plan'`,
        [h.people.otherCustomerId],
      );
      const both = await planningResponse(await reads());
      assert.deepEqual(
        planningRows(both.items).map((row) => [row.orderId, row.customerId]),
        [
          [local.orderId, h.people.customerId],
          [foreign.orderId, h.people.otherCustomerId],
        ].sort((a, b) => a[0]!.localeCompare(b[0]!)),
      );
      assert.deepEqual(
        await ids(await client.call('/production/v1/demand/query', {}, h.people.customerId)),
        [local.orderId],
      );
      assert.equal(
        (await client.call('/production/v1/demand/detail', { orderId: foreign.orderId })).status,
        403,
      );
      await db.owner.query(
        `DELETE FROM identity.role_grant g USING identity.account a
        WHERE g.installation_id=a.installation_id AND g.account_id=a.account_id AND a.username='sales.plan'
        AND g.actor_role='ACT-PLAN' AND g.customer_scope=$1`,
        [h.people.otherCustomerId],
      );
      assert.deepEqual(await ids(await reads()), [local.orderId]);
    } finally {
      await h.close();
    }
  }));

void test('Sales can identify authorized physical coils by code and exact received specifications before creating demand', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      const plan = h.client();
      await sale.login();
      await plan.login();
      const customerId = h.people.customerId;
      const legacy = await h.legacy('500', 'LEGACY-500-' + randomUUID());
      const accepted = await h.i2();
      const internalCode = accepted.codes[0]!;
      const unitId = accepted.origins[0]!.unit_id;
      const foreign = await h.differentlyScopedStock(randomUUID());
      const lookup = (filters: Record<string, unknown>, scope = customerId) =>
        sale.call(
          '/sales/v1/materials/query',
          { filters: { sourceKind: 'COIL', ...filters } },
          scope,
        );
      const query = async (filters: Record<string, unknown>) =>
        planningRows((await planningResponse(await lookup(filters))).items);
      const available = await query({ internalCode, widthM: '1.200', thicknessMm: '0.350' });
      assert.equal(available.length, 1);
      const { locationId, ...source } = available[0]!;
      assert.equal(typeof locationId, 'string');
      assert.deepEqual(source, {
        unitId,
        internalCode,
        productCode: 'محصول مستقل ۱۲',
        kind: 'COIL',
        materialName: 'COIL',
        state: 'AVAILABLE',
        availableKg: '2000',
        onHandKg: '2000',
        reservedKg: '0',
        widthM: '1.2',
        thicknessMm: '0.35',
      });
      assert.deepEqual(await query({ internalCode, widthM: '1.3' }), []);
      assert.deepEqual(await query({ internalCode: internalCode.toLowerCase() }), []);
      assert.deepEqual(await query({ internalCode: foreign.code }), []);
      const old = (await query({ internalCode: legacy.code }))[0]!;
      assert.equal(old.unitId, legacy.unitId);
      assert.equal(old.availableKg, '500');
      assert.equal(old.widthM, undefined);
      assert.equal((await lookup({ widthM: '1e3' })).status, 400);
      assert.equal((await lookup({ internalCode }, h.people.otherCustomerId)).status, 403);
      assert.equal(
        (
          await plan.call(
            '/sales/v1/materials/query',
            { filters: { sourceKind: 'COIL' } },
            customerId,
          )
        ).status,
        403,
      );
    } finally {
      await h.close();
    }
  }));

void test('Sales commercial decline and customer-scoped Planning review preserve unconfirmed demand', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      const plan = h.client();
      const foreign = h.client('sales.plan-foreign');
      await sale.login();
      await plan.login();
      await foreign.login();
      const customer = h.people.customerId;
      const draft = salesCommand(customer);
      const orderId = draft.target.id;
      const sales = (suffix: string, body: unknown) =>
        sale.call('/sales/v1/' + suffix, body, customer);
      const planning = (suffix: string, body: unknown) =>
        plan.call('/production/v1/' + suffix, body, customer);
      const body = async (response: Response, expected = 200) => {
        const result = planningObject(await response.json());
        assert.equal(response.status, expected, JSON.stringify(result));
        return result;
      };
      await body(await sales('commands', draft));
      await body(await sales('commands', follow(draft, 'SubmitSalesOrder')));
      const assessment = {
        ...follow(draft, 'DraftFulfillmentAssessment', { orderId }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      await body(await sales('commands', assessment));
      await body(await sales('commands', follow(assessment, 'RecordFulfillmentMake')));
      const confirm = () =>
        follow(draft, 'ConfirmSalesOrder', { assessmentId: assessment.target.id });
      const tender = follow(draft, 'ReferSalesOrder', {
        category: 'CAPACITY',
        reason: 'بررسی ظرفیت برش',
      });
      await body(
        await sales(
          'commands',
          follow(draft, 'ReferSalesOrder', { category: 'COMMERCIAL', reason: 'x' }),
        ),
        422,
      );
      await body(
        await sales('commands', follow(draft, 'DeclineSalesOrder', { reason: '   ' })),
        422,
      );
      const referred = await body(await sales('commands', tender));
      assert.equal((await body(await sales('commands', tender))).replayed, true);
      const reviewId = planningObject(planningObject(referred.result).data).reviewId;
      assert.equal(typeof reviewId, 'string');
      const address = { orderId, reviewId };
      const queue = async () =>
        planningRows((await planningResponse(await planning('sales-reviews/query', {}))).items);
      assert.equal((await queue())[0]?.reviewId, reviewId);
      const detail = await planningResponse(await planning('sales-reviews/detail', address));
      assert.deepEqual(detail.items, draft.payload.items);
      assert.equal(detail.state, 'SUBMITTED');
      await body(
        await foreign.call(
          '/production/v1/sales-reviews/detail',
          address,
          h.people.otherCustomerId,
        ),
        404,
      );
      await body(await sales('commands', confirm()), 422);
      const resolve = follow(draft, 'ResolveSalesOrderReview', {
        reviewId: reviewId as string,
        decision: 'NOT_FEASIBLE',
        reason: 'ظرفیت در زمان مورد نیاز موجود نیست',
      });
      await body(await sales('commands', resolve), 400);
      await body(
        await foreign.call('/production/v1/commands', resolve, h.people.otherCustomerId),
        403,
      );
      const resolution = await body(await planning('commands', resolve));
      assert.equal(planningObject(resolution.result).outcome, 'accepted');
      assert.equal((await body(await planning('commands', resolve))).replayed, true);
      assert.deepEqual(await queue(), []);
      const returned = await planningResponse(await sales('orders/detail', { orderId }));
      assert.equal(returned.state, 'SUBMITTED');
      assert.equal(
        planningObject(planningObject(returned.review).resolution).decision,
        'NOT_FEASIBLE',
      );
      const decline = follow(draft, 'DeclineSalesOrder', {
        reason: 'شرایط تجاری مورد توافق قرار نگرفت',
      });
      const declined = await body(await sales('commands', decline));
      assert.equal(planningObject(declined.result).outcome, 'accepted');
      assert.equal((await body(await sales('commands', decline))).replayed, true);
      const declinedDetail = await planningResponse(await sales('orders/detail', { orderId }));
      assert.equal(declinedDetail.state, 'DECLINED');
      assert.equal(planningObject(declinedDetail.decline).reason, decline.payload.reason);
      assert.equal(planningObject(declinedDetail.review).reviewId, reviewId);
      await body(await sales('commands', confirm()), 422);
      const approved = await h.demand();
      await body(
        await sales('commands', {
          ...decline,
          target: { kind: 'sales-order', id: approved.orderId },
          idempotency_key: randomUUID(),
        }),
        422,
      );
    } finally {
      await h.close();
    }
  }));

void test('dimensional Sales preserves piece demand until Planning records its basis and atomically attaches available material', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      const plan = h.client();
      const foreign = h.client('sales.plan-foreign');
      await sale.login();
      await plan.login();
      await foreign.login();
      const customerId = h.people.customerId;
      const source = await h.legacy('500', 'SCENARIO-1-COIL-' + randomUUID());
      const item = {
        id: randomUUID(),
        type: 'SHEET',
        requestedPieces: '24',
        dimensionsMm: { width: '1250', length: '2400', thickness: '1.25' },
        description: 'ورق فولادی\nلبه‌ها سالم',
        grade: 'ST37',
        deliveryInstructions: 'تحویل در دو بسته',
        allowPartialShipment: true,
      };
      const assessmentId = randomUUID();
      const candidate = { itemId: item.id, unitId: source.unitId, kind: 'COIL' };
      const approve = salesCommand(customerId, {
        command: 'ApproveMakeDemand',
        payload: { customerId, assessmentId, items: [item], candidates: [candidate] },
      });
      const call = (kind: string, data: unknown) =>
        sale.call('/sales/v1/' + kind, data, customerId);
      const planning = (kind: string, data: unknown) =>
        plan.call('/production/v1/' + kind, data, customerId);
      const body = async (response: Response, status = 200) => {
        const result = planningObject(await response.json());
        assert.equal(response.status, status, JSON.stringify(result));
        return result;
      };
      const effects = async () =>
        (
          await db.runtime.query<{
            ledger: string;
            reserves: string;
            issued: string;
            allocations: string;
            orders: string;
          }>(`SELECT
          (SELECT count(*) FROM inventory.ledger) AS ledger,
          (SELECT count(*) FROM inventory.reservation) AS reserves,
          (SELECT count(*) FROM inventory.production_issue) AS issued,
          (SELECT count(*) FROM production.allocation) AS allocations,
          (SELECT count(*) FROM production.production_order) AS orders`)
        ).rows[0];
      const previous = await effects();
      const impossible = {
        ...approve,
        target: { ...approve.target, id: randomUUID() },
        idempotency_key: randomUUID(),
        payload: { ...approve.payload, candidates: [{ ...candidate, unitId: randomUUID() }] },
      };
      await body(await call('commands', impossible), 422);
      assert.equal((await body(await call('commands', impossible), 422)).replayed, true);
      assert.equal(
        (
          await db.runtime.query('SELECT 1 FROM sales.sales_order WHERE order_id=$1', [
            impossible.target.id,
          ])
        ).rowCount,
        0,
      );
      assert.equal(
        (
          await db.runtime.query(
            'SELECT 1 FROM sales.fulfillment_assessment WHERE assessment_id=$1',
            [assessmentId],
          )
        ).rowCount,
        0,
      );
      const first = await body(await call('commands', approve));
      const replay = await body(await call('commands', approve));
      assert.equal(replay.replayed, true);
      assert.equal(first.executionId, replay.executionId);
      assert.deepEqual(first.result, replay.result);
      const orderId = approve.target.id;
      const detail = await planningResponse(await call('orders/detail', { orderId }));
      assert.equal(detail.state, 'CONFIRMED');
      assert.deepEqual(detail.items, [item]);
      const demand = await planningResponse(await planning('demand/detail', { orderId }));
      assert.equal(demand.assessmentId, assessmentId);
      assert.equal(demand.supplyMethod, 'MAKE');
      assert.equal(demand.massStatus, 'REQUIRES_TECHNICAL_ASSESSMENT');
      assert.deepEqual(demand.items, [item]);
      const observed = planningRows(demand.makeCandidates)[0]!;
      assert.equal(observed.unitId, source.unitId);
      assert.equal(observed.availableKg, '500');
      assert.equal(observed.eligible, true);
      assert.ok(Number.isFinite(Date.parse(demand.assessmentObservedAt as string)));
      assert.equal(
        (await foreign.call('/production/v1/demand/detail', { orderId }, h.people.otherCustomerId))
          .status,
        404,
      );
      await body(
        await planning(
          'commands',
          productionCommand('DraftProductionOrder', randomUUID(), {
            salesOrderId: orderId,
            itemId: item.id,
          }),
        ),
        422,
      );
      assert.deepEqual(await effects(), previous);
      const tentativeOrderId = randomUUID();
      const materialBasis = { plannedInputKg: '110', basis: 'وزن برنامه از برگه ساخت آزمایشی برش' };
      const productionDraft = (basis: typeof materialBasis, targetId = tentativeOrderId) =>
        productionCommand('DraftProductionOrder', targetId, {
          salesOrderId: orderId,
          itemId: item.id,
          materialBasis: basis,
          initialOnly: true,
        });
      const planCommand = async (command: ReturnType<typeof productionCommand>, status = 200) =>
        body(await planning('commands', command), status);
      await planCommand(productionDraft({ ...materialBasis, plannedInputKg: '0' }), 422);
      await planCommand(productionDraft({ ...materialBasis, basis: ' ' }), 422);
      const firstDrafts = [
        productionDraft(materialBasis),
        productionDraft(materialBasis, randomUUID()),
      ];
      await db.owner.query(
        `INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope)
         SELECT g.installation_id,g.account_id,g.authority_scope_id,g.actor_role,$1 FROM identity.role_grant g
         JOIN identity.account a USING(installation_id,account_id)
         WHERE a.username='sales.plan-foreign' AND g.actor_role='ACT-PLAN' AND g.customer_scope=$2`,
        [customerId, h.people.otherCustomerId],
      );
      const attempt = (index: number) =>
        (index === 0 ? plan : foreign).call(
          '/production/v1/commands',
          firstDrafts[index]!,
          customerId,
        );
      const attempts = await Promise.all([attempt(0), attempt(1)]);
      assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 422]);
      const picked = attempts.findIndex((response) => response.status === 200);
      const create = firstDrafts[picked]!;
      const productionOrderId = create.target.id;
      const created = await body(attempts[picked]!);
      const declined = await body(attempts[1 - picked]!, 422);
      assert.equal(planningObject(declined.result).family, 'GUARD_CONFLICT');
      assert.equal((await body(await attempt(1 - picked), 422)).replayed, true);
      assert.equal(
        (
          await db.runtime.query(
            'SELECT 1 FROM production.production_order WHERE sales_order_id=$1 AND item_id=$2',
            [orderId, item.id],
          )
        ).rowCount,
        1,
      );
      assert.deepEqual(
        planningObject(planningObject(created.result).data).materialBasis,
        materialBasis,
      );
      assert.equal((await body(await attempt(picked))).replayed, true);
      const scopedOrder = await planningResponse(
        await planning('orders/detail', { productionOrderId }),
      );
      assert.deepEqual(planningObject(scopedOrder.order).materialBasis, materialBasis);
      const competingRoutes = ['GUILLOTINE_3M', 'PUNCH'].map((station) =>
        productionCommand('PlanProductionOrder', productionOrderId, {
          route: [{ id: randomUUID(), station }],
          expectedRouteVersion: 0,
        }),
      );
      const routeResults = await Promise.all(
        competingRoutes.map((input) => planning('commands', input)),
      );
      assert.deepEqual(routeResults.map((response) => response.status).sort(), [200, 422]);
      const winning = routeResults.findIndex((response) => response.status === 200);
      const routeDetail = await planningResponse(
        await planning('orders/detail', { productionOrderId }),
      );
      assert.equal(planningObject(routeDetail.order).routeVersion, 1);
      assert.deepEqual(
        planningObject(routeDetail.order).route,
        competingRoutes[winning]?.payload.route,
      );
      const allocationId = randomUUID();
      const attach = (kg: string) =>
        productionCommand('AllocateProductionMaterial', allocationId, {
          productionOrderId,
          unitId: source.unitId,
          kg,
        });
      const exceeds = attach('501');
      await planCommand(exceeds, 422);
      assert.equal((await planCommand(exceeds, 422)).replayed, true);
      assert.equal(
        (
          await db.runtime.query('SELECT 1 FROM production.allocation WHERE allocation_id=$1', [
            allocationId,
          ])
        ).rowCount,
        0,
      );
      const allocate = attach('110');
      const allocated = await planCommand(allocate);
      assert.equal((await planCommand(allocate)).replayed, true);
      assert.deepEqual(planningObject(planningObject(allocated.result).data), {
        id: allocationId,
        unitId: source.unitId,
        productionOrderId,
        customerId,
        kg: '110',
        state: 'ASSIGNED',
      });
      const assigned = await effects();
      assert.equal(assigned?.ledger, previous?.ledger);
      assert.equal(assigned?.reserves, previous?.reserves);
      assert.equal(assigned?.issued, previous?.issued);
      await planCommand(
        productionCommand('ReleaseProductionOrder', productionOrderId, { expectedRouteVersion: 0 }),
        422,
      );
      for (const row of planningRows(planningObject(routeDetail.order).route))
        await planCommand(
          productionCommand('SetStationInstruction', String(row.id), {
            expectedRevision: 0,
            instruction: {
              description: 'Synthetic manager instruction for allocation regression',
              mode: 'PROCESS',
              input: { kind: 'ISSUED' },
            },
          }),
        );
      await planCommand(
        productionCommand('ReleaseProductionOrder', productionOrderId, { expectedRouteVersion: 1 }),
      );
      const issue = (expectedPhysicalKg: string) =>
        productionCommand('IssueAllocatedMaterial', allocationId, {
          expectedUnitId: source.unitId,
          expectedPhysicalKg,
        });
      const staleIssue = issue('499');
      const rejectedIssue = await planCommand(staleIssue, 422);
      assert.equal(planningObject(rejectedIssue.result).family, 'GUARD_CONFLICT');
      assert.equal((await planCommand(staleIssue, 422)).replayed, true);
      assert.equal((await effects())?.issued, previous?.issued);
      await planCommand(issue('500.0'));
      const issued = await effects();
      assert.equal(issued?.ledger, previous?.ledger);
      assert.equal(issued?.reserves, previous?.reserves);
      assert.equal(Number(issued?.issued) - Number(previous?.issued), 1);
      const physical = await db.runtime.query<{ kg: string; state: string }>(
        `SELECT b.on_hand::text AS kg,u.state FROM inventory.unit u
         JOIN inventory.balance b USING(installation_id,authority_scope,unit_id) WHERE u.unit_id=$1`,
        [source.unitId],
      );
      assert.deepEqual(physical.rows, [{ kg: '500', state: 'ISSUED_TO_PRODUCTION' }]);
      const original = await planningResponse(await call('orders/detail', { orderId }));
      assert.deepEqual(original.items, [item]);
      await planCommand(
        productionCommand('DraftProductionOrder', randomUUID(), {
          salesOrderId: orderId,
          itemId: item.id,
          materialBasis,
        }),
      );
      assert.equal(
        (
          await db.runtime.query(
            'SELECT 1 FROM production.production_order WHERE sales_order_id=$1 AND item_id=$2',
            [orderId, item.id],
          )
        ).rowCount,
        2,
      );
    } finally {
      await h.close();
    }
  }));

void test('MAKE candidates are scoped advisory evidence, go to Planning, and become ineligible after issue', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const sale = h.client('sales.first');
      const plan = h.client();
      const foreign = h.client('sales.plan-foreign');
      await sale.login();
      await plan.login();
      await foreign.login();
      const customerId = h.people.customerId;
      const source = await h.legacy('110', 'SOURCE-COIL-' + randomUUID());
      const itemId = randomUUID();
      const description = 'ابعاد ورق و تلرانس فنی';
      const draft = salesCommand(customerId, {
        payload: {
          customerId,
          items: [
            {
              id: itemId,
              type: 'SHEET',
              description,
              demandedKg: '110',
              allowPartialShipment: true,
            },
          ],
        },
      });
      const sales = (suffix: string, input: unknown) =>
        sale.call('/sales/v1/' + suffix, input, customerId);
      const execute = async (command: Parameters<typeof follow>[0], status = 200) => {
        const response = await sales('commands', command);
        assert.equal(response.status, status, JSON.stringify(await response.clone().json()));
        return planningObject(await response.json());
      };
      await execute(draft);
      const query = { orderId: draft.target.id, itemId };
      const ordinary = await planningResponse(await sales('stock/query', query));
      assert.deepEqual(ordinary.items, []);
      const cross = await planningResponse(
        await sales('stock/query', {
          ...query,
          filters: { sourceKind: 'COIL', unitId: source.unitId },
        }),
      );
      assert.deepEqual(cross.items, [
        {
          unitId: source.unitId,
          internalCode: null,
          kind: 'COIL',
          state: 'AVAILABLE',
          availableKg: '110',
        },
      ]);
      assert.equal(
        (await sales('stock/query', { ...query, filters: { sourceKind: 'CUSTOM' } })).status,
        400,
      );
      await execute(follow(draft, 'SubmitSalesOrder'));
      const assessment = {
        ...follow(draft, 'DraftFulfillmentAssessment', { orderId: draft.target.id }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      await execute(assessment);
      const candidate = { itemId, unitId: source.unitId, kind: 'COIL' };
      await execute(
        follow(assessment, 'RecordFulfillmentMake', {
          candidates: [{ ...candidate, unitId: randomUUID() }],
        }),
        422,
      );
      await execute(
        follow(assessment, 'RecordFulfillmentMake', {
          candidates: [{ ...candidate, kind: 'SHEET' }],
        }),
        422,
      );
      const effects = async () =>
        (
          await db.runtime.query<{ n: number }>(
            'SELECT count(*)::int n FROM inventory.ledger WHERE unit_id=$1',
            [source.unitId],
          )
        ).rows[0]!.n;
      const before = await effects();
      const nominate = follow(assessment, 'RecordFulfillmentMake', { candidates: [candidate] });
      const result = await execute(nominate);
      assert.equal(planningObject(result.result).outcome, 'accepted');
      assert.equal((await execute(nominate)).replayed, true);
      await execute(follow(draft, 'ConfirmSalesOrder', { assessmentId: assessment.target.id }));
      assert.equal(await effects(), before);
      assert.deepEqual(
        (
          await db.runtime.query('SELECT state FROM inventory.unit WHERE unit_id=$1', [
            source.unitId,
          ])
        ).rows,
        [{ state: 'AVAILABLE' }],
      );
      const historical = await planningResponse(
        await sales('assessments/detail', { assessmentId: assessment.target.id }),
      );
      const recorded = { ...candidate, availableKg: '110' };
      assert.deepEqual(historical.makeCandidates, [recorded]);
      assert.equal(historical.stock, undefined);
      assert.equal(historical.selections, undefined);
      const demand = () =>
        plan
          .call('/production/v1/demand/detail', { orderId: draft.target.id }, customerId)
          .then(planningResponse);
      const eligible = await demand();
      assert.equal(eligible.assessmentId, assessment.target.id);
      assert.equal(planningRows(eligible.items)[0]?.description, description);
      const [live] = planningRows(eligible.makeCandidates);
      const { locationId, ...evidence } = live!;
      assert.equal(typeof locationId, 'string');
      assert.deepEqual(evidence, {
        ...recorded,
        eligible: true,
        currentAvailableKg: '110',
        internalCode: source.code,
        onHandKg: '110',
        reservedKg: '0',
      });
      assert.equal(
        (
          await foreign.call(
            '/production/v1/demand/detail',
            { orderId: draft.target.id },
            h.people.otherCustomerId,
          )
        ).status,
        404,
      );
      const secondDraft = {
        ...draft,
        target: { kind: 'sales-order', id: randomUUID() },
        idempotency_key: randomUUID(),
      };
      await execute(secondDraft);
      await execute(follow(secondDraft, 'SubmitSalesOrder'));
      const secondAssessment = {
        ...follow(secondDraft, 'DraftFulfillmentAssessment', { orderId: secondDraft.target.id }),
        target: { kind: 'fulfillment-assessment', id: randomUUID() },
      };
      await execute(secondAssessment);
      await execute(follow(secondAssessment, 'RecordFulfillmentMake', { candidates: [candidate] }));
      await h.prepare({ source: source.unitId, issue: true });
      assert.deepEqual((await demand()).makeCandidates, [
        { ...recorded, eligible: false, internalCode: source.code, locationId },
      ]);
      await execute(
        follow(secondDraft, 'ConfirmSalesOrder', { assessmentId: secondAssessment.target.id }),
        422,
      );
    } finally {
      await h.close();
    }
  }));

void test('PLAN-only cookie journey discovers MAKE demand, revises route, releases, allocates, issues and reads referral without OP/Sales/WH privileges', async () =>
  withDatabase(async (db) => {
    const h = await productionPlanningHarness(db);
    try {
      const client = h.client(),
        self = await client.login();
      assert.equal((self.browser as unknown as Record<string, unknown>).hasCustomerPlanning, true);
      assert.equal((self.browser as unknown as Record<string, unknown>).hasCustomerSales, false);
      assert.ok(self.browser.recoveryKey);
      const call = (suffix: string, input: unknown = {}) =>
        client.call('/production/v1/' + suffix, input, h.people.customerId);
      const command = async (r: ReturnType<typeof productionCommand>) => {
        const response = await call('commands', r);
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
        const result = planningObject(await response.json());
        assert.equal(planningObject(result.result).outcome, 'accepted');
        return result;
      };
      const roster = await planningResponse(
        await client.call('/production/v1/customers/query', {}),
      );
      assert.ok(planningRows(roster.items).some((r) => r.customerId === h.people.customerId));
      const customer = planningRows(roster.items).find((r) => r.customerId === h.people.customerId)!;
      const customerName = customer.displayName;
      assert.equal(typeof customerName, 'string');
      const searched = await planningResponse(
        await client.call('/production/v1/customers/query', {
          filters: { customerSearch: customerName },
        }),
      );
      assert.ok(planningRows(searched.items).some((r) => r.customerId === h.people.customerId));
      assert.ok(planningRows(searched.items).every((r) => String(r.displayName).includes(String(customerName))));
      assert.deepEqual(
        (
          await planningResponse(
            await client.call('/production/v1/customers/query', {
              filters: { customerSearch: 'missing-editorial-example' },
            }),
          )
        ).items,
        [],
      );
      const d = await h.demand();
      const demands = await planningResponse(
        await call('demand/query', { filters: { search: 'synthetic', itemType: 'COIL' } }),
      );
      const summary = planningRows(demands.items).find((r) => r.orderId === d.orderId)!;
      assert.equal(summary.customerName, customerName);
      assert.equal(summary.proposalCount, 0);
      assert.equal(summary.supplyMethod, 'MAKE');
      assert.equal(planningRows(summary.items)[0]?.demandedKg, '110');
      assert.deepEqual(summary.productionOrders, []);
      const detail = await planningResponse(await call('demand/detail', { orderId: d.orderId }));
      assert.equal(planningRows(detail.items)[0]?.demandedKg, '110');
      const orderId = randomUUID(),
        firstOp = randomUUID();
      await command(
        productionCommand('DraftProductionOrder', orderId, {
          salesOrderId: d.orderId,
          itemId: d.itemId,
        }),
      );
      await command(
        productionCommand('PlanProductionOrder', orderId, {
          route: [{ id: firstOp, station: 'PUNCH' }],
        }),
      );
      const ops = [randomUUID(), randomUUID()];
      await command(
        productionCommand('PlanProductionOrder', orderId, {
          route: ops.map((id) => ({ id, station: 'PUNCH' })),
        }),
      );
      for (const [index, id] of ops.entries())
        await command(
          productionCommand('SetStationInstruction', id, {
            expectedRevision: 0,
            instruction: {
              description: 'Synthetic station authorization',
              mode: 'PROCESS',
              input: { kind: index === 0 ? 'ISSUED' : 'PREDECESSOR' },
            },
          }),
        );
      await command(productionCommand('ReleaseProductionOrder', orderId));
      for (const filters of [
        { state: 'RELEASED' },
        { state: 'RELEASED', productionOrderId: orderId },
        { orderId: d.orderId },
      ]) {
        const page = await planningResponse(await call('orders/query', { filters }));
        const summary = planningRows(page.items).find((row) => row.id === orderId);
        assert.equal(summary?.state, 'RELEASED');
        assert.deepEqual(
          summary?.route,
          ops.map((id) => ({ id, station: 'PUNCH' })),
        );
      }
      const unit = await h.legacy('9007199254740993', 'P5A-EXACT');
      const materials = await planningResponse(
        await call('materials/query', {
          productionOrderId: orderId,
          filters: { internalCode: unit.code, kind: 'COIL' },
        }),
      );
      assert.equal(planningRows(materials.items)[0]?.kg, '9007199254740993');
      assert.equal(planningRows(materials.items)[0]?.internalCode, unit.code);
      await h.legacy('17', 'UNRELATED-ELIGIBLE-' + randomUUID());
      const exactSources = {
        productionOrderId: orderId,
        filters: { unitIds: [unit.unitId, randomUUID()] },
      };
      const nominated = await planningResponse(await call('materials/query', exactSources));
      assert.deepEqual(
        planningRows(nominated.items).map((row) => row.unitId),
        [unit.unitId],
      );
      assert.equal(
        (
          await call('materials/query', {
            productionOrderId: orderId,
            filters: { unitIds: [unit.unitId, unit.unitId] },
          })
        ).status,
        400,
      );
      const related = await planningResponse(await call('demand/detail', { orderId: d.orderId }));
      assert.deepEqual(related.productionOrders, [
        { id: orderId, itemId: d.itemId, state: 'RELEASED' },
      ]);
      assert.equal(related.customerName, customerName);
      const allocationId = randomUUID();
      await command(
        productionCommand('PlanMaterialAllocation', allocationId, {
          productionOrderId: orderId,
          kg: '70',
        }),
      );
      await command(
        productionCommand('AssignMaterialAllocation', allocationId, { unitId: unit.unitId }),
      );
      const assigned = await planningResponse(
        await call('orders/detail', { productionOrderId: orderId }),
      );
      const assignedSource = planningObject(
        planningRows(planningObject(assigned.allocations).items)[0]?.source,
      );
      assert.equal(assignedSource.internalCode, unit.code);
      assert.equal(assignedSource.physicalKg, '9007199254740993');
      assert.equal(assignedSource.physicalIssuedKg, undefined);
      const beforeLedger = (
        await db.owner.query<{ n: number }>('SELECT count(*)::int n FROM inventory.ledger')
      ).rows[0]!.n;
      const issue = productionCommand('IssueAllocatedMaterial', allocationId);
      await command(issue);
      assert.deepEqual(
        (await planningResponse(await call('materials/query', exactSources))).items,
        [],
      );
      assert.equal((await command(issue)).replayed, true);
      assert.equal(
        (await db.owner.query<{ n: number }>('SELECT count(*)::int n FROM inventory.ledger'))
          .rows[0]!.n,
        beforeLedger,
      );
      const released = randomUUID();
      await command(
        productionCommand('PlanMaterialAllocation', released, {
          productionOrderId: orderId,
          kg: '1',
        }),
      );
      await command(productionCommand('ReleaseMaterialAllocation', released));
      await command(
        productionCommand('RecordStationReferral', ops[0]!, { nextOperationId: ops[1]! }),
      );
      const order = await planningResponse(
        await call('orders/detail', { productionOrderId: orderId }),
      );
      assert.equal(planningObject(order.order).state, 'RELEASED');
      assert.equal(planningObject(order.order).routeVersion, 2);
      assert.deepEqual(
        planningRows(planningObject(order.order).route).map((r) => r.id),
        ops,
      );
      assert.ok(
        planningRows(planningObject(order.allocations).items).some(
          (r) => r.id === allocationId && r.state === 'ISSUED',
        ),
      );
      const issued = planningRows(planningObject(order.allocations).items).find(
        (r) => r.id === allocationId,
      )!;
      const issuedSource = planningObject(issued.source);
      assert.equal(issued.kg, '70');
      assert.equal(issuedSource.physicalIssuedKg, '9007199254740993');
      assert.equal(issuedSource.custody, 'ACTIVE');
      assert.equal(planningRows(order.referrals)[0]?.nextOperationId, ops[1]);
      assert.ok(!JSON.stringify(order).includes('orderBinding'));
      const issueRelease = await call(
        'commands',
        productionCommand('ReleaseMaterialAllocation', allocationId),
      );
      assert.equal(issueRelease.status, 422);
      const opStart = await call(
        'commands',
        productionCommand('StartProductionOperation', ops[0]!),
      );
      assert.equal(opStart.status, 400);
    } finally {
      await h.close();
    }
  }));
