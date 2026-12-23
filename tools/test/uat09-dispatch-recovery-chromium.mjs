import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { mesBrowserHarness } from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { productionCommand } from '../../apps/backend/dist/tests/support/production-harness.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

await validateTestDatabase();
const output = resolve('artifacts/tests/uat09-dispatch-recovery-chromium');
mkdirSync(output, { recursive: true });
await withDatabase(async db => {
  const h = await mesBrowserHarness(db); let browser;
  try {
    const f = await h.released(['PUNCH', 'GUILLOTINE_1M'], 'UAT09-RECOVERY-UI', '110', '110');
    const op = await h.app.identity.context(h.people.tokens.get('mes-punch'), 'ACT-OP', h.people.customerId);
    completed(await h.run(productionCommand('BeginStationInstruction', f.operations[0].id, {revision: 1}), op), 'accepted');
    completed(await h.run(productionCommand('ConfirmStationInstruction', f.operations[0].id, {revision: 1}), op), 'accepted');
    // Simulate an existing pre-migration successor without fabricating dispatch.
    await db.owner.query("UPDATE production.operation SET state='IN_PROGRESS',record=jsonb_set(record,'{state}',to_jsonb('IN_PROGRESS'::text)) WHERE operation_id=$1", [f.operations[1].id]);
    browser = await startP5aBrowser(h.origin, output, {attachOwnerBrowser:false});
    const {cdp} = browser, a = p5aActions(cdp);
    await a.wait('#username'); await a.value('#username', 'sales.plan');
    await a.value('#password', 'synthetic sales individual password'); await a.click('#login-form button');
    await a.wait('#role'); await a.value('#role', 'ACT-PLAN', 'change');
    await a.wait('#show-production'); if (!(await a.visible('#production-panel'))) await a.click('#show-production');
    await a.wait('[data-action="p5a-tab-dispatches"]'); await a.click('[data-action="p5a-tab-dispatches"]');
    const selector = `[data-action="p5a-dispatch-task"][data-id="${f.operations[1].id}"]`;
    await a.wait(selector);
    assert.equal(await cdp.evaluate(`document.querySelector('${selector}').textContent.includes('اجازه ادامه')`), true);
    await a.click(selector); await a.wait('[data-action="p5a-confirm"]'); await a.click('[data-action="p5a-confirm"]');
    await p5aUntil(async () => (await db.owner.query('SELECT authorization_kind FROM production.task_dispatch WHERE target_id=$1', [f.operations[1].id])).rows[0]?.authorization_kind === 'RESUMPTION', 'Recovery authorization not recorded');
    await a.click('#logout'); await p5aUntil(() => cdp.evaluate("!!document.querySelector('#username')?.getClientRects().length && !document.querySelector('#login-fields').disabled"), 'Manager logout failed');
    await a.value('#username', 'sales.mes-guillotine'); await a.value('#password', 'synthetic sales individual password'); await a.click('#login-form button');
    await a.wait('#role'); await a.value('#role', 'ACT-OP', 'change');
    await a.click('#show-execution'); await a.wait('#p5b-tab-active'); await a.click('#p5b-tab-active');
    await a.wait('#p5b-work-' + f.operations[1].id); await a.click('#p5b-work-' + f.operations[1].id);
    await a.wait('#p5b-result'); assert.equal(await a.visible('#p5b-result'), true);
    console.log(JSON.stringify({complete:true, checks:['manager recovery queue and resumption authorization','operator resumed task control']}));
  } finally { await browser?.close(); await h.close(); }
});
