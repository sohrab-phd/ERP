import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:net';
import { performance } from 'node:perf_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { withDatabase } from '../../apps/backend/dist/tests/support/database-fixture.js';
import { createP5aFixture } from '../../apps/backend/dist/tests/support/p5a-browser-fixture.js';
const output = resolve('artifacts/tests/p5a-implementation');
const hook = `(()=>{const original=fetch.bind(window),set=Storage.prototype.setItem;let hold,seq=0;window.__p5a={log:[],requests:[],inflight:0,storageFault:false,staleItem:undefined,arm(path){if(hold)throw Error('Already armed');let release;const promise=new Promise(r=>release=r);hold={path,promise,release,reached:false};},reached(){return!!hold?.reached;},release(loss=false){const h=hold;hold=undefined;h.release(loss);}};Storage.prototype.setItem=function(k,v){if(k==='navard-p5a-production-pending-v1'&&window.__p5a.storageFault)throw Error('Controlled encrypted-storage failure');return set.call(this,k,v);};window.fetch=async(input,init)=>{const path=typeof input==='string'?input:input.url,tracked=path.includes('/production/v1/');let done=false;const finish=()=>{if(tracked&&!done){done=true;window.__p5a.inflight--;}};if(tracked){init={...init,headers:new Headers(init?.headers)};init.headers.set('x-p5a-measurement','chrome-'+(++seq));window.__p5a.inflight++;}try{const response=await original(input,init);if(path.startsWith('/ui-api/')&&!path.includes('/identity/'))window.__p5a.requests.push({path,status:response.status,command:init?.body?JSON.parse(init.body).command:undefined});if(tracked){const row={path,status:response.status,input:init?.body?JSON.parse(init.body):null,value:null};window.__p5a.log.push(row);const json=response.json.bind(response);response.json=async()=>{try{const value=await json();if(window.__p5a.staleItem&&path.endsWith('/demand/detail')){value.data.items[0].id=window.__p5a.staleItem;window.__p5a.staleItem=undefined;}row.value=value;if(hold&&!hold.reached&&path.endsWith(hold.path)){const h=hold;h.reached=true;if(await h.promise)throw TypeError('Controlled response loss after backend outcome');}return value;}finally{finish();}};}return response;}catch(e){finish();throw e;}};})();`;
export async function p5aUntil(work, message, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await work()) return;
    await pause(35);
  }
  throw Error(message);
}

export async function openLegacySalesDraft(cdp, click) {
  await p5aUntil(
    () =>
      cdp.evaluate("Boolean(document.querySelector('#sales-new-order')?.getClientRects().length)"),
    'Expected the new Sales order entry action',
  );
  const selector = await cdp.evaluate(`(() => {
    const legacy = document.getElementById('sales-new-legacy-order');
    if (!legacy) return '#sales-new-order';
    const disclosure = legacy.closest('details');
    if (disclosure) disclosure.open = true;
    return '#sales-new-legacy-order';
  })()`);
  await click(selector);
}
class DevTools {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    socket.addEventListener('message', ({ data }) => {
      const r = JSON.parse(String(data));
      if (r.id) {
        const p = this.pending.get(r.id);
        if (!p) return;
        this.pending.delete(r.id);
        clearTimeout(p.timer);
        if (r.error) p.reject(Error(r.error.message));
        else p.resolve(r.result);
      } else for (const f of this.listeners.get(r.method) ?? []) f(r.params);
    });
    socket.addEventListener('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(Error('Chromium debugger closed'));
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
  on(event, fn) {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
  }
  call(method, params = {}) {
    if (this.closed) return Promise.reject(Error('Closed debugger'));
    const id = ++this.id;
    return new Promise((resolveCall, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error('DevTools deadline ' + method));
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
      throw Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
    return value.result.value;
  }
}
function assertP5aSandboxArguments(args) {
  assert.ok(Array.isArray(args) && args.every((arg) => typeof arg === 'string'));
  assert.ok(
    !args.some(
      (arg) =>
        /^--no-sandbox(?:=|$)/u.test(arg) ||
        /^--disable-.*sandbox(?:=|$)/u.test(arg) ||
        /^--(?:single-process|in-process-gpu|disable-web-security)(?:=|$)/u.test(arg),
    ),
    'Refuse sandbox/security-disabling Chromium flags',
  );
}
/** Attach only the separately Owner-started disposable P5a browser. No existing tab is used. */
async function attachP5aOwnerBrowser(origin, output) {
  const debugPort = 9400,
    base = 'http://127.0.0.1:9400';
  let response;
  try {
    response = await fetch(base + '/json/version', {
      signal: AbortSignal.timeout(1000),
      redirect: 'manual',
    });
  } catch {
    return undefined; // No dedicated Owner browser: retain the normal known-child launcher.
  }
  assert.ok(response.ok, 'Dedicated P5a debugger returned an invalid response');
  const version = await response.json();
  assert.match(
    version.Browser,
    /^(?:HeadlessChrome|Chrome|Edg|Microsoft Edge)\/\d/u,
    'Dedicated debugger is not Chrome/Edge',
  );
  const websocket = new URL(version.webSocketDebuggerUrl);
  assert.equal(websocket.protocol, 'ws:');
  assert.equal(websocket.hostname, '127.0.0.1');
  assert.equal(websocket.port, String(debugPort));
  assert.match(websocket.pathname, /^\/devtools\/browser\/[^/]+$/u);
  const control = await DevTools.connect(websocket.href);
  let target, connection;
  try {
    const { arguments: args } = await control.call('Browser.getBrowserCommandLine');
    assertP5aSandboxArguments(args);
    assert.ok(
      args.includes('--enable-automation'),
      'Owner test browser must expose its exact command line',
    );
    assert.ok(
      args.includes('--headless=new') || args.includes('--headless'),
      'Expected dedicated headless test browser',
    );
    for (const [flag, value] of [
      ['--remote-debugging-address', '127.0.0.1'],
      ['--remote-debugging-port', String(debugPort)],
    ]) {
      assert.ok(
        !args.includes(flag),
        'Bare debugger flags are outside the approved equals-form launch',
      );
      assert.equal(
        args.filter((arg) => arg.startsWith(flag + '=')).length,
        1,
        'Ambiguous debugger flag',
      );
      assert.ok(args.includes(flag + '=' + value), 'Refuse nonlocal or unrelated debugger');
    }
    assert.ok(
      !args.includes('--user-data-dir'),
      'Bare profile flag is outside the approved equals-form launch',
    );
    const profiles = args.filter((arg) => arg.startsWith('--user-data-dir='));
    assert.equal(profiles.length, 1, 'Expected one dedicated disposable profile');
    const profile = profiles[0].slice('--user-data-dir='.length);
    const expected = join(realpathSync(tmpdir()), 'navard-p5a-owner-chromium');
    assert.equal(
      realpathSync(expected).toLowerCase(),
      resolve(expected).toLowerCase(),
      'Dedicated profile must not redirect to another profile',
    );
    assert.equal(
      realpathSync(profile).toLowerCase(),
      realpathSync(expected).toLowerCase(),
      'Refuse personal or unrelated browser profile',
    );
    target = (await control.call('Target.createTarget', { url: 'about:blank' })).targetId;
    assert.ok(typeof target === 'string' && target.length > 0, 'Missing fresh test target');
    let page;
    await p5aUntil(
      async () => {
        const listing = await fetch(base + '/json/list', {
          signal: AbortSignal.timeout(1000),
          redirect: 'manual',
        });
        assert.ok(listing.ok, 'Dedicated target inventory unavailable');
        const pages = await listing.json();
        page = pages.find((p) => p.id === target && p.type === 'page');
        return !!page?.webSocketDebuggerUrl;
      },
      'Fresh P5a test target unavailable',
      5000,
    );
    const pageSocket = new URL(page.webSocketDebuggerUrl);
    assert.equal(pageSocket.protocol, 'ws:');
    assert.equal(pageSocket.hostname, '127.0.0.1');
    assert.equal(pageSocket.port, String(debugPort));
    assert.equal(
      pageSocket.pathname,
      '/devtools/page/' + target,
      'Refuse unrelated debugger target',
    );
    connection = await DevTools.connect(pageSocket.href);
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
      join(output, 'browser-process.log'),
      JSON.stringify({
        event: 'attached-owner-dedicated-browser',
        debugPort,
        profileVerified: true,
        sandboxDisableFlags: false,
        target,
        at: new Date().toISOString(),
      }) + '\n',
    );
    return {
      cdp: connection,
      version: version.Browser,
      debugPort,
      async close() {
        let confirmedClosed = false;
        try {
          const result = await control.call('Target.closeTarget', { targetId: target });
          assert.equal(result.success, true, 'Fresh P5a target close was not confirmed');
          confirmedClosed = true;
        } finally {
          connection.socket.close();
          control.socket.close();
          appendFileSync(
            join(output, 'browser-process.log'),
            JSON.stringify({
              event: confirmedClosed ? 'closed-exact-test-target' : 'test-target-close-unconfirmed',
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
    connection?.socket.close();
    control.socket.close();
    throw error;
  }
}
export async function startP5aBrowser(
  origin,
  logDirectory = output,
  { attachOwnerBrowser = true } = {},
) {
  const output = logDirectory;
  const attached = attachOwnerBrowser && (await attachP5aOwnerBrowser(origin, output));
  if (attached) return attached;
  const executable = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync);
  assert.ok(executable, 'Existing Chromium executable unavailable');
  const reserve = createServer();
  await new Promise((r) => reserve.listen(0, '127.0.0.1', r));
  const debugPort = reserve.address().port;
  await new Promise((r) => reserve.close(r));
  const profile = mkdtempSync(join(tmpdir(), 'navard-p5a-chromium-'));
  const args = [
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
  ];
  assert.ok(
    !args.some(
      (a) =>
        a === '--no-sandbox' ||
        /^--disable-.*sandbox/u.test(a) ||
        a === '--single-process' ||
        a === '--in-process-gpu',
    ),
  );
  const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let error,
    closed = false,
    cdp;
  const lifecycle = [{ event: 'spawned', pid: child.pid }];
  child.on('error', (e) => {
    error = e;
  });
  child.on('close', (code, signal) => {
    closed = true;
    lifecycle.push({ event: 'closed', code, signal });
  });
  child.stderr.on('data', (b) => appendFileSync(join(output, 'browser-process.log'), String(b)));
  async function close() {
    try {
      if (cdp && !cdp.closed) await cdp.call('Browser.close').catch(() => undefined);
      try {
        await p5aUntil(() => closed, 'Known browser did not exit', 10000);
      } catch {
        if (child.exitCode === null && child.signalCode === null) assert.ok(child.kill());
        await p5aUntil(() => closed, 'Known browser process remains', 10000);
      }
    } finally {
      cdp?.socket.close();
      if (closed) {
        const base = resolve(tmpdir()) + sep;
        assert.ok(profile.startsWith(base + 'navard-p5a-chromium-'));
        rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      }
      appendFileSync(
        join(output, 'browser-process.log'),
        lifecycle.map((r) => JSON.stringify(r)).join('\n') + '\n',
      );
    }
  }
  try {
    let version;
    await p5aUntil(
      async () => {
        if (error) throw error;
        try {
          version = await (
            await fetch('http://127.0.0.1:' + debugPort + '/json/version', {
              signal: AbortSignal.timeout(1000),
            })
          ).json();
          return !!version.webSocketDebuggerUrl;
        } catch {
          return false;
        }
      },
      'Chromium debugger unavailable',
      30000,
    );
    const tabs = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
    cdp = await DevTools.connect(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
    for (const method of ['Runtime.enable', 'Page.enable', 'Network.enable'])
      await cdp.call(method);
    await cdp.call('Page.addScriptToEvaluateOnNewDocument', { source: hook });
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1050,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.call('Page.navigate', { url: origin + '/' });
    return { cdp, version: version.Browser, debugPort, close };
  } catch (e) {
    await close();
    throw e;
  }
}
export function p5aActions(cdp) {
  const visible = (selector) =>
    cdp.evaluate(`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`);
  const wait = (selector) =>
    p5aUntil(() => visible(selector), 'Expected visible ' + selector, 20000);
  async function click(selector) {
    await p5aUntil(
      () =>
        cdp.evaluate(
          `(()=>{const e=document.querySelector(${JSON.stringify(selector)});return!!e&&!!e.getClientRects().length&&!e.matches(':disabled');})()`,
        ),
      'Expected enabled ' + selector,
      20000,
    );
    const p = await cdp.evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.call('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 });
  }
  const value = (selector, v, event = 'input') =>
    cdp.evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw Error('Missing enabled field');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));})()`,
    );
  async function idle() {
    await p5aUntil(
      () =>
        cdp.evaluate(
          "window.__p5a.inflight===0&&document.querySelector('#production-panel')?.getAttribute('aria-busy')!=='true'",
        ),
      'Planning did not settle',
      20000,
    );
    await pause(60);
  }
  const action = (name, id) => click(`[data-action="p5a-${name}"]${id ? `[data-id="${id}"]` : ''}`);
  const showsAction = (name, id) =>
    visible(`[data-action="p5a-${name}"]${id ? `[data-id="${id}"]` : ''}`);
  async function login(username = 'sales.plan') {
    await wait('#username');
    await value('#username', username);
    await value('#password', 'synthetic sales individual password');
    await click('#login-form button');
    await wait('#role');
    await value('#role', 'ACT-PLAN', 'change');
    await wait('#show-production');
    await click('#show-production');
    await idle();
  }
  async function customer(id) {
    for (
      let step = 0;
      step < 2 && !(await showsAction('select-customer', id)) && (await showsAction('workbench'));
      step++
    ) {
      await action('workbench');
      await idle();
    }
    await action('select-customer', id);
    await idle();
  }
  async function demand(id) {
    if (!(await showsAction('select-demand', id))) {
      if (await visible('.planning-steps')) {
        await action('workbench');
        await idle();
      }
      if (await showsAction('tab-demands')) {
        await action('tab-demands');
        await idle();
      }
    }
    await action('select-demand', id);
    await idle();
  }
  async function order(id) {
    const search = async () => {
      await value('#production-production-order-id', id);
      await click('[data-action="production-production-order-id-search"]');
      await idle();
    };
    if (await visible('.planning-steps')) {
      await action('workbench');
      await idle();
    }
    if (await showsAction('tab-planning')) {
      for (const tab of ['tab-planning', 'tab-released', 'tab-execution']) {
        await action(tab);
        await idle();
        await search();
        if (await showsAction('select-order', id)) break;
      }
    } else await search();
    await action('select-order', id);
    await idle();
  }
  async function confirm() {
    await wait('[data-action=p5a-confirm]');
    if (await visible('#p5a-confirm-ack')) await click('#p5a-confirm-ack');
    await action('confirm');
    await idle();
  }
  async function commit(name, id) {
    await action(name, id);
    await idle();
    if (await visible('[data-action=p5a-confirm]')) await confirm();
  }
  const log = () => cdp.evaluate('window.__p5a.log');
  async function prepareMaterial(unitId, kg) {
    const guided = await visible('.planning-steps');
    if (!guided) await commit('release-order');
    if (
      !(await visible('#production-material-unit-id')) &&
      !(await visible('#p5a-proposed-materials'))
    ) {
      if (await visible('[data-action=p5a-stage-material]')) await action('stage-material');
      else await action('materials');
    }
    if (await visible('#p5a-proposed-materials')) {
      const correctPreselection = await cdp.evaluate(`(() => {
        const unitId = ${JSON.stringify(unitId)};
        const nominated = [...document.querySelectorAll('#p5a-proposed-materials article')]
          .find((row) => row.textContent.includes(unitId));
        const code = nominated?.querySelector('strong')?.textContent;
        const editor = document.getElementById('p5a-allocation-editor');
        return !!nominated && !!editor && (editor.textContent.includes(unitId) ||
          !!code && [...editor.querySelectorAll('bdi')].some((value) => value.textContent === code));
      })()`);
      if (await showsAction('use-proposal', unitId)) await action('use-proposal', unitId);
      else if (!(correctPreselection && (await visible('#p5a-allocation-kg')))) {
        await action('open-inventory');
        await action('select-material', unitId);
      }
    } else await action('select-material', unitId);
    await wait('#p5a-allocation-kg');
    await value('#p5a-allocation-kg', kg);
    await commit('plan-allocation');
    const allocation = (await log()).findLast(({ input }) =>
      ['PlanMaterialAllocation', 'AllocateProductionMaterial'].includes(input?.command),
    ).input;
    if (guided) {
      await commit('release-order');
    } else await commit('assign', allocation.target.id);
    await commit('issue', allocation.target.id);
  }
  const api = (route, input, customerId) =>
    cdp.evaluate(
      `(async()=>{const self=await(await fetch('/ui-api/identity/session',{headers:{'x-erp-browser':'1'}})).json();const r=await fetch(${JSON.stringify('/ui-api/production/v1/' + route)},{method:'POST',headers:{'x-erp-browser':'1','x-erp-csrf':self.browser.csrf,'content-type':'application/json',...${JSON.stringify(customerId ? { 'x-customer-id': customerId } : {})}},body:${JSON.stringify(JSON.stringify(input))}});return{status:r.status,body:await r.json()};})()`,
    );
  return {
    visible,
    wait,
    click,
    value,
    idle,
    action,
    commit,
    login,
    customer,
    demand,
    order,
    confirm,
    prepareMaterial,
    log,
    api,
  };
}
async function run() {
  assert.equal(process.platform, 'win32');
  assert.equal(process.versions.node, '24.21.0');
  mkdirSync(output, { recursive: true });
  const path = join(output, 'chromium.json'),
    old = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
  const report = {
    complete: false,
    actualChromium: true,
    realPostgresql: true,
    startedUtc: new Date().toISOString(),
    results: [],
    focusDiagnostics: [],
    routeDiagnostics: [],
    sourceSnapshot: [
      'apps/backend/dist/src/operator/app.js',
      'apps/backend/dist/src/operator/production.js',
      'apps/backend/dist/src/operator/production-intent.js',
      'apps/backend/dist/src/operator/index.html',
      'apps/backend/dist/src/operator/styles.css',
      'tools/test/p5a-chromium.mjs',
    ].map((path) => ({
      path,
      sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
    })),
    screenshots: [],
    previousRuns: old
      ? [
          ...(old.previousRuns ?? []),
          Object.fromEntries(Object.entries(old).filter(([k]) => k !== 'previousRuns')),
        ]
      : [],
  };
  report.sourceSnapshotSha256 = createHash('sha256')
    .update(JSON.stringify(report.sourceSnapshot))
    .digest('hex');
  const save = () => writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
  save();
  async function check(name, work) {
    const start = performance.now();
    try {
      await work();
      report.results.push({ name, pass: true, ms: performance.now() - start });
      console.log('PASS ' + name);
    } catch (e) {
      report.results.push({ name, pass: false, error: e.message, ms: performance.now() - start });
      throw e;
    } finally {
      save();
    }
  }
  try {
    await withDatabase(async (db) => {
      const f = await createP5aFixture(db);
      let browser;
      try {
        browser = await startP5aBrowser(f.h.origin);
        report.chromium = browser.version;
        const cdp = browser.cdp,
          a = p5aActions(cdp),
          refs = f.refs;
        async function captureFocus(stage) {
          const state = await cdp.evaluate(`(()=>{
            const trace=window.__p5aFocusTrace;
            const controls=Array.from(document.querySelectorAll('button,input,select,textarea,a[href],[tabindex]'))
              .filter(e=>e.getClientRects().length&&!e.matches(':disabled')&&e.tabIndex>=0);
            return {at:performance.now(),documentHasFocus:document.hasFocus(),visibility:document.visibilityState,
              active:trace.describe(document.activeElement),inflight:window.__p5a.inflight,
              planningBusy:document.querySelector('#production-panel')?.getAttribute('aria-busy'),
              focusableCount:controls.length,activeIndex:controls.indexOf(document.activeElement),
              focusables:controls.slice(0,80).map(trace.describe),events:trace.events,droppedEvents:trace.dropped};
          })()`);
          report.focusDiagnostics.push({ stage, ...state });
          save();
        }
        async function containsButton(container, text) {
          await p5aUntil(
            () =>
              cdp.evaluate(
                `Array.from(document.querySelectorAll(${JSON.stringify(container + ' button')})).some(e=>e.textContent.includes(${JSON.stringify(text)})&&e.getClientRects().length)`,
              ),
            'Expected scoped button ' + text,
          );
          await cdp.evaluate(
            `(()=>{for(const e of document.querySelectorAll('[data-p5a-target]'))delete e.dataset.p5aTarget;const e=Array.from(document.querySelectorAll(${JSON.stringify(container + ' button')})).find(e=>e.textContent.includes(${JSON.stringify(text)})&&e.getClientRects().length);e.dataset.p5aTarget='current';})()`,
          );
          await a.click('[data-p5a-target="current"]');
          await a.idle();
        }
        async function logout() {
          await a.click('#logout');
          await a.wait('#username');
        }
        async function role(value, panel) {
          await a.value('#role', value, 'change');
          await a.wait(panel);
          await a.idle();
        }
        const errors = [];
        cdp.on('Runtime.exceptionThrown', (e) =>
          errors.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text),
        );
        await check(
          'PLAN-only exact-customer bootstrap and denial without Sales/WH/OP',
          async () => {
            await a.login();
            await a.customer(refs.customerA);
            const flags = await cdp.evaluate(
              "(async()=>{const s=await(await fetch('/ui-api/identity/session',{headers:{'x-erp-browser':'1'}})).json();return{planning:s.browser.hasCustomerPlanning,sales:s.browser.hasCustomerSales,shipping:s.browser.hasCustomerShipping,key:typeof s.browser.recoveryKey==='string',grants:s.grants.length};})()",
            );
            assert.deepEqual(flags, {
              planning: true,
              sales: false,
              shipping: false,
              key: true,
              grants: 0,
            });
            assert.equal((await a.api('orders/query', {}, refs.customerB)).status, 403);
          },
        );
        let orderId;
        await check(
          'explicit draft, two-step route, immutable release and authoritative readback',
          async () => {
            await a.demand(refs.main.orderId);
            await a.action('draft', refs.main.itemId);
            await a.confirm();
            const drafted = (await a.log())
              .filter((r) => r.input?.command === 'DraftProductionOrder')
              .at(-1);
            assert.equal(drafted.status, 200);
            orderId = drafted.input.target.id;
            await a.value('#p5a-route-station', 'PUNCH', 'change');
            await a.action('add-route');
            await a.value('#p5a-route-station', 'PLASMA', 'change');
            await a.action('add-route');
            await a.action('save-route');
            await a.confirm();
            const firstRoute = (
              await a.api('orders/detail', { productionOrderId: orderId }, refs.customerA)
            ).body.data.order;
            await a.value('#p5a-route-station', 'PUNCH', 'change');
            await a.action('add-route');
            await a.action('save-route');
            await a.confirm();
            const revised = (
              await a.api('orders/detail', { productionOrderId: orderId }, refs.customerA)
            ).body.data.order;
            assert.equal(revised.routeVersion, firstRoute.routeVersion + 1);
            assert.equal(revised.route.length, 3);
            assert.ok(revised.route.every((r) => !firstRoute.route.some((old) => old.id === r.id)));
            await a.action('release-order');
            await p5aUntil(
              () =>
                cdp.evaluate(
                  "Array.from(document.querySelectorAll('#production-panel h3')).some(e => e.getClientRects().length > 0 && e.textContent === 'تأیید مستقل: آزادسازی سفارش تولید')",
                ),
              'Expected visible release confirmation',
              20000,
            );
            assert.match(
              await cdp.evaluate("document.querySelector('#production-panel').textContent"),
              /مسیر جاری سرور/u,
            );
            await a.confirm();
            const detail = await a.api(
              'orders/detail',
              { productionOrderId: orderId },
              refs.customerA,
            );
            assert.equal(detail.body.data.order.state, 'RELEASED');
            assert.equal(detail.body.data.order.route.length, 3);
            assert.equal(await a.visible('#p5a-route-editor'), false);
          },
        );
        let allocationId;
        await check(
          'exact material selection, independent plan/assign/whole-Unit issue and unchanged Ledger',
          async () => {
            await a.action('materials');
            await a.action('select-material', refs.source.unitId);
            await a.value('#p5a-allocation-kg', '70');
            await a.action('plan-allocation');
            await a.confirm();
            allocationId = (await a.log())
              .filter((r) => r.input?.command === 'PlanMaterialAllocation')
              .at(-1).input.target.id;
            await a.action('assign', allocationId);
            await a.confirm();
            const before = await f.stats();
            await a.action('issue', allocationId);
            assert.match(
              await cdp.evaluate("document.querySelector('#production-panel').textContent"),
              /کل واحد/u,
            );
            await a.confirm();
            assert.equal((await f.stats()).ledger, before.ledger);
            const detail = await a.api(
              'orders/detail',
              { productionOrderId: orderId },
              refs.customerA,
            );
            assert.ok(
              detail.body.data.allocations.items.some(
                (r) => r.id === allocationId && r.state === 'ISSUED',
              ),
            );
            assert.equal(
              await a.visible(`[data-action="p5a-release-allocation"][data-id="${allocationId}"]`),
              false,
            );
          },
        );
        await check(
          'managerial adjacent referral has actor/time readback and no operation completion',
          async () => {
            await a.action('referral');
            await a.confirm();
            const detail = await a.api(
              'orders/detail',
              { productionOrderId: orderId },
              refs.customerA,
            );
            assert.equal(detail.body.data.referrals.length, 1);
            assert.ok(detail.body.data.operations.every((r) => r.state === 'PLANNED'));
          },
        );
        await check(
          'unissued allocation release remains separate from irreversible issue',
          async () => {
            await a.action('materials');
            await a.action('select-material', refs.lookup.source);
            await a.value('#p5a-allocation-kg', '1');
            await a.action('plan-allocation');
            await a.confirm();
            const id = (await a.log())
              .filter((r) => r.input?.command === 'PlanMaterialAllocation')
              .at(-1).input.target.id;
            await cdp.evaluate(`(()=>{
              const trace=window.__p5aFocusTrace={events:[],dropped:0};
              trace.describe=e=>e?{tag:e.tagName,id:e.id,action:e.getAttribute('data-action'),
                connected:e.isConnected,visible:!!e.getClientRects().length,disabled:e.matches(':disabled'),
                tabIndex:e.tabIndex}:null;
              const record=(type,target)=>{
                if(trace.events.length>=128){trace.dropped++;return;}
                trace.events.push({at:performance.now(),type,target:trace.describe(target),
                  active:trace.describe(document.activeElement),documentHasFocus:document.hasFocus(),
                  inflight:window.__p5a.inflight,
                  planningBusy:document.querySelector('#production-panel')?.getAttribute('aria-busy')});
              };
              const listener=e=>record(e.type,e.target);
              for(const type of ['focusin','focusout'])document.addEventListener(type,listener,true);
              const observer=new MutationObserver(()=>record('planning-dom-change',document.activeElement));
              observer.observe(document.querySelector('#production-panel'),{subtree:true,childList:true,
                attributes:true,attributeFilter:['hidden','disabled','aria-busy']});
              trace.stop=()=>{observer.disconnect();for(const type of ['focusin','focusout'])document.removeEventListener(type,listener,true);};
            })()`);
            await captureFocus('before-release-review');
            await a.action('release-allocation', id);
            await captureFocus('before-release-confirm');
            await a.confirm();
            await captureFocus('after-release-ui-idle');
            const detail = await a.api(
              'orders/detail',
              { productionOrderId: orderId },
              refs.customerA,
            );
            assert.equal(
              detail.body.data.allocations.items.find((r) => r.id === id).state,
              'RELEASED',
            );
            await captureFocus('after-release-canonical-readback');
          },
        );
        await check('RTL, keyboard focus and desktop/mobile/200/400 reflow', async () => {
          assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
          await captureFocus('before-tab');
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
          await captureFocus('after-tab');
          await cdp.evaluate('window.__p5aFocusTrace.stop()');
          assert.ok(await cdp.evaluate('document.activeElement!==document.body'));
          for (const [name, width, height] of [
            ['rtl-desktop.png', 1440, 1050],
            ['rtl-mobile.png', 375, 900],
            ['rtl-zoom-200.png', 720, 1050],
            ['rtl-zoom-400.png', 360, 1050],
          ]) {
            await cdp.call('Emulation.setDeviceMetricsOverride', {
              width,
              height,
              deviceScaleFactor: 1,
              mobile: false,
            });
            await pause(100);
            assert.ok(await cdp.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
            const shot = await cdp.call('Page.captureScreenshot', {
              format: 'png',
              captureBeyondViewport: false,
            });
            const target = join(output, name);
            const bytes = Buffer.from(shot.data, 'base64'),
              previous = existsSync(target) ? readFileSync(target) : undefined;
            report.screenshots.push({
              name,
              sha256: createHash('sha256').update(bytes).digest('hex'),
              sourceSnapshotSha256: report.sourceSnapshotSha256,
              ...(previous
                ? {
                    previous: {
                      sha256: createHash('sha256').update(previous).digest('hex'),
                      base64: previous.toString('base64'),
                    },
                  }
                : {}),
            });
            writeFileSync(target, bytes);
          }
          await cdp.call('Emulation.setDeviceMetricsOverride', {
            width: 1440,
            height: 1050,
            deviceScaleFactor: 1,
            mobile: false,
          });
          const observation = await cdp.evaluate(`(()=>{
            const label='زمان مشاهده: ';
            const e=Array.from(document.querySelectorAll('#production-panel p')).find(p=>p.textContent.startsWith(label));
            if(!e)throw Error('Observation timestamp evidence target missing');
            const r=e.getBoundingClientRect();
            return {logicalText:e.textContent,logicalTimestamp:e.textContent.slice(label.length),
              direction:getComputedStyle(e).direction,
              isolates:Array.from(e.querySelectorAll('bdi')).map(b=>({text:b.textContent,dir:b.dir})),
              clip:{x:0,y:Math.max(0,Math.floor(r.top+scrollY)-24),width:innerWidth,height:Math.ceil(r.height)+48,scale:1}};
          })()`);
          const observationShot = await cdp.call('Page.captureScreenshot', {
              format: 'png',
              captureBeyondViewport: true,
              clip: observation.clip,
            }),
            observationBytes = Buffer.from(observationShot.data, 'base64'),
            observationName = 'rtl-observation-timestamp.png';
          writeFileSync(join(output, observationName), observationBytes);
          report.observationTimestampCapture = {
            ...observation,
            recordedServerValue: (await a.log())
              .map((r) => r.value?.observation?.snapshotAt)
              .find((value) => value === observation.logicalTimestamp),
            screenshot: {
              name: observationName,
              sha256: createHash('sha256').update(observationBytes).digest('hex'),
              sourceSnapshotSha256: report.sourceSnapshotSha256,
            },
          };
          save();
        });
        await check(
          'lost accepted reply retains encrypted exact intent and same-key relogin recovery',
          async () => {
            await a.order(refs.recovery.orderId);
            await cdp.evaluate("window.__p5a.arm('/commands')");
            await a.action('release-order');
            await a.click('#p5a-confirm-ack');
            await a.action('confirm');
            await p5aUntil(
              () => cdp.evaluate('window.__p5a.reached()'),
              'Accepted response gate not reached',
            );
            const stored = await cdp.evaluate(
              "sessionStorage.getItem('navard-p5a-production-pending-v1')",
            );
            assert.ok(stored && !stored.includes('ReleaseProductionOrder'));
            const original = (await a.log())
              .filter((r) => r.input?.command === 'ReleaseProductionOrder')
              .at(-1).input;
            await cdp.evaluate('window.__p5a.release(true)');
            await a.idle();
            assert.ok(
              await cdp.evaluate("!!sessionStorage.getItem('navard-p5a-production-pending-v1')"),
            );
            await cdp.call('Page.reload');
            await a.wait('#logout');
            await a.click('#logout');
            await a.login();
            await a.customer(refs.customerA);
            await a.click('#recover');
            await a.idle();
            assert.equal(
              await cdp.evaluate("sessionStorage.getItem('navard-p5a-production-pending-v1')"),
              null,
            );
            const replay = (await a.log())
              .filter((r) => r.input?.command === 'ReleaseProductionOrder')
              .at(-1);
            assert.equal(replay.value.replayed, true);
            assert.deepEqual(replay.input, original);
          },
        );
        await check(
          'synthetic stale client item selection is encrypted exactly then rejected by current immutable MAKE demand',
          async () => {
            const staleItem = randomUUID();
            await cdp.evaluate(`window.__p5a.staleItem=${JSON.stringify(staleItem)}`);
            await a.demand(refs.main.orderId);
            const before = (await a.log()).filter(
                (r) => r.input?.command === 'DraftProductionOrder',
              ).length,
              stats = await f.stats();
            await cdp.evaluate("window.__p5a.arm('/commands')");
            await a.action('draft', staleItem);
            await a.click('#p5a-confirm-ack');
            await a.action('confirm');
            await p5aUntil(
              () => cdp.evaluate('window.__p5a.reached()'),
              'Stale selector command did not reach actual owner',
            );
            const calls = (await a.log()).filter(
              (r) => r.input?.command === 'DraftProductionOrder',
            );
            const exactStored = await cdp.evaluate(
              "(async()=>{const self=await(await fetch('/ui-api/identity/session',{headers:{'x-erp-browser':'1'}})).json();const m=await import('/operator/production-intent.js');return(await m.openProductionIntent(sessionStorage.getItem('navard-p5a-production-pending-v1'),self.browser.recoveryKey)).body;})()",
            );
            assert.deepEqual(JSON.parse(exactStored), calls.at(-1).input);
            assert.equal(calls.at(-1).input.payload.itemId, staleItem);
            await cdp.evaluate('window.__p5a.release(false)');
            await a.idle();
            const after = (await a.log()).filter(
              (r) => r.input?.command === 'DraftProductionOrder',
            );
            assert.equal(after.length, before + 1);
            assert.equal(after.at(-1).status, 422);
            assert.match(
              await cdp.evaluate("document.querySelector('#p5a-status').textContent"),
              /رد شد/u,
            );
            assert.equal((await f.stats()).orders, stats.orders);
            assert.equal(
              await cdp.evaluate("sessionStorage.getItem('navard-p5a-production-pending-v1')"),
              null,
            );
          },
        );
        await check(
          'real competing physical issue rejects the stale confirmed issue and explains absent material',
          async () => {
            await a.order(refs.race.orderId);
            await a.action('issue', refs.race.allocationId);
            await f.winIssueRace();
            const before = (await a.log()).filter(
              (r) => r.input?.command === 'IssueAllocatedMaterial',
            ).length;
            await a.confirm();
            const calls = (await a.log()).filter(
              (r) => r.input?.command === 'IssueAllocatedMaterial',
            );
            assert.equal(calls.length, before + 1);
            assert.equal(calls.at(-1).status, 422);
            const authoritative = await a.api(
              'orders/detail',
              { productionOrderId: refs.race.orderId },
              refs.customerA,
            );
            assert.equal(
              authoritative.body.data.allocations.items.find((r) => r.id === refs.race.allocationId)
                .state,
              'ASSIGNED',
            );
            await a.action('materials');
            await a.wait('#production-material-unit-id');
            await a.value('#production-material-unit-id', refs.race.source);
            await a.click('[data-action="production-material-unit-id-search"]');
            await a.idle();
            const material = (await a.log())
              .filter((r) => r.path.endsWith('/materials/query'))
              .at(-1);
            assert.equal(material.value.data.items.length, 0);
            assert.match(
              await cdp.evaluate("document.querySelector('#production-panel').textContent"),
              /ماده مجاز و بدون رزرو پیدا نشد/u,
            );
            await a.value('#production-material-unit-id', randomUUID());
            await a.click('[data-action="production-material-unit-id-search"]');
            await a.idle();
            assert.equal(
              (await a.log()).filter((r) => r.path.endsWith('/materials/query')).at(-1).value.data
                .items.length,
              0,
            );
          },
        );
        await check(
          'encrypted storage failure before send blocks new commands and does not publish a dispatchable intent',
          async () => {
            await a.order(refs.storage.orderId);
            await cdp.evaluate('window.__p5a.storageFault=true');
            await a.action('release-order');
            const count = (await a.log()).filter((r) => r.path.endsWith('/commands')).length;
            await a.confirm();
            assert.equal((await a.log()).filter((r) => r.path.endsWith('/commands')).length, count);
            assert.equal(
              await cdp.evaluate("sessionStorage.getItem('navard-p5a-production-pending-v1')"),
              null,
            );
            assert.equal(await cdp.evaluate("document.querySelector('#recover').disabled"), true);
            assert.equal(
              await cdp.evaluate(
                "document.querySelector('[data-action=p5a-release-order]').disabled",
              ),
              true,
            );
            assert.match(
              await cdp.evaluate("document.querySelector('#message').textContent"),
              /ذخیره/u,
            );
            await cdp.evaluate('window.__p5a.storageFault=false');
            await logout();
            await a.login();
            await a.customer(refs.customerA);
          },
        );
        await check(
          'idle-expired authority clears private planning views and requires personal relogin',
          async () => {
            await a.order(refs.lookup.orderId);
            await f.control('expire');
            await a.action('refresh-order');
            await a.wait('#username');
            assert.equal(
              await cdp.evaluate("document.querySelector('#production-panel').textContent"),
              '',
            );
            await a.login();
            await a.customer(refs.customerA);
          },
        );
        await check(
          'grant change fences an already-held private read and never resurrects its data',
          async () => {
            await a.order(refs.lookup.orderId);
            await cdp.evaluate("window.__p5a.arm('/orders/detail')");
            await a.action('refresh-order');
            await p5aUntil(
              () => cdp.evaluate('window.__p5a.reached()'),
              'Held private read did not reach actual result',
            );
            await f.control('revoke');
            await cdp.evaluate("window.dispatchEvent(new Event('focus'))");
            await p5aUntil(
              () => cdp.evaluate("document.querySelector('#production-panel').textContent===''"),
              'Revocation did not clear private view',
            );
            await cdp.evaluate('window.__p5a.release(false)');
            await a.idle();
            assert.equal(
              await cdp.evaluate("document.querySelector('#production-panel').textContent"),
              '',
            );
            await f.control('restore');
            await logout();
            await a.login();
            await a.customer(refs.customerA);
          },
        );
        await check(
          'keyboard route movement, linked local field errors and reduced-motion remain usable',
          async () => {
            await a.order(refs.storage.orderId);
            await cdp.call('Emulation.setEmulatedMedia', {
              features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
            });
            assert.equal(
              await cdp.evaluate("matchMedia('(prefers-reduced-motion:reduce)').matches"),
              true,
            );
            await cdp.evaluate(`(()=>{
              const trace=window.__p5aRouteTrace={events:[],dropped:0};
              trace.describe=e=>e?{tag:e.tagName,id:e.id,action:e.getAttribute('data-action'),
                disabled:e.matches(':disabled'),connected:e.isConnected,visible:!!e.getClientRects().length}:null;
              trace.snapshot=()=>({at:performance.now(),documentHasFocus:document.hasFocus(),
                readyState:document.readyState,inflight:window.__p5a.inflight,
                planningBusy:document.querySelector('#production-panel')?.getAttribute('aria-busy'),
                selectedStation:document.querySelector('#p5a-route-station')?.value,
                active:trace.describe(document.activeElement),
                route:Array.from(document.querySelectorAll('#p5a-route-editor li')).map(e=>({
                  station:e.firstChild?.textContent,up:trace.describe(e.querySelector('[data-action=p5a-route-up]'))}))});
              const listener=e=>{if(trace.events.length>=64){trace.dropped++;return;}
                trace.events.push({type:e.type,key:e.key,code:e.code,keyCode:e.keyCode,charCode:e.charCode,isTrusted:e.isTrusted,
                  defaultPrevented:e.defaultPrevented,target:trace.describe(e.target),...trace.snapshot()});};
              for(const type of ['keydown','keypress','keyup','click','focusin','focusout'])document.addEventListener(type,listener);
              trace.stop=()=>{for(const type of ['keydown','keypress','keyup','click','focusin','focusout'])document.removeEventListener(type,listener);};
            })()`);
            const captureRoute = async (stage) => {
              const state = await cdp.evaluate(
                '(()=>{const t=window.__p5aRouteTrace;return {...t.snapshot(),events:t.events,droppedEvents:t.dropped};})()',
              );
              report.routeDiagnostics.push({ stage, ...state });
              save();
            };
            await captureRoute('before-route-add');
            await a.value('#p5a-route-station', 'PLASMA', 'change');
            await a.action('add-route');
            await captureRoute('after-route-add');
            await cdp.evaluate(
              "Array.from(document.querySelectorAll('[data-action=p5a-route-up]')).at(-1).focus()",
            );
            await captureRoute('after-existing-route-focus');
            for (const type of ['keyDown', 'keyUp'])
              await cdp.call('Input.dispatchKeyEvent', {
                type,
                key: 'Enter',
                code: 'Enter',
                windowsVirtualKeyCode: 13,
                ...(type === 'keyDown' ? { text: '\r', unmodifiedText: '\r' } : {}),
              });
            await captureRoute('after-existing-enter-dispatch');
            try {
              await p5aUntil(
                () =>
                  cdp.evaluate(
                    "document.querySelectorAll('#p5a-route-editor li')[1]?.textContent.includes('پلاسما')",
                  ),
                'Keyboard route movement not reflected',
              );
            } finally {
              await captureRoute('after-route-movement-check');
              await cdp.evaluate('window.__p5aRouteTrace.stop()');
            }
            const calls = (await a.log()).length;
            await a.value('#production-production-order-id', 'not-a-uuid');
            await a.click('[data-action="production-production-order-id-search"]');
            assert.equal((await a.log()).length, calls);
            assert.equal(
              await cdp.evaluate(
                "document.querySelector('#production-production-order-id').getAttribute('aria-invalid')",
              ),
              'true',
            );
            assert.equal(await cdp.evaluate('document.activeElement.id'), 'p5a-status');
            assert.match(
              await cdp.evaluate("document.querySelector('#p5a-status a').textContent"),
              /UUID/u,
            );
            await cdp.call('Emulation.setEmulatedMedia', { features: [] });
          },
        );
        await check(
          'P4a–P4d native navigation remains available while Planning pending recovery blocks sibling writes in this tab',
          async () => {
            await logout();
            await a.login('sales.p5a-multi');
            await a.customer(refs.customerA);
            await a.order(refs.interlock.orderId);
            await cdp.evaluate("window.__p5a.arm('/commands')");
            await a.action('release-order');
            await a.click('#p5a-confirm-ack');
            await a.action('confirm');
            await p5aUntil(
              () => cdp.evaluate('window.__p5a.reached()'),
              'Pending interlock command did not reach backend',
            );
            const original = (await a.log())
              .filter((r) => r.input?.command === 'ReleaseProductionOrder')
              .at(-1).input;
            await cdp.evaluate('window.__p5a.release(true)');
            await a.idle();
            const pending = await cdp.evaluate(
              "sessionStorage.getItem('navard-p5a-production-pending-v1')",
            );
            assert.ok(pending);
            await role('ACT-WH', '#lookup-panel');
            await a.click('#show-inventory');
            await a.wait('#inventory-result');
            await p5aUntil(
              () =>
                cdp.evaluate(
                  "document.querySelector('#inventory-panel').getAttribute('aria-busy')==='false'",
                ),
              'P4a actual Inventory read did not settle',
            );
            assert.equal(
              await cdp.evaluate("document.querySelector('#order-fields').disabled"),
              true,
            );
            await role('ACT-SALES', '#sales-panel');
            await a.wait('#sales-panel .sales-customers li button');
            await a.click('#sales-panel .sales-customers li button');
            await a.wait('#sales-new-order');
            assert.equal(
              await cdp.evaluate("document.querySelector('#sales-new-order').disabled"),
              true,
            );
            await a.click('#show-reservation');
            await a.wait('#reservation-panel .sales-customers li button');
            await a.click('#reservation-panel .sales-customers li button');
            await p5aUntil(
              () =>
                cdp.evaluate(
                  "document.querySelector('#reservation-panel').textContent.includes('رزرو')",
                ),
              'P4c native Reservation list missing',
            );
            await role('ACT-SHIP', '#shipping-panel');
            await containsButton('#shipping-panel', refs.customerA);
            await containsButton('#shipping-panel', refs.stock.orderId);
            await p5aUntil(
              () =>
                cdp.evaluate("!!document.querySelector('#shipping-panel input[type=checkbox]')"),
              'P4d actual reservation context missing',
            );
            assert.equal(
              await cdp.evaluate(
                "document.querySelector('#shipping-panel input[type=checkbox]').disabled",
              ),
              true,
            );
            assert.equal(
              await cdp.evaluate("sessionStorage.getItem('navard-p5a-production-pending-v1')"),
              pending,
            );
            const writes = await cdp.evaluate(
              "window.__p5a.requests.filter(r=>r.command&& !r.path.includes('/production/')).length",
            );
            assert.equal(writes, 0);
            await role('ACT-PLAN', '#production-panel');
            await a.customer(refs.customerA);
            await a.click('#recover');
            await a.idle();
            const replay = (await a.log())
              .filter((r) => r.input?.command === 'ReleaseProductionOrder')
              .at(-1);
            assert.deepEqual(replay.input, original);
            assert.equal(replay.value.replayed, true);
            await role('ACT-SALES', '#sales-panel');
            await a.wait('#sales-panel .sales-customers li button');
            await a.click('#sales-panel .sales-customers li button');
            await a.wait('#sales-new-order');
            assert.equal(
              await cdp.evaluate("document.querySelector('#sales-new-order').disabled"),
              false,
            );
            await role('ACT-SHIP', '#shipping-panel');
            await containsButton('#shipping-panel', refs.customerA);
            await containsButton('#shipping-panel', refs.stock.orderId);
            await p5aUntil(
              () =>
                cdp.evaluate(
                  "!!document.querySelector('#shipping-panel input[type=checkbox]')&&!document.querySelector('#shipping-panel input[type=checkbox]').disabled",
                ),
              'P4d selection did not reenable after same-key recovery',
            );
          },
        );
        await check(
          'another actual tab logging out fences the current private workspace',
          async () => {
            await role('ACT-PLAN', '#production-panel');
            await a.customer(refs.customerA);
            await a.order(refs.lookup.orderId);
            const created = await cdp.call('Target.createTarget', { url: f.h.origin + '/' });
            let second;
            try {
              let tab;
              await p5aUntil(async () => {
                const tabs = await (
                  await fetch('http://127.0.0.1:' + browser.debugPort + '/json/list')
                ).json();
                tab = tabs.find((t) => t.id === created.targetId);
                return !!tab?.webSocketDebuggerUrl;
              }, 'Second actual tab unavailable');
              second = await DevTools.connect(tab.webSocketDebuggerUrl);
              await second.call('Runtime.enable');
              const b = p5aActions(second);
              await b.wait('#logout');
              await b.click('#logout');
              await a.wait('#username');
              assert.equal(
                await cdp.evaluate("document.querySelector('#production-panel').textContent"),
                '',
              );
            } finally {
              if (second) second.socket.close();
              await cdp.call('Target.closeTarget', { targetId: created.targetId });
            }
          },
        );
        assert.deepEqual(
          report.sourceSnapshot.map(({ path }) => ({
            path,
            sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
          })),
          report.sourceSnapshot,
          'Native browser evidence source changed during this run',
        );
        report.consoleErrors = errors;
        assert.deepEqual(errors, []);
        report.complete = true;
      } finally {
        if (browser) await browser.close();
        await f.close();
      }
    });
  } catch (e) {
    report.failure = e.message;
    throw e;
  } finally {
    report.finishedUtc = new Date().toISOString();
    save();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await run();
