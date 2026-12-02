import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, Script } from 'node:vm';
import test from 'node:test';
import {
  traceEvents,
  traceEventNodes,
  traceNodeLabel,
  traceQuantity,
  traceReferences,
  validTraceReference,
  type TraceResult,
} from '../../src/operator/genealogy.js';
import { formatInventoryKg } from '../../src/operator/inventory.js';

const sourceId = '11111111-1111-4111-8111-111111111111';
const outputId = '22222222-2222-4222-8222-222222222222';
const scrapId = '33333333-3333-4333-8333-333333333333';
const orderId = '44444444-4444-4444-8444-444444444444';
const operationId = '55555555-5555-4555-8555-555555555555';
const factId = '66666666-6666-4666-8666-666666666666';
const customerId = '77777777-7777-4777-8777-777777777777';
const otherCustomer = '88888888-8888-4888-8888-888888888888';
const sourceCode = '<img src=x onerror=alert(1)>';
function result(path = '/genealogy/forward/unit/' + sourceId): TraceResult {
  const [, , direction, kind, id] = path.split('/');
  return {
    query: direction === 'forward' ? 'TraceForward' : 'TraceBackward',
    root: { kind: kind!.toUpperCase() as TraceResult['root']['kind'], id: id! },
    nodes: [
      {
        key: 'UNIT:' + sourceId,
        kind: 'UNIT',
        id: sourceId,
        materialKind: 'COIL',
        intake: { internalCode: sourceCode, type: 'COIL', measuredKg: '110', count: '1' },
        events: [
          { kind: 'CONSUMPTION', factId, kg: '70.5', operationId, productionOrderId: orderId },
        ],
      },
      {
        key: 'UNIT:' + outputId,
        kind: 'UNIT',
        id: outputId,
        materialKind: 'WIP',
        state: 'AVAILABLE',
        events: [
          { kind: 'CONSUMPTION', factId, kg: '70.5', operationId, productionOrderId: orderId },
        ],
      },
      { key: 'SCRAP:' + scrapId, kind: 'SCRAP', id: scrapId, events: [] },
    ],
    edges: [
      {
        key: 'output',
        from: 'UNIT:' + sourceId,
        to: 'UNIT:' + outputId,
        kind: 'OUTPUT',
        kg: '70.5',
        kgMeaning: 'RESULT_TOTAL',
        operationId,
        productionOrderId: orderId,
      },
      {
        key: 'scrap',
        from: 'UNIT:' + sourceId,
        to: 'SCRAP:' + scrapId,
        kind: 'SCRAP',
        kg: '3',
        kgMeaning: 'SCRAP_TOTAL',
        operationId,
        productionOrderId: orderId,
      },
    ],
  };
}
void test('trace roots exclude terminal Scrap and exact kg definitions never invent parent contributions', () => {
  for (const kind of [
    'UNIT',
    'LOT',
    'RECEIPT',
    'RECEIVING_UNIT',
    'ORDER',
    'OPERATION',
    'FACT',
    'BATCH',
    'SALES_ORDER',
    'PACKAGE',
    'SHIPMENT',
  ])
    assert.equal(validTraceReference({ kind, id: sourceId }), true);
  for (const value of [
    { kind: 'SCRAP', id: sourceId },
    { kind: 'UNIT', id: 'bad' },
    { kind: 'unit', id: sourceId },
    { kind: 'UNIT', id: sourceId.toUpperCase().replace('1111', 'AAAA') },
  ])
    assert.equal(validTraceReference(value), false);
  const formatted = traceQuantity({
    kg: '9007199254740993.000000000000000001',
    kgMeaning: 'RESULT_TOTAL',
  });
  assert.match(formatted, /۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳٫۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۱/u);
  assert.match(formatted, /وزن کامل نتیجه؛ سهم اندازه‌گیری‌شده هر منبع نیست/u);
  assert.match(traceQuantity({ kg: '7', kgMeaning: 'PACKAGE_CONTENT' }), /خروج از انبار نیست/u);
  assert.match(
    traceQuantity({ kg: '7', kgMeaning: 'DISPATCH_CONTENT' }),
    /تحویل به مشتری را اثبات نمی‌کند/u,
  );
  assert.throws(() => traceQuantity({ kg: '7.0', kgMeaning: 'RESULT_TOTAL' }));
  assert.equal(traceNodeLabel(result().nodes[1]!), 'واحد موجودی · کار در جریان');
});

void test('context references and shared source events deduplicate without creating material edges', () => {
  const data = result();
  const original = JSON.stringify(data.edges);
  assert.deepEqual(traceReferences(data), [
    { kind: 'ORDER', id: orderId },
    { kind: 'OPERATION', id: operationId },
    { kind: 'FACT', id: factId },
  ]);
  assert.equal(traceEvents(data).length, 1);
  assert.equal(traceEvents(data)[0]?.kg, '70.5');
  assert.deepEqual(
    traceEventNodes(data, traceEvents(data)[0]!).map((node) => node.id),
    [sourceId, outputId],
  );
  assert.equal(JSON.stringify(data.edges), original);
});

type Interaction = { preventDefault(): void };
let focused: Element | undefined;
const setFocused = (value: Element) => {
  focused = value;
};
class Element {
  children: Element[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, ((event: Interaction) => void)[]>();
  dataset: Record<string, string> = {};
  text = '';
  id = '';
  value = '';
  className = '';
  hidden = false;
  disabled = false;
  tabIndex = 0;
  dir = '';
  scope = '';
  type = '';
  htmlFor = '';
  required = false;
  noValidate = false;
  maxLength = 0;
  autocomplete = '';
  spellcheck = false;
  dateTime = '';
  classList = {
    add: (value: string) => {
      this.className += ' ' + value;
    },
  };
  constructor(readonly tagName: string) {}
  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join('');
  }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  set innerHTML(_value: string) {
    throw new Error('Unsafe HTML rendering');
  }
  append(...values: Element[]) {
    this.children.push(...values);
  }
  replaceChildren(...values: Element[]) {
    this.text = '';
    this.children = [...values];
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  addEventListener(name: string, listener: (event: Interaction) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  dispatch(name: string) {
    if (!this.disabled)
      for (const listener of this.listeners.get(name) ?? []) listener({ preventDefault() {} });
  }
  focus() {
    setFocused(this);
  }
  all(): Element[] {
    return [this, ...this.children.flatMap((child) => child.all())];
  }
  querySelector(selector: string) {
    return this.all().find((element) => selector === '#' + element.id);
  }
}
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const deferred = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
};
async function harness() {
  const root = new Element('section');
  const calls: { path: string; customer: string; signal: AbortSignal }[] = [];
  const state = {
    allowed: true,
    scopes: [{ customerId }, { customerId: otherCustomer }],
    reply: undefined as unknown,
    failure: undefined as (Error & { status?: number }) | undefined,
  };
  const context = createContext({
    document: { createElement: (tag: string) => new Element(tag) },
    AbortController,
    formatInventoryKg,
    root,
    canUse: () => state.allowed,
    scopes: () => state.scopes,
    api: async (path: string, customer: string, signal: AbortSignal) => {
      calls.push({ path, customer, signal });
      if (state.failure) throw state.failure;
      return state.reply === undefined
        ? { data: result(path) }
        : await Promise.resolve(state.reply);
    },
  });
  const source = await readFile(
    new URL('../../src/operator/genealogy.js', import.meta.url),
    'utf8',
  );
  new Script(
    source.replace(/^import .*;\r?\n/gmu, '').replace(/^export /gmu, '') +
      '\nglobalThis.trace = createGenealogy({root,api,canUse,scopes});',
  ).runInContext(context);
  const run = <T = unknown>(code: string): T => new Script(code).runInContext(context) as T;
  const element = (id: string) => {
    const node = root.querySelector('#' + id);
    assert.ok(node, 'Expected ' + id);
    return node;
  };
  const show = () => run(`trace.show({kind:'UNIT',id:'${sourceId}',customerId:'${customerId}'})`);
  return { root, state, calls, run, element, show };
}

void test('actual trace component safely renders exact material relations separately from context and consumption', async () => {
  const h = await harness();
  h.show();
  await flush();
  assert.equal(h.calls[0]?.path, '/genealogy/forward/unit/' + sourceId);
  assert.equal(h.calls[0]?.customer, customerId);
  const text = h.element('genealogy-results').textContent;
  assert.match(text, /روابط واقعی ماده و ارسال/u);
  assert.match(text, /ارتباط با اسناد و عملیات؛ جدا از تبار ماده/u);
  assert.match(text, /مصرف ثبت‌شده/u);
  assert.match(text, /واحدهای ثبت‌شده برای این مصرف/u);
  assert.match(text, /۷۰٫۵/u);
  assert.ok(text.includes(sourceCode));
  assert.equal(h.root.all().filter((node) => node.dataset.eventKind === 'CONSUMPTION').length, 1);
  assert.equal(h.root.all().filter((node) => node.dataset.referenceId === scrapId).length, 0);
  assert.ok(
    h.root
      .all()
      .some(
        (node) => node.tagName === 'bdi' && node.textContent === sourceCode && node.dir === 'auto',
      ),
  );
  assert.equal(focused, h.element('genealogy-results'));
});

void test('actual trace component follows backward roots, returns predictably and refreshes the same request', async () => {
  const h = await harness();
  h.show();
  await flush();
  const backward = h.root
    .all()
    .find(
      (node) =>
        node.className === 'genealogy-node-backward' && node.dataset.referenceId === outputId,
    );
  assert.ok(backward);
  backward.dispatch('click');
  await flush();
  assert.equal(h.calls[1]?.path, '/genealogy/backward/unit/' + outputId);
  h.element('genealogy-back').dispatch('click');
  await flush();
  assert.equal(h.calls[2]?.path, '/genealogy/forward/unit/' + sourceId);
  h.element('genealogy-refresh').dispatch('click');
  await flush();
  assert.equal(h.calls[3]?.path, h.calls[2]?.path);
  assert.equal(h.calls[3]?.customer, customerId);
});

void test('read errors clear old results, preserve safe absence and offer a retry without business writes', async () => {
  const h = await harness();
  h.show();
  await flush();
  for (const [status, message] of [
    [404, /سابقه ردیابی قابل مشاهده‌ای/u],
    [422, /نتیجه ناقص نمایش داده نشد/u],
    [503, /دریافت ردیابی کامل نشد/u],
  ] as const) {
    h.state.failure = Object.assign(new Error('Synthetic trace read error'), { status });
    h.element('genealogy-refresh').dispatch('click');
    await flush();
    assert.equal(h.element('genealogy-results').textContent, '');
    assert.match(h.element('genealogy-status').textContent, message);
    assert.equal(h.element('genealogy-retry').hidden, false);
  }
  h.state.failure = undefined;
  h.element('genealogy-retry').dispatch('click');
  await flush();
  assert.match(h.element('genealogy-results').textContent, /مصرف ثبت‌شده/u);
  assert.ok(
    h.calls.every(
      (call) => call.path === '/genealogy/forward/unit/' + sourceId && call.customer === customerId,
    ),
  );
});

void test('scope changes abort superseded work and never display an old customer reply', async () => {
  const h = await harness();
  const delayed = deferred();
  h.state.reply = delayed.promise;
  h.show();
  await flush();
  h.element('genealogy-customer').value = otherCustomer;
  h.element('genealogy-customer').dispatch('change');
  assert.equal(h.calls[0]?.signal.aborted, true);
  delayed.resolve({ data: result() });
  await flush();
  assert.equal(h.element('genealogy-results').textContent, '');
  assert.equal(h.element('genealogy-back').disabled, true);
  h.state.reply = undefined;
  h.element('genealogy-forward').dispatch('click');
  await flush();
  assert.equal(h.calls[1]?.customer, otherCustomer);
});

void test('hide, clear and current access loss discard private results and late replies', async () => {
  const h = await harness();
  const delayed = deferred();
  h.state.reply = delayed.promise;
  h.show();
  await flush();
  h.run('trace.hide()');
  assert.equal(h.calls[0]?.signal.aborted, true);
  assert.equal(h.root.textContent, '');
  delayed.resolve({ data: result() });
  await flush();
  assert.equal(h.root.textContent, '');
  h.state.reply = undefined;
  h.show();
  await flush();
  h.state.allowed = false;
  h.element('genealogy-refresh').dispatch('click');
  await flush();
  assert.equal(h.element('genealogy-results').textContent, '');
  assert.equal(h.element('genealogy-id').value, '');
  assert.match(h.element('genealogy-status').textContent, /دسترسی ردیابی تغییر کرده/u);
  h.run('trace.clear()');
  assert.equal(h.root.textContent, '');
});

void test('ungranted seed scopes and invalid identifiers never issue a query; validation focuses the field', async () => {
  const h = await harness();
  h.state.scopes = [{ customerId: otherCustomer }];
  h.show();
  await flush();
  assert.equal(h.calls.length, 0);
  assert.equal(h.element('genealogy-customer').value, '');
  h.element('genealogy-customer').value = otherCustomer;
  h.element('genealogy-id').value = 'bad';
  h.element('genealogy-forward').dispatch('click');
  await flush();
  assert.equal(h.calls.length, 0);
  assert.equal(h.element('genealogy-id').attributes.get('aria-invalid'), 'true');
  assert.equal(focused, h.element('genealogy-id'));
});
