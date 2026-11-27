import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { optionCommand } from '../../apps/backend/dist/tests/support/inbound-harness.js';
import { completed } from '../../apps/backend/dist/tests/support/receipt-harness.js';
import { request } from '../../apps/backend/dist/tests/support/synthetic-command.js';
import { p5aUntil } from './p5a-chromium.mjs';

const receivingPanel = '#receiving-panel';
const receiptReview = '#receive-review';
export const receiptField = (prefix) => `${receivingPanel} :is(input,select)[id^="${prefix}"]`;

export async function receiptStock(db, code) {
  return (
    await db.query(
      `SELECT src.unit_id AS id,b.on_hand::text AS kg,(b.on_hand-b.reserved)::text AS available,
        COUNT(*)::int AS effects,SUM(l.on_hand_delta)::text AS posted
       FROM inventory.inbound_unit_origin src
       JOIN inventory.balance b USING(installation_id,authority_scope,unit_id)
       JOIN inventory.ledger l USING(installation_id,authority_scope,unit_id)
       WHERE src.internal_system_code=$1 AND l.command_id='ConfirmPurchaseReceiving'
       GROUP BY src.unit_id,b.on_hand,b.reserved`,
      [code],
    )
  ).rows[0];
}

export async function postSyntheticCoils(db, fixture, reference, coils) {
  const { app, warehouse, wh } = fixture;
  const proc = await app.identity.context(warehouse.tokens.get('ACT-PROC'), 'ACT-PROC');
  const material = optionCommand('MATERIAL_TYPE', 'COIL');
  completed(await app.command(JSON.stringify(material), proc), 'accepted');
  const waybillId = randomUUID();
  const receiptId = randomUUID();
  const receipt = request({
    command: 'ConfirmPurchaseReceiving',
    target: { kind: 'inbound-arrival', id: randomUUID() },
    payload: {
      arrivalDateJalali: '1405-08-14',
      originNetKg: String(coils.reduce((total, { kg }) => total + BigInt(kg), 0n)),
      weightSourceWaybillId: waybillId,
      waybills: [{ waybillId, reference: reference + '-WB' }],
      warehouseReceipts: [{ receiptId, reference: reference + '-WR' }],
      units: coils.map(({ code, productCode, kg, widthM }) => ({
        receivedUnitId: randomUUID(),
        waybillId,
        receiptId,
        internalSystemCode: code,
        productNumber: productCode,
        association: { kind: 'UNLINKED' },
        actual: {
          materialTypeOptionId: material.target.id,
          widthM,
          thicknessMm: '1',
          unitWeightKg: kg,
        },
        acceptance: { confirmed: true, unordered: true },
        locationId: randomUUID(),
      })),
    },
    preconditions: { lineProgress: [] },
  });
  completed(await app.command(JSON.stringify(receipt), wh), 'accepted');
  const units = await Promise.all(coils.map(({ code }) => receiptStock(db, code)));
  assert.deepEqual(
    units.map(({ id, ...stock }) => ({ ...stock, hasId: !!id })),
    coils.map(({ kg }) => ({ kg, available: kg, effects: 1, posted: kg, hasId: true })),
  );
  return units;
}

async function receiptOption(cdp, selector, label) {
  const option = () =>
    cdp.evaluate(
      `[...document.querySelector(${JSON.stringify(selector)}).options].find(e=>e.textContent===${JSON.stringify(label)})?.value`,
    );
  await p5aUntil(option, 'Receiving option not found: ' + label);
  return option();
}

async function press(cdp, key, windowsVirtualKeyCode) {
  for (const type of ['keyDown', 'keyUp'])
    await cdp.call('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode });
}

async function selectReceiptDate(a, cdp, { keyboard = false, calendar } = {}) {
  const input = '#receive-arrivalDateJalali';
  const target = '.jalali-calendar-day[data-date="1405-08-14"]';
  await a.click(input);
  await a.wait('#jalali-calendar-year');
  await a.value('#jalali-calendar-year', '1405', 'change');
  await a.value('#jalali-calendar-month', '8', 'change');
  await a.wait(target);
  await calendar?.();
  await a.click(target);
  if (keyboard) {
    await a.click('.jalali-calendar-trigger');
    await a.wait(target);
    assert.equal(await cdp.evaluate('document.activeElement.dataset.date'), '1405-08-14');
    await press(cdp, 'ArrowLeft', 37);
    assert.equal(await cdp.evaluate('document.activeElement.dataset.date'), '1405-08-15');
    await press(cdp, 'ArrowRight', 39);
    assert.equal(await cdp.evaluate('document.activeElement.dataset.date'), '1405-08-14');
    await press(cdp, 'Enter', 13);
  }
  await p5aUntil(
    () => cdp.evaluate(`document.querySelector('${input}').value==='1405-08-14'`),
    'Calendar selection did not enter an exact Jalali date',
  );
  if (keyboard) {
    await a.click('.jalali-calendar-trigger');
    await a.wait(target);
    await press(cdp, 'Escape', 27);
    await p5aUntil(
      () => cdp.evaluate("document.activeElement.matches('.jalali-calendar-trigger')"),
      'Escape did not return focus to the calendar opener',
    );
    assert.equal(await a.visible(target), false);
    assert.equal(await cdp.evaluate(`document.querySelector('${input}').value`), '1405-08-14');
  }
}

async function assertReceiptFont(cdp) {
  const font = await cdp.evaluate(String.raw`(async()=>{
    await document.fonts.ready;
    const family=getComputedStyle(document.querySelector('#receive-arrivalDateJalali')).fontFamily;
    const loaded=[...document.fonts].some(f=>f.family.includes('Vazirmatn')&&f.status==='loaded');
    const paths=performance.getEntriesByType('resource').filter(e=>/\.woff2(?:$|\?)/u.test(e.name)).map(e=>new URL(e.name).href);
    return {family,loaded,paths,origin:location.origin};
  })()`);
  assert.match(font.family, /Vazirmatn/u);
  assert.equal(font.loaded, true, 'Bundled Persian font did not load');
  assert.ok(font.paths.length > 0, 'Expected a locally served WOFF2 asset');
  assert.ok(font.paths.includes(font.origin + '/operator/vazirmatn.woff2'));
  assert.ok(
    font.paths.every((path) => new URL(path).origin === font.origin),
    'Font uses a non-local origin',
  );
}

async function checkUnorderedReceipt(a, cdp, expected, capture) {
  const unordered = receiptField('accept-unordered-');
  const controlId = await cdp.evaluate(`document.querySelector(${JSON.stringify(unordered)}).id`);
  const issue = '#' + controlId + '-error';
  assert.equal(await a.visible(unordered), true);
  for (const field of [
    'unit-order-',
    'unit-line-',
    'accept-changedW1-',
    'accept-excess-',
    'accept-specificationMismatch-',
  ])
    assert.equal(
      await a.visible(receiptField(field)),
      false,
      'Inapplicable unlinked control: ' + field,
    );
  assert.equal(await a.visible(receiptField('colorOptionId-')), false);
  await a.click(receiptReview);
  await a.wait('#receive-errors');
  await a.wait(issue);
  const state = await cdp.evaluate(`(() => {
    const control=document.getElementById(${JSON.stringify(controlId)});
    const inline=document.getElementById(control.id+'-error');
    return {
      error:inline.textContent,
      summary:document.querySelector('#receive-errors').textContent,
      invalid:control.getAttribute('aria-invalid'),
      describedBy:control.getAttribute('aria-describedby'),
      focused:document.activeElement.id,
      submitted:window.__p5a.requests.filter(r=>r.command==='ConfirmPurchaseReceiving').length,
      values:Object.fromEntries(${JSON.stringify(Object.keys(expected))}.map(selector=>[selector,document.querySelector(selector).value])),
      physical:document.querySelector(${JSON.stringify(receiptField('accept-confirmed-'))}).checked,
    };
  })()`);
  const message = 'کالای بدون خط سفارش بررسی و پذیرفته شد';
  assert.ok(state.error.includes(message) && state.summary.includes(message));
  assert.equal(state.invalid, 'true');
  assert.match(state.describedBy ?? '', new RegExp(controlId + '-error', 'u'));
  assert.equal(state.focused, controlId);
  assert.equal(state.submitted, 0);
  assert.equal(await a.visible('#confirm-receiving'), false);
  assert.deepEqual(state.values, expected);
  assert.equal(state.physical, true);
  await capture?.(unordered);
  await a.click(unordered);
  await p5aUntil(
    () =>
      cdp.evaluate(
        `document.getElementById(${JSON.stringify(controlId)}).getAttribute('aria-invalid')!=='true'`,
      ),
    'Acknowledgment correction did not clear its field error',
  );
}

export async function fillUnlinkedReceipt(
  a,
  cdp,
  { code, product, waybill, receipt, baseline = false, keyboard = false, calendar, onError },
) {
  const material = receiptField('materialTypeOptionId-');
  await a.wait(material);
  const coil = await receiptOption(cdp, material, 'COIL');
  if (baseline) await a.value('#receive-arrivalDateJalali', '1405-08-14');
  else {
    await assertReceiptFont(cdp);
    await selectReceiptDate(a, cdp, { keyboard, calendar });
  }
  const values = {
    '#receive-originNetKg': '110',
    [receiptField('waybill-')]: waybill,
    [receiptField('receipt-')]: receipt,
    [receiptField('system-')]: code,
    [receiptField('product-')]: product,
    [receiptField('widthM-')]: '1.25',
    [receiptField('thicknessMm-')]: '1',
    [receiptField('unitWeightKg-')]: '110',
  };
  for (const [selector, value] of Object.entries(values)) await a.value(selector, value);
  await a.value(receiptField('association-'), 'UNLINKED', 'change');
  await a.value(material, coil, 'change');
  await a.click(receiptField('accept-confirmed-'));
  if (keyboard) {
    const date = '#receive-arrivalDateJalali';
    const weight = receiptField('unitWeightKg-');
    await a.value(date, '1404-12-30');
    await a.value(weight, '0');
    await a.click(receiptReview);
    const issues = await cdp.evaluate(`(() => {
      const date=document.querySelector('${date}');
      const weight=document.querySelector(${JSON.stringify(weight)});
      return {
        focus:document.activeElement.id,
        date:document.getElementById(date.id+'-error').textContent,
        weight:document.getElementById(weight.id+'-error').textContent,
      };
    })()`);
    assert.equal(issues.focus, date.slice(1));
    assert.match(issues.date, /تاریخ معتبر جلالی/u);
    assert.match(issues.weight, /عدد صحیح مثبت/u);
    await selectReceiptDate(a, cdp);
    await a.value(weight, '110');
  }
  if (baseline) await a.click(receiptField('accept-unordered-'));
  else
    await checkUnorderedReceipt(
      a,
      cdp,
      {
        ...values,
        '#receive-arrivalDateJalali': '1405-08-14',
        [receiptField('association-')]: 'UNLINKED',
        [material]: coil,
      },
      onError,
    );
  await a.click(
    baseline ? receivingPanel + ' form:last-of-type button[type=submit]' : receiptReview,
  );
  await a.wait('#confirm-receiving');
}

export async function fillLinkedReceipt(a, cdp, { orderReference, orderId, lineId, codes }) {
  const inputValue = (selector) =>
    cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).value`);
  const nth = (prefix, index) =>
    cdp
      .evaluate(
        `[...document.querySelectorAll(${JSON.stringify(receiptField(prefix))})][${index}].id`,
      )
      .then((id) => '#' + id);
  const show = '#show-receive';
  await a.click(show);
  const lookup = '#receive-lookup';
  // The lookup is a distinct receiving context and can be collapsed before this step.
  const lookupDetails = await cdp.evaluate(
    `!!document.querySelector('${lookup}').closest('details:not([open])')`,
  );
  if (lookupDetails) await a.click('details:has(#receive-lookup) > summary');
  await a.value(lookup, orderReference);
  await a.click('#receiving-panel form:has(#receive-lookup) button[type=submit]');
  await selectReceiptDate(a, cdp);
  await a.value('#receive-originNetKg', '150');
  await a.value('#receive-destinationNetKg', '151.25');
  await a.value(receiptField('waybill-'), 'LINKED-W1');
  await a.value(receiptField('receipt-'), 'LINKED-R1');
  await a.click('#receive-add-waybill');
  await a.click('#receive-add-receipt');
  await a.value(await nth('waybill-', 1), 'LINKED-W2');
  await a.value(await nth('receipt-', 1), 'LINKED-R2');
  await a.click('#receive-add-unit');
  for (const [index, code] of codes.entries()) {
    const association = await nth('association-', index);
    const order = await nth('unit-order-', index);
    const line = await nth('unit-line-', index);
    const material = await nth('materialTypeOptionId-', index);
    await a.value(association, 'ORDER_LINE', 'change');
    await p5aUntil(
      () =>
        cdp.evaluate(
          `[...document.querySelector('${order}').options].some(o=>o.value===${JSON.stringify(orderId)})`,
        ),
      'Linked order option is missing',
    );
    await a.value(order, orderId, 'change');
    await a.value(line, lineId, 'change');
    if (index === 0) {
      await a.value(association, 'ORDER_ONLY', 'change');
      assert.equal(await a.visible(line), false);
      assert.equal(await a.visible(receiptField('accept-unordered-')), true);
      assert.equal(await inputValue(order), orderId);
      await a.value(association, 'UNLINKED', 'change');
      assert.equal(await a.visible(order), false);
      await a.value(association, 'ORDER_LINE', 'change');
      assert.equal(await inputValue(order), orderId);
      assert.equal(await inputValue(line), lineId);
    }
    await a.value(material, await receiptOption(cdp, material, 'SHEET'), 'change');
    const way = await nth('unit-waybill-', index);
    const receivingReference = await nth('unit-receipt-', index);
    await a.value(
      way,
      await receiptOption(cdp, way, `${index + 1} · LINKED-W${index + 1}`),
      'change',
    );
    await a.value(
      receivingReference,
      await receiptOption(cdp, receivingReference, `${index + 1} · LINKED-R${index + 1}`),
      'change',
    );
    for (const [prefix, value] of [
      ['system-', code],
      ['product-', `LINKED-SHEET-${index + 1}`],
      ['widthM-', '1.200'],
      ['thicknessMm-', index === 0 ? '1.1' : '1'],
      ['unitWeightKg-', index === 0 ? '70' : '80'],
    ])
      await a.value(await nth(prefix, index), value);
    if (index === 1) {
      const state = await nth('state-lengthM-', index);
      const length = await nth('lengthM-', index);
      await a.click(`details.receive-optional:has(${state}) > summary`);
      await a.value(state, 'VALUE', 'change');
      await a.value(length, '2.500');
      await a.value(state, 'NOT_RECORDED', 'change');
      assert.equal(await a.visible(length), false);
      await a.value(state, 'VALUE', 'change');
      assert.equal(await inputValue(length), '2.500');
    }
    await a.click(await nth('accept-confirmed-', index));
  }
  const changedWeight = await nth('accept-changedW1-', 0);
  const changedSpec = await nth('accept-specificationMismatch-', 0);
  const excess = await nth('accept-excess-', 1);
  for (const selector of [changedWeight, changedSpec, excess])
    assert.equal(await a.visible(selector), true);
  for (const [prefix, index] of [
    ['accept-unordered-', 0],
    ['accept-unordered-', 1],
    ['accept-excess-', 0],
    ['accept-changedW1-', 1],
    ['accept-specificationMismatch-', 1],
  ])
    assert.equal(await a.visible(await nth(prefix, index)), false);
  await a.click(receiptReview);
  for (const selector of [changedWeight, changedSpec, excess]) await a.wait(selector + '-error');
  assert.equal(await cdp.evaluate('document.activeElement.id'), changedWeight.slice(1));
  for (const selector of [changedWeight, changedSpec, excess]) await a.click(selector);
  await a.click(receiptReview);
  await a.wait('#confirm-receiving');
}
