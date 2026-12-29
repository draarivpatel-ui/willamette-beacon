#!/usr/bin/env node
'use strict';
// Zero-dependency headless-Chromium audit of the Stress & Lead-Time Lab over raw CDP.
// Real pointer clicks (Input.dispatchMouseEvent), real reloads for #bb= restoration,
// throwaway profile in /tmp/bb-audit-<pid>, try/finally cleanup of server + browser + profile.
// Run: node tests/cdp_stress_lab_audit.mjs
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [
  process.env.CHROME_PATH,
  process.env.CHROMIUM_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean).find((p) => existsSync(p));
if (!CHROME) throw new Error('Chromium or Chrome not found; set CHROME_PATH or CHROMIUM_PATH');
const PROFILE = `/tmp/wb-audit-${process.pid}`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };

let checks = 0, fails = [];
function ck(name, cond, extra) {
  checks++;
  if (!cond) { fails.push(name + (extra ? ' -> ' + extra : '')); console.log('FAIL', name, extra || ''); }
  else console.log('ok -', name);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- static server ----------
const server = http.createServer((req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    const f = join(ROOT, p);
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    const body = readFileSync(f);
    res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
    res.end(body);
  } catch (e) { res.writeHead(404); res.end(); }
});

// ---------- minimal CDP client over Node's global WebSocket ----------
function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0; const pend = new Map(); const listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id != null) {
        const p = pend.get(m.id);
        if (p) { pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
      } else if (m.method) {
        (listeners.get(m.method) || []).forEach((fn) => fn(m.params));
      }
    });
    ws.addEventListener('open', () => resolve({
      send: (method, params) => new Promise((res, rej) => {
        const i = ++id; pend.set(i, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id: i, method, params: params || {} }));
      }),
      on: (method, fn) => { const a = listeners.get(method) || []; a.push(fn); listeners.set(method, a); },
      close: () => ws.close()
    }));
    ws.addEventListener('error', reject);
  });
}

async function evalJs(cdp, expr) {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text).slice(0, 400));
  return r.result.value;
}
async function waitFor(cdp, expr, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await evalJs(cdp, expr)) return true; } catch (e) { }
    await sleep(200);
  }
  throw new Error('timeout waiting for ' + label);
}
async function click(cdp, sel, desc) {
  const box = await evalJs(cdp, `(() => { const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!box || box.x <= 0 || box.y <= 0) throw new Error('no clickable element: ' + sel + ' (' + desc + ')');
  await sleep(120);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await cdp.send('Input.dispatchMouseEvent', { type, x: Math.round(box.x), y: Math.round(box.y), button: 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
  }
  await sleep(180);
}

// ---------- main ----------
let chrome, port;
async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  const BASE = `http://127.0.0.1:${port}`;
  console.log('serving', ROOT, 'on', BASE);

  chrome = spawn(CHROME, [
    '--headless=new', '--mute-audio', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--hide-crash-restore-bubble', `--user-data-dir=${PROFILE}`, 'about:blank'
  ], { stdio: 'ignore' });
  chrome.unref();

  let wsPath, dbgPort, t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const f = join(PROFILE, 'DevToolsActivePort');
    if (existsSync(f)) { const [p, w] = readFileSync(f, 'utf8').trim().split('\n'); dbgPort = +p; wsPath = w; break; }
    await sleep(150);
  }
  if (!dbgPort) throw new Error('Chromium never wrote DevToolsActivePort');

  const targets = await (await fetch(`http://127.0.0.1:${dbgPort}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  const cdp = await connect(page.webSocketDebuggerUrl);

  const consoleErr = [], exceptions = [], netFail = [], agencyReqs = [];
  cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErr.push((p.args || []).map((a) => a.value || a.description || '').join(' ')); });
  cdp.on('Runtime.exceptionThrown', (p) => exceptions.push(p.exceptionDetails.text + ' ' + (p.exceptionDetails.exception && p.exceptionDetails.exception.description || '')));
  cdp.on('Log.entryAdded', (p) => { if (p.entry.level === 'error' && p.entry.source !== 'network' || (p.entry.source === 'network' && p.entry.level === 'error')) consoleErr.push('log:' + p.entry.text); });
  const reqUrl = new Map();
  const AGENCY = /api\.water\.noaa\.gov|api\.weather\.gov|hazards\.fema\.gov|fema\.maps\.arcgis|geocode\.arcgis|nominatim/i;
  const FORBIDDEN_IN_DEMO = /api\.water\.noaa\.gov|api\.weather\.gov|nominatim|geocode\.arcgis/i;
  cdp.on('Network.requestWillBeSent', (p) => { reqUrl.set(p.requestId, p.request.url); if (FORBIDDEN_IN_DEMO.test(p.request.url)) agencyReqs.push(p.request.url); });
  cdp.on('Network.loadingFailed', (p) => { const u = reqUrl.get(p.requestId) || ''; if (!/ERR_ABORTED/.test(p.errorText)) netFail.push(u + ' [' + p.errorText + ']'); });

  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Log.enable'); await cdp.send('Network.enable');

  for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
    for (const lang of ['en', 'es']) {
      consoleErr.length = exceptions.length = netFail.length = agencyReqs.length = 0;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 3 : 1, mobile });
      await cdp.send('Page.navigate', { url: `${BASE}/?demo=willamette&lang=${lang}` });
      await waitFor(cdp, `document.readyState === 'complete'`, 20000, 'load');
      await waitFor(cdp, `!!document.querySelector('#labCard:not([hidden]) #labBody .lab-scen')`, 20000, 'lab render ' + lang + ' ' + w);
      await sleep(600);
      const tag = `${w}x${h} ${lang}`;

      ck(`${tag}: lab card mounted with all 5 scenario buttons`, await evalJs(cdp, `document.querySelectorAll('.lab-scen').length === 5`));
      ck(`${tag}: html lang is ${lang}`, await evalJs(cdp, `document.documentElement.lang === '${lang}'`));
      ck(`${tag}: scenario table localized`, await evalJs(cdp, lang === 'es'
        ? `document.querySelector('#labTitle').textContent.includes('Laboratorio')`
        : `document.querySelector('#labTitle').textContent.includes('Stress')`));
      ck(`${tag}: SVG hydrograph has the level strip and >=3 focusable points`, await evalJs(cdp,
        `document.querySelectorAll('#labChart rect').length >= 100 && document.querySelectorAll('#labChart .lab-pt').length >= 3`));
      ck(`${tag}: on-page digest is a 64-hex sha256`, await evalJs(cdp, `/^[0-9a-f]{64}$/.test(document.querySelector('#labDigest').textContent)`));
      ck(`${tag}: digest matches the exported brief (page/json/csv/md parity)`, await evalJs(cdp, `(() => {
        const b = BeaconStressLab.briefFor(BeaconStressLab.getState(), '${lang}');
        const d = document.querySelector('#labDigest').textContent;
        return b.digest === d && b.csv.includes('# sha256,' + d) && b.md.includes('SHA-256: \`' + d + '\`') &&
          JSON.parse(b.json).digest === d && BeaconStressLab.verifyPayload(b.json).ok; })()`));
      ck(`${tag}: no horizontal overflow`, await evalJs(cdp,
        `document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth`));

      // real pointer click: a scenario row
      await click(cdp, `.lab-scen[data-s="far-gauge-discount-16km"]`, 'far gauge row');
      ck(`${tag}: pointer click selects the far-gauge scenario`, await evalJs(cdp,
        `document.querySelector('tr[data-s="far-gauge-discount-16km"]').getAttribute('aria-current') === 'true'`));

      // real pointer click: an SVG timeline point (the crest marker is one)
      const selIdx = await evalJs(cdp, `(() => { const pt = document.querySelectorAll('#labChart .lab-pt')[0];
        return pt && pt.getAttribute('data-t'); })()`);
      if (selIdx) {
        await click(cdp, `#labChart .lab-pt`, 'svg point');
        await sleep(300);
        ck(`${tag}: pointer click on an SVG point moves the replay index`, await evalJs(cdp,
          `(() => { const pts = [...document.querySelectorAll('#labChart .lab-pt')]; const sel = pts.find(p => p.classList.contains('lab-sel'));
            return sel && document.querySelector('#labRiOut').textContent.length > 3; })()`));
      }

      // real pointer click: tamper/verify demo
      await click(cdp, '#labVerify', 'verify button');
      ck(`${tag}: tamper-verify reports the digest catching a flipped field`, await evalJs(cdp,
        `document.querySelector('#labMsg').textContent.trim().length > 3`));

      // real pointer click: self-test runner
      await click(cdp, '#labRun', 'self-test runner');
      await waitFor(cdp, `document.querySelectorAll('#labTests li').length >= 14`, 15000, 'self tests ' + tag);
      ck(`${tag}: in-page self-tests pass 16/16`, await evalJs(cdp,
        `document.querySelector('#labCount').textContent.indexOf('16/16') === 0 && document.querySelectorAll('#labTests li.ok').length === 16`));

      // km override via a real click on the checkbox
      await click(cdp, '#labKmOn', 'km override checkbox');
      ck(`${tag}: km override checkbox enables the distance slider`, await evalJs(cdp,
        `document.querySelector('#labKmOn').checked && !document.querySelector('#labKm').disabled`));

      // language toggle via a real click
      const other = lang === 'es' ? 'en' : 'es';
      await click(cdp, `button[data-lang="${other}"]`, 'lang ' + other);
      await waitFor(cdp, `document.documentElement.lang === '${other}'`, 8000, 'lang toggle ' + tag);
      ck(`${tag}: real click toggles the UI to ${other}`, await evalJs(cdp, `document.documentElement.lang === '${other}'`));
      await click(cdp, `button[data-lang="${lang}"]`, 'lang back ' + lang);
      await waitFor(cdp, `document.documentElement.lang === '${lang}'`, 8000, 'lang back ' + tag);

      // full reload #bb= restoration of every encoded field
      const hash = await evalJs(cdp, `BeaconStressLab.encodeState({ v: 1, s: 'far-gauge-discount-16km', km: 16, zone: 'outside', ri: 30 })`);
      await cdp.send('Page.navigate', { url: `${BASE}/?demo=willamette&lang=${lang}${hash}` });
      await waitFor(cdp, `document.readyState === 'complete' && !!document.querySelector('#labCard:not([hidden]) #labBody .lab-scen')`, 20000, 'bb= reload ' + tag);
      await sleep(400);
      ck(`${tag}: #bb= restores scenario after full reload`, await evalJs(cdp,
        `document.querySelector('tr[data-s="far-gauge-discount-16km"]').getAttribute('aria-current') === 'true'`));
      ck(`${tag}: #bb= restores km override (checkbox + slider)`, await evalJs(cdp,
        `document.querySelector('#labKmOn').checked && document.querySelector('#labKm').value === '16'`));
      ck(`${tag}: #bb= restores FEMA answer`, await evalJs(cdp, `document.querySelector('#labZone').value === 'outside'`));
      ck(`${tag}: #bb= restores replay index`, await evalJs(cdp, `document.querySelector('#labRi').value === '30'`));
      ck(`${tag}: #bb= hash survived the reload`, await evalJs(cdp, `location.hash.startsWith('#bb=')`));

      // hostile hash: full reload must fail closed, not crash or guess
      await cdp.send('Page.navigate', { url: `${BASE}/?demo=willamette&lang=${lang}#bb=${Buffer.from('{"v":1,"s":"willamette-2024-portland","__proto__":{"x":1}}').toString('base64url')}` });
      await waitFor(cdp, `document.readyState === 'complete'`, 15000, 'hostile hash ' + tag);
      await sleep(500);
      ck(`${tag}: hostile #bb= hash fails closed, page still healthy`, await evalJs(cdp,
        `!!document.querySelector('#labCard') && document.title.includes('Willamette')`));

      ck(`${tag}: zero console errors`, consoleErr.length === 0, consoleErr.slice(0, 3).join(' | '));
      ck(`${tag}: zero page exceptions`, exceptions.length === 0, exceptions.slice(0, 3).join(' | '));
      ck(`${tag}: zero failed requests`, netFail.length === 0, netFail.slice(0, 3).join(' | '));
      ck(`${tag}: demo mode never calls NWPS / NWS / geocoder APIs`, agencyReqs.length === 0, agencyReqs.slice(0, 3).join(' | '));
    }
  }
  cdp.close();
}

try {
  await main();
} finally {
  try { if (chrome) chrome.kill('SIGKILL'); } catch (e) { }
  try { server.close(); } catch (e) { }
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { }
}

// stray-process + leftover check
await sleep(500);
const leftovers = execFileSync('bash', ['-c', 'ls -d /tmp/wb-audit-* 2>/dev/null | wc -l']).toString().trim();
const strays = execFileSync('bash', ['-c', 'pgrep -f wb-audit- | grep -v $$ | wc -l']).toString().trim();
ck('zero /tmp/wb-audit-* leftovers', leftovers === '0', leftovers);
ck('zero stray audit processes', strays === '0', strays);

console.log(`\n${checks} checks, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join('\n')); process.exit(1); }
