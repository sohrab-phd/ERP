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

void test('production fulfillment intent keeps the selected evidence and rejects duplicate or malformed lines', () => {
  const itemId = randomUUID();
  const body = productionCommandBody('DeclareProductionFulfillment', randomUUID(), {
    lines: [{ itemId, evidenceBinding: 'a'.repeat(64) }],
  });
  assert.equal(validProductionBody(body), true);
  const parsed = JSON.parse(body) as {
    payload: { lines: { itemId: string; evidenceBinding: string }[] };
  };
  parsed.payload.lines.push({ ...parsed.payload.lines[0]! });
  assert.equal(validProductionBody(JSON.stringify(parsed)), false);
  parsed.payload.lines.pop();
  parsed.payload.lines[0]!.evidenceBinding = 'not-a-binding';
  assert.equal(validProductionBody(JSON.stringify(parsed)), false);
});

void test('planning correction stores exact blocked report identity and retains legacy recovery validation', () => {
  const instruction = { description: 'test', mode: 'PROCESS', input: { kind: 'ISSUED' } };
  const body = productionCommandBody('SetStationInstruction', randomUUID(), {
    expectedRevision: 1,
    expectedBlockedEventId: '9007199254740993',
    instruction,
  });
  assert.equal(validProductionBody(body), true);
  const parsed = JSON.parse(body) as { payload: { expectedBlockedEventId?: string } };
  assert.equal(parsed.payload.expectedBlockedEventId, '9007199254740993');
  delete parsed.payload.expectedBlockedEventId;
  assert.equal(validProductionBody(JSON.stringify(parsed)), true);
  parsed.payload.expectedBlockedEventId = '01';
  assert.equal(validProductionBody(JSON.stringify(parsed)), false);
});

void test('Planning retains the command byte bound for combined multi-material and Persian basis input', () => {
  assert.throws(
    () =>
      productionCommandBody('DraftProductionOrder', randomUUID(), {
        salesOrderId: randomUUID(),
        itemId: randomUUID(),
        materialBasis: { plannedInputKg: '110', basis: 'ف'.repeat(1000) },
        initialMaterials: Array.from({ length: 16 }, () => ({
          allocationId: randomUUID(),
          unitId: randomUUID(),
          kg: '1',
        })),
      }),
    RangeError,
  );
});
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
  reportValidity() {
    return true;
  }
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
  listeners = new Map<string, ((event: { preventDefault(): void }) => void)[]>();
  private text = '';
  constructor(readonly tagName: string) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.replaceChildren();
    this.text = v;
  }
  private nodes(children: (Element | string)[]) {
    return children.map((child) => {
      if (typeof child !== 'string') return child;
      const text = new Element('#text');
      text.text = child;
      return text;
    });
  }
  append(...children: (Element | string)[]) {
    for (const c of this.nodes(children)) {
      c.parent = this;
      this.children.push(c);
    }
  }
  prepend(...children: (Element | string)[]) {
    for (const c of this.nodes(children).reverse()) {
      c.parent = this;
      this.children.unshift(c);
    }
  }
  replaceChildren(...children: (Element | string)[]) {
    for (const child of this.children) child.parent = undefined;
    if (Element.focused && this.contains(Element.focused)) Element.focused = undefined;
    this.text = '';
    this.children = [];
    this.append(...children);
  }
  setAttribute(k: string, v: string) {
    this.attributes.set(k, v);
  }
  removeAttribute(k: string) {
    this.attributes.delete(k);
  }
  addEventListener(k: string, f: (event: { preventDefault(): void }) => void) {
    this.listeners.set(k, [...(this.listeners.get(k) ?? []), f]);
  }
  emit(k: string) {
    for (const f of this.listeners.get(k) ?? []) f({ preventDefault() {} });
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
function all(root: Element, includeHidden = false): Element[] {
  return root.hidden && !includeHidden
    ? []
    : [root, ...root.children.flatMap((child) => all(child, includeHidden))];
}
const spin = () => new Promise<void>((resolve) => setImmediate(resolve));
function harness({
  piece = false,
  nominated = piece,
  stationRows = [],
}: {
  piece?: boolean;
  nominated?: boolean;
  stationRows?: {
    station: string;
    displayName: string;
    active: boolean;
    observedSessionActive: boolean;
    pendingTaskCount: number;
    eligibleOperators: { accountId: string; username: string }[];
  }[];
} = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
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
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { confirm: () => true },
  });
  const root = new Element('section'),
    outside = new Element('button'),
    customerId = randomUUID(),
    salesOrderId = randomUUID(),
    itemId = randomUUID(),
    unitId = randomUUID();
  body.append(root, outside);
  let current = true,
    blocked = false,
    remembered: ReturnType<ProductionDependencies['resume']>,
    nextWrite: Awaited<ReturnType<ProductionDependencies['command']>> = 'accepted';
  let firstOperationState = 'PLANNED',
    executionOpened = 0;
  let uncertainBody: string | undefined;
  const instructions = new Map<string, Record<string, unknown>>();
  const blockedReports = new Map<
    string,
    {
      blockedEventId: string;
      blockedReport: {
        data: { reasonCode: string; reason: string; observations?: string };
        occurredAt: string;
      };
    }
  >();
  let order:
    | {
        id: string;
        salesOrderId: string;
        customerId: string;
        itemId: string;
        state: string;
        routeVersion: number;
        route: { id: string; station: string }[];
        materialBasis?: unknown;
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
    resume: () => remembered,
    remember: (selection) => {
      remembered = selection;
    },
    viewExecution: () => {
      executionOpened++;
    },
    error: () => 'خطای خواندن؛ تازه‌سازی کنید.',
    async api<T>(path: string, body: object, customer: string | undefined): Promise<T> {
      requests.push({ path, body, ...(customer === undefined ? {} : { customer }) });
      if (hold) return (await hold) as T;
      if (path.endsWith('station-catalog'))
        return {
          stations: ['PUNCH', 'PLASMA', 'ANGLE_SHEAR'].map((stationId) => ({
            stationId,
            displayName: stationId,
            active: true,
          })),
        } as T;
      let data: unknown;
      if (path.endsWith('customers/query'))
        data = { items: [{ customerId, displayName: '<script>private</script>' }] };
      else if (path.endsWith('stations/query')) {
        const secondPage = 'cursor' in body;
        data = {
          items: stationRows.slice(secondPage ? 25 : 0, secondPage ? 50 : 25),
          ...(!secondPage && stationRows.length > 25 ? { nextCursor: 'station-page-2' } : {}),
        };
      } else if (path.endsWith('demand/query'))
        data = {
          items: [
            {
              orderId: salesOrderId,
              customerId,
              customerName: '<script>private</script>',
              confirmedAt: '2026-11-16T00:00:00Z',
            },
          ],
        };
      else if (path.endsWith('demand/detail'))
        data = {
          orderId: salesOrderId,
          customerId,
          confirmedAt: '2026-11-16T00:00:00Z',
          ...(piece ? { massStatus: 'REQUIRES_TECHNICAL_ASSESSMENT' } : {}),
          items: [
            {
              id: itemId,
              type: 'SHEET',
              allowPartialShipment: true,
              ...(piece
                ? {
                    requestedPieces: '24',
                    dimensionsMm: { thickness: '1.2', width: '1250', length: '2400' },
                  }
                : { demandedKg: '5' }),
            },
          ],
          makeCandidates: nominated
            ? [
                {
                  itemId,
                  unitId,
                  kind: 'COIL',
                  availableKg: '110',
                  currentAvailableKg: '110',
                  eligible: true,
                  internalCode: 'COIL-A',
                },
              ]
            : [],
          productionOrders: order ? [order] : [],
        };
      else if (path.endsWith('orders/query')) data = { items: order ? [order] : [] };
      else if (path.endsWith('orders/detail'))
        data = {
          order,
          operations: order!.route.map((r, index) => ({
            ...r,
            index,
            state: index === 0 ? firstOperationState : 'PLANNED',
            ...(instructions.has(r.id) ? { instruction: instructions.get(r.id) } : {}),
            ...(blockedReports.get(r.id) ?? {}),
          })),
          allocations: {
            items: allocations.map((row) => ({
              ...row,
              ...(row.unitId
                ? {
                    source: {
                      internalCode: 'COIL-A',
                      ...(row.state === 'ISSUED'
                        ? { physicalIssuedKg: '110', custody: 'ACTIVE' }
                        : {}),
                    },
                  }
                : {}),
            })),
          },
          referrals: receipts,
        };
      else if (path.endsWith('materials/query'))
        data = {
          items: [
            {
              unitId,
              kind: 'COIL',
              locationId: randomUUID(),
              state: 'AVAILABLE',
              kg: '110',
              internalCode: 'COIL-A',
            },
          ],
        };
      else throw new Error('Unexpected route');
      return {
        data: structuredClone(data),
        observation: {
          snapshotAt: '2026-11-16T00:00:00Z',
          respondedAt: '2026-11-16T00:00:00Z',
          consistency: 'PAGE_SNAPSHOT',
        },
      } as T;
    },
    command(body, scope) {
      assert.equal(scope, customerId);
      const b = JSON.parse(body) as (typeof commands)[number];
      commands.push(b);
      if (nextWrite === 'rejected') return Promise.resolve('rejected');
      if (b.command === 'DraftProductionOrder')
        order = {
          id: b.target.id,
          salesOrderId,
          itemId,
          customerId,
          state: 'DRAFT',
          routeVersion: 0,
          route: [],
          ...(b.payload.materialBasis ? { materialBasis: b.payload.materialBasis } : {}),
        };
      if (b.command === 'PlanProductionOrder') {
        order!.route = b.payload.route as { id: string; station: string }[];
        order!.state = 'PLANNED';
        order!.routeVersion++;
      }
      if (b.command === 'ReleaseProductionOrder') order!.state = 'RELEASED';
      if (b.command === 'SetStationInstruction')
        instructions.set(b.target.id, {
          ...(b.payload.instruction as Record<string, unknown>),
          revision: Number(instructions.get(b.target.id)?.revision ?? 0) + 1,
        });
      if (b.command === 'PlanMaterialAllocation')
        allocations.push({
          id: b.target.id,
          productionOrderId: order!.id,
          state: 'PLANNED',
          kg: String(b.payload.kg),
        });
      if (b.command === 'AllocateProductionMaterial')
        allocations.push({
          id: b.target.id,
          productionOrderId: order!.id,
          state: 'ASSIGNED',
          kg: String(b.payload.kg),
          unitId: String(b.payload.unitId),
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
      if (nextWrite === 'uncertain') {
        uncertainBody = body;
        blocked = true;
      }
      return Promise.resolve(nextWrite);
    },
  };
  const view = createProduction(deps);
  async function click(action: string, index = 0) {
    const b = all(root).filter((e) => e.dataset.action === action)[index];
    assert.ok(b, action);
    assert.equal(b.disabled, false, action + ' enabled');
    b.focus();
    b.emit('click');
    if (b.type === 'submit') b.parent?.emit('submit');
    for (let i = 0; i < 4; i++) await spin();
  }
  function input(id: string, value: string) {
    const f = all(root).find((e) => e.id === id);
    assert.ok(f, id);
    f.value = value;
    f.emit('input');
  }
  async function confirm() {
    assert.equal(
      all(root).some((e) => e.id === 'p5a-confirm-ack'),
      false,
    );
    await click('p5a-confirm');
  }
  return {
    root,
    outside,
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
    instructions,
    blockedReports,
    click,
    input,
    confirm,
    orderState: (state: string) => {
      order!.state = state;
    },
    firstOperationState: (state: string) => {
      firstOperationState = state;
    },
    executionOpened: () => executionOpened,
    nextWrite: (outcome: typeof nextWrite) => {
      nextWrite = outcome;
    },
    pending: () => uncertainBody,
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
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    },
  };
}
void test('station responsibility uses current configured names and does not offer inactive assignments', async () => {
  const active = randomUUID(),
    inactive = randomUUID();
  const h = harness({
    stationRows: [
      {
        station: active,
        displayName: 'پانچ شمال',
        active: true,
        observedSessionActive: false,
        pendingTaskCount: 0,
        eligibleOperators: [{ accountId: randomUUID(), username: 'operator' }],
      },
      {
        station: inactive,
        displayName: 'ایستگاه بایگانی',
        active: false,
        observedSessionActive: false,
        pendingTaskCount: 0,
        eligibleOperators: [{ accountId: randomUUID(), username: 'operator' }],
      },
    ],
  });
  try {
    h.view.show();
    await spin();
    await h.click('p5a-tab-stations');
    assert.ok(h.root.textContent.includes('پانچ شمال'));
    assert.ok(h.root.textContent.includes('ایستگاه بایگانی'));
    assert.ok(h.root.textContent.includes('ایستگاه غیرفعال'));
    assert.ok(all(h.root).some((element) => element.id === 'p5a-station-operator-' + active));
    assert.equal(
      all(h.root).some((element) => element.id === 'p5a-station-operator-' + inactive),
      false,
    );
  } finally {
    h.cleanup();
  }
});
void test('station responsibility reads every page of configured stations', async () => {
  const rows = Array.from({ length: 26 }, (_, index) => ({
    station: randomUUID(),
    displayName: `Station ${index + 1}`,
    active: true,
    observedSessionActive: false,
    pendingTaskCount: 0,
    eligibleOperators: [],
  }));
  const h = harness({ stationRows: rows });
  try {
    h.view.show();
    await spin();
    await h.click('p5a-tab-stations');
    assert.ok(h.root.textContent.includes('Station 26'));
    assert.ok(
      h.requests.some(
        (request) => request.path.endsWith('stations/query') && 'cursor' in request.body,
      ),
    );
  } finally {
    h.cleanup();
  }
});
void test('initial review requires material choice and advances directly with an unissued material plan', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    const tabs = all(h.root).filter((entry) => entry.dataset.action?.startsWith('p5a-tab-'));
    assert.deepEqual(
      tabs.map((entry) => entry.textContent),
      [
        'سفارش‌های جدید',
        'در حال برنامه‌ریزی',
        'در حال تولید',
        'در انتظار اعزام',
        'مدیریت ایستگاه‌ها',
        'سوابق سفارش‌ها',
      ],
    );
    assert.equal(h.root.textContent.includes('ارجاع فنی سفارش فروش'), false);
    await h.click('p5a-select-demand');
    await h.click('p5a-draft');
    assert.equal(h.commands.length, 0);
    assert.ok(h.root.textContent.includes('ماده مناسب را'));
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    const materials = h.commands[0]?.payload.initialMaterials as Record<string, unknown>[];
    assert.equal(materials.length, 1);
    assert.equal(materials[0]?.unitId, h.unitId);
    assert.equal(materials[0]?.kg, '5');
    assert.ok(all(h.root).some((entry) => entry.dataset.action === 'p5a-add-route'));
    assert.equal(
      h.commands.some((entry) => /Issue|Start/.test(entry.command)),
      false,
    );
  } finally {
    h.cleanup();
  }
});
void test('saving another instruction preserves revision-bound field and material drafts until explicit discard or session clear', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    await h.click('p5a-add-route');
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    const route = h.commands.find((command) => command.command === 'PlanProductionOrder')!.payload
      .route as { id: string }[];
    const first = route[0]!.id,
      last = route[1]!.id;
    h.allocations.push({
      id: randomUUID(),
      productionOrderId: h.commands[0]!.target.id,
      state: 'ASSIGNED',
      kg: '5',
      unitId: h.unitId,
    });
    await h.click('p5a-refresh-order');
    h.input('p5a-instruction-description-' + first, 'Unsaved first station work');
    h.input('p5a-instruction-notes-' + first, 'Retain precise technical notes');
    const choice = all(h.root, true).find(
      (el) => el.id === 'p5a-instruction-input-choice-' + first,
    )!;
    choice.value = 'SELECTED';
    choice.emit('change');
    const chosen = all(h.root, true).find(
      (el) => el.id === 'p5a-instruction-unit-' + first + '-' + h.unitId,
    )!;
    chosen.checked = true;
    chosen.emit('change');
    h.input('p5a-instruction-description-' + last, 'Canonical second station work');
    h.input('p5a-instruction-output-' + last, 'Approved final sheets');
    all(h.root, true)
      .find((el) => el.id === 'p5a-instruction-output-' + last)!
      .parent!.parent!.emit('submit');
    for (let index = 0; index < 5; index++) await spin();
    assert.equal(
      all(h.root, true).find((el) => el.id === 'p5a-instruction-description-' + first)!.value,
      'Unsaved first station work',
    );
    assert.equal(
      all(h.root, true).find((el) => el.id === 'p5a-instruction-notes-' + first)!.value,
      'Retain precise technical notes',
    );
    assert.equal(h.view.hasUnsavedWork(), true);
    assert.equal(
      all(h.root, true).find((el) => el.id === 'p5a-instruction-unit-' + first + '-' + h.unitId)!
        .checked,
      true,
    );
    assert.equal(
      h.commands.filter((command) => command.command === 'SetStationInstruction').length,
      1,
    );
    assert.equal(h.instructions.get(last)?.description, 'Canonical second station work');
    const discard = window.confirm.bind(window);
    window.confirm = () => {
      throw new Error(
        'Same-order navigation must preserve instruction drafts without a discard prompt',
      );
    };
    await h.click('p5a-stage-material');
    await h.click('p5a-stage-route');
    assert.equal(
      all(h.root, true).find((el) => el.id === 'p5a-instruction-description-' + first)!.value,
      'Unsaved first station work',
    );
    assert.equal(
      all(h.root, true).find((el) => el.id === 'p5a-instruction-unit-' + first + '-' + h.unitId)!
        .checked,
      true,
    );
    assert.equal(h.view.hasUnsavedWork(), true);
    window.confirm = discard;
    assert.equal(h.view.canLeave(), true);
    await h.click('p5a-refresh-order');
    assert.equal(
      all(h.root, true).find((el) => el.id === 'p5a-instruction-description-' + first)!.value,
      '',
    );
    assert.equal(h.view.hasUnsavedWork(), false);
    h.input('p5a-instruction-description-' + first, 'Private session draft');
    assert.equal(h.view.hasUnsavedWork(), true);
    h.view.clear();
    assert.equal(h.view.hasUnsavedWork(), false);
    assert.equal(h.root.children.length, 0);
  } finally {
    h.cleanup();
  }
});
void test('Planning can author approved output on a final PROCESS instruction without granting consumption', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    await h.click('p5a-add-route');
    h.input('p5a-route-station', 'ANGLE_SHEAR');
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    const route = h.commands.find((command) => command.command === 'PlanProductionOrder')!.payload
      .route as { id: string }[];
    const last = route.at(-1)!.id;
    const description = all(h.root, true).find(
      (el) => el.id === 'p5a-instruction-description-' + last,
    )!;
    const output = all(h.root, true).find((el) => el.id === 'p5a-instruction-output-' + last)!;
    const max = all(h.root, true).find((el) => el.id === 'p5a-instruction-max-' + last)!;
    assert.ok(description && output && max);
    assert.equal(output.disabled, false);
    assert.equal(output.parent?.hidden, false);
    assert.equal(max.disabled, true);
    description.value = 'Finish the predecessor sheet output';
    output.value = 'Approved final sheet specification';
    output.parent.parent!.emit('submit');
    for (let index = 0; index < 5; index++) await spin();
    const saved = h.commands.find((command) => command.command === 'SetStationInstruction');
    assert.ok(saved);
    const instruction = saved.payload.instruction as Record<string, unknown>;
    assert.equal(instruction.mode, 'PROCESS');
    assert.equal(instruction.maxInputKg, undefined);
    assert.deepEqual(instruction.input, { kind: 'PREDECESSOR' });
    assert.deepEqual(instruction.output, { kind: 'SHEET', description: output.value });
  } finally {
    h.cleanup();
  }
});
void test('manager reviews the current blocked report before submitting its bound correction', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    const route = h.commands.find((command) => command.command === 'PlanProductionOrder')!.payload
      .route as { id: string }[];
    const op = route[0]!.id;
    h.instructions.set(op, {
      revision: 1,
      description: 'Existing task',
      mode: 'PROCESS',
      input: { kind: 'ISSUED' },
      output: { kind: 'SHEET', description: 'Existing output' },
    });
    h.blockedReports.set(op, {
      blockedEventId: '37',
      blockedReport: {
        data: {
          reasonCode: 'MACHINE_FAILURE',
          reason: 'Distinct current report',
          observations: 'Observed detail',
        },
        occurredAt: '2026-11-17T00:00:00Z',
      },
    });
    h.orderState('IN_PROGRESS');
    await h.click('p5a-refresh-order');
    await h.click('p5a-stage-route');
    assert.ok(h.root.textContent.includes('گزارش مشکل فعلی'));
    assert.ok(h.root.textContent.includes('خرابی دستگاه'));
    assert.ok(h.root.textContent.includes('Distinct current report'));
    assert.ok(h.root.textContent.includes('Observed detail'));
    assert.ok(h.root.textContent.includes('زمان گزارش'));
    h.input('p5a-instruction-description-' + op, 'Corrected task');
    all(h.root, true)
      .find((el) => el.id === 'p5a-instruction-description-' + op)!
      .parent!.parent!.emit('submit');
    await spin();
    await h.confirm();
    const correction = h.commands.find((command) => command.command === 'SetStationInstruction');
    assert.equal(correction?.payload.expectedBlockedEventId, '37');
  } finally {
    h.cleanup();
  }
});
void test('manager explicitly discovers, drafts, revises route, releases, allocates, issues and refers with authoritative readbacks', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    const demandRead = h.requests.find((request) => request.path === '/production/v1/demand/query');
    assert.ok(demandRead);
    assert.equal(demandRead.customer, undefined);
    assert.ok(!all(h.root).some((e) => e.dataset.action === 'p5a-select-customer'));
    assert.ok(h.root.textContent.includes('<script>private</script>'));
    assert.equal(
      all(h.root).some((e) => e.tagName === 'script'),
      false,
    );
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    assert.equal(h.commands.length, 1);
    assert.equal(h.commands[0]?.command, 'DraftProductionOrder');
    assert.ok(h.root.textContent.includes('دستور تولید ایجاد شد'));
    assert.ok(!all(h.root).some((e) => e.dataset.action === 'p5a-select-demand'));
    await h.click('p5a-add-route');
    h.input('p5a-route-station', 'PUNCH');
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    await h.click('p5a-stage-material');
    assert.equal(h.commands[1]?.command, 'PlanProductionOrder');
    assert.equal(h.commands[1]?.payload.expectedRouteVersion, 0);
    assert.ok(!all(h.root).some((e) => e.dataset.action === 'p5a-add-route'));
    await h.click('p5a-select-material');
    h.input('p5a-allocation-kg', '70.123456789012345678');
    await h.click('p5a-plan-allocation');
    assert.equal(h.commands[2]?.command, 'AllocateProductionMaterial');
    assert.deepEqual(h.commands[2]?.payload, {
      productionOrderId: h.commands[0]?.target.id,
      unitId: h.unitId,
      kg: '70.123456789012345678',
    });
    assert.ok(!all(h.root).some((e) => e.id === 'p5a-allocation-kg'));
    await h.click('p5a-release-order');
    await h.click('p5a-cancel');
    assert.ok(Element.focused && h.root.contains(Element.focused));
    assert.equal(Element.focused.dataset.action, 'p5a-release-order');
    await h.click('p5a-release-order');
    assert.ok(h.root.textContent.includes('مسیر همین نسخه'));
    await h.confirm();
    assert.equal(h.commands[3]?.payload.expectedRouteVersion, 1);
    assert.ok(!all(h.root).some((e) => e.dataset.ready === 'true'));
    await h.click('p5a-issue');
    assert.ok(h.root.textContent.includes('کل واحد'));
    await h.confirm();
    assert.deepEqual(h.commands[4]?.payload, {
      expectedUnitId: h.unitId,
      expectedPhysicalKg: '110',
    });
    assert.ok(h.root.textContent.includes('وزن کل تحویل‌شده'));
    assert.ok(all(h.root).some((e) => e.dataset.ready === 'true'));
    const steps = all(h.root).find(
      (e) => e.attributes.get('aria-label') === 'مراحل آماده‌سازی دستور تولید',
    );
    assert.ok(steps?.children.length);
    assert.ok(steps.children.every((entry) => entry.dataset.complete === 'true'));
    assert.ok(
      !all(h.root).some(
        (e) => e.dataset.action === 'p5a-issue' || e.dataset.action === 'p5a-materials',
      ),
    );
    assert.equal(
      all(h.root).find((e) => e.dataset.action === 'p5a-supplement')?.parent?.tagName,
      'details',
    );
    const beforeExecution = h.commands.length;
    await h.click('p5a-view-execution');
    assert.equal(h.executionOpened(), 1);
    assert.equal(h.commands.length, beforeExecution);
    h.firstOperationState('IN_PROGRESS');
    await h.click('p5a-refresh-order');
    assert.ok(!all(h.root).some((e) => e.dataset.ready === 'true'));
    assert.ok(!all(h.root).some((e) => e.dataset.action === 'p5a-referral'));
    h.orderState('IN_PROGRESS');
    await h.click('p5a-refresh-order');
    await h.click('p5a-referral');
    await h.confirm();
    assert.equal(new Set(h.commands.map((c) => c.command)).size, 6);
    assert.equal(h.receipts.length, 1);
    const serverTimestamp = '2026-11-16T00:00:00Z';
    const observation = all(h.root).find((e) => e.className === 'planning-observed');
    assert.ok(observation);
    assert.equal(observation.children[0]!.tagName, 'summary');
    assert.ok(observation.children[0]!.textContent.startsWith('آخرین مشاهده'));
    assert.equal(observation.children[1]!.tagName, 'bdi');
    assert.equal(observation.children[1]!.dir, 'ltr');
    assert.equal(observation.children[1]!.textContent, serverTimestamp);
    assert.equal(h.receipts[0]!.occurredAt, serverTimestamp);
    assert.ok(h.root.textContent.includes(h.receipts[0]!.nextOperationId));
    assert.ok(
      h.requests
        .filter(
          (r) =>
            r !== demandRead &&
            !r.path.endsWith('customers/query') &&
            !r.path.endsWith('station-catalog') &&
            !r.path.endsWith('stations/query'),
        )
        .every((r) => r.customer === h.customerId),
    );
    assert.ok(
      h.requests
        .filter((r) => r.path.endsWith('stations/query'))
        .every((r) => r.customer === undefined),
    );
    assert.equal(
      h.commands.some((c) => /Start|Complete/.test(c.command)),
      false,
    );
  } finally {
    h.cleanup();
  }
});

void test('dimensional Planning requires the input-weight basis and opens an existing order after refresh', async () => {
  const h = harness({ piece: true });
  try {
    h.view.show();
    await spin();
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    assert.ok(h.root.textContent.includes('تعداد درخواستی (عدد): 24'));
    assert.ok(h.root.textContent.includes('COIL-A'));
    await h.click('p5a-draft');
    assert.equal(h.commands.length, 0);
    h.input('p5a-material-basis-kg', '110');
    await h.click('p5a-draft');
    assert.equal(h.commands.length, 0);
    assert.equal(
      all(h.root)
        .find((x) => x.id === 'p5a-material-basis-note')
        ?.attributes.get('aria-invalid'),
      'true',
    );
    h.input('p5a-material-basis-note', 'برگه ساخت آزمایشی');
    await h.click('p5a-draft');
    assert.deepEqual(h.commands[0]?.payload.materialBasis, {
      plannedInputKg: '110',
      basis: 'برگه ساخت آزمایشی',
    });
    h.view.clear();
    h.view.show();
    for (let i = 0; i < 6; i++) await spin();
    assert.ok(all(h.root).some((x) => x.dataset.action === 'p5a-add-route'));
    assert.ok(!all(h.root).some((x) => x.dataset.action === 'p5a-draft'));
    assert.equal(h.commands.length, 1);
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    await h.click('p5a-stage-material');
    const filters = (h.requests.at(-1)?.body as { filters: object }).filters;
    assert.deepEqual(filters, { unitIds: [h.unitId] });
    assert.ok(all(h.root).some((x) => x.id === 'p5a-proposed-materials'));
    assert.ok(all(h.root).some((x) => x.id === 'p5a-allocation-kg'));
    assert.ok(!all(h.root).some((x) => x.id === 'production-material-unit-id'));
    await h.click('p5a-open-inventory');
    assert.ok(all(h.root).some((x) => x.id === 'production-material-unit-id'));
  } finally {
    h.cleanup();
  }
});

void test('an uncertain route save preserves the exact envelope and advances only after authoritative recovery', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    await h.click('p5a-add-route');
    h.nextWrite('uncertain');
    await h.click('p5a-save-route');
    const pending = h.pending();
    assert.ok(pending);
    assert.equal(pending, JSON.stringify(h.commands.at(-1)));
    assert.ok(h.root.textContent.includes('همین درخواست را بازیابی کنید'));
    assert.ok(all(h.root).find((x) => x.dataset.action === 'p5a-save-route')?.disabled);
    assert.ok(!all(h.root).some((x) => x.dataset.action === 'p5a-select-material'));
    h.setBlocked(false);
    await h.view.refreshAfterCommand(pending);
    await h.click('p5a-stage-material');
    assert.ok(all(h.root).some((x) => x.dataset.action === 'p5a-select-material'));
    assert.equal(h.commands.length, 2);
  } finally {
    h.cleanup();
  }
});

async function prepareAllocationRelease(h: ReturnType<typeof harness>) {
  h.view.show();
  await spin();
  await h.click('p5a-select-demand');
  await h.click('p5a-review-inventory');
  await h.click('p5a-review-select-material');
  await h.click('p5a-draft');
  await h.click('p5a-add-route');
  await h.click('p5a-save-route');
  await h.click('p5a-stage-material');
  await h.click('p5a-select-material');
  h.input('p5a-allocation-kg', '1');
  await h.click('p5a-plan-allocation');
  await h.click('p5a-stage-material');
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
  const result = all(h.root, true).find(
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
    const technicalOrder = all(h.root).find(
      (e) => e.tagName === 'details' && e.textContent.includes(h.commands[0]!.target.id),
    );
    assert.ok(technicalOrder);
    const input = h.outside;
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
      const input = h.outside;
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
    const input = h.outside;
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
      if (unavailable === 'hidden') h.root.hidden = true;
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
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    await h.click('p5a-stage-material');
    await h.click('p5a-stage-release');
    await h.click('p5a-release-order');
    await h.click('p5a-cancel');
    assert.equal(h.commands.length, 2);
    await h.click('p5a-stage-material');
    await h.click('p5a-select-material');
    const before = h.commands.length;
    h.input('p5a-allocation-kg', '110.000000000000000001');
    await h.click('p5a-plan-allocation');
    assert.equal(h.commands.length, before);
    assert.ok(h.root.textContent.includes('حداکثر برابر وزن مشاهده‌شده'));
    assert.equal(
      all(h.root)
        .find((e) => e.id === 'p5a-allocation-kg')
        ?.attributes.get('aria-invalid'),
      'true',
    );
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

void test('business searches use text while invalid technical order UUID stays local and links to the field', async () => {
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
    const link = Element.focused?.querySelector('a');
    assert.ok(link);
    link.emit('click');
    assert.equal(Element.focused, field);
  }
  try {
    h.view.show();
    await spin();
    h.input('production-demand-order-id', 'ورق');
    await h.click('production-demand-order-id-search');
    assert.deepEqual((h.requests.at(-1)?.body as { filters: object }).filters, { search: 'ورق' });
    await h.click('p5a-tab-planning');
    await h.click('p5a-select-customer');
    await invalid('production-production-order-id');
    await h.click('p5a-tab-demands');
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    await h.click('p5a-stage-material');
    h.input('production-material-unit-id', 'COIL-A');
    await h.click('production-material-unit-id-search');
    assert.deepEqual((h.requests.at(-1)?.body as { filters: object }).filters, {
      internalCode: 'COIL-A',
    });
  } finally {
    h.cleanup();
  }
});

void test('entering command confirmation fences an older outstanding detail read without changing its reviewed context', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    await h.click('p5a-select-demand');
    await h.click('p5a-review-inventory');
    await h.click('p5a-review-select-material');
    await h.click('p5a-draft');
    await h.click('p5a-add-route');
    await h.click('p5a-save-route');
    await h.click('p5a-stage-material');
    await h.click('p5a-stage-release');
    let finish: (value: unknown) => void = () => {};
    h.hold(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await h.click('p5a-refresh-order');
    await h.click('p5a-release-order');
    const before = h.root.textContent,
      count = h.commands.length;
    finish({
      data: { order: { id: 'late-foreign-order', route: [] } },
      observation: { snapshotAt: '2026-11-17T00:00:00Z' },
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
