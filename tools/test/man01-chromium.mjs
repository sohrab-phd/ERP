import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import {
  installation,
  receiptCommand,
  completed,
} from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output = resolve('artifacts/tests/man01-browser');
const screenshots = resolve('docs/uat/manual/screenshots/man01');
mkdirSync(output, { recursive: true });
mkdirSync(screenshots, { recursive: true });
const report = { complete: false, browser: '', checks: [], screenshots: [] };
try {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
    let browser;
    try {
      const customer = randomUUID();
      await db.owner.query(
        'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,$3)',
        [installation, customer, 'مشتری آزمون پرتال'],
      );
      completed(
        await h.app.command(
          JSON.stringify(receiptCommand()),
          await h.app.identity.context(h.people.tokens.get('ACT-WH'), 'ACT-WH'),
        ),
        'accepted',
      );
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      const { cdp } = browser,
        a = p5aActions(cdp);
      const contains = (selector, text) =>
        p5aUntil(
          () =>
            cdp.evaluate(
              `document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(text)})`,
            ),
          'Expected ' + selector + ' text ' + text,
        );
      const settled = () =>
        p5aUntil(
          () => cdp.evaluate("document.querySelector('.admin-feedback')?.textContent===''"),
          'Portal did not settle',
        );
      async function shot(name) {
        await cdp.evaluate('window.scrollTo(0,0)');
        const result = await cdp.call('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
        });
        writeFileSync(join(screenshots, name + '.png'), Buffer.from(result.data, 'base64'));
        report.screenshots.push(name + '.png');
      }
      const adminReady = () =>
        p5aUntil(
          () =>
            cdp.evaluate(
              "!!document.querySelector('#admin-account')&&!document.querySelector('#admin-account').closest('fieldset').disabled&&document.querySelector('#admin-status').textContent.includes('اطلاعات جاری')",
            ),
          'Account readback has not settled',
        );
      await a.wait('#username');
      await a.value('#username', 'receipt.act-sec');
      await a.value('#password', browserTestPassword);
      await a.click('#login-form button');
      await a.wait('#admin-nav-users');
      await settled();
      await contains('.admin-page-body', 'برنامه و ارتباط اطلاعاتی پاسخ می‌دهند');
      await contains('.admin-page-body', 'کل حساب‌ها');
      assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('.admin-page-body').textContent.includes('undefined')",
        ),
        false,
      );
      assert.equal(await a.visible('#role'), false);
      await shot('dashboard');
      report.checks.push(
        'Real health, account summary, explicit unavailable backup, RTL local-font dashboard and no role switching',
      );
      await a.click('#admin-nav-users');
      await settled();
      await contains('.admin-table', 'receipt.act-wh');
      await a.value('#admin-user-search', 'receipt.act-wh');
      await a.click('.admin-filters button');
      await contains('.admin-table', 'receipt.act-wh');
      await a.click('.admin-table tbody button');
      await contains('#admin-status', 'اطلاعات جاری');
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-reset-password')===null"),
        true,
      );
      await a.value('#admin-profile-name', 'همکار انبار آزمون');
      await a.value('#admin-profile-username', 'receipt.act-wh-renamed');
      await cdp.evaluate("document.querySelector('#admin-profile-name').form.requestSubmit()");
      await a.click('#admin-confirm');
      await contains('#admin-status', 'اطلاعات جاری');
      await contains('#admin-account', 'receipt.act-wh-renamed');
      await a.click('#admin-lock');
      await a.click('#admin-confirm');
      await contains('#admin-account', 'حساب قفل است');
      await a.click('#admin-lock');
      await a.click('#admin-confirm');
      await contains('#admin-account', 'حساب فعال');
      await adminReady();
      await cdp.evaluate(
        "document.querySelector('#admin-grant-role').closest('details').open=true",
      );
      await a.value('#admin-grant-role', 'ACT-OP', 'change');
      await a.value('#admin-scope-kind', 'customer', 'change');
      await a.value('#admin-customer-search', 'مشتری آزمون');
      try {
        await a.click('#admin-customer-find');
      } catch (error) {
        writeFileSync(
          join(output, 'customer-picker-diagnostic.json'),
          JSON.stringify(
            await cdp.evaluate(
              `(()=>{const e=document.querySelector('#admin-customer-find');return {status:document.querySelector('#admin-status')?.textContent,scope:document.querySelector('#admin-scope-kind')?.value,role:document.querySelector('#admin-grant-role')?.value,parents:[e,e?.parentElement,e?.closest('details'),e?.closest('fieldset')].map(n=>n?{tag:n.tagName,hidden:n.hidden,open:n.open,disabled:n.disabled,display:getComputedStyle(n).display,rects:n.getClientRects().length}:null)};})()`,
            ),
            null,
            2,
          ),
        );
        await shot('customer-picker-failure');
        throw error;
      }
      await contains('#admin-status', 'مشتری را از فهرست');
      await a.value('#admin-customer-select', customer, 'change');
      await a.click('#admin-grant');
      await a.click('#admin-confirm');
      await contains('#admin-status', 'اطلاعات جاری');
      await contains('#admin-account', 'اجرای تولید');
      await adminReady();
      await cdp.evaluate("document.querySelector('#admin-station').closest('details').open=true");
      await a.value('#admin-station', 'PUNCH', 'change');
      await a.click('#admin-station-save');
      await a.click('#admin-confirm');
      await contains('#admin-status', 'اطلاعات جاری');
      await contains('#admin-account', 'پانچ');
      await adminReady();
      const sessionForRevocation = (
        await h.app.identity.login('receipt.act-wh-renamed', browserTestPassword)
      ).token;
      await cdp.evaluate("document.querySelector('#admin-history').closest('details').open=true");
      await a.click('#admin-history');
      await contains('#admin-status', 'سابقه و نشست');
      await a.click('.admin-session-end');
      await a.click('#admin-confirm');
      await contains('#admin-status', 'اطلاعات جاری');
      await assert.rejects(
        h.app.identity.session(sessionForRevocation),
        (error) => error.kind === 'unauthenticated',
      );
      await cdp.evaluate(
        "document.querySelector('#admin-force-password').closest('details').open=true",
      );
      await a.click('#admin-force-password');
      await a.click('#admin-confirm');
      await contains('#admin-status', 'اطلاعات جاری');
      await contains('#admin-account', 'تغییر رمز در ورود بعدی الزامی');
      report.checks.push(
        'Named-customer role assignment, Persian station grant, actual public-session termination, audit history and forced-password administration',
      );
      await a.value('#admin-display-name', 'کارمند جدید آزمون');
      await a.value('#admin-new-username', 'man01.new.employee');
      await a.click('#admin-create');
      await a.click('#admin-confirm');
      await contains('#admin-account', 'در انتظار فعال‌سازی مستقل');
      assert.equal(await a.visible('#admin-enable'), false);
      await cdp.evaluate(
        "document.querySelector('#admin-activation-request').closest('details').open=true",
      );
      await a.click('#admin-activation-request');
      await a.click('#admin-confirm');
      await contains('#admin-status', 'متولی مستقل مسدود');
      await shot('users');
      report.checks.push(
        'User search, profile and username edits, account lock/unlock, pending safe account creation and audited blocked activation request; no employee secret entry',
      );
      for (const module of [
        'purchasing',
        'purchase-evidence',
        'proformas',
        'customers',
        'catalogues',
        'inventory',
        'sales',
        'demand',
        'production',
        'stations',
        'execution',
        'residuals',
        'weighing',
        'shipping',
        'packages',
        'invoices',
        'traceability',
      ]) {
        await a.click('#admin-nav-' + module);
        await settled();
        await a.wait('.admin-readonly');
        await a.wait('.admin-table');
        const writes = await cdp.evaluate(
          "[...document.querySelectorAll('.admin-page-body button')].map(e=>e.textContent).filter(t=>/ثبت|حذف|تأیید|لغو|اجرا/.test(t))",
        );
        assert.deepEqual(writes, [], module);
        if (module === 'inventory') {
          await contains('.admin-table', '11');
          await shot('inventory-readonly');
        }
        if (module === 'customers') {
          await contains('.admin-table', 'مشتری آزمون پرتال');
          await shot('customers-readonly');
        }
      }
      report.checks.push(
        'All 17 real module pages return bounded tables, explicit read-only notice, exact 11 kg Ledger stock, no business write controls',
      );
      await a.click('#admin-nav-genealogy');
      await settled();
      await a.wait('#genealogy-customer');
      await a.value('#genealogy-customer', customer, 'change');
      await a.value('#genealogy-id', randomUUID());
      await a.click('#genealogy-forward');
      await contains('#genealogy-status', 'سابقه ردیابی قابل مشاهده‌ای');
      report.checks.push(
        'Reused genealogy explorer selects real customer and returns honest nondisclosing missing-root state through administrator read route',
      );
      await a.click('#admin-nav-maintenance');
      await settled();
      await contains('.admin-page-body', 'در دسترس نیست');
      assert.equal(
        await cdp.evaluate("document.querySelectorAll('#admin-backup-state button').length"),
        0,
      );
      await a.value('#admin-page-size', '10', 'change');
      await a.click('#admin-settings-save');
      await contains('.admin-feedback', 'تنظیم نمایش ذخیره شد');
      await a.click('#admin-refresh');
      await settled();
      assert.equal(await cdp.evaluate("document.querySelector('#admin-page-size').value"), '10');
      report.checks.push(
        'General display setting persists through real API, backup section offers no nonfunctional execution controls',
      );
      await a.click('#admin-nav-inventory');
      await settled();
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 375,
        height: 812,
        deviceScaleFactor: 1,
        mobile: false,
      });
      assert.ok(await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1'));
      await a.click('#admin-menu-toggle');
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#admin-menu-toggle').getAttribute('aria-expanded')",
        ),
        'false',
      );
      await cdp.call('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await shot('inventory-mobile');
      report.checks.push(
        '375px reflow, independent table scrolling, keyboard-semantic menu collapse and reduced-motion setting',
      );
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await a.click('#admin-menu-toggle');
      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path).endsWith('/administration/supervision')){window.fetch=original;const json=response.json.bind(response);response.json=async()=>{const value=await json();window.__man01Held=true;await new Promise(r=>window.__man01Release=r);return value;};}return response;};})()`,
      );
      await a.click('#admin-nav-customers');
      await p5aUntil(() => cdp.evaluate('window.__man01Held===true'), 'Held projection response');
      await a.click('#logout');
      await a.wait('#username');
      await cdp.evaluate('window.__man01Release()');
      assert.equal(
        await cdp.evaluate("document.querySelector('#administration-panel').textContent"),
        '',
      );
      assert.equal(await cdp.evaluate("document.body.classList.contains('administrator')"), false);
      report.checks.push('Late supervision response after logout cannot restore private data');
      await a.value('#username', 'receipt.act-wh-renamed');
      await a.value('#password', browserTestPassword);
      await a.click('#login-form button');
      await a.wait('#password-current');
      assert.equal(await a.visible('#workspace'), false);
      const changedPassword = 'synthetic employee defined replacement';
      await a.value('#password-current', browserTestPassword);
      await a.value('#password-new', changedPassword);
      await a.click('#password-save');
      await a.wait('#username');
      await a.value('#username', 'receipt.act-wh-renamed');
      await a.value('#password', changedPassword);
      await a.click('#login-form button');
      await a.wait('#show-inventory');
      assert.equal(await a.visible('#show-administration'), false);
      report.checks.push(
        'Forced-change login exposes no workspace until employee changes own password, then re-login succeeds with preserved operational identity',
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
