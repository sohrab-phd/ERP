import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {withDatabase} from '../../apps/backend/dist/tests/support/database-fixture.js';
import {browserHarness,browserTestPassword} from '../../apps/backend/dist/tests/support/browser-harness.js';
import {installation} from '../../apps/backend/dist/tests/support/receipt-harness.js';
import {validateTestDatabase} from '../db/reset-test.mjs';
import {p5aActions,p5aUntil,startP5aBrowser} from './p5a-chromium.mjs';
assert.equal(process.platform,'win32'); assert.equal(process.versions.node,'24.21.0');
await validateTestDatabase(); const output=resolve('artifacts/tests/man0202a-catalogue'); mkdirSync(output,{recursive:true});
await withDatabase(async db=>{const h=await browserHarness(db);let browser;try{
 for(let i=0;i<102;i++){const id='00000000-0000-4000-8000-'+i.toString(16).padStart(12,'0');await db.owner.query('INSERT INTO procurement.inbound_catalogue_option(installation_id,authority_scope,option_id,binding,catalogue_kind,label,issuer,subject,actor_role,request_id,idempotency_key) VALUES($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[installation,id,'fixture','MATERIAL_TYPE',`PAGE-${String(i).padStart(3,'0')}`,'fixture',randomUUID(),'ACT-PROC',randomUUID(),randomUUID()]);}
 browser=await startP5aBrowser(h.origin,output,{attachOwnerBrowser:false});const {cdp}=browser,a=p5aActions(cdp);
 await a.wait('#username');await a.value('#username','receipt.act-proc');await a.value('#password',browserTestPassword);await a.click('#login-form button');await a.wait('#procurement-rail button[data-panel="catalogue-panel"]');await a.click('#procurement-rail button[data-panel="catalogue-panel"]');
 await p5aUntil(()=>cdp.evaluate("document.querySelector('#catalogue-options')?.textContent.includes('PAGE-000')"),'first page');
 assert.equal(await cdp.evaluate("document.querySelectorAll('#catalogue-options tbody tr').length"),100);assert.equal(await cdp.evaluate("document.querySelector('#catalogue-options').textContent.includes('فهرست کامل نیست')"),true);
 await a.click('#catalogue-options button'); await p5aUntil(()=>cdp.evaluate("document.querySelector('#catalogue-options').textContent.includes('PAGE-101')"),'second page');
 for(const [kind,label] of [['QUALITY_GRADE','ISO-Q-MAN0202'],['COLOR','ISO-C-MAN0202']]){await a.click(`#catalogue-tab-${kind}`);assert.equal(await cdp.evaluate(`document.querySelector('#catalogue-tab-${kind}').getAttribute('aria-selected')`),'true');await a.value('#catalogue-label',label);await a.click('#catalogue-form button[type=submit]');await p5aUntil(async()=> (await db.owner.query('SELECT 1 FROM procurement.inbound_catalogue_option WHERE catalogue_kind=$1 AND label=$2',[kind,label])).rowCount===1,'new catalogue value');await p5aUntil(()=>cdp.evaluate("!document.querySelector('#catalogue-fields').disabled"),'write settled');}
 await a.click('#catalogue-tab-MATERIAL_TYPE');await cdp.evaluate(`(()=>{const original=window.fetch;window.__restore=()=>window.fetch=original;window.fetch=(path,init)=>String(path).endsWith('/purchasing/inbound-catalogues/query')?Promise.resolve(new Response('{}',{status:503,headers:{'content-type':'application/json'}})):original(path,init);})()`);await a.click('#refresh-catalogues');await p5aUntil(()=>cdp.evaluate("document.querySelector('#catalogue-options').textContent.includes('دریافت مقادیر انجام نشد')"),'error state');await cdp.evaluate('window.__restore()');await a.click('#refresh-catalogues');await p5aUntil(()=>cdp.evaluate("document.querySelector('#catalogue-options').textContent.includes('PAGE-000')"),'refresh recovery');
 await cdp.evaluate("document.querySelector('#catalogue-tab-MATERIAL_TYPE').focus();document.querySelector('#refresh-catalogues').click()");await p5aUntil(()=>cdp.evaluate("!document.querySelector('#refresh-catalogues').disabled"),'focus refresh settled');assert.equal(await cdp.evaluate("document.activeElement?.id"),'catalogue-tab-MATERIAL_TYPE');
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:375,height:800,deviceScaleFactor:1,mobile:false});assert.equal(await cdp.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),true);
 console.log(JSON.stringify({complete:true,checks:['tabs','partial page and next page','independent add','error and retry','375px']}));
 }finally{await browser?.close();await h.app.stop();}});
