import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  createShipping,
  shippingWholeKg,
  shippingManifestCheck,
  shippingCanAssign,
  type ShippingDocument,
  type ShippingEntry,
  type ShippingOrderContext,
} from '../../src/operator/shipping.js';
const id = () => randomUUID();
function fixture() {
  const itemId = id(),
    orderId = id(),
    packageId = id();
  const entry: ShippingEntry = {
    packageId,
    reservationId: id(),
    unitId: id(),
    itemId,
    kg: '9007199254740993',
  };
  const context: ShippingOrderContext = {
    orderId,
    items: [
      {
        itemId,
        demandedKg: entry.kg,
        shippedKg: '0',
        remainingKg: entry.kg,
        allowPartialShipment: false,
      },
    ],
    reservations: [{ ...entry, unitState: 'RESERVED', eligible: true }],
  };
  const pkg: ShippingDocument = {
    packageId,
    orderId,
    state: 'PACKED',
    blocked: false,
    manifest: [entry],
    totalKg: entry.kg,
  };
  const shipment: ShippingDocument = {
    shipmentId: id(),
    orderId,
    state: 'DRAFT',
    blocked: false,
    manifest: [],
    packages: [],
    totalKg: '0',
  };
  return { entry, context, pkg, shipment, orderId, itemId };
}
void test('whole-Unit UI quantities preserve exact large kg and reject fractional/rounded/invalid forms', () => {
  assert.equal(shippingWholeKg('9007199254740993'), 9007199254740993n);
  assert.equal(shippingWholeKg('99999999999999999999'), 99999999999999999999n);
  for (const x of ['0', '1.0', '1.5', '01', '1e2', '-1', '1\n', '100000000000000000000'])
    assert.equal(shippingWholeKg(x), undefined);
});
void test('assignment preflight prevents known overflow, duplicates, wrong order and over-demand without requiring a non-partial line to be complete yet', () => {
  const f = fixture();
  assert.equal(shippingCanAssign(f.pkg, f.shipment, f.context), true);
  const partial = { ...f.pkg, manifest: [{ ...f.entry, kg: '1' }] };
  assert.equal(shippingCanAssign(partial, f.shipment, f.context), true);
  assert.equal(shippingManifestCheck(partial.manifest, f.context, true), false);
  assert.equal(shippingCanAssign({ ...f.pkg, orderId: id() }, f.shipment, f.context), false);
  assert.equal(
    shippingCanAssign(
      f.pkg,
      { ...f.shipment, packages: Array.from({ length: 32 }, id) },
      f.context,
    ),
    false,
  );
  assert.equal(shippingCanAssign(f.pkg, { ...f.shipment, manifest: [f.entry] }, f.context), false);
  assert.equal(shippingCanAssign(f.pkg, { ...f.shipment, blocked: true }, f.context), false);
  assert.equal(
    shippingCanAssign(
      { ...f.pkg, manifest: [{ ...f.entry, kg: '9007199254740994' }] },
      f.shipment,
      f.context,
    ),
    false,
  );
  assert.equal(shippingManifestCheck([f.entry], f.context, true), true);
});
class Element {
  children: Element[] = [];
  parent: Element | undefined;
  hidden = false;
  disabled = false;
  checked = false;
  value = '';
  type = '';
  dir = '';
  className = '';
  tabIndex = 0;
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  listeners = new Map<string, (() => void)[]>();
  private text = '';
  constructor(readonly tagName: string) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.text = v;
    this.children = [];
  }
  append(...children: Element[]) {
    for (const c of children) {
      c.parent = this;
      this.children.push(c);
    }
  }
  prepend(...children: Element[]) {
    for (const c of [...children].reverse()) {
      c.parent = this;
      this.children.unshift(c);
    }
  }
  replaceChildren(...children: Element[]) {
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
  focus() {}
  contains(other: Element): boolean {
    return this === other || this.children.some((c) => c.contains(other));
  }
}
function walk(root: Element): Element[] {
  return root.hidden ? [] : [root, ...root.children.flatMap(walk)];
}
const spin = () => new Promise<void>((resolve) => setImmediate(resolve));
async function harness(show = true) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: (tag: string) => new Element(tag) },
  });
  const root = new Element('section'),
    f = fixture(),
    customer1 = { customerId: id(), displayName: 'مشتری نخست' },
    customer2 = { customerId: id(), displayName: 'مشتری دوم' };
  const commands: string[] = [],
    requests: { path: string; customer?: string; body: object }[] = [];
  let pkg: ShippingDocument | undefined,
    blocked = false,
    delaySecond: false | Promise<unknown> = false;
  let readOverride: ((path: string, body: object) => Promise<unknown> | undefined) | undefined;
  const api = async <T>(path: string, body: object, customer: string | undefined): Promise<T> => {
    requests.push({ path, ...(customer ? { customer } : {}), body });
    const overridden = readOverride?.(path, body);
    if (overridden) return (await overridden) as T;
    if (path.endsWith('/customers/query')) return { items: [customer1, customer2] } as T;
    if (path.endsWith('/orders/query')) {
      if (customer === customer2.customerId && delaySecond) return (await delaySecond) as T;
      return { items: [{ orderId: f.orderId, confirmedAt: new Date().toISOString() }] } as T;
    }
    if (path.endsWith('/order-context')) return { data: f.context } as T;
    if (path.endsWith('/packages/query')) return { items: pkg ? [pkg] : [] } as T;
    if (path.endsWith('/shipments/query')) return { items: [] } as T;
    if (path.endsWith('/packages/detail')) return { data: pkg } as T;
    throw new Error('Unexpected UI read');
  };
  const view = createShipping({
    root: root as unknown as HTMLElement,
    api,
    canUse: () => true,
    writeBlocked: () => blocked,
    customerChanged: () => true,
    error: () => 'خطای آزمایشی',
    command: (body) => {
      commands.push(body);
      const p = JSON.parse(body) as { command: string; target: { id: string } };
      pkg = {
        ...f.pkg,
        packageId: p.target.id,
        state: 'DRAFT',
        manifest: [{ ...f.entry, packageId: p.target.id }],
      };
      return Promise.resolve('accepted' as const);
    },
  });
  const click = async (text: string) => {
    const b = walk(root).find((e) => e.tagName === 'button' && e.textContent.startsWith(text));
    assert.ok(b, 'Missing visible button ' + text);
    b.emit('click');
    await spin();
  };
  if (show) view.show();
  await spin();
  return {
    root,
    f,
    view,
    commands,
    requests,
    customer1,
    customer2,
    click,
    setBlocked: (v: boolean) => {
      blocked = v;
      view.update();
    },
    delay: (p: Promise<unknown>) => {
      delaySecond = p;
    },
    setPackage: (p: ShippingDocument) => {
      pkg = p;
    },
    overrideRead: (work: typeof readOverride) => {
      readOverride = work;
    },
    restore: () => {
      view.clear();
      if (previous) Object.defineProperty(globalThis, 'document', previous);
      else Reflect.deleteProperty(globalThis, 'document');
    },
  };
}
void test('showing the current Shipping panel preserves its pending initial roster read', async () => {
  const h = await harness(false);
  let finish: (value: unknown) => void = () => {};
  const pending = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  try {
    h.overrideRead((path) => (path.endsWith('/customers/query') ? pending : undefined));
    h.view.show();
    await spin();
    assert.equal(h.root.attributes.get('aria-busy'), 'true');
    h.view.show();
    assert.equal(h.requests.filter((r) => r.path.endsWith('/customers/query')).length, 1);
    finish({ items: [h.customer1] });
    await spin();
    assert.equal(h.root.attributes.get('aria-busy'), 'false');
    assert.ok(h.root.textContent.includes(h.customer1.displayName));
  } finally {
    h.restore();
  }
});
void test('an initial customer read failure retains a visible retry that can load the roster', async () => {
  const h = await harness(false);
  try {
    h.overrideRead((path) =>
      path.endsWith('/customers/query')
        ? Promise.reject(new Error('Controlled initial roster failure'))
        : undefined,
    );
    h.view.show();
    await spin();
    assert.equal(h.root.attributes.get('aria-busy'), 'false');
    assert.ok(!h.root.textContent.includes(h.customer1.customerId));
    h.overrideRead(() => undefined);
    await h.click('جست‌وجوی دوباره مشتریان');
    assert.ok(h.root.textContent.includes(h.customer1.displayName));
    assert.ok(h.root.textContent.includes(h.customer1.customerId));
    assert.equal(h.root.attributes.get('aria-busy'), 'false');
    assert.equal(h.commands.length, 0);
  } finally {
    h.restore();
  }
});
void test('the observation timestamp remains a distinct LTR value within the Persian notice', async () => {
  const h = await harness(false);
  const observedAt = '2026-11-15T18:45:12.345Z';
  try {
    h.overrideRead((path) =>
      path.endsWith('/customers/query')
        ? Promise.resolve({ items: [h.customer1], observedAt })
        : undefined,
    );
    h.view.show();
    await spin();
    const timestamp = walk(h.root).find((e) => e.tagName === 'bdi' && e.textContent === observedAt);
    assert.ok(timestamp);
    assert.equal(timestamp.dir, 'ltr');
    assert.ok(timestamp.parent?.textContent.includes('آخرین مشاهده: '));
  } finally {
    h.restore();
  }
});
for (const pausedRead of ['customers/query', 'orders/query', 'order-context']) {
  void test(`leaving during ${pausedRead} resumes the scoped Shipping workspace and fences the old reply`, async () => {
    const h = await harness(false);
    let finish: (value: unknown) => void = () => {};
    const pending = new Promise<unknown>((resolve) => {
      finish = resolve;
    });
    const staleId = id();
    try {
      if (pausedRead !== 'customers/query') {
        h.view.show();
        await spin();
      }
      if (pausedRead === 'order-context') await h.click(h.customer1.displayName);
      h.overrideRead((path) => (path.endsWith('/' + pausedRead) ? pending : undefined));
      if (pausedRead === 'customers/query') h.view.show();
      else if (pausedRead === 'orders/query') await h.click(h.customer1.displayName);
      else {
        const open = walk(h.root).find(
          (e) => e.tagName === 'button' && e.textContent.includes(h.f.orderId),
        );
        assert.ok(open);
        open.emit('click');
      }
      await spin();
      assert.equal(h.root.attributes.get('aria-busy'), 'true');
      h.view.hide();
      h.root.hidden = true;
      assert.equal(h.root.attributes.get('aria-busy'), 'false');
      h.overrideRead(() => undefined);
      h.view.show();
      await spin();
      assert.equal(h.root.attributes.get('aria-busy'), 'false');
      assert.ok(h.root.textContent.includes(h.customer1.displayName));
      if (pausedRead !== 'customers/query') {
        assert.equal(h.view.getCustomer(), h.customer1.customerId);
        assert.ok(h.root.textContent.includes(h.f.orderId));
      }
      if (pausedRead === 'order-context') assert.ok(h.root.textContent.includes(h.f.entry.unitId));
      finish(
        pausedRead === 'customers/query'
          ? { items: [{ customerId: staleId, displayName: 'STALE CUSTOMER' }] }
          : pausedRead === 'orders/query'
            ? { items: [{ orderId: staleId, confirmedAt: new Date().toISOString() }] }
            : { data: { ...h.f.context, orderId: staleId } },
      );
      await spin();
      assert.ok(!h.root.textContent.includes(staleId));
      assert.ok(!h.root.textContent.includes('STALE CUSTOMER'));
      assert.equal(h.root.attributes.get('aria-busy'), 'false');
      assert.equal(h.commands.length, 0);
    } finally {
      h.restore();
    }
  });
}
void test('actual Dispatch component requires separate informed confirmation and reads back exact package state without auto-packing', async () => {
  const h = await harness();
  try {
    await h.click('مشتری نخست');
    await h.click('انتخاب سفارش');
    const check = walk(h.root).find((e) => e.tagName === 'input' && e.type === 'checkbox');
    assert.ok(check);
    check.checked = true;
    check.emit('change');
    await h.click('ساخت بسته از واحدهای انتخاب‌شده');
    assert.equal(h.commands.length, 0);
    const confirmation = h.root.children.at(-1)!;
    for (const [label, expected] of [
      ['مشتری: ', h.customer1.customerId],
      ['سفارش: ', h.f.orderId],
    ] as const) {
      const row = confirmation.children.find(
        (e) => e.tagName === 'p' && e.textContent.startsWith(label),
      );
      assert.ok(row);
      assert.ok(
        row.children.some(
          (e) => e.tagName === 'bdi' && e.dir === 'ltr' && e.textContent === expected,
        ),
      );
    }
    const target = confirmation.children.find(
      (e) => e.tagName === 'p' && e.textContent.startsWith('بسته هدف: '),
    );
    assert.ok(target?.children.some((e) => e.tagName === 'bdi' && e.dir === 'ltr'));
    await h.click('تأیید نهایی ساخت بسته');
    assert.equal(h.commands.length, 0);
    const label = walk(h.root).find(
      (e) => e.tagName === 'label' && e.textContent.includes('اطلاعات و محدودیت'),
    );
    const ack = label?.children.find((e) => e.tagName === 'input');
    assert.ok(ack);
    ack.checked = true;
    await h.click('تأیید نهایی ساخت بسته');
    assert.equal(h.commands.length, 1);
    const body = JSON.parse(h.commands[0]!) as {
      command: string;
      payload: { reservationIds: string[] };
      target: { kind: string };
    };
    assert.equal(body.command, 'DraftPackage');
    assert.equal(body.target.kind, 'package');
    assert.deepEqual(body.payload.reservationIds, [h.f.entry.reservationId]);
    assert.ok(h.root.textContent.includes('9007199254740993'));
    assert.ok(walk(h.root).some((e) => e.tagName === 'button' && e.textContent === 'بستن بسته'));
    assert.ok(h.requests.some((r) => r.path.endsWith('/packages/detail')));
    h.setBlocked(true);
    assert.equal(
      walk(h.root).find((e) => e.tagName === 'button' && e.textContent === 'بستن بسته')?.disabled,
      true,
    );
  } finally {
    h.restore();
  }
});
void test('customer switch immediately clears prior-scope facts even if the new read is delayed and fails', async () => {
  const h = await harness();
  try {
    h.setPackage(h.f.pkg);
    await h.click('مشتری نخست');
    await h.click('انتخاب سفارش');
    assert.ok(h.root.textContent.includes(h.f.orderId));
    assert.ok(h.root.textContent.includes(h.f.pkg.packageId!));
    let reject: (e: Error) => void = () => {};
    const deferred = new Promise<unknown>((_, r) => {
      reject = r;
    });
    h.delay(deferred);
    await h.click('مشتری دوم');
    assert.ok(!h.root.textContent.includes(h.f.orderId));
    assert.ok(!h.root.textContent.includes(h.f.pkg.packageId!));
    assert.ok(!h.root.textContent.includes(h.f.entry.unitId));
    reject(new Error('controlled failed replacement read'));
    await spin();
    assert.ok(!h.root.textContent.includes(h.f.orderId));
    assert.ok(!h.root.textContent.includes(h.f.pkg.packageId!));
  } finally {
    h.restore();
  }
});

void test('assignment picker reaches later bounded pages and retains the exact chosen target for separate confirmation', async () => {
  const h = await harness();
  try {
    h.setPackage(h.f.pkg);
    const existing = { ...h.f.entry, packageId: id(), reservationId: id(), unitId: id(), kg: '1' };
    const first = { ...h.f.shipment, shipmentId: id() },
      second = {
        ...h.f.shipment,
        shipmentId: id(),
        manifest: [existing],
        packages: [existing.packageId],
        totalKg: '1',
      };
    h.f.context.items[0]!.demandedKg = h.f.context.items[0]!.remainingKg = '9007199254740994';
    h.overrideRead((path, body) => {
      if (path.endsWith('/shipments/query')) {
        const input = body as { filters?: { state?: string }; cursor?: string };
        if (input.filters?.state === 'DRAFT')
          return Promise.resolve(
            input.cursor ? { items: [second] } : { items: [first], nextCursor: 'opaque-next' },
          );
      }
      if (path.endsWith('/shipments/detail')) return Promise.resolve({ data: second });
      return undefined;
    });
    await h.click('مشتری نخست');
    await h.click('انتخاب سفارش');
    const open = walk(h.root).find(
      (e) => e.tagName === 'button' && e.textContent.includes(h.f.pkg.packageId!),
    );
    assert.ok(open);
    open.emit('click');
    await spin();
    await h.click('انتخاب محموله برای افزودن این بسته');
    assert.ok(h.root.textContent.includes(first.shipmentId));
    await h.click('صفحه بعد محموله‌های قابل انتخاب');
    await h.click('افزودن بسته به ' + second.shipmentId);
    assert.equal(h.commands.length, 0);
    const confirm = walk(h.root).find(
      (e) =>
        e.tagName === 'section' &&
        e.textContent.includes('تأیید') &&
        e.textContent.includes(second.shipmentId),
    );
    assert.ok(
      confirm,
      'Chosen later-page shipment must be visible before a separate irreversible confirmation',
    );
    assert.ok(confirm.textContent.includes(existing.unitId));
    assert.ok(confirm.textContent.includes(h.f.entry.unitId));
    assert.ok(confirm.textContent.includes('9007199254740994'));
    assert.ok(
      h.requests.some(
        (r) =>
          r.path.endsWith('/shipments/query') &&
          (r.body as { cursor?: string }).cursor === 'opaque-next',
      ),
    );
  } finally {
    h.restore();
  }
});
void test('a delayed older document read cannot replace the latest visible package or its action target', async () => {
  const h = await harness();
  try {
    const first = h.f.pkg,
      second = { ...first, packageId: id(), totalKg: '1', manifest: [{ ...h.f.entry, kg: '1' }] };
    let finish: (value: unknown) => void = () => {};
    const delayed = new Promise<unknown>((resolve) => {
      finish = resolve;
    });
    h.overrideRead((path, body) => {
      if (path.endsWith('/packages/query')) return Promise.resolve({ items: [first, second] });
      if (path.endsWith('/packages/detail'))
        return (body as { packageId: string }).packageId === first.packageId
          ? delayed
          : Promise.resolve({ data: second });
      return undefined;
    });
    await h.click('مشتری نخست');
    await h.click('انتخاب سفارش');
    const open = (value: string) => {
      const b = walk(h.root).find((e) => e.tagName === 'button' && e.textContent.includes(value));
      assert.ok(b);
      b.emit('click');
    };
    open(first.packageId!);
    await spin();
    open(second.packageId);
    await spin();
    const detail = h.root.children.find(
      (e) => e.tagName === 'section' && e.textContent.includes('جزئیات بسته'),
    );
    assert.ok(detail);
    assert.ok(detail.textContent.includes(second.packageId));
    finish({ data: first });
    await spin();
    assert.ok(detail.textContent.includes(second.packageId));
    assert.ok(!detail.textContent.includes(first.packageId!));
  } finally {
    h.restore();
  }
});

void test('delayed cross-order context cannot overwrite the newest detail demand or reservation selection', async () => {
  const h = await harness();
  try {
    const first = h.f.pkg,
      second = { ...first, packageId: id(), orderId: id() };
    const nextContext = {
      ...h.f.context,
      orderId: second.orderId,
      reservations: [
        { ...h.f.entry, reservationId: id(), unitId: id(), eligible: true, unitState: 'RESERVED' },
      ],
    };
    let finish: (value: unknown) => void = () => {};
    const delayed = new Promise<unknown>((resolve) => {
      finish = resolve;
    });
    h.overrideRead((path, body) => {
      if (path.endsWith('/packages/query')) return Promise.resolve({ items: [first, second] });
      if (path.endsWith('/packages/detail'))
        return Promise.resolve({
          data: (body as { packageId: string }).packageId === first.packageId ? first : second,
        });
      if (path.endsWith('/order-context'))
        return (body as { orderId: string }).orderId === first.orderId
          ? delayed
          : Promise.resolve({ data: nextContext });
      return undefined;
    });
    await h.click('مشتری نخست');
    const open = (value: string) => {
      const b = walk(h.root).find((e) => e.tagName === 'button' && e.textContent.includes(value));
      assert.ok(b);
      b.emit('click');
    };
    open(first.packageId!);
    await spin();
    open(second.packageId);
    await spin();
    finish({ data: h.f.context });
    await spin();
    const region = h.root.children.find(
      (e) => e.tagName === 'section' && walk(e).some((c) => c.tagName === 'input'),
    );
    assert.ok(region);
    assert.ok(region.textContent.includes(second.orderId));
    assert.ok(!region.textContent.includes(first.orderId));
    assert.ok(region.textContent.includes(nextContext.reservations[0]!.unitId));
    assert.ok(!region.textContent.includes(h.f.entry.unitId));
  } finally {
    h.restore();
  }
});

void test('overflow investigation replaces its bounded page and never accumulates duplicate continuation controls', async () => {
  const h = await harness();
  try {
    const shipmentId = id(),
      shipment = {
        ...h.f.shipment,
        shipmentId,
        blocked: true,
        blocker: 'PACKAGE_LIMIT',
        atLeast: 33,
      };
    const packages = Array.from({ length: 33 }, () => ({ ...h.f.pkg, packageId: id() }));
    h.overrideRead((path, body) => {
      if (path.endsWith('/shipments/query')) return Promise.resolve({ items: [shipment] });
      if (path.endsWith('/shipments/detail')) return Promise.resolve({ data: shipment });
      if (
        path.endsWith('/packages/query') &&
        (body as { filters?: { shipmentId?: string } }).filters?.shipmentId
      )
        return Promise.resolve(
          (body as { cursor?: string }).cursor
            ? { items: packages.slice(25) }
            : { items: packages.slice(0, 25), nextCursor: 'next-page' },
        );
      return undefined;
    });
    await h.click('مشتری نخست');
    await h.click('انتخاب سفارش');
    const open = walk(h.root).find(
      (e) => e.tagName === 'button' && e.textContent.includes(shipmentId),
    );
    assert.ok(open);
    open.emit('click');
    await spin();
    await h.click('بسته‌های این محموله');
    const count = () =>
      walk(h.root).filter((e) => e.tagName === 'button' && e.textContent.startsWith('بازرسی بسته '))
        .length;
    assert.equal(count(), 25);
    await h.click('ادامه بررسی بسته‌های محموله');
    assert.equal(count(), 8);
    await h.click('صفحه نخست بسته‌های محموله');
    assert.equal(count(), 25);
    assert.equal(h.commands.length, 0);
  } finally {
    h.restore();
  }
});
