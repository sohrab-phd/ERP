import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  mesBrowserHarness,
  mesInventory,
} from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { productionCommand } from '../../apps/backend/dist/tests/support/production-harness.js';
import { completed, installation } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

const base = resolve('artifacts/tests/uat16-chromium');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await withDatabase(async (db) => {
  const h = await mesBrowserHarness(db);
  let browser;
  try {
    const account = (
      await db.owner.query(
        'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
        [installation, 'sales.mes-punch'],
      )
    ).rows[0].account_id;
    completed(
      await h.run(
        productionCommand('SetStationResponsibility', randomUUID(), {
          station: 'PUNCH',
          operatorAccountId: account,
          expectedAssignmentId: null,
        }),
      ),
      'accepted',
    );
    const f = await h.released(['PUNCH'], 'UAT16-CHROMIUM-5000', '5000', '3200');
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp),
      errors = [];
    cdp.on('Runtime.exceptionThrown', (event) =>
      errors.push(event.exceptionDetails.exception?.description ?? event.exceptionDetails.text),
    );
    async function login(username) {
      await a.wait('#username');
      await a.value('#username', username);
      await a.value('#password', 'synthetic sales individual password');
      await a.click('#login-form button');
      await a.wait('#show-execution');
      await a.click('#show-execution');
      await p5aUntil(
        () =>
          cdp.evaluate(
            "document.querySelector('#conversion-workbench')?.hidden===false && document.querySelector('#conversion-workbench').getAttribute('aria-busy')==='false'",
          ),
        'conversion workbench',
      );
    }
    async function success() {
      try {
        await p5aUntil(
          () =>
            cdp.evaluate(
              "document.querySelector('#conversion-status')?.textContent.includes('درخواست ثبت شد')",
            ),
          'conversion accepted',
        );
      } catch (error) {
        console.log(
          'conversion browser diagnostic',
          await cdp.evaluate(
            "JSON.stringify({status:document.querySelector('#conversion-status')?.textContent,message:document.querySelector('#message')?.textContent,invalid:Array.from(document.querySelectorAll('#conversion-workbench input:invalid')).map(e=>({id:e.id,reason:e.validationMessage})),errors:window.__errors})",
          ),
        );
        const screenshot = await cdp.call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(output, 'failure.png'), Buffer.from(screenshot.data, 'base64'));
        throw error;
      }
    }
    async function logout() {
      await a.click('#logout');
      await a.wait('#username');
    }
    await login('sales.plan-org');
    await a.value('#conversion-opening-customer', h.people.customerId);
    await a.value('#conversion-opening-order', f.orderId);
    await a.value('#conversion-opening-coil', f.source.unitId);
    await a.click('#conversion-opening button[type="submit"]');
    await success();
    console.log(
      'PASS manager explicitly confirms actual coil opening against real customer production order',
    );
    const operator = await h.app.identity.context(
        h.people.tokens.get('mes-punch'),
        'ACT-OP',
        h.people.customerId,
      ),
      op = f.operations[0].id;
    completed(
      await h.run(productionCommand('BeginStationInstruction', op, { revision: 1 }), operator),
      'accepted',
    );
    completed(
      await h.run(
        productionCommand('ConfirmStationInstruction', op, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '3200' }],
          output: { kg: '3200' },
        }),
        operator,
      ),
      'accepted',
    );
    assert.equal((await mesInventory(db, f.source.unitId)).kg, '1800');
    await db.owner.query(
      "UPDATE identity.role_grant SET customer_scope='' WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-OP'",
      [installation, account],
    );
    await a.click('#conversion-workbench > button');
    try {
      await p5aUntil(
        () =>
          cdp.evaluate(
            `Array.from(document.querySelector('#conversion-coil').options).some(o=>o.value===${JSON.stringify(f.source.unitId)})`,
          ),
        'opened coil list',
      );
    } catch (error) {
      console.log(
        'opened-coil diagnostic',
        await cdp.evaluate(
          "JSON.stringify({status:document.querySelector('#conversion-status')?.textContent,message:document.querySelector('#message')?.textContent,coils:document.querySelector('#conversion-coil')?.textContent,root:document.querySelector('#conversion-workbench')?.hidden})",
        ),
      );
      console.log(
        'opened rows',
        (await db.runtime.query('SELECT coil_id FROM inventory.opened_coil')).rows,
      );
      throw error;
    }
    await a.value('#conversion-coil', f.source.unitId, 'change');
    await a.value('#conversion-station', 'PUNCH', 'change');
    await a.value('#conversion-input-kg', '1800');
    await a.value('#conversion-location', f.destination);
    await a.click('#conversion-issue button[type="submit"]');
    await success();
    const instruction = (
      await db.runtime.query(
        'SELECT instruction_id FROM inventory.conversion_instruction WHERE coil_id=$1',
        [f.source.unitId],
      )
    ).rows[0].instruction_id;
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('#conversion-issue').textContent.includes('دستور تولید جدید نیاز ندارد')",
      ),
      true,
    );
    console.log(
      'PASS manager issues independent inventory conversion without customer or Production Order',
    );
    await logout();
    await login('sales.mes-punch');
    const prefix = '#conversion-' + instruction;
    await a.wait(prefix + '-report');
    await a.value(prefix + '-sheet-1-kg', '1000.5');
    assert.equal(
      await cdp.evaluate(
        `document.querySelector(${JSON.stringify(prefix + '-sheet-1-kg')}).checkValidity()`,
      ),
      false,
    );
    await a.value(prefix + '-sheet-1-kg', '1000');
    for (const [key, value] of Object.entries({
      length: '6000',
      width: '1000',
      thickness: '1',
      date: '2026-12-28',
    }))
      await a.value(prefix + '-sheet-1-' + key, value);
    await a.click(prefix + '-add-sheet');
    for (const [key, value] of Object.entries({
      kg: '750',
      length: '4500',
      width: '1000',
      thickness: '1',
      date: '2026-12-28',
    }))
      await a.value(prefix + '-sheet-2-' + key, value);
    await a.value(prefix + '-remainder', '50');
    await a.click(prefix + '-report button[type="submit"]');
    await success();
    assert.equal(
      (await mesInventory(db, f.source.unitId)).kg,
      '1800',
      'No stock posting before manager decision',
    );
    console.log(
      'PASS assigned operator reports separate actual sheet weights, dimensions and cutting date',
    );
    await logout();
    await login('sales.plan-org');
    await a.wait(prefix + '-classify');
    await a.value(prefix + '-residual', '30');
    await a.value(prefix + '-scrap', '20');
    await a.click(prefix + '-classify button[type="submit"]');
    await success();
    assert.equal((await mesInventory(db, f.source.unitId)).kg, '0');
    const units = (
      await db.runtime.query(
        'SELECT kind,sum(kg)::text AS kg FROM inventory.conversion_fact WHERE coil_id=$1 GROUP BY kind ORDER BY kind',
        [f.source.unitId],
      )
    ).rows;
    assert.deepEqual(
      new Map(units.map((row) => [row.kind, row.kg])),
      new Map([
        ['CONSUMPTION', '1800'],
        ['SHEET', '1750'],
        ['RESIDUAL', '30'],
        ['SCRAP', '20'],
      ]),
    );
    const sheets = (
      await db.runtime.query(
        'SELECT unit_id,sequence,kg::text AS kg FROM inventory.conversion_sheet WHERE coil_id=$1 ORDER BY sequence',
        [f.source.unitId],
      )
    ).rows;
    assert.deepEqual(
      sheets.map((sheet) => sheet.kg),
      ['1000', '750'],
    );
    assert.equal(new Set(sheets.map((sheet) => sheet.unit_id)).size, 2);
    assert.deepEqual(
      sheets.map((sheet) => sheet.sequence),
      [1, 2],
    );
    assert.deepEqual(errors, []);
    assert.equal(
      await cdp.evaluate(
        "Array.from(document.querySelectorAll('.conversion-instruction bdi')).some(e=>e.dir==='ltr' && e.textContent==='2026-12-28')",
      ),
      true,
    );
    const shot = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(output, 'manager-completed.png'), Buffer.from(shot.data, 'base64'));
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 768,
      height: 1024,
      deviceScaleFactor: 1,
      mobile: false,
    });
    assert.equal(
      await cdp.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),
      true,
    );
    const tablet = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(output, 'manager-tablet.png'), Buffer.from(tablet.data, 'base64'));
    writeFileSync(
      join(output, 'receipt.json'),
      JSON.stringify(
        {
          complete: true,
          browser: browser.version,
          scenario: {
            originalKg: '5000',
            customerKg: '3200',
            conversionKg: '1800',
            sheetsKg: '1750',
            residualKg: '30',
            scrapKg: '20',
          },
          sheetIdentities: sheets.length,
          runtimeErrors: errors,
        },
        null,
        2,
      ),
    );
    console.log(
      'PASS manager classification posts 1750 kg individually measured sheets, 30 kg residual, 20 kg scrap; exact zero unaccounted weight',
    );
  } finally {
    await browser?.close();
    await h.close();
  }
});
