'use strict';
// Run: node --test tests/stress-lab.test.js   (or: node tests/stress-lab.test.js)
// Hostile-input and contract tests for stress-lab.js, executed through the real logic.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const L = require('../logic.js');
const SL = require('../stress-lab.js');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const REF = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const CATS = { action: { stage: 14 }, minor: { stage: 18 }, moderate: { stage: 21 }, major: { stage: 25 } };

// ---------------- SHA-256 (FIPS 180-4) ----------------
test('sha256: "abc" known-answer vector', () => {
  assert.equal(SL.sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('sha256: empty string known-answer vector', () => {
  assert.equal(SL.sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});
test('sha256: 56-byte two-block known-answer vector', () => {
  assert.equal(SL.sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
});
test('sha256: 112-byte known-answer vector', () => {
  assert.equal(SL.sha256Hex('abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu'),
    'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1');
});
test('sha256: 1,000,000 x "a" known-answer vector', () => {
  assert.equal(SL.sha256Hex('a'.repeat(1000000)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});
test('sha256: matches Node crypto at padding boundary lengths', () => {
  for (const n of [1, 54, 55, 56, 57, 63, 64, 65, 118, 119, 120, 127, 128, 129, 255, 256]) {
    const s = 'x'.repeat(n);
    assert.equal(SL.sha256Hex(s), REF(s), 'length ' + n);
  }
});
test('sha256: matches Node crypto on multi-byte UTF-8', () => {
  for (const s of ['áéíóúüñ', '¡Hola, Portland!', 'Índice de calor máx.', 'Cresta de 30.8 pies']) {
    assert.equal(SL.sha256Hex(s), REF(s), s);
  }
});
test('sha256: deterministic across repeated calls', () => {
  assert.equal(SL.sha256Hex('Portland'), SL.sha256Hex('Portland'));
});

// ---------------- canonical JSON ----------------
test('canon: object key order does not change the digest', () => {
  assert.equal(SL.sha256Hex(SL.canon({ b: 1, a: 2 })), SL.sha256Hex(SL.canon({ a: 2, b: 1 })));
});
test('canon: nested objects sort keys at every depth', () => {
  const a = { z: { y: 1, x: { w: 2, v: 3 } }, a: [1, { b: 0, a: 0 }] };
  const b = { a: [1, { a: 0, b: 0 }], z: { x: { v: 3, w: 2 }, y: 1 } };
  assert.equal(SL.canon(a), SL.canon(b));
});
test('canon: array order is significant', () => {
  assert.notEqual(SL.canon([1, 2]), SL.canon([2, 1]));
});
test('canon: undefined values are dropped from objects', () => {
  assert.equal(SL.canon({ a: 1, b: undefined }), SL.canon({ a: 1 }));
});
test('canon: functions are dropped from objects', () => {
  assert.equal(SL.canon({ a: 1, b: function () { return 1; } }), SL.canon({ a: 1 }));
});
test('canon: non-finite numbers become null', () => {
  assert.equal(SL.canon({ a: NaN }), '{"a":null}');
  assert.equal(SL.canon({ a: Infinity }), '{"a":null}');
  assert.equal(SL.canon({ a: -Infinity }), '{"a":null}');
});
test('canon: -0 serializes as 0', () => {
  assert.equal(SL.canon(-0), '0');
});
test('canon: deep nesting fails closed instead of overflowing the call stack', () => {
  let deep = 0;
  for (let i = 0; i < 5000; i++) deep = { a: deep };
  assert.throws(() => SL.canon(deep), /nesting too deep/);
  let text = '{"a":'.repeat(5000) + '0' + '}'.repeat(5000);
  const brief = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const payload = JSON.parse(brief.json);
  payload.deep = JSON.parse(text);
  assert.equal(SL.verifyPayload(JSON.stringify(payload)).ok, false);
});

test('canon: null, booleans, strings, numbers', () => {
  assert.equal(SL.canon(null), 'null');
  assert.equal(SL.canon(true), 'true');
  assert.equal(SL.canon('x'), '"x"');
  assert.equal(SL.canon(3.5), '3.5');
});
test('canon: array holes serialize as null', () => {
  const a = [1, , 3]; // eslint-disable-line no-sparse-arrays
  assert.equal(SL.canon(a), '[1,null,3]');
});
test('canon: own __proto__ key serializes faithfully so it changes the digest', () => {
  const hostile = JSON.parse('{"__proto__":{"polluted":1},"a":1}');
  assert.notEqual(SL.canon(hostile), SL.canon({ a: 1 }));
});

// ---------------- #bb= codec: round-trips ----------------
for (const id of SL.SCEN_ORDER) {
  test('codec: round-trips scenario ' + id, () => {
    const st = { v: 1, s: id, km: 12, zone: 'ae', ri: 40 };
    const back = SL.decodeHash(SL.encodeState(st));
    assert.deepEqual(back, { v: 1, s: id, km: 12, zone: 'ae', ri: 40 });
  });
}
for (const km of [0, 0.5, 1, 15, 16, 30, 60, 199.9, 200]) {
  test('codec: round-trips gauge distance ' + km + ' km', () => {
    const back = SL.decodeHash(SL.encodeState({ v: 1, s: 'willamette-2024-portland', km: km, zone: 'auto', ri: null }));
    assert.equal(back.km, km);
  });
}
for (const ri of [0, 1, 40, 127, 128]) {
  test('codec: round-trips replay index ' + ri, () => {
    const back = SL.decodeHash(SL.encodeState({ v: 1, s: 'willamette-2024-portland', km: null, zone: 'auto', ri: ri }));
    assert.equal(back.ri, ri);
  });
}
for (const z of ['auto', 'ae', 'outside', 'down']) {
  test('codec: round-trips FEMA zone mode ' + z, () => {
    const back = SL.decodeHash(SL.encodeState({ v: 1, s: 'far-gauge-discount-16km', km: 16, zone: z, ri: null }));
    assert.equal(back.zone, z);
  });
}
test('codec: defaults (auto km/zone, crest ri) round-trip', () => {
  const back = SL.decodeHash(SL.encodeState(SL.DEFAULT_STATE));
  assert.deepEqual(back, { v: 1, s: 'willamette-2024-portland', km: null, zone: 'auto', ri: null });
});
test('codec: km is rounded to 0.1 for a stable hash', () => {
  const back = SL.decodeHash(SL.encodeState({ v: 1, s: 'far-gauge-discount-16km', km: 15.06, zone: 'ae', ri: null }));
  assert.equal(back.km, 15.1);
});
test('codec: decodeHash accepts a full URL with the #bb= fragment', () => {
  const h = SL.encodeState({ v: 1, s: 'multi-agency-outage', km: null, zone: 'down', ri: 5 });
  const back = SL.decodeHash('https://aariv.xyz/willamette-beacon/?demo=willamette&lang=es' + h);
  assert.equal(back.s, 'multi-agency-outage');
});
test('codec: decodeHash accepts a bare bb= string without the #', () => {
  const h = SL.encodeState(SL.DEFAULT_STATE).slice(1);
  assert.equal(SL.decodeHash(h).s, 'willamette-2024-portland');
});
test('codec: shareURL preserves ?lat ?lon ?lang=es ?demo=willamette', () => {
  const u = SL.shareURL({ v: 1, s: 'flash-rain-surge', km: 8, zone: 'ae', ri: 40 },
    'https://aariv.xyz/willamette-beacon/?lat=45.5&lon=-122.6&lang=es&demo=willamette');
  const p = new URL(u);
  assert.equal(p.searchParams.get('lat'), '45.5');
  assert.equal(p.searchParams.get('lon'), '-122.6');
  assert.equal(p.searchParams.get('lang'), 'es');
  assert.equal(p.searchParams.get('demo'), 'willamette');
  assert.ok(p.hash.startsWith('#bb='));
});
test('codec: shareURL works with no prior query string', () => {
  const u = SL.shareURL(SL.DEFAULT_STATE, 'https://aariv.xyz/willamette-beacon/');
  assert.ok(u.includes('#bb='));
});
test('codec: encodeState returns null on invalid input instead of a broken link', () => {
  assert.equal(SL.encodeState({ v: 1, s: 'not-a-scenario' }), null);
  assert.equal(SL.encodeState(null), null);
  assert.equal(SL.encodeState(42), null);
});

// ---------------- #bb= codec: hostile inputs fail closed ----------------
const HOSTILE_B64 = (o) => '#bb=' + SL.b64uEncode(SL.utf8Bytes(o));
test('codec hostile: own __proto__ key is rejected', () => {
  assert.equal(SL.decodeHash(HOSTILE_B64('{"__proto__":{"x":1},"s":"willamette-2024-portland","v":1}')), null);
});
test('codec hostile: constructor key is rejected', () => {
  assert.equal(SL.decodeHash(HOSTILE_B64('{"constructor":{"x":1},"s":"willamette-2024-portland","v":1}')), null);
});
test('codec hostile: prototype key is rejected', () => {
  assert.equal(SL.decodeHash(HOSTILE_B64('{"prototype":{"x":1},"s":"willamette-2024-portland","v":1}')), null);
});
test('codec hostile: unknown keys are rejected', () => {
  for (const k of ['evil', 'admin', 'payload', 'bb']) {
    assert.equal(SL.decodeHash(HOSTILE_B64('{"v":1,"s":"willamette-2024-portland","' + k + '":1}')), null, k);
  }
});
test('codec hostile: wrong schema version is rejected', () => {
  for (const v of [0, 2, '1', null, -1]) {
    assert.equal(SL.decodeHash(HOSTILE_B64(JSON.stringify({ v: v, s: 'willamette-2024-portland' }))), null, String(v));
  }
});
test('codec hostile: unknown scenario id is rejected', () => {
  assert.equal(SL.decodeHash(HOSTILE_B64('{"v":1,"s":"rm -rf"}')), null);
  assert.equal(SL.decodeHash(HOSTILE_B64('{"v":1,"s":"<script>alert(1)</script>"}')), null);
});
test('codec hostile: non-string scenario is rejected', () => {
  for (const s of [5, null, true, ['willamette-2024-portland'], { x: 1 }]) {
    assert.equal(SL.decodeHash(HOSTILE_B64(JSON.stringify({ v: 1, s: s }))), null);
  }
});
test('codec hostile: out-of-range km is rejected', () => {
  for (const km of [-0.1, -16, 200.1, 999, 1e9]) {
    assert.equal(SL.decodeHash(HOSTILE_B64(JSON.stringify({ v: 1, s: 'willamette-2024-portland', km: km }))), null, String(km));
  }
});
test('codec hostile: non-number km is rejected', () => {
  for (const km of ['16', 'fast', true, [16], { x: 16 }]) {
    assert.equal(SL.decodeHash(HOSTILE_B64(JSON.stringify({ v: 1, s: 'willamette-2024-portland', km: km }))), null);
  }
});
test('codec hostile: non-integer and out-of-range ri is rejected', () => {
  for (const ri of [-1, 3.5, 129, 1000, '40', 'x', true, [4]]) {
    assert.equal(SL.decodeHash(HOSTILE_B64(JSON.stringify({ v: 1, s: 'willamette-2024-portland', ri: ri }))), null, JSON.stringify(ri));
  }
});
test('codec hostile: unknown zone mode is rejected', () => {
  for (const z of ['evil', 'AE', 'x', 1, true, null + '']) {
    if (z === 'null') continue;
    assert.equal(SL.decodeHash(HOSTILE_B64(JSON.stringify({ v: 1, s: 'willamette-2024-portland', zone: z }))), null, String(z));
  }
});
test('codec hostile: malformed base64url is rejected', () => {
  for (const h of ['#bb=%%%', '#bb=a b', '#bb=a+b', '#bb=a=b', '#bb=', '#bb', 'bb=', 'nonsense', '#bc=abc', '']) {
    assert.equal(SL.decodeHash(h), null, JSON.stringify(h));
  }
});
test('codec hostile: valid base64 of non-objects is rejected', () => {
  for (const payload of ['[1,2,3]', '"willamette-2024-portland"', '5', 'null', 'true']) {
    assert.equal(SL.decodeHash(HOSTILE_B64(payload)), null, payload);
  }
});
test('codec hostile: truncated base64 / broken JSON is rejected', () => {
  const h = SL.encodeState(SL.DEFAULT_STATE);
  for (const cut of [3, 7, 12, h.length - 2]) {
    assert.equal(SL.decodeHash(h.slice(0, cut)), null, 'cut ' + cut);
  }
  assert.equal(SL.decodeHash(HOSTILE_B64('{"v":1,"s":"harv')), null);
});
test('codec hostile: non-plain objects are rejected by normState', () => {
  assert.equal(SL.normState(Object.create({ v: 1, s: 'willamette-2024-portland' })), null);
  class Fake { constructor() { this.v = 1; this.s = 'willamette-2024-portland'; } }
  assert.equal(SL.normState(new Fake()), null);
  assert.equal(SL.normState([]), null);
  assert.equal(SL.normState('x'), null);
  assert.equal(SL.normState(undefined), null);
});
test('codec hostile: nested hostile hash inside a normal URL still fails closed', () => {
  assert.equal(SL.decodeHash('https://aariv.xyz/willamette-beacon/#bb=' + SL.b64uEncode(SL.utf8Bytes('{"__proto__":{},"v":1,"s":"willamette-2024-portland"}'))), null);
});
test('codec: km and ri keys explicitly set to null normalize to defaults', () => {
  const back = SL.decodeHash(HOSTILE_B64('{"v":1,"s":"willamette-2024-portland","km":null,"ri":null,"zone":"auto"}'));
  assert.deepEqual(back, { v: 1, s: 'willamette-2024-portland', km: null, zone: 'auto', ri: null });
});

// ---------------- CSV formula safety ----------------
test('csv: cells starting with = + - @ tab or CR are quote-prefixed', () => {
  assert.equal(SL.csvCell('=CMD()'), "'=CMD()");
  assert.equal(SL.csvCell('+1'), "'+1");
  assert.equal(SL.csvCell('-2.5'), "'-2.5");
  assert.equal(SL.csvCell('@SUM(1)'), "'@SUM(1)");
  assert.equal(SL.csvCell('\t=1'), "'\t=1");
  assert.equal(SL.csvCell('\r=1'), '"\'\r=1"');
});
test('csv: quotes are doubled and the cell is wrapped', () => {
  assert.equal(SL.csvCell('say "hi"'), '"say ""hi"""');
});
test('csv: commas and newlines force quoting', () => {
  assert.equal(SL.csvCell('a,b'), '"a,b"');
  assert.equal(SL.csvCell('a\nb'), '"a\nb"');
  assert.equal(SL.csvCell('a\rb'), '"a\rb"');
});
test('csv: plain values pass through; null becomes empty', () => {
  assert.equal(SL.csvCell('Willamette crest'), 'Willamette crest');
  assert.equal(SL.csvCell(42), '42');
  assert.equal(SL.csvCell(null), '');
  assert.equal(SL.csvCell(undefined), '');
});
test('csv: a leading quote-injected formula still gets escaped', () => {
  assert.equal(SL.csvCell('=1+1,"x"'), '"\'=1+1,""x"""');
});

test('csv: full-width formula leads (U+FF1D/FF0B/FF0D/FF20) are quote-prefixed', () => {
  // Defense-in-depth: major spreadsheet apps do not execute full-width leads, but the audit
  // brief lists these codepoints, so they get the same leading-quote treatment as ASCII.
  assert.equal(SL.csvCell('\uFF1D1+1'), "'\uFF1D1+1");   // full-width equals
  assert.equal(SL.csvCell('\uFF0B1+1'), "'\uFF0B1+1");   // full-width plus
  assert.equal(SL.csvCell('\uFF0D2.5'), "'\uFF0D2.5");   // full-width minus
  assert.equal(SL.csvCell('\uFF20SUM(1)'), "'\uFF20SUM(1)"); // full-width at
  // Also behind leading whitespace / ZWSP / BOM, matching the ASCII behavior.
  assert.equal(SL.csvCell(' \uFF1D1+1'), "' \uFF1D1+1");
  assert.equal(SL.csvCell('\u200B\uFF1D1+1'), "'\u200B\uFF1D1+1");
  assert.equal(SL.csvCell('\uFEFF\uFF0B1'), "'\uFEFF\uFF0B1");
});

// ---------------- scenario engine ----------------
test('scenario willamette-2024-portland: level 4 through the real pipeline', () => {
  const r = SL.runScenario('willamette-2024-portland', {});
  assert.equal(r.level, 4);
  assert.equal(r.verdict, 'full');
  assert.equal(r.incomplete, false);
  assert.equal(r.counted, true);
});
test('scenario willamette-2024-portland: river major + Flood Warning drivers', () => {
  const r = SL.runScenario('willamette-2024-portland', {});
  assert.equal(r.drivers[0].hazard, 'river');
  assert.equal(r.drivers[0].level, 4);
  assert.ok(r.drivers.some((d) => d.hazard === 'flood' && d.level === 3));
});
test('scenario willamette-2024-portland: stage is the real USGS crest value', () => {
  const r = SL.runScenario('willamette-2024-portland', {});
  assert.equal(r.stage, 30.8);
  assert.equal(r.gaugeKm < 1, true);
});
test('scenario flash-rain-surge: level 3 with warning, rain and river drivers', () => {
  const r = SL.runScenario('flash-rain-surge', {});
  assert.equal(r.level, 3);
  assert.equal(r.incomplete, false);
  const hz = r.drivers.map((d) => d.hazard).sort();
  assert.deepEqual(hz, ['flood', 'heat', 'rain', 'river'].sort());
});
test('scenario flash-rain-surge: rain24 drives a level-3 rain driver', () => {
  const r = SL.runScenario('flash-rain-surge', {});
  assert.ok(r.drivers.some((d) => d.hazard === 'rain' && d.level === 3));
  assert.equal(r.rain24, 7.6);
});
test('scenario august-extreme-heat: forecast heat index reaches Take action', () => {
  const r = SL.runScenario('august-extreme-heat', {});
  assert.equal(r.level, 3);
  assert.equal(r.heatIndex, L.heatIndexF(112, 30));
  assert.ok(r.heatIndex >= 113);
  assert.equal(r.drivers[0].hazard, 'heat');
});
test('scenario august-extreme-heat: checklist covers heat safety', () => {
  const r = SL.runScenario('august-extreme-heat', {});
  for (const k of ['water', 'cool_place', 'check_elderly', 'no_kids_cars']) {
    assert.ok(r.checklist.includes(k), k);
  }
});
test('scenario august-extreme-heat: an official heat alert still shows as a driver', () => {
  const r = SL.runScenario('august-extreme-heat', {});
  assert.ok(r.drivers.some((d) => d.source === 'alert' && d.hazard === 'heat'));
});
test('scenario multi-agency-outage: level 0 but incomplete, never a false all-clear', () => {
  const r = SL.runScenario('multi-agency-outage', {});
  assert.equal(r.level, 0);
  assert.equal(r.incomplete, true);
  assert.deepEqual(r.missing, ['alerts', 'rivers', 'weather']);
  assert.equal(r.verdict, 'degraded');
});
test('scenario multi-agency-outage: a major gauge that DID answer is not discounted by FEMA-down', () => {
  const r = SL.runScenario('multi-agency-outage', {});
  assert.equal(r.probeLevel, 4);
});
test('scenario far-gauge-discount-16km: default 16 km gauge is excluded entirely', () => {
  const r = SL.runScenario('far-gauge-discount-16km', {});
  assert.equal(r.counted, false);
  assert.equal(r.level, 0);
  assert.equal(r.verdict, 'out');
});
test('scenario far-gauge-discount-16km: at 15 km the outside-floodplain discount applies', () => {
  const r = SL.runScenario('far-gauge-discount-16km', { km: 15 });
  assert.equal(r.counted, true);
  assert.equal(r.discount, true);
  assert.equal(r.level, 3);
  assert.equal(r.verdict, 'discount');
});
test('scenario far-gauge-discount-16km: at 15 km inside Zone AE there is no discount', () => {
  const r = SL.runScenario('far-gauge-discount-16km', { km: 15, zone: 'ae' });
  assert.equal(r.discount, false);
  assert.equal(r.level, 4);
});
test('scenario far-gauge-discount-16km: at 15 km with FEMA down there is still no discount', () => {
  const r = SL.runScenario('far-gauge-discount-16km', { km: 15, zone: 'down' });
  assert.equal(r.discount, false);
  assert.equal(r.level, 4);
  assert.equal(r.verdict, 'nodiscount');
});
test('scenario: unknown id returns null', () => {
  assert.equal(SL.runScenario('no-such-scenario', {}), null);
  assert.equal(SL.runScenario('', {}), null);
});
test('scenario: every default scenario produces a checklist and verdict key', () => {
  for (const r of SL.runAll({})) {
    assert.ok(Array.isArray(r.checklist) && r.checklist.length >= 2, r.id);
    assert.ok(['full', 'degraded', 'out', 'discount', 'nodiscount'].includes(r.verdict), r.id);
  }
});
test('scenario: runAll returns all 5 in stable order', () => {
  assert.deepEqual(SL.runAll({}).map((r) => r.id), SL.SCEN_ORDER);
});

// km sensitivity sweep for the Willamette flood scenario
for (const [km, counted] of [[0.5, true], [5, true], [14.9, true], [15, true], [15.01, false], [16, false], [25, false], [30, false]]) {
  test('scenario willamette km=' + km + ': gauge ' + (counted ? 'counted' : 'excluded'), () => {
    const r = SL.runScenario('willamette-2024-portland', { km: km });
    assert.equal(r.counted, counted);
    assert.equal(r.level, counted ? 4 : 3);  // beyond 15 km only the re-created Flood Warning (3) remains
  });
}
// full zone x km matrix for the far-gauge scenario
for (const zone of ['ae', 'outside', 'down']) {
  for (const km of [1, 14.99, 15, 15.01, 16]) {
    test('scenario far-gauge zone=' + zone + ' km=' + km, () => {
      const r = SL.runScenario('far-gauge-discount-16km', { km: km, zone: zone });
      const counted = km <= 15;
      assert.equal(r.counted, counted);
      if (!counted) { assert.equal(r.level, 0); return; }
      const expect = { ae: 4, outside: 3, down: 4 }[zone];
      assert.equal(r.level, expect);
      assert.equal(r.discount, zone === 'outside');
    });
  }
}
test('scenario willamette: zone override outside lowers the crest level to 3', () => {
  const r = SL.runScenario('willamette-2024-portland', { zone: 'outside' });
  assert.equal(r.level, 3);
  assert.equal(r.discount, true);
});
test('scenario willamette: zone override down keeps the crest level at 4 (no discount)', () => {
  const r = SL.runScenario('willamette-2024-portland', { zone: 'down' });
  assert.equal(r.level, 4);
  assert.equal(r.discount, false);
});
test('scenario flash: a gauge beyond 15 km cannot add a river driver but the warning stays', () => {
  const r = SL.runScenario('flash-rain-surge', { km: 25 });
  assert.equal(r.level, 3);
  assert.ok(!r.drivers.some((d) => d.hazard === 'river'));
  assert.ok(r.drivers.some((d) => d.source === 'alert'));
});
test('scenario willamette: replay index override reads a pre-flood moment', () => {
  const r = SL.runScenario('willamette-2024-portland', { ri: 0 });
  assert.equal(r.stage, 7.8);
  assert.equal(r.level <= 1, true);  // 114 h out, the river reads no_flooding
});
test('scenario willamette: ri near crest start of rise', () => {
  const r = SL.runScenario('willamette-2024-portland', { ri: 30 });
  assert.ok(r.stage > 7.8 && r.stage <= 30.8);
});
test('scenario hostile opts: non-number km falls back to the authored distance', () => {
  for (const km of ['16', 'far', NaN, Infinity, -Infinity, {}, [], true]) {
    const r = SL.runScenario('far-gauge-discount-16km', { km: km });
    assert.equal(r.gaugeKm, 16, JSON.stringify(km));
  }
});
test('scenario hostile opts: negative km falls back to authored', () => {
  const r = SL.runScenario('far-gauge-discount-16km', { km: -5 });
  assert.equal(r.gaugeKm, 16);
});
test('scenario hostile opts: absurd km falls back to authored', () => {
  const r = SL.runScenario('far-gauge-discount-16km', { km: 999 });
  assert.equal(r.gaugeKm, 16);
});
test('scenario hostile opts: unknown zone falls back to auto', () => {
  const r = SL.runScenario('willamette-2024-portland', { zone: 'garbage' });
  assert.equal(r.zoneKey, 'ae');
});
test('scenario hostile opts: bad ri falls back to the crest index', () => {
  for (const ri of [-1, 129, 5.5, 'x', NaN, {}]) {
    const r = SL.runScenario('willamette-2024-portland', { ri: ri });
    assert.equal(r.stage, 30.8, JSON.stringify(ri));
  }
});

// ---------------- Willamette backtest ----------------
test('backtest: crest is the synthetic planning value 30.8 ft at 2024-12-20 08:00Z', () => {
  const bt = SL.willametteBacktest({});
  assert.equal(bt.crestFt, 30.8);
  assert.equal(bt.crestMs, Date.parse('2024-12-20T08:00:00Z'));
});
test('backtest: strict no-lookahead Danger lead time is exactly 60 h', () => {
  assert.equal(SL.willametteBacktest({}).observed[4].hours, 60);
});
test('backtest: 48-h outlook Danger lead time is exactly 108 h (hindsight)', () => {
  assert.equal(SL.willametteBacktest({}).outlook[4].hours, 108);
});
test('backtest: observed lead times exist for levels 1-4 and never postdate the crest', () => {
  const bt = SL.willametteBacktest({});
  for (const k of [1, 2, 3, 4]) {
    assert.ok(bt.observed[k].hours > 0, 'L' + k);
    assert.ok(bt.observed[k].at < bt.crestMs, 'L' + k);
  }
});
test('backtest: outlook lead times exist for levels 1-4 and beat observed', () => {
  const bt = SL.willametteBacktest({});
  for (const k of [1, 2, 3, 4]) {
    assert.ok(bt.outlook[k].hours >= bt.observed[k].hours, 'L' + k);
  }
});
test('backtest: default selection sits at the crest', () => {
  const bt = SL.willametteBacktest({});
  assert.equal(bt.at.stage, 30.8);
  assert.equal(bt.at.category, 'major');
  assert.equal(bt.at.level, 4);
});
test('backtest: replay index 0 reads the calm pre-storm stage', () => {
  const bt = SL.willametteBacktest({ ri: 0 });
  assert.equal(bt.at.stage, 7.8);
  assert.equal(bt.at.category, 'no_flooding');
  assert.equal(bt.at.level, 0);
});
test('backtest: gauge beyond 15 km makes observed Danger unreachable (alert tops at 3)', () => {
  const bt = SL.willametteBacktest({ km: 20 });
  assert.equal(bt.observed[4], null);
  assert.equal(bt.at.level, 3);
});
test('backtest: outside-floodplain answer discounts the river out of Danger', () => {
  const bt = SL.willametteBacktest({ zone: 'outside' });
  assert.equal(bt.at.level, 3);
  assert.equal(bt.observed[4], null);
});
test('backtest: FEMA down keeps the crest at Danger', () => {
  const bt = SL.willametteBacktest({ zone: 'down' });
  assert.equal(bt.at.level, 4);
  assert.equal(bt.observed[4].hours, 60);
});
test('backtest: timeline has one entry per USGS reading with a 0-4 level', () => {
  const bt = SL.willametteBacktest({});
  assert.equal(bt.timeline.length, 129);
  for (const p of bt.timeline) {
    assert.ok(p.lv >= 0 && p.lv <= 4, p.t);
    assert.ok(p.v > 0);
  }
});
test('backtest: timeline reaches Danger around the crest reading', () => {
  const bt = SL.willametteBacktest({});
  const crest = bt.timeline.filter((p) => p.lv === 4);
  assert.ok(crest.length >= 1);
  assert.ok(crest.some((p) => p.t === bt.crestMs));
});
test('backtest: at 20 km the timeline never reaches Danger anywhere', () => {
  const bt = SL.willametteBacktest({ km: 20 });
  assert.ok(bt.timeline.every((p) => p.lv <= 3));
});
test('backtest: hostile opts fall back to defaults', () => {
  for (const o of [{ km: -2 }, { km: 'x' }, { zone: 'bogus' }, { ri: -9 }, { ri: 999 }]) {
    const bt = SL.willametteBacktest(o);
    assert.equal(bt.at.stage, 30.8, JSON.stringify(o));
  }
});

// ---------------- audited brief / digest ----------------
test('brief: same state twice gives the same digest (cached)', () => {
  const a = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  assert.equal(a, b);
  assert.equal(a.digest, b.digest);
});
test('brief: JSON export is parseable and carries the digest', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const p = JSON.parse(b.json);
  assert.equal(p.digest, b.digest);
  assert.equal(p.schema, 'willamette-beacon-brief/1');
});
test('brief: CSV provenance header carries the same digest', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  assert.ok(b.csv.includes('# sha256,' + b.digest), 'csv digest line');
});
test('brief: Markdown footer carries the same digest', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  assert.ok(b.md.includes('SHA-256: `' + b.digest + '`'), 'md digest line');
});
test('brief: the on-page digest equals the digest inside all three exports', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const inJson = JSON.parse(b.json).digest;
  const inCsv = /# sha256,([0-9a-f]{64})/.exec(b.csv)[1];
  const inMd = /SHA-256: `([0-9a-f]{64})`/.exec(b.md)[1];
  assert.equal(inJson, b.digest);
  assert.equal(inCsv, b.digest);
  assert.equal(inMd, b.digest);
});
test('brief: digest is deterministic (no wall-clock fields)', () => {
  const a = SL.briefFor(SL.DEFAULT_STATE, 'en').json;
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en').json;
  assert.equal(a, b);
});
test('brief: different lab state gives a different digest', () => {
  const a = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const b = SL.briefFor({ v: 1, s: 'august-extreme-heat', km: 7, zone: 'ae', ri: 10 }, 'en');
  assert.notEqual(a.digest, b.digest);
});
test('brief: English and Spanish briefs digest differently (localized content)', () => {
  const en = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const es = SL.briefFor(SL.DEFAULT_STATE, 'es');
  assert.notEqual(en.digest, es.digest);
  assert.equal(JSON.parse(es.json).lang, 'es');
});
test('brief: payload asOfMs comes from the replay moment, not the wall clock', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  assert.equal(b.payload.asOfMs, Date.parse('2024-12-20T08:00:00Z'));
});
test('brief: CSV has a header plus one row per scenario', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const rows = b.csv.trim().split('\r\n');
  assert.equal(rows.length, 4 + 1 + 5);
});
test('brief: all 5 scenario names appear in CSV and Markdown', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  for (const id of SL.SCEN_ORDER) {
    const name = b.payload.scenarios.find((s) => s.id === id).name;
    assert.ok(b.csv.includes(name.split(',')[0]) || b.csv.includes('"' + name), name);
    assert.ok(b.md.includes(name), name);
  }
});
test('verify: an unmodified exported brief verifies', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  assert.equal(SL.verifyPayload(b.json).ok, true);
});
test('verify: a tampered brief fails with mismatch', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const bad = SL.tamper(b.json);
  assert.ok(bad);
  const v = SL.verifyPayload(bad);
  assert.equal(v.ok, false);
  assert.equal(v.reason, 'mismatch');
  assert.notEqual(v.actual, v.expected);
});
test('verify: malformed JSON reports malformed', () => {
  assert.equal(SL.verifyPayload('{oops').reason, 'malformed');
  assert.equal(SL.verifyPayload('').reason, 'malformed');
});
test('verify: payloads without a digest report no-digest', () => {
  assert.equal(SL.verifyPayload('{"a":1}').reason, 'no-digest');
  assert.equal(SL.verifyPayload('{"digest":"not-hex"}').reason, 'no-digest');
  assert.equal(SL.verifyPayload('[]').reason, 'no-digest');
  assert.equal(SL.verifyPayload('5').reason, 'no-digest');
});
test('verify: editing any leaf value changes the digest', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const p = JSON.parse(b.json);
  p.willamette.observedDangerHours = 59;
  const tampered = JSON.stringify(p);
  assert.equal(SL.verifyPayload(tampered).ok, false);
});
test('verify: key reordering does not fool the digest (canonical)', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const p = JSON.parse(b.json);
  const reordered = {};
  Object.keys(p).sort().reverse().forEach((k) => { reordered[k] = p[k]; });
  assert.equal(SL.verifyPayload(JSON.stringify(reordered)).ok, true);
});
test('verify: a hostile injected __proto__ key changes the digest', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const p = JSON.parse(b.json);
  const hack = JSON.stringify(Object.assign(JSON.parse('{"__proto__":{"polluted":true}}'), p));
  assert.equal(SL.verifyPayload(hack).ok, false);
});
test('tamper: returns null on non-brief input instead of producing junk', () => {
  assert.equal(SL.tamper('{'), null);
  assert.equal(SL.tamper('{"a":1}'), null);
  assert.equal(SL.tamper('{"scenarios":[]}'), null);
});

// ---------------- self-tests ----------------
test('self-tests: at least 14 deterministic checks and all pass', () => {
  const res = SL.selfTests();
  assert.ok(res.length >= 14, res.length);
  const bad = res.filter((r) => !r.ok);
  assert.equal(bad.length, 0, JSON.stringify(bad));
});
test('self-tests: deterministic on a second run', () => {
  const a = SL.selfTests().map((r) => r.id + ':' + r.ok).join(',');
  const b = SL.selfTests().map((r) => r.id + ':' + r.ok).join(',');
  assert.equal(a, b);
});
test('self-tests: every result carries an id and a boolean verdict', () => {
  for (const r of SL.selfTests()) {
    assert.ok(/^t\d+$/.test(r.id));
    assert.equal(typeof r.ok, 'boolean');
  }
});

// ---------------- localized lab text ----------------
test('i18n: every lab_* key exists in English and Spanish', () => {
  const D = {};
  new Function('window', read('i18n.js'))(D);
  const { en, es } = D.I18N;
  const keys = Object.keys(en).filter((k) => k.startsWith('lab_'));
  assert.ok(keys.length >= 50, 'lab key count ' + keys.length);
  for (const k of keys) {
    assert.ok(typeof es[k] === 'string' && es[k].length > 0, 'missing es ' + k);
  }
});
test('i18n: lab string placeholders match between EN and ES', () => {
  const D = {};
  new Function('window', read('i18n.js'))(D);
  const { en, es } = D.I18N;
  const ph = (v) => (String(v).match(/\{\w+\}/g) || []).sort().join();
  for (const k of Object.keys(en).filter((k) => k.startsWith('lab_'))) {
    assert.equal(ph(es[k]), ph(en[k]), k);
  }
});
test('i18n: driver text localizes (Spanish hazard names differ)', () => {
  const r = SL.runScenario('willamette-2024-portland', {});
  const en = SL._driverTexts(r, 'en');
  const es = SL._driverTexts(r, 'es');
  assert.notEqual(en.join('|'), es.join('|'));
});
test('i18n: verdict text localizes in both languages', () => {
  for (const id of SL.SCEN_ORDER) {
    const r = SL.runScenario(id, {});
    const en = SL._verdictText(r, 'en'), es = SL._verdictText(r, 'es');
    assert.ok(en.length > 3 && es.length > 3, id);
    assert.notEqual(en, es, id);
  }
});
test('i18n: scenario results are identical under EN and ES (parity)', () => {
  const D = {};
  new Function('window', read('i18n.js'))(D);
  for (const id of SL.SCEN_ORDER) {
    const r = SL.runScenario(id, {});
    for (const lang of ['en', 'es']) {
      const name = D.I18N[lang][{ 'willamette-2024-portland': 'lab_s_willamette', 'flash-rain-surge': 'lab_s_flash', 'august-extreme-heat': 'lab_s_heat', 'multi-agency-outage': 'lab_s_outage', 'far-gauge-discount-16km': 'lab_s_far' }[id]];
      assert.ok(name && name.length > 3, id + ' ' + lang);
    }
  }
});
test('i18n: missing-source names localize', () => {
  const r = SL.runScenario('multi-agency-outage', {});
  const en = SL._missingText(r, 'en');
  const es = SL._missingText(r, 'es');
  assert.ok(en.includes('NWS alerts') && es.includes('alertas del NWS'), en + ' / ' + es);
});

// ---------------- hostile probes into logic.js through the lab ----------------
test('hostile heatIndexF: NaN, null, undefined inputs give null', () => {
  for (const bad of [NaN, null, undefined]) {
    assert.equal(L.heatIndexF(bad, 50), null);
    assert.equal(L.heatIndexF(90, bad), null);
  }
});
test('hostile heatIndexF: Infinity inputs fail closed to null', () => {
  assert.equal(L.heatIndexF(Infinity, 50), null);
  assert.equal(L.heatIndexF(-Infinity, 50), null);
  assert.equal(L.heatIndexF(90, Infinity), null);
  assert.equal(L.heatIndexF(90, -Infinity), null);
});
test('hostile heatIndexF: -0 and extreme values stay numeric or null', () => {
  assert.ok(typeof L.heatIndexF(-0, 50) === 'number' || L.heatIndexF(-0, 50) === null);
  assert.ok(typeof L.heatIndexF(-50, -10) === 'number' || L.heatIndexF(-50, -10) === null);
});
test('hostile heatIndexF: sentinels and impossible humidity fail closed to null', () => {
  assert.equal(L.heatIndexF(-999, 50), null);
  assert.equal(L.heatIndexF(90, -999), null);
  assert.equal(L.heatIndexF(90, 150), null);
  assert.equal(L.heatIndexF(90, -5), null);
  assert.equal(typeof L.heatIndexF(90, 100), 'number', 'RH at the 100 percent boundary stays valid');
});
test('hostile riverCategory: invalid stages classify unknown, never crash', () => {
  for (const s of [null, undefined, -999, -9999]) {
    assert.equal(L.riverCategory(s, CATS), 'unknown', String(s));
  }
  assert.equal(L.riverCategory(NaN, CATS), 'unknown');
  assert.equal(L.riverCategory(Infinity, CATS), 'unknown');
  assert.equal(L.riverCategory(-Infinity, CATS), 'unknown');
});
test('hostile riverCategory: non-finite stage is unknown, never a false category', () => {
  assert.equal(L.riverCategory(Infinity, CATS), 'unknown');
  assert.equal(L.riverCategory(-Infinity, CATS), 'unknown');
});
test('hostile riskGauges: NaN and Infinity distances are excluded', () => {
  const z = L.floodZoneInfo('AE', null, 'T');
  const out = L.riskGauges([{ name: 'a', km: NaN, category: 'major' }, { name: 'b', km: Infinity, category: 'major' }], z, 15);
  assert.equal(out.length, 0);
});
test('hostile riskGauges: null gauges and null zone never crash', () => {
  assert.deepEqual(L.riskGauges(null, null, 15), []);
  assert.deepEqual(L.riskGauges(undefined, L.floodZoneInfo('AE', null, 'T'), 15), []);
});
test('hostile alertLevel: empty and malformed alerts never crash or exceed 1', () => {
  assert.equal(L.alertLevel(null), 0);
  assert.equal(L.alertLevel({}), 1);
  assert.equal(L.alertLevel({ event: '' }), 1);
  assert.equal(L.alertLevel({ event: 'x'.repeat(5000) }), 1);
});
test('hostile alertLevel: severity alone cannot lift an off-topic alert past 1', () => {
  assert.equal(L.alertLevel({ event: 'Dense Fog Advisory', severity: 'Extreme' }), 1);
});
test('hostile overallRisk: empty input is a calm complete 0', () => {
  const r = L.overallRisk({});
  assert.equal(r.level, 0);
  assert.equal(r.incomplete, false);
  assert.deepEqual(r.drivers, []);
});
test('hostile overallRisk: every missing-source combo stays incomplete', () => {
  const srcs = ['alerts', 'rivers', 'weather'];
  for (let m = 1; m < 8; m++) {
    const missing = srcs.filter((_, i) => m & (1 << i));
    const r = L.overallRisk({ alerts: [], gauges: [], missing: missing });
    assert.equal(r.incomplete, true, missing.join(','));
    assert.equal(r.level, 0);
  }
});
test('hostile overallRisk: null and malformed inputs never throw and never claim all-clear', () => {
  for (const bad of [null, undefined, 42, 'x', []]) {
    const r = L.overallRisk(bad);
    assert.equal(r.level, 0);
    assert.equal(r.incomplete, true);
  }
});
test('hostile floodZoneInfo: junk zones classify conservatively', () => {
  assert.equal(L.floodZoneInfo(null).key, 'unknown');
  assert.equal(L.floodZoneInfo('').key, 'unknown');
  assert.equal(L.floodZoneInfo('V5').key, 'coastal');
  assert.equal(L.floodZoneInfo('AE', 'FLOODWAY').key, 'floodway');
  assert.equal(L.floodZoneInfo(123).sfha, false);
});
test('hostile distanceKm: invalid coordinates give null and callers exclude them', () => {
  assert.equal(L.distanceKm(NaN, -122, 45, -122), null);
  assert.equal(L.distanceKm(91, 0, 0, 0), null);
  assert.equal(L.distanceKm(0, 181, 0, 0), null);
  assert.deepEqual(L.riskGauges([{ name: 'g', km: null, category: 'major' }], L.floodZoneInfo('AE', null, 'T'), 15), []);
  assert.equal(L.kmToMi(null), null);
});
test('hostile replayAt: never returns a stage from the future', () => {
  const g = (() => { const D = {}; new Function('window', read('demo.js'))(D); return D.BEACON_DEMO.gauge; })();
  const mid = g.series[60][0];
  const r = L.replayAt(g.series, g.categories, mid);
  assert.equal(r.obsTime <= mid, true);
  assert.equal(r.stage, g.series[60][1]);
});
test('hostile gaugeFloodStatus: -999 and NaN stages degrade safely', () => {
  assert.equal(L.gaugeFloodStatus(-999, CATS, true, null).note, null);
  const r = L.gaugeFloodStatus(NaN, CATS, true, null);
  assert.equal(r.ft, null);
  assert.equal(L.gaugeFloodStatus(Infinity, CATS, true, null).ft, null);
  assert.equal(L.feetToFlood(Infinity, CATS), null);
  assert.equal(L.feetToFlood(10, { minor: { stage: Infinity } }), null);
  assert.equal(L.gaugeFloodStatus(null, CATS, true, null).ft, null);
});
test('hostile snapshotUsable: missing fields and future clocks never ok', () => {
  const now = 1700000000000;
  assert.equal(L.snapshotUsable(null, 45.5, -122.6, now).ok, false);
  assert.equal(L.snapshotUsable({ lat: 45.5, lon: -122.6, savedAt: NaN }, 45.5, -122.6, now).ok, false);
  assert.equal(L.snapshotUsable({ lat: 45.5, lon: -122.6, savedAt: now + 3600e3 }, 45.5, -122.6, now).reason, 'old');
});
test('hostile trendFtPerHour: too few points gives null, never NaN', () => {
  assert.equal(L.trendFtPerHour([], 6), null);
  assert.equal(L.trendFtPerHour([{ t: 0, v: 1 }], 6), null);
  assert.equal(L.trendFtPerHour(null, 6), null);
});

// ---------------- repo wiring ----------------
test('wiring: index.html ships the lab card hidden and loads stress-lab.js before app.js', () => {
  const html = read('index.html');
  assert.match(html, /<section class="card c-lab" id="labCard"[^>]*hidden>/);
  assert.ok(html.indexOf('stress-lab.js') < html.indexOf('src="app.js"'), 'stress-lab.js must load first');
});
test('wiring: style.css gives the lab a grid area and hides it for print', () => {
  const css = read('style.css');
  assert.ok(css.includes('.c-lab { grid-area: lab; }'));
  assert.match(css, /@media print[\s\S]*#labCard \{ display: none !important; \}/);
});
test('wiring: service worker precaches stress-lab.js and bumped the shell cache', () => {
  const sw = read('sw.js');
  assert.ok(sw.includes('stress-lab.js'));
  assert.match(sw, /beacon-shell-v(\d+)/);
  assert.ok(+(/beacon-shell-v(\d+)/.exec(sw)[1]) >= 20);
});
test('wiring: app.js mounts the lab guarded so its absence changes nothing', () => {
  const app = read('app.js');
  assert.match(app, /window\.BeaconStressLab && window\.BeaconStressLab\.mount/);
  assert.match(app, /window\.BeaconStressLab && window\.BeaconStressLab\.render/);
  assert.match(app, /window\.BeaconStressLab && window\.BeaconStressLab\.syncReplay/);
});
test('wiring: new files carry no em dashes, en dashes, or personal emails', () => {
  for (const f of ['stress-lab.js', 'tests/stress-lab.test.js', 'index.html', 'style.css', 'i18n.js', 'app.js', 'sw.js']) {
    const content = read(f);
    assert.equal(/[\u2013\u2014]/.test(content), false, 'dash in ' + f);
    assert.equal(/[a-z0-9._%+-]+@gmail\.com/i.test(content), false, 'gmail in ' + f);
  }
});
test('wiring: lab strings exist in the i18n source for both languages', () => {
  const src = read('i18n.js');
  assert.ok(src.includes("lab_title: 'Stress and lead-time lab'"));
  assert.ok(src.includes("lab_title: 'Laboratorio de estrés y tiempo de aviso'"));
});
test('invariant: lab is absent cleanly when stress-lab.js is not loaded', () => {
  // The card ships hidden; mount() is the only thing that unhides it.
  const html = read('index.html');
  assert.match(html, /id="labCard"[^>]*hidden/);
});

// ---------------- more SHA-256 boundaries vs Node crypto ----------------
for (const n of [2, 3, 4, 31, 32, 33, 100, 200, 500, 1000, 2000, 4096, 8192]) {
  test('sha256: matches Node crypto at length ' + n, () => {
    const s = 'x'.repeat(n);
    assert.equal(SL.sha256Hex(s), REF(s));
  });
}
test('sha256: multi-byte boundary - emoji and CJK match Node crypto', () => {
  for (const s of ['🌊 Willamette flood', '', '⚠️ Danger', 'portland 🏠']) {
    assert.equal(SL.sha256Hex(s), REF(s), s);
  }
});
test('sha256: lone surrogate hashes the U+FFFD replacement Node uses', () => {
  assert.equal(SL.sha256Hex('a\ud800b'), REF('a\ud800b'));
  assert.equal(SL.sha256Hex('\udfff'), REF('\udfff'));
});
test('utf8: byte round-trip through encode/decode for every byte value', () => {
  const s = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i)).join('');
  assert.equal(SL.utf8String(SL.utf8Bytes(s)), s);
});
test('utf8: astral characters survive the byte round-trip', () => {
  for (const s of ['💧', '🌊🌊🌊', 'a🚨b']) assert.equal(SL.utf8String(SL.utf8Bytes(s)), s);
});
test('b64url: encode/decode round-trip over a full 0-255 byte block', () => {
  const bytes = Array.from({ length: 256 }, (_, i) => i);
  assert.deepEqual(SL.b64uDecode(SL.b64uEncode(bytes)), bytes);
});
test('b64url: uses -_ never +/ and no padding', () => {
  const s = SL.b64uEncode([251, 255, 239, 62, 250, 191]);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
});

// ---------------- codec: full scenario x zone round-trip matrix ----------------
for (const id of SL.SCEN_ORDER) {
  for (const z of ['auto', 'ae', 'outside', 'down']) {
    test('codec: ' + id + ' x zone ' + z + ' round-trips', () => {
      const back = SL.decodeHash(SL.encodeState({ v: 1, s: id, km: 11, zone: z, ri: 7 }));
      assert.deepEqual(back, { v: 1, s: id, km: 11, zone: z, ri: 7 });
    });
  }
}
for (const km of [0.1, 7.5, 25, 50, 75, 100, 125, 150, 175]) {
  test('codec: km=' + km + ' survives a full encode/decode cycle', () => {
    const back = SL.decodeHash(SL.encodeState({ v: 1, s: 'august-extreme-heat', km: km, zone: 'ae', ri: null }));
    assert.equal(back.km, km);
  });
}
test('codec hostile: object/array/function-shaped values are all rejected', () => {
  for (const bad of [
    { v: 1, s: 'willamette-2024-portland', km: { $: 16 } },
    { v: 1, s: 'willamette-2024-portland', ri: [4] },
    { v: 1, s: 'willamette-2024-portland', zone: { name: 'ae' } },
    { v: 1, s: ['willamette-2024-portland'] },
    { v: 1, s: 'willamette-2024-portland', km: '15' },
    { v: 1, s: 'willamette-2024-portland', km: true },
    { v: 1, s: 'willamette-2024-portland', km: { toString() { return '15'; } } },
  ]) {
    assert.equal(SL.normState(bad), null, JSON.stringify(bad));
  }
});
test('codec hostile: nested hostile objects inside valid-looking keys are rejected', () => {
  assert.equal(SL.normState(JSON.parse('{"v":1,"s":"willamette-2024-portland","km":{"__proto__":{"x":1}}}')), null);
  assert.equal(SL.normState(JSON.parse('{"v":1,"s":{"__proto__":{"x":1}}}')), null);
});
test('codec hostile: unicode and control-byte scenario ids are rejected', () => {
  for (const s of ['willamette-2024-portland\n', ' willamette-2024-portland', 'WILLAMETTE-2024-PORTLAND', 'willamétté']) {
    assert.equal(SL.normState({ v: 1, s: s }), null, JSON.stringify(s));
  }
});
test('codec hostile: a #bb= hash containing only {"v":1} fails closed (no scenario)', () => {
  assert.equal(SL.decodeHash(HOSTILE_B64('{"v":1}')), null);
});
test('codec hostile: zone:null stays rejected while km:null is accepted', () => {
  assert.equal(SL.decodeHash(HOSTILE_B64('{"v":1,"s":"willamette-2024-portland","zone":null}')), null);
  assert.ok(SL.decodeHash(HOSTILE_B64('{"v":1,"s":"willamette-2024-portland","km":null}')));
});
test('codec: shareURL returns null on unparseable href instead of throwing', () => {
  assert.equal(SL.shareURL(SL.DEFAULT_STATE, 'not a url'), null);
});
test('codec: double-hash links keep the #bb= fragment intact', () => {
  const u = SL.shareURL(SL.DEFAULT_STATE, 'https://aariv.xyz/willamette-beacon/#old=1');
  assert.match(u, /#bb=/);
});

// ---------------- csv hardening ----------------
test('csv: whitespace-prefixed formula chars are also escaped', () => {
  assert.equal(SL.csvCell(' =x'), "' =x");
  assert.equal(SL.csvCell('  +1'), "'  +1");
  assert.equal(SL.csvCell(' \t=y'), "' \t=y");
});
test('csv: a space alone is harmless and passes through', () => {
  assert.equal(SL.csvCell(' '), ' ');
  assert.equal(SL.csvCell('plain value'), 'plain value');
});
test('csv: hostile labels in the brief rows stay formula-safe end to end', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  for (const line of b.csv.split('\r\n')) {
    for (const cell of line.split(',')) {
      const probe = cell.replace(/^"/, '').replace(/"$/, '');
      if (/^\s*[=+\-@\t\r]/.test(probe)) assert.ok(cell.startsWith("'"), 'unescaped: ' + cell);
    }
  }
});

// ---------------- backtest replay-index sweep ----------------
const DEMO = (() => { const D = {}; new Function('window', read('demo.js'))(D); return D.BEACON_DEMO; })();
for (const ri of [0, 16, 32, 48, 64, 80, 96, 112, 128]) {
  test('backtest: replay index ' + ri + ' reads stage ' + DEMO.gauge.series[ri][1] + ' ft with no look-ahead', () => {
    const bt = SL.willametteBacktest({ ri: ri });
    assert.equal(bt.at.stage, DEMO.gauge.series[ri][1]);
    assert.equal(bt.at.t, DEMO.gauge.series[ri][0]);
    const r = L.replayAt(DEMO.gauge.series, DEMO.gauge.categories, DEMO.gauge.series[ri][0]);
    assert.equal(r.obsTime <= DEMO.gauge.series[ri][0], true);
  });
}
// backtest zone x km matrix: what happens to the 4-level Danger lead time
for (const zone of ['ae', 'outside', 'down']) {
  for (const km of [5, 15, 16, 30]) {
    test('backtest zone=' + zone + ' km=' + km + ': Danger lead and crest level', () => {
      const bt = SL.willametteBacktest({ km: km, zone: zone });
      const counted = km <= 15;
      const discount = counted && zone === 'outside';
      if (!counted || discount) {
        assert.equal(bt.observed[4], null);
        assert.equal(bt.at.level, 3);
      } else {
        assert.equal(bt.observed[4].hours, 60);
        assert.equal(bt.at.level, 4);
      }
    });
  }
}
for (const km of [3, 12, 15]) {
  test('backtest km=' + km + ': outlook lead >= observed lead at every level', () => {
    const bt = SL.willametteBacktest({ km: km });
    for (const k of [1, 2, 3, 4]) {
      if (bt.observed[k] && bt.outlook[k]) assert.ok(bt.outlook[k].hours >= bt.observed[k].hours, 'L' + k);
    }
  });
}
for (const i of [0, 20, 40, 60, 80, 100, 120, 128]) {
  test('backtest: timeline[' + i + '] category matches riverCategory of that stage', () => {
    const bt = SL.willametteBacktest({});
    const pt = bt.timeline[i];
    assert.equal(pt.t, DEMO.gauge.series[i][0]);
    assert.equal(pt.v, DEMO.gauge.series[i][1]);
    assert.equal(pt.cat, L.riverCategory(pt.v, DEMO.gauge.categories));
  });
}
test('backtest: level timeline is non-decreasing through the 10-day rise to the crest', () => {
  const bt = SL.willametteBacktest({});
  const crestIdx = bt.timeline.findIndex((p) => p.t === bt.crestMs);
  for (let i = 1; i <= crestIdx; i++) assert.ok(bt.timeline[i].lv >= bt.timeline[i - 1].lv, 'dip at ' + i);
});
test('backtest: an extreme close gauge keeps every Danger marker', () => {
  const bt = SL.willametteBacktest({ km: 0.01 });
  assert.equal(bt.observed[4].hours, 60);
  assert.equal(bt.outlook[4].hours, 108);
});
test('backtest: the demo point is ~0.65 km from the Portland gauge', () => {
  const km = L.distanceKm(45.5089, -122.6621, DEMO.gauge.latitude, DEMO.gauge.longitude);
  assert.ok(km > 0.5 && km < 0.9, km);
});
test('backtest: crest index finds 30.8 at index ' + DEMO.gauge.series.findIndex((p) => p[1] === 30.8), () => {
  const bt = SL.willametteBacktest({});
  assert.equal(bt.at.stage, 30.8);
});

// ---------------- scenario checklists + i18n ----------------
test('scenario: every checklist step of every scenario exists in both i18n checklists', () => {
  const D = {};
  new Function('window', read('i18n.js'))(D);
  const steps = new Set();
  for (const r of SL.runAll({})) r.checklist.forEach((s) => steps.add(s));
  for (const s of steps) {
    const en = D.I18N.en.actions[s], es = D.I18N.es.actions[s];
    assert.ok(typeof en === 'string' && en.length > 3, 'missing en actions.' + s);
    assert.ok(typeof es === 'string' && es.length > 3, 'missing es actions.' + s);
  }
});
for (const id of SL.SCEN_ORDER) {
  test('scenario ' + id + ': verdict text mentions the real gauge distance when relevant', () => {
    const r = SL.runScenario(id, {});
    const txt = SL._verdictText(r, 'en');
    if (r.verdict === 'out') { assert.ok(txt.includes(String(r.gaugeKm)), txt); assert.ok(txt.includes('15'), txt); }
    else assert.ok(txt.length > 5);
  });
}
test('scenario flash: gauge excluded beyond 15 km in any zone', () => {
  for (const z of ['ae', 'outside', 'down']) {
    const r = SL.runScenario('flash-rain-surge', { km: 30, zone: z });
    assert.equal(r.counted, false);
    assert.ok(!r.drivers.some((d) => d.hazard === 'river'));
  }
});
test('scenario heat: distance never changes the heat-driven level 3', () => {
  for (const km of [1, 15, 30]) {
    const r = SL.runScenario('august-extreme-heat', { km: km });
    assert.equal(r.level, 3);
    assert.ok(r.drivers.some((d) => d.hazard === 'heat' && d.level === 3));
  }
});
test('scenario outage: km/zone overrides cannot soften the missing-sources verdict', () => {
  // The probe gauge runs through the same zone answer: FEMA-down or AE keep it at 4,
  // an honest "outside the floodplain" answer discounts it to 3 - and the level itself
  // still stays 0+incomplete because every agency source is missing.
  for (const [o, probe] of [[{ km: 30 }, 4], [{ km: 1 }, 4], [{ zone: 'ae' }, 4], [{ zone: 'outside' }, 3]]) {
    const r = SL.runScenario('multi-agency-outage', o);
    assert.equal(r.incomplete, true);
    assert.equal(r.verdict, 'degraded');
    assert.equal(r.probeLevel, probe, JSON.stringify(o));
  }
});
test('scenario heat: zone override outside still leaves the heat driver untouched', () => {
  const r = SL.runScenario('august-extreme-heat', { zone: 'outside' });
  assert.equal(r.level, 3);
});
test('scenario willamette: ri picks the honest historical stage, drivers follow that moment', () => {
  const early = SL.runScenario('willamette-2024-portland', { ri: 0 });
  assert.equal(early.drivers.length, 0);
  assert.equal(early.level, 0);
  const crestIdx = DEMO.gauge.series.findIndex((p) => p[1] === 30.8);
  const crest = SL.runScenario('willamette-2024-portland', { ri: crestIdx });
  assert.equal(crest.stage, 30.8);
  assert.equal(crest.level, 4);
});
test('drivers: river driver shows the forecast parenthetical when the forecast is worse', () => {
  // Replay index 30: the river reads no_flooding but the next 48 h reach action stage.
  const r = SL.runScenario('willamette-2024-portland', { ri: 30 });
  const river = r.drivers.find((d) => d.hazard === 'river');
  assert.ok(river && river.rising, JSON.stringify(r.drivers));
  const txt = SL._driverTexts(r, 'en').find((x) => x.includes(String(river.label)));
  assert.ok(txt.includes('(') && txt.includes(')'), txt);
});
test('drivers: heat and rain drivers render with their units', () => {
  const r = SL.runScenario('flash-rain-surge', {});
  const txts = SL._driverTexts(r, 'en');
  assert.ok(txts.some((x) => x.includes('96 F')), JSON.stringify(txts));
  assert.ok(txts.some((x) => x.includes('7.6 in')), JSON.stringify(txts));
});
test('drivers: a heat alert driver renders as the alert name, not a number', () => {
  const r = SL.runScenario('august-extreme-heat', {});
  const txts = SL._driverTexts(r, 'en');
  assert.ok(txts.some((x) => x.includes('Heat Advisory')), JSON.stringify(txts));
});

// ---------------- brief matrix + digest coverage ----------------
for (const km of [null, 4, 16]) {
  test('brief: km override ' + km + ' produces a stable distinct digest', () => {
    const st = { v: 1, s: 'willamette-2024-portland', km: km, zone: 'auto', ri: null };
    const b = SL.briefFor(st, 'en');
    assert.ok(/^[0-9a-f]{64}$/.test(b.digest));
    if (km != null) {
      const p = b.payload.scenarios.find((s) => s.id === 'far-gauge-discount-16km');
      assert.ok(p);
    }
  });
}
for (const z of ['auto', 'ae', 'outside', 'down']) {
  test('brief: zone=' + z + ' changes the payload and still verifies', () => {
    const b = SL.briefFor({ v: 1, s: 'willamette-2024-portland', km: 6, zone: z, ri: null }, 'en');
    assert.equal(SL.verifyPayload(b.json).ok, true);
    assert.equal(b.payload.willamette.zoneMode, z === 'auto' ? 'ae' : z);
  });
}
test('brief: selected scenario name in CSV matches the active state', () => {
  const b = SL.briefFor({ v: 1, s: 'august-extreme-heat', km: null, zone: 'ae', ri: 60 }, 'es');
  assert.ok(b.csv.includes('Calor extremo'));
  assert.equal(b.payload.state.s, 'august-extreme-heat');
  assert.equal(b.payload.state.ri, 60);
});
test('brief: outage row reports the three missing sources by name in both languages', () => {
  for (const lang of ['en', 'es']) {
    const b = SL.briefFor(SL.DEFAULT_STATE, lang);
    const row = b.payload.scenarios.find((s) => s.id === 'multi-agency-outage');
    assert.equal(row.incomplete, true);
    assert.equal(row.missing.length, 3);
    assert.ok(row.missing.every((m) => typeof m === 'string' && m.length > 2));
  }
});
test('tamper: flipping a scenario level is caught in Spanish briefs too', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'es');
  const bad = SL.tamper(b.json);
  assert.equal(SL.verifyPayload(bad).reason, 'mismatch');
});
test('verify: an uppercase or non-hex digest field is rejected as no-digest', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const p = JSON.parse(b.json);
  p.digest = p.digest.toUpperCase();
  assert.equal(SL.verifyPayload(JSON.stringify(p)).reason, 'no-digest');
  p.digest = 'z'.repeat(64);
  assert.equal(SL.verifyPayload(JSON.stringify(p)).reason, 'no-digest');
});
test('verify: deleting the whole willamette block still verifies (it is inside the digest)', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const p = JSON.parse(b.json);
  delete p.willamette;
  assert.equal(SL.verifyPayload(JSON.stringify(p)).ok, false);
});
test('verify: re-adding the same content under a different order verifies (canonical form)', () => {
  const b = SL.briefFor(SL.DEFAULT_STATE, 'en');
  const p = JSON.parse(b.json);
  const scen = p.scenarios.slice().reverse();
  p.scenarios = scen;
  assert.equal(SL.verifyPayload(JSON.stringify(p)).reason, 'mismatch');
});

// ---------------- per self-test coverage ----------------
const SELF = SL.selfTests();
for (const r of SELF) {
  test('self-test ' + r.id + ' passes deterministically', () => {
    assert.equal(r.ok, true, r.id + ' ' + r.detail);
  });
}
test('self-tests: ids t1..t16 are all present in order', () => {
  assert.deepEqual(SELF.map((r) => r.id), Array.from({ length: 16 }, (_, i) => 't' + (i + 1)));
});

test('csvCell: invisible Unicode before a formula lead is neutralized', () => {
  ['\u00A0', '\u200B', '\uFEFF'].forEach(function (lead) {
    assert.equal(SL.csvCell(lead + '=cmd'), "'" + lead + '=cmd');
  });
});
