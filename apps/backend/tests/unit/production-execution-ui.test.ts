import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  createExecution,
  executionCommandBody,
  executionRoleAllows,
  validExecutionBody,
  type ExecutionDependencies,
} from '../../src/operator/execution.js';

const empty = () => ({ inputs: [], outputs: [], residuals: [], scraps: [], finalizeUnitIds: [] });
function batch() {
  const source = randomUUID(),
    result = randomUUID();
  return {
    inputs: [{ unitId: source, kg: '9007199254740993.123456789012345678' }],
    outputs: [
      {
        unitId: result,
        kg: '9007199254740993.123456789012345678',
        kind: 'ورق',
        locationId: randomUUID(),
        sourceUnitIds: [source],
      },
    ],
    residuals: [],
    scraps: [],
    finalizeUnitIds: [],
  };
}
void test('execution envelope preserves exact actual kg and existing role/target semantics', () => {
  const body = executionCommandBody('CompleteProductionOperation', randomUUID(), batch());
  assert.ok(validExecutionBody(body, 'ACT-OP'));
  assert.equal(validExecutionBody(body, 'ACT-PLAN'), false);
  assert.ok(
    validExecutionBody(executionCommandBody('CompleteProductionOperation', randomUUID(), empty())),
  );
  assert.equal(executionRoleAllows('CloseProductionOrder', 'ACT-OP'), false);
  assert.equal(executionRoleAllows('StartProductionOperation', 'ACT-PLAN'), false);
  assert.equal(executionRoleAllows('CompleteProductionOrder', 'ACT-PLAN'), true);
  const parsed = JSON.parse(body) as Record<string, unknown>;
  for (const patch of [
    { command: 'RecordStationReferral' },
    { target: { kind: 'production-order', id: randomUUID() } },
    { idempotency_key: 'new' },
    { preconditions: { expectedVersion: 1 } },
    { actor: 'manager' },
  ])
    assert.equal(validExecutionBody(JSON.stringify({ ...parsed, ...patch })), false);
});
void test('completion rejects imbalanced, duplicated, foreign-source and over-envelope requests without splitting', () => {
  const original = batch();
  const invalid = [
    {
      ...original,
      outputs: [{ ...original.outputs[0]!, kg: '9007199254740993.123456789012345677' }],
    },
    { ...original, inputs: [...original.inputs, ...original.inputs] },
    { ...original, outputs: [{ ...original.outputs[0]!, unitId: original.inputs[0]!.unitId }] },
    { ...original, outputs: [{ ...original.outputs[0]!, sourceUnitIds: [randomUUID()] }] },
    {
      ...original,
      outputs: [
        {
          ...original.outputs[0]!,
          sourceUnitIds: [original.inputs[0]!.unitId, original.inputs[0]!.unitId],
        },
      ],
    },
    { ...original, outputs: [{ ...original.outputs[0]!, kind: 'bad\nlabel' }] },
    { ...original, inputs: [{ ...original.inputs[0]!, kg: '1e3' }] },
    { ...original, finalizeUnitIds: [original.inputs[0]!.unitId] },
    { ...original, scraps: [{ kg: '1', sourceUnitId: randomUUID() }] },
  ];
  for (const payload of invalid)
    assert.throws(() => executionCommandBody('CompleteProductionOperation', randomUUID(), payload));
  const source = randomUUID();
  const oversized = {
    inputs: [{ unitId: source, kg: '32' }],
    outputs: Array.from({ length: 32 }, () => ({
      unitId: randomUUID(),
      kg: '1',
      kind: 'SHEET',
      locationId: randomUUID(),
      sourceUnitIds: [source],
    })),
    residuals: [],
    scraps: [],
    finalizeUnitIds: [],
  };
  assert.throws(() => executionCommandBody('CompleteProductionOperation', randomUUID(), oversized));
});
void test('same-request completion supports classified leftovers and intact WIP finalization without counting it as new kg', () => {
  const source = randomUUID(),
    locationId = randomUUID();
  const payload = {
    inputs: [{ unitId: source, kg: '10' }],
    outputs: [
      { unitId: randomUUID(), kg: '7', kind: 'SHEET', locationId, sourceUnitIds: [source] },
    ],
    residuals: [
      { unitId: randomUUID(), kg: '2', kind: 'RESIDUAL', locationId, sourceUnitId: source },
    ],
    scraps: [{ kg: '1', sourceUnitId: source }],
    finalizeUnitIds: [randomUUID()],
  };
  assert.ok(
    validExecutionBody(executionCommandBody('CompleteProductionOperation', randomUUID(), payload)),
  );
  assert.ok(
    validExecutionBody(
      executionCommandBody('CompleteProductionOperation', randomUUID(), {
        ...empty(),
        finalizeUnitIds: [randomUUID()],
      }),
    ),
  );
});

class Element {
  children: Element[] = [];
  parent: Element | undefined;
  text = '';
  value = '';
  id = '';
  checked = false;
  disabled = false;
  hidden = false;
  dir = '';
  type = '';
  className = '';
  tabIndex = 0;
  maxLength = 0;
  inputMode = '';
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  listeners = new Map<string, (() => void)[]>();
  constructor(readonly tagName: string) {}
  get textContent(): string {
    return this.text + this.children.map((r) => r.textContent).join('');
  }
  set textContent(v: string) {
    this.replaceChildren();
    this.text = v;
  }
  append(...rows: Element[]) {
    for (const row of rows) {
      row.parent = this;
      this.children.push(row);
    }
  }
  replaceChildren(...rows: Element[]) {
    for (const row of this.children) row.parent = undefined;
    this.children = [];
    this.text = '';
    this.append(...rows);
  }
  setAttribute(key: string, value: string) {
    this.attributes.set(key, value);
  }
  addEventListener(event: string, callback: () => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), callback]);
  }
  emit(event: string) {
    for (const callback of this.listeners.get(event) ?? []) callback();
  }
  focus() {}
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((r) => r !== this);
    this.parent = undefined;
  }
}
const all = (root: Element): Element[] => [root, ...root.children.flatMap(all)];
const spin = () => new Promise<void>((resolve) => setImmediate(resolve));
function harness() {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document'),
    root = new Element('main');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: (tag: string) => new Element(tag),
      getElementById: (id: string) => all(root).find((r) => r.id === id),
    },
  });
  const customerId = randomUUID(),
    orderId = randomUUID(),
    opId = randomUUID(),
    nextOrderId = randomUUID(),
    nextOpId = randomUUID(),
    unitId = randomUUID(),
    locationId = randomUUID();
  const sends: string[] = [],
    calls: string[] = [];
  let blocked = false,
    allowed = true,
    role: 'ACT-OP' | 'ACT-PLAN' = 'ACT-OP';
  let pendingCustomers: Promise<unknown> | undefined;
  let pendingMaterials: Promise<unknown> | undefined;
  let paginateWork = false;
  const deps: ExecutionDependencies = {
    root: root as unknown as HTMLElement,
    role: () => role,
    canUse: () => allowed,
    writeBlocked: () => blocked,
    customerChanged: () => true,
    error: (e) => (e instanceof Error ? e.message : 'خطا'),
    command: (body) => {
      sends.push(body);
      blocked = true;
      return Promise.resolve('uncertain');
    },
    api: async <T>(path: string, body: object) => {
      calls.push(path);
      let data: unknown;
      if (path.endsWith('customers/query')) {
        if (pendingCustomers) return (await pendingCustomers) as T;
        data = { items: [{ customerId }] };
      } else if (path.endsWith('work/query')) {
        const nextPage = 'cursor' in body;
        data = {
          items: [
            {
              operationId: opId,
              productionOrderId: orderId,
              salesOrderId: randomUUID(),
              itemId: randomUUID(),
              station: 'PUNCH',
              index: 0,
              state: 'IN_PROGRESS',
              orderState: 'IN_PROGRESS',
              predecessorComplete: true,
            },
            {
              operationId: nextOpId,
              productionOrderId: nextOrderId,
              salesOrderId: randomUUID(),
              itemId: randomUUID(),
              station: 'PUNCH',
              index: 0,
              state: 'IN_PROGRESS',
              orderState: 'IN_PROGRESS',
              predecessorComplete: true,
            },
          ].filter((row) => !paginateWork || row.operationId === (nextPage ? nextOpId : opId)),
          ...(paginateWork && !nextPage ? { nextCursor: 'page-two' } : {}),
        };
      } else if (path.endsWith('work/detail')) {
        const second = 'productionOrderId' in body && body.productionOrderId === nextOrderId;
        data = {
          order: {
            id: second ? nextOrderId : orderId,
            salesOrderId: randomUUID(),
            itemId: randomUUID(),
            state: 'IN_PROGRESS',
            routeVersion: 1,
          },
          operations: [
            {
              id: second ? nextOpId : opId,
              station: 'PUNCH',
              index: 0,
              state: 'IN_PROGRESS',
              predecessorComplete: true,
            },
          ],
        };
      } else if (path.endsWith('materials/query')) {
        if (pendingMaterials) return (await pendingMaterials) as T;
        data = {
          items: [
            {
              unitId,
              kind: 'COIL',
              locationId,
              kg: '12',
              remainingAuthorizedKg: '10',
              state: 'ISSUED_TO_PRODUCTION',
              source: 'ISSUED',
              canFinalize: false,
            },
          ],
        };
      } else if (path.endsWith('activity/query'))
        data = {
          items: [
            {
              id: randomUUID(),
              productionOrderId: orderId,
              operationId: opId,
              kind: 'ENTRY',
              actor: { issuer: 'person', subject: '<unsafe>', role: 'ACT-OP' },
              occurredAt: '2026-11-17T00:00:00Z',
            },
          ],
        };
      else throw new Error('Unexpected route');
      return { data, observation: { snapshotAt: '2026-11-17T00:00:00Z' } } as T;
    },
  };
  const view = createExecution(deps);
  const find = (id: string) => {
    const found = all(root).find((r) => r.id === id);
    assert.ok(found, id);
    return found;
  };
  const click = async (id: string) => {
    const found = find(id);
    assert.equal(found.disabled, false, id);
    found.emit('click');
    await spin();
    await spin();
  };
  async function open() {
    view.show();
    await spin();
    await click('p5b-customer-' + customerId);
    await click('p5b-work-' + opId);
  }
  function restore() {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
  return {
    root,
    view,
    calls,
    sends,
    unitId,
    locationId,
    find,
    click,
    nextOpId,
    open,
    restore,
    block: () => {
      blocked = true;
    },
    role: () => {
      role = 'ACT-PLAN';
    },
    revoke: () => {
      allowed = false;
    },
    defer: (p: Promise<unknown>) => {
      pendingCustomers = p;
    },
    deferMaterials: (p: Promise<unknown>) => {
      pendingMaterials = p;
    },
    paginate: () => {
      paginateWork = true;
    },
  };
}
void test('operator completion form validates exact quantities and preserves one reviewed envelope through uncertain outcome', async () => {
  const h = harness();
  try {
    await h.open();
    assert.match(h.root.textContent, /<unsafe>/);
    assert.ok(h.calls.every((r) => r.startsWith('/production-execution/v1/')));
    await h.click('p5b-add-inputs');
    await h.click('p5b-add-outputs');
    const weights = all(h.root).filter((r) => r.id.startsWith('p5b-kg-') && r.tagName === 'input');
    assert.equal(weights.length, 2);
    weights[0]!.value = '11';
    weights[1]!.value = '10';
    const kind = all(h.root).find((r) => r.id.startsWith('p5b-kind-') && r.tagName === 'input')!;
    kind.value = 'SHEET';
    const source = all(h.root).find(
      (r) => r.id.startsWith('p5b-source-') && r.tagName === 'input',
    )!;
    source.checked = true;
    await h.click('p5b-review-completion');
    assert.equal(h.sends.length, 0);
    assert.equal(weights[0]!.attributes.get('aria-invalid'), 'true');
    assert.equal(h.view.canLeave(), false);
    weights[0]!.value = '10';
    await h.click('p5b-review-completion');
    assert.equal(h.find('p5b-confirm').hidden, false);
    await h.click('p5b-send');
    assert.equal(h.sends.length, 1);
    assert.ok(validExecutionBody(h.sends[0]!, 'ACT-OP'));
    const parsed = JSON.parse(h.sends[0]!) as { payload: { outputs: { unitId: string }[] } };
    assert.ok(parsed.payload.outputs[0]!.unitId);
    assert.equal(weights[0]!.value, '10');
    assert.equal(h.find('p5b-send').disabled, true);
    assert.match(h.root.textContent, /نتیجه نامشخص/);
  } finally {
    h.restore();
  }
});

void test('switching active orders removes the old completion form while new materials are unavailable', async () => {
  const h = harness();
  let fail!: (reason: Error) => void;
  const pending = new Promise<unknown>((resolve, reject) => {
    void resolve;
    fail = reject;
  });
  try {
    await h.open();
    const previous = h.find('p5b-review-completion');
    h.deferMaterials(pending);
    await h.click('p5b-work-' + h.nextOpId);
    assert.ok(!all(h.root).some((element) => element.id === 'p5b-review-completion'));
    previous.emit('click');
    await spin();
    assert.equal(h.find('p5b-confirm').hidden, true);
    fail(Error('Materials unavailable'));
    await spin();
    assert.ok(!all(h.root).some((element) => element.id === 'p5b-review-completion'));
    assert.equal(h.sends.length, 0);
  } finally {
    h.restore();
  }
});

void test('fetching the final work page retires its cursor button and keeps each row once', async () => {
  const h = harness();
  try {
    h.paginate();
    await h.open();
    await h.click('p5b-more-work');
    const rows = all(h.root);
    assert.equal(rows.filter((element) => element.id.startsWith('p5b-work-')).length, 2);
    assert.ok(!rows.some((element) => element.id === 'p5b-more-work'));
    assert.equal(rows.filter((element) => element.id === 'p5b-work-' + h.nextOpId).length, 1);
  } finally {
    h.restore();
  }
});
void test('draft completion blocks navigation until explicit discard; foreign management commands remain unavailable to operator', async () => {
  const h = harness();
  try {
    await h.open();
    assert.equal(
      all(h.root).some((r) => r.id === 'p5b-CloseProductionOrder'),
      false,
    );
    await h.click('p5b-add-inputs');
    assert.equal(h.view.canLeave(), false);
    await h.click('p5b-discard-completion');
    assert.equal(h.view.canLeave(), true);
    h.block();
    h.view.update();
    assert.equal(h.find('p5b-review-completion').disabled, true);
  } finally {
    h.restore();
  }
});
void test('late customer read after session clear cannot restore private work or customer data', async () => {
  const h = harness();
  let finish!: (value: unknown) => void;
  const pending = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  try {
    h.defer(pending);
    h.view.show();
    h.view.clear();
    finish({
      data: { items: [{ customerId: randomUUID() }] },
      observation: { snapshotAt: '2026-11-17T00:00:00Z' },
    });
    await spin();
    assert.equal(h.root.children.length, 0);
    assert.equal(h.view.getCustomer(), undefined);
  } finally {
    h.restore();
  }
});
void test('saved-intent write interlock permits authorized customer selection for read-only recovery context', async () => {
  const h = harness();
  try {
    h.block();
    await h.open();
    assert.ok(h.view.getCustomer());
    assert.ok(h.calls.some((path) => path.endsWith('work/query')));
    assert.equal(h.find('p5b-review-completion').disabled, true);
    assert.equal(h.sends.length, 0);
  } finally {
    h.restore();
  }
});
