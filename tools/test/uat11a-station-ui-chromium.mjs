import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { mesBrowserHarness } from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

await validateTestDatabase();
const base = resolve('artifacts/tests/uat11a-station-ui');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await withDatabase(async (db) => {
  const h = await mesBrowserHarness(db);
  let browser;
  try {
    await h.people.person('station-ui-admin', 'ACT-SEC');
    await db.owner.query(
      `UPDATE identity.role_grant SET authority_scope_id=installation_id
       WHERE actor_role='ACT-SEC' AND account_id=(SELECT account_id FROM identity.account WHERE username=$1)`,
      ['sales.station-ui-admin'],
    );
    const admin = h.people.tokens.get('station-ui-admin');
    const initial = 'synthetic initial passphrase';
    const password = 'synthetic personal passphrase';
    const operator = await h.app.identity.createAccount(admin, {
      username: 'operator.station.ui',
      displayName: 'اپراتور آزمون',
      password: initial,
    });
    await h.app.identity.setGrant(admin, {
      accountId: operator.accountId,
      actorRole: 'ACT-OP',
      enabled: true,
    });
    const first = (await h.app.identity.login('operator.station.ui', initial)).token;
    await h.app.identity.changePassword(first, { currentPassword: initial, newPassword: password });
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 768,
      height: 1024,
      deviceScaleFactor: 1,
      mobile: false,
    });
    async function login(username, secret) {
      await a.wait('#username');
      await a.value('#username', username);
      await a.value('#password', secret);
      await a.click('#login-form button');
    }
    async function logout() {
      await a.click('#logout');
      await p5aUntil(
        () =>
          cdp.evaluate(
            "!!document.querySelector('#username')?.getClientRects().length && !document.querySelector('#login-fields').disabled",
          ),
        'Logout failed',
      );
    }
    await login('sales.station-ui-admin', 'synthetic sales individual password');
    await a.wait('#admin-nav-station-config');
    await a.click('#admin-nav-station-config');
    await a.wait('#admin-new-station-name');
    await a.value('#admin-new-station-name', 'برش شمال');
    await a.value('#admin-new-station-type', 'PLASMA', 'change');
    await a.click('#admin-create-station');
    let station;
    await p5aUntil(async () => {
      const rows = (
        await db.owner.query(
          "SELECT station_id FROM production.station_catalog WHERE display_name=$1 AND operation_type='PLASMA'",
          ['برش شمال'],
        )
      ).rows;
      station = rows[0]?.station_id;
      return !!station;
    }, 'Station was not created');
    await h.app.identity.setOperatorStation(admin, {
      accountId: operator.accountId,
      station,
      enabled: true,
    });
    await logout();
    await login('sales.plan', 'synthetic sales individual password');
    await a.wait('[data-action="p5a-tab-stations"]');
    await a.click('[data-action="p5a-tab-stations"]');
    await a.wait('#p5a-station-operator-' + station);
    await a.value('#p5a-station-operator-' + station, operator.accountId, 'change');
    await cdp.evaluate(
      `setTimeout(()=>document.querySelector('[data-action="p5a-station-assign"][data-id="${station}"]').click(),0);true`,
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 200));
    await cdp.call('Page.handleJavaScriptDialog', { accept: true });
    await p5aUntil(
      async () =>
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM production.station_responsibility WHERE station=$1 AND account_id=$2 AND ended_at IS NULL',
            [station, operator.accountId],
          )
        ).rows[0].n === 1,
      'Manager assignment not recorded',
    );
    await a.wait(`[data-action="p5a-station-end"][data-id="${station}"]`);
    const managerShot = await cdp.call('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    writeFileSync(join(output, 'manager-station.png'), Buffer.from(managerShot.data, 'base64'));
    const f = await h.released([station], 'UAT11A-UI', '110', '110');
    await logout();
    await login('operator.station.ui', password);
    await a.wait('#p5b-tab-ready');
    const operatorText = await cdp.evaluate("document.querySelector('#execution-panel').innerText");
    assert.ok(operatorText.includes('برش شمال'));
    assert.ok(operatorText.includes('پلاسما'));
    assert.equal(await a.visible('#p5b-station-filter'), false);
    await a.wait('#p5b-work-' + f.operations[0].id);
    assert.equal(
      await cdp.evaluate(
        "document.documentElement.dir==='rtl' && document.documentElement.scrollWidth<=innerWidth+1",
      ),
      true,
    );
    const shot = await cdp.call('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    writeFileSync(join(output, 'operator-station.png'), Buffer.from(shot.data, 'base64'));
    console.log(
      JSON.stringify({
        complete: true,
        evidence: output,
        checks: [
          'administrator station creation',
          'manager station assignment',
          'non-demo operator automatic station',
          'operation type',
          'no selector',
          'RTL tablet width',
        ],
      }),
    );
  } finally {
    if (browser) await browser.close();
    await h.close();
  }
});
