import { validExecutionBody } from '../../src/operator/execution.js';
import { planningActionLabel } from '../../src/operator/production.js';
import * as executionIntent from '../../src/operator/execution-intent.js';
import * as productionIntent from '../../src/operator/production-intent.js';
import * as shippingIntent from '../../src/operator/shipping-intent.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createContext, Script } from 'node:vm';
import { randomBytes, randomUUID } from 'node:crypto';
import * as intent from '../../src/operator/intent.js';
import * as salesIntent from '../../src/operator/sales-intent.js';
import * as reservationIntent from '../../src/operator/reservation-intent.js';
import { textValue } from '../../src/operator/display.js';
import { JALALI_LEAP_YEARS } from '../../src/modules/procurement/index.js';

// Component tests execute the built application, not a second session/rendering
// implementation. This deliberately small DOM/clock adapter is not browser E2E.
class Element {
  children: Element[] = [];
  parent: Element | undefined;
  hidden = false;
  disabled = false;
  value = '';
  name = '';
  required = false;
  id = '';
  checked = false;
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  listeners = new Map<string, ((event: Interaction) => void)[]>();
  private text = '';
  constructor(readonly tagName = 'div') {}
  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join('');
  }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  get options() {
    return this.children;
  }
  append(...children: Element[]) {
    for (const child of children) {
      child.parent = this;
      this.children.push(child);
    }
  }
  replaceChildren(...children: Element[]) {
    this.text = '';
    this.children = [];
    this.append(...children);
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this);
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  addEventListener(type: string, listener: (event: Interaction) => void) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  querySelectorAll(selector: string): Element[] {
    return this.children.flatMap((child) => [
      ...(selector
        .split(',')
        .some((part) =>
          part === 'select[data-catalogue]'
            ? child.tagName === 'select' && !!child.dataset.catalogue
            : child.tagName === part,
        )
        ? [child]
        : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) {
    return this.querySelectorAll(selector)[0];
  }
  reset() {
    for (const control of this.querySelectorAll('input,select')) control.value = '';
  }
  focus() {}
}
class Input extends Element {}
class Select extends Element {}
class Interaction {
  prevented = false;
  stopped = false;
  constructor(readonly target: Element) {}
  preventDefault() {
    this.prevented = true;
  }
  stopImmediatePropagation() {
    this.stopped = true;
  }
}

const idle = 30 * 60 * 1000;
const initial = Date.parse('2026-10-26T00:00:00Z');
const order = {
  orderId: '11111111-1111-4111-8111-111111111111',
  orderReference: 'private original',
  registrationDateJalali: '1403-12-30',
  lines: [],
};
function person(name = 'A', role = 'ACT-PROC') {
  return {
    accountId: 'account-' + name,
    personId: 'person-' + name,
    username: name,
    expiresAt: new Date(initial + 8 * 60 * 60 * 1000).toISOString(),
    grants: [{ actorRole: role }],
    browser: { csrf: 'csrf-' + name, recoveryKey: randomBytes(32).toString('base64url') },
  };
}
interface Page {
  items: Record<string, unknown>[];
  snapshotAt?: string;
  nextAfterId?: string;
  failureStatus?: number;
  hold?: Promise<Response>;
}
async function harness() {
  const elements = new Map<string, Element>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id)!;
  };
  element('receiving-view').value = 'LINES';
  element('login-form').append(new Element('button'));
  const document = new Element();
  const window = new Element();
  const storage = new Map<string, string>();
  let wall = initial;
  let monotonic = 0;
  let sequence = 0;
  const timers = new Map<number, { at: number; callback: () => void; repeat?: number }>();
  const requests: { path: string; body: unknown; headers?: Record<string, string> }[] = [];
  const pages: Page[] = [];
  const arrivalPages: Page[] = [];
  const state = {
    productionStorageMode: 'ok' as 'ok' | 'drop' | 'mismatch' | 'readback-throw',
    executionStorageMode: 'ok' as 'ok' | 'drop' | 'mismatch' | 'readback-throw',
    executionRemoveFailure: false,
    shippingStorageMode: 'ok' as 'ok' | 'drop' | 'mismatch' | 'readback-throw',
    actor: person(),
    status: 200,
    dropCommand: false,
    reservationStorageMode: 'normal' as 'normal' | 'drop' | 'mismatch' | 'readback-throw',
    progressStatus: 200,
    arrivalStatus: 200,
    hold: undefined as undefined | Promise<Response>,
    progressHold: undefined as undefined | Promise<Response>,
    arrivalHold: undefined as undefined | Promise<Response>,
    original: { ...order, lines: [] as Record<string, unknown>[] },
  };
  const context = createContext({
    ...intent,
    ...salesIntent,
    ...reservationIntent,
    ...shippingIntent,
    ...productionIntent,
    ...executionIntent,
    validExecutionBody,
    planningActionLabel,
    textValue,
    document: Object.assign(document, {
      visibilityState: 'visible',
      getElementById: element,
      createElement: (tag: string) =>
        tag === 'select' ? new Select(tag) : tag === 'input' ? new Input(tag) : new Element(tag),
      querySelectorAll: (selector: string) =>
        [...elements.values()].flatMap((root) => root.querySelectorAll(selector)),
    }),
    window,
    HTMLInputElement: Input,
    HTMLSelectElement: Select,
    BroadcastChannel: class {
      postMessage() {}
    },
    Date: class extends Date {
      static override now() {
        return wall;
      }
    },
    performance: { now: () => monotonic },
    setTimeout: (callback: () => void, delay: number) => {
      timers.set(++sequence, { at: monotonic + delay, callback });
      return sequence;
    },
    clearTimeout: (id: number) => timers.delete(id),
    // Retained only so the same regressions can run against the original source.
    setInterval: (callback: () => void, delay: number) => {
      timers.set(++sequence, { at: monotonic + delay, callback, repeat: delay });
      return sequence;
    },
    sessionStorage: {
      getItem: (key: string) => {
        if (
          key === productionIntent.productionPendingSlot &&
          state.productionStorageMode === 'readback-throw' &&
          storage.has(key)
        )
          throw new Error('controlled Planning readback failure');
        if (
          key === executionIntent.executionPendingSlot &&
          state.executionStorageMode === 'readback-throw' &&
          storage.has(key)
        )
          throw new Error('controlled Execution readback failure');
        if (
          key === shippingIntent.shippingPendingSlot &&
          state.shippingStorageMode === 'readback-throw' &&
          storage.has(key)
        )
          throw new Error('controlled Shipping readback failure');
        if (
          key === reservationIntent.reservationPendingSlot &&
          state.reservationStorageMode === 'readback-throw' &&
          storage.has(key)
        )
          throw new Error('controlled readback failure');
        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (key === productionIntent.productionPendingSlot) {
          if (state.productionStorageMode === 'drop') return;
          if (state.productionStorageMode === 'mismatch') {
            storage.set(key, 'controlled altered ciphertext');
            return;
          }
        }
        if (key === executionIntent.executionPendingSlot) {
          if (state.executionStorageMode === 'drop') return;
          if (state.executionStorageMode === 'mismatch') {
            storage.set(key, 'controlled altered ciphertext');
            return;
          }
        }
        if (key === reservationIntent.reservationPendingSlot) {
          if (state.reservationStorageMode === 'drop') return;
          if (state.reservationStorageMode === 'mismatch') {
            storage.set(key, 'controlled altered ciphertext');
            return;
          }
        }
        if (key === shippingIntent.shippingPendingSlot) {
          if (state.shippingStorageMode === 'drop') return;
          if (state.shippingStorageMode === 'mismatch') {
            storage.set(key, 'controlled altered ciphertext');
            return;
          }
        }
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        if (key === executionIntent.executionPendingSlot && state.executionRemoveFailure)
          throw new Error('controlled Execution cleanup failure');
        return storage.delete(key);
      },
    },
    AbortController,
    crypto,
    TextEncoder,
    fetch: async (path: string, options: { body?: string; headers?: Record<string, string> }) => {
      requests.push({
        path,
        body: options.body ? JSON.parse(options.body) : undefined,
        ...(options.headers ? { headers: options.headers } : {}),
      });
      if (state.hold) return state.hold;
      if (state.status !== 200) return new Response('{}', { status: state.status });
      if (path.endsWith('/identity/session')) return Response.json(state.actor);
      if (path.endsWith('/inbound-catalogues/query')) return Response.json({ data: { items: [] } });
      if (path.endsWith('/receiving/orders/query')) {
        if (state.progressHold) return state.progressHold;
        if (state.progressStatus === 0) throw new Error('controlled progress response loss');
        if (state.progressStatus !== 200)
          return new Response('{}', { status: state.progressStatus });
        const page = pages.shift() ?? { items: [] };
        if (page.hold) return page.hold;
        return page.failureStatus
          ? new Response('{}', { status: page.failureStatus })
          : Response.json({ data: page });
      }
      if (
        path.endsWith('/operational-orders') ||
        path.endsWith('/receiving/confirm') ||
        path.endsWith('/shipping/v1/commands') ||
        path.endsWith('/production/v1/commands') ||
        path.endsWith('/production-execution/v1/commands') ||
        path.endsWith('/reservations/v1/commands')
      ) {
        if (state.dropCommand) throw new Error('controlled response loss');
        return Response.json({ status: 'completed', result: { outcome: 'accepted' } });
      }
      if (path.endsWith('/receiving/arrivals/query')) {
        if (state.arrivalHold) return state.arrivalHold;
        if (state.arrivalStatus !== 200) return new Response('{}', { status: state.arrivalStatus });
        const page = arrivalPages.shift() ?? { items: [] };
        if (page.hold) return page.hold;
        if (page.failureStatus) return new Response('{}', { status: page.failureStatus });
        return Response.json({
          data: { arrival: { arrivalId: 'canonical' }, ...page },
        });
      }
      return Response.json({ data: state.original });
    },
  });
  // Only static module linkage and auto-start are supplied by the test adapter.
  // All application functions and event registrations remain the actual code.
  const pickerSource = await readFile(
    new URL('../../src/operator/jalali-picker.js', import.meta.url),
    'utf8',
  );
  new Script(
    'Object.assign(globalThis, (() => {' +
      `const JALALI_LEAP_YEARS = ${JSON.stringify(JALALI_LEAP_YEARS)};\n` +
      pickerSource.replace(/^import[^\n]+\n/gmu, '').replace(/^export /gmu, '') +
      '\n;return { attachJalaliPicker, parseJalaliDate };})());',
  ).runInContext(context);
  const editorSource = await readFile(
    new URL('../../src/operator/receiving.js', import.meta.url),
    'utf8',
  );
  new Script(
    'globalThis.createReceiving = (() => {' +
      editorSource
        .replace(/^import[^\n]+\n/gmu, '')
        .replace('export function createReceiving', 'function createReceiving') +
      '\n;return createReceiving;})();',
  ).runInContext(context);
  const source = await readFile(
    process.env.P1_OPERATOR_APP_SOURCE ?? new URL('../../src/operator/app.js', import.meta.url),
    'utf8',
  );
  new Script(
    source
      .replace(/^import[\s\S]*?from ['"][^'"]+['"];\r?\n/gmu, '')
      .replace(/^export \{\};?\r?\n/gmu, '')
      .replace('action(bootstrap)();', ''),
    { filename: 'actual-operator-app.js' },
  ).runInContext(context);
  const run = <T = unknown>(expression: string): T =>
    new Script(expression).runInContext(context) as T;
  await run<Promise<void>>('bootstrap()');
  return {
    run,
    element,
    storage,
    requests,
    pages,
    arrivalPages,
    state,
    async advance(ms: number, runTimers = true, wallDelta = ms) {
      wall += wallDelta;
      monotonic += ms;
      if (runTimers) {
        for (const [id, timer] of [...timers]) {
          if (timer.at > monotonic) continue;
          timers.delete(id);
          if (timer.repeat) timers.set(id, { ...timer, at: monotonic + timer.repeat });
          timer.callback();
        }
        await Promise.resolve();
      }
    },
    emit(type: string, surface: 'window' | 'document' = 'document') {
      const event = new Interaction(new Element());
      for (const listener of (surface === 'window' ? window : document).listeners.get(type) ?? []) {
        listener(event);
        if (event.stopped) break;
      }
      return event;
    },
    async login() {
      // Exercise the registered production login handler, including its epoch and
      // deadline reset, rather than assigning session state from the adapter.
      const form = element('login-form');
      const button = form.querySelector('button')!;
      for (const listener of form.listeners.get('submit') ?? []) listener(new Interaction(form));
      for (let attempt = 0; button.disabled && attempt < 250; attempt++)
        await new Promise((resolve) => setTimeout(resolve, 1));
      assert.equal(button.disabled, false, 'login handler must settle');
    },
  };
}

async function receivingEditorHarness() {
  const h = await harness();
  h.run('lock("switch")');
  h.state.actor = person('warehouse', 'ACT-WH');
  Object.assign(h.state.actor.browser, {
    receivingLocation: { id: order.orderId, label: 'محل آزمون' },
  });
  await h.run<Promise<void>>('session()');
  const material = '22222222-2222-4222-8222-222222222222',
    lineId = '33333333-3333-4333-8333-333333333333';
  h.state.original = {
    ...order,
    lines: [
      {
        lineId,
        position: 1,
        materialType: { optionId: material, label: 'COIL' },
        widthM: '99999999999999999999.123456789012345678',
        thicknessMm: '0.35',
        unitWeightKg: '99999999999999999999',
        orderedUnitCount: '5',
      },
    ],
  };
  h.run(
    `catalogues.get('MATERIAL_TYPE').set('${material}',{optionId:'${material}',catalogue:'MATERIAL_TYPE',label:'COIL'});navigate('receiving-panel')`,
  );
  const root = h.element('receiving-panel');
  const control = (prefix: string) => {
    const controls = root.querySelectorAll('input,select');
    return (controls.find((c) => c.id === prefix) ??
      controls.find((c) => c.id.startsWith(prefix)))!;
  };
  // Native selects choose their first option; this minimal DOM adapter does not.
  for (const prefix of [
    'state-colorOptionId',
    'state-qualityGradeOptionId',
    'state-ralColorNumber',
    'state-lengthM',
  ])
    control(prefix).value = 'NOT_RECORDED';
  control('association-').value = 'ORDER_LINE';
  const emit = (element: Element, event: string) => {
    for (const listener of element.listeners.get(event) ?? []) listener(new Interaction(element));
  };
  const settle = async () => {
    for (let i = 0; i < 30; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  };
  control('receive-lookup').value = order.orderReference;
  h.pages.push({
    items: [{ ...h.state.original.lines[0], acceptedUnitCount: '0', remainingUnitCount: '5' }],
    snapshotAt: 'page-one',
  });
  emit(root.querySelectorAll('form')[0]!, 'submit');
  await settle();
  control('unit-order').value = order.orderId;
  emit(control('unit-order'), 'change');
  control('unit-line').value = lineId;
  emit(control('unit-line'), 'change');
  const button = (text: string) =>
    root.querySelectorAll('button').find((b) => b.textContent === text)!;
  emit(button('مشخصات همین واحد مطابق اصل بررسی شد؛ درج مقادیر'), 'click');
  control('system-').value = 'private-P2-system';
  control('product-').value = 'distinct-product';
  control('waybill-').value = 'private-waybill';
  control('receipt-').value = 'receipt-business-reference';
  control('receive-arrivalDateJalali').value = '1403-12-30';
  control('receive-originNetKg').value = '09007199254740993.12500';
  control('accept-confirmed').checked = true;
  const prepare = () => emit(root.querySelectorAll('form')[1]!, 'submit');
  return { ...h, root, control, button, emit, settle, prepare };
}

for (const replay of [false, true]) {
  for (const status of [200, 503, 0]) {
    void test(`SEC-P2-01-NAV canonical success resolves recovery before navigation stales held progress ${status}, replay=${replay}`, async () => {
      const h = await receivingEditorHarness();
      h.prepare();
      if (replay) {
        h.state.dropCommand = true;
        h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
        await h.settle();
        assert.ok(h.storage.has(intent.pendingSlot));
        h.state.dropCommand = false;
      }
      let release!: (response: Response) => void;
      let reject!: (reason: Error) => void;
      h.state.progressHold = new Promise<Response>((resolve, fail) => {
        release = resolve;
        reject = fail;
      });
      h.arrivalPages.push({
        items: [
          { internalSystemCode: 'canonical-nav-unit', association: { orderId: order.orderId } },
        ],
      });
      h.emit(replay ? h.element('recover') : h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
      await h.settle();
      assert.match(h.element('message').textContent, /دریافت تأییدشده/u);
      assert.match(h.element('arrival-result').textContent, /canonical-nav-unit/u);
      assert.ok(h.requests.some((r) => r.path.endsWith('/receiving/orders/query')));
      assert.equal(h.element('show-lookup').disabled, false);
      assert.equal(h.run('pending'), undefined, 'resolve before supplementary progress settles');
      assert.equal(h.run('busy'), false, 'a confirmed command must release the editor');
      h.emit(h.element('show-lookup'), 'click');
      assert.equal(h.element('lookup-panel').hidden, false);
      const feedback = h.element('message').textContent;
      const feedbackKind = h.element('message').dataset.kind;
      if (status === 0) reject(new Error('held progress transport loss'));
      else
        release(
          status === 200
            ? Response.json({ data: { items: [], snapshotAt: 'late-private-progress' } })
            : new Response('{}', { status }),
        );
      await h.settle();
      assert.equal(
        h.run('pending'),
        undefined,
        'canonical success must terminally resolve its intent',
      );
      assert.equal(h.storage.has(intent.pendingSlot), false);
      assert.equal(h.element('recovery').hidden, true);
      assert.equal(h.run('busy'), false);
      assert.equal(h.element('lookup-panel').hidden, false);
      assert.equal(h.element('message').textContent, feedback);
      assert.equal(h.element('message').dataset.kind, feedbackKind);
      assert.doesNotMatch(h.element('arrival-result').textContent, /late-private-progress/u);
      assert.equal(
        h.requests.filter((r) => r.path.endsWith('/receiving/confirm')).length,
        replay ? 2 : 1,
      );
    });
  }
}

for (const transition of ['expiry', 'actor', 'session']) {
  for (const status of [200, 503, 0]) {
    void test(`SEC-P2-01-NAV delayed progress ${status} cannot resurrect private state after ${transition}`, async () => {
      const h = await receivingEditorHarness();
      h.prepare();
      let release!: (response: Response) => void;
      let reject!: (reason: Error) => void;
      h.state.progressHold = new Promise<Response>((resolve, fail) => {
        release = resolve;
        reject = fail;
      });
      h.arrivalPages.push({ items: [{ association: { orderId: order.orderId } }] });
      h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
      await h.settle();
      assert.equal(h.run('pending'), undefined);
      if (transition === 'expiry') await h.advance(idle);
      else {
        h.state.actor =
          transition === 'actor'
            ? person('replacement', 'ACT-WH')
            : {
                ...h.state.actor,
                browser: { ...h.state.actor.browser, csrf: 'replacement-session' },
              };
        await h.run<Promise<void>>('session()');
      }
      const identity = h.run('self');
      const message = h.element('message').textContent;
      if (status === 0) reject(new Error('late session progress transport loss'));
      else
        release(
          status === 200
            ? Response.json({
                data: { items: [{ private: 'late-secret' }], snapshotAt: 'late-secret' },
              })
            : new Response('{}', { status }),
        );
      await h.settle();
      assert.equal(h.run('self'), identity);
      assert.equal(h.element('message').textContent, message);
      assert.equal(h.element('arrival-result').textContent, '');
      assert.equal(h.storage.has(intent.pendingSlot), false);
      assert.equal(h.run('pending'), undefined);
    });
  }
}

for (const transition of ['expiry', 'actor', 'session']) {
  void test(`SEC-P2-01-NAV delayed canonical read preserves unresolved ciphertext across ${transition}`, async () => {
    const h = await receivingEditorHarness();
    h.prepare();
    let release!: (response: Response) => void;
    h.state.arrivalHold = new Promise<Response>((resolve) => {
      release = resolve;
    });
    h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
    await h.settle();
    const ciphertext = h.storage.get(intent.pendingSlot);
    assert.ok(ciphertext);
    assert.ok(h.run('pending'));
    if (transition === 'expiry') await h.advance(idle);
    else {
      h.state.actor =
        transition === 'actor'
          ? person('other-warehouse', 'ACT-WH')
          : { ...h.state.actor, browser: { ...h.state.actor.browser, csrf: 'another-session' } };
      await h.run<Promise<void>>('session()');
    }
    const current = h.run('pending');
    const identity = h.run('self');
    release(Response.json({ data: { arrival: {}, items: [] } }));
    await h.settle();
    assert.equal(h.storage.get(intent.pendingSlot), ciphertext);
    assert.equal(h.run('pending'), current);
    assert.equal(h.run('self'), identity);
    assert.equal(h.element('arrival-result').textContent, '');
    assert.doesNotMatch(h.element('message').textContent, /دریافت تأییدشده/u);
  });
}

void test('SEC-P2-01-NAV older progress continuation cannot clear a newer command or its busy state', async () => {
  const h = await receivingEditorHarness();
  h.prepare();
  let releaseProgress!: (response: Response) => void;
  h.state.progressHold = new Promise<Response>((resolve) => {
    releaseProgress = resolve;
  });
  h.arrivalPages.push({ items: [{ association: { orderId: order.orderId } }] });
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  assert.equal(h.run('pending'), undefined);
  h.emit(h.element('show-lookup'), 'click');
  let releaseCommand!: (response: Response) => void;
  h.state.hold = new Promise<Response>((resolve) => {
    releaseCommand = resolve;
  });
  const first = h.requests.find((r) => r.path.endsWith('/receiving/confirm'))!.body as Record<
    string,
    unknown
  >;
  const body = JSON.stringify({
    ...first,
    idempotency_key: '77777777-7777-4777-8777-777777777777',
    target: { kind: 'inbound-arrival', id: '88888888-8888-4888-8888-888888888888' },
  });
  const next = h.run<Promise<void>>(
    `startCommand('/purchasing/receiving/confirm', ${JSON.stringify(body)})`,
  );
  await h.settle();
  const newer = h.run('pending');
  const ciphertext = h.storage.get(intent.pendingSlot);
  assert.ok(newer);
  assert.ok(ciphertext);
  releaseProgress(Response.json({ data: { items: [], snapshotAt: 'old-progress' } }));
  await h.settle();
  assert.equal(h.run('pending'), newer);
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);
  assert.equal(h.run('busy'), true);
  h.state.hold = undefined;
  h.state.progressHold = undefined;
  releaseCommand(Response.json({ status: 'completed', result: { outcome: 'accepted' } }));
  await next;
  assert.equal(h.run('pending'), undefined);
});

void test('SEC-P2-01-NAV a stale canonical read cannot resolve a replacement intent', async () => {
  const h = await receivingEditorHarness();
  h.prepare();
  let release!: (response: Response) => void;
  h.state.arrivalHold = new Promise<Response>((resolve) => {
    release = resolve;
  });
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  const original = h.run('pending');
  assert.ok(original);
  h.run('pending = Object.freeze({...pending, body: "newer immutable body"}); busy = true');
  const replacement = h.run('pending');
  const ciphertext = h.storage.get(intent.pendingSlot);
  release(Response.json({ data: { arrival: {}, items: [] } }));
  await h.settle();
  assert.equal(h.run('pending'), replacement);
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);
  assert.equal(h.run('busy'), true);
  assert.doesNotMatch(h.element('message').textContent, /دریافت تأییدشده/u);
});

void test('SEC-P2-01-NAV all supplementary pages complete without controlling canonical resolution', async () => {
  const h = await receivingEditorHarness();
  h.prepare();
  h.arrivalPages.push({ items: [{ association: { orderId: order.orderId } }] });
  h.pages.push(
    { items: [], snapshotAt: 'progress-first', nextAfterId: 'next-progress' },
    { items: [], snapshotAt: 'progress-last' },
  );
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  assert.equal(h.run('pending'), undefined);
  assert.equal(h.storage.has(intent.pendingSlot), false);
  assert.match(h.element('arrival-result').textContent, /progress-first/u);
  assert.match(h.element('arrival-result').textContent, /progress-last/u);
  assert.ok(h.requests.some((r) => (r.body as { afterId?: string })?.afterId === 'next-progress'));
});

void test('SEC-P2-01-NAV navigation invalidates a held second supplementary page without rendering it', async () => {
  const h = await receivingEditorHarness();
  h.prepare();
  let release!: (response: Response) => void;
  const held = new Promise<Response>((resolve) => {
    release = resolve;
  });
  h.arrivalPages.push({ items: [{ association: { orderId: order.orderId } }] });
  h.pages.push(
    { items: [], snapshotAt: 'first-progress-page', nextAfterId: 'second' },
    { items: [], hold: held },
  );
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  assert.match(h.element('arrival-result').textContent, /first-progress-page/u);
  assert.equal(h.run('pending'), undefined);
  h.emit(h.element('show-lookup'), 'click');
  release(Response.json({ data: { items: [], snapshotAt: 'stale-second-progress-page' } }));
  await h.settle();
  assert.doesNotMatch(h.element('arrival-result').textContent, /stale-second-progress-page/u);
  assert.equal(h.element('lookup-panel').hidden, false);
  assert.equal(h.element('recovery').hidden, true);
});

void test('SEC-P2-01-NAV incomplete canonical pagination cannot resolve recovery', async () => {
  const h = await receivingEditorHarness();
  h.prepare();
  let release!: (response: Response) => void;
  const held = new Promise<Response>((resolve) => {
    release = resolve;
  });
  h.arrivalPages.push(
    { items: [{ association: { orderId: order.orderId } }], nextAfterId: 'second' },
    { items: [], hold: held },
  );
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  const pending = h.run('pending');
  const ciphertext = h.storage.get(intent.pendingSlot);
  assert.ok(pending);
  assert.ok(ciphertext);
  const progressRequests = h.requests.filter((r) =>
    r.path.endsWith('/receiving/orders/query'),
  ).length;
  release(new Response('{}', { status: 503 }));
  await h.settle();
  assert.equal(h.run('pending'), pending);
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);
  assert.doesNotMatch(h.element('message').textContent, /دریافت تأییدشده/u);
  assert.equal(
    h.requests.filter((r) => r.path.endsWith('/receiving/orders/query')).length,
    progressRequests,
  );
  await h.run<Promise<void>>('dispatchPending()');
  const submissions = h.requests.filter((r) => r.path.endsWith('/receiving/confirm'));
  assert.deepEqual(submissions[0]!.body, submissions[1]!.body);
  assert.equal(h.storage.has(intent.pendingSlot), false);
});

for (const status of [503, 400, 0]) {
  void test(`SEC-P2-01 accepted receiving survives supplementary progress failure ${status}; refresh never resubmits`, async () => {
    const h = await receivingEditorHarness();
    h.prepare();
    h.state.dropCommand = true;
    h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
    await h.settle();
    const submissions = () => h.requests.filter((r) => r.path.endsWith('/receiving/confirm'));
    assert.equal(submissions().length, 1);
    const ciphertext = h.storage.get(intent.pendingSlot);
    assert.ok(ciphertext, 'response loss must retain immutable recovery');
    h.state.dropCommand = false;
    h.state.progressStatus = status;
    h.arrivalPages.push(
      {
        items: [{ internalSystemCode: 'canonical-one', association: { orderId: order.orderId } }],
        nextAfterId: 'next',
      },
      { items: [{ internalSystemCode: 'canonical-two', association: { orderId: order.orderId } }] },
    );
    await h.run<Promise<void>>('dispatchPending()');
    assert.equal(submissions().length, 2);
    assert.deepEqual(submissions()[0]!.body, submissions()[1]!.body);
    assert.equal(h.run('pending'), undefined);
    assert.equal(h.storage.has(intent.pendingSlot), false);
    assert.equal(h.element('recovery').hidden, true);
    assert.match(h.element('message').textContent, /دریافت تأییدشده.*2 واحد/u);
    assert.equal(h.element('message').dataset.kind, 'success');
    const result = h.element('arrival-result');
    assert.match(result.textContent, /canonical-one/u);
    assert.match(result.textContent, /canonical-two/u);
    assert.match(result.textContent, /پیشرفت.*کامل نشد/u);
    const refresh = result
      .querySelectorAll('button')
      .find((b) => b.textContent === 'بازیابی دوبارهٔ پیشرفت سفارش')!;
    assert.ok(refresh, 'failed supplementary read needs a read-only refresh');
    h.state.progressStatus = 200;
    h.pages.push({ items: [{ acceptedUnitCount: '2' }], snapshotAt: 'refreshed-progress' });
    const arrivalReads = h.requests.filter((r) =>
      r.path.endsWith('/receiving/arrivals/query'),
    ).length;
    h.emit(refresh, 'click');
    await h.settle();
    await h.run<Promise<void>>('dispatchPending()');
    assert.equal(submissions().length, 2, 'refresh/recovery cannot submit a resolved command');
    assert.equal(
      h.requests.filter((r) => r.path.endsWith('/receiving/arrivals/query')).length,
      arrivalReads,
    );
    assert.match(result.textContent, /canonical-one/u);
    assert.match(result.textContent, /canonical-two/u);
    assert.match(result.textContent, /refreshed-progress/u);
    assert.doesNotMatch(result.textContent, /پیشرفت.*کامل نشد/u);
  });
}

for (const status of [401, 403]) {
  void test(`SEC-P2-01-NAV canonical ${status} retains encrypted recovery while clearing private state`, async () => {
    const h = await receivingEditorHarness();
    h.prepare();
    h.state.arrivalStatus = status;
    h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
    await h.settle();
    assert.equal(h.run('self'), undefined);
    assert.equal(h.element('arrival-result').textContent, '');
    assert.equal(h.element('workspace').hidden, true);
    assert.ok(h.storage.has(intent.pendingSlot), 'canonical evidence has not established success');
  });
  void test(`SEC-P2-01 supplementary ${status} still locks and clears receiving without restoring stale data`, async () => {
    const h = await receivingEditorHarness();
    h.prepare();
    h.state.progressStatus = status;
    h.arrivalPages.push({ items: [{ association: { orderId: order.orderId } }] });
    h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
    await h.settle();
    assert.equal(h.run('self'), undefined);
    assert.equal(h.element('arrival-result').textContent, '');
    assert.equal(h.element('workspace').hidden, true);
    assert.equal(
      h.storage.has(intent.pendingSlot),
      false,
      'canonical success already resolved recovery before supplementary authorization failure',
    );
    assert.doesNotMatch(h.element('message').textContent, /دریافت تأییدشده/u);
  });
}

void test('SEC-P2-01 incomplete progress is labeled; a delayed refresh cannot resurrect receiving after lock', async () => {
  const h = await receivingEditorHarness();
  h.prepare();
  h.arrivalPages.push({
    items: [{ internalSystemCode: 'confirmed-unit', association: { orderId: order.orderId } }],
  });
  h.pages.push(
    {
      items: [{ acceptedUnitCount: '1' }],
      snapshotAt: 'partial-progress-page',
      nextAfterId: 'next',
    },
    { items: [], failureStatus: 503 },
  );
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  assert.equal(h.run('pending'), undefined);
  assert.match(h.element('arrival-result').textContent, /partial-progress-page/u);
  assert.match(h.element('arrival-result').textContent, /کامل یا تازه نباشد/u);
  let release!: (response: Response) => void;
  h.state.hold = new Promise<Response>((resolve) => {
    release = resolve;
  });
  h.emit(
    h
      .element('arrival-result')
      .querySelectorAll('button')
      .find((b) => b.textContent === 'بازیابی دوبارهٔ پیشرفت سفارش')!,
    'click',
  );
  await h.settle();
  h.run('lock("session ended")');
  release(
    Response.json({
      data: { items: [{ private: 'must not reappear' }], snapshotAt: 'late-private-progress' },
    }),
  );
  await h.settle();
  assert.equal(h.run('self'), undefined);
  assert.equal(h.element('arrival-result').textContent, '');
  assert.equal(h.element('workspace').hidden, true);
  assert.equal(h.storage.has(intent.pendingSlot), false);
  assert.equal(h.requests.filter((r) => r.path.endsWith('/receiving/confirm')).length, 1);
});

void test('SEC-P2-01 canonical arrival read failure retains the same accepted command for safe recovery', async () => {
  const h = await receivingEditorHarness();
  h.prepare();
  h.state.arrivalStatus = 400;
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  assert.ok(h.run('pending'));
  assert.ok(h.storage.has(intent.pendingSlot));
  h.state.arrivalStatus = 200;
  await h.run<Promise<void>>('dispatchPending()');
  const submissions = h.requests.filter((r) => r.path.endsWith('/receiving/confirm'));
  assert.deepEqual(submissions[0]!.body, submissions[1]!.body);
  assert.equal(h.storage.has(intent.pendingSlot), false);
});

for (const mode of ['NOT_RECORDED', 'ABSENT', 'VALUE']) {
  void test(`WF-P2-01 final review preserves all four optional actual meanings: ${mode}`, async () => {
    const h = await receivingEditorHarness();
    const color = '44444444-4444-4444-8444-444444444444',
      quality = '55555555-5555-4555-8555-555555555555';
    h.run(
      `catalogues.get('COLOR').set('${color}', {optionId:'${color}',catalogue:'COLOR',label:'رنگ واقعی'}); catalogues.get('QUALITY_GRADE').set('${quality}', {optionId:'${quality}',catalogue:'QUALITY_GRADE',label:'کیفیت واقعی'});refreshSelects()`,
    );
    const values = {
      colorOptionId: color,
      qualityGradeOptionId: quality,
      ralColorNumber: '0012',
      lengthM: '2.123456789012345678',
    };
    for (const [name, value] of Object.entries(values)) {
      const state = h.control('state-' + name);
      state.value = mode;
      h.emit(state, 'change');
      h.control(name + '-').value = value;
    }
    if (mode === 'VALUE') h.control('accept-specificationMismatch').checked = true;
    h.prepare();
    const actual = h.root
      .querySelectorAll('div')
      .find((d) => d.children[0]?.textContent === 'مقادیر واقعی پیشنهادی')!;
    const displayed = new Map(
      actual
        .querySelectorAll('dt')
        .map((c) => [
          c.textContent,
          c.parent!.children[c.parent!.children.indexOf(c) + 1]!.textContent,
        ]),
    );
    for (const [name, value] of Object.entries(values)) {
      const expected =
        mode === 'ABSENT'
          ? 'صریحاً بدون مقدار'
          : mode === 'NOT_RECORDED'
            ? 'ثبت نشده'
            : name === 'colorOptionId'
              ? 'رنگ واقعی'
              : name === 'qualityGradeOptionId'
                ? 'کیفیت واقعی'
                : value;
      const label = h.run<string>(`labels[${JSON.stringify(name)}]`);
      if (mode === 'VALUE' && name.endsWith('OptionId'))
        assert.ok(displayed.get(label)?.includes(expected), name + ' observed catalogue label');
      else assert.equal(displayed.get(label), expected, name + ' review meaning');
    }
    h.state.dropCommand = true;
    h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
    await h.settle();
    const sent = h.requests.find((r) => r.path.endsWith('/receiving/confirm'))!.body as {
      payload: { units: { actual: Record<string, unknown> }[] };
    };
    for (const [name, value] of Object.entries(values)) {
      const actual = sent.payload.units[0]!.actual;
      assert.equal(Object.hasOwn(actual, name), mode !== 'NOT_RECORDED');
      assert.equal(actual[name], mode === 'ABSENT' ? null : mode === 'VALUE' ? value : undefined);
    }
  });
}

void test('P2 complete receiving review freezes exact intent; repeated clicks, local lock and same-actor replay preserve it', async () => {
  const h = await receivingEditorHarness();
  const physicalUnit = h.root
    .querySelectorAll('fieldset')
    .find((field) => field.children[0]?.textContent.startsWith('واحد فیزیکی'))!;
  assert.match(
    physicalUnit.textContent,
    /page-one/u,
    'selected original/progress retains its own query-page timestamp',
  );
  h.prepare();
  const actor = h.state.actor;
  assert.equal(h.button('تأیید نهایی دریافت و ثبت موجودی').disabled, false);
  h.control('system-').value = 'changed-after-review';
  h.state.dropCommand = true;
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  const submissions = () => h.requests.filter((r) => r.path.endsWith('/receiving/confirm'));
  assert.equal(submissions().length, 1);
  const encrypted = h.storage.get(intent.pendingSlot)!;
  assert.ok(encrypted && !encrypted.includes('private-waybill'));
  const pending = await intent.openIntent(encrypted, actor.browser.recoveryKey);
  const command = JSON.parse(pending.body) as {
    payload: {
      units: Record<string, unknown>[];
      originNetKg: string;
      arrivalDateJalali: string;
      destinationNetKg?: string;
    };
    preconditions: { lineProgress: unknown[] };
  };
  assert.equal(command.payload.units[0]!.internalSystemCode, 'private-P2-system');
  assert.equal(command.payload.originNetKg, '09007199254740993.12500');
  assert.equal(command.payload.arrivalDateJalali, '1403-12-30');
  assert.equal(Object.hasOwn(command.payload, 'destinationNetKg'), false);
  const actual = command.payload.units[0]!.actual as Record<string, unknown>;
  assert.equal(actual.widthM, '99999999999999999999.123456789012345678');
  assert.equal(actual.unitWeightKg, '99999999999999999999');
  assert.equal(Object.hasOwn(actual, 'colorOptionId'), false);
  assert.equal(command.preconditions.lineProgress.length, 1);
  await h.advance(idle);
  assert.equal(h.element('receiving-panel').textContent, '');
  assert.equal(h.run('self'), undefined);
  assert.equal(h.run('pending'), undefined);
  assert.equal(h.storage.get(intent.pendingSlot), encrypted);
  h.state.actor = person('other', 'ACT-WH');
  await h.run<Promise<void>>('session()');
  await h.run<Promise<void>>('dispatchPending()');
  assert.equal(submissions().length, 1);
  assert.equal(h.run('lockedPending'), true);
  h.run('lock("original")');
  h.state.actor = actor;
  await h.run<Promise<void>>('session()');
  assert.equal(h.run('pending.body'), pending.body);
  h.state.dropCommand = false;
  await h.run<Promise<void>>('dispatchPending()');
  assert.equal(submissions().length, 2);
  assert.deepEqual(submissions()[0]!.body, submissions()[1]!.body);
  assert.equal(h.storage.has(intent.pendingSlot), false);
});

void test('P2 explicit absent actual values survive review and definitive rejection releases only the frozen review', async () => {
  const h = await receivingEditorHarness();
  h.emit(h.button('افزودن واحد فیزیکی'), 'click');
  h.emit(h.button('افزودن واحد فیزیکی'), 'click');
  const second = h.root
    .querySelectorAll('fieldset')
    .find((field) => field.children[0]?.textContent === 'واحد فیزیکی 2')!;
  h.emit(
    second
      .querySelectorAll('button')
      .find((button) => button.textContent === 'حذف این واحد پیش از تأیید')!,
    'click',
  );
  h.emit(h.button('افزودن واحد فیزیکی'), 'click');
  const physical = h.root
    .querySelectorAll('fieldset')
    .filter((field) => field.children[0]?.textContent.startsWith('واحد فیزیکی'));
  assert.deepEqual(
    physical.map((field) => field.children[0]!.textContent),
    ['واحد فیزیکی 1', 'واحد فیزیکی 2', 'واحد فیزیکی 3'],
  );
  for (const added of physical.slice(1))
    h.emit(
      added
        .querySelectorAll('button')
        .find((button) => button.textContent === 'حذف این واحد پیش از تأیید')!,
      'click',
    );
  h.control('state-colorOptionId').value = 'ABSENT';
  h.prepare();
  h.state.status = 422;
  h.emit(h.button('تأیید نهایی دریافت و ثبت موجودی'), 'click');
  await h.settle();
  const sent = h.requests.find((r) => r.path.endsWith('/receiving/confirm'))!.body as {
    payload: { units: { actual: Record<string, unknown> }[] };
  };
  assert.equal(sent.payload.units[0]!.actual.colorOptionId, null);
  assert.equal(h.run('pending'), undefined);
  assert.equal(h.storage.has(intent.pendingSlot), false);
  assert.equal(h.control('system-').value, 'private-P2-system');
  h.state.status = 200;
  h.prepare();
  assert.equal(h.button('تأیید نهایی دریافت و ثبت موجودی').disabled, false);
});

void test('P2 missing installation placement cannot open an entry form; PROC navigation cannot open receiving editor', async () => {
  const h = await harness();
  h.run('navigate("receiving-panel")');
  assert.equal(h.element('receiving-panel').hidden, true);
  assert.equal(h.element('show-receive').hidden, true);
  h.run('lock("switch")');
  h.state.actor = person('warehouse', 'ACT-WH');
  await h.run<Promise<void>>('session()');
  h.run('navigate("receiving-panel")');
  assert.match(h.element('receiving-panel').textContent, /پیکربندی نشده/u);
  assert.equal(h.element('receiving-panel').querySelectorAll('form').length, 0);
});

void test('R-01 foreground idle lock clears sensitive roots/DOM but preserves actor-bound encrypted immutable recovery', async () => {
  const h = await harness();
  const original = h.state.actor;
  h.state.dropCommand = true;
  const body = intent.commandBody(
    'RegisterOperationalPurchaseOrder',
    'operational-purchase-order',
    {
      orderReference: 'private pending',
      registrationDateJalali: '1403-12-30',
      lines: [],
    },
  );
  await assert.rejects(
    h.run<Promise<void>>(`startCommand('/purchasing/operational-orders', ${JSON.stringify(body)})`),
  );
  const ciphertext = h.storage.get(intent.pendingSlot)!;
  assert.ok(ciphertext && !ciphertext.includes('private pending'));
  h.element('order-result').textContent = 'private original';
  h.element('receiving-result').textContent = 'private receiving';
  h.run('currentOrder = {orderReference:"private original"}; prepared = {private: true}');
  const requestCount = h.requests.length;
  await h.advance(idle - 1);
  assert.equal(h.run('!!self'), true);
  h.emit('pointerdown');
  h.emit('keydown');
  await h.advance(1);
  assert.equal(h.run('self'), undefined);
  assert.equal(h.run('pending'), undefined);
  assert.equal(h.run('prepared'), undefined);
  assert.equal(h.run('currentOrder'), undefined);
  assert.equal(h.element('workspace').hidden, true);
  for (const id of ['order-result', 'receiving-result', 'recovery-reference'])
    assert.equal(h.element(id).textContent, '');
  assert.equal(
    h.requests.length,
    requestCount,
    'passive timers/input do not renew server sessions',
  );
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);

  h.state.actor = person('B', 'ACT-WH');
  await h.run<Promise<void>>('session()');
  assert.equal(h.run('pending'), undefined);
  assert.equal(h.run('lockedPending'), true);
  assert.equal(h.element('recover').disabled, true);
  const beforeRetry = h.requests.length;
  await h.run<Promise<void>>('dispatchPending()');
  await h.run<Promise<void>>(
    `startCommand('/purchasing/operational-orders', ${JSON.stringify(body)})`,
  );
  assert.equal(h.requests.length, beforeRetry, 'wrong actor cannot retry or overwrite ciphertext');
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);

  h.run('lock("switch")');
  h.state.actor = original;
  await h.run<Promise<void>>('session()');
  assert.equal(h.run('pending.body'), body);
  h.state.dropCommand = false;
  await h.run<Promise<void>>('dispatchPending()');
  const submissions = h.requests.filter((request) => request.path.endsWith('/operational-orders'));
  assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[0]!.body, submissions[1]!.body);
  assert.equal(h.storage.has(intent.pendingSlot), false);
});

void test('R-01 only successful authenticated request-start evidence renews local idle validity', async () => {
  const h = await harness();
  await h.advance(idle - 1000);
  await h.run<Promise<void>>('loadCatalogue("COLOR")');
  await h.advance(1000);
  assert.equal(h.run('!!self'), true, 'the obsolete original timer cannot lock an active session');
  await h.advance(idle - 1001);
  assert.equal(h.run('!!self'), true);
  await h.advance(1);
  assert.equal(h.run('self'), undefined);
});

void test('R-01 response latency is deducted from the local budget and uncertain responses do not renew it', async () => {
  const h = await harness();
  await h.advance(1000);
  let release!: (value: Response) => void;
  h.state.hold = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const reading = h.run<Promise<void>>('loadCatalogue("COLOR")');
  await h.advance(10000);
  release(Response.json({ data: { items: [] } }));
  await reading;
  h.state.hold = undefined;
  await h.advance(idle - 10001);
  assert.equal(h.run('!!self'), true);
  await h.advance(1);
  assert.equal(h.run('self'), undefined, 'receipt time must not extend the deadline');

  const uncertain = await harness();
  await uncertain.advance(idle - 1000);
  uncertain.state.status = 503;
  await assert.rejects(uncertain.run<Promise<void>>('loadCatalogue("COLOR")'));
  await uncertain.advance(1000);
  assert.equal(uncertain.run('self'), undefined, 'an uncertain response is not renewal proof');
});

void test('R-01 delayed timers, resumed lifecycle and attempted UI actions enforce expiry before dispatch', async () => {
  for (const [type, surface] of [
    ['focus', 'window'],
    ['pageshow', 'window'],
    ['visibilitychange', 'document'],
    ['pointerdown', 'document'],
    ['keydown', 'document'],
    ['click', 'document'],
    ['submit', 'document'],
    ['change', 'document'],
  ] as const) {
    const h = await harness();
    await h.advance(idle, false);
    const before = h.requests.length;
    h.emit(type, surface);
    await Promise.resolve();
    assert.equal(h.run('self'), undefined, type);
    assert.equal(h.requests.length, before, type + ' must not send a renewal request after expiry');
  }
});

void test('R-01 in-flight late replies, server denial, absolute expiry and backward wall-clock do not restore expired state', async () => {
  const h = await harness();
  let release!: (value: Response) => void;
  h.state.hold = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const reading = h.run<Promise<void>>('readOrder("/purchasing/operational-orders/id")');
  await h.advance(idle, false);
  release(Response.json({ data: order }));
  await assert.rejects(reading);
  assert.equal(h.run('self'), undefined);
  assert.equal(h.element('order-result').textContent, '');
  for (const status of [401, 403]) {
    const denied = await harness();
    denied.state.status = status;
    await assert.rejects(denied.run<Promise<void>>('loadCatalogue("COLOR")'));
    assert.equal(denied.run('self'), undefined);
  }
  const absolute = await harness();
  absolute.run(`self.expiresAt = new Date(Date.now()+1000).toISOString(); armExpiry()`);
  await absolute.advance(1000);
  assert.equal(absolute.run('self'), undefined);
  const rollback = await harness();
  await rollback.advance(idle, true, -1000);
  assert.equal(rollback.run('self'), undefined, 'monotonic deadline survives backward wall time');
});

void test('RV-01 full changed-grant revalidation rejects delayed expired decryption and preserves original recovery', async () => {
  const h = await harness();
  h.state.dropCommand = true;
  const body = intent.commandBody(
    'RegisterOperationalPurchaseOrder',
    'operational-purchase-order',
    {
      orderReference: 'private delayed recovery',
      registrationDateJalali: '1403-12-30',
      lines: [],
    },
  );
  await assert.rejects(
    h.run<Promise<void>>(`startCommand('/purchasing/operational-orders', ${JSON.stringify(body)})`),
  );
  const ciphertext = h.storage.get(intent.pendingSlot)!;
  h.state.actor.grants.push({ actorRole: 'ACT-WH' });
  // Keep real decryption, but control when its continuation may return to the app.
  h.run(`const originalOpen = openIntent; let releaseOpen;
    openIntent = async (...args) => {
      const result = await originalOpen(...args);
      await new Promise(resolve => { releaseOpen = resolve });
      return result;
    }`);
  const revalidating = h.run<Promise<void>>('revalidate()');
  for (let attempt = 0; !h.run('typeof releaseOpen === "function"') && attempt < 250; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 1));
  assert.equal(h.run('typeof releaseOpen'), 'function', 'changed grants must reach recovery');
  const beforeRelease = h.requests.length;
  await h.advance(idle + 1, false);
  h.run('releaseOpen()');
  await assert.rejects(revalidating, 'the complete production caller must reject expired recovery');
  assert.equal(h.run('checking'), false);
  for (const root of ['self', 'pending', 'prepared', 'currentOrder'])
    assert.equal(h.run(root), undefined, root);
  assert.equal(h.element('workspace').hidden, true);
  for (const id of ['order-result', 'receiving-result', 'recovery-reference'])
    assert.equal(h.element(id).textContent, '');
  assert.equal(h.requests.length, beforeRelease, 'expired continuation dispatches no new command');
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);

  h.run('openIntent = originalOpen');
  h.state.actor.browser.csrf = 'new-login-A';
  h.state.actor.expiresAt = new Date(
    h.run<number>('Date.now()') + 8 * 60 * 60 * 1000,
  ).toISOString();
  await h.login();
  assert.equal(h.run('self.browser.csrf'), 'new-login-A');
  assert.equal(h.run('pending.body'), body);
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);
  h.state.dropCommand = false;
  await h.run<Promise<void>>('dispatchPending()');
  const submissions = h.requests.filter((request) => request.path.endsWith('/operational-orders'));
  assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[0]!.body, submissions[1]!.body);
  assert.equal(h.storage.has(intent.pendingSlot), false);
});

void test('RV-02 absolute monotonic cap survives rollback, grants and concurrent renewal; genuine login resets it', async () => {
  const h = await harness();
  h.state.dropCommand = true;
  const body = intent.commandBody(
    'RegisterOperationalPurchaseOrder',
    'operational-purchase-order',
    {
      orderReference: 'private absolute recovery',
      registrationDateJalali: '1403-12-30',
      lines: [],
    },
  );
  await assert.rejects(
    h.run<Promise<void>>(`startCommand('/purchasing/operational-orders', ${JSON.stringify(body)})`),
  );
  const ciphertext = h.storage.get(intent.pendingSlot)!;
  // Every success is before the original eight-hour server absolute deadline.
  for (let i = 0; i < 23; i++) {
    await h.advance(20 * 60 * 1000);
    await h.run<Promise<void>>('loadCatalogue("COLOR")');
  }
  h.element('order-result').textContent = 'private absolute original';
  h.element('receiving-result').textContent = 'private absolute receiving';
  await h.advance(0, false, -60 * 60 * 1000);
  h.state.actor.grants.push({ actorRole: 'ACT-WH' });
  await h.run<Promise<void>>('revalidate()');
  let releaseOlder!: (value: Response) => void;
  h.state.hold = new Promise<Response>((resolve) => {
    releaseOlder = resolve;
  });
  const older = h.run<Promise<void>>('session()');
  await h.advance(1000);
  let releaseNewer!: (value: Response) => void;
  h.state.hold = new Promise<Response>((resolve) => {
    releaseNewer = resolve;
  });
  const newer = h.run<Promise<void>>('session()');
  releaseNewer(Response.json(h.state.actor));
  await newer;
  releaseOlder(Response.json(h.state.actor));
  await older;
  h.element('order-result').textContent = 'private absolute original';
  h.element('receiving-result').textContent = 'private absolute receiving';
  let releaseObsolete!: (value: Response) => void;
  h.state.hold = new Promise<Response>((resolve) => {
    releaseObsolete = resolve;
  });
  const obsoleteSession = JSON.parse(JSON.stringify(h.state.actor)) as typeof h.state.actor;
  // The server's successful response exists before expiry; only delivery is late.
  const obsoleteResponse = Response.json(obsoleteSession);
  const obsoleteReading = h.run<Promise<void>>('session()');
  const beforeExpiry = h.requests.length;
  await h.advance(20 * 60 * 1000 - 1000 + 1);
  assert.equal(h.run('!!self'), false, 'rollback must not postpone the original eight-hour cap');
  assert.equal(h.run('pending'), undefined);
  assert.equal(h.run('!!self?.browser.recoveryKey'), false);
  assert.equal(h.element('workspace').hidden, true);
  for (const id of ['order-result', 'receiving-result', 'recovery-reference'])
    assert.equal(h.element(id).textContent, '');
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);
  assert.equal(h.requests.length, beforeExpiry, 'no server success is fabricated after expiry');

  h.state.hold = undefined;
  await h.advance(0, false, 60 * 60 * 1000); // Align the new-session clock pair again.
  h.state.actor.browser.csrf = 'new-login-after-absolute';
  h.state.actor.expiresAt = new Date(
    h.run<number>('Date.now()') + 8 * 60 * 60 * 1000,
  ).toISOString();
  await h.login();
  assert.equal(h.run('self.browser.csrf'), 'new-login-after-absolute');
  assert.equal(h.run('pending.body'), body);
  assert.equal(h.storage.get(intent.pendingSlot), ciphertext);
  const newCap = h.run<number>('absoluteUntilMonotonic');
  assert.ok(newCap > 8 * 60 * 60 * 1000, 'genuine new login must discard the obsolete cap');
  releaseObsolete(obsoleteResponse);
  await assert.rejects(obsoleteReading, 'old-session response cannot mutate the new session');
  assert.equal(h.run('absoluteUntilMonotonic'), newCap);
  await h.advance(1000);
  assert.equal(h.run('!!self'), true);
  assert.equal(h.run('checkLocalExpiry()'), false);
});

for (const view of ['LINES', 'RECEIVED_UNITS']) {
  void test(`R-02 ${view} retains each page timestamp with its records, resets refresh and deduplicates shared headers`, async () => {
    const h = await harness();
    h.element('receiving-view').value = view;
    h.run(`currentOrder = ${JSON.stringify(order)}`);
    const row = (id: string) =>
      view === 'LINES'
        ? { lineId: id, position: '1', acceptedUnitCount: '1', remainingUnitCount: '2' }
        : {
            internalSystemCode: id,
            productNumber: 'product',
            arrival: {
              arrivalId: 'one-arrival',
              arrivalDateJalali: '1403-12-30',
              waybillWeightKg: '6000.125',
            },
          };
    const first = '2026-10-26T01:00:00.000Z';
    const second = '2026-10-26T01:01:00.000Z';
    h.pages.push(
      { items: [row('page-one-record')], snapshotAt: first, nextAfterId: 'cursor-one' },
      { items: [row('page-two-record')], snapshotAt: second },
    );
    await h.run<Promise<void>>('loadReceiving(false)');
    assert.ok(h.element('receiving-result').textContent.includes(first));
    await h.run<Promise<void>>('loadReceiving(true)');
    const sections = h.element('receiving-result').children;
    assert.equal(sections.length, 2);
    assert.equal(sections[0]!.tagName, 'section');
    assert.ok(sections[0]!.textContent.includes(first));
    assert.ok(sections[0]!.textContent.includes('page-one-record'));
    assert.ok(!sections[0]!.textContent.includes(second));
    assert.ok(!sections[0]!.textContent.includes('page-two-record'));
    assert.ok(sections[1]!.textContent.includes(second));
    assert.ok(sections[1]!.textContent.includes('page-two-record'));
    assert.ok(!sections[1]!.textContent.includes(first));
    assert.ok(sections[0]!.querySelector('h4')!.textContent.includes('صفحهٔ 1'));
    assert.ok(sections[1]!.querySelector('h4')!.textContent.includes('صفحهٔ 2'));
    assert.ok(!h.element('receiving-status').textContent.includes(first));
    assert.ok(!h.element('receiving-status').textContent.includes(second));
    assert.equal(h.element('more-receiving').hidden, true);
    const queries = h.requests.filter((request) =>
      request.path.endsWith('/receiving/orders/query'),
    );
    assert.deepEqual(
      queries.map((request) => request.body),
      [
        { orderId: order.orderId, view, limit: 20 },
        { orderId: order.orderId, view, limit: 20, afterId: 'cursor-one' },
      ],
    );
    if (view === 'RECEIVED_UNITS')
      assert.equal(
        h
          .element('receiving-result')
          .querySelectorAll('summary')
          .filter((summary) => summary.textContent.includes('اطلاعات مشترک کل محموله')).length,
        1,
      );
    h.pages.push({ items: [] });
    await h.run<Promise<void>>('loadReceiving(false)');
    assert.equal(h.element('receiving-result').children.length, 1);
    assert.ok(!h.element('receiving-result').textContent.includes(first));
    assert.ok(h.element('receiving-result').textContent.includes('از سرور ارائه نشده است'));
    assert.ok(h.element('receiving-result').textContent.includes('صفحهٔ 1'));
    assert.equal(h.element('more-receiving').hidden, true);
    assert.equal(h.element('receiving-status').textContent, 'دریافتی برای این سفارش ثبت نشده است.');
    h.element('receiving-view').value = view === 'LINES' ? 'RECEIVED_UNITS' : 'LINES';
    h.pages.push({ items: [], snapshotAt: second });
    await h.run<Promise<void>>('loadReceiving(false)');
    assert.equal(h.element('receiving-result').children.length, 1);
    const caption = h.element('receiving-result').querySelector('h4')!.textContent;
    assert.ok(caption.includes('صفحهٔ 1'));
    assert.ok(caption.includes(view === 'LINES' ? 'واحدهای دریافت‌شده' : 'خطوط و ماندهٔ سفارش'));
    assert.ok(caption.includes(second));
  });
}

void test('unreadable Reservation recovery blocks all workspace writes without disclosing a foreign record', async () => {
  const h = await harness();
  h.storage.set(reservationIntent.reservationPendingSlot, 'damaged foreign ciphertext');
  await h.run<Promise<void>>('restorePending()');
  h.run('updateControls()');
  assert.equal(h.run('lockedReservationPending'), true);
  assert.equal(h.run('writeBlocked()'), true);
  assert.equal(h.element('recovery').hidden, false);
  assert.equal(h.element('recovery-reference').textContent, '');
  const before = h.requests.length;
  await h.run<Promise<void>>('startCommand("/purchasing/operational-orders","{}")');
  assert.equal(h.requests.length, before);
  assert.equal(
    h.storage.get(reservationIntent.reservationPendingSlot),
    'damaged foreign ciphertext',
  );
});
void test('Reservation uncertainty retains exact encrypted body and interlocks Sales/WH until same-key recovery', async () => {
  const h = await harness();
  const customer = '33333333-3333-4333-8333-333333333333';
  h.run(
    `self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';self.browser.hasCustomerSales=true;role='ACT-SALES';salesCustomer='${customer}';`,
  );
  const body = JSON.stringify({
    command: 'ActivateReservation',
    contract_version: 1,
    idempotency_key: '66666666-6666-4666-8666-666666666666',
    target: { kind: 'reservation', id: '77777777-7777-4777-8777-777777777777' },
    payload: {},
    preconditions: {},
  });
  h.state.dropCommand = true;
  assert.equal(
    await h.run<Promise<string>>(`startReservationCommand(${JSON.stringify(body)},'${customer}')`),
    'uncertain',
  );
  const ciphertext = h.storage.get(reservationIntent.reservationPendingSlot);
  assert.ok(ciphertext);
  assert.ok(!ciphertext.includes(body));
  assert.equal(h.run('writeBlocked()'), true);
  const before = h.requests.length;
  await h.run<Promise<string>>(`startSalesCommand(${JSON.stringify(body)},'${customer}')`);
  h.run("role='ACT-WH'");
  await h.run<Promise<void>>('startCommand("/purchasing/receiving/confirm","{}")');
  assert.equal(h.requests.length, before);
  assert.equal(h.storage.get(reservationIntent.reservationPendingSlot), ciphertext);
  h.run("role='ACT-SALES'");
  h.state.dropCommand = false;
  assert.equal(await h.run<Promise<string>>('dispatchReservationPending()'), 'accepted');
  const sends = h.requests.filter((request) => request.path.endsWith('/reservations/v1/commands'));
  assert.equal(sends.length, 2);
  assert.deepEqual(sends[0]?.body, sends[1]?.body);
  assert.equal(h.storage.has(reservationIntent.reservationPendingSlot), false);
  assert.equal(h.run('reservationPending'), undefined);
  assert.equal(h.run('writeBlocked()'), false);
});

for (const storageMode of ['drop', 'mismatch', 'readback-throw'] as const) {
  void test(`Reservation ${storageMode} storage cannot publish a dispatchable intent or send through Recover`, async () => {
    const h = await harness(),
      customer = '33333333-3333-4333-8333-333333333333';
    h.run(
      `self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';self.browser.hasCustomerSales=true;role='ACT-SALES';salesCustomer='${customer}';`,
    );
    const body = JSON.stringify({
      command: 'ActivateReservation',
      contract_version: 1,
      idempotency_key: '66666666-6666-4666-8666-666666666666',
      target: { kind: 'reservation', id: '77777777-7777-4777-8777-777777777777' },
      payload: {},
      preconditions: {},
    });
    h.state.reservationStorageMode = storageMode;
    const before = h.requests.length;
    assert.equal(
      await h.run<Promise<string>>(
        `startReservationCommand(${JSON.stringify(body)},'${customer}')`,
      ),
      'uncertain',
    );
    assert.equal(h.run('reservationPending'), undefined);
    assert.equal(h.run('lockedReservationPending'), true);
    assert.equal(h.run('writeBlocked()'), true);
    await h.run<Promise<void>>('recoverCurrent()');
    assert.equal(h.requests.length, before);
    h.state.reservationStorageMode = 'normal';
    if (storageMode === 'readback-throw') {
      await h.run<Promise<void>>('restorePending()');
      assert.equal(h.run('reservationPending.body'), body);
      assert.equal(await h.run<Promise<string>>('dispatchReservationPending()'), 'accepted');
      assert.equal(h.requests.length, before + 1);
    } else if (storageMode === 'mismatch') {
      await h.run<Promise<void>>('restorePending()');
      await h.run<Promise<void>>('recoverCurrent()');
      assert.equal(h.requests.length, before);
      assert.equal(h.run('writeBlocked()'), true);
    }
  });
}

void test('Shipping-only app recovery preserves exact material/key after a lost reply and blocks every other workspace', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-SHIP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerShipping=true;shippingCustomer=" +
      JSON.stringify(customer),
  );
  const body = JSON.stringify({
    command: 'DraftShipment',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'shipment', id: randomUUID() },
    payload: { orderId: randomUUID() },
    preconditions: {},
  });
  h.state.dropCommand = true;
  assert.equal(
    await h.run<Promise<string>>(
      'startShippingCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
    ),
    'uncertain',
  );
  const saved = h.storage.get(shippingIntent.shippingPendingSlot);
  assert.ok(saved);
  assert.ok(!saved.includes(body));
  const count = h.requests.length;
  assert.equal(h.run('writeBlocked()'), true);
  assert.equal(h.run('shippingDiscardAllowed()'), false);
  await h.run<Promise<void>>('startCommand("/purchasing/receiving/confirm","{}")');
  assert.equal(h.requests.length, count);
  h.state.dropCommand = false;
  assert.equal(await h.run<Promise<string>>('dispatchShippingPending()'), 'accepted');
  assert.equal(
    h.element('message').textContent,
    'عملیات بسته‌بندی و ارسال قطعی شد؛ وضعیت فعلی را از سرور دریافت کنید.',
  );
  const sends = h.requests.filter((r) => r.path.endsWith('/shipping/v1/commands'));
  assert.equal(sends.length, 2);
  assert.deepEqual(sends[0]?.body, sends[1]?.body);
  assert.equal(h.storage.has(shippingIntent.shippingPendingSlot), false);
  assert.equal(h.run('shippingPending'), undefined);
  assert.equal(h.run('writeBlocked()'), false);
});
void test('Shipping persist/readback failures never publish or send an intent and retain the global interlock', async () => {
  for (const mode of ['drop', 'mismatch', 'readback-throw'] as const) {
    const h = await harness(),
      customer = randomUUID();
    h.state.shippingStorageMode = mode;
    h.run(
      "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-SHIP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerShipping=true;shippingCustomer=" +
        JSON.stringify(customer),
    );
    const body = JSON.stringify({
      command: 'DraftShipment',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'shipment', id: randomUUID() },
      payload: { orderId: randomUUID() },
      preconditions: {},
    });
    const before = h.requests.length;
    assert.equal(
      await h.run<Promise<string>>(
        'startShippingCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
      ),
      'uncertain',
    );
    assert.equal(h.requests.length, before);
    assert.equal(h.run('shippingPending'), undefined);
    assert.equal(h.run('lockedShippingPending'), true);
    assert.equal(h.run('writeBlocked()'), true);
  }
});
void test('unreadable Shipping ciphertext remains hidden and blocks all new writes without automatic replay', async () => {
  const h = await harness();
  h.storage.set(shippingIntent.shippingPendingSlot, 'damaged foreign ciphertext');
  const before = h.requests.length;
  await h.run<Promise<void>>('restorePending()');
  h.run('updateControls()');
  assert.equal(h.run('lockedShippingPending'), true);
  assert.equal(h.run('shippingPending'), undefined);
  assert.equal(h.run('writeBlocked()'), true);
  assert.equal(h.requests.length, before);
  assert.equal(h.storage.get(shippingIntent.shippingPendingSlot), 'damaged foreign ciphertext');
});

void test('Shipping encryption completion cannot publish or send after session, role, customer or revocation fences', async () => {
  for (const change of [
    "lock('session changed')",
    "epoch++;role='ACT-WH'",
    "epoch++;shippingCustomer='99999999-9999-4999-8999-999999999999'",
    'epoch++;self.browser.hasCustomerShipping=false',
  ]) {
    const h = await harness(),
      customer = randomUUID();
    h.run(
      "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-SHIP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerShipping=true;shippingCustomer=" +
        JSON.stringify(customer),
    );
    const body = JSON.stringify({
      command: 'DraftShipment',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'shipment', id: randomUUID() },
      payload: { orderId: randomUUID() },
      preconditions: {},
    });
    const before = h.requests.length,
      pending = h.run<Promise<string>>(
        'startShippingCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
      );
    h.run(change);
    assert.equal(await pending, 'rejected');
    assert.equal(h.requests.length, before);
    assert.equal(h.storage.has(shippingIntent.shippingPendingSlot), false);
    assert.equal(h.run('shippingPending'), undefined);
  }
});
void test('Shipping accepted reply arriving after session lock retains ciphertext without clearing or resurrecting private state', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-SHIP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerShipping=true;shippingCustomer=" +
      JSON.stringify(customer),
  );
  const body = JSON.stringify({
    command: 'DraftShipment',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'shipment', id: randomUUID() },
    payload: { orderId: randomUUID() },
    preconditions: {},
  });
  let finish: (response: Response) => void = () => {};
  h.state.hold = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const count = h.requests.length,
    pending = h.run<Promise<string>>(
      'startShippingCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
    );
  for (let attempt = 0; attempt < 100 && h.requests.length === count; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 2));
  assert.equal(h.requests.length, count + 1);
  const encrypted = h.storage.get(shippingIntent.shippingPendingSlot);
  assert.ok(encrypted);
  h.run("lock('session changed')");
  finish(Response.json({ status: 'completed', result: { outcome: 'accepted' } }));
  assert.equal(await pending, 'uncertain');
  assert.equal(h.run('self'), undefined);
  assert.equal(h.run('shippingPending'), undefined);
  assert.equal(h.storage.get(shippingIntent.shippingPendingSlot), encrypted);
  assert.equal(h.run('writeBlocked()'), true);
});
void test('Planning opens the authorized aggregate incoming read before a customer scope is selected', async () => {
  const h = await harness();
  h.run("role='ACT-PLAN';self.browser.hasCustomerPlanning=true;productionCustomer=undefined;");
  const before = h.requests.length;
  await h.run<Promise<unknown>>("api('/production/v1/demand/query',{limit:25},'ACT-PLAN')");
  assert.equal(h.requests.length, before + 1);
  assert.equal(h.requests.at(-1)?.path, '/ui-api/production/v1/demand/query');
  assert.equal(h.requests.at(-1)?.headers?.['x-customer-id'], undefined);
  const customer = randomUUID();
  h.run('productionCustomer=' + JSON.stringify(customer));
  const detail = (scope: string) =>
    h.run<Promise<unknown>>(
      "api('/production/v1/demand/detail',{orderId:'" +
        randomUUID() +
        "'},'ACT-PLAN',undefined," +
        JSON.stringify(scope) +
        ')',
    );
  await detail(customer);
  assert.equal(h.requests.at(-1)?.headers?.['x-customer-id'], customer);
  await assert.rejects(detail(randomUUID()));
  assert.equal(h.requests.length, before + 2);
});

void test('Production-only app recovery preserves exact material/key after a lost reply and blocks every other workspace', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-PLAN';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerPlanning=true;productionCustomer=" +
      JSON.stringify(customer),
  );
  const body = JSON.stringify({
    command: 'DraftProductionOrder',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'production-order', id: randomUUID() },
    payload: { salesOrderId: randomUUID(), itemId: randomUUID() },
    preconditions: {},
  });
  h.state.dropCommand = true;
  assert.equal(
    await h.run<Promise<string>>(
      'startProductionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
    ),
    'uncertain',
  );
  const saved = h.storage.get(productionIntent.productionPendingSlot);
  assert.ok(saved);
  assert.ok(!saved.includes(body));
  const count = h.requests.length;
  assert.equal(h.run('writeBlocked()'), true);
  assert.equal(h.run('productionDiscardAllowed()'), false);
  await h.run<Promise<void>>('startCommand("/purchasing/receiving/confirm","{}")');
  assert.equal(h.requests.length, count);
  h.state.dropCommand = false;
  assert.equal(await h.run<Promise<string>>('dispatchProductionPending()'), 'accepted');
  assert.equal(h.element('message').textContent, '');
  const sends = h.requests.filter((r) => r.path.endsWith('/production/v1/commands'));
  assert.equal(sends.length, 2);
  assert.deepEqual(sends[0]?.body, sends[1]?.body);
  assert.equal(h.storage.has(productionIntent.productionPendingSlot), false);
  assert.equal(h.run('productionPending'), undefined);
  assert.equal(h.run('writeBlocked()'), false);
});
void test('Production persist/readback failures never publish or send an intent and retain the global interlock', async () => {
  for (const mode of ['drop', 'mismatch', 'readback-throw'] as const) {
    const h = await harness(),
      customer = randomUUID();
    h.state.productionStorageMode = mode;
    h.run(
      "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-PLAN';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerPlanning=true;productionCustomer=" +
        JSON.stringify(customer),
    );
    const body = JSON.stringify({
      command: 'DraftProductionOrder',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'production-order', id: randomUUID() },
      payload: { salesOrderId: randomUUID(), itemId: randomUUID() },
      preconditions: {},
    });
    const before = h.requests.length;
    assert.equal(
      await h.run<Promise<string>>(
        'startProductionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
      ),
      'uncertain',
    );
    assert.equal(h.requests.length, before);
    assert.equal(h.run('productionPending'), undefined);
    assert.equal(h.run('lockedProductionPending'), true);
    assert.equal(h.run('writeBlocked()'), true);
  }
});
void test('unreadable Production ciphertext remains hidden and blocks all new writes without automatic replay', async () => {
  const h = await harness();
  h.storage.set(productionIntent.productionPendingSlot, 'damaged foreign ciphertext');
  const before = h.requests.length;
  await h.run<Promise<void>>('restorePending()');
  h.run('updateControls()');
  assert.equal(h.run('lockedProductionPending'), true);
  assert.equal(h.run('productionPending'), undefined);
  assert.equal(h.run('writeBlocked()'), true);
  assert.equal(h.requests.length, before);
  assert.equal(h.storage.get(productionIntent.productionPendingSlot), 'damaged foreign ciphertext');
});

void test('Production encryption completion cannot publish or send after session, role, customer or revocation fences', async () => {
  for (const change of [
    "lock('session changed')",
    "epoch++;role='ACT-WH'",
    "epoch++;productionCustomer='99999999-9999-4999-8999-999999999999'",
    'epoch++;self.browser.hasCustomerPlanning=false',
  ]) {
    const h = await harness(),
      customer = randomUUID();
    h.run(
      "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-PLAN';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerPlanning=true;productionCustomer=" +
        JSON.stringify(customer),
    );
    const body = JSON.stringify({
      command: 'DraftProductionOrder',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'production-order', id: randomUUID() },
      payload: { salesOrderId: randomUUID(), itemId: randomUUID() },
      preconditions: {},
    });
    const before = h.requests.length,
      pending = h.run<Promise<string>>(
        'startProductionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
      );
    h.run(change);
    assert.equal(await pending, 'rejected');
    assert.equal(h.requests.length, before);
    assert.equal(h.storage.has(productionIntent.productionPendingSlot), false);
    assert.equal(h.run('productionPending'), undefined);
  }
});
void test('Production accepted reply arriving after session lock retains ciphertext without clearing or resurrecting private state', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-PLAN';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerPlanning=true;productionCustomer=" +
      JSON.stringify(customer),
  );
  const body = JSON.stringify({
    command: 'DraftProductionOrder',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'production-order', id: randomUUID() },
    payload: { salesOrderId: randomUUID(), itemId: randomUUID() },
    preconditions: {},
  });
  let finish: (response: Response) => void = () => {};
  h.state.hold = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const count = h.requests.length,
    pending = h.run<Promise<string>>(
      'startProductionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
    );
  for (let attempt = 0; attempt < 100 && h.requests.length === count; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 2));
  assert.equal(h.requests.length, count + 1);
  const encrypted = h.storage.get(productionIntent.productionPendingSlot);
  assert.ok(encrypted);
  h.run("lock('session changed')");
  finish(Response.json({ status: 'completed', result: { outcome: 'accepted' } }));
  assert.equal(await pending, 'uncertain');
  assert.equal(h.run('self'), undefined);
  assert.equal(h.run('productionPending'), undefined);
  assert.equal(h.storage.get(productionIntent.productionPendingSlot), encrypted);
  assert.equal(h.run('writeBlocked()'), true);
});

void test('Execution-only app recovery preserves exact material/key after a lost reply and blocks every other workspace', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-OP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerExecution=true;executionCustomer=" +
      JSON.stringify(customer),
  );
  const body = JSON.stringify({
    command: 'BeginStationInstruction',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'production-operation', id: randomUUID() },
    payload: { revision: 1 },
    preconditions: {},
  });
  h.state.dropCommand = true;
  assert.equal(
    await h.run<Promise<string>>(
      'startExecutionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
    ),
    'uncertain',
  );
  const saved = h.storage.get(executionIntent.executionPendingSlot);
  assert.ok(saved);
  assert.ok(!saved.includes(body));
  const count = h.requests.length;
  assert.equal(h.run('writeBlocked()'), true);
  assert.equal(h.run('executionDiscardAllowed()'), false);
  await h.run<Promise<void>>('startCommand("/purchasing/receiving/confirm","{}")');
  assert.equal(h.requests.length, count);
  h.state.dropCommand = false;
  assert.equal(await h.run<Promise<string>>('dispatchExecutionPending()'), 'accepted');
  assert.equal(
    h.element('message').textContent,
    'فرمان اجرای تولید قطعی شد؛ وضعیت فعلی را از سرور دریافت کنید.',
  );
  const sends = h.requests.filter((r) => r.path.endsWith('/production-execution/v1/commands'));
  assert.equal(sends.length, 2);
  assert.deepEqual(sends[0]?.body, sends[1]?.body);
  assert.equal(h.storage.has(executionIntent.executionPendingSlot), false);
  assert.equal(h.run('executionPending'), undefined);
  assert.equal(h.run('writeBlocked()'), false);
});
void test('Execution persist/readback failures never publish or send an intent and retain the global interlock', async () => {
  for (const mode of ['drop', 'mismatch', 'readback-throw'] as const) {
    const h = await harness(),
      customer = randomUUID();
    h.state.executionStorageMode = mode;
    h.run(
      "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-OP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerExecution=true;executionCustomer=" +
        JSON.stringify(customer),
    );
    const body = JSON.stringify({
      command: 'BeginStationInstruction',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'production-operation', id: randomUUID() },
      payload: { revision: 1 },
      preconditions: {},
    });
    const before = h.requests.length;
    assert.equal(
      await h.run<Promise<string>>(
        'startExecutionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
      ),
      'uncertain',
    );
    assert.equal(h.requests.length, before);
    assert.equal(h.run('executionPending'), undefined);
    assert.equal(h.run('lockedExecutionPending'), true);
    assert.equal(h.run('writeBlocked()'), true);
  }
});
void test('unreadable Execution ciphertext remains hidden and blocks all new writes without automatic replay', async () => {
  const h = await harness();
  h.storage.set(executionIntent.executionPendingSlot, 'damaged foreign ciphertext');
  const before = h.requests.length;
  await h.run<Promise<void>>('restorePending()');
  h.run('updateControls()');
  assert.equal(h.run('lockedExecutionPending'), true);
  assert.equal(h.run('executionPending'), undefined);
  assert.equal(h.run('writeBlocked()'), true);
  assert.equal(h.requests.length, before);
  assert.equal(h.storage.get(executionIntent.executionPendingSlot), 'damaged foreign ciphertext');
});

void test('Execution encryption completion cannot publish or send after session, role, customer or revocation fences', async () => {
  for (const change of [
    "lock('session changed')",
    "epoch++;role='ACT-WH'",
    "epoch++;executionCustomer='99999999-9999-4999-8999-999999999999'",
    'epoch++;self.browser.hasCustomerExecution=false',
  ]) {
    const h = await harness(),
      customer = randomUUID();
    h.run(
      "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-OP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerExecution=true;executionCustomer=" +
        JSON.stringify(customer),
    );
    const body = JSON.stringify({
      command: 'BeginStationInstruction',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'production-operation', id: randomUUID() },
      payload: { revision: 1 },
      preconditions: {},
    });
    const before = h.requests.length,
      pending = h.run<Promise<string>>(
        'startExecutionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
      );
    h.run(change);
    assert.equal(await pending, 'rejected');
    assert.equal(h.requests.length, before);
    assert.equal(h.storage.has(executionIntent.executionPendingSlot), false);
    assert.equal(h.run('executionPending'), undefined);
  }
});
void test('Execution accepted reply arriving after session lock retains ciphertext without clearing or resurrecting private state', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-OP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerExecution=true;executionCustomer=" +
      JSON.stringify(customer),
  );
  const body = JSON.stringify({
    command: 'BeginStationInstruction',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'production-operation', id: randomUUID() },
    payload: { revision: 1 },
    preconditions: {},
  });
  let finish: (response: Response) => void = () => {};
  h.state.hold = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const count = h.requests.length,
    pending = h.run<Promise<string>>(
      'startExecutionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
    );
  for (let attempt = 0; attempt < 100 && h.requests.length === count; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 2));
  assert.equal(h.requests.length, count + 1);
  const encrypted = h.storage.get(executionIntent.executionPendingSlot);
  assert.ok(encrypted);
  h.run("lock('session changed')");
  finish(Response.json({ status: 'completed', result: { outcome: 'accepted' } }));
  assert.equal(await pending, 'uncertain');
  assert.equal(h.run('self'), undefined);
  assert.equal(h.run('executionPending'), undefined);
  assert.equal(h.storage.get(executionIntent.executionPendingSlot), encrypted);
  assert.equal(h.run('writeBlocked()'), true);
});

void test('Execution terminal cleanup retries never resubmit the accepted production command', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-OP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerExecution=true;executionCustomer=" +
      JSON.stringify(customer),
  );
  const body = JSON.stringify({
    command: 'BeginStationInstruction',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'production-operation', id: randomUUID() },
    payload: { revision: 1 },
    preconditions: {},
  });
  h.state.executionRemoveFailure = true;
  assert.equal(
    await h.run<Promise<string>>(
      'startExecutionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
    ),
    'accepted',
  );
  assert.ok(h.storage.has(executionIntent.executionPendingSlot));
  assert.equal(h.run('writeBlocked()'), true);
  assert.equal(h.run('executionDiscardAllowed()'), true);
  const sends = h.requests.filter((r) => r.path.endsWith('/production-execution/v1/commands'));
  assert.equal(sends.length, 1);
  assert.equal(sends[0]?.headers?.['x-erp-execution-role'], 'ACT-OP');
  assert.equal(sends[0]?.headers?.['x-erp-role'], undefined);
  h.state.executionRemoveFailure = false;
  assert.equal(await h.run<Promise<string>>('dispatchExecutionPending()'), 'accepted');
  assert.equal(
    h.requests.filter((r) => r.path.endsWith('/production-execution/v1/commands')).length,
    1,
  );
  assert.equal(h.storage.has(executionIntent.executionPendingSlot), false);
  assert.equal(h.run('writeBlocked()'), false);
});
void test('Trace-only WH and SEC shell roles do not expose organizational intake and clear their component on lock', async () => {
  for (const traceRole of ['ACT-WH', 'ACT-SEC']) {
    const h = await harness(),
      customer = randomUUID();
    h.run(`globalThis.traceShown=0;globalThis.traceCleared=0;
      globalThis.createGenealogy=()=>({show(){traceShown++},hide(){},clear(){traceCleared++}});
      self.grants=[];self.browser.hasCustomerSales=false;
      self.browser.traceScopes=[{actorRole:${JSON.stringify(traceRole)},customerId:${JSON.stringify(customer)}}];
      role=${JSON.stringify(traceRole)};updateControls();navigate('genealogy-panel');`);
    assert.equal(h.element('show-genealogy').hidden, false);
    for (const id of [
      'show-inventory',
      'show-receive',
      'show-register',
      'show-lookup',
      'show-catalogues',
    ])
      assert.equal(h.element(id).hidden, true, id);
    assert.equal(h.run('traceShown'), 1);
    h.run('lock("controlled revocation")');
    assert.equal(h.run('traceCleared'), 1);
    assert.equal(h.element('workspace').hidden, true);
  }
});

void test('Trace shell refuses mismatched roles and customer scope before sending a browser read', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    `role='ACT-SALES';self.browser.traceScopes=[{actorRole:'ACT-SALES',customerId:${JSON.stringify(customer)}}];`,
  );
  const before = h.requests.length;
  for (const [selectedRole, selectedCustomer] of [
    ['ACT-WH', customer],
    ['ACT-SALES', randomUUID()],
  ])
    await assert.rejects(
      h.run<Promise<unknown>>(
        `api('/genealogy/forward/unit/${randomUUID()}',undefined,${JSON.stringify(selectedRole)},undefined,${JSON.stringify(selectedCustomer)})`,
      ),
    );
  assert.equal(h.requests.length, before);
});

void test('Execution shell rejects manager-only close under OP before persisting or sending', async () => {
  const h = await harness(),
    customer = randomUUID();
  h.run(
    "self.accountId='11111111-1111-4111-8111-111111111111';self.personId='22222222-2222-4222-8222-222222222222';self.browser.installationId='44444444-4444-4444-8444-444444444444';self.browser.authorityScopeId='55555555-5555-4555-8555-555555555555';role='ACT-OP';self.grants=[];self.browser.hasCustomerSales=false;self.browser.hasCustomerExecution=true;executionCustomer=" +
      JSON.stringify(customer),
  );
  const body = JSON.stringify({
    command: 'CloseProductionOrder',
    contract_version: 1,
    idempotency_key: randomUUID(),
    target: { kind: 'production-order', id: randomUUID() },
    payload: {},
    preconditions: {},
  });
  const before = h.requests.length;
  assert.equal(
    await h.run<Promise<string>>(
      'startExecutionCommand(' + JSON.stringify(body) + ',' + JSON.stringify(customer) + ')',
    ),
    'rejected',
  );
  assert.equal(h.requests.length, before);
  assert.equal(h.storage.has(executionIntent.executionPendingSlot), false);
  assert.equal(h.run('lockedExecutionPending'), false);
});
