'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const E = require('../js/engine.js');
const L = require('../js/lab.js');
const audit = require('../scripts/headless-audit.js');

function signedExport(brief) {
  return JSON.stringify({
    format: L.BRIEF_FORMAT_JSON,
    digestAlgorithm: 'SHA-256 test wrapper',
    digest: L.digestBrief(brief),
    brief: brief
  });
}

test('null and blank weather fields fail toward the protective Danger reading', () => {
  const nullInputs = { tempF: null, humidityPct: null, solarWm2: null, windMph: null };
  const blankInputs = { tempF: '', humidityPct: '', solarWm2: '', windMph: '' };
  assert.equal(E.tierForInputs(nullInputs), 4);
  assert.equal(E.tierForInputs(blankInputs), 4);
  assert.equal(E.tierForInputs({ tempF: false, humidityPct: false, solarWm2: false, windMph: false }), 4);
});

test('null blank and boolean calls never masquerade as exact flags', () => {
  for (const bad of [null, '', false]) {
    assert.deepEqual(E.scoreCall(bad, 0), { points: 0, quality: 'critical', unsafe: true });
  }
  assert.deepEqual(E.scoreCall('0', 0), { points: 100, quality: 'exact', unsafe: false });
});

test('canonicalJson follows JSON undefined and non finite number rules', () => {
  assert.equal(L.canonicalJson({ a: undefined, b: 1 }), '{"b":1}');
  assert.equal(L.canonicalJson([undefined, NaN, Infinity, -Infinity]), '[null,null,null,null]');
  assert.equal(L.canonicalJson({ nested: { gone: undefined, kept: 2 } }), '{"nested":{"kept":2}}');
});

test('csvCell neutralizes whitespace prefixed spreadsheet formulas', () => {
  for (const input of [' =cmd', '\t=cmd', '\n=cmd', '  +2+3', ' -10', ' @lookup']) {
    const cell = L.csvCell(input);
    assert.equal(cell[1], "'", `cell for ${JSON.stringify(input)} must open as text`);
  }
});

test('text audit verification rejects unauthenticated content after the digest', () => {
  const brief = L.buildBrief(0, 'regression-test');
  for (const exporter of [L.exportCsv, L.exportMarkdown]) {
    const clean = exporter(brief);
    assert.equal(L.verifyExport(clean).ok, true, 'clean export must still verify');
    assert.equal(L.verifyExport(clean + 'unauthenticated trailing row\n').ok, false);
  }
});

test('replay verification rejects incomplete scenario coverage', () => {
  const brief = L.buildBrief(0, 'regression-test');
  const stripped = Object.assign({}, brief, { scenarios: brief.scenarios.slice(0, 1) });
  assert.equal(L.verifyExport(signedExport(stripped)).ok, false);
});

test('replay verification rejects malformed payloads without throwing', () => {
  const brief = L.buildBrief(0, 'regression-test');
  const malformed = Object.assign({}, brief, { scenarios: [{ id: 'gulf-surge' }] });
  let result = null;
  assert.doesNotThrow(() => { result = L.verifyExport(signedExport(malformed)); });
  assert.equal(result.ok, false);
});

test('replay verification rejects fractional stress shifts outside the export schema', () => {
  const brief = L.buildBrief(6, 'regression-test');
  const shifted = Object.assign({}, brief, { shiftF: 5.7 });
  assert.equal(L.verifyExport(signedExport(shifted)).ok, false);
});

test('replay verification checks every published quality count', () => {
  const brief = L.buildBrief(0, 'regression-test');
  const edited = JSON.parse(JSON.stringify(brief));
  const row = edited.scenarios[0].policies.find((p) => p.undercall > 0 || p.critical > 0) || edited.scenarios[0].policies[1];
  if (row.undercall > 0) {
    row.undercall -= 1;
    row.critical += 1;
  } else {
    row.critical -= 1;
    row.undercall += 1;
  }
  assert.equal(L.verifyExport(signedExport(edited)).ok, false);
});

test('csvCell neutralizes invisible Unicode formula prefixes and preserves numeric negative shifts', () => {
  for (const input of ['\u200b=1+1', '\u00a0+2', ' =3', '\u061c@sum', '\tx']) {
    const escaped = L.csvCell(input);
    assert.equal(escaped.charAt(1), "'", input);
  }
  assert.equal(L.csvCell(-20), '"-20"');
});

test('headless audit always launches Chromium in headless mode', async () => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const profile = path.join(os.tmpdir(), 'flagcall-test-profile');
  const fakeProc = { stderr: { on() {} }, on() {}, kill() {} };
  let seen = null;
  const returned = audit.spawnAuditChrome(chrome, profile, function (command, args, options) {
    seen = { command, args, options };
    return fakeProc;
  });
  assert.equal(returned, fakeProc);
  assert.equal(seen.command, chrome);
  assert.deepEqual(seen.args, audit.chromeLaunchArgs(profile));
  assert.equal(seen.args[0], '--headless=new');
  assert.ok(seen.args.includes('--mute-audio'));
  assert.ok(seen.args.includes('--user-data-dir=' + profile));
  assert.equal(seen.args[seen.args.length - 1], 'about:blank');
  assert.deepEqual(seen.options, { stdio: ['ignore', 'ignore', 'pipe'] });
  const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'headless-audit.js'), 'utf8');
  assert.match(source, /spawnAuditChrome\(chrome, profile, spawnImpl\)/);
  assert.match(source, /auditRuntimeError\(globalThis\)/);
  assert.match(source, /for \(const candidate of candidates\)/);
  await assert.rejects(
    audit.startChrome('/definitely/missing/browser', function () { throw new Error('sync launch failure'); }),
    /sync launch failure/
  );
});

test('headless audit discovers host Chromium executables and checks its Node runtime clearly', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'flagcall-cache-'));
  fs.mkdirSync(path.join(home, '.cache', 'ms-playwright', 'chromium_headless_shell-1200'), { recursive: true });
  fs.mkdirSync(path.join(home, 'Library', 'Caches', 'ms-playwright', 'chromium_headless_shell-1200'), { recursive: true });
  const linux = audit.chromeCandidates({}, home, 'linux', 'x64');
  const macArm = audit.chromeCandidates({}, home, 'darwin', 'arm64');
  assert.ok(linux.some((p) => p.includes('chrome-headless-shell-linux64/chrome-headless-shell')));
  assert.ok(!linux.some((p) => p.includes('chrome-headless-shell-mac-')));
  assert.ok(macArm.some((p) => p.includes('chrome-headless-shell-mac-arm64/chrome-headless-shell')));
  assert.ok(!macArm.some((p) => p.includes('chrome-headless-shell-linux64')));
  assert.equal(audit.chromeCandidates({}, home, 'darwin', 'x64').some((p) => p.includes('mac-arm64')), false);
  fs.rmSync(home, { recursive: true, force: true });
  assert.match(audit.auditRuntimeError({ fetch() {} }), /WebSocket are required; use Node 22\.4 or newer/);
  assert.equal(audit.auditRuntimeError({ fetch() {}, WebSocket() {} }), null);

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'flagcall-bin-'));
  try {
    const executable = path.join(scratch, 'chrome');
    const directory = path.join(scratch, 'chrome-dir');
    fs.writeFileSync(executable, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    fs.mkdirSync(directory);
    assert.equal(audit.executableFile(executable), true);
    assert.equal(audit.executableFile(directory), false);
    assert.equal(audit.findChrome([directory, executable]), executable);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test('npm test uses portable Node test discovery', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.test, 'node --test');
  assert.ok(!/tests\/\s*$/.test(pkg.scripts.test), 'the default script must not pass a bare tests directory');
});

test('README regression-test counts agree with the live file', () => {
  const here = fs.readFileSync(__filename, 'utf8');
  const liveCount = (here.match(/^test\(/gm) || []).length;
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.match(readme, new RegExp('tests/revamp-regression\\.test\\.js`: ' + liveCount + ' targeted regression tests'));
  assert.match(readme, new RegExp('tests/revamp-regression\\.test\\.js ' + liveCount + ' targeted regression tests'));
});
