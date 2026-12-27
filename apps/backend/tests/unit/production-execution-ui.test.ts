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
void test('manager resolution binds the displayed blocked report while old saved requests remain replayable', () => {
  const body = executionCommandBody('ResolveStationInstruction', randomUUID(), {
    revision: 1,
    expectedBlockedEventId: '9007199254740993',
    reason: 'Reviewed the report',
  });
  assert.equal(validExecutionBody(body, 'ACT-PLAN'), true);
  assert.equal(validExecutionBody(body, 'ACT-OP'), false);
  const parsed = JSON.parse(body) as { payload: { expectedBlockedEventId?: string } };
  assert.equal(parsed.payload.expectedBlockedEventId, '9007199254740993');
  assert.throws(() =>
    executionCommandBody('ResolveStationInstruction', randomUUID(), {
      revision: 1,
      reason: 'Reviewed',
    }),
  );
  const old = parsed;
  delete old.payload.expectedBlockedEventId;
  assert.equal(validExecutionBody(JSON.stringify(old), 'ACT-PLAN'), true);
  old.payload.expectedBlockedEventId = '1e3';
  assert.equal(validExecutionBody(JSON.stringify(old), 'ACT-PLAN'), false);
});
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
void test('station instructions preserve exact actuals and deny all legacy operator authorities', () => {
  const unitId = randomUUID();
  const body = executionCommandBody('ConfirmStationInstruction', randomUUID(), {
    revision: 2,
    inputs: [{ unitId, kg: '110' }],
    output: { kg: '100' },
    remainder: [{ sourceUnitId: unitId, kg: '10' }],
  });
  assert.equal(validExecutionBody(body, 'ACT-OP'), true);
  assert.equal(validExecutionBody(body, 'ACT-PLAN'), false);
  for (const command of [
    'StartProductionOrder',
    'StartProductionOperation',
    'RecordStationEntry',
    'CompleteProductionOperation',
    'CompleteProductionOrder',
    'CloseProductionOrder',
  ] as const)
    assert.equal(executionRoleAllows(command, 'ACT-OP'), false);
  assert.ok(body.includes('110'));
  const classify = executionCommandBody('ClassifyStationMaterial', randomUUID(), {
    revision: 2,
    expectedResultEventId: '9007199254740993',
    residuals: [{ sourceUnitId: unitId, kg: '7' }],
    scraps: [{ sourceUnitId: unitId, kg: '3' }],
  });
  assert.equal(validExecutionBody(classify, 'ACT-PLAN'), true);
  assert.equal(validExecutionBody(classify, 'ACT-OP'), false);
  assert.throws(() =>
    executionCommandBody('ConfirmStationInstruction', randomUUID(), {
      revision: 2,
      inputs: [{ unitId, kg: '110.5' }],
      output: { kg: '110.5' },
    }),
  );
});
void test('execution envelope preserves exact actual kg and existing role/target semantics', () => {
  const body = executionCommandBody('CompleteProductionOperation', randomUUID(), batch());
  assert.equal(validExecutionBody(body, 'ACT-OP'), false);
  assert.ok(
    validExecutionBody(
      executionCommandBody('ConfirmStationInstruction', randomUUID(), { revision: 1 }),
      'ACT-OP',
    ),
  );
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
  required = false;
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
  removeAttribute(key: string) {
    this.attributes.delete(key);
  }
  addEventListener(event: string, callback: () => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), callback]);
  }
  emit(event: string) {
    for (const callback of this.listeners.get(event) ?? [])
      (callback as (event: { preventDefault(): void }) => void)({ preventDefault() {} });
  }
  focus() {}
  contains(el: Element): boolean {
    return this === el || this.children.some((row) => row.contains(el));
  }
  after(el: Element) {
    if (this.parent) {
      const at = this.parent.children.indexOf(this);
      el.parent = this.parent;
      this.parent.children.splice(at + 1, 0, el);
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((r) => r !== this);
    this.parent = undefined;
  }
}
const all = (root: Element): Element[] => [root, ...root.children.flatMap(all)];
const spin = () => new Promise<void>((resolve) => setImmediate(resolve));
function harness(
  options: {
    approvedPieces?: string;
    maxInputKg?: string;
    sourceCount?: 1 | 2;
    waiting?: boolean;
    unassigned?: boolean;
    blockedWork?: boolean;
    reported?: boolean;
  } = {},
) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document'),
    previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window'),
    root = new Element('main');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: (tag: string) => new Element(tag),
      getElementById: (id: string) => all(root).find((r) => r.id === id),
    },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { confirm: () => true },
  });
  const customerId = randomUUID(),
    orderId = randomUUID(),
    opId = randomUUID(),
    nextOrderId = randomUUID(),
    nextOpId = randomUUID(),
    unitId = randomUUID(),
    locationId = randomUUID();
  const unitIds = options.sourceCount === 2 ? [unitId, randomUUID()] : [unitId];
  const instruction = {
    revision: 1,
    description: 'دستور مصوب',
    mode: 'TRANSFORM',
    input: { kind: 'ISSUED' },
    maxInputKg: options.maxInputKg ?? '10',
    output: {
      kind: 'SHEET',
      description: 'خروجی مصوب',
      ...(options.approvedPieces === undefined ? {} : { pieces: options.approvedPieces }),
    },
  };
  const sends: string[] = [],
    calls: string[] = [];
  let blocked = false,
    allowed = true,
    role: 'ACT-OP' | 'ACT-PLAN' = 'ACT-OP';
  let outcome: Awaited<ReturnType<ExecutionDependencies['command']>> = 'uncertain';
  let pendingCustomers: Promise<unknown> | undefined;
  let pendingMaterials: Promise<unknown> | undefined;
  let paginateWork = false;
  let failMaterialsOnce = false;
  const deps: ExecutionDependencies = {
    root: root as unknown as HTMLElement,
    role: () => role,
    stations: () => ['PUNCH'],
    canUse: () => allowed,
    writeBlocked: () => blocked,
    customerChanged: () => true,
    error: (e) => (e instanceof Error ? e.message : 'خطا'),
    command: (body) => {
      sends.push(body);
      if (outcome === 'uncertain') blocked = true;
      return Promise.resolve(outcome);
    },
    api: async <T>(path: string, body: object) => {
      calls.push(path);
      if (path.endsWith('station-catalog'))
        return { stations: [{ stationId: 'PUNCH', displayName: 'پانچ', active: true }] } as T;
      let data: unknown;
      if (path.endsWith('current-station')) {
        data = options.unassigned
          ? {}
          : {
              station: 'PUNCH',
              displayName: 'پانچ شمال',
              operationType: 'PUNCH',
              assignmentId: randomUUID(),
            };
      } else if (path.endsWith('customers/query')) {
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
              state: options.waiting ? 'PLANNED' : 'IN_PROGRESS',
              orderState: 'IN_PROGRESS',
              predecessorComplete: !options.waiting,
              dispatchAuthorized: true,
              customerId,
              instruction,
              blocked: options.blockedWork,
            },
            {
              operationId: nextOpId,
              productionOrderId: nextOrderId,
              salesOrderId: randomUUID(),
              itemId: randomUUID(),
              station: 'PUNCH',
              index: 0,
              state: options.waiting ? 'PLANNED' : 'IN_PROGRESS',
              orderState: 'IN_PROGRESS',
              predecessorComplete: !options.waiting,
              dispatchAuthorized: true,
              customerId,
              instruction,
              blocked: options.blockedWork,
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
              state: options.waiting ? 'PLANNED' : 'IN_PROGRESS',
              predecessorComplete: !options.waiting,
              dispatchAuthorized: true,
              customerId,
              instruction,
              ...(options.reported
                ? {
                    latestEvent: {
                      eventId: '9007199254740993',
                      kind: 'RESULT_REPORTED',
                      occurredAt: '2026-11-17T00:00:00Z',
                      data: {
                        actuals: {
                          inputs: [{ unitId, kg: '10' }],
                          output: { kg: '7' },
                          remainder: [{ sourceUnitId: unitId, kg: '3' }],
                        },
                      },
                    },
                  }
                : {}),
              ...(options.blockedWork
                ? {
                    blocked: true,
                    latestEvent: {
                      eventId: '9007199254740993',
                      kind: 'BLOCKED',
                      occurredAt: '2026-11-17T00:00:00Z',
                      data: { reasonCode: 'OTHER', reason: 'Blocked task' },
                    },
                  }
                : {}),
            },
          ],
        };
      } else if (path.endsWith('materials/query')) {
        if (failMaterialsOnce) {
          failMaterialsOnce = false;
          throw new Error('Synthetic read unavailable');
        }
        if (pendingMaterials) return (await pendingMaterials) as T;
        data = {
          items: unitIds.map((id) => ({
            unitId: id,
            kind: 'COIL',
            locationId,
            kg: '12',
            remainingAuthorizedKg: '10',
            state: 'ISSUED_TO_PRODUCTION',
            source: 'ISSUED',
            canFinalize: false,
          })),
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
    await click(options.waiting ? 'p5b-tab-waiting' : 'p5b-tab-active');
    await click('p5b-work-' + opId);
  }
  function restore() {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
  return {
    root,
    view,
    calls,
    sends,
    unitId,
    unitIds,
    locationId,
    find,
    click,
    nextOpId,
    open,
    restore,
    block: () => {
      blocked = true;
    },
    opId,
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
    failMaterials: () => {
      failMaterialsOnce = true;
    },
    paginate: () => {
      paginateWork = true;
    },
    rejectWrites: () => {
      outcome = 'rejected';
    },
  };
}

void test('manager resolution sends observed report identity and gives actionable stale feedback', async () => {
  const h = harness({ blockedWork: true });
  try {
    h.role();
    h.rejectWrites();
    h.view.show();
    await spin();
    await h.click('p5b-tab-blocked');
    await h.click('p5b-work-' + h.opId);
    const reason = h.find('p5b-resolve-reason');
    reason.value = 'Reviewed report';
    reason.parent!.parent!.emit('submit');
    await spin();
    await spin();
    const sent = JSON.parse(h.sends[0]!) as { payload: { expectedBlockedEventId: string } };
    assert.equal(sent.payload.expectedBlockedEventId, '9007199254740993');
    assert.match(h.find('p5b-status').textContent, /گزارش مشکل.*تازه‌سازی/u);
  } finally {
    h.restore();
  }
});

void test('manager classification binds the displayed result and requires exact source balance', async () => {
  const h = harness({ reported: true });
  try {
    h.role();
    h.rejectWrites();
    await h.open();
    h.find('p5b-classify-residual-0').value = '2';
    h.find('p5b-classify-scrap-0').value = '2';
    const form = h.find('p5b-classify-submit').parent!;
    form.emit('submit');
    assert.equal(h.sends.length, 0);
    assert.match(h.find('p5b-classification-balance').textContent, /تراز برقرار نیست/u);
    h.find('p5b-classify-scrap-0').value = '1';
    form.emit('submit');
    await spin();
    const command = JSON.parse(h.sends[0]!) as {
      command: string;
      payload: Record<string, unknown>;
    };
    assert.equal(command.command, 'ClassifyStationMaterial');
    assert.match(h.find('p5b-status').textContent, /گزارش.*تازه‌سازی/u);
    await h.click('p5b-refresh-detail');
    assert.ok(h.find('p5b-classify-residual-0'));
    assert.deepEqual(command.payload, {
      revision: 1,
      expectedResultEventId: '9007199254740993',
      residuals: [{ sourceUnitId: h.unitId, kg: '2' }],
      scraps: [{ sourceUnitId: h.unitId, kg: '1' }],
    });
  } finally {
    h.restore();
  }
});

void test('operator automatically sees the assigned station name without a classification', async () => {
  const h = harness();
  try {
    h.view.show();
    await spin();
    assert.ok(h.root.textContent.includes('ایستگاه کاری: پانچ شمال'));
    assert.ok(!h.root.textContent.includes('نوع عملیات'));
    assert.equal(
      all(h.root).some((row) => row.id === 'p5b-station-filter'),
      false,
    );
  } finally {
    h.restore();
  }
});

void test('unassigned operator receives manager guidance without a station selector or work read', async () => {
  const h = harness({ unassigned: true });
  try {
    h.view.show();
    await spin();
    assert.ok(h.root.textContent.includes('با مدیر تولید تماس بگیرید'));
    assert.equal(
      all(h.root).some((row) => row.id === 'p5b-station-filter'),
      false,
    );
    assert.equal(
      h.calls.some((path) => path.endsWith('work/query')),
      false,
    );
    assert.equal(h.sends.length, 0);
  } finally {
    h.restore();
  }
});

void test('operator sees approved instruction and sends measured results through one uncertain request', async () => {
  const h = harness();
  try {
    await h.open();
    assert.equal(h.view.hasUnsavedWork(), false);
    await h.click('p5b-result');
    assert.equal(
      all(h.root).filter((el) => el.attributes.get('aria-current') === 'step').length,
      1,
    );
    assert.equal(h.view.hasUnsavedWork(), true);
    assert.ok(h.root.textContent.includes('خروجی تعریف‌شده'));
    assert.equal(
      all(h.root).some((el) => el.id.startsWith('p5b-kind-')),
      false,
    );
    h.find('p5b-actual-input-' + h.unitId).value = '10';
    h.find('p5b-actual-output').value = '9';
    const form = all(h.root).find((el) => el.tagName === 'form')!;
    form.emit('submit');
    await spin();
    assert.equal(h.sends.length, 0);
    assert.equal(h.find('p5b-actual-output').attributes.get('aria-invalid'), 'true');
    h.find('p5b-actual-output').value = '10';
    form.emit('submit');
    await spin();
    await h.click('p5b-confirm');
    assert.equal(h.sends.length, 1);
    assert.ok(validExecutionBody(h.sends[0]!, 'ACT-OP'));
    assert.deepEqual((JSON.parse(h.sends[0]!) as { payload: unknown }).payload, {
      revision: 1,
      inputs: [{ unitId: h.unitId, kg: '10' }],
      output: { kg: '10' },
    });
    assert.equal(h.find('p5b-confirm').disabled, true);
    assert.equal(h.view.hasUnsavedWork(), false);
  } finally {
    h.restore();
  }
});
void test('a failed detail refresh preserves the station snapshot and a successful retry clears the read error', async () => {
  const h = harness();
  try {
    await h.open();
    h.failMaterials();
    await h.click('p5b-refresh-detail');
    assert.ok(h.find('p5b-result'));
    assert.ok(h.find('p5b-refresh-detail'));
    assert.match(h.find('p5b-status').textContent, /Synthetic read unavailable/u);
    assert.equal(h.sends.length, 0);
    await h.click('p5b-refresh-detail');
    assert.equal(h.find('p5b-status').textContent, '');
    assert.equal(h.find('p5b-result').disabled, false);
    assert.equal(h.sends.length, 0);
  } finally {
    h.restore();
  }
});
void test('a planned successor is visibly waiting for its predecessor and exposes no execution action', async () => {
  const h = harness({ waiting: true });
  try {
    h.view.show();
    await spin();
    await h.click('p5b-tab-waiting');
    const card = all(h.root).find((el) => el.className === 'mes-task');
    assert.ok(card);
    assert.match(card.textContent, /در انتظار ایستگاه پیشین/u);
    assert.doesNotMatch(card.textContent, /آماده انجام/u);
    await h.click('p5b-work-' + h.opId);
    assert.match(h.find('p5b-detail').textContent, /در انتظار ایستگاه پیشین/u);
    assert.equal(
      all(h.root).some((el) => ['p5b-begin', 'p5b-result'].includes(el.id)),
      false,
    );
    assert.equal(h.sends.length, 0);
  } finally {
    h.restore();
  }
});
void test('operator sees the piece-count field error until actual pieces match the approved instruction', async () => {
  const h = harness({ approvedPieces: '12' });
  try {
    await h.open();
    await h.click('p5b-result');
    h.find('p5b-actual-input-' + h.unitId).value = '10';
    h.find('p5b-actual-output').value = '10';
    const pieces = h.find('p5b-actual-pieces');
    assert.equal(pieces.required, true);
    const form = all(h.root).find((element) => element.tagName === 'form')!;
    for (const value of ['', '11']) {
      pieces.value = value;
      form.emit('submit');
      assert.equal(pieces.attributes.get('aria-invalid'), 'true');
      const describedBy = pieces.attributes.get('aria-describedby');
      assert.ok(describedBy);
      assert.match(h.find(describedBy).textContent, /تعداد واقعی.*دستور مصوب/u);
      assert.equal(
        all(h.root).some((element) => element.id === 'p5b-confirm'),
        false,
      );
      assert.equal(h.sends.length, 0);
    }
    pieces.value = '12';
    form.emit('submit');
    await h.click('p5b-confirm');
    assert.equal(h.sends.length, 1);
    assert.deepEqual((JSON.parse(h.sends[0]!) as { payload: { output: unknown } }).payload.output, {
      kg: '10',
      pieces: '12',
    });
  } finally {
    h.restore();
  }
});
void test('operator cannot review balanced actuals over the exact instruction ceiling for one or multiple sources', async () => {
  const maxInputKg = '8';
  for (const quantities of [['9'], ['4', '5']]) {
    const h = harness({ maxInputKg, sourceCount: quantities.length === 1 ? 1 : 2 });
    try {
      await h.open();
      await h.click('p5b-result');
      const inputs = h.unitIds.map((id) => h.find('p5b-actual-input-' + id));
      inputs.forEach((field, index) => (field.value = quantities[index]!));
      const output = h.find('p5b-actual-output');
      output.value = '9';
      const form = all(h.root).find((element) => element.tagName === 'form')!;
      form.emit('submit');
      const invalid = inputs.find((field) => field.attributes.get('aria-invalid') === 'true');
      const describedBy = invalid?.attributes.get('aria-describedby');
      assert.ok(describedBy);
      assert.match(h.find(describedBy).textContent, /مجموع مصرف.*سقف مصوب دستور/u);
      assert.equal(
        all(h.root).some((element) => element.id === 'p5b-confirm'),
        false,
      );
      assert.equal(h.sends.length, 0);
      inputs.at(-1)!.value = inputs.length === 1 ? maxInputKg : '4';
      output.value = maxInputKg;
      form.emit('submit');
      await h.click('p5b-confirm');
      assert.equal(h.sends.length, 1);
      assert.deepEqual(
        (JSON.parse(h.sends[0]!) as { payload: { output: unknown } }).payload.output,
        {
          kg: maxInputKg,
        },
      );
    } finally {
      h.restore();
    }
  }
});
void test('definitive rejection leaves measured results editable for the same operation', async () => {
  const h = harness();
  try {
    h.rejectWrites();
    await h.open();
    await h.click('p5b-result');
    h.find('p5b-actual-input-' + h.unitId).value = '10';
    h.find('p5b-actual-output').value = '9';
    h.find('p5b-actual-pieces').value = '3';
    const remainder = h.find('p5b-has-remainder-' + h.unitId);
    remainder.checked = true;
    remainder.emit('change');
    h.find('p5b-actual-remainder-' + h.unitId).value = '1';
    all(h.root)
      .find((element) => element.tagName === 'form')!
      .emit('submit');
    await spin();
    await h.click('p5b-confirm');
    assert.equal(h.sends.length, 1);
    assert.equal(h.view.hasUnsavedWork(), true);
    await h.click('p5b-edit-result');
    assert.equal(h.find('p5b-actual-input-' + h.unitId).value, '10');
    assert.equal(h.find('p5b-actual-output').value, '9');
    assert.equal(h.find('p5b-actual-pieces').value, '3');
    assert.equal(h.find('p5b-has-remainder-' + h.unitId).checked, true);
    assert.equal(h.find('p5b-actual-remainder-' + h.unitId).value, '1');
    assert.equal(h.sends.length, 1);
  } finally {
    h.restore();
  }
});
void test('discarding a reviewed result does not prefill the next operation', async () => {
  const h = harness();
  try {
    await h.open();
    await h.click('p5b-result');
    h.find('p5b-actual-input-' + h.unitId).value = '10';
    h.find('p5b-actual-output').value = '10';
    h.find('p5b-actual-pieces').value = '3';
    all(h.root)
      .find((element) => element.tagName === 'form')!
      .emit('submit');
    await spin();
    assert.equal(h.view.hasUnsavedWork(), true);
    await h.click('p5b-back');
    assert.equal(h.view.hasUnsavedWork(), false);
    await h.click('p5b-work-' + h.nextOpId);
    await h.click('p5b-result');
    assert.equal(h.find('p5b-actual-input-' + h.unitId).value, '');
    assert.equal(h.find('p5b-actual-output').value, '');
    assert.equal(h.find('p5b-actual-pieces').value, '');
    assert.equal(h.sends.length, 0);
  } finally {
    h.restore();
  }
});
void test('blocked write recovery still permits station scoped readback without exposing manager actions', async () => {
  const h = harness();
  try {
    h.block();
    await h.open();
    assert.ok(h.view.getCustomer());
    assert.equal(h.find('p5b-result').disabled, true);
    assert.equal(h.sends.length, 0);
    assert.equal(
      all(h.root).some((el) => el.id === 'p5b-complete-order'),
      false,
    );
  } finally {
    h.restore();
  }
});
void test('cleared session fences a late work response and drops private state', async () => {
  const h = harness();
  try {
    h.view.show();
    h.view.clear();
    await spin();
    assert.equal(h.root.children.length, 0);
    assert.equal(h.view.getCustomer(), undefined);
  } finally {
    h.restore();
  }
});
