import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { mesBrowserHarness } from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
await validateTestDatabase();
const base = resolve('artifacts/tests/uat10-station-responsibility');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await withDatabase(async (db) => {
  const h = await mesBrowserHarness(db);
  let browser;
  try {
    const f = await h.released(['PUNCH', 'GUILLOTINE_1M'], 'UAT10-STATION-UI', '110', '110');
    const account = (
      await db.owner.query(
        "SELECT account_id FROM identity.account WHERE username='sales.mes-punch'",
      )
    ).rows[0].account_id;
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    const screenshot = async (name) => {
      const shot = await cdp.call('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      });
      writeFileSync(join(output, name + '.png'), Buffer.from(shot.data, 'base64'));
    };
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 768,
      height: 1024,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const login = async (name) => {
      await a.wait('#username');
      await a.value('#username', name);
      await a.value('#password', 'synthetic sales individual password');
      await a.click('#login-form button');
    };
    const logout = async () => {
      await a.click('#logout');
      await p5aUntil(
        () =>
          cdp.evaluate(
            "!!document.querySelector('#username')?.getClientRects().length && !document.querySelector('#login-fields').disabled",
          ),
        'Logout failed',
      );
    };
    await login('sales.plan');
    await a.wait('[data-action="p5a-tab-stations"]');
    await a.click('[data-action="p5a-tab-stations"]');
    await a.wait('#p5a-station-operator-PUNCH');
    await a.value('#p5a-station-operator-PUNCH', account, 'change');
    await cdp.evaluate(
      'setTimeout(()=>document.querySelector(\'[data-action="p5a-station-assign"][data-id="PUNCH"]\').click(),0);true',
    );
    await new Promise((r) => setTimeout(r, 200));
    await cdp.call('Page.handleJavaScriptDialog', { accept: true });
    await p5aUntil(
      async () =>
        (
          await db.owner.query(
            "SELECT count(*)::int n FROM production.station_responsibility WHERE station='PUNCH' AND ended_at IS NULL",
          )
        ).rows[0].n === 1,
      'Assignment not recorded',
    );
    await a.wait('[data-action="p5a-station-end"][data-id="PUNCH"]');
    await screenshot('manager-stations');
    await logout();
    await login('sales.mes-punch');
    await a.wait('#p5b-tab-ready');
    assert.equal(await a.visible('#p5b-station-filter'), false);
    await a.click('#p5b-tab-ready');
    await a.wait('#p5b-work-' + f.operations[0].id);
    await a.click('#p5b-work-' + f.operations[0].id);
    await a.wait('#p5b-begin');
    await a.click('#p5b-begin');
    await a.wait('#p5b-result');
    await screenshot('operator-task');
    await a.click('#p5b-result');
    await p5aUntil(
      async () =>
        (
          await db.owner.query('SELECT state FROM production.operation WHERE operation_id=$1', [
            f.operations[0].id,
          ])
        ).rows[0].state === 'COMPLETED',
      'Completion not recorded',
    );
    assert.equal(
      await cdp.evaluate(
        "document.documentElement.dir==='rtl' && document.documentElement.scrollWidth<=innerWidth+1",
      ),
      true,
    );
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 1024,
      height: 768,
      deviceScaleFactor: 1,
      mobile: false,
    });
    assert.equal(await cdp.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true);
    await logout();
    await login('sales.plan');
    await a.wait('[data-action="p5a-tab-dispatches"]');
    await a.click('[data-action="p5a-tab-dispatches"]');
    await a.wait(`[data-action="p5a-dispatch-task"][data-id="${f.operations[1].id}"]`);
    assert.equal(
      (
        await db.owner.query(
          'SELECT count(*)::int n FROM production.task_dispatch WHERE target_id=$1',
          [f.operations[1].id],
        )
      ).rows[0].n,
      0,
    );
    await screenshot('manager-pending-dispatch');
    await a.click('[data-action="p5a-tab-stations"]');
    await a.wait('[data-action="p5a-station-end"][data-id="PUNCH"]');
    await cdp.evaluate(
      'setTimeout(()=>document.querySelector(\'[data-action="p5a-station-end"][data-id="PUNCH"]\').click(),0);true',
    );
    await new Promise((r) => setTimeout(r, 200));
    await cdp.call('Page.handleJavaScriptDialog', { accept: true });
    await p5aUntil(
      async () =>
        (
          await db.owner.query(
            "SELECT count(*)::int n FROM production.station_responsibility WHERE station='PUNCH' AND ended_at IS NULL",
          )
        ).rows[0].n === 0,
      'Assignment not ended',
    );
    await logout();
    await login('sales.mes-punch');
    await a.wait('#p5b-refresh-assignment');
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('#execution-panel').innerText.includes('با مدیر تولید تماس بگیرید')",
      ),
      true,
    );
    await screenshot('operator-unassigned');
    console.log(
      JSON.stringify({
        complete: true,
        evidence: output,
        checks: [
          'manager station assignment',
          'automatic operator station',
          'no selector',
          'browser completion',
          'manager pending dispatch without auto dispatch',
          'portrait and landscape RTL',
          'manager ends responsibility',
          'operator no-assignment guidance',
        ],
      }),
    );
  } finally {
    await browser?.close();
    await h.close();
  }
});
