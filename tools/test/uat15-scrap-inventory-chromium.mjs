import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  mesBrowserHarness,
  mesFacts,
} from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { productionCommand } from '../../apps/backend/dist/tests/support/production-harness.js';
import { completed, installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
const base = resolve('artifacts/tests/uat15-scrap-inventory');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await withDatabase(async (db) => {
  const h = await mesBrowserHarness(db);
  let browser;
  try {
    const denied = h.client('sales.first');
    await denied.login();
    const forbidden = await denied.call(
      '/inventory/v1/units/query',
      { filters: { state: 'SCRAPPED' }, limit: 10 },
      undefined,
      { 'x-erp-role': 'ACT-SALES' },
    );
    assert.equal(forbidden.status, 403);
    console.log('PASS existing non-warehouse inventory authorization');
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    await a.wait('#username');
    await a.value('#username', 'receipt.act-wh');
    await a.value('#password', 'synthetic receipt individual password');
    await a.click('#login-form button');
    await a.wait('#show-inventory');
    await a.click('#show-inventory');
    await a.wait('#inventory-view-scrap');
    await a.click('#inventory-view-scrap');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false' && document.querySelector('#inventory-result')?.textContent.includes('ضایعاتی با این فیلتر')",
        ),
      'empty scrap',
    );
    console.log('PASS empty scrap view');
    const account = (
      await db.owner.query(
        "select account_id from identity.account where installation_id=$1 and username='sales.mes-punch'",
        [installation],
      )
    ).rows[0].account_id;
    completed(
      await h.run(
        productionCommand('SetStationResponsibility', randomUUID(), {
          station: 'PUNCH',
          operatorAccountId: account,
          expectedAssignmentId: null,
        }),
      ),
      'accepted',
    );
    const f = await h.released(['PUNCH'], 'UAT15-UI-SOURCE', '1500', '1000'),
      op = f.operations[0];
    const actor = await h.app.identity.context(
      h.people.tokens.get('mes-punch'),
      'ACT-OP',
      h.people.customerId,
    );
    completed(
      await h.run(productionCommand('BeginStationInstruction', op.id, { revision: 1 }), actor),
      'accepted',
    );
    completed(
      await h.run(
        productionCommand('ConfirmStationInstruction', op.id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '1000' }],
          output: { kg: '850' },
          remainder: [{ sourceUnitId: f.source.unitId, kg: '150' }],
        }),
        actor,
      ),
      'accepted',
    );
    const event = (
      await db.owner.query(
        "select event_no::text from production.station_event where operation_id=$1 and kind='RESULT_REPORTED'",
        [op.id],
      )
    ).rows[0].event_no;
    completed(
      await h.run(
        productionCommand('ClassifyStationMaterial', op.id, {
          revision: 1,
          expectedResultEventId: event,
          residuals: [{ sourceUnitId: f.source.unitId, kg: '120' }],
          scraps: [{ sourceUnitId: f.source.unitId, kg: '30' }],
        }),
      ),
      'accepted',
    );
    const scrap = (await mesFacts(db, f.orderId)).find((x) => x.kind === 'SCRAP').data.unitId;
    for (let i = 0; i < 10; i++) {
      const extra = await h.released(['PUNCH'], 'UAT15-UI-PAGE-' + i, '1500', '1000'),
        task = extra.operations[0];
      completed(
        await h.run(productionCommand('BeginStationInstruction', task.id, { revision: 1 }), actor),
        'accepted',
      );
      completed(
        await h.run(
          productionCommand('ConfirmStationInstruction', task.id, {
            revision: 1,
            inputs: [{ unitId: extra.source.unitId, kg: '1000' }],
            output: { kg: '850' },
            remainder: [{ sourceUnitId: extra.source.unitId, kg: '150' }],
          }),
          actor,
        ),
        'accepted',
      );
      const e = (
        await db.owner.query(
          "select event_no::text from production.station_event where operation_id=$1 and kind='RESULT_REPORTED'",
          [task.id],
        )
      ).rows[0].event_no;
      completed(
        await h.run(
          productionCommand('ClassifyStationMaterial', task.id, {
            revision: 1,
            expectedResultEventId: e,
            residuals: [{ sourceUnitId: extra.source.unitId, kg: '120' }],
            scraps: [{ sourceUnitId: extra.source.unitId, kg: '30' }],
          }),
        ),
        'accepted',
      );
    }
    await a.value('#inventory-page-size', '10', 'change');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false' && document.querySelectorAll('.inventory-table tbody tr').length===10",
        ),
      'first scrap page',
    );
    assert.equal(await cdp.evaluate("document.querySelector('#inventory-next').hidden"), false);
    await a.click('#inventory-next');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false' && document.querySelectorAll('.inventory-table tbody tr').length===1",
        ),
      'second scrap page',
    );
    console.log('PASS real scrap cursor pagination');
    if (!(await cdp.evaluate(`!!document.getElementById('inventory-scrap-detail-${scrap}')`))) {
      await a.click('#inventory-previous');
      await p5aUntil(
        () => cdp.evaluate(`!!document.getElementById('inventory-scrap-detail-${scrap}')`),
        'return to scrap',
      );
    }
    const shot = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(output, 'scrap.png'), Buffer.from(shot.data, 'base64'));
    const row = await cdp.evaluate(
      `document.getElementById('inventory-scrap-detail-${scrap}').closest('tr').innerText`,
    );
    assert.match(row, /۳۰/u);
    assert.match(row, /قابل تخصیص نیست/u);
    console.log('PASS isolated actual scrap listing, current weight and segregation');
    await a.click('#inventory-scrap-detail-' + scrap);
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#inventory-result')?.innerText.includes('وزن ثبت‌شده در تولید')",
        ),
      'detail',
    );
    assert.match(
      await cdp.evaluate("document.querySelector('#inventory-result').innerText"),
      /۳۰/u,
    );
    await a.click('#inventory-back');
    await a.wait('#inventory-scrap-trace-' + scrap);
    await a.click('#inventory-scrap-trace-' + scrap);
    await a.wait('#genealogy-backward');
    if (await cdp.evaluate("!document.querySelector('#genealogy-customer').value"))
      await a.value('#genealogy-customer', h.people.customerId, 'change');
    await a.click('#genealogy-backward');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#genealogy-results')?.innerText.includes('UAT15-UI-SOURCE')",
        ),
      'backward source trace',
    );
    assert.equal(
      await cdp.evaluate("!!document.querySelector('[data-event-kind=SCRAP] time[datetime]')"),
      true,
    );
    assert.equal(
      await cdp.evaluate(
        `document.querySelector('#genealogy-results').innerText.includes('${f.orderId}')`,
      ),
      true,
    );
    console.log(
      'PASS customer-scoped backward trace exposes source code, event date and technical order association',
    );
    await a.click('#show-inventory');
    await a.wait('#inventory-view-scrap');
    await a.click('#inventory-view-ordinary');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false'",
        ),
      'ordinary',
    );
    const ordinary = await cdp.evaluate("document.querySelector('#inventory-result').innerText");
    assert.doesNotMatch(ordinary, new RegExp(scrap, 'u'));
    console.log('PASS ordinary stock excludes scrap');
  } finally {
    if (browser) await browser.close();
    await h.close();
  }
});
