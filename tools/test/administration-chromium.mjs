import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output = resolve('artifacts/tests/administration-browser');
mkdirSync(output, { recursive: true });
const report = { complete: false, actualChromium: true, realPostgresql: true, checks: [] };
try {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
    let browser;
    try {
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      const { cdp } = browser,
        a = p5aActions(cdp);
      const waitText = (text) =>
        p5aUntil(
          () =>
            cdp.evaluate(
              `document.querySelector('#admin-status')?.textContent.includes(${JSON.stringify(text)})`,
            ),
          'Expected admin status ' + text,
        );
      async function login(name, password = browserTestPassword) {
        await a.wait('#username');
        await a.value('#username', name);
        await a.value('#password', password);
        await a.click('#login-form button');
        await a.wait('#show-password');
      }
      await login('receipt.act-sec');
      await a.wait('#admin-create');
      assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
      await a.value('#admin-new-username', 'Invalid.Uppercase');
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-new-username').checkValidity()"),
        false,
      );
      const target = 'admin.chromium.target';
      await a.value('#admin-new-username', target);
      await a.value('#admin-person', randomUUID());
      await a.value('#admin-password', browserTestPassword);
      await a.click('#admin-create');
      await a.click('#admin-confirm');
      await waitText('اطلاعات جاری');
      assert.equal(await cdp.evaluate("document.querySelector('#admin-password').value"), '');
      const customer = randomUUID();
      await a.value('#admin-grant-role', 'ACT-CUST', 'change');
      await a.value('#admin-customer', 'legacy.customer');
      await a.click('#admin-grant');
      await a.click('#admin-confirm');
      await waitText('اطلاعات جاری');
      assert.match(
        await cdp.evaluate("document.querySelector('#admin-account').textContent"),
        /legacy.customer/u,
      );
      await a.value('#admin-grant-role', 'ACT-OP', 'change');
      await a.value('#admin-customer', customer);
      await a.click('#admin-grant');
      await a.click('#admin-confirm');
      await waitText('اطلاعات جاری');
      await a.value('#admin-station', 'PUNCH', 'change');
      await a.click('#admin-station-save');
      await a.click('#admin-confirm');
      await waitText('اطلاعات جاری');
      assert.match(
        await cdp.evaluate("document.querySelector('#admin-account').textContent"),
        /پانچ/u,
      );
      await a.click('#admin-revoke');
      await a.click('#admin-cancel');
      assert.equal(await cdp.evaluate('document.activeElement?.id'), 'admin-revoke');
      await a.click('#admin-revoke');
      await a.click('#admin-confirm');
      await waitText('اطلاعات جاری');
      await a.click('#admin-disable');
      await a.click('#admin-confirm');
      await waitText('اطلاعات جاری');
      assert.match(
        await cdp.evaluate("document.querySelector('#admin-account').textContent"),
        /حساب غیرفعال/u,
      );
      report.checks.push(
        'Create, targeted current grants, customer-scoped OP/station, revoke, cancel and disable',
      );

      // Discard the response only after the actual backend has committed account creation.
      await cdp.evaluate(
        `(() => {const original = fetch.bind(window);window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path).endsWith('/identity/accounts')){window.fetch=original;await response.text();throw new TypeError('Controlled committed response loss');}return response;};})()`,
      );
      const lost = 'admin.chromium.lost';
      await a.value('#admin-new-username', lost);
      await a.value('#admin-person', randomUUID());
      await a.value('#admin-password', browserTestPassword);
      await a.click('#admin-create');
      await a.click('#admin-confirm');
      await waitText('قطعی نیست');
      await a.click('#admin-lookup');
      await waitText('اطلاعات جاری');
      assert.equal(
        (
          await db.owner.query(
            'SELECT count(*)::int AS n FROM identity.account WHERE username=$1',
            [lost],
          )
        ).rows[0].n,
        1,
      );
      report.checks.push(
        'Lost committed create reply reconciles through exact username without automatic resubmission',
      );

      await a.value('#admin-username', 'receipt.act-sec');
      await a.click('#admin-lookup');
      await waitText('اطلاعات جاری');
      await a.click('#admin-disable');
      await a.click('#admin-confirm');
      await waitText('تغییر انجام نشد');
      assert.equal(await cdp.evaluate('document.activeElement?.id'), 'admin-status');
      report.checks.push(
        'Last steward rejection409 gives actionable feedback and stable keyboard focus',
      );

      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 375,
        height: 812,
        deviceScaleFactor: 1,
        mobile: false,
      });
      assert.ok(
        await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'),
      );
      const shot = await cdp.call('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
      });
      writeFileSync(join(output, 'administration-375.png'), Buffer.from(shot.data, 'base64'));
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await cdp.evaluate(
        `(() => {const original=fetch.bind(window);window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path).endsWith('/identity/account-query')){window.fetch=original;const json=response.json.bind(response);response.json=async()=>{const data=await json();window.__adminHeld=true;await new Promise(r=>window.__releaseAdmin=r);return data;};}return response;};})()`,
      );
      await a.click('#admin-lookup');
      await p5aUntil(() => cdp.evaluate('window.__adminHeld === true'), 'Expected held admin read');
      await a.click('#logout');
      await a.wait('#username');
      await cdp.evaluate('window.__releaseAdmin()');
      assert.equal(
        await cdp.evaluate("document.querySelector('#administration-panel').textContent"),
        '',
      );
      report.checks.push(
        'Late targeted read after logout cannot restore private administration data',
      );
      await login('receipt.act-proc');
      assert.equal(await a.visible('#show-administration'), false);
      const changed = 'synthetic changed personal password';
      await a.click('#show-password');
      await a.value('#password-current', browserTestPassword);
      await a.value('#password-new', 'synthetic password ' + String.fromCharCode(0xd800));
      await a.click('#password-save');
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.querySelector('#password-dialog').textContent.includes('رمز پذیرفته نشد')",
          ),
        'Expected actionable real400 password rejection',
      );
      assert.equal(await cdp.evaluate('document.activeElement?.id'), 'password-current');
      await a.value('#password-current', browserTestPassword);
      await a.value('#password-new', changed);
      await a.click('#password-save');
      await a.wait('#username');
      assert.equal(
        await cdp.evaluate("document.querySelector('#password-dialog').textContent"),
        '',
      );
      await login('receipt.act-proc', changed);
      report.checks.push(
        '375px reflow, SEC-only navigation, personal password change clears secrets and requires new login',
      );
      report.complete = true;
      report.browser = browser.version;
    } finally {
      await browser?.close();
      await h.app.stop();
    }
  });
} finally {
  writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
