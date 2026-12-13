import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';
import { optionCommand, orderCommand } from '../../apps/backend/dist/tests/support/inbound-harness.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output=resolve('artifacts/tests/man0201b-procurement');
mkdirSync(output,{recursive:true});
await withDatabase(async db=>{
  const h=await browserHarness(db); let browser;
  try {
    const actor=await h.app.identity.context(h.people.tokens.get('ACT-PROC'),'ACT-PROC');
    const option=optionCommand('MATERIAL_TYPE','کلاف آزمایش داشبورد');
    completed(await h.app.command(JSON.stringify(option),actor),'accepted');
    const order=orderCommand(option.target.id);
    browser=await startP5aBrowser(h.origin,output,{attachOwnerBrowser:false});
    const {cdp}=browser,a=p5aActions(cdp);
    await a.wait('#username'); await a.value('#username','receipt.act-proc');
    await a.value('#password',browserTestPassword); await a.click('#login-form button');
    await p5aUntil(()=>cdp.evaluate("!!document.querySelector('#procurement-rail')?.getClientRects().length && !!document.querySelector('#procurement-dashboard')?.getClientRects().length"),'Procurement dashboard unavailable');
    assert.equal(await cdp.evaluate('document.documentElement.dir'),'rtl');
    await p5aUntil(()=>cdp.evaluate("document.querySelector('#procurement-dashboard-data')?.textContent.includes('سفارشی برای نمایش وجود ندارد')"),'Empty state unavailable');
    assert.equal(await cdp.evaluate("document.querySelectorAll('#procurement-dashboard-data .procurement-kpi').length"),2);
    completed(await h.app.command(JSON.stringify(order),actor),'accepted');
    await a.click('#procurement-rail button[data-panel="procurement-dashboard"]');
    await p5aUntil(()=>cdp.evaluate("document.querySelectorAll('#procurement-dashboard-data .procurement-kpi').length === 2 && document.querySelectorAll('.procurement-recent-table tbody tr').length > 0"),'Real dashboard data unavailable');
    assert.deepEqual(await cdp.evaluate("[...document.querySelectorAll('.procurement-kpi strong')].map(e=>e.textContent)"),['۱','۱']);
    assert.equal(await cdp.evaluate("document.querySelector('.procurement-recent-table').textContent.includes('PO-۱۲')"),true);
    const rail=await cdp.evaluate("(()=>{const e=document.querySelector('#procurement-rail'),r=e.getBoundingClientRect();return {height:r.height,viewport:innerHeight,overflow:getComputedStyle(e).overflowY}})()");
    assert.ok(rail.height<=rail.viewport+2 && ['auto','scroll'].includes(rail.overflow),JSON.stringify(rail));
    writeFileSync(join(output,'desktop.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await a.click('.procurement-recent-table tbody tr button');
    await p5aUntil(()=>cdp.evaluate("!!document.querySelector('#lookup-panel')?.getClientRects().length"),'Recent order detail did not open');
    await cdp.evaluate(`(()=>{const original=window.fetch;let fail=true;window.fetch=(...args)=>{if(fail && String(args[0]).includes('/purchasing/receiving/orders/list')){fail=false;return Promise.reject(new TypeError('Synthetic dashboard read failure'));}return original(...args)}})()`);
    await a.click('#procurement-rail button[data-panel="procurement-dashboard"]');
    await p5aUntil(()=>cdp.evaluate("document.querySelector('#procurement-dashboard-data')?.textContent.includes('اطلاعات سفارش‌ها دریافت نشد')"),'Error state unavailable');
    assert.equal(await cdp.evaluate("document.querySelectorAll('#procurement-dashboard-data .procurement-kpi').length"),0);
    await a.click('#procurement-dashboard-data button');
    await p5aUntil(()=>cdp.evaluate("document.querySelectorAll('#procurement-dashboard-data .procurement-kpi').length===2"),'Retry did not recover');
    for (const panel of ['register-panel','lookup-panel','catalogue-panel','purchase-evidence-panel']) {
      await a.click(`#procurement-rail button[data-panel="${panel}"]`);
      await p5aUntil(()=>cdp.evaluate(`!!document.querySelector('#${panel}')?.getClientRects().length`),`Panel ${panel} unavailable`);
    }
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:375,height:800,deviceScaleFactor:1,mobile:false});
    assert.equal(await cdp.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),true);
    writeFileSync(join(output,'mobile.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await a.click('#logout');
    await p5aUntil(()=>cdp.evaluate("!!document.querySelector('#username')?.getClientRects().length && !document.querySelector('#login-fields').disabled"),'Logout not complete');
    await a.value('#username','receipt.act-sec'); await a.value('#password',browserTestPassword); await a.click('#login-form button');
    await p5aUntil(()=>cdp.evaluate("!!document.querySelector('#admin-nav-dashboard')?.getClientRects().length"),'Administrator navigation unavailable');
    assert.equal(await cdp.evaluate("document.body.classList.contains('procurement-workspace')"),false);
    assert.equal(await cdp.evaluate("!!document.querySelector('#procurement-rail')?.getClientRects().length"),false);
    console.log(JSON.stringify({complete:true,checks:['procurement navigation','desktop and mobile reflow','admin workspace unchanged']}));
  } finally {await browser?.close(); await h.app.stop();}
});
