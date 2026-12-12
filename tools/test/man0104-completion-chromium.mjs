import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

await validateTestDatabase();
const output = resolve('artifacts/tests/man0104-completion');
mkdirSync(output, { recursive: true });
const report = {
  complete: false,
  actualChromium: true,
  realPostgresql: true,
  browser: '',
  checks: [],
};
try {
  await withDatabase(async (db) => {
    const h = await browserHarness(db);
    let browser;
    try {
      browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
      report.browser = browser.version;
      const { cdp } = browser,
        a = p5aActions(cdp);
      const contains = (selector, text) =>
        p5aUntil(
          () =>
            cdp.evaluate(
              `document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(text)})`,
            ),
          'Expected visible feedback',
        );
      const key = async (value, code, windowsVirtualKeyCode) => {
        for (const type of ['keyDown', 'keyUp'])
          await cdp.call('Input.dispatchKeyEvent', {
            type,
            key: value,
            code,
            windowsVirtualKeyCode,
            ...(type === 'keyDown' && value === 'Enter'
              ? { text: '\r', unmodifiedText: '\r' }
              : {}),
          });
      };
      const login = async (name, secret) => {
        await a.wait('#username');
        await a.value('#username', name);
        await a.value('#password', secret);
        await a.click('#login-form button');
      };
      const initial = 'Synthetic initial credential 48';
      const personal = 'Ab3!xy';
      const subsequent = 'zQ9!rs';
      await login('receipt.act-sec', browserTestPassword);
      await a.wait('#admin-nav-create-user');
      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.__completionCreateCount=0;window.fetch=(path,init)=>{if(String(path).endsWith('/identity/accounts'))window.__completionCreateCount++;return original(path,init);};})()`,
      );
      await a.click('#admin-nav-create-user');
      await a.wait('#admin-display-name');
      await a.click('#admin-create');
      assert.equal(await cdp.evaluate('document.activeElement.id'), 'admin-display-name');
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#admin-display-name').getAttribute('aria-invalid')",
        ),
        'true',
      );
      await a.value('#admin-display-name', 'کارمند آزمون مستقل');
      await a.value('#admin-new-username', 'cancelled.employee');
      await a.value('#admin-initial-password', initial);
      await a.value('#admin-password-confirm', initial);
      await cdp.evaluate("document.querySelector('#admin-display-name').focus()");
      for (const expected of [
        'admin-new-username',
        'admin-initial-password',
        'admin-initial-password-toggle',
        'admin-password-confirm',
        'admin-confirm-password-toggle',
        'admin-create-cancel',
        'admin-create',
      ]) {
        await key('Tab', 'Tab', 9);
        assert.equal(await cdp.evaluate('document.activeElement.id'), expected);
        assert.equal(
          await cdp.evaluate(
            `(()=>{const e=document.activeElement,r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&getComputedStyle(e).outlineStyle!=='none';})()`,
          ),
          true,
          'Keyboard focus stays visible',
        );
      }
      await cdp.evaluate("document.querySelector('#admin-initial-password-toggle').focus()");
      await key(' ', 'Space', 32);
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#admin-initial-password-toggle').getAttribute('aria-pressed')",
        ),
        'true',
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-initial-password').type"),
        'text',
      );
      await key(' ', 'Space', 32);
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-initial-password').type"),
        'password',
      );
      await cdp.call('Accessibility.enable');
      const ax = await cdp.call('Accessibility.getFullAXTree');
      const editable = ax.nodes.filter((node) => node.role?.value === 'textbox');
      for (const label of [
        'نام و نام خانوادگی',
        'نام کاربری',
        'رمز عبور اولیه',
        'تکرار رمز عبور اولیه',
      ]) {
        const node = editable.find((candidate) => candidate.name?.value.includes(label));
        assert.ok(node, 'Creation field has an accessible name');
        assert.ok(
          node.properties?.some(
            (property) => property.name === 'required' && property.value.value === true,
          ),
        );
      }
      await cdp.evaluate("document.querySelector('#admin-create').focus()");
      await key('Enter', 'Enter', 13);
      await a.wait('#admin-confirm');
      assert.equal(await cdp.evaluate('document.activeElement.id'), 'admin-confirm');
      assert.equal(await cdp.evaluate("document.querySelector('.admin-create-form').inert"), true);
      assert.equal(
        await cdp.evaluate(`document.body.textContent.includes(${JSON.stringify(initial)})`),
        false,
      );
      await a.click('#admin-cancel');
      assert.equal(await cdp.evaluate('document.activeElement.id'), 'admin-create');
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-initial-password').value"),
        '',
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-password-confirm').value"),
        '',
      );
      assert.equal(await cdp.evaluate('window.__completionCreateCount'), 0);
      report.checks.push(
        'Real keyboard order, visible focus, native validation, accessible field names/required states, password visibility and secret-free review cancellation',
      );

      const answers = [];
      let nativeDialogs = 0,
        dialogFailure;
      cdp.on('Page.javascriptDialogOpening', () => {
        nativeDialogs++;
        const accept = answers.shift();
        if (typeof accept !== 'boolean')
          dialogFailure = new Error('Unexpected native confirmation');
        void cdp.call('Page.handleJavaScriptDialog', { accept: accept === true }).catch((error) => {
          dialogFailure = error;
        });
      });
      await a.value('#admin-initial-password', initial);
      await a.value('#admin-password-confirm', initial);
      answers.push(false);
      await a.click('#admin-back-to-users');
      await a.wait('#admin-create');
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#admin-initial-password').value===document.querySelector('#admin-password-confirm').value",
        ),
        true,
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-initial-password').value.length>0"),
        true,
      );
      answers.push(true);
      await a.click('#admin-back-to-users');
      await a.wait('#admin-user-search');
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-initial-password')===null"),
        true,
      );
      assert.equal(
        (
          await db.owner.query(
            'SELECT 1 FROM identity.account WHERE installation_id=$1 AND username=$2',
            [installation, 'cancelled.employee'],
          )
        ).rowCount,
        0,
      );
      report.checks.push(
        'Native unsaved-change confirmation supports stay/cancel, accepted departure clears transient secrets and creates no account',
      );

      await a.click('#admin-nav-create-user');
      await a.wait('#admin-create');
      await a.value('#admin-display-name', 'کارمند ورود نخست');
      await a.value('#admin-new-username', '  Employee.User-test  ');
      await a.value('#admin-initial-password', initial);
      await a.value('#admin-password-confirm', initial);
      await cdp.evaluate(
        `(()=>{const original=fetch.bind(window);window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path).endsWith('/identity/accounts')){window.fetch=original;await response.text();throw new TypeError('Controlled committed creation response loss');}return response;};})()`,
      );
      await a.click('#admin-create');
      await a.click('#admin-confirm');
      await contains('#admin-status', 'قطعی نیست');
      assert.equal(await cdp.evaluate("document.querySelector('#admin-create').disabled"), true);
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-initial-password').value"),
        '',
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-password-confirm').value"),
        '',
      );
      assert.equal(await cdp.evaluate('window.__completionCreateCount'), 1);
      const created = await db.owner.query(
        'SELECT account_id,person_id,enabled,password_change_required FROM identity.account WHERE installation_id=$1 AND username=$2',
        [installation, 'Employee.User-test'],
      );
      assert.equal(created.rowCount, 1);
      assert.equal(created.rows[0].enabled, true);
      assert.equal(created.rows[0].password_change_required, true);
      answers.push(true);
      await a.click('#admin-back-to-users');
      await a.wait('#admin-user-search');
      await a.value('#admin-user-search', 'EMPLOYEE.USER-TEST');
      await a.click('.admin-filters button[type=submit]');
      await contains('.admin-table', 'Employee.User-test');
      assert.equal(
        await cdp.evaluate("document.querySelectorAll('.admin-table tbody tr').length"),
        1,
      );
      await cdp.evaluate("document.querySelector('.admin-table tbody button').click()");
      await contains('#admin-status', 'اطلاعات جاری');
      await a.click('#admin-back-to-users');
      await a.wait('#admin-user-search');
      await a.click('#admin-nav-create-user');
      await a.wait('#admin-create');
      assert.equal(
        await cdp.evaluate('window.__completionCreateCount'),
        1,
        'Navigation must never repeat an uncertain mutation',
      );
      assert.equal(
        await cdp.evaluate("document.querySelector('#admin-initial-password').value"),
        '',
      );
      assert.equal(
        (
          await db.owner.query(
            "SELECT 1 FROM identity.security_event WHERE installation_id=$1 AND target_person_id=$2 AND kind='ACCOUNT_CREATED'",
            [installation, created.rows[0].person_id],
          )
        ).rowCount,
        1,
      );
      assert.equal(
        await cdp.evaluate(
          `[localStorage,sessionStorage].some(s=>Object.keys(s).some(k=>String(s.getItem(k)).includes(${JSON.stringify(initial)})))`,
        ),
        false,
      );
      assert.equal(nativeDialogs, 3);
      assert.equal(answers.length, 0);
      assert.equal(dialogFailure, undefined);
      report.checks.push(
        'Real committed creation response loss is reconciled through directory/detail across navigation, exactly one request/account/audit and no persisted secret',
      );

      await a.click('#logout');
      await login('employee.user-test', initial);
      await a.wait('#password-current');
      assert.equal(await a.visible('#workspace'), false);
      await a.value('#password-current', initial);
      await a.value('#password-new', 'abc12');
      await a.click('#password-save');
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#password-new').validationMessage.includes('۶')",
        ),
        true,
      );
      assert.equal(await a.visible('#workspace'), false);
      await a.value('#password-current', initial);
      await a.value('#password-new', initial);
      await a.click('#password-save');
      await contains('#password-dialog', 'رمز پذیرفته نشد');
      assert.equal(await a.visible('#workspace'), false);
      await a.value('#password-current', initial);
      await a.value('#password-new', personal);
      await a.click('#password-save');
      await a.wait('#username');
      await login('EMPLOYEE.USER-TEST', personal);
      await a.wait('#logout');
      await contains('#message', 'مجوز');
      assert.equal(await a.visible('#workspace'), false);
      assert.equal(await a.visible('#show-administration'), false);
      await a.click('#show-password');
      await a.wait('#password-current');
      await a.value('#password-current', personal);
      await a.value('#password-new', 'abc12');
      await a.click('#password-save');
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#password-new').validationMessage.includes('۶')",
        ),
        true,
      );
      await a.value('#password-new', 'آ'.repeat(65));
      await a.click('#password-save');
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#password-new').validationMessage.includes('۱۲۸')",
        ),
        true,
      );
      await a.value('#password-new', subsequent);
      await a.click('#password-save');
      await a.wait('#username');
      await login('Employee.User-test', initial);
      await contains('#message', 'نام کاربری یا گذرواژه معتبر نیست');
      assert.equal(await a.visible('#workspace'), false);
      await login('Employee.User-test', personal);
      await contains('#message', 'نام کاربری یا گذرواژه معتبر نیست');
      await login('Employee.User-test', subsequent);
      await a.wait('#logout');
      await contains('#message', 'مجوز');
      const final = await db.owner.query(
        'SELECT account_id,person_id,password_change_required FROM identity.account WHERE installation_id=$1 AND username=$2',
        [installation, 'Employee.User-test'],
      );
      assert.equal(final.rows[0].account_id, created.rows[0].account_id);
      assert.equal(final.rows[0].person_id, created.rows[0].person_id);
      assert.equal(final.rows[0].password_change_required, false);
      assert.equal(
        (
          await db.owner.query(
            'SELECT 1 FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2',
            [installation, created.rows[0].account_id],
          )
        ).rowCount,
        0,
      );
      assert.equal(
        await cdp.evaluate(
          `[localStorage,sessionStorage].some(s=>Object.keys(s).some(k=>String(s.getItem(k)).includes(${JSON.stringify(personal)})||String(s.getItem(k)).includes(${JSON.stringify(subsequent)})))`,
        ),
        false,
      );
      await a.click('#logout');
      await a.wait('#username');
      report.checks.push(
        'New employee browser first login rejects five-character and unchanged passwords, accepts six, rejects five and over-128-byte later passwords, accepts six, revokes sessions and rejects old credentials',
      );
      report.complete = true;
    } finally {
      await browser?.close();
      await h.app.stop();
    }
  });
} finally {
  writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
