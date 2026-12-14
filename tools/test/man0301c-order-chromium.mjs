import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output=resolve('artifacts/tests/man0301c-order');
mkdirSync(output,{recursive:true});
await withDatabase(async db=>{
  const h=await browserHarness(db); let browser;
  try {
    browser=await startP5aBrowser(h.origin,output,{attachOwnerBrowser:false});
    const {cdp}=browser,a=p5aActions(cdp);
    await a.wait('#username'); await a.value('#username','receipt.act-proc');
    await a.value('#password',browserTestPassword); await a.click('#login-form button');
    await p5aUntil(()=>cdp.evaluate("!!document.querySelector('#procurement-rail')?.getClientRects().length && !!document.querySelector('#procurement-dashboard')?.getClientRects().length"),'Procurement dashboard unavailable');
    assert.equal(await cdp.evaluate('document.documentElement.dir'),'rtl');
    await a.click('#procurement-rail button[data-panel="register-panel"]');
    await p5aUntil(()=>cdp.evaluate("!!document.querySelector('#register-panel')?.getClientRects().length"),'Register unavailable');
    assert.equal(await cdp.evaluate("document.querySelector('#lines fieldset:first-child .order-item-remove').hidden"),true);
    assert.equal(await cdp.evaluate("document.querySelectorAll('#order-summary > div').length"),3);
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('.order-header-grid')).gridTemplateColumns.split(' ').length"),2);
    writeFileSync(join(output,'order-form.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await a.click('#order-date');
    await p5aUntil(()=>cdp.evaluate("!!document.querySelector('dialog[open]')"),'Calendar unavailable');
    writeFileSync(join(output,'calendar.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await a.value('#lines fieldset:first-child [name="unitWeightKg"]','9007199254740993');
    await a.value('#lines fieldset:first-child [name="orderedUnitCount"]','3');
    assert.equal(await cdp.evaluate("document.querySelector('#order-summary').textContent.includes('27021597764222979')"),true);
    await a.click('#add-line');
    assert.equal(await cdp.evaluate("document.querySelector('#order-summary').textContent.includes('اطلاعات کامل نیست')"),true);
    await a.value('#lines fieldset:nth-child(2) [name="unitWeightKg"]','5');
    await a.value('#lines fieldset:nth-child(2) [name="orderedUnitCount"]','2');
    assert.equal(await cdp.evaluate("document.querySelector('#order-summary').textContent.includes('27021597764222989')"),true);
    await a.click('#lines fieldset:nth-child(2) .order-item-remove');
    assert.equal(await cdp.evaluate("document.querySelector('#lines fieldset:first-child [name=unitWeightKg]').value"),'9007199254740993');
    writeFileSync(join(output,'desktop.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png'})).data,'base64'));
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
