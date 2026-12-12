import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

await validateTestDatabase();
const output = resolve('artifacts/tests/man0106d-landing');
mkdirSync(output, { recursive: true });
const report = { complete: false, browser: '', checks: [] };
await withDatabase(async (db) => {
  const h = await browserHarness(db);
  let browser;
  try {
    const hash = (
      await db.owner.query(
        'SELECT password_hash FROM identity.account WHERE installation_id=$1 LIMIT 1',
        [installation],
      )
    ).rows[0].password_hash;
    const roles = [
      'ACT-PROC',
      'ACT-WH',
      'ACT-SALES',
      'ACT-SHIP',
      'ACT-PLAN',
      'ACT-OP',
      'ACT-SEC',
      'ACT-FIN',
    ];
    const accounts = new Map();
    for (const name of [...roles, 'ROLELESS', 'OP-NOSTATION']) {
      const id = randomUUID(),
        username = 'landing.' + name.toLowerCase();
      accounts.set(name, id);
      await db.owner.query(
        'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
        [installation, id, randomUUID(), username, hash],
      );
      const assigned = name === 'OP-NOSTATION' ? 'ACT-OP' : name;
      if (name !== 'ROLELESS')
        await db.owner.query(
          "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,'')",
          [installation, id, assigned],
        );
    }
    await db.owner.query(
      "INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$1,$2,'GUILLOTINE_1M')",
      [installation, accounts.get('ACT-OP')],
    );
    await db.owner.query(
      "INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name) VALUES($1,$1,$2,'مشتری آزمون')",
      [installation, randomUUID()],
    );
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    report.browser = browser.version;
    const { cdp } = browser,
      a = p5aActions(cdp),
      inspect = (x) => cdp.evaluate(x);
    const visible = (id) =>
      inspect(`!!document.getElementById(${JSON.stringify(id)})?.getClientRects().length`);
    const login = async (name) => {
      await a.wait('#username');
      await a.value('#username', 'landing.' + name.toLowerCase());
      await a.value('#password', browserTestPassword);
      await a.click('#login-form button');
      await p5aUntil(
        () => inspect("document.querySelector('#identity')?.textContent.includes('landing.')"),
        'login',
      );
    };
    const logout = async () => {
      await a.click('#logout');
      await p5aUntil(
        () =>
          inspect(
            "!document.querySelector('#login-fields').disabled && !!document.querySelector('#username').getClientRects().length",
          ),
        'logout',
      );
      await cdp.call('Page.reload', {});
    };
    const panels = {
      'ACT-PROC': 'lookup-panel',
      'ACT-WH': 'lookup-panel',
      'ACT-SALES': 'sales-panel',
      'ACT-SHIP': 'shipping-panel',
      'ACT-PLAN': 'production-panel',
      'ACT-OP': 'execution-panel',
      'ACT-SEC': 'administration-panel',
      'ACT-FIN': 'invoice-evidence-panel',
    };
    for (const role of roles) {
      await login(role);
      await p5aUntil(() => visible(panels[role]), 'landing ' + role);
      assert.equal(
        await inspect(
          "document.querySelector('#identity').textContent.includes('بدون مجوز عملیاتی')",
        ),
        false,
      );
      if (role === 'ACT-OP')
        await p5aUntil(
          () =>
            inspect(
              "document.querySelector('#execution-panel').textContent.includes('دستوری در این صفحه و وضعیت یافت نشد')",
            ),
          'empty dispatched queue',
        );
      await cdp.call('Page.reload', {});
      await p5aUntil(() => visible(panels[role]), 'refresh ' + role);
      await logout();
    }
    await login('ROLELESS');
    assert.equal(await visible('workspace'), false);
    assert.ok(
      await inspect("document.querySelector('#message').textContent.includes('نقشی ثبت نشده')"),
    );
    await logout();
    await login('OP-NOSTATION');
    await p5aUntil(() => visible('execution-panel'), 'operator without stations');
    await p5aUntil(
      () =>
        inspect(
          "document.querySelector('#execution-panel').textContent.includes('ایستگاه مجازی ثبت نشده')",
        ),
      'missing station feedback',
    );
    await logout();
    await login('ACT-OP');
    const admin = (await h.app.identity.login('receipt.act-sec', browserTestPassword)).token;
    await h.app.identity.revokeSessions(admin, accounts.get('ACT-OP'));
    await cdp.call('Page.reload', {});
    await p5aUntil(() => visible('login-panel'), 'revoked session cannot restore workspace');
    report.complete = true;
    report.checks.push(
      'Eight staff roles and roleless login; operator with and without station and empty queue; refresh and revoked-session denial',
    );
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
writeFileSync(resolve(output, 'receipt.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
