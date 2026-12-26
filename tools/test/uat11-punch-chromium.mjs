import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import {
  mesBrowserHarness,
  mesFacts,
  mesInventory,
} from '../../apps/backend/dist/tests/support/mes-browser-harness.js';
import { productionCommand } from '../../apps/backend/dist/tests/support/production-harness.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { validateTestDatabase } from '../db/reset-test.mjs';
import { p5aActions, p5aUntil, startP5aBrowser } from './p5a-chromium.mjs';

await validateTestDatabase();
const base = resolve('artifacts/tests/uat11-punch');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await withDatabase(async (db) => {
  const h = await mesBrowserHarness(db);
  let browser;
  try {
    await h.people.person('uat11-admin', 'ACT-SEC');
    await db.owner.query(
      "UPDATE identity.role_grant SET authority_scope_id=installation_id WHERE actor_role='ACT-SEC'",
    );
    const admin = h.people.tokens.get('uat11-admin');
    const initial = 'synthetic initial passphrase';
    const personal = 'synthetic personal passphrase';
    const user = await h.app.identity.createAccount(admin, {
      username: 'operator.new.person',
      displayName: 'اپراتور آزمون',
      password: initial,
    });
    await h.app.identity.setGrant(admin, {
      accountId: user.accountId,
      actorRole: 'ACT-OP',
      enabled: true,
    });
    const first = (await h.app.identity.login('operator.new.person', initial)).token;
    await h.app.identity.changePassword(first, { currentPassword: initial, newPassword: personal });
    const operator = (await h.app.identity.login('operator.new.person', personal)).token;
    const context = await h.app.identity.context(operator, 'ACT-OP', h.people.customerId);
    const f = await h.released(['PUNCH'], 'UAT11-SYNTHETIC', '500', '110');
    const assignment = () =>
      h.run(
        productionCommand('SetStationResponsibility', randomUUID(), {
          station: 'PUNCH',
          operatorAccountId: user.accountId,
          expectedAssignmentId: null,
        }),
      );
    completed(await assignment(), 'rejected');
    await h.app.identity.setOperatorStation(admin, {
      accountId: user.accountId,
      station: 'PUNCH',
      enabled: true,
    });
    completed(await assignment(), 'accepted');
    assert.equal(await h.app.identity.operatorStationAllowed(context, 'PUNCH'), true);
    browser = await startP5aBrowser(h.origin, output, { attachOwnerBrowser: false });
    const { cdp } = browser,
      a = p5aActions(cdp);
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 768,
      height: 1024,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await a.wait('#username');
    await a.value('#username', 'operator.new.person');
    await a.value('#password', personal);
    await a.click('#login-form button');
    await a.wait('#p5b-tab-ready');
    await a.click('#p5b-tab-ready');
    await a.wait('#p5b-work-' + f.operations[0].id);
    await a.click('#p5b-work-' + f.operations[0].id);
    await a.wait('#p5b-begin');
    assert.equal(
      await cdp.evaluate(
        "document.documentElement.dir==='rtl' && document.documentElement.scrollWidth<=innerWidth+1",
      ),
      true,
    );
    const detail = await cdp.evaluate("document.querySelector('#execution-panel').innerText");
    assert.ok(detail.includes('UAT11-SYNTHETIC'));
    assert.ok(detail.includes('500'));
    await a.click('#p5b-begin');
    await a.wait('#p5b-result');
    completed(
      await h.run(
        productionCommand('ConfirmStationInstruction', f.operations[0].id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          output: { kg: '109.5' },
          scrap: [{ sourceUnitId: f.source.unitId, kg: '0.5' }],
        }),
        context,
      ),
      'rejected',
    );
    assert.deepEqual(await mesFacts(db, f.orderId), []);
    await a.click('#p5b-result');
    await a.wait('#p5b-review-result');
    await a.click('#p5b-review-result');
    assert.equal(
      await cdp.evaluate("document.querySelector('[aria-invalid=true]')?.id"),
      'p5b-actual-input-' + f.source.unitId,
    );
    await a.value('#p5b-actual-input-' + f.source.unitId, '110');
    await a.value('#p5b-actual-output', '100');
    await a.value('#p5b-actual-pieces', '1.5');
    await a.click('#p5b-review-result');
    assert.equal(
      await cdp.evaluate("document.querySelector('[aria-invalid=true]')?.id"),
      'p5b-actual-pieces',
    );
    await a.value('#p5b-actual-pieces', '10');
    await a.click('#p5b-review-result');
    assert.equal(
      await cdp.evaluate("document.querySelector('[aria-invalid=true]')?.id"),
      'p5b-actual-output',
    );
    await a.click('#p5b-has-remainder-' + f.source.unitId);
    await a.value('#p5b-actual-remainder-' + f.source.unitId, '7');
    await a.click('#p5b-has-scrap-' + f.source.unitId);
    await a.value('#p5b-actual-scrap-' + f.source.unitId, '3');
    await a.click('#p5b-review-result');
    await a.wait('#p5b-confirm');
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('#execution-panel').innerText.includes('تراز وزن برقرار نیست')",
      ),
      false,
    );
    assert.equal(
      await cdp.evaluate(
        "document.querySelector('#execution-panel').innerText.includes('تعداد قطعات واقعی')",
      ),
      true,
    );
    const shot = await cdp.call('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    writeFileSync(join(output, 'punch-review.png'), Buffer.from(shot.data, 'base64'));
    await a.click('#p5b-confirm');
    await p5aUntil(
      async () =>
        (
          await db.owner.query('SELECT state FROM production.operation WHERE operation_id=$1', [
            f.operations[0].id,
          ])
        ).rows[0].state === 'COMPLETED',
      'Punch completion',
    );
    const facts = await mesFacts(db, f.orderId);
    assert.deepEqual(
      new Map(facts.map(({ kind, data }) => [kind, data.kg])),
      new Map([
        ['CONSUMPTION', '110'],
        ['OUTPUT', '100'],
        ['RESIDUAL', '7'],
        ['SCRAP', '3'],
      ]),
    );
    assert.equal((await mesInventory(db, f.source.unitId)).kg, '390');
    const outputId = facts.find((fact) => fact.kind === 'OUTPUT').data.unitId;
    assert.equal((await mesInventory(db, outputId)).kg, '100');
    const reconciliation = await db.owner.query(
      `SELECT b.on_hand = sum(l.on_hand_delta) AS matches FROM inventory.balance b JOIN inventory.ledger l USING (installation_id,authority_scope,unit_id) WHERE b.unit_id=ANY($1::uuid[]) GROUP BY b.unit_id,b.on_hand`,
      [[f.source.unitId, outputId]],
    );
    assert.equal(reconciliation.rowCount, 2);
    assert.ok(reconciliation.rows.every((row) => row.matches));
    const evidence = await db.owner.query(
      `SELECT command,principal_subject,occurred_at FROM kernel.audit_event WHERE command IN ('BeginStationInstruction','ConfirmStationInstruction') AND event_kind='AUD-CMD-ACCEPTED' AND principal_subject=$1 ORDER BY occurred_at`,
      [context.principal.subject],
    );
    assert.deepEqual(
      evidence.rows.map((row) => row.command),
      ['BeginStationInstruction', 'ConfirmStationInstruction'],
    );
    assert.ok(evidence.rows.every((row) => row.occurred_at instanceof Date));
    const sourceEvidence = await db.owner.query(
      `SELECT count(*)::int AS n FROM production.source_fact WHERE operation_id=$1 AND subject=$2 AND occurred_at IS NOT NULL`,
      [f.operations[0].id, context.principal.subject],
    );
    assert.equal(sourceEvidence.rows[0].n, 4);
    const sales = h.client('sales.first');
    await sales.login();
    for (const [direction, root] of [
      ['forward', f.source.unitId],
      ['backward', outputId],
    ]) {
      const response = await sales.call(
        `/genealogy/${direction}/unit/${root}`,
        undefined,
        h.people.customerId,
        { 'x-erp-role': 'ACT-SALES' },
      );
      assert.equal(response.status, 200);
      const trace = (await response.json()).data;
      assert.ok(trace.nodes.some((node) => node.id === f.source.unitId));
      assert.ok(trace.nodes.some((node) => node.id === outputId));
      assert.ok(trace.edges.some((edge) => edge.kind === 'OUTPUT' && edge.kg === '100'));
    }
    console.log(
      'UAT-11 newly administered operator, tablet result, validation and measured material facts passed; evidence: ' +
        output,
    );
  } finally {
    if (browser) await browser.close();
    await h.close();
  }
});
