'use strict';

/*
 * Real headless Chromium audit for Flag Call.
 *
 * Launches a real Chromium (Playwright's headless shell if present,
 * Google Chrome otherwise) with a debugging port, drives it over the
 * DevTools protocol using Node's built in WebSocket (no dependencies),
 * and audits index.html at two viewports: 1440x900 desktop and 390x844
 * mobile. For each viewport it counts console errors, uncaught page
 * errors, external network requests, and horizontal overflow, and it
 * runs the in page self test suite inside the real browser.
 *
 * Process hygiene: the WebSocket and the browser are closed in a
 * finally block no matter what fails. Run via npm run test:audit.
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PAGE_URL = process.env.FC_PAGE || ('file://' + path.join(ROOT, 'index.html'));

function playwrightChromeCandidates(home, platform, arch) {
  home = home || os.homedir();
  platform = platform || process.platform;
  arch = arch || process.arch;
  let cacheRoot = null;
  let leaf = null;
  if (platform === 'linux' && arch === 'x64') {
    cacheRoot = path.join(home, '.cache', 'ms-playwright');
    leaf = 'chrome-headless-shell-linux64/chrome-headless-shell';
  } else if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) {
    cacheRoot = path.join(home, 'Library', 'Caches', 'ms-playwright');
    leaf = 'chrome-headless-shell-mac-' + arch + '/chrome-headless-shell';
  }
  if (!cacheRoot || !leaf) { return []; }
  let entries = [];
  try { entries = fs.readdirSync(cacheRoot, { withFileTypes: true }); } catch (e) { return []; }
  return entries
    .filter(function (entry) { return entry.isDirectory() && entry.name.startsWith('chromium_headless_shell-'); })
    .sort(function (a, b) { return Number(b.name.replace(/\D+/g, '')) - Number(a.name.replace(/\D+/g, '')); })
    .map(function (entry) { return path.join(cacheRoot, entry.name, leaf); });
}

function executableFile(p) {
  try {
    const stat = fs.statSync(p);
    if (!stat.isFile()) { return false; }
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch (e) {
    return false;
  }
}

function chromeCandidates(env, home, platform, arch) {
  env = env || process.env;
  return [
    env.CHROME_BIN,
    env.CHROME_PATH,
    ...playwrightChromeCandidates(home, platform, arch),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium'
  ].filter(Boolean);
}

function findChrome(candidates) {
  for (const p of candidates || chromeCandidates()) {
    if (executableFile(p)) { return p; }
  }
  return null;
}

function waitForFile(file, ms, failure) {
  const deadline = Date.now() + ms;
  return new Promise(function (resolve, reject) {
    const tick = function () {
      const err = failure && failure();
      if (err) { return reject(new Error('Chromium failed to launch: ' + err.message)); }
      if (fs.existsSync(file) && fs.statSync(file).size > 0) { return resolve(true); }
      if (Date.now() > deadline) { return reject(new Error('timed out waiting for ' + file)); }
      setTimeout(tick, 40);
    };
    tick();
  });
}

function httpJson(url) {
  return new Promise(function (resolve, reject) {
    fetch(url).then(function (r) { return r.json(); }).then(resolve, reject);
  });
}

// Minimal DevTools protocol client over the built in WebSocket.
function cdpConnect(wsUrl) {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    const events = [];
    let nextId = 1;
    const listeners = [];
    ws.onopen = function () {
      resolve({
        send: function (method, params, sessionId) {
          const id = nextId;
          nextId += 1;
          const msg = { id: id, method: method, params: params || {} };
          if (sessionId) { msg.sessionId = sessionId; }
          return new Promise(function (res, rej) {
            pending.set(id, { res: res, rej: rej });
            ws.send(JSON.stringify(msg));
          });
        },
        onEvent: function (fn) { listeners.push(fn); },
        events: events,
        close: function () { try { ws.close(); } catch (e) { /* already closed */ } }
      });
    };
    ws.onerror = function (e) { reject(new Error('websocket error')); };
    ws.onmessage = function (m) {
      let data;
      try { data = JSON.parse(m.data); } catch (e) { return; }
      if (data.id && pending.has(data.id)) {
        const p = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) { p.rej(new Error(data.error.message)); } else { p.res(data.result); }
      } else if (data.method) {
        events.push(data);
        listeners.forEach(function (fn) { fn(data); });
      }
    };
  });
}

async function auditViewport(cdp, sessionId, width, height, mobile) {
  const errors = { console: [], page: [], log: [], external: [] };
  let active = true;
  const onEvent = function (data) {
    if (!active) { return; }
    if (data.method === 'Runtime.consoleAPICalled' &&
        (data.params.type === 'error' || data.params.type === 'assert')) {
      errors.console.push(data.params.args.map(function (a) {
        return a.value !== undefined ? a.value : a.description;
      }).join(' '));
    }
    if (data.method === 'Runtime.exceptionThrown') {
      const d = data.params.exceptionDetails;
      errors.page.push((d.exception && d.exception.description) || d.text);
    }
    if (data.method === 'Log.entryAdded' && data.params.entry.level === 'error' &&
        data.params.entry.source !== 'network') {
      errors.log.push(data.params.entry.text);
    }
    if (data.method === 'Network.requestWillBeSent') {
      const u = data.params.request.url;
      if (!/^(file:|data:|about:|blob:)/.test(u)) { errors.external.push(u); }
    }
  };
  cdp.onEvent(onEvent);

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: width, height: height, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile
  }, sessionId);
  const loaded = new Promise(function (resolve) {
    const timer = setTimeout(resolve, 8000);
    cdp.onEvent(function (data) {
      if (data.method === 'Page.loadEventFired') { clearTimeout(timer); resolve(); }
    });
  });
  await cdp.send('Page.navigate', { url: PAGE_URL }, sessionId);
  await loaded;
  await new Promise(function (resolve) { setTimeout(resolve, 400); });

  const evalExpr = async function (expr) {
    const r = await cdp.send('Runtime.evaluate', {
      expression: expr, returnByValue: true, awaitPromise: true
    }, sessionId);
    if (r.exceptionDetails) {
      throw new Error('evaluate failed for [' + expr.slice(0, 60) + ']: ' +
        JSON.stringify(r.exceptionDetails));
    }
    return r.result.value;
  };

  const ready = await evalExpr('document.readyState + "|" + location.href');
  const overflowX = await evalExpr(
    'document.documentElement.scrollWidth > document.documentElement.clientWidth || ' +
    '(document.body && document.body.scrollWidth > document.documentElement.clientWidth)');
  const labOk = await evalExpr(
    '!!document.querySelector("#lab-chart svg") && ' +
    '!!document.querySelector("#lab-bars svg") && ' +
    '!!document.querySelector("#lab-table table")');
  const selfTest = await evalExpr(
    'typeof FlagCallLab !== "undefined" ? FlagCallLab.selfTests() : null');
  const gameOk = await evalExpr(
    'document.querySelectorAll(".preset").length === 8 && ' +
    'document.querySelectorAll("#schedule-list li").length > 0 && ' +
    'document.getElementById("tier-name").textContent.length > 0');

  let culprits = [];
  if (overflowX) {
    culprits = await evalExpr(
      'Array.from(document.querySelectorAll("body *")).filter(function (el) {' +
      ' return el.namespaceURI !== "http://www.w3.org/2000/svg" && ' +
      'el.scrollWidth > document.documentElement.clientWidth; })' +
      '.sort(function (a, b) { return a.scrollWidth - b.scrollWidth; }).slice(0, 8)' +
      '.map(function (el) { return el.tagName + (el.id ? "#" + el.id : "") + "." + ' +
      '(el.className && el.className.baseVal !== undefined ? "svg" : String(el.className).split(" ")[0]) + ' +
      '"=" + el.scrollWidth; })');
  }
  active = false;
  return { errors: errors, overflowX: overflowX, labOk: labOk, selfTest: selfTest,
    gameOk: gameOk, culprits: culprits };
}

function chromeLaunchArgs(profile) {
  return [
    '--headless=new',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-gpu',
    '--disable-extensions',
    '--mute-audio',
    '--hide-scrollbars',
    'about:blank'
  ];
}

function auditRuntimeError(globals) {
  globals = globals || globalThis;
  if (typeof globals.fetch !== 'function' || typeof globals.WebSocket !== 'function') {
    return 'headless audit: built in fetch and WebSocket are required; use Node 22.4 or newer';
  }
  return null;
}

function spawnAuditChrome(chrome, profile, spawnImpl) {
  return (spawnImpl || spawn)(chrome, chromeLaunchArgs(profile), { stdio: ['ignore', 'ignore', 'pipe'] });
}

function stopChrome(proc) {
  return new Promise(function (resolve) {
    if (!proc) { return resolve(); }
    let done = false;
    const finish = function () { if (!done) { done = true; resolve(); } };
    const timer = setTimeout(function () {
      try { proc.kill('SIGKILL'); } catch (e) { /* already dead */ }
      finish();
    }, 2500);
    if (typeof proc.once === 'function') {
      proc.once('exit', function () { clearTimeout(timer); finish(); });
      proc.once('close', function () { clearTimeout(timer); finish(); });
    }
    try { proc.kill('SIGTERM'); } catch (e) { clearTimeout(timer); finish(); }
  });
}

async function startChrome(chrome, spawnImpl) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'flagcall-audit-'));
  const portFile = path.join(profile, 'DevToolsActivePort');
  let proc = null;
  try {
    proc = spawnAuditChrome(chrome, profile, spawnImpl);
    if (!proc || typeof proc.on !== 'function') { throw new Error('browser child process was not created'); }
    let spawnError = null;
    let earlyExit = null;
    proc.on('error', function (err) { spawnError = err; });
    proc.on('exit', function (code, signal) {
      if (!fs.existsSync(portFile)) { earlyExit = new Error('browser exited before DevTools startup (code ' + code + ', signal ' + signal + ')'); }
    });
    if (!proc.stderr || typeof proc.stderr.on !== 'function') { throw new Error('browser stderr pipe unavailable'); }
    const chromeStderr = [];
    proc.stderr.on('data', function (d) { chromeStderr.push(String(d)); });
    await waitForFile(portFile, 15000, function () { return spawnError || earlyExit; });
    return { proc: proc, profile: profile, portFile: portFile, chromeStderr: chromeStderr };
  } catch (err) {
    if (proc) { await stopChrome(proc); }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* temp dir */ }
    throw err;
  }
}

async function main() {
  const runtimeError = auditRuntimeError(globalThis);
  if (runtimeError) {
    console.error(runtimeError);
    process.exit(1);
  }
  const candidates = chromeCandidates().filter(executableFile);
  if (candidates.length === 0) {
    console.error('headless audit: no executable Chromium binary found');
    process.exit(1);
  }
  let startup = null;
  let startupError = null;
  for (const candidate of candidates) {
    try {
      startup = await startChrome(candidate);
      break;
    } catch (err) {
      startupError = err;
    }
  }
  if (!startup) {
    console.error('headless audit: no Chromium binary started successfully' + (startupError ? ': ' + startupError.message : ''));
    process.exit(1);
  }
  const profile = startup.profile;
  const portFile = startup.portFile;
  const proc = startup.proc;
  const chromeStderr = startup.chromeStderr;

  let cdp = null;
  const results = [];
  try {
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
    const version = await httpJson('http://127.0.0.1:' + port + '/json/version');
    cdp = await cdpConnect(version.webSocketDebuggerUrl);

    const target = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const attached = await cdp.send('Target.attachToTarget', {
      targetId: target.targetId, flatten: true
    });
    const sessionId = attached.sessionId;
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Log.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);

    const viewports = [
      { name: 'desktop 1440x900', w: 1440, h: 900, mobile: false },
      { name: 'mobile 390x844', w: 390, h: 844, mobile: true }
    ];
    for (const v of viewports) {
      results.push(Object.assign({ name: v.name },
        await auditViewport(cdp, sessionId, v.w, v.h, v.mobile)));
    }
  } finally {
    if (cdp) { cdp.close(); }
    await stopChrome(proc);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* temp dir */ }
  }

  let checks = 0;
  let failed = 0;
  function report(cond, msg) {
    checks += 1;
    if (!cond) { failed += 1; }
    console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg);
  }

  for (const r of results) {
    console.log('[' + r.name + ']');
    report(r.errors.console.length === 0,
      'console errors: ' + r.errors.console.length + (r.errors.console[0] ? ' (' + r.errors.console[0] + ')' : ''));
    report(r.errors.page.length === 0,
      'uncaught page errors: ' + r.errors.page.length + (r.errors.page[0] ? ' (' + r.errors.page[0] + ')' : ''));
    report(r.errors.log.length === 0,
      'browser log errors: ' + r.errors.log.length + (r.errors.log[0] ? ' (' + r.errors.log[0] + ')' : ''));
    report(r.errors.external.length === 0,
      'external network requests: ' + r.errors.external.length +
      (r.errors.external[0] ? ' (' + r.errors.external[0] + ')' : ''));
    report(r.overflowX === false, 'horizontal page overflow: none' +
      (r.culprits && r.culprits.length ? ' [wide: ' + r.culprits.join(', ') + ']' : ''));
    report(r.gameOk === true, 'the game itself renders: presets, schedule, tier chip');
    report(r.labOk === true, 'the audit lab renders: both SVG charts and the comparison table');
    report(r.selfTest && r.selfTest.ok === true,
      'in page self tests: ' + (r.selfTest ? r.selfTest.passed + '/' + r.selfTest.total + ' pass' : 'unavailable'));
  }

  console.log('headless audit: ' + checks + ' checks, ' + failed + ' failed' +
    (chromeStderr.length ? ' (chromium stderr captured ' + chromeStderr.length + ' chunks)' : ''));
  process.exit(failed === 0 ? 0 : 1);
}

if (require.main === module) {
  main().catch(function (e) {
    console.error('headless audit crashed: ' + e.message);
    process.exit(1);
  });
}

module.exports = {
  auditRuntimeError: auditRuntimeError,
  chromeCandidates: chromeCandidates,
  chromeLaunchArgs: chromeLaunchArgs,
  executableFile: executableFile,
  findChrome: findChrome,
  spawnAuditChrome: spawnAuditChrome,
  startChrome: startChrome
};
