import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  createReservation,
  reservationCommandBody,
  reservationWholeKg,
  type ReservationCandidate,
} from '../../src/operator/reservation.js';

const candidate = (kg: string): ReservationCandidate => ({
  unitId: randomUUID(),
  internalCode: null,
  kind: 'COIL',
  availability: 'AVAILABLE',
  availableKg: kg,
});
void test('new requests select the whole exact observed Unit only and never floor fractional stock', () => {
  assert.equal(
    reservationWholeKg(candidate('9007199254740993'), '9007199254740993'),
    '9007199254740993',
  );
  assert.equal(
    reservationWholeKg(candidate('99999999999999999999'), '99999999999999999999'),
    '99999999999999999999',
  );
  for (const kg of [
    '0',
    '0.9',
    '1.000000000000000001',
    '5.5',
    '1e2',
    '۱',
    '01',
    '1\n',
    '100000000000000000000',
  ])
    assert.equal(reservationWholeKg(candidate(kg), '99999999999999999999'), undefined);
  assert.equal(reservationWholeKg(candidate('5'), '4'), undefined);
  assert.equal(reservationWholeKg(candidate('5'), '0'), undefined);
  assert.equal(
    reservationWholeKg({ ...candidate('5'), availability: 'UNAVAILABLE' }, '5'),
    undefined,
  );
});
void test('request and activation bodies are separate exact fixed-command envelopes', () => {
  const target = randomUUID(),
    key = randomUUID(),
    payload = {
      orderId: randomUUID(),
      itemId: randomUUID(),
      unitId: randomUUID(),
      kg: '9007199254740993',
    };
  const request = JSON.parse(
    reservationCommandBody('RequestReservation', target, payload, key),
  ) as { command: string; payload: object; idempotency_key: string };
  assert.equal(request.command, 'RequestReservation');
  assert.equal(request.idempotency_key, key);
  assert.deepEqual(request.payload, payload);
  const activation = JSON.parse(reservationCommandBody('ActivateReservation', target, {}, key)) as {
    payload: object;
  };
  assert.deepEqual(activation.payload, {});
  assert.throws(() => reservationCommandBody('ActivateReservation', target, payload, key));
  assert.throws(() =>
    reservationCommandBody('RequestReservation', target, { ...payload, kg: '1.5' }, key),
  );
  assert.throws(() =>
    reservationCommandBody('RequestReservation', target, { ...payload, extra: 'unknown' }, key),
  );
});

// Executes actual view generations; native browser/keyboard/layout proof is separate.
class Element {
  constructor(readonly tagName = 'div') {}
  children: (Element | string)[] = [];
  text = '';
  id = '';
  dir = '';
  className = '';
  tabIndex = 0;
  type = '';
  disabled = false;
  value = '';
  checked = false;
  hidden = false;
  attributes = new Map<string, string>();
  listeners = new Map<string, ((event: { preventDefault(): void }) => void)[]>();
  dataset: Record<string, string> = {};
  classList = { add: () => {}, toggle: () => {} };
  get textContent(): string {
    return (
      this.text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('')
    );
  }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  append(...values: (Element | string)[]) {
    this.children.push(...values);
  }
  prepend(...values: (Element | string)[]) {
    this.children.unshift(...values);
  }
  replaceChildren(...values: (Element | string)[]) {
    this.text = '';
    this.children = [...values];
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  focus() {}
  addEventListener(name: string, callback: (event: { preventDefault(): void }) => void) {
    const handlers = this.listeners.get(name) ?? [];
    handlers.push(callback);
    this.listeners.set(name, handlers);
  }
  emit(name: string) {
    if (this.disabled) return;
    for (const listener of this.listeners.get(name) ?? []) listener({ preventDefault() {} });
  }
  querySelectorAll(selector: string): Element[] {
    return this.children.flatMap((child) => {
      if (typeof child === 'string') return [];
      const matches = selector.startsWith('#')
        ? child.id === selector.slice(1)
        : selector === '[data-reservation-write]'
          ? child.dataset.reservationWrite !== undefined
          : child.tagName === selector;
      return [...(matches ? [child] : []), ...child.querySelectorAll(selector)];
    });
  }
  querySelector(selector: string) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}
void test('late Reservation read success cannot revive private content after view clear', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => new Element() },
  });
  try {
    const root = new Element(),
      held = deferred<unknown>();
    const view = createReservation({
      root: root as unknown as HTMLElement,
      api: <T>() => held.promise as Promise<T>,
      canUse: () => true,
      writeBlocked: () => false,
      customerChanged: () => true,
      command: () => Promise.reject(new Error('No command expected')),
    });
    view.show();
    view.clear();
    held.resolve({
      data: { items: [{ customerId: randomUUID(), displayName: 'private old customer' }] },
    });
    await flush();
    assert.equal(root.textContent, '');
  } finally {
    if (saved) Object.defineProperty(globalThis, 'document', saved);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
void test('superseded read rejection cannot replace a newer authorized roster', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => new Element() },
  });
  try {
    const root = new Element(),
      first = deferred<unknown>(),
      second = deferred<unknown>();
    let count = 0;
    const view = createReservation({
      root: root as unknown as HTMLElement,
      api: <T>() => (count++ ? second : first).promise as Promise<T>,
      canUse: () => true,
      writeBlocked: () => false,
      customerChanged: () => true,
      command: () => Promise.reject(new Error('No command expected')),
    });
    view.show();
    view.show();
    second.resolve({
      data: { items: [{ customerId: randomUUID(), displayName: 'current customer' }] },
    });
    await flush();
    assert.ok(root.textContent.includes('current customer'));
    const current = root.textContent;
    first.reject(new Error('obsolete denial'));
    await flush();
    assert.equal(root.textContent, current);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'document', saved);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

async function withInteractiveView(
  work: (h: {
    root: Element;
    commands: string[];
    queries: string[];
    view: ReturnType<typeof createReservation>;
    ids: { customer: string; order: string; item: string; unit: string; reservation: string };
    heldQuery?: ReturnType<typeof deferred<unknown>>;
  }) => Promise<void>,
  heldQuery?: ReturnType<typeof deferred<unknown>>,
) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: (tag: string) => new Element(tag) },
  });
  try {
    const root = new Element(),
      commands: string[] = [],
      queries: string[] = [];
    const ids = {
      customer: randomUUID(),
      order: randomUUID(),
      item: randomUUID(),
      unit: randomUUID(),
      reservation: randomUUID(),
    };
    const observed = {
      observedAt: '2026-11-14T00:00:00.000Z',
      respondedAt: '2026-11-14T00:00:00.000Z',
    };
    const record = {
      reservationId: ids.reservation,
      orderId: ids.order,
      itemId: ids.item,
      unitId: ids.unit,
      kg: '5',
      state: 'REQUESTED',
      requestedAt: observed.observedAt,
    };
    const context = {
      orderId: ids.order,
      customerId: ids.customer,
      confirmedAssessmentId: randomUUID(),
      confirmedAt: observed.observedAt,
      items: [
        {
          itemId: ids.item,
          type: 'COIL',
          description: 'confirmed item',
          demandedKg: '10',
          allowPartialShipment: true,
          selectedUnitIds: [ids.unit],
          requestedTotalKg: '5',
          remainingRequestKg: '5',
        },
      ],
    };
    const view = createReservation({
      root: root as unknown as HTMLElement,
      canUse: () => true,
      writeBlocked: () => false,
      customerChanged: () => true,
      command: (body) => {
        commands.push(body);
        return Promise.resolve('rejected' as const);
      },
      api: async <T>(path: string) => {
        queries.push(path);
        if (path === '/sales/v1/customers/query')
          return {
            data: { items: [{ customerId: ids.customer, displayName: 'authorized customer' }] },
          } as T;
        if (path === '/sales/v1/orders/query')
          return {
            data: {
              items: [
                {
                  orderId: ids.order,
                  customerName: 'authorized customer',
                  state: 'CONFIRMED',
                  itemCount: 1,
                },
              ],
            },
          } as T;
        if (path === '/reservations/v1/query')
          return (heldQuery ? await heldQuery.promise : { items: [record], ...observed }) as T;
        if (path === '/reservations/v1/detail') return { data: record, ...observed } as T;
        if (path === '/reservations/v1/order-context') return { data: context, ...observed } as T;
        if (path === '/reservations/v1/stock/query')
          return {
            items: [
              {
                unitId: ids.unit,
                kind: 'COIL',
                internalCode: null,
                availability: 'AVAILABLE',
                availableKg: '5',
              },
            ],
            ...observed,
          } as T;
        throw new Error('Unexpected read');
      },
    });
    await work({ root, commands, queries, view, ids, ...(heldQuery ? { heldQuery } : {}) });
  } finally {
    if (saved) Object.defineProperty(globalThis, 'document', saved);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}
async function click(root: Element, labelOrId: string) {
  const control =
    root.querySelector('#' + labelOrId) ??
    root.querySelectorAll('button').find((button) => button.textContent === labelOrId);
  assert.ok(control, 'control ' + labelOrId + ' exists');
  assert.equal(control.disabled, false, 'control ' + labelOrId + ' is enabled');
  control.emit('click');
  await flush();
}
void test('filter edits remove real results while refresh, invalid-field recovery and navigation remain operable', async () => {
  await withInteractiveView(async (h) => {
    h.view.show();
    await flush();
    await click(h.root, 'انتخاب مشتری');
    assert.ok(h.root.textContent.includes(h.ids.reservation));
    let field = h.root.querySelector('#reservation-order-filter')!;
    field.value = 'invalid';
    field.emit('input');
    assert.ok(!h.root.textContent.includes(h.ids.reservation));
    await click(h.root, 'reservation-refresh');
    assert.ok(h.root.textContent.includes(h.ids.reservation));
    field = h.root.querySelector('#reservation-order-filter')!;
    field.value = 'invalid';
    field.emit('input');
    const form = h.root.querySelector('form')!;
    form.emit('submit');
    form.emit('submit');
    assert.equal(h.root.querySelectorAll('#reservation-filter-error').length, 1);
    assert.equal(field.attributes.get('aria-invalid'), 'true');
    await click(h.root, 'reservation-select-order');
    assert.ok(h.root.textContent.includes('انتخاب سفارش تأییدشده'));
    await click(h.root, 'reservation-back');
    await click(h.root, 'reservation-change-customer');
    assert.ok(h.root.textContent.includes('انتخاب مشتری برای رزرو'));
  });
});
void test('editing a filter fences a delayed old result without disabling current-view controls', async () => {
  const held = deferred<unknown>();
  await withInteractiveView(async (h) => {
    h.view.show();
    await flush();
    await click(h.root, 'انتخاب مشتری');
    const field = h.root.querySelector('#reservation-order-filter')!;
    field.value = 'invalid';
    field.emit('input');
    held.resolve({
      items: [{ reservationId: h.ids.reservation }],
      observedAt: '2026-11-14T00:00:00.000Z',
      respondedAt: '2026-11-14T00:00:00.000Z',
    });
    await flush();
    assert.ok(!h.root.textContent.includes(h.ids.reservation));
    await click(h.root, 'reservation-select-order');
    assert.ok(h.root.textContent.includes('انتخاب سفارش تأییدشده'));
  }, held);
});
void test('definitive creation and activation rejections explain their different durable consequences', async () => {
  for (const operation of ['request', 'activation'] as const)
    await withInteractiveView(async (h) => {
      h.view.show();
      await flush();
      await click(h.root, 'انتخاب مشتری');
      if (operation === 'request') {
        await click(h.root, 'reservation-select-order');
        await click(h.root, 'مشاهده تقاضا و ظرفیت درخواست');
        await click(h.root, 'انتخاب واحد موجودی');
        await click(h.root, 'بازبینی درخواست');
      } else {
        await click(h.root, 'مشاهده جزئیات');
        await click(h.root, 'reservation-review-activate');
      }
      const stem =
        operation === 'request' ? 'reservation-confirm-request' : 'reservation-confirm-activate';
      const ack = h.root.querySelector('#' + stem + '-ack')!;
      ack.checked = true;
      ack.emit('change');
      await click(h.root, stem);
      assert.equal(h.commands.length, 1);
      assert.equal(
        (JSON.parse(h.commands[0]!) as { command: string }).command,
        operation === 'request' ? 'RequestReservation' : 'ActivateReservation',
      );
      const feedback = h.root.querySelector('#reservation-status')!.textContent;
      assert.ok(
        feedback.includes(
          operation === 'request' ? 'درخواست تازه‌ای ایجاد نشد' : 'درخواست ذخیره‌شده باقی است',
        ),
      );
      assert.ok(
        !feedback.includes(
          operation === 'request'
            ? 'همچنان ظرفیت درخواست را مصرف می‌کند'
            : 'درخواست تازه‌ای ایجاد نشد',
        ),
      );
    });
});
