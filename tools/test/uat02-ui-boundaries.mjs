import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { salesBrowserHarness } from '../../apps/backend/dist/tests/support/sales-browser-harness.js';
import { installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output = resolve('artifacts/tests/uat-02-completion-ui-v3');
mkdirSync(output, { recursive: true });

await withDatabase(async (db) => {
  const h = await browserHarness(db);
  let browser;
  try {
    for (let i = 0; i < 102; i++) {
      const id = '00000000-0000-4000-8000-' + i.toString(16).padStart(12, '0');
      await db.owner.query(
        'INSERT INTO procurement.inbound_catalogue_option(installation_id,authority_scope,option_id,binding,catalogue_kind,label,issuer,subject,actor_role,request_id,idempotency_key) VALUES($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [
          installation,
          id,
          'fixture',
          'MATERIAL_TYPE',
          `UAT-PAGE-${String(i).padStart(3, '0')}`,
          'fixture',
          randomUUID(),
          'ACT-PROC',
          randomUUID(),
          randomUUID(),
        ],
      );
    }
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    await a.wait('#username');
    await a.value('#username', 'receipt.act-proc');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await a.wait('#show-catalogues');
    await a.click('#show-catalogues');
    await cdp.evaluate(
      `(()=>{const original=window.fetch;window.__uatWrites=[];window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path).endsWith('/purchasing/inbound-catalogues'))window.__uatWrites.push(response.status);return response;};})()`,
    );
    await a.wait('#catalogue-options section:first-child button');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "window.__p5a.inflight===0 && !document.querySelector('#catalogue-fields').disabled",
        ),
      'initial catalogue requests settle',
    );
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('#catalogue-options section:first-child select').options.length",
      ),
      101,
    );
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('#catalogue-options section:first-child').textContent.includes('UAT-PAGE-101')",
      ),
      false,
    );
    await a.click('#catalogue-options section:first-child button');
    try {
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.querySelector('#catalogue-options section:first-child').textContent.includes('UAT-PAGE-101')",
          ),
        'catalogue second page',
      );
    } catch (error) {
      console.error(
        'catalogue page diagnostics',
        await cdp.evaluate(
          "({message:document.querySelector('#message')?.textContent,count:document.querySelector('#catalogue-options section:first-child select')?.options.length,inflight:window.__p5a.inflight})",
        ),
      );
      throw error;
    }
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('#catalogue-options section:first-child button')===null",
      ),
      true,
    );
    await a.value(
      '#catalogue-options section:first-child select',
      '00000000-0000-4000-8000-000000000065',
      'change',
    );
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('#catalogue-options section:first-child select').selectedOptions[0].textContent",
      ),
      'UAT-PAGE-101',
    );
    await cdp.evaluate(
      `(()=>{const original=window.fetch;let fail=true;window.fetch=(path,init)=>{if(fail&&String(path).endsWith('/purchasing/inbound-catalogues/query')){fail=false;return Promise.resolve(new Response('{}',{status:503,headers:{'content-type':'application/json'}}));}return original(path,init);};window.__uatRestore=()=>{window.fetch=original;};})()`,
    );
    await a.click('#refresh-catalogues');
    await p5aUntil(
      () => cdp.evaluate("document.querySelector('#message').dataset.kind==='error'"),
      'catalogue unavailable feedback',
    );
    await cdp.evaluate('window.__uatRestore()');
    await a.click('#refresh-catalogues');
    await p5aUntil(
      () => cdp.evaluate("document.querySelector('#message').textContent.includes('تازه شدند')"),
      'catalogue recovery',
    );
    await a.value('#catalogue-kind', 'MATERIAL_TYPE', 'change');
    await a.value('#catalogue-label', 'UAT-PAGE-000');
    await a.click('#catalogue-form button[type=submit]');
    await p5aUntil(
      () => cdp.evaluate('window.__uatWrites.length===1'),
      'duplicate catalogue response',
    );
    assert.equal(await cdp.evaluate('window.__uatWrites[0]'), 422);
    await p5aUntil(
      () =>
        cdp.evaluate("document.querySelector('#message').textContent.includes('قبلاً ثبت شده')"),
      'duplicate catalogue feedback',
    );
    assert.equal(
      (
        await db.owner.query(
          "SELECT count(*)::int AS n FROM procurement.inbound_catalogue_option WHERE label='UAT-PAGE-000'",
        )
      ).rows[0].n,
      1,
    );
    await a.value('#catalogue-label', 'X'.repeat(129));
    await a.click('#catalogue-form button[type=submit]');
    await p5aUntil(
      () => cdp.evaluate('window.__uatWrites.length===2'),
      'invalid catalogue response',
    );
    assert.equal(await cdp.evaluate('window.__uatWrites[1]'), 422);
    await p5aUntil(
      () => cdp.evaluate("document.querySelector('#message').dataset.kind==='error'"),
      'invalid catalogue feedback',
    );
    assert.equal(
      (
        await db.owner.query(
          'SELECT count(*)::int AS n FROM procurement.inbound_catalogue_option WHERE length(label)>128',
        )
      ).rows[0].n,
      0,
    );
    await a.click('#logout');
    await a.wait('#username');
    await a.value('#username', 'receipt.act-wh');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await a.wait('#show-receive');
    await a.click('#show-receive');
    await a.click('#receive-add-unit');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "[...document.querySelectorAll('#receiving-panel select[id^=materialTypeOptionId-] option')].some(o=>o.textContent==='UAT-PAGE-000')",
        ),
      'receiving material catalogue',
    );
    const material = await cdp.evaluate(
      "(()=>{const e=document.querySelector('#receiving-panel select[id^=materialTypeOptionId-]');const option=[...e.options].find(o=>o.textContent==='UAT-PAGE-000');e.value=option.value;e.dispatchEvent(new Event('change',{bubbles:true}));return e.selectedOptions[0].textContent;})()",
    );
    assert.equal(material, 'UAT-PAGE-000');
    console.log(
      'PASS catalogue UI pagination, duplicate/invalid/unavailable feedback, recovery and receiving material selection without submission',
    );
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});

await withDatabase(async (db) => {
  const h = await salesBrowserHarness(db);
  let browser;
  try {
    const account = (
      await db.owner.query("SELECT account_id FROM identity.account WHERE username='sales.first'")
    ).rows[0].account_id;
    for (let i = 0; i < 12; i++) {
      const id = randomUUID();
      await db.owner.query(
        'INSERT INTO sales.customer(installation_id,authority_scope,customer_id,display_name,customer_code) VALUES($1,$1,$2,$3,$4)',
        [
          installation,
          id,
          `UAT Customer ${String(i).padStart(2, '0')}`,
          `UAT-PAGE-${String(i).padStart(2, '0')}`,
        ],
      );
      await db.owner.query(
        "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,'ACT-SALES',$3)",
        [installation, account, id],
      );
    }
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    await a.wait('#username');
    await a.value('#username', 'sales.first');
    await a.value('#password', 'synthetic sales individual password');
    await a.click('#login-form button');
    await a.wait('#role');
    await a.value('#role', 'ACT-SALES', 'change');
    await a.wait('#sales-customer-search');
    await cdp.evaluate(
      `(()=>{const original=window.fetch;window.__uatWrites=[];window.fetch=async(path,init)=>{const response=await original(path,init);if(String(path).endsWith('/sales/v1/commands'))window.__uatWrites.push(response.status);return response;};})()`,
    );
    await a.value('#sales-page-size', '10', 'change');
    await a.wait('#sales-next-page');
    const first = await cdp.evaluate(
      "[...document.querySelectorAll('.sales-customers li strong')].map(e=>e.textContent)",
    );
    assert.equal(first.length, 10);
    await a.click('#sales-next-page');
    await p5aUntil(async () => {
      const next = await cdp.evaluate(
        "[...document.querySelectorAll('.sales-customers li strong')].map(e=>e.textContent)",
      );
      return next.length > 0 && !first.includes(next[0]);
    }, 'customer second page');
    const next = await cdp.evaluate(
      "[...document.querySelectorAll('.sales-customers li strong')].map(e=>e.textContent)",
    );
    assert.ok(next.every((x) => !first.includes(x)));
    await a.value('#sales-customer-search', 'UAT Customer 00');
    await a.click('#sales-panel .sales-filters button[type=submit]');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('.sales-customers')?.textContent.includes('UAT Customer 00')",
        ),
      'customer search after paging',
    );
    await cdp.evaluate(
      `(()=>{const original=window.fetch;let fail=true;window.fetch=(path,init)=>{if(fail&&String(path).endsWith('/sales/v1/customers/query')){fail=false;return Promise.resolve(new Response('{}',{status:503,headers:{'content-type':'application/json'}}));}return original(path,init);};window.__uatRestore=()=>{window.fetch=original;};})()`,
    );
    await a.click('#sales-refresh');
    await p5aUntil(
      () =>
        cdp.evaluate("document.querySelector('#sales-status')?.classList.contains('sales-error')"),
      'customer unavailable feedback',
    );
    await cdp.evaluate('window.__uatRestore()');
    await a.click('#sales-refresh');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('.sales-customers')?.textContent.includes('UAT Customer 00')",
        ),
      'customer recovery',
    );
    await a.click('#sales-create-customer');
    await a.value('#sales-customer-name', 'Duplicate customer');
    await a.value('#sales-customer-code', 'UAT-PAGE-00');
    await a.click('#sales-save-customer');
    await p5aUntil(
      () => cdp.evaluate('window.__uatWrites.length===1'),
      'duplicate customer response',
    );
    assert.equal(await cdp.evaluate('window.__uatWrites[0]'), 422);
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#message')?.dataset.kind==='error' || document.querySelector('#sales-status')?.dataset.kind==='error'",
        ),
      'duplicate customer feedback',
    );
    assert.equal(
      (
        await db.owner.query(
          "SELECT count(*)::int AS n FROM sales.customer WHERE customer_code='UAT-PAGE-00'",
        )
      ).rows[0].n,
      1,
    );
    console.log(
      'PASS customer UI pagination, filtered search, duplicate/unavailable feedback and recovery',
    );
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
