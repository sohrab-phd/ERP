import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

await validateTestDatabase();
const output = resolve('artifacts/tests/man0104a-creation');
mkdirSync(output, { recursive: true });
const receipt = { complete: false, browser: '', checks: [] };
await withDatabase(async (db) => {
  const h = await browserHarness(db);
  let browser;
  try {
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    receipt.browser = browser.version;
    const { cdp } = browser,
      a = p5aActions(cdp);
    await a.wait('#username');
    await a.value('#username', 'receipt.act-sec');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await a.wait('#admin-nav-create-user');
    await a.click('#admin-nav-create-user');
    await a.wait('#admin-display-name');
    const inspect = (expression) => cdp.evaluate(expression);
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const desktop = await inspect(
      `(()=>{const a=document.querySelector('#admin-display-name').getBoundingClientRect(),b=document.querySelector('#admin-new-username').getBoundingClientRect(),c=document.querySelector('#admin-initial-password').getBoundingClientRect(),d=document.querySelector('#admin-password-confirm').getBoundingClientRect();return a.top===b.top&&c.top===d.top&&c.top>a.top&&a.left>b.left;})()`,
    );
    assert.equal(desktop, true, 'Desktop fields use two RTL columns');
    for (const id of ['admin-new-username', 'admin-initial-password', 'admin-password-confirm'])
      assert.equal(
        await inspect(`getComputedStyle(document.getElementById('${id}')).direction`),
        'ltr',
      );
    const image = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(output, 'creation-desktop.png'), Buffer.from(image.data, 'base64'));
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    assert.equal(
      await inspect(
        `(()=>{const a=document.querySelector('#admin-display-name').getBoundingClientRect(),b=document.querySelector('#admin-new-username').getBoundingClientRect(),c=document.querySelector('#admin-initial-password').getBoundingClientRect(),d=document.querySelector('#admin-password-confirm').getBoundingClientRect();return a.top<b.top&&b.top<c.top&&c.top<d.top&&document.documentElement.scrollWidth<=innerWidth;})()`,
      ),
      true,
      'Narrow fields stack without overflow',
    );
    await inspect("document.querySelector('.admin-create-form').scrollIntoView({block:'start'})");
    const mobileImage = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(output, 'creation-mobile.png'), Buffer.from(mobileImage.data, 'base64'));
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await a.value('#admin-display-name', 'کارمند آزمون');
    await a.value('#admin-initial-password', 'abc123');
    await a.value('#admin-password-confirm', 'abc123');
    await a.click('#admin-initial-password-toggle');
    assert.equal(await inspect("document.querySelector('#admin-initial-password').type"), 'text');
    assert.equal(
      await inspect("document.querySelector('#admin-password-confirm').type"),
      'password',
    );
    assert.equal(
      await inspect(
        "document.querySelector('#admin-initial-password-toggle').getAttribute('aria-pressed')",
      ),
      'true',
    );
    await a.click('#admin-confirm-password-toggle');
    assert.equal(await inspect("document.querySelector('#admin-password-confirm').type"), 'text');
    await a.click('#admin-initial-password-toggle');
    assert.equal(
      await inspect("document.querySelector('#admin-initial-password').type"),
      'password',
    );
    assert.equal(await inspect("document.querySelector('#admin-password-confirm').type"), 'text');
    await a.click('#admin-confirm-password-toggle');
    for (const name of ['کاربر', 'مستخدم', 'café', 'ab cd', 'a@b']) {
      await a.value('#admin-new-username', name);
      await a.click('#admin-create');
      assert.equal(
        await inspect("document.querySelector('#admin-new-username').getAttribute('aria-invalid')"),
        'true',
      );
      assert.equal(
        await inspect("Boolean(document.querySelector('#admin-new-username-error').textContent)"),
        true,
      );
      assert.equal(await inspect("document.querySelector('#admin-confirm')===null"), true);
    }
    await a.value('#admin-new-username', '  A.b_C-d(1)*  ');
    await a.value('#admin-initial-password', 'abc12');
    await a.value('#admin-password-confirm', 'abc12');
    await a.click('#admin-create');
    assert.equal(
      await inspect("Boolean(document.querySelector('#admin-initial-password-error').textContent)"),
      true,
    );
    await a.value('#admin-initial-password', 'abc123');
    await a.value('#admin-password-confirm', 'abc124');
    await a.click('#admin-create');
    assert.equal(
      await inspect(
        "document.querySelector('#admin-password-mismatch').textContent.includes('یکسان')",
      ),
      true,
      JSON.stringify(
        await inspect(
          "[...document.querySelectorAll('.admin-create-form input')].map(e=>({id:e.id,valid:e.validity.valid,invalid:e.getAttribute('aria-invalid'),message:e.validationMessage}))",
        ),
      ),
    );
    await a.value('#admin-password-confirm', 'abc123');
    await a.click('#admin-create');
    await a.wait('#admin-confirm');
    assert.equal(
      await inspect("document.body.textContent.includes('abc123')"),
      false,
      'Review does not disclose initial password',
    );
    assert.equal(await inspect("document.body.textContent.includes('A.b_C-d(1)*')"), true);
    await a.click('#admin-cancel');
    assert.equal(await inspect("document.querySelector('#admin-initial-password').value"), '');
    assert.equal(await inspect("document.querySelector('#admin-password-confirm').value"), '');
    receipt.checks.push(
      'RTL desktop grid, mobile stacking, LTR inputs, independent accessible password toggles, invalid usernames, minimum length, mismatch, safe review cancellation',
    );
    await a.value('#admin-initial-password', 'abc123');
    await a.value('#admin-password-confirm', 'abc123');
    await cdp.evaluate(
      `(()=>{const original=fetch.bind(window);window.__creationResponseSecret=false;window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path).endsWith('/identity/accounts'))window.__creationResponseSecret=(await response.clone().text()).includes('abc123');return response;};})()`,
    );
    await a.click('#admin-create');
    await a.click('#admin-confirm');
    await p5aUntil(
      () => inspect("Boolean(document.querySelector('#admin-created-view'))"),
      'account creation',
    );
    assert.equal(
      await inspect("document.body.textContent.includes('abc123')"),
      false,
      'Success does not disclose initial password',
    );
    assert.equal(
      await inspect('window.__creationResponseSecret'),
      false,
      'Response does not disclose initial password',
    );
    const audit = await db.owner.query(
      'SELECT row_to_json(e)::text AS body FROM identity.security_event e',
    );
    assert.ok(
      audit.rows.every((row) => !row.body.includes('abc123')),
      'Audit does not disclose initial password',
    );
    receipt.checks.push(
      'Six-character secret accepted through real UI and secret absent from success',
    );
    receipt.complete = true;
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
writeFileSync(resolve(output, 'receipt.json'), JSON.stringify(receipt, null, 2));
console.log(JSON.stringify(receipt));
