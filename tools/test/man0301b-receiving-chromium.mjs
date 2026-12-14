import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdirSync} from 'node:fs';
import {withDatabase} from '../../apps/backend/dist/tests/support/database-fixture.js';
import {browserHarness,browserTestPassword} from '../../apps/backend/dist/tests/support/browser-harness.js';
import {validateTestDatabase} from '../db/reset-test.mjs';
import {p5aActions,p5aUntil,startP5aBrowser} from './p5a-chromium.mjs';
await validateTestDatabase(); mkdirSync(resolve('artifacts/tests/man0301a-receiving'),{recursive:true});
await withDatabase(async db=>{const h=await browserHarness(db);let browser;try{
 browser=await startP5aBrowser(h.origin,resolve('artifacts/tests/man0301a-receiving'),{attachOwnerBrowser:false});const {cdp}=browser,a=p5aActions(cdp);
 await a.wait('#username');await a.value('#username','receipt.act-wh');await a.value('#password',browserTestPassword);await a.click('#login-form button');await a.wait('#show-receive');await a.click('#show-receive');await a.wait('#receive-arrivalDateJalali');
 const input='#receive-arrivalDateJalali';assert.equal(await cdp.evaluate(`document.querySelector('${input}').value`),'');
 await cdp.evaluate(`document.querySelector('${input}').focus()`);await cdp.call('Input.insertText',{text:'1403-12-30'});assert.equal(await cdp.evaluate(`document.querySelector('${input}').value`),'');
 assert.equal(await cdp.evaluate(`(()=>{const e=new Event('paste',{cancelable:true,bubbles:true});return !document.querySelector('${input}').dispatchEvent(e)})()`),true);
 await cdp.evaluate(`document.querySelector('${input}').closest('.jalali-calendar-field').querySelector('.jalali-calendar-trigger').click()`);await a.value('#jalali-calendar-year','1403','change');await a.value('#jalali-calendar-month','12','change');await a.click('#arrival-jalali-calendar .jalali-calendar-day[data-date="1403-12-30"]');assert.equal(await cdp.evaluate(`document.querySelector('${input}').value`),'1403-12-30');
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:375,height:800,deviceScaleFactor:1,mobile:false});await cdp.evaluate(`document.querySelector('${input}').closest('.jalali-calendar-field').querySelector('.jalali-calendar-trigger').click()`);assert.equal(await cdp.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),true);
 console.log(JSON.stringify({complete:true,checks:['receiving no default','typing/paste blocked','leap date selected','375px']}));
}finally{await browser?.close();await h.app.stop()}});
