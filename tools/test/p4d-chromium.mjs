import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  realpathSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  appendFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolve, join, sep } from 'node:path';
import { createServer } from 'node:net';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { createP4dFixture } from '../../apps/backend/dist/tests/support/p4d-browser-fixture.js';
const output = resolve('artifacts/tests/p4d-implementation');
mkdirSync(output, { recursive: true });
const hook = `(()=>{
const original=fetch.bind(window),set=Storage.prototype.setItem,get=Storage.prototype.getItem;let held,sequence=0;
window.__p4dChecks={log:[],inflight:0,storageFault:'',arm(path){if(held)throw Error('Gate already armed');let release;const promise=new Promise(r=>release=r);held={path,promise,release,reached:false};},reached(){return !!held?.reached;},release(fail=false){const h=held;held=undefined;h.release(fail);}};
Storage.prototype.setItem=function(k,v){if(k==='navard-p4d-shipping-pending-v1'&&window.__p4dChecks.storageFault==='drop')return;return set.call(this,k,v);};
Storage.prototype.getItem=function(k){if(k==='navard-p4d-shipping-pending-v1'&&window.__p4dChecks.storageFault==='readback'&&get.call(this,k))throw Error('Controlled storage readback fault');return get.call(this,k);};
window.fetch=async(input,init)=>{const path=typeof input==='string'?input:input.url,tracked=path.includes('/shipping/v1/');if(tracked){init={...init,headers:new Headers(init?.headers)};init.headers.set('x-p4d-measurement','chrome-'+(++sequence));window.__p4dChecks.inflight++;}try{const response=await original(input,init);if(tracked){const row={path,status:response.status,input:init?.body?JSON.parse(init.body):null,value:null};window.__p4dChecks.log.push(row);const json=response.json.bind(response);response.json=async()=>{const value=await json();row.value=value;if(held&&!held.reached&&path.endsWith(held.path)){const h=held;h.reached=true;if(await h.promise)throw TypeError('Controlled response loss after actual backend result');}return value;};}return response;}finally{if(tracked)window.__p4dChecks.inflight--;}};
})();`;
function waitExit(child, timeout = 10000) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(child.exitCode);
  return new Promise((resolveExit, reject) => {
    const onExit = (code) => {
      clearTimeout(timer);
      resolveExit(code);
    };
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      reject(new Error('Known child did not terminate'));
    }, timeout);
    child.once('exit', onExit);
  });
}
async function port() {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const value = server.address().port;
  await new Promise((r) => server.close(r));
  return value;
}
async function until(work, message, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await work()) return;
    await delay(40);
  }
  throw new Error(message);
}
export class DevTools {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    socket.addEventListener('message', ({ data }) => {
      const value = JSON.parse(String(data));
      if (value.id) {
        const item = this.pending.get(value.id);
        if (!item) return;
        this.pending.delete(value.id);
        clearTimeout(item.timer);
        if (value.error) item.reject(new Error('DevTools: ' + value.error.message));
        else item.resolve(value.result);
      } else for (const listener of this.listeners.get(value.method) ?? []) listener(value.params);
    });
    socket.addEventListener('close', () => {
      this.closed = true;
      for (const item of this.pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error('Chromium debugger closed'));
      }
      this.pending.clear();
    });
  }
  static async connect(url) {
    const socket = new globalThis.WebSocket(url);
    await new Promise((r, reject) => {
      socket.addEventListener('open', r, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    return new DevTools(socket);
  }
  on(method, fn) {
    const items = this.listeners.get(method) ?? [];
    items.push(fn);
    this.listeners.set(method, items);
  }
  call(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('Chromium debugger is closed'));
    const id = ++this.id;
    return new Promise((resolveCall, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('DevTools deadline: ' + method));
      }, 20000);
      this.pending.set(id, { resolve: resolveCall, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const value = await this.call('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (value.exceptionDetails)
      throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
    return value.result.value;
  }
}
export function assertP4dBrowserSandboxArguments(args) {
  assert.ok(Array.isArray(args) && args.every((arg) => typeof arg === 'string'));
  const switches = args.map((arg) => arg.split('=')[0]);
  assert.ok(
    !switches.some(
      (arg) =>
        arg === '--no-sandbox' ||
        /^--disable-.*sandbox/u.test(arg) ||
        arg === '--single-process' ||
        arg === '--in-process-gpu',
    ),
    'Refuse a browser with weakened sandbox/process isolation settings',
  );
}

async function attachOwnerBrowser(origin, suppliedPort) {
  assert.match(suppliedPort, /^[1-9][0-9]{3,4}$/u);
  const port = Number(suppliedPort);
  assert.equal(port, 9338, 'Only the dedicated P4d Owner debugger port is supported');
  const base = 'http://127.0.0.1:' + port;
  const version = await (
    await fetch(base + '/json/version', { signal: globalThis.AbortSignal.timeout(5000) })
  ).json();
  assert.match(version.Browser, /Chrome|Edg/u);
  assert.equal(new URL(version.webSocketDebuggerUrl).hostname, '127.0.0.1');
  const control = await DevTools.connect(version.webSocketDebuggerUrl);
  let target, connection;
  try {
    const { arguments: args } = await control.call('Browser.getBrowserCommandLine');
    assert.ok(args.includes('--enable-automation'));
    assert.ok(args.includes('--remote-debugging-address=127.0.0.1'));
    assert.ok(args.includes('--remote-debugging-port=9338'));
    assertP4dBrowserSandboxArguments(args);
    const profile = args
      .find((arg) => arg.startsWith('--user-data-dir='))
      ?.slice('--user-data-dir='.length);
    assert.ok(profile);
    assert.equal(
      realpathSync(profile).toLowerCase(),
      realpathSync(join(tmpdir(), 'navard-p4d-owner-chromium')).toLowerCase(),
      'Refuse personal or unrelated browser profiles',
    );
    target = (await control.call('Target.createTarget', { url: 'about:blank' })).targetId;
    const pages = await (await fetch(base + '/json/list')).json(),
      page = pages.find((p) => p.id === target);
    assert.ok(page);
    assert.equal(new URL(page.webSocketDebuggerUrl).hostname, '127.0.0.1');
    connection = await DevTools.connect(page.webSocketDebuggerUrl);
    for (const method of ['Runtime.enable', 'Page.enable', 'Network.enable'])
      await connection.call(method);
    await connection.call('Page.addScriptToEvaluateOnNewDocument', { source: hook });
    await connection.call('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1050,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await connection.call('Page.navigate', { url: origin + '/' });
    appendFileSync(
      output + '/browser-process.log',
      JSON.stringify({
        event: 'attached-owner-dedicated-browser',
        port,
        profileVerified: true,
        sandboxDisableFlags: false,
        target,
        at: new Date().toISOString(),
      }) + '\n',
    );
    return {
      cdp: connection,
      version: version.Browser,
      async close() {
        try {
          await control.call('Target.closeTarget', { targetId: target });
        } finally {
          connection.socket.close();
          control.socket.close();
          appendFileSync(
            output + '/browser-process.log',
            JSON.stringify({
              event: 'closed-exact-test-target',
              target,
              ownerBrowserLeftRunning: true,
              at: new Date().toISOString(),
            }) + '\n',
          );
        }
      },
    };
  } catch (error) {
    if (target)
      await control.call('Target.closeTarget', { targetId: target }).catch(() => undefined);
    if (connection) connection.socket.close();
    control.socket.close();
    throw error;
  }
}

export async function startP4dBrowser(origin) {
  if (process.env.P4D_CHROMIUM_DEBUG_PORT !== undefined)
    return attachOwnerBrowser(origin, process.env.P4D_CHROMIUM_DEBUG_PORT);
  const chromePath = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].find(existsSync);
  assert.ok(chromePath, 'Existing Chromium browser unavailable');
  const profile = mkdtempSync(join(tmpdir(), 'navard-p4d-chromium-'));
  const debugPort = await port();
  const lines = [];
  const browserChild = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-extensions',
      '--window-size=1440,1050',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=' + debugPort,
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const lifecycle = [];
  const recordLifecycle = (event, detail = {}) =>
    lifecycle.push({ at: new Date().toISOString(), event, ...detail });
  recordLifecycle('spawned', { pid: browserChild.pid, profile, debugPort });
  browserChild.stderr.on('data', (data) => lines.push(String(data)));
  browserChild.on('error', (error) => recordLifecycle('child-error', { error: error.message }));
  browserChild.on('exit', (code, signal) => recordLifecycle('child-exit', { code, signal }));
  let childClosed = false;
  browserChild.on('close', (code, signal) => recordLifecycle('child-close', { code, signal }));
  browserChild.on('close', () => {
    childClosed = true;
  });
  let browserVersion;
  let connection;
  async function stopKnownBrowser() {
    if (browserChild.exitCode === null && browserChild.signalCode === null) {
      try {
        if (connection && !connection.closed) await connection.call('Browser.close');
      } catch (error) {
        recordLifecycle('browser-close-error', { error: error.message });
      }
      try {
        await waitExit(browserChild, 15000);
      } catch {
        // A debugger acknowledgement is not proof that this exact child exited.
        if (browserChild.exitCode === null && browserChild.signalCode === null) {
          const killed = browserChild.kill();
          recordLifecycle('known-child-kill', { pid: browserChild.pid, killed });
          assert.ok(killed, 'Known Chromium child could not be terminated');
        }
        await waitExit(browserChild, 15000);
      }
    }
  }
  function finishBrowserFiles() {
    try {
      if (browserChild.exitCode !== null || browserChild.signalCode !== null) {
        const parent = resolve(tmpdir()) + sep;
        assert.ok(
          profile.startsWith(parent + 'navard-p4d-chromium-'),
          'Unsafe temporary profile cleanup',
        );
        rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
        recordLifecycle('profile-removed');
      } else recordLifecycle('profile-retained-child-not-confirmed-exited');
    } finally {
      appendFileSync(
        resolve(output, 'browser-process.log'),
        lines.join('\n') + '\n' + lifecycle.map((row) => JSON.stringify(row)).join('\n') + '\n',
      );
    }
  }
  try {
    await until(
      async () => {
        try {
          browserVersion = await (
            await fetch('http://127.0.0.1:' + debugPort + '/json/version')
          ).json();
          return !!browserVersion.webSocketDebuggerUrl;
        } catch {
          return false;
        }
      },
      'Chromium debugger unavailable',
      30000,
    );
    const tabs = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
    connection = await DevTools.connect(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
    connection.socket.addEventListener('close', (event) =>
      recordLifecycle('debugger-socket-close', { code: event.code, reason: event.reason }),
    );
    connection.socket.addEventListener('error', () => recordLifecycle('debugger-socket-error'));
    for (const method of ['Runtime.enable', 'Page.enable', 'Network.enable'])
      await connection.call(method);
    await connection.call('Page.addScriptToEvaluateOnNewDocument', { source: hook });
    connection.on('Page.javascriptDialogOpening', () => {
      void connection
        .call('Page.handleJavaScriptDialog', { accept: true })
        .catch((error) => recordLifecycle('dialog-close-error', { error: error.message }));
    });
    await connection.call('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1050,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await connection.call('Page.navigate', { url: origin + '/' });
    return {
      cdp: connection,
      version: browserVersion.Browser,
      async close() {
        try {
          await stopKnownBrowser();
        } finally {
          connection.socket.close();
          await until(() => childClosed, 'Chromium child stdio close was not observed', 1000).catch(
            (error) => recordLifecycle('child-close-drain-timeout', { error: error.message }),
          );
          finishBrowserFiles();
        }
      },
    };
  } catch (error) {
    try {
      await stopKnownBrowser();
    } catch (cleanupError) {
      recordLifecycle('startup-cleanup-error', { error: cleanupError.message });
    } finally {
      if (connection) connection.socket.close();
      await until(() => childClosed, 'Chromium child stdio close was not observed', 1000).catch(
        (error) => recordLifecycle('child-close-drain-timeout', { error: error.message }),
      );
      try {
        finishBrowserFiles();
      } catch (cleanupError) {
        // Retain the startup failure while recording any secondary cleanup failure.
        console.error('Chromium startup cleanup: ' + cleanupError.message);
      }
    }
    throw error;
  }
}

const names = {
  DraftPackage: 'ساخت بسته',
  PackPackage: 'بستن بسته',
  UnpackPackage: 'بازکردن بسته',
  DraftShipment: 'ساخت محموله',
  AssignPackageToShipment: 'اتصال بسته به محموله',
  MarkShipmentReady: 'آماده‌سازی محموله',
  StartLoading: 'شروع بارگیری',
  DispatchShipment: 'ثبت نهایی خروج و ارسال',
};
export function p4dActions(cdp) {
  const visible = (selector) =>
    cdp.evaluate(`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`);
  const waitFor = (selector) =>
    until(() => visible(selector), 'Expected visible control ' + selector, 20000);
  async function clickElement(expression) {
    await until(
      () =>
        cdp.evaluate(
          `(()=>{const e=${expression};return !!e&&!e.matches(':disabled')&&!!e.getClientRects().length;})()`,
        ),
      'Expected an interactable browser control',
      20000,
    );
    const p = await cdp.evaluate(
      `(()=>{const e=${expression};if(!e||e.matches(':disabled')||!e.getClientRects().length)throw Error('Missing/disabled control');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    await cdp.call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...p,
      button: 'left',
      clickCount: 1,
    });
    await cdp.call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...p,
      button: 'left',
      clickCount: 1,
    });
  }
  const click = (selector) => clickElement(`document.querySelector(${JSON.stringify(selector)})`);
  const text = (value, scope = '#shipping-panel', prefix = false) =>
    clickElement(
      `[...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(e=>e.getClientRects().length&&e.textContent.trim()${prefix ? '.startsWith(' : '=== '}${JSON.stringify(value)}${prefix ? ')' : ''})`,
    );
  const value = (selector, v, event = 'input') =>
    cdp.evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw Error('Missing/disabled field');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));})()`,
    );
  const log = () => cdp.evaluate('window.__p4dChecks.log');
  const last = (path) =>
    cdp.evaluate(
      `window.__p4dChecks.log.filter(x=>x.path.endsWith(${JSON.stringify(path)})).at(-1)`,
    );
  async function idle() {
    await until(
      () =>
        cdp.evaluate(
          "window.__p4dChecks.inflight===0&&document.querySelector('#shipping-panel')?.getAttribute('aria-busy')!=='true'",
        ),
      'Shipping read did not settle',
    );
    await delay(60);
  }
  async function login(username = 'sales.p4d-only', role = 'ACT-SHIP') {
    await waitFor('#username');
    await until(
      () =>
        cdp.evaluate(
          "!document.querySelector('#username').matches(':disabled')&&!document.querySelector('#login-form button').matches(':disabled')",
        ),
      'Logout has not released the login form',
      20000,
    );
    await value('#username', username);
    await value('#password', 'synthetic sales individual password');
    await click('#login-form button');
    await waitFor('#role');
    await value('#role', role, 'change');
    await waitFor(role === 'ACT-SHIP' ? '#show-shipping' : '#show-sales');
    if (role === 'ACT-SHIP') {
      await click('#show-shipping');
      await idle();
    }
  }
  async function customer(id) {
    await text('جست‌وجوی دوباره مشتریان');
    await idle();
    for (let n = 0; n < 30; n++) {
      const found = await cdp.evaluate(
        `[...document.querySelectorAll('#shipping-panel button')].some(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(id)}))`,
      );
      if (found) {
        await clickElement(
          `[...document.querySelectorAll('#shipping-panel button')].find(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(id)}))`,
        );
        await idle();
        return;
      }
      await text('صفحه بعد مشتریان');
      await idle();
    }
    throw Error('Customer not discoverable');
  }
  async function order(id) {
    await text('جست‌وجوی دوباره سفارش‌ها');
    await idle();
    for (let n = 0; n < 60; n++) {
      const found = await cdp.evaluate(
        `[...document.querySelectorAll('#shipping-panel button')].some(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(id)}))`,
      );
      if (found) {
        await clickElement(
          `[...document.querySelectorAll('#shipping-panel button')].find(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(id)}))`,
        );
        await idle();
        return;
      }
      await text('صفحه بعد سفارش‌ها');
      await idle();
    }
    throw Error('Order not discoverable');
  }
  async function document(id) {
    await clickElement(
      `[...document.querySelectorAll('#shipping-panel button')].find(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(id)}))`,
    );
    await idle();
  }
  const select = (unit) =>
    clickElement(
      `[...document.querySelectorAll('#shipping-panel label')].find(e=>e.textContent.includes(${JSON.stringify(unit)}))?.querySelector('input[type=checkbox]')`,
    );
  const confirmRegion = '#shipping-panel>section:last-child';
  async function prepare(command) {
    await text(
      command === 'DraftPackage'
        ? 'ساخت بسته از واحدهای انتخاب‌شده'
        : command === 'DraftShipment'
          ? 'ساخت محموله جدید برای این سفارش'
          : names[command],
    );
    await waitFor(confirmRegion + ' input[type=checkbox]');
  }
  async function confirm(command, ack = true) {
    if (ack) await click(confirmRegion + ' input[type=checkbox]');
    await text('تأیید نهایی ' + names[command], confirmRegion);
    await idle();
  }
  const api = (path, input = {}, customerId, headers = {}) =>
    cdp.evaluate(
      `(async()=>{const s=await(await fetch('/ui-api/identity/session',{headers:{'x-erp-browser':'1'}})).json();const r=await fetch(${JSON.stringify('/ui-api/' + path)},{method:'POST',headers:{'x-erp-browser':'1','x-erp-csrf':s.browser.csrf,'content-type':'application/json',...${JSON.stringify(customerId ? { 'x-customer-id': customerId } : {})},...${JSON.stringify(headers)}},body:${JSON.stringify(JSON.stringify(input))}});return{status:r.status,body:await r.json()};})()`,
    );
  return {
    visible,
    waitFor,
    clickElement,
    click,
    text,
    value,
    log,
    last,
    idle,
    login,
    customer,
    order,
    document,
    select,
    prepare,
    confirm,
    api,
    confirmRegion,
  };
}

async function runChromium() {
  assert.equal(process.platform, 'win32');
  assert.equal(process.versions.node, '24.21.0');
  const prior = existsSync(output + '/chromium.json')
    ? JSON.parse(readFileSync(output + '/chromium.json', 'utf8'))
    : undefined;
  const previousRuns = prior
    ? [
        ...(prior.previousRuns ?? []),
        Object.fromEntries(Object.entries(prior).filter(([k]) => k !== 'previousRuns')),
      ]
    : [];
  const results = [],
    consoleErrors = [],
    commands = [];
  let browser;
  const report = {
    complete: false,
    actualChromium: true,
    realPostgresql: true,
    results,
    consoleErrors,
    commands,
    previousRuns,
  };
  const save = () =>
    writeFileSync(output + '/chromium.json', JSON.stringify(report, null, 2) + '\n');
  async function check(name, work) {
    const start = performance.now();
    try {
      await work();
      results.push({ name, pass: true, ms: performance.now() - start });
      console.log('PASS ' + name);
    } catch (e) {
      results.push({ name, pass: false, error: e.stack, ms: performance.now() - start });
      if (browser?.cdp && !browser.cdp.closed) {
        try {
          report.failureProbe = await browser.cdp.evaluate(`({
            inflight:window.__p4dChecks?.inflight,
            shippingBusy:document.querySelector('#shipping-panel')?.getAttribute('aria-busy'),
            shippingVisible:!!document.querySelector('#shipping-panel')?.getClientRects().length,
            requests:window.__p4dChecks?.log.map(r=>({path:r.path,status:r.status}))
          })`);
        } catch (probeError) {
          report.failureProbeError = probeError.message;
        }
      }
      throw e;
    } finally {
      save();
    }
  }
  try {
    await withDatabase(async (db) => {
      const f = await createP4dFixture(db);
      let runFailure;
      try {
        browser = await startP4dBrowser(f.h.origin);
        report.chromium = browser.version;
        const cdp = browser.cdp,
          a = p4dActions(cdp),
          refs = f.refs;
        cdp.on('Runtime.exceptionThrown', (e) =>
          consoleErrors.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text),
        );
        await check(
          'Shipping-only identity discovers exact customer without Sales or organizational grants',
          async () => {
            await a.login();
            await a.customer(refs.customerA);
            const flags = await cdp.evaluate(
              "(async()=>{const s=await(await fetch('/ui-api/identity/session',{headers:{'x-erp-browser':'1'}})).json();return{sales:s.browser.hasCustomerSales,shipping:s.browser.hasCustomerShipping,key:typeof s.browser.recoveryKey==='string',grants:s.grants.length};})()",
            );
            assert.deepEqual(flags, { sales: false, shipping: true, key: true, grants: 0 });
            assert.equal((await a.api('shipping/v1/orders/query', {}, refs.customerB)).status, 403);
            assert.equal(
              (
                await a.api('shipping/v1/customers/query', {}, undefined, {
                  'x-erp-role': 'ACT-SALES',
                })
              ).status,
              403,
            );
            assert.equal(await a.visible('#show-sales'), false);
            assert.equal(await a.visible('#show-inventory'), false);
          },
        );
        async function execute(command) {
          const before = (await a.log()).filter((r) => r.path.endsWith('/commands')).length;
          await a.prepare(command);
          assert.equal((await a.log()).filter((r) => r.path.endsWith('/commands')).length, before);
          await a.confirm(command, false);
          assert.equal((await a.log()).filter((r) => r.path.endsWith('/commands')).length, before);
          await a.confirm(command);
          const row = await a.last('/shipping/v1/commands');
          assert.equal(row.status, 200);
          assert.equal(row.input.command, command);
          assert.equal(row.value.result.outcome, 'accepted');
          commands.push({ command, target: row.input.target.id, key: row.input.idempotency_key });
          return row.input.target.id;
        }
        async function draftPackage(order, unit) {
          await a.order(order.orderId);
          await a.select(unit ?? order.unitId);
          return execute('DraftPackage');
        }
        async function assign(pkg, shipment) {
          await a.document(pkg);
          await a.text('انتخاب محموله برای افزودن این بسته');
          await a.idle();
          await a.text('افزودن بسته به ' + shipment);
          await a.waitFor(a.confirmRegion + ' input');
          assert.ok(
            await cdp.evaluate(
              `document.querySelector(${JSON.stringify(a.confirmRegion)}).innerText.includes(${JSON.stringify(shipment)})`,
            ),
          );
          await a.confirm('AssignPackageToShipment');
          const row = await a.last('/shipping/v1/commands');
          assert.equal(row.status, 200);
          assert.equal(row.input.payload.shipmentId, shipment);
          commands.push({
            command: 'AssignPackageToShipment',
            target: pkg,
            key: row.input.idempotency_key,
          });
        }
        await check(
          'All eight commands remain separately confirmed; unpack/new package then irreversible dispatch owner readback',
          async () => {
            await draftPackage(refs.main);
            await execute('PackPackage');
            await execute('UnpackPackage');
            const pkg = await draftPackage(refs.main);
            await execute('PackPackage');
            const shipment = await execute('DraftShipment');
            await assign(pkg, shipment);
            await a.document(shipment);
            let read = await a.last('/shipping/v1/shipments/detail');
            assert.equal(read.value.data.manifest.length, 1);
            assert.equal(read.value.data.totalKg, '11');
            await execute('MarkShipmentReady');
            await execute('StartLoading');
            await execute('DispatchShipment');
            read = await a.last('/shipping/v1/shipments/detail');
            assert.equal(read.value.data.postingVerified, true);
            assert.equal(read.value.data.state, 'DISPATCHED');
            assert.equal(new Set(commands.map((c) => c.command)).size, 8);
          },
        );
        await check(
          'Two-package non-partial line prevents early READY and previews combined exact manifest',
          async () => {
            const first = refs.multi.reservations[0],
              second = refs.multi.reservations[1];
            const p1 = await draftPackage(first);
            await execute('PackPackage');
            const shipment = await execute('DraftShipment');
            await assign(p1, shipment);
            await a.document(shipment);
            assert.equal(
              await cdp.evaluate(
                `[...document.querySelectorAll('#shipping-panel button')].find(e=>e.textContent==='آماده‌سازی محموله').disabled`,
              ),
              true,
            );
            const p2 = await draftPackage(second);
            await execute('PackPackage');
            await assign(p2, shipment);
            await a.document(shipment);
            const manifest = (await a.last('/shipping/v1/shipments/detail')).value.data;
            assert.equal(manifest.manifest.length, 2);
            assert.equal(manifest.totalKg, '11');
            await execute('MarkShipmentReady');
            await execute('StartLoading');
            await execute('DispatchShipment');
            assert.equal(
              (await a.last('/shipping/v1/shipments/detail')).value.data.postingVerified,
              true,
            );
          },
        );
        await check(
          'Permitted partial shipment consumes complete Unit and preserves remaining Sales demand',
          async () => {
            const pkg = await draftPackage(refs.partial);
            await execute('PackPackage');
            const shipment = await execute('DraftShipment');
            await assign(pkg, shipment);
            await a.document(shipment);
            await execute('MarkShipmentReady');
            await execute('StartLoading');
            await execute('DispatchShipment');
            const context = await a.api(
              'shipping/v1/order-context',
              { orderId: refs.partial.orderId },
              refs.customerA,
            );
            assert.equal(context.status, 200);
            assert.equal(context.body.data.items[0].remainingKg, '11');
          },
        );
        await check(
          'Known irreversible assignment overage is blocked before any command or confirmation',
          async () => {
            const second = await f.claim({
              ...refs.partial,
              unitId: refs.partial.secondUnitId,
              kg: '11',
            });
            const pack = globalThis.crypto.randomUUID(),
              shipment = globalThis.crypto.randomUUID(),
              bad = globalThis.crypto.randomUUID(),
              badReservation = globalThis.crypto.randomUUID();
            await f.run({
              command: 'DraftPackage',
              contract_version: 1,
              idempotency_key: globalThis.crypto.randomUUID(),
              target: { kind: 'package', id: pack },
              payload: { orderId: second.orderId, reservationIds: [second.reservationId] },
              preconditions: {},
            });
            await f.run({
              command: 'PackPackage',
              contract_version: 1,
              idempotency_key: globalThis.crypto.randomUUID(),
              target: { kind: 'package', id: pack },
              payload: {},
              preconditions: {},
            });
            const base = await db.owner.query(
              'SELECT shipment_id FROM shipping.shipment WHERE order_id=$1 LIMIT 1',
              [second.orderId],
            );
            assert.ok(base.rows.length);
            await db.owner.query(
              "INSERT INTO shipping.shipment(installation_id,authority_scope,shipment_id,order_id,customer_id,binding,order_binding,state,issuer,subject) SELECT installation_id,authority_scope,$2,order_id,customer_id,binding,order_binding,'DRAFT',issuer,subject FROM shipping.shipment WHERE installation_id=$1 AND shipment_id=$3",
              [f.ship.installationId, shipment, base.rows[0].shipment_id],
            );
            await db.owner.query(
              "INSERT INTO shipping.package(installation_id,authority_scope,package_id,order_id,customer_id,binding,order_binding,state,issuer,subject) SELECT installation_id,authority_scope,$2,order_id,customer_id,$3,order_binding,'DRAFT',issuer,subject FROM shipping.shipment WHERE installation_id=$1 AND shipment_id=$4",
              [
                f.ship.installationId,
                bad,
                JSON.stringify({ reservationIds: [badReservation] }),
                shipment,
              ],
            );
            await db.owner.query(
              'INSERT INTO shipping.package_content(installation_id,authority_scope,package_id,reservation_id,unit_id,item_id,kg) VALUES($1,$1,$2,$3,$4,$5,12)',
              [
                f.ship.installationId,
                bad,
                badReservation,
                globalThis.crypto.randomUUID(),
                second.itemId,
              ],
            );
            await db.owner.query("UPDATE shipping.package SET state='PACKED' WHERE package_id=$1", [
              bad,
            ]);
            await db.owner.query(
              "UPDATE shipping.package SET state='ASSIGNED_TO_SHIPMENT',shipment_id=$2 WHERE package_id=$1",
              [bad, shipment],
            );
            await a.order(second.orderId);
            await a.document(pack);
            await a.text('انتخاب محموله برای افزودن این بسته');
            await a.idle();
            const count = (await a.log()).filter((r) => r.path.endsWith('/commands')).length;
            await a.text('افزودن بسته به ' + shipment);
            await a.idle();
            assert.equal((await a.log()).filter((r) => r.path.endsWith('/commands')).length, count);
            assert.equal(await a.visible(a.confirmRegion), false);
          },
        );
        await check(
          'Synthetic preexisting overflow blocks writes and investigation stays bounded across real pages',
          async () => {
            const shipment = globalThis.crypto.randomUUID();
            await db.owner.query(
              "INSERT INTO shipping.shipment(installation_id,authority_scope,shipment_id,order_id,customer_id,binding,order_binding,state,issuer,subject) SELECT installation_id,authority_scope,$2,order_id,customer_id,binding,order_binding,'DRAFT',issuer,subject FROM shipping.shipment WHERE installation_id=$1 AND shipment_id=$3",
              [f.ship.installationId, shipment, refs.lookup.shipmentId],
            );
            for (let i = 0; i < 33; i++) {
              const pkg = globalThis.crypto.randomUUID(),
                reservation = globalThis.crypto.randomUUID(),
                unit = globalThis.crypto.randomUUID();
              await db.owner.query(
                "INSERT INTO shipping.package(installation_id,authority_scope,package_id,order_id,customer_id,binding,order_binding,state,issuer,subject) SELECT installation_id,authority_scope,$2,order_id,customer_id,$3,order_binding,'DRAFT',issuer,subject FROM shipping.shipment WHERE installation_id=$1 AND shipment_id=$4",
                [
                  f.ship.installationId,
                  pkg,
                  JSON.stringify({ reservationIds: [reservation] }),
                  shipment,
                ],
              );
              await db.owner.query(
                'INSERT INTO shipping.package_content(installation_id,authority_scope,package_id,reservation_id,unit_id,item_id,kg) VALUES($1,$1,$2,$3,$4,$5,1)',
                [f.ship.installationId, pkg, reservation, unit, refs.lookup.itemId],
              );
              await db.owner.query(
                "UPDATE shipping.package SET state='PACKED' WHERE package_id=$1",
                [pkg],
              );
              await db.owner.query(
                "UPDATE shipping.package SET state='ASSIGNED_TO_SHIPMENT',shipment_id=$2 WHERE package_id=$1",
                [pkg, shipment],
              );
            }
            // Anomalous source history stays synthetic; this verifies that a
            // known blocked target cannot produce an irreversible assignment.
            const spare = globalThis.crypto.randomUUID(),
              spareReservation = globalThis.crypto.randomUUID();
            await db.owner.query(
              "INSERT INTO shipping.package(installation_id,authority_scope,package_id,order_id,customer_id,binding,order_binding,state,issuer,subject) SELECT installation_id,authority_scope,$2,order_id,customer_id,$3,order_binding,'DRAFT',issuer,subject FROM shipping.shipment WHERE installation_id=$1 AND shipment_id=$4",
              [
                f.ship.installationId,
                spare,
                JSON.stringify({ reservationIds: [spareReservation] }),
                shipment,
              ],
            );
            await db.owner.query(
              'INSERT INTO shipping.package_content(installation_id,authority_scope,package_id,reservation_id,unit_id,item_id,kg) VALUES($1,$1,$2,$3,$4,$5,1)',
              [
                f.ship.installationId,
                spare,
                spareReservation,
                globalThis.crypto.randomUUID(),
                refs.lookup.itemId,
              ],
            );
            await db.owner.query("UPDATE shipping.package SET state='PACKED' WHERE package_id=$1", [
              spare,
            ]);
            await a.order(refs.lookup.orderId);
            await a.value('#shipping-panel>section:nth-of-type(4) select', 'PACKED', 'change');
            await a.text('جست‌وجوی بسته‌ها');
            await a.idle();
            await a.document(spare);
            await a.text('انتخاب محموله برای افزودن این بسته');
            await a.idle();
            const commandCount = (await a.log()).filter((r) => r.path.endsWith('/commands')).length;
            await a.text('افزودن بسته به ' + shipment);
            await a.idle();
            assert.equal(
              (await a.log()).filter((r) => r.path.endsWith('/commands')).length,
              commandCount,
            );
            assert.equal(await a.visible(a.confirmRegion), false);
            await a.value('#shipping-panel>section:nth-of-type(4) select', '', 'change');
            await a.order(refs.lookup.orderId);
            await a.document(shipment);
            const blocked = (await a.last('/shipping/v1/shipments/detail')).value.data;
            assert.equal(blocked.blocked, true);
            assert.equal(blocked.blocker, 'PACKAGE_LIMIT');
            assert.equal(blocked.totalKg, undefined);
            assert.equal(blocked.manifest, undefined);
            await a.text('بسته‌های این محموله');
            await a.idle();
            assert.equal((await a.last('/shipping/v1/packages/query')).value.items.length, 25);
            await a.text('ادامه بررسی بسته‌های محموله');
            await a.idle();
            assert.equal((await a.last('/shipping/v1/packages/query')).value.items.length, 8);
            assert.equal(
              await cdp.evaluate(
                "[...document.querySelectorAll('#shipping-panel>section:nth-last-child(2) button')].filter(e=>e.textContent.startsWith('بازرسی بسته ')).length",
              ),
              8,
            );
          },
        );
        await check(
          'Exact large kg, isolated identifiers, keyboard access and RTL desktop/mobile/200% reflow',
          async () => {
            await a.order(refs.big.orderId);
            await a.select(refs.big.unitId);
            await a.prepare('DraftPackage');
            assert.ok(
              await cdp.evaluate(
                "document.querySelector('#shipping-panel').innerText.includes('9007199254740993')",
              ),
            );
            assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
            assert.equal(
              await cdp.evaluate(
                "[...document.querySelectorAll('#shipping-panel bdi')].every(e=>e.dir==='ltr')",
              ),
              true,
            );
            for (const [name, width, scale] of [
              ['rtl-desktop.png', 1440, 1],
              ['rtl-mobile.png', 375, 1],
              ['rtl-zoom.png', 720, 1],
            ]) {
              await cdp.call('Emulation.setDeviceMetricsOverride', {
                width,
                height: 1050,
                deviceScaleFactor: scale,
                mobile: width < 500,
              });
              await delay(60);
              assert.ok(
                await cdp.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),
                'Page overflows viewport',
              );
              const shot = await cdp.call('Page.captureScreenshot', {
                format: 'png',
                captureBeyondViewport: true,
              });
              writeFileSync(output + '/' + name, Buffer.from(shot.data, 'base64'));
            }
            await cdp.call('Emulation.setDeviceMetricsOverride', {
              width: 1440,
              height: 1050,
              deviceScaleFactor: 1,
              mobile: false,
            });
            await cdp.call('Emulation.setDeviceMetricsOverride', {
              width: 360,
              height: 1050,
              deviceScaleFactor: 1,
              mobile: false,
            });
            assert.ok(
              await cdp.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),
              '400% equivalent viewport overflow',
            );
            await cdp.call('Emulation.setEmulatedMedia', {
              features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
            });
            assert.equal(
              await cdp.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"),
              true,
            );
            assert.equal(
              await cdp.evaluate(
                "document.getAnimations().filter(a=>a.playState==='running').length",
              ),
              0,
            );
            report.reflow = {
              mobileCssPixels: 375,
              desktopCssPixels: 1440,
              equivalent200PercentCssPixels: 720,
              equivalent400PercentCssPixels: 360,
              devicePixelRatio: 1,
              nativeBrowserUiZoomClaimed: false,
              reducedMotion: true,
            };
            await cdp.call('Emulation.setDeviceMetricsOverride', {
              width: 1440,
              height: 1050,
              deviceScaleFactor: 1,
              mobile: false,
            });
            await cdp.call('Input.dispatchKeyEvent', {
              type: 'keyDown',
              key: 'Tab',
              code: 'Tab',
              windowsVirtualKeyCode: 9,
            });
            await cdp.call('Input.dispatchKeyEvent', {
              type: 'keyUp',
              key: 'Tab',
              code: 'Tab',
              windowsVirtualKeyCode: 9,
            });
            assert.ok(await cdp.evaluate('document.activeElement!==document.body'));
            await a.text('انصراف از تأیید', a.confirmRegion);
          },
        );
        await check(
          'Lost actual command reply retains ciphertext; multi-workspace writes stay blocked until original-key recovery',
          async () => {
            await a.order(refs.recovery.orderId);
            await a.select(refs.recovery.unitId);
            await a.prepare('DraftPackage');
            await cdp.evaluate("window.__p4dChecks.arm('/shipping/v1/commands')");
            await a.click(a.confirmRegion + ' input');
            await a.text('تأیید نهایی ساخت بسته', a.confirmRegion);
            await until(
              () => cdp.evaluate('window.__p4dChecks.reached()'),
              'Lost-reply gate was not reached',
            );
            const before = await f.stats();
            const raw = await cdp.evaluate(
              "sessionStorage.getItem('navard-p4d-shipping-pending-v1')",
            );
            assert.ok(raw);
            assert.ok(!raw.includes(refs.recovery.orderId));
            await cdp.evaluate('window.__p4dChecks.release(true)');
            await a.idle();
            await a.waitFor('#recovery');
            assert.equal(await cdp.evaluate("document.querySelector('#discard').disabled"), true);
            const original = (await a.last('/shipping/v1/commands')).input;
            await a.click('#logout');
            await a.login('sales.first', 'ACT-SALES');
            assert.equal(
              await cdp.evaluate("document.querySelector('#order-fields').disabled"),
              true,
            );
            assert.equal(await cdp.evaluate("document.querySelector('#recover').disabled"), true);
            await a.value('#role', 'ACT-WH', 'change');
            await a.waitFor('#show-receive');
            await a.click('#show-receive');
            assert.equal(
              await cdp.evaluate(
                "document.querySelector('#receiving-panel form:last-of-type fieldset')?.disabled",
              ),
              true,
            );
            await a.click('#logout');
            await a.login();
            await a.customer(refs.customerA);
            await a.waitFor('#recover');
            assert.equal(await cdp.evaluate("document.querySelector('#recover').disabled"), false);
            await a.click('#recover');
            await a.idle();
            const recovered = (await a.last('/shipping/v1/commands')).input;
            assert.deepEqual(recovered, original);
            assert.equal(
              await cdp.evaluate("sessionStorage.getItem('navard-p4d-shipping-pending-v1')"),
              null,
            );
            const after = await f.stats();
            assert.equal(after.movements, before.movements);
            assert.equal(after.outcomes, before.outcomes);
            assert.equal(after.onHand, before.onHand);
          },
        );
        await check(
          'Held Shipping read across actual logout/login cookie rotation cannot restore stale private facts',
          async () => {
            await a.customer(refs.customerA);
            await cdp.evaluate("window.__p4dChecks.arm('/shipping/v1/order-context')");
            await a.clickElement(
              `[...document.querySelectorAll('#shipping-panel button')].find(e=>e.textContent.includes(${JSON.stringify(refs.lookup.orderId)}))`,
            );
            await until(
              () => cdp.evaluate('window.__p4dChecks.reached()'),
              'Read rotation gate not reached',
            );
            await a.click('#logout');
            await a.login();
            await cdp.evaluate('window.__p4dChecks.release(false)');
            await a.idle();
            assert.equal(
              await cdp.evaluate(
                `document.querySelector('#shipping-panel>section:nth-of-type(3)').innerText.includes(${JSON.stringify(refs.lookup.unitId)})`,
              ),
              false,
            );
          },
        );
        await check(
          'Persistence fault prevents command send; unreadable recovery material remains locked',
          async () => {
            await a.customer(refs.customerA);
            await a.order(refs.big.orderId);
            await a.select(refs.big.unitId);
            await a.prepare('DraftPackage');
            const before = (await a.log()).length;
            await cdp.evaluate("window.__p4dChecks.storageFault='drop'");
            await a.confirm('DraftPackage');
            assert.equal((await a.log()).length, before);
            assert.equal(await cdp.evaluate("document.querySelector('#recover').disabled"), true);
            await cdp.evaluate(
              "window.__p4dChecks.storageFault='';sessionStorage.setItem('navard-p4d-shipping-pending-v1','foreign unreadable ciphertext')",
            );
            await cdp.call('Page.reload');
            await a.waitFor('#role');
            await a.value('#role', 'ACT-SHIP', 'change');
            await a.waitFor('#show-shipping');
            await a.click('#show-shipping');
            await a.idle();
            assert.equal(await cdp.evaluate("document.querySelector('#recover').disabled"), true);
            assert.equal(await cdp.evaluate("document.querySelector('#discard').disabled"), true);
            // Controlled corrupt test storage has no associated server command. Cleanup is
            // test-environment preparation, never a product recovery/discard capability.
            await cdp.evaluate("sessionStorage.removeItem('navard-p4d-shipping-pending-v1')");
            await cdp.call('Page.reload');
            await a.waitFor('#role');
            await a.value('#role', 'ACT-SHIP', 'change');
            await a.click('#show-shipping');
            await a.idle();
          },
        );
        await check(
          'Live grant revocation and expired sessions clear Shipping facts without exposing keys',
          async () => {
            await a.customer(refs.customerA);
            await a.order(refs.lookup.orderId);
            await db.owner.query(
              "DELETE FROM identity.role_grant WHERE installation_id=$1 AND actor_role='ACT-SHIP' AND account_id IN(SELECT account_id FROM identity.account WHERE username='sales.p4d-only')",
              [f.ship.installationId],
            );
            await cdp.evaluate("window.dispatchEvent(new Event('focus'))");
            await until(
              () => cdp.evaluate("document.querySelector('#workspace').hidden"),
              'Revocation did not fence workspace',
            );
            assert.equal((await a.api('shipping/v1/orders/query', {}, refs.customerA)).status, 403);
            await db.owner.query(
              "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) SELECT installation_id,account_id,$1,'ACT-SHIP',$2 FROM identity.account WHERE username='sales.p4d-only' ON CONFLICT DO NOTHING",
              [f.ship.installationId, refs.customerA],
            );
            // Revocation removes workspace grants without ending authentication.
            // Start a fresh session through the still-available logout control.
            await a.click('#logout');
            await a.login();
            await a.customer(refs.customerA);
            await db.owner.query(
              "UPDATE identity.session SET created_at=clock_timestamp()-interval '32 minutes',last_seen_at=clock_timestamp()-interval '31 minutes' WHERE account_id IN(SELECT account_id FROM identity.account WHERE username='sales.p4d-only')",
            );
            await cdp.evaluate("window.dispatchEvent(new Event('focus'))");
            await until(
              () => cdp.evaluate("document.querySelector('#workspace').hidden"),
              'Expired session retained workspace',
            );
          },
        );
        await check(
          'Accepted Sales/Reservation/Warehouse navigation remains available; Production action is denied',
          async () => {
            await a.login('sales.first', 'ACT-SALES');
            await a.click('#show-sales');
            await a.waitFor('#sales-panel');
            await a.click('#show-reservation');
            await a.waitFor('#reservation-panel');
            await a.value('#role', 'ACT-WH', 'change');
            await a.click('#show-inventory');
            await a.waitFor('#inventory-panel');
            await a.click('#show-receive');
            await a.waitFor('#receiving-panel');
            assert.equal(
              (
                await a.api(
                  'production/v1/commands',
                  { command: 'CompleteProductionOperation' },
                  refs.customerA,
                )
              ).status >= 400,
              true,
            );
          },
        );
        assert.equal(consoleErrors.length, 0, 'Unhandled Chromium errors');
        report.complete = true;
        report.fixtureAfter = await f.stats();
      } catch (error) {
        runFailure = error;
        report.error = error.stack;
      } finally {
        const cleanupErrors = [];
        try {
          if (browser) await browser.close();
        } catch (error) {
          cleanupErrors.push(error);
        } finally {
          browser = undefined;
        }
        try {
          await f.close();
        } catch (error) {
          cleanupErrors.push(error);
        }
        if (cleanupErrors.length) {
          report.complete = false;
          report.cleanupErrors = cleanupErrors.map((error) => error.stack);
          runFailure ??= cleanupErrors[0];
        }
      }
      if (runFailure) throw runFailure;
    });
  } catch (error) {
    report.complete = false;
    report.error ??= error.stack;
    throw error;
  } finally {
    save();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await runChromium();
