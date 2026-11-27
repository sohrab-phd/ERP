import assert from 'node:assert/strict';
import { openLegacySalesDraft } from './p5a-chromium.mjs';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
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
import { createInterface } from 'node:readline';
import { resolve, join, sep } from 'node:path';
import { createServer } from 'node:net';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
const salesPassword = 'synthetic sales individual password';

// Actual Chromium + the composed native app + the guarded real PostgreSQL fixture.
// No browser automation dependency or production-side test hook is installed.
const root = process.cwd();
const output = resolve('artifacts/tests/p4c-implementation');
mkdirSync(output, { recursive: true });
const results = [];
const consoleErrors = [];

let fixture, cdp, ready;
let commandId = 0;
const controls = new Map();
const fixtureLines = [];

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
async function control(command) {
  const id = ++commandId;
  const reply = new Promise((r, reject) => {
    const timer = setTimeout(() => {
      controls.delete(id);
      reject(new Error('Fixture control deadline: ' + command));
    }, 15000);
    controls.set(id, { resolve: r, reject, timer });
  });
  fixture.stdin.write(JSON.stringify({ id, command }) + '\n');
  return reply;
}

const hook = `(() => {
  const original=window.fetch.bind(window);let held;let sequence=0;
  window.__p4cChecks={log:[],faults:[],keys:[],arm(stage,path){if(held)throw Error('Prior gate active');let release;const promise=new Promise(r=>release=r);held={stage,path,reached:false,promise,release};},reached(){return !!held?.reached;},release(fail=false,status){const h=held;held=undefined;if(!h)throw Error('No gate');h.release({fail,status});}};
  document.addEventListener('keydown',event=>{if(!['Tab','Enter',' '].includes(event.key)||!event.target.closest?.('#reservation-panel'))return;const row={key:event.key,code:event.code,target:event.target.id,trusted:event.isTrusted};window.__p4cChecks.keys.push(row);setTimeout(()=>row.prevented=event.defaultPrevented,0);},true);
  document.addEventListener('click',event=>{if(event.target.closest?.('#reservation-panel button'))window.__p4cChecks.keys.push({type:'click',target:event.target.closest('button').id,trusted:event.isTrusted});},true);
  async function gate(stage,path){if(!held||held.reached||held.stage!==stage||!path.endsWith(held.path))return;held.reached=true;const released=await held.promise;if(released.fail)throw TypeError('Deliberate response loss after actual server result');return released.status;}
  function injectStatus(response,path,status){if(status===undefined)return;if(![401,403].includes(status))throw Error('Unsupported bounded fault');window.__p4cChecks.faults.push({path,actualBackendStatus:response.status,injectedStatus:status,kind:'client network response fault, not backend authorization evidence'});Object.defineProperty(response,'status',{value:status});Object.defineProperty(response,'ok',{value:false});}
  window.fetch=async(input,init)=>{const path=typeof input==='string'?input:input.url;const tracked=path.includes('/reservations/v1/');if(tracked){init={...init,headers:new Headers(init?.headers)};init.headers.set('x-p4c-measurement','chrome-'+(++sequence));}const response=await original(input,init);const json=response.json.bind(response);response.json=async()=>{const value=await json();if(tracked)window.__p4cChecks.log.push({path,status:response.status,input:init?.body?JSON.parse(init.body):null,value});injectStatus(response,path,await gate('json',path));return value;};injectStatus(response,path,await gate('headers',path));return response;};
})();`;

export async function startP4cBrowser(origin) {
  const chromePath = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync);
  assert.ok(chromePath, 'Existing Chromium browser unavailable');
  const profile = mkdtempSync(join(tmpdir(), 'navard-p4c-chromium-'));
  const debugPort = await port();
  const lines = [];
  const process = spawn(
    chromePath,
    [
      '--headless=new',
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
  recordLifecycle('spawned', { pid: process.pid, profile, debugPort });
  process.stderr.on('data', (data) => lines.push(String(data)));
  process.on('error', (error) => recordLifecycle('child-error', { error: error.message }));
  process.on('exit', (code, signal) => recordLifecycle('child-exit', { code, signal }));
  let childClosed = false;
  process.on('close', (code, signal) => recordLifecycle('child-close', { code, signal }));
  process.on('close', () => {
    childClosed = true;
  });
  let browserVersion;
  let connection;
  async function stopKnownBrowser() {
    if (process.exitCode === null && process.signalCode === null) {
      try {
        if (connection && !connection.closed) await connection.call('Browser.close');
      } catch (error) {
        recordLifecycle('browser-close-error', { error: error.message });
      }
      try {
        await waitExit(process, 15000);
      } catch {
        // A debugger acknowledgement is not proof that this exact child exited.
        if (process.exitCode === null && process.signalCode === null) {
          const killed = process.kill();
          recordLifecycle('known-child-kill', { pid: process.pid, killed });
          assert.ok(killed, 'Known Chromium child could not be terminated');
        }
        await waitExit(process, 15000);
      }
    }
  }
  function finishBrowserFiles() {
    try {
      if (process.exitCode !== null || process.signalCode !== null) {
        const parent = resolve(tmpdir()) + sep;
        assert.ok(
          profile.startsWith(parent + 'navard-p4c-chromium-'),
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
      void connection.call('Page.handleJavaScriptDialog', { accept: true });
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

export function p4cActions(connection) {
  const visible = (selector) =>
    connection.evaluate(
      `!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`,
    );
  async function waitFor(selector) {
    await until(() => visible(selector), 'Expected visible control: ' + selector, 20000);
  }
  async function clickElement(expression) {
    const p = await connection.evaluate(
      `(()=>{const e=${expression};if(!e||e.disabled||!e.getClientRects().length)throw Error('Missing/disabled visible control');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    await connection.call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: p.x,
      y: p.y,
      button: 'left',
      clickCount: 1,
    });
    await connection.call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: p.x,
      y: p.y,
      button: 'left',
      clickCount: 1,
    });
  }
  const click = (selector) =>
    clickElement('document.querySelector(' + JSON.stringify(selector) + ')');
  const clickText = (text, scope = '#reservation-panel') =>
    clickElement(
      `[...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(e=>e.textContent.trim()===${JSON.stringify(text)})`,
    );
  async function value(selector, text, event = 'input') {
    await connection.evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw Error('Missing/disabled field');e.value=${JSON.stringify(text)};e.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));})()`,
    );
  }
  async function key(key, code, windowsVirtualKeyCode) {
    await connection.call('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
      ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}),
    });
    await connection.call('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
    });
  }
  async function tabTo(selector) {
    for (let n = 0; n < 60; n++) {
      if (
        await connection.evaluate(
          'document.activeElement===document.querySelector(' + JSON.stringify(selector) + ')',
        )
      )
        return;
      await key('Tab', 'Tab', 9);
    }
    throw Error('Keyboard cannot reach ' + selector);
  }
  const panel = () =>
    connection.evaluate("document.getElementById('reservation-panel').textContent");
  const log = () => connection.evaluate('window.__p4cChecks.log');
  const last = (path) =>
    connection.evaluate(
      `window.__p4cChecks.log.filter(x=>x.path.endsWith(${JSON.stringify(path)})).at(-1)`,
    );
  async function settled() {
    await until(
      () =>
        connection.evaluate(
          "!document.getElementById('reservation-panel').hidden&&!!document.getElementById('reservation-status')&&!document.getElementById('reservation-status').textContent.includes('در حال')",
        ),
      'Reservation workspace did not settle',
      20000,
    );
  }
  async function login(username = 'sales.first', password = salesPassword) {
    await waitFor('#username');
    await until(
      () =>
        connection.evaluate(
          "!document.getElementById('login-fields').disabled&&!document.querySelector('#login-form button').disabled",
        ),
      'Logout did not release the login controls',
    );
    await value('#username', username);
    await value('#password', password);
    await click('#login-form button');
    await waitFor('#role');
    await value('#role', 'ACT-SALES', 'change');
    await waitFor('#show-reservation');
    await click('#show-reservation');
    await settled();
  }
  async function selectCustomer(id) {
    if (await visible('#reservation-change-customer')) await click('#reservation-change-customer');
    await settled();
    await clickElement(
      `[...document.querySelectorAll('#reservation-panel .sales-customers li')].find(e=>e.textContent.includes(${JSON.stringify(id)})).querySelector('button')`,
    );
    await waitFor('#reservation-select-order');
    await settled();
  }
  async function list() {
    await click('#show-reservation');
    await waitFor('#reservation-select-order');
    await settled();
  }
  async function order(id) {
    await list();
    await click('#reservation-select-order');
    await settled();
    for (let n = 0; n < 8; n++) {
      const found = await connection.evaluate(
        `[...document.querySelectorAll('#reservation-panel .sales-customers li')].some(e=>e.textContent.includes(${JSON.stringify(id)}))`,
      );
      if (found) {
        await clickElement(
          `[...document.querySelectorAll('#reservation-panel .sales-customers li')].find(e=>e.textContent.includes(${JSON.stringify(id)})).querySelector('button')`,
        );
        await settled();
        return;
      }
      if (!(await visible('#reservation-more-orders'))) break;
      await click('#reservation-more-orders');
      await settled();
    }
    throw Error('Confirmed order missing in scoped pages');
  }
  async function detail(id) {
    await list();
    for (let n = 0; n < 8; n++) {
      const found = await connection.evaluate(
        `[...document.querySelectorAll('#reservation-panel tr')].some(e=>e.textContent.includes(${JSON.stringify(id)}))`,
      );
      if (found) {
        await clickElement(
          `[...document.querySelectorAll('#reservation-panel tr')].find(e=>e.textContent.includes(${JSON.stringify(id)})).querySelector('button')`,
        );
        await settled();
        return;
      }
      if (!(await visible('#reservation-next'))) break;
      await click('#reservation-next');
      await settled();
    }
    throw Error('Reservation missing in scoped pages');
  }
  async function api(path, input, customer, headers = {}) {
    return connection.evaluate(
      `(async()=>{const s=await(await fetch('/ui-api/identity/session',{headers:{'x-erp-browser':'1'}})).json();const r=await fetch(${JSON.stringify('/ui-api/reservations/v1/' + path)},{method:'POST',headers:{'x-erp-browser':'1','x-erp-csrf':s.browser.csrf,'content-type':'application/json','x-customer-id':${JSON.stringify(customer)},...${JSON.stringify(headers)}},body:${JSON.stringify(JSON.stringify(input))}});return{status:r.status,body:await r.json()};})()`,
    );
  }
  async function stock(id) {
    await order(id);
    await clickText('انتخاب واحد موجودی');
    await settled();
  }
  return {
    visible,
    waitFor,
    clickElement,
    click,
    clickText,
    value,
    key,
    tabTo,
    panel,
    log,
    last,
    settled,
    login,
    selectCustomer,
    list,
    order,
    detail,
    stock,
    api,
  };
}

async function runChromium() {
  const sessionRaces = [];
  const crossWorkspaceRegressions = [];
  const commandCompletions = [];
  const previousProof = existsSync(resolve(output, 'chromium.json'))
    ? JSON.parse(readFileSync(resolve(output, 'chromium.json'), 'utf8'))
    : undefined;
  const previousRuns = previousProof
    ? [
        ...(previousProof.previousRuns ?? []),
        Object.fromEntries(Object.entries(previousProof).filter(([key]) => key !== 'previousRuns')),
      ]
    : [];
  const writeChromiumJson = (path, json) => {
    const result = JSON.parse(json);
    result.previousRuns = previousRuns;
    result.sessionRaces = sessionRaces;
    result.crossWorkspaceRegressions = crossWorkspaceRegressions;
    result.commandCompletions = commandCompletions;
    writeFileSync(path, JSON.stringify(result, null, 2) + '\n');
  };
  let browser;
  let exitCode = 0;
  let dataset;
  const navigation = [];
  async function check(name, work) {
    const started = performance.now();
    try {
      await work();
      results.push({ name, pass: true, ms: performance.now() - started });
      console.log('PASS ' + name);
    } catch (error) {
      results.push({ name, pass: false, ms: performance.now() - started, error: error.stack });
      throw error;
    } finally {
      writeChromiumJson(
        resolve(output, 'chromium.json'),
        JSON.stringify({ complete: false, results, navigation }, null, 2) + '\n',
      );
    }
  }
  try {
    assert.equal(process.platform, 'win32');
    assert.equal(process.versions.node, '24.21.0');
    ready = await new Promise((resolveReady, reject) => {
      fixture = spawn(
        process.execPath,
        ['--env-file=.env.local', 'apps/backend/dist/tests/support/p4c-browser-fixture.js'],
        { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
      );
      const timer = setTimeout(() => reject(Error('Fixture startup deadline')), 120000);
      createInterface({ input: fixture.stdout }).on('line', (line) => {
        try {
          const item = JSON.parse(line);
          if (item.ready) {
            clearTimeout(timer);
            resolveReady(item);
          } else if (item.id) {
            const pending = controls.get(item.id);
            if (pending) {
              clearTimeout(pending.timer);
              controls.delete(item.id);
              item.error ? pending.reject(Error(item.error)) : pending.resolve(item.result);
            }
          } else fixtureLines.push(line);
        } catch {
          fixtureLines.push(line);
        }
      });
      fixture.stderr.on('data', (data) => fixtureLines.push(String(data)));
      fixture.once('exit', (code) => {
        clearTimeout(timer);
        if (code) reject(Error('Fixture exited ' + code));
      });
    });
    browser = await startP4cBrowser(ready.origin);
    cdp = browser.cdp;
    cdp.on('Runtime.exceptionThrown', (event) => consoleErrors.push(event.exceptionDetails.text));
    const a = p4cActions(cdp),
      refs = ready.refs;
    async function captureWorkspace(filename) {
      const clip = await cdp.evaluate(
        "(()=>{const e=document.getElementById('reservation-panel');e.scrollIntoView({block:'start'});const r=e.getBoundingClientRect();return{x:0,y:Math.max(0,r.top+scrollY),width:innerWidth,height:Math.min(16000,Math.ceil(r.height)),scale:1};})()",
      );
      writeFileSync(
        resolve(output, filename),
        Buffer.from(
          (
            await cdp.call('Page.captureScreenshot', {
              format: 'png',
              clip,
              captureBeyondViewport: true,
            })
          ).data,
          'base64',
        ),
      );
    }
    async function assertEssentialReviewFits() {
      const expected = [
        refs.big.orderId,
        refs.big.itemId,
        refs.big.unitId,
        '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳',
      ];
      const checked = await cdp.evaluate(
        '(' +
          function (values) {
            return values.map((text) => {
              const node = [...globalThis.document.querySelectorAll('#reservation-panel bdi')].find(
                (element) => element.textContent === text,
              );
              if (!node) return { text, found: false, fits: false };
              const range = globalThis.document.createRange();
              range.selectNodeContents(node);
              return {
                text,
                found: true,
                fits: [...range.getClientRects()].every(
                  (rect) => rect.left >= -1 && rect.right <= globalThis.innerWidth + 1,
                ),
              };
            });
          }.toString() +
          ')(' +
          JSON.stringify(expected) +
          ')',
      );
      assert.ok(
        checked.every((value) => value.found && value.fits),
        'Exact essential review text missing, truncated or outside viewport: ' +
          JSON.stringify(checked),
      );
      await cdp.evaluate(
        "document.getElementById('reservation-confirm-request-ack').scrollIntoView({block:'center'})",
      );
      assert.equal(
        await cdp.evaluate(
          "(()=>{const r=document.getElementById('reservation-confirm-request-ack').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})()",
        ),
        true,
      );
      await a.click('#reservation-confirm-request-ack');
      assert.equal(
        await cdp.evaluate("document.getElementById('reservation-confirm-request').disabled"),
        false,
      );
      await cdp.evaluate(
        "document.getElementById('reservation-confirm-request').scrollIntoView({block:'center'})",
      );
      assert.equal(
        await cdp.evaluate(
          "(()=>{const r=document.getElementById('reservation-confirm-request').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})()",
        ),
        true,
      );
      await a.click('#reservation-confirm-request-ack');
    }
    await check('real personal Sales login and Reservation roster', async () => {
      await a.login();
      await a.selectCustomer(refs.customerA);
      assert.ok((await a.panel()).includes('رزرو'));
    });
    // Entrypoint-only capture: exported performance actions and their measurement
    // instrumentation retain the same reads, headers and timing boundaries.
    await cdp.evaluate(`(() => {
      const original=window.fetch.bind(window);
      window.__p4cRegression={log:[]};
      window.fetch=async(input,init)=>{
        const path=typeof input==='string'?input:input.url;
        const response=await original(input,init);
        const json=response.json.bind(response);
        response.json=async()=>{
          const value=await json();
          if(['/sales/v1/','/reservations/v1/','/inventory/v1/','/purchasing/receiving/'].some(p=>path.includes(p)))
            window.__p4cRegression.log.push({path,status:response.status,body:init?.body??null,input:init?.body?JSON.parse(init.body):null,customer:new Headers(init?.headers).get('x-customer-id'),value});
          return value;
        };
        return response;
      };
    })()`);
    const regressionLog = () => cdp.evaluate('window.__p4cRegression.log');
    const regressionLast = (path) =>
      cdp.evaluate(
        `window.__p4cRegression.log.filter(row=>row.path.endsWith(${JSON.stringify(path)})).at(-1)`,
      );
    async function reservationCompleted(mark, command, targetId, outcome = 'accepted') {
      let receipt;
      await until(
        async () => {
          receipt = (await a.log())
            .slice(mark)
            .find(
              (row) =>
                row.path.endsWith('/reservations/v1/commands') &&
                row.input?.command === command &&
                (!targetId || row.input.target.id === targetId),
            );
          return !!receipt;
        },
        'Native command response missing: ' + command + ' ' + (targetId ?? 'new request'),
      );
      assert.equal(receipt.status, outcome === 'accepted' ? 200 : 422);
      assert.equal(receipt.value.status, 'completed');
      assert.equal(receipt.value.result.outcome, outcome);
      if (command === 'ActivateReservation') assert.deepEqual(receipt.input.payload, {});
      await until(
        () =>
          cdp.evaluate(
            "!sessionStorage.getItem('navard-p4c-reservation-pending-v1')&&!document.getElementById('role').disabled",
          ),
        'Native command did not durably finish: ' + command,
      );
      let canonical;
      if (outcome === 'accepted') {
        await until(
          async () =>
            (await a.log())
              .slice(mark)
              .some(
                (row) =>
                  row.path.endsWith('/reservations/v1/detail') &&
                  row.input?.reservationId === receipt.input.target.id &&
                  row.value?.data?.state === receipt.value.result.target_state,
              ),
          'Native command canonical detail readback missing: ' + command,
        );
        await a.settled();
        canonical = (await a.log())
          .slice(mark)
          .find(
            (row) =>
              row.path.endsWith('/reservations/v1/detail') &&
              row.input?.reservationId === receipt.input.target.id &&
              row.value?.data?.state === receipt.value.result.target_state,
          );
      }
      commandCompletions.push({
        command,
        targetId: receipt.input.target.id,
        input: receipt.input,
        status: receipt.status,
        outcome,
        canonical: canonical?.value,
        durablePendingCleared: true,
      });
      return receipt;
    }
    async function salesSettled() {
      await until(
        () =>
          cdp.evaluate(
            "!document.getElementById('sales-panel').hidden&&!!document.getElementById('sales-status')&&!document.getElementById('sales-status').textContent.includes('در حال')",
          ),
        'Native Sales workspace did not settle',
      );
    }
    async function salesConfirm() {
      await a.waitFor('#sales-confirm-action');
      await a.click('#sales-confirm-action');
    }
    async function inventorySettled() {
      await until(
        () =>
          cdp.evaluate(
            "!document.getElementById('inventory-panel').hidden&&document.getElementById('inventory-panel').getAttribute('aria-busy')==='false'",
          ),
        'Native Inventory workspace did not settle',
      );
    }
    async function inventoryFilter(filters) {
      await cdp.evaluate(
        `(()=>{const filters=${JSON.stringify(filters)};for(const e of document.querySelectorAll('#inventory-filters [name]')){e.value=filters[e.name]??'';e.dispatchEvent(new Event('input',{bubbles:true}));}document.getElementById('inventory-filters').requestSubmit();})()`,
      );
      await inventorySettled();
    }
    await check(
      'native P4b STOCK draft through confirmation opens exact Reservation customer/order without allocation',
      async () => {
        const before = await control('stats');
        await a.click('#show-sales');
        await salesSettled();
        await a.clickElement(
          `[...document.querySelectorAll('#sales-panel .sales-customers li')].find(e=>e.textContent.includes(${JSON.stringify(refs.customerA)})).querySelector('button')`,
        );
        await a.waitFor('#sales-new-order');
        await openLegacySalesDraft(cdp, a.click);
        await a.waitFor('#sales-lines');
        await a.value('#sales-lines select[id$="-type"]', 'COIL');
        await a.value(
          '#sales-lines :is(input,textarea)[id$="-description"]',
          'تقاضای آزمون بازگشت از فروش به رزرو',
        );
        await a.value('#sales-lines input[id$="-kg"]', '11');
        await a.value('#sales-lines select[id$="-partial"]', 'true');
        await a.clickText('بازبینی پیش از ثبت', '#sales-panel');
        await salesConfirm();
        await a.waitFor('#sales-submit-order');
        await salesSettled();
        const order = (await regressionLast('/sales/v1/orders/detail')).value.data;
        assert.equal(order.state, 'DRAFT');
        assert.equal(order.items.length, 1);
        await a.click('#sales-submit-order');
        await salesConfirm();
        await until(
          async () =>
            (await regressionLast('/sales/v1/orders/detail'))?.value.data.state === 'SUBMITTED',
          'Native submitted order canonical readback missing',
        );
        await a.waitFor('#sales-new-assessment');
        await a.click('#sales-new-assessment');
        await salesConfirm();
        await a.waitFor('#sales-record-make');
        await salesSettled();
        const assessmentId = (await regressionLast('/sales/v1/assessments/detail')).value.data.id;
        await a.value('#sales-stock-unit', refs.lookup.unitId);
        await a.clickText('جست‌وجوی واحدها', '#sales-panel');
        await until(
          async () =>
            (await regressionLast('/sales/v1/stock/query'))?.input.filters?.unitId ===
            refs.lookup.unitId,
          'Native exact STOCK candidate missing',
        );
        await salesSettled();
        await a.clickText('انتخاب برای این قلم', '#sales-panel');
        await a.clickText('ثبت ارزیابی STOCK', '#sales-panel');
        await salesConfirm();
        await a.waitFor('#sales-select-assessment');
        await salesSettled();
        assert.equal(
          (await regressionLast('/sales/v1/assessments/detail')).value.data.id,
          assessmentId,
        );
        await a.click('#sales-select-assessment');
        await a.waitFor('#sales-confirm-order');
        await a.click('#sales-confirm-order');
        await salesConfirm();
        await until(
          async () =>
            (await regressionLast('/sales/v1/orders/detail'))?.value.data.state === 'CONFIRMED',
          'Native confirmed order canonical readback missing',
        );
        await salesSettled();
        const confirmed = (await regressionLast('/sales/v1/orders/detail')).value.data;
        assert.equal(confirmed.id, order.id);
        assert.equal(confirmed.confirmedAssessmentId, assessmentId);
        const after = await control('stats');
        for (const key of ['requests', 'active', 'consumed', 'ledger', 'units', 'arrivals'])
          assert.equal(after[key], before[key], 'Sales confirmation changed stock: ' + key);
        await a.click('#sales-reservations');
        await a.settled();
        const context = await regressionLast('/reservations/v1/order-context');
        assert.equal(context.input.orderId, order.id);
        assert.equal(context.customer, refs.customerA);
        assert.equal(context.value.data.orderId, order.id);
        const nativeRequests = (await regressionLog()).filter(
          (row) => row.path.includes('/sales/v1/') && row.customer,
        );
        assert.ok(nativeRequests.length > 0);
        assert.ok(nativeRequests.every((row) => row.customer === refs.customerA));
        assert.ok((await a.panel()).includes(order.id));
        assert.ok((await a.panel()).includes(refs.customerA));
        crossWorkspaceRegressions.push({
          workflow: 'P4b-STOCK-to-P4c',
          customerId: refs.customerA,
          orderId: order.id,
          assessmentId,
          unitId: refs.lookup.unitId,
          before,
          after,
          context: context.input,
          contextCustomer: context.customer,
        });
      },
    );
    await check(
      'native P2 receiving canonical readback recovers exact original intent across Inventory navigation once',
      async () => {
        await a.value('#role', 'ACT-WH', 'change');
        await a.waitFor('#show-receive');
        await a.click('#show-receive');
        await a.waitFor('#receive-arrivalDateJalali');
        const before = await control('stats');
        const code = 'P4C-I2-RECOVERY-' + randomUUID();
        const field = (prefix) =>
          cdp.evaluate(
            `document.querySelector('#receiving-panel [id^='+${JSON.stringify(JSON.stringify(prefix))}+']').id`,
          );
        await a.value('#receive-arrivalDateJalali', '1405-08-14');
        await a.value('#receive-originNetKg', '13');
        for (const [prefix, value] of [
          ['waybill-', 'P4C-BROWSER-WAYBILL'],
          ['receipt-', 'P4C-BROWSER-RECEIPT'],
          ['system-', code],
          ['product-', 'P4C-BROWSER-PRODUCT'],
        ])
          await a.value('#' + (await field(prefix)), value);
        await a.value('#' + (await field('association-')), 'UNLINKED', 'change');
        const material = await field('materialTypeOptionId-');
        await until(
          () =>
            cdp.evaluate(
              `Array.from(document.getElementById(${JSON.stringify(material)}).options).some(option=>option.value===${JSON.stringify(refs.receivingMaterialOptionId)}&&option.textContent==='COIL')`,
            ),
          'Native Receiving did not load its accepted Material Type option',
        );
        await a.value('#' + material, refs.receivingMaterialOptionId, 'change');
        for (const [prefix, value] of [
          ['widthM-', '1.25'],
          ['thicknessMm-', '1'],
          ['unitWeightKg-', '13'],
        ])
          await a.value('#' + (await field(prefix)), value);
        await a.click('#' + (await field('accept-confirmed-')));
        await a.click('#' + (await field('accept-unordered-')));
        const receivingValidity = await cdp.evaluate(
          `(()=>{const form=document.querySelector('#receiving-panel form:last-of-type');return{valid:form.checkValidity(),invalid:[...form.elements].filter(e=>e.willValidate&&!e.validity.valid).map(e=>({id:e.id,message:e.validationMessage}))};})()`,
        );
        assert.equal(receivingValidity.valid, true, JSON.stringify(receivingValidity.invalid));
        await a.click('#receiving-panel form:last-of-type button[type=submit]');
        await a.waitFor('#confirm-receiving');
        await cdp.evaluate("window.__p4cChecks.arm('json','/purchasing/receiving/arrivals/query')");
        await a.click('#confirm-receiving');
        await until(
          () => cdp.evaluate('window.__p4cChecks.reached()'),
          'P2 actual canonical reply was not held',
        );
        const encrypted = await cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')");
        assert.ok(encrypted);
        const first = await regressionLast('/purchasing/receiving/confirm');
        assert.equal(first.value.result.outcome, 'accepted');
        assert.equal(first.input.command, 'ConfirmPurchaseReceiving');
        await a.click('#show-inventory');
        await inventorySettled();
        await inventoryFilter({ internalCode: code });
        const firstStock = (await regressionLast('/inventory/v1/units/query')).value.data.items;
        assert.equal(firstStock.length, 1);
        assert.equal(firstStock[0].quantities.onHandKg, '13');
        assert.equal(
          await cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')"),
          encrypted,
        );
        await cdp.evaluate('window.__p4cChecks.release()');
        await until(
          () => cdp.evaluate("!document.getElementById('recover').disabled"),
          'P2 same-intent recovery unavailable',
        );
        await a.click('#recover');
        await until(
          () => cdp.evaluate("sessionStorage.getItem('navard-p1-pending-v1')===null"),
          'P2 canonical recovery did not clear exact intent',
        );
        const commands = (await regressionLog()).filter((row) =>
          row.path.endsWith('/purchasing/receiving/confirm'),
        );
        assert.equal(commands.length, 2);
        assert.equal(commands[0].body, commands[1].body);
        assert.equal(commands[0].input.idempotency_key, commands[1].input.idempotency_key);
        const canonical = await regressionLast('/purchasing/receiving/arrivals/query');
        assert.equal(canonical.status, 200);
        assert.equal(canonical.input.arrivalId, first.input.target.id);
        assert.equal(canonical.value.data.arrival.arrivalId, first.input.target.id);
        assert.equal(canonical.value.data.items.length, 1);
        assert.equal(
          canonical.value.data.items[0].receivedUnitId,
          first.input.payload.units[0].receivedUnitId,
        );
        assert.equal(canonical.value.data.items[0].actual.unitWeightKg, '13');
        assert.equal(canonical.value.data.items[0].inventory.unitId, firstStock[0].unitId);
        await a.click('#show-inventory');
        await inventorySettled();
        await inventoryFilter({ internalCode: code });
        assert.deepEqual(
          (await regressionLast('/inventory/v1/units/query')).value.data.items,
          firstStock,
        );
        const after = await control('stats');
        assert.equal(after.arrivals, before.arrivals + 1);
        assert.equal(after.units, before.units + 1);
        assert.equal(after.ledger, before.ledger + 1);
        crossWorkspaceRegressions.push({
          workflow: 'P2-canonical-recovery',
          arrivalId: first.input.target.id,
          idempotencyKey: first.input.idempotency_key,
          exactBody: first.body,
          canonical: canonical.value,
          stock: firstStock,
          before,
          after,
          dispatches: commands.length,
        });
      },
    );
    await check(
      'native P4a list Unit Lot and Back preserve exact stock values and return navigation',
      async () => {
        await a.click('#show-inventory');
        await inventorySettled();
        await inventoryFilter({ unitId: refs.big.unitId });
        const rows = (await regressionLast('/inventory/v1/units/query')).value.data.items;
        assert.equal(rows.length, 1);
        assert.equal(rows[0].unitId, refs.big.unitId);
        assert.deepEqual(rows[0].quantities, {
          onHandKg: '9007199254740993',
          reservedKg: '0',
          unreservedKg: '9007199254740993',
        });
        await a.click('#inventory-unit-' + refs.big.unitId);
        await inventorySettled();
        const detail = (await regressionLast('/inventory/v1/units/detail')).value.data.unit;
        assert.equal(detail.unitId, refs.big.unitId);
        assert.deepEqual(detail.quantities, rows[0].quantities);
        assert.equal(detail.source.initialKg, '9007199254740993');
        assert.match(
          await cdp.evaluate("document.getElementById('inventory-panel').textContent"),
          /۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳/u,
        );
        await a.click('#inventory-open-lot');
        await inventorySettled();
        const lot = await regressionLast('/inventory/v1/lots/units/query');
        assert.equal(lot.input.lotId, detail.lotId);
        assert.ok(
          lot.value.data.items.some(
            (row) =>
              row.unitId === refs.big.unitId && row.quantities.onHandKg === '9007199254740993',
          ),
        );
        assert.match(
          await cdp.evaluate("document.getElementById('inventory-panel').textContent"),
          /این نما مجموع وزن لات نیست/u,
        );
        await a.click('#inventory-back');
        await inventorySettled();
        assert.equal(
          (await regressionLast('/inventory/v1/units/detail')).value.data.unit.unitId,
          refs.big.unitId,
        );
        await a.click('#inventory-back');
        await inventorySettled();
        assert.equal(
          await cdp.evaluate('document.activeElement.id'),
          'inventory-unit-' + refs.big.unitId,
        );
        assert.equal(
          await cdp.evaluate("document.getElementById('inventory-filter-unitId').value"),
          refs.big.unitId,
        );
        assert.deepEqual(
          (await regressionLast('/inventory/v1/units/query')).value.data.items,
          rows,
        );
        crossWorkspaceRegressions.push({
          workflow: 'P4a-Unit-Lot-Back',
          unitId: refs.big.unitId,
          lotId: detail.lotId,
          quantities: detail.quantities,
          sourceInitialKg: detail.source.initialKg,
          returnedFocus: 'inventory-unit-' + refs.big.unitId,
        });
        await a.value('#role', 'ACT-SALES', 'change');
        await a.click('#show-reservation');
        await a.settled();
        await a.selectCustomer(refs.customerA);
      },
    );
    await check(
      'whole Unit exact selection and irreversible informed request confirmation',
      async () => {
        const before = await control('stats');
        await a.stock(refs.main.orderId);
        await a.clickText('بازبینی درخواست');
        await a.waitFor('#reservation-confirm-request-ack');
        assert.ok((await a.panel()).includes('قابل ویرایش'));
        assert.equal(
          await cdp.evaluate("document.getElementById('reservation-confirm-request').disabled"),
          true,
        );
        assert.deepEqual(await control('stats'), before);
        await cdp.evaluate("document.getElementById('reservation-title').focus()");
        await a.tabTo('#reservation-confirm-request-ack');
        await a.key(' ', 'Space', 32);
        assert.equal(
          await cdp.evaluate("document.getElementById('reservation-confirm-request-ack').checked"),
          true,
        );
        await a.tabTo('#reservation-confirm-request');
        const mark = (await a.log()).length;
        await a.key('Enter', 'Enter', 13);
        const receipt = await reservationCompleted(mark, 'RequestReservation');
        await a.waitFor('#reservation-review-activate');
        await a.settled();
        assert.equal(receipt.input.command, 'RequestReservation');
        assert.equal(receipt.input.payload.kg, '11');
        assert.deepEqual(receipt.input.payload, {
          orderId: refs.main.orderId,
          itemId: refs.main.itemId,
          unitId: refs.main.unitId,
          kg: '11',
        });
        assert.equal(receipt.value.result.target_state, 'REQUESTED');
        dataset = { mainReservation: receipt.input.target.id };
        const after = await control('stats');
        assert.equal(after.requests, before.requests + 1);
        assert.equal(after.active, before.active);
        assert.equal(after.ledger, before.ledger);
      },
    );
    await check(
      'activation requires its own informed confirmation and creates sole ACTIVE claim',
      async () => {
        const before = await control('stats');
        await a.click('#reservation-review-activate');
        await a.waitFor('#reservation-confirm-activate-ack');
        assert.equal(
          await cdp.evaluate("document.getElementById('reservation-confirm-activate').disabled"),
          true,
        );
        assert.deepEqual(await control('stats'), before);
        await cdp.evaluate("document.getElementById('reservation-title').focus()");
        await a.tabTo('#reservation-confirm-activate-ack');
        await a.key(' ', 'Space', 32);
        assert.equal(
          await cdp.evaluate("document.getElementById('reservation-confirm-activate-ack').checked"),
          true,
        );
        await a.tabTo('#reservation-confirm-activate');
        const mark = (await a.log()).length;
        await a.key('Enter', 'Enter', 13);
        await reservationCompleted(mark, 'ActivateReservation', dataset.mainReservation);
        await a.settled();
        await until(async () => (await a.panel()).includes('فعال؛ تخصیص'), 'ACTIVE detail absent');
        const after = await control('stats');
        assert.equal(after.active, before.active + 1);
        assert.equal(after.ledger, before.ledger + 1);
        assert.equal((await a.last('/commands')).input.command, 'ActivateReservation');
      },
    );
    await check(
      'legacy partial REQUESTED stays visible and activates only with operational warning',
      async () => {
        await a.detail(refs.partialReservation);
        assert.ok((await a.panel()).includes('بخشی'));
        await a.click('#reservation-review-activate');
        assert.ok((await a.panel()).includes('کل واحد'));
        await a.click('#reservation-confirm-activate-ack');
        assert.equal(
          await cdp.evaluate("document.getElementById('reservation-confirm-activate-ack').checked"),
          true,
        );
        const mark = (await a.log()).length;
        await a.click('#reservation-confirm-activate');
        await reservationCompleted(mark, 'ActivateReservation', refs.partialReservation);
        const detail = await a.api(
          'detail',
          { reservationId: refs.partialReservation },
          refs.customerA,
        );
        assert.equal(detail.body.data.kg, '5');
        assert.equal(detail.body.data.state, 'ACTIVE');
      },
    );
    await check(
      'failed activation retains persistent REQUESTED and all-intent capacity',
      async () => {
        await a.detail(refs.blockedReservation);
        await a.click('#reservation-review-activate');
        await a.click('#reservation-confirm-activate-ack');
        assert.equal(
          await cdp.evaluate("document.getElementById('reservation-confirm-activate-ack').checked"),
          true,
        );
        const mark = (await a.log()).length;
        await a.click('#reservation-confirm-activate');
        await reservationCompleted(
          mark,
          'ActivateReservation',
          refs.blockedReservation,
          'rejected',
        );
        await until(
          async () => (await a.panel()).includes('فعال‌سازی رد شد'),
          'Native rejected activation did not render its terminal warning',
        );
        const detail = await a.api(
          'detail',
          { reservationId: refs.blockedReservation },
          refs.customerA,
        );
        assert.equal(detail.body.data.state, 'REQUESTED');
        const context = await a.api(
          'order-context',
          { orderId: refs.blocked.orderId },
          refs.customerA,
        );
        assert.equal(context.body.data.items[0].requestedTotalKg, '11');
        assert.equal(context.body.data.items[0].remainingRequestKg, '0');
        assert.equal(
          await cdp.evaluate(
            "[...document.querySelectorAll('#reservation-panel button')].some(e=>/^(لغو|انتقال|آزادسازی|افزایش وزن)/.test(e.textContent.trim()))",
          ),
          false,
        );
      },
    );
    await check('CONSUMED is visible lifecycle evidence without Shipping action', async () => {
      await a.detail(refs.consumedReservation);
      assert.ok((await a.panel()).includes('مصرف‌شده'));
      assert.equal(await a.visible('#reservation-review-activate'), false);
    });
    await check('fractional Unit remains exact and cannot become whole-kg request', async () => {
      await a.stock(refs.fractional.orderId);
      assert.ok((await a.panel()).includes('۷۰٫۵'));
      assert.equal(
        await cdp.evaluate(
          "[...document.querySelectorAll('#reservation-panel button')].some(e=>e.textContent==='بازبینی درخواست')",
        ),
        false,
      );
    });
    await check(
      'Unit larger than remaining request capacity cannot be requested partially',
      async () => {
        await a.stock(refs.oversized.orderId);
        assert.equal(
          await cdp.evaluate(
            "[...document.querySelectorAll('#reservation-panel button')].some(e=>e.textContent==='بازبینی درخواست')",
          ),
          false,
        );
        assert.ok((await a.panel()).includes('ظرفیت'));
      },
    );
    await check(
      'large whole kg survives above2^53 and private codes are never rendered',
      async () => {
        await a.stock(refs.big.orderId);
        assert.ok((await a.panel()).includes('۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳'));
        assert.equal((await a.panel()).includes('PRIVATE-P4C'), false);
      },
    );
    await check(
      'exact customer, MAKE and unsupported actions fail closed in actual browser',
      async () => {
        assert.equal(
          (await a.api('detail', { reservationId: refs.foreignReservation }, refs.customerA))
            .status,
          404,
        );
        assert.equal(
          (await a.api('detail', { reservationId: randomUUID() }, refs.customerA)).status,
          404,
        );
        assert.equal(
          (await a.api('order-context', { orderId: refs.make.orderId }, refs.customerA)).status,
          404,
        );
        assert.equal(
          (await a.api('cancel', { reservationId: dataset.mainReservation }, refs.customerA))
            .status,
          404,
        );
      },
    );
    await check('storage failure prevents first dispatch', async () => {
      await a.stock(refs.recovery.orderId);
      await a.clickText('بازبینی درخواست');
      await a.click('#reservation-confirm-request-ack');
      const before = await control('stats');
      await cdp.evaluate(
        "window.__p4cSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='navard-p4c-reservation-pending-v1')throw Error('Deliberate secure-storage failure');return window.__p4cSet.call(this,k,v)}",
      );
      try {
        const mark = (await a.log()).length;
        await a.click('#reservation-confirm-request');
        await until(
          () =>
            cdp.evaluate(
              "document.getElementById('message').textContent.includes('مرورگر نتوانست پیگیری امن')&&!document.getElementById('role').disabled",
            ),
          'Native storage failure did not finish before non-dispatch verification',
        );
        assert.equal(
          (await a.log()).slice(mark).some((row) => row.path.endsWith('/reservations/v1/commands')),
          false,
        );
        assert.deepEqual(await control('stats'), before);
      } finally {
        await cdp.evaluate('Storage.prototype.setItem=window.__p4cSet;delete window.__p4cSet');
      }
      // Fresh authenticated bootstrap inspects the now-readable empty storage.
      await cdp.call('Page.reload', { ignoreCache: true });
      await a.waitFor('#role');
      await a.value('#role', 'ACT-SALES', 'change');
      await a.click('#show-reservation');
      await a.settled();
      await a.selectCustomer(refs.customerA);
    });
    await check(
      'lost definitive response persists ciphertext and exact same-key recovery posts once',
      async () => {
        await a.stock(refs.recovery.orderId);
        await a.clickText('بازبینی درخواست');
        await a.click('#reservation-confirm-request-ack');
        const before = await control('stats');
        await cdp.evaluate("window.__p4cChecks.arm('json','/reservations/v1/commands')");
        await a.click('#reservation-confirm-request');
        await until(
          () => cdp.evaluate('window.__p4cChecks.reached()'),
          'Real command response not held',
        );
        await cdp.evaluate('window.__p4cChecks.release(true)');
        await a.waitFor('#recover');
        await until(
          () =>
            cdp.evaluate(
              "!document.getElementById('recover').disabled&&!document.getElementById('role').disabled",
            ),
          'Unknown native command did not release dispatch ownership',
        );
        await until(
          () => cdp.evaluate("!!sessionStorage.getItem('navard-p4c-reservation-pending-v1')"),
          'Unknown intent not retained',
        );
        const command = await a.last('/commands');
        const encrypted = await cdp.evaluate(
          "sessionStorage.getItem('navard-p4c-reservation-pending-v1')",
        );
        assert.equal(encrypted.includes(refs.recovery.orderId), false);
        assert.equal(encrypted.includes(command.input.idempotency_key), false);
        assert.equal((await control('stats')).requests, before.requests + 1);
        await a.value('#role', 'ACT-PROC', 'change');
        await a.waitFor('#show-register');
        assert.equal(await cdp.evaluate("document.getElementById('order-fields').disabled"), true);
        assert.equal(
          await cdp.evaluate("document.getElementById('catalogue-fields').disabled"),
          true,
        );
        await a.value('#role', 'ACT-WH', 'change');
        await a.waitFor('#show-receive');
        assert.equal(await cdp.evaluate("document.getElementById('order-fields').disabled"), true);
        assert.equal(
          await cdp.evaluate("sessionStorage.getItem('navard-p4c-reservation-pending-v1')"),
          encrypted,
        );
        await a.value('#role', 'ACT-SALES', 'change');
        await a.waitFor('#show-sales');
        await a.waitFor('#sales-panel .sales-customers li');
        await a.clickElement(
          `[...document.querySelectorAll('#sales-panel .sales-customers li')].find(e=>e.textContent.includes(${JSON.stringify(refs.customerA)})).querySelector('button')`,
        );
        await a.waitFor('#sales-new-order');
        assert.equal(
          await cdp.evaluate("document.getElementById('sales-new-order').disabled"),
          true,
        );
        await a.click('#show-reservation');
        await a.settled();
        await a.selectCustomer(refs.customerA);
        const replayMark = (await a.log()).length;
        await a.click('#recover');
        await reservationCompleted(replayMark, 'RequestReservation', command.input.target.id);
        await until(
          () => cdp.evaluate("!sessionStorage.getItem('navard-p4c-reservation-pending-v1')"),
          'Exact recovery did not terminate',
        );
        const replay = await a.last('/commands');
        assert.equal(replay.input.idempotency_key, command.input.idempotency_key);
        assert.deepEqual(replay.input, command.input);
        assert.equal(replay.value.replayed, true);
        assert.equal((await control('stats')).requests, before.requests + 1);
      },
    );
    await check(
      'pre-existing encrypted Sales and Procurement recovery block Reservation writes',
      async () => {
        const before = await control('stats');
        async function publishRecovery(legacy, customerId) {
          const self = await (
            await globalThis.fetch('/ui-api/identity/session', {
              headers: { 'x-erp-browser': '1' },
            })
          ).json();
          const base = {
            contract_version: 1,
            idempotency_key: globalThis.crypto.randomUUID(),
            target: {
              kind: legacy ? 'inbound-catalogue-option' : 'sales-order',
              id: globalThis.crypto.randomUUID(),
            },
            preconditions: {},
          };
          const body = JSON.stringify({
            ...base,
            command: legacy ? 'AddInboundCatalogueOption' : 'DraftSalesOrder',
            payload: legacy
              ? { catalogue: 'MATERIAL_TYPE', label: 'P4c synthetic pending' }
              : {
                  customerId,
                  items: [
                    {
                      id: globalThis.crypto.randomUUID(),
                      type: 'COIL',
                      description: 'P4c synthetic pending',
                      demandedKg: '1',
                      allowPartialShipment: false,
                    },
                  ],
                },
          });
          const module = await import(legacy ? '/operator/intent.js' : '/operator/sales-intent.js');
          const intent = legacy
            ? {
                accountId: self.accountId,
                personId: self.personId,
                role: 'ACT-PROC',
                path: '/purchasing/inbound-catalogues',
                body,
              }
            : {
                installationId: self.browser.installationId,
                authorityScopeId: self.browser.authorityScopeId,
                accountId: self.accountId,
                personId: self.personId,
                role: 'ACT-SALES',
                customerId,
                path: '/sales/v1/commands',
                body,
              };
          const cipher = await module[legacy ? 'sealIntent' : 'sealSalesIntent'](
            intent,
            self.browser.recoveryKey,
          );
          globalThis.sessionStorage.setItem(
            legacy ? 'navard-p1-pending-v1' : 'navard-p4b-sales-pending-v1',
            cipher,
          );
        }
        for (const legacy of [false, true]) {
          await cdp.evaluate(
            '(' +
              publishRecovery.toString() +
              ')(' +
              JSON.stringify(legacy) +
              ',' +
              JSON.stringify(refs.customerA) +
              ')',
          );
          await cdp.call('Page.reload', { ignoreCache: true });
          await a.waitFor('#role');
          await a.value('#role', 'ACT-SALES', 'change');
          await a.click('#show-reservation');
          await a.settled();
          await a.selectCustomer(refs.customerA);
          await a.stock(refs.big.orderId);
          await a.clickText('بازبینی درخواست');
          await a.click('#reservation-confirm-request-ack');
          assert.equal(
            await cdp.evaluate("document.getElementById('reservation-confirm-request').disabled"),
            true,
          );
          assert.deepEqual(await control('stats'), before);
          if (legacy) await a.value('#role', 'ACT-PROC', 'change');
          await a.waitFor('#discard');
          await a.click('#discard');
          await a.waitFor('#confirm-discard');
          await a.click('#confirm-discard');
          assert.equal(
            await cdp.evaluate(
              'sessionStorage.getItem(' +
                JSON.stringify(legacy ? 'navard-p1-pending-v1' : 'navard-p4b-sales-pending-v1') +
                ')',
            ),
            null,
          );
          if (legacy) await a.value('#role', 'ACT-SALES', 'change');
          await a.click('#show-reservation');
          await a.settled();
          await a.selectCustomer(refs.customerA);
        }
        assert.deepEqual(await control('stats'), before);
      },
    );
    await check(
      'late private success and late error cannot replace a different customer workspace',
      async () => {
        for (const reject of [false, true]) {
          await a.selectCustomer(refs.customerA);
          await a.detail(dataset.mainReservation);
          await cdp.evaluate("window.__p4cChecks.arm('json','/reservations/v1/detail')");
          await a.click('#reservation-refresh');
          await until(
            () => cdp.evaluate('window.__p4cChecks.reached()'),
            'Actual private read response not held',
          );
          await a.click('#reservation-change-customer');
          await a.settled();
          await a.selectCustomer(refs.customerB);
          await cdp.evaluate('window.__p4cChecks.release(' + reject + ')');
          await delay(60);
          assert.equal((await a.panel()).includes(dataset.mainReservation), false);
          assert.equal((await a.panel()).includes(refs.main.unitId), false);
          assert.equal(await a.visible('#reservation-select-order'), true);
        }
        await a.selectCustomer(refs.customerA);
      },
    );
    await check(
      'keyboard invalid-filter summary focuses and links to the exact field without a read',
      async () => {
        await a.list();
        const queries = (await a.log()).filter((row) =>
          row.path.endsWith('/reservations/v1/query'),
        ).length;
        await a.value('#reservation-order-filter', 'not-a-uuid');
        await cdp.evaluate("document.getElementById('reservation-order-filter').focus()");
        await a.key('Enter', 'Enter', 13);
        assert.equal(await cdp.evaluate('document.activeElement.id'), 'reservation-filter-summary');
        assert.equal(
          await cdp.evaluate("document.getElementById('reservation-filter-summary').hidden"),
          false,
        );
        assert.equal(
          await cdp.evaluate(
            "document.getElementById('reservation-order-filter').getAttribute('aria-describedby')",
          ),
          'reservation-filter-error',
        );
        await a.tabTo('#reservation-filter-summary a');
        await a.key('Enter', 'Enter', 13);
        assert.equal(await cdp.evaluate('document.activeElement.id'), 'reservation-order-filter');
        assert.equal(
          (await a.log()).filter((row) => row.path.endsWith('/reservations/v1/query')).length,
          queries,
        );
        await a.value('#reservation-order-filter', '');
        await a.key('Enter', 'Enter', 13);
        await a.settled();
      },
    );
    await check(
      'held Reservation success and error cannot clear a new role write owner or busy state',
      async () => {
        for (const reject of [false, true]) {
          await a.detail(dataset.mainReservation);
          await cdp.evaluate("window.__p4cChecks.arm('json','/reservations/v1/detail')");
          await a.click('#reservation-refresh');
          await until(() => cdp.evaluate('window.__p4cChecks.reached()'), 'Old role read not held');
          await a.value('#role', 'ACT-PROC', 'change');
          await a.waitFor('#show-catalogues');
          await a.click('#show-catalogues');
          await a.waitFor('#catalogue-form button');
          await cdp.evaluate(
            '(()=>{const original=crypto.subtle.encrypt.bind(crypto.subtle);let release;const promise=new Promise(resolve=>release=resolve);window.__p4cEncrypt={original,reached:false,release};crypto.subtle.encrypt=async(...args)=>{const result=await original(...args);if(!window.__p4cEncrypt.reached){window.__p4cEncrypt.reached=true;await promise;}return result;};})()',
          );
          const before = await control('stats');
          try {
            await a.value('#catalogue-label', 'P4c-overlap-' + randomUUID());
            await a.click('#catalogue-form button');
            await until(
              () => cdp.evaluate('window.__p4cEncrypt.reached'),
              'New authorized role encryption was not held',
            );
            assert.equal(await cdp.evaluate("document.getElementById('role').disabled"), true);
            await cdp.evaluate('window.__p4cChecks.release(' + reject + ')');
            await delay(80);
            assert.equal(await cdp.evaluate("document.getElementById('role').value"), 'ACT-PROC');
            assert.equal(await cdp.evaluate("document.getElementById('role').disabled"), true);
            assert.equal(
              await cdp.evaluate("document.getElementById('catalogue-fields').disabled"),
              true,
            );
            assert.equal(await a.visible('#reservation-panel'), false);
            await cdp.evaluate('window.__p4cEncrypt.release()');
            await until(
              () =>
                cdp.evaluate(
                  "!document.getElementById('role').disabled&&!sessionStorage.getItem('navard-p1-pending-v1')",
                ),
              'New role operation did not resolve',
            );
            const after = await control('stats');
            assert.equal(after.outcomes, before.outcomes + 1);
            assert.equal(after.requests, before.requests);
            assert.equal(after.ledger, before.ledger);
            sessionRaces.push({
              kind: 'role rotation',
              heldActualRead: true,
              injectedTransportError: reject,
              newerWriteBusyPreserved: true,
              newRoleCommandCompletedOnce: true,
              privateReservationCleared: true,
            });
          } finally {
            await cdp.evaluate(
              'crypto.subtle.encrypt=window.__p4cEncrypt.original;delete window.__p4cEncrypt',
            );
          }
          await a.value('#role', 'ACT-SALES', 'change');
          await a.click('#show-reservation');
          await a.settled();
          await a.selectCustomer(refs.customerA);
        }
      },
    );
    await check(
      'logout account replacement and same-account CSRF rotation reject injected late401/403 without consuming new recovery',
      async () => {
        async function publishNewContextIntent(customerId, reservationId) {
          const self = await (
            await globalThis.fetch('/ui-api/identity/session', {
              headers: { 'x-erp-browser': '1' },
            })
          ).json();
          const codec = await import('/operator/reservation-intent.js');
          const body = JSON.stringify({
            command: 'ActivateReservation',
            contract_version: 1,
            idempotency_key: globalThis.crypto.randomUUID(),
            target: { kind: 'reservation', id: reservationId },
            payload: {},
            preconditions: {},
          });
          const intent = {
            installationId: self.browser.installationId,
            authorityScopeId: self.browser.authorityScopeId,
            accountId: self.accountId,
            personId: self.personId,
            role: 'ACT-SALES',
            customerId,
            path: '/reservations/v1/commands',
            body,
          };
          const encrypted = await codec.sealReservationIntent(intent, self.browser.recoveryKey);
          globalThis.sessionStorage.setItem('navard-p4c-reservation-pending-v1', encrypted);
          return encrypted;
        }
        for (const status of [401, 403]) {
          await a.detail(dataset.mainReservation);
          await cdp.evaluate("window.__p4cChecks.arm('headers','/reservations/v1/detail')");
          await a.click('#reservation-refresh');
          await until(
            () => cdp.evaluate('window.__p4cChecks.reached()'),
            'Actual old-session response not held',
          );
          if (status === 401) {
            await a.click('#logout');
            await a.waitFor('#username');
            await a.login('sales.second');
          } else {
            assert.equal(
              await cdp.evaluate(
                `fetch('/ui-api/identity/login',{method:'POST',headers:{'x-erp-browser':'1','content-type':'application/json'},body:JSON.stringify({username:'sales.first',password:${JSON.stringify(salesPassword)}})}).then(response=>response.status)`,
              ),
              200,
            );
            await cdp.evaluate("window.dispatchEvent(new Event('focus'))");
            await a.waitFor('#sales-panel .sales-customers li');
            await a.click('#show-reservation');
            await a.settled();
          }
          await a.selectCustomer(refs.customerA);
          await a.value('#reservation-order-filter', refs.lookup.orderId);
          const cipher = await cdp.evaluate(
            '(' +
              publishNewContextIntent.toString() +
              ')(' +
              JSON.stringify(refs.customerA) +
              ',' +
              JSON.stringify(refs.lookupReservation) +
              ')',
          );
          await cdp.evaluate('window.__p4cChecks.release(false,' + status + ')');
          await delay(80);
          assert.equal(await a.visible('#workspace'), true);
          assert.equal(await a.visible('#login-panel'), false);
          assert.ok(
            await cdp.evaluate(
              "document.getElementById('identity').textContent.includes('" +
                (status === 401 ? 'sales.second' : 'sales.first') +
                "')",
            ),
          );
          assert.equal(
            await cdp.evaluate("document.getElementById('reservation-order-filter').value"),
            refs.lookup.orderId,
          );
          assert.equal(await cdp.evaluate("document.getElementById('role').disabled"), false);
          assert.equal(
            await cdp.evaluate("sessionStorage.getItem('navard-p4c-reservation-pending-v1')"),
            cipher,
          );
          const faults = await cdp.evaluate('window.__p4cChecks.faults');
          const injected = faults.at(-1);
          assert.equal(injected.actualBackendStatus, 200);
          assert.equal(injected.injectedStatus, status);
          sessionRaces.push({
            kind:
              status === 401
                ? 'logout plus account replacement'
                : 'same-account cookie/CSRF rotation',
            actualBackendStatus: 200,
            injectedClientStatus: status,
            backendAuthorizationClaim: false,
            newerWorkspaceAndFilterPreserved: true,
            newContextSyntheticCiphertextPreserved: true,
          });
          // This record was inserted by the fixture and never dispatched. Remove only
          // that exact synthetic ciphertext after its preservation assertion.
          await cdp.evaluate(
            '(()=>{const key="navard-p4c-reservation-pending-v1";if(sessionStorage.getItem(key)!==' +
              JSON.stringify(cipher) +
              ')throw Error("New context intent changed");sessionStorage.removeItem(key);})()',
          );
          if (status === 401) {
            await a.click('#logout');
            await a.waitFor('#username');
            await a.login();
            await a.selectCustomer(refs.customerA);
          } else await a.list();
        }
      },
    );
    await check('RTL semantic table, keyboard focus and44px controls', async () => {
      await a.list();
      assert.equal(await cdp.evaluate('document.documentElement.dir'), 'rtl');
      assert.equal(
        await cdp.evaluate(
          "document.querySelector('#reservation-panel table')?.getAttribute('role')",
        ),
        'table',
      );
      assert.equal(
        await cdp.evaluate(
          "[...document.querySelectorAll('#reservation-panel button')].filter(e=>e.getClientRects().length).every(e=>e.getBoundingClientRect().height>=43)",
        ),
        true,
      );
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
      assert.ok(await cdp.evaluate('document.activeElement?.getClientRects().length>0'));
      await a.detail(dataset.mainReservation);
      await cdp.evaluate(
        "document.querySelector('#reservation-panel dd bdi').scrollIntoView({block:'center'})",
      );
      assert.equal(
        await cdp.evaluate(
          'document.getElementById("reservation-panel").textContent.includes(' +
            JSON.stringify(dataset.mainReservation) +
            ')',
        ),
        true,
      );
      await captureWorkspace('rtl-desktop.png');
    });
    await check(
      '375px and400percent effective reflow preserve identifiers and actions',
      async () => {
        await cdp.call('Emulation.setDeviceMetricsOverride', {
          width: 375,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await a.stock(refs.big.orderId);
        await a.clickText('بازبینی درخواست');
        await assertEssentialReviewFits();
        assert.equal(
          await cdp.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
          true,
        );
        await captureWorkspace('rtl-mobile.png');
        await cdp.call('Emulation.setDeviceMetricsOverride', {
          width: 1440,
          height: 1050,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await cdp.evaluate("document.documentElement.style.zoom='4'");
        await assertEssentialReviewFits();
        assert.equal(
          await cdp.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
          true,
        );
        await captureWorkspace('rtl-zoom.png');
        await cdp.evaluate("document.documentElement.style.zoom='1'");
      },
    );
    await check(
      'Warehouse and Procurement regression navigation remains separate from Reservation',
      async () => {
        await a.value('#role', 'ACT-WH', 'change');
        await a.waitFor('#show-inventory');
        assert.equal(await a.visible('#show-reservation'), false);
        await a.click('#show-inventory');
        await until(
          () => cdp.evaluate("!document.getElementById('inventory-panel').hidden"),
          'Warehouse Inventory unavailable',
        );
        await a.value('#role', 'ACT-PROC', 'change');
        await a.waitFor('#show-register');
        await a.click('#show-register');
        assert.equal(await a.visible('#show-reservation'), false);
        await a.value('#role', 'ACT-SALES', 'change');
        await a.click('#show-reservation');
        await a.settled();
        await a.selectCustomer(refs.customerA);
      },
    );
    await check(
      'current revocation clears private business content and cannot be recovered by stale reads',
      async () => {
        await a.detail(dataset.mainReservation);
        await control('revoke-a');
        await a.click('#reservation-refresh');
        await until(
          () =>
            cdp.evaluate(
              "document.getElementById('reservation-panel').hidden||!document.getElementById('reservation-panel').textContent.includes('" +
                dataset.mainReservation +
                "')",
            ),
          'Revoked private detail remained visible',
        );
        await control('restore-a');
      },
    );
    assert.deepEqual(consoleErrors, [], 'Unexpected runtime browser exceptions');
    const final = await control('stats');
    writeChromiumJson(
      resolve(output, 'chromium.json'),
      JSON.stringify(
        {
          complete: true,
          results,
          navigation,
          chromium: browser.version,
          initial: ready.initial,
          final,
          correctnessFailures: 0,
          limits:
            'Actual composed backend+PG+Chromium; static checks do not claim factory UAT or complete WCAG certification.',
        },
        null,
        2,
      ) + '\n',
    );
  } catch (error) {
    exitCode = 1;
    console.error(error.stack);
    let diagnostics;
    if (cdp && !cdp.closed) {
      try {
        diagnostics = await cdp.evaluate(
          "({message:document.getElementById('message')?.textContent,panel:document.getElementById('reservation-panel')?.innerText,role:document.getElementById('role')?.value,receiving:{visible:!!document.getElementById('receiving-panel')?.getClientRects().length,text:document.getElementById('receiving-panel')?.innerText,selects:[...document.querySelectorAll('#receiving-panel select')].map(e=>({id:e.id,value:e.value,disabled:e.disabled,required:e.required,options:[...e.options].map(o=>({value:o.value,label:o.textContent}))}))},active:document.activeElement?.id,activeDisabled:document.activeElement?.disabled,ackChecked:document.getElementById('reservation-confirm-request-ack')?.checked,keys:window.__p4cChecks?.keys,requests:window.__p4cChecks?.log.map(row=>({path:row.path,status:row.status,command:row.input?.command,targetState:row.value?.result?.target_state}))})",
        );
        diagnostics.commandState = await cdp.evaluate(
          "({roleBusy:document.getElementById('role')?.disabled,pending:{reservation:!!sessionStorage.getItem('navard-p4c-reservation-pending-v1'),sales:!!sessionStorage.getItem('navard-p4b-sales-pending-v1'),procurement:!!sessionStorage.getItem('navard-p1-pending-v1')},confirmControls:[...document.querySelectorAll('#reservation-panel [id^=reservation-confirm-]')].map(e=>({id:e.id,checked:e.checked,disabled:e.disabled})),responses:window.__p4cChecks?.log.filter(row=>row.path.endsWith('/reservations/v1/commands')).map(row=>({status:row.status,input:row.input,value:row.value}))})",
        );
      } catch {
        /* Retain the primary failure if the isolated browser closed. */
      }
    }
    writeChromiumJson(
      resolve(output, 'chromium.json'),
      JSON.stringify(
        { complete: false, results, navigation, error: error.stack, consoleErrors, diagnostics },
        null,
        2,
      ) + '\n',
    );
  } finally {
    writeFileSync(
      resolve(output, 'session-races.json'),
      JSON.stringify(
        {
          cases: sessionRaces,
          scope:
            'Real backend responses held by browser-side network instrumentation; injected401/403 are explicitly client faults, not backend authorization evidence. Synthetic ciphertext used for preservation checks was not dispatched.',
        },
        null,
        2,
      ) + '\n',
    );
    if (browser)
      await browser.close().catch((error) => {
        exitCode = 1;
        console.error(error.message);
      });
    if (fixture) {
      try {
        if (fixture.exitCode === null && fixture.signalCode === null) {
          await control('stop');
          fixture.stdin.end();
        }
        assert.equal(await waitExit(fixture, 15000), 0);
      } catch (error) {
        console.error('Known fixture shutdown failed: ' + error.message);
        fixture.kill();
        exitCode = 1;
      }
    }
    appendFileSync(resolve(output, 'browser-fixture.log'), fixtureLines.join('\n') + '\n');
  }
  if (exitCode) process.exitCode = exitCode;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await runChromium();
