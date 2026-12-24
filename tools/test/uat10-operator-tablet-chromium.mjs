import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { mesBrowserHarness } from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { productionCommand } from '../../apps/backend/dist/tests/support/production-harness.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

await validateTestDatabase();
const output = resolve('artifacts/tests/uat10-operator-tablet');
mkdirSync(output, { recursive: true });
await withDatabase(async (db) => {
  const h = await mesBrowserHarness(db);
  let browser;
  try {
    const f = await h.released(['PUNCH', 'GUILLOTINE_1M'], 'UAT09-DISPATCH-UI', '110', '110');
    for (const [station, username] of [
      ['PUNCH', 'sales.mes-punch'],
      ['GUILLOTINE_1M', 'sales.mes-guillotine'],
    ]) {
      const accountId = (
        await db.owner.query('SELECT account_id FROM identity.account WHERE username=$1', [
          username,
        ])
      ).rows[0].account_id;
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station,
            operatorAccountId: accountId,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
    }
    const op = await h.app.identity.context(
      h.people.tokens.get('mes-punch'),
      'ACT-OP',
      h.people.customerId,
    );
    completed(
      await h.run(
        productionCommand('BeginStationInstruction', f.operations[0].id, { revision: 1 }),
        op,
      ),
      'accepted',
    );
    completed(
      await h.run(
        productionCommand('ConfirmStationInstruction', f.operations[0].id, { revision: 1 }),
        op,
      ),
      'accepted',
    );
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 768,
      height: 1024,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await a.wait('#username');
    await a.value('#username', 'sales.mes-guillotine');
    await a.value('#password', 'synthetic sales individual password');
    await a.click('#login-form button');
    await a.wait('#role');
    await a.value('#role', 'ACT-OP', 'change');
    await a.click('#show-execution');
    await a.wait('#p5b-tab-waiting');
    await a.click('#p5b-tab-waiting');
    await a.wait('#p5b-work-' + f.operations[1].id);
    await a.click('#p5b-work-' + f.operations[1].id);
    await a.wait('#p5b-detail');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#execution-panel').innerText.includes('اعزام مدیر تولید')",
        ),
      'Predispatch state not shown',
    );
    assert.equal(await a.visible('#p5b-begin'), false);
    await a.click('#logout');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "!!document.querySelector('#username')?.getClientRects().length && !document.querySelector('#login-fields').disabled",
        ),
      'Logout failed',
    );
    await a.value('#username', 'sales.plan');
    await a.value('#password', 'synthetic sales individual password');
    await a.click('#login-form button');
    await a.wait('#role');
    await a.value('#role', 'ACT-PLAN', 'change');
    await a.wait('#show-production');
    if (!(await a.visible('#production-panel'))) await a.click('#show-production');
    await a.wait('[data-action="p5a-tab-dispatches"]');
    await a.click('[data-action="p5a-tab-dispatches"]');
    const selector = `[data-action="p5a-dispatch-task"][data-id="${f.operations[1].id}"]`;
    await a.wait(selector);
    const card = await cdp.evaluate(
      `document.querySelector('${selector}').closest('article').textContent`,
    );
    assert.ok(card.includes('شماره سفارش:'));
    const orderNumber = (
      await db.owner.query('SELECT order_number FROM sales.sales_order WHERE order_id=$1', [
        f.demand.orderId,
      ])
    ).rows[0]?.order_number;
    assert.ok(typeof orderNumber === 'string' && orderNumber.length > 0);
    assert.ok(card.includes(orderNumber));
    assert.ok(card.includes('بررسی و آماده‌سازی کلاف بدون تغییر هویت ماده'));
    assert.ok(card.includes('برش ورق طبق دستور ثبت‌شده'));
    await a.click(selector);
    await a.wait('[data-action="p5a-confirm"]');
    await a.click('[data-action="p5a-confirm"]');
    await p5aUntil(
      async () =>
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM production.task_dispatch WHERE target_id=$1',
            [f.operations[1].id],
          )
        ).rows[0].n === 1,
      'Dispatch not recorded',
    );
    await a.click('#logout');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "!!document.querySelector('#username')?.getClientRects().length && !document.querySelector('#login-fields').disabled",
        ),
      'Manager logout failed',
    );
    await a.value('#username', 'sales.mes-guillotine');
    await a.value('#password', 'synthetic sales individual password');
    await a.click('#login-form button');
    await a.wait('#role');
    await a.value('#role', 'ACT-OP', 'change');
    await a.click('#show-execution');
    await a.wait('#p5b-tab-ready');
    await a.click('#p5b-tab-ready');
    await a.wait('#p5b-work-' + f.operations[1].id);
    await a.click('#p5b-work-' + f.operations[1].id);
    await a.wait('#p5b-begin');
    assert.equal(await a.visible('#p5b-begin'), true);
    assert.equal(
      await cdp.evaluate(
        "document.documentElement.dir === 'rtl' && document.documentElement.scrollWidth <= innerWidth + 1",
      ),
      true,
    );
    await a.click('#p5b-begin');
    await p5aUntil(
      async () =>
        (
          await db.owner.query('SELECT state FROM production.operation WHERE operation_id=$1', [
            f.operations[1].id,
          ])
        ).rows[0]?.state === 'IN_PROGRESS',
      'Operator postdispatch start was not recorded',
    );
    console.log(
      JSON.stringify({
        complete: true,
        checks: [
          'operator predispatch waiting',
          'manager queue',
          'manager dispatch',
          'operator postdispatch start recorded',
        ],
      }),
    );
  } finally {
    await browser?.close();
    await h.close();
  }
});
