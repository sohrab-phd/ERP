import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  createProduction,
  planningKg,
  planningRoute,
  productionCommandBody,
  validProductionBody,
  type ProductionDependencies,
} from '../../src/operator/production.js';

void test('Planning uses exact positive kg without rounding, safe integers or notation coercion', () => {
  assert.equal(
    planningKg('9007199254740993.123456789012345678'),
    9007199254740993123456789012345678n,
  );
  assert.equal(planningKg('0.000000000000000001'), 1n);
  for (const v of [
    '0',
    '0.0',
    '-1',
    '01',
    '1e3',
    '1\n',
    '1.1234567890123456789',
    '100000000000000000000',
  ])
    assert.equal(planningKg(v), undefined);
});
void test('route revisions preserve repeated accepted Stations but always use fresh operation identities', () => {
  const a = planningRoute(['PUNCH', 'PUNCH']),
    b = planningRoute(['PUNCH', 'PUNCH']);
  assert.deepEqual(
    a.map((r) => r.station),
    ['PUNCH', 'PUNCH'],
  );
  assert.equal(new Set([...a, ...b].map((r) => r.id)).size, 4);
  assert.throws(() => planningRoute([]));
  assert.throws(() => planningRoute(Array.from({ length: 17 }, () => 'PUNCH')));
  assert.throws(() => planningRoute(['UNKNOWN'] as never));
  assert.ok(
    validProductionBody(
      productionCommandBody('PlanProductionOrder', randomUUID(), {
        route: planningRoute(Array.from({ length: 16 }, () => 'PUNCH')),
      }),
    ),
  );
  const body = productionCommandBody('PlanProductionOrder', randomUUID(), { route: a }),
    parsed = JSON.parse(body) as { payload: { route: typeof a } };
  parsed.payload.route[1]!.id = parsed.payload.route[0]!.id;
  assert.equal(validProductionBody(JSON.stringify(parsed)), false);
});

class Element {
  static focused: Element | undefined;
  children: Element[] = [];
  parent: Element | undefined;
  hidden = false;
  private disabledValue = false;
  style = { visibility: 'visible' };
  get disabled() {
    return this.disabledValue;
  }
  set disabled(value: boolean) {
    this.disabledValue = value;
    if (value && Element.focused === this) Element.focused = undefined;
  }
  checked = false;
  value = '';
  id = '';
  type = '';
  dir = '';
  className = '';
  tabIndex = 0;
  maxLength = 0;
  inputMode = '';
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  listeners = new Map<string, (() => void)[]>();
  private text = '';
  constructor(readonly tagName: string) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.replaceChildren();
    this.text = v;
  }
  append(...children: Element[]) {
    for (const c of children) {
      c.parent = this;
      this.children.push(c);
    }
  }
  prepend(...children: Element[]) {
    for (const c of children.reverse()) {
      c.parent = this;
      this.children.unshift(c);
    }
  }
  replaceChildren(...children: Element[]) {
    for (const child of this.children) child.parent = undefined;
    if (Element.focused && this.contains(Element.focused)) Element.focused = undefined;
    this.text = '';
    this.children = [];
    this.append(...children);
  }
  setAttribute(k: string, v: string) {
    this.attributes.set(k, v);
  }
  addEventListener(k: string, f: () => void) {
    this.listeners.set(k, [...(this.listeners.get(k) ?? []), f]);
  }
  emit(k: string) {
    for (const f of this.listeners.get(k) ?? []) f();
  }
  focus() {
    Element.focused = this;
    (document as unknown as { emit(type: string, target: Element): void }).emit('focusin', this);
  }
  get isConnected(): boolean {
    return this === (document.body as unknown as Element) || !!this.parent?.isConnected;
  }
  getClientRects(): object[] {
    if (this.hidden || !this.isConnected) return [];
    return !this.parent || this.parent.getClientRects().length ? [{}] : [];
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = undefined;
  }
  contains(other: Element): boolean {
    return this === other || this.children.some((c) => c.contains(other));
  }
  querySelector(selector: string): Element | undefined {
    return all(this).find((e) =>
      selector.startsWith('#') ? e.id === selector.slice(1) : e.tagName === selector,
    );
  }
}
function all(root: Element): Element[] {
  return root.hidden ? [] : [root, ...root.children.flatMap(all)];
}
const spin = () => new Promise<void>((resolve) => setImmediate(resolve));
function harness() {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const body = new Element('body'),
    documentListeners = new Map<string, Set<(event: Event) => void>>();
  Element.focused = undefined;
  const fakeDocument = {
    body,
    get activeElement() {
      return Element.focused?.isConnected ? Element.focused : body;
    },
    hasFocus: () => true,
    createElement: (tag: string) => new Element(tag),
    defaultView: { getComputedStyle: (element: Element) => element.style },
    addEventListener(type: string, listener: (event: Event) => void) {
      if (!documentListeners.has(type)) documentListeners.set(type, new Set());
      documentListeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (event: Event) => void) {
      documentListeners.get(type)?.delete(listener);
    },
    emit(type: string, target = body) {
      for (const listener of documentListeners.get(type) ?? [])
        listener({ target } as unknown as Event);
    },
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: fakeDocument,
  });
  const root = new Element('section'),
    customerId = randomUUID(),
    salesOrderId = randomUUID(),
    itemId = randomUUID(),
    unitId = randomUUID();
  body.append(root);
  let current = true,
    blocked = false;
  let order:
    | {
        id: string;
        salesOrderId: string;
        customerId: string;
        itemId: string;
        state: string;
        routeVersion: number;
        route: { id: string; station: string }[];
      }
    | undefined;
  const allocations: {
    id: string;
    productionOrderId: string;
    kg: string;
    state: string;
    unitId?: string;
  }[] = [];
  const receipts: {
    id: string;
    operationId: string;
    nextOperationId: string;
    actor: { issuer: string; subject: string; role: string };
    occurredAt: string;
  }[] = [];
  const commands: { command: string; target: { id: string }; payload: Record<string, unknown> }[] =
      [],
    requests: { path: string; body: object; customer?: string }[] = [];
  let hold: Promise<unknown> | undefined;
  const deps: ProductionDependencies = {
    root: root as unknown as HTMLElement,
    canUse: () => current,
    writeBlocked: () => blocked,
    customerChanged: () => true,
    error: () => 'خطای خواندن؛ تازه‌سازی کنید.',
    async api<T>(path: string, body: object, customer: string | undefined): Promise<T> {
      requests.push({ path, body, ...(customer === undefined ? {} : { customer }) });
      if (hold) return (await hold) as T;
      let data: unknown;
      if (path.endsWith('customers/query'))
        data = { items: [{ customerId, displayName: '<script>private</script>' }] };
      else if (path.endsWith('demand/query'))
        data = { items: [{ orderId: salesOrderId, confirmedAt: '2026-11-16T00:00:00Z' }] };
      else if (path.endsWith('demand/detail'))
        data = {
          orderId: salesOrderId,
          customerId,
          confirmedAt: '2026-11-16T00:00:00Z',
          items: [{ id: itemId, type: 'ورق', demandedKg: '5', allowPartialShipment: true }],
        };
      else if (path.endsWith('orders/query')) data = { items: order ? [order] : [] };
      else if (path.endsWith('orders/detail'))
        data = {
          order,
          operations: order!.route.map((r, index) => ({ ...r, index, state: 'PLANNED' })),
          allocations: { items: allocations },
          referrals: receipts,
        };
      else if (path.endsWith('materials/query'))
        data = {
          items: [
            { unitId, kind: 'COIL', locationId: randomUUID(), state: 'AVAILABLE', kg: '110' },
          ],
        };
      else throw new Error('Unexpected route');
      return {
        data,
        observation: {
          snapshotAt: '2026-11-16T00:00:00Z',
          respondedAt: '2026-11-16T00:00:00Z',
          consistency: 'PAGE_SNAPSHOT',
        },
      } as T;
    },
    command(body) {
      const b = JSON.parse(body) as (typeof commands)[number];
      commands.push(b);
      if (b.command === 'DraftProductionOrder')
        order = {
          id: b.target.id,
          salesOrderId,
          itemId,
          customerId,
          state: 'DRAFT',
          routeVersion: 0,
          route: [],
        };
      if (b.command === 'PlanProductionOrder') {
        order!.route = b.payload.route as { id: string; station: string }[];
        order!.state = 'PLANNED';
        order!.routeVersion++;
      }
      if (b.command === 'ReleaseProductionOrder') order!.state = 'RELEASED';
      if (b.command === 'PlanMaterialAllocation')
        allocations.push({
          id: b.target.id,
          productionOrderId: order!.id,
          state: 'PLANNED',
          kg: String(b.payload.kg),
        });
      if (b.command === 'AssignMaterialAllocation')
        Object.assign(
          allocations.find((a) => a.id === b.target.id)!,
          { unitId: b.payload.unitId, state: 'ASSIGNED' },
        );
      if (b.command === 'IssueAllocatedMaterial')
        allocations.find((a) => a.id === b.target.id)!.state = 'ISSUED';
      if (b.command === 'ReleaseMaterialAllocation')
        allocations.find((a) => a.id === b.target.id)!.state = 'RELEASED';
      if (b.command === 'RecordStationReferral')
        receipts.push({
          id: randomUUID(),
          operationId: b.target.id,
          nextOperationId: String(b.payload.nextOperationId),
          actor: { issuer: 'local', subject: randomUUID(), role: 'ACT-PLAN' },
          occurredAt: '2026-11-16T00:00:00Z',
        });
      return Promise.resolve('accepted');
    },
  };
  const view = createProduction(deps);
  async function click(action: string, index = 0) {
    const b = all(root).filter((e) => e.dataset.action === action)[index];
    assert.ok(b, action);
    assert.equal(b.disabled, false, action + ' enabled');
    b.focus();
    b.emit('click');
    for (let i = 0; i < 4; i++) await spin();
  }
  function input(id: string, value: string) {
    const f = all(root).find((e) => e.id === id);
    assert.ok(f, id);
    f.value = value;
  }
  async function confirm() {
    const ack = all(root).find((e) => e.id === 'p5a-confirm-ack');
    assert.ok(ack);
    ack.checked = true;
    await click('p5a-confirm');
  }
  return {
    root,
    document: fakeDocument,
    deps,
    view,
    commands,
    requests,
    allocations,
    receipts,
    customerId,
    salesOrderId,
    itemId,
    unitId,
    click,
    input,
    confirm,
    setCurrent: (v: boolean) => {
      current = v;
    },
    setBlocked: (v: boolean) => {
      blocked = v;
      view.update();
    },
    hold: (v: Promise<unknown> | undefined) => {
      hold = v;
    },
    cleanup: () => {
      view.clear();
      if (previous) Object.defineProperty(globalThis, 'document', previous);
      else Reflect.deleteProperty(globalThis, 'document');
    },
  };
}
void test('manager explicitly discovers, drafts, revises route, releases, allocates, issues and refers with authoritative readbacks', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    assert.ok(h.root.textContent.includes('<script>private</script>'));
    assert.equal(
      all(h.root).some((e) => e.tagName === 'script'),
      false,
    );
    await h.click('p5a-select-customer');
    await h.click('p5a-select-demand');
    await h.click('p5a-draft');
    assert.equal(h.commands.length, 0);
    await h.confirm();
    await h.click('p5a-add-route');
    h.input('p5a-route-station', 'PUNCH');
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    assert.equal(h.commands.length, 1);
    await h.confirm();
    await h.click('p5a-release-order');
    await h.click('p5a-cancel');
    assert.ok(Element.focused && h.root.contains(Element.focused));
    assert.equal(Element.focused.dataset.action, 'p5a-release-order');
    await h.click('p5a-release-order');
    assert.ok(h.root.textContent.includes('مسیر جاری سرور'));
    await h.confirm();
    await h.click('p5a-materials');
    await h.click('p5a-select-material');
    h.input('p5a-allocation-kg', '70.123456789012345678');
    await h.click('p5a-plan-allocation');
    await h.confirm();
    await h.click('p5a-release-allocation');
    await h.confirm();
    h.input('p5a-allocation-kg', '70');
    await h.click('p5a-plan-allocation');
    await h.confirm();
    await h.click('p5a-assign');
    assert.ok(h.root.textContent.includes('رزرو انحصاری نیست'));
    await h.confirm();
    await h.click('p5a-issue');
    assert.ok(h.root.textContent.includes('کل واحد'));
    await h.confirm();
    assert.ok(h.root.textContent.includes('آزادسازی این تخصیص پشتیبانی نمی‌شود'));
    await h.click('p5a-referral');
    await h.confirm();
    assert.equal(new Set(h.commands.map((c) => c.command)).size, 8);
    assert.equal(h.receipts.length, 1);
    assert.ok(h.root.textContent.includes(h.receipts[0]!.actor.subject));
    const serverTimestamp = '2026-11-16T00:00:00Z';
    const observation = all(h.root).find(
      (e) => e.tagName === 'p' && e.textContent === 'زمان مشاهده: ' + serverTimestamp,
    );
    assert.ok(observation);
    assert.equal(observation.children.length, 2);
    assert.equal(observation.children[0]!.tagName, 'span');
    assert.equal(observation.children[0]!.textContent, 'زمان مشاهده: ');
    assert.equal(observation.children[1]!.tagName, 'bdi');
    assert.equal(observation.children[1]!.dir, 'ltr');
    assert.equal(observation.children[1]!.textContent, serverTimestamp);
    assert.equal(h.receipts[0]!.occurredAt, serverTimestamp);
    const timestamp = all(h.root).find(
      (e) =>
        e.tagName === 'bdi' &&
        e.textContent === serverTimestamp &&
        e.parent?.textContent.startsWith('ارجاع: '),
    );
    assert.ok(timestamp);
    assert.equal(timestamp.dir, 'ltr');
    assert.equal(timestamp.textContent, serverTimestamp);
    const siblings = timestamp.parent!.children,
      timestampIndex = siblings.indexOf(timestamp);
    assert.equal(siblings[timestampIndex - 1]!.tagName, 'span');
    assert.equal(siblings[timestampIndex - 1]!.textContent, ' · ');
    assert.equal(siblings[timestampIndex + 1]!.tagName, 'span');
    assert.equal(siblings[timestampIndex + 1]!.textContent, ' · ');
    assert.ok(
      h.requests
        .filter((r) => !r.path.endsWith('customers/query'))
        .every((r) => r.customer === h.customerId),
    );
    assert.equal(
      h.commands.some((c) => /Start|Complete/.test(c.command)),
      false,
    );
  } finally {
    h.cleanup();
  }
});

async function prepareAllocationRelease(h: ReturnType<typeof harness>) {
  h.view.show();
  await spin();
  await h.click('p5a-select-customer');
  await h.click('p5a-select-demand');
  await h.click('p5a-draft');
  await h.confirm();
  await h.click('p5a-add-route');
  await h.click('p5a-save-route');
  await h.confirm();
  await h.click('p5a-materials');
  await h.click('p5a-select-material');
  h.input('p5a-allocation-kg', '1');
  await h.click('p5a-plan-allocation');
  await h.confirm();
  await h.click('p5a-release-allocation');
}
function holdAcceptedDetail(h: ReturnType<typeof harness>) {
  let finish: () => void = () => {},
    reached: () => void = () => {},
    armed = true;
  const gate = new Promise<void>((resolve) => {
      finish = resolve;
    }),
    entered = new Promise<void>((resolve) => {
      reached = resolve;
    }),
    api = h.deps.api.bind(h.deps);
  h.deps.api = async <T>(...args: Parameters<ProductionDependencies['api']>): Promise<T> => {
    const reply = await api<T>(...args);
    if (armed && args[0].endsWith('orders/detail')) {
      armed = false;
      reached();
      await gate;
    }
    return reply;
  };
  return {
    entered,
    async finish() {
      finish();
      for (let i = 0; i < 6; i++) await spin();
    },
  };
}
function resultRegion(h: ReturnType<typeof harness>) {
  const result = all(h.root).find(
    (e) => e.attributes.get('aria-label') === 'وضعیت قطعی سفارش تولید و تخصیص‌ها',
  );
  assert.ok(result);
  return result;
}

void test('accepted allocation release focuses its current visible authoritative result only after readback', async () => {
  const h = harness();
  try {
    await prepareAllocationRelease(h);
    const held = holdAcceptedDetail(h);
    await h.confirm();
    await held.entered;
    assert.equal(h.document.activeElement, h.document.body);
    await held.finish();
    const result = resultRegion(h);
    assert.equal(h.document.activeElement, result);
    assert.equal(result.isConnected, true);
    assert.equal(result.tabIndex, -1);
    assert.ok(result.textContent.includes('آزادشده'));
    assert.ok(result.textContent.includes(h.allocations[0]!.id));
    assert.ok(result.textContent.includes(h.commands[0]!.target.id));
    const input = all(h.root).find((e) => e.id === 'production-customer-query')!;
    input.focus();
    await h.view.refreshAfterCommand(JSON.stringify(h.commands.at(-1)));
    assert.equal(
      h.document.activeElement,
      input,
      'background readback must not restore result focus',
    );
  } finally {
    h.cleanup();
  }
});

for (const intent of ['focusin', 'pointerdown', 'keydown'])
  void test(`accepted release respects user ${intent} during readback even if focus later returns to body`, async () => {
    const h = harness();
    try {
      await prepareAllocationRelease(h);
      const held = holdAcceptedDetail(h);
      await h.confirm();
      await held.entered;
      const input = all(h.root).find((e) => e.id === 'production-customer-query')!;
      if (intent === 'focusin') input.focus();
      else h.document.emit(intent, input);
      Element.focused = undefined;
      await held.finish();
      assert.equal(h.document.activeElement, h.document.body);
    } finally {
      h.cleanup();
    }
  });

void test('a user-selected control keeps focus when accepted release readback completes', async () => {
  const h = harness();
  try {
    await prepareAllocationRelease(h);
    const held = holdAcceptedDetail(h);
    await h.confirm();
    await held.entered;
    const input = all(h.root).find((e) => e.id === 'production-customer-query')!;
    input.focus();
    await held.finish();
    assert.equal(h.document.activeElement, input);
  } finally {
    h.cleanup();
  }
});

for (const supersede of ['hide', 'clear', 'newer-read'])
  void test(`superseded allocation release readback cannot steal focus after ${supersede}`, async () => {
    const h = harness();
    try {
      await prepareAllocationRelease(h);
      const held = holdAcceptedDetail(h);
      await h.confirm();
      await held.entered;
      if (supersede === 'newer-read')
        await h.view.refreshAfterCommand(JSON.stringify(h.commands.at(-1)));
      else if (supersede === 'hide') h.view.hide();
      else h.view.clear();
      await held.finish();
      assert.equal(h.document.activeElement, h.document.body);
    } finally {
      h.cleanup();
    }
  });

for (const unavailable of ['hidden', 'detached', 'css-hidden'])
  void test(`accepted release does not focus a ${unavailable} result target`, async () => {
    const h = harness();
    try {
      await prepareAllocationRelease(h);
      const held = holdAcceptedDetail(h),
        result = resultRegion(h);
      await h.confirm();
      await held.entered;
      if (unavailable === 'hidden') result.hidden = true;
      if (unavailable === 'detached') result.remove();
      if (unavailable === 'css-hidden') result.style.visibility = 'hidden';
      await held.finish();
      assert.equal(h.document.activeElement, h.document.body);
    } finally {
      h.cleanup();
    }
  });
void test('invalid material kg blocks command preparation and cancelled confirmation never dispatches', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    await h.click('p5a-select-customer');
    await h.click('p5a-select-demand');
    await h.click('p5a-draft');
    await h.click('p5a-cancel');
    assert.equal(h.commands.length, 0);
    await h.click('p5a-draft');
    await h.confirm();
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    await h.confirm();
    await h.click('p5a-materials');
    await h.click('p5a-select-material');
    const before = h.commands.length;
    h.input('p5a-allocation-kg', '110.000000000000000001');
    await h.click('p5a-plan-allocation');
    assert.equal(h.commands.length, before);
    assert.ok(h.root.textContent.includes('هیچ مقداری گرد نمی‌شود'));
    h.setBlocked(true);
    assert.equal(
      all(h.root).find((e) => e.dataset.action === 'p5a-plan-allocation')!.disabled,
      true,
    );
  } finally {
    h.cleanup();
  }
});
void test('private read finishing after clear/session change cannot repopulate the managerial view', async () => {
  const h = harness();
  try {
    let finish: (v: unknown) => void = () => {};
    h.hold(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    h.view.show();
    h.setCurrent(false);
    h.view.clear();
    finish({
      data: { items: [{ customerId: h.customerId, displayName: 'late private' }] },
      observation: { snapshotAt: 'now' },
    });
    await spin();
    assert.equal(h.root.textContent, '');
    assert.equal(h.commands.length, 0);
  } finally {
    h.cleanup();
  }
});

void test('exact UUID filter errors stay local, preserve input and focus a linked summary without reads or commands', async () => {
  const h = harness();
  async function invalid(id: string) {
    const reads = h.requests.length,
      writes = h.commands.length;
    h.input(id, 'not-a-uuid');
    await h.click(id + '-search');
    const field = all(h.root).find((e) => e.id === id)!;
    assert.equal(field.value, 'not-a-uuid');
    assert.equal(field.attributes.get('aria-invalid'), 'true');
    assert.equal(h.requests.length, reads);
    assert.equal(h.commands.length, writes);
    assert.equal(Element.focused?.id, 'p5a-status');
    assert.ok(Element.focused?.textContent.includes('UUID معتبر'));
  }
  try {
    h.view.show();
    await spin();
    await invalid('production-customer-query');
    await h.click('p5a-select-customer');
    await invalid('production-demand-order-id');
    await invalid('production-production-order-id');
    await h.click('p5a-select-demand');
    await h.click('p5a-draft');
    await h.confirm();
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    await h.confirm();
    await h.click('p5a-materials');
    await invalid('production-material-unit-id');
  } finally {
    h.cleanup();
  }
});

void test('entering command confirmation fences an older outstanding detail read without changing its reviewed context', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    await h.click('p5a-select-customer');
    await h.click('p5a-select-demand');
    await h.click('p5a-draft');
    await h.confirm();
    await h.click('p5a-add-route');
    let finish: (value: unknown) => void = () => {};
    h.hold(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await h.click('p5a-refresh-order');
    await h.click('p5a-save-route');
    const before = h.root.textContent,
      count = h.commands.length;
    finish({
      data: { order: { id: 'late-foreign-order', route: [] } },
      observation: { snapshotAt: 'late' },
    });
    await spin();
    assert.equal(h.root.textContent, before);
    assert.equal(h.commands.length, count);
    assert.equal(h.view.canLeave(), false);
    await h.click('p5a-cancel');
    assert.equal(h.view.canLeave(), true);
  } finally {
    h.cleanup();
  }
});
