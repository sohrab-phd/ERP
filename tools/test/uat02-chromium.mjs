import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  browserHarness,
  browserTestPassword,
} from '../../apps/backend/dist/tests/support/browser-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.versions.node, '24.21.0');
await validateTestDatabase();
const output = resolve('artifacts/tests/uat-02/browser');
mkdirSync(output, { recursive: true });
await withDatabase(async (db) => {
  const h = await browserHarness(db);
  let browser;
  try {
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    await a.wait('#username');
    await a.value('#username', 'receipt.act-proc');
    await a.value('#password', browserTestPassword);
    await a.click('#login-form button');
    await a.wait('#show-catalogues');
    await a.click('#show-catalogues');
    assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
    assert.equal(
      await cdp.evaluate("document.querySelector('#catalogue-label').checkValidity()"),
      false,
    );
    for (const [kind, label] of [
      ['MATERIAL_TYPE', 'UAT02-MAT'],
      ['QUALITY_GRADE', 'UAT02-GRADE'],
      ['COLOR', 'UAT02-COLOR'],
    ]) {
      await a.value('#catalogue-kind', kind, 'change');
      await a.value('#catalogue-label', label);
      await a.click('#catalogue-form button[type=submit]');
      await p5aUntil(
        async () =>
          (
            await db.owner.query(
              'SELECT 1 FROM procurement.inbound_catalogue_option WHERE catalogue_kind=$1 AND label=$2',
              [kind, label],
            )
          ).rowCount === 1,
        'catalogue write',
      );
      await p5aUntil(
        () => cdp.evaluate(`!document.querySelector('#catalogue-fields').disabled`),
        'catalogue unlock',
      );
    }
    await a.click('#refresh-catalogues');
    await p5aUntil(
      () =>
        cdp.evaluate(
          "document.querySelector('#catalogue-options').textContent.includes('UAT02-COLOR')",
        ),
      'catalogue refresh',
    );
    console.log(
      'PASS actual Chromium RTL catalogue creation, required field and refresh for all three kinds',
    );
  } finally {
    await browser?.close();
    await h.app.stop();
  }
});
