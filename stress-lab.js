/* Willamette Beacon - Stress & lead-time lab. Pure JS, no network calls, works in the browser and in Node.
   Every scenario runs through the real logic.js functions, so the lab measures the shipped rules,
   not a copy of them. The UI part (mount/render) is skipped when the lab card is absent. */
(function (root, factory) {
  var L = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./logic.js') : root.BeaconLogic;
  var api = factory(L, root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BeaconStressLab = api;
})(typeof self !== 'undefined' ? self : this, function (L, root) {
  'use strict';
  var RISK_KM = 15;                 // same cutoff as app.js: only gauges this close can raise the level
  var hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var BLOCKED_KEYS = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };

  // ---------- UTF-8 (manual, so old browsers and Node agree byte for byte) ----------
  function utf8Bytes(s) {
    s = String(s);
    var out = [], i, c;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
        out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      } else if (c >= 0xd800 && c <= 0xdfff) { out.push(0xef, 0xbf, 0xbd); }  // lone surrogate -> U+FFFD
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  function utf8String(bytes) {
    var s = '', i = 0, c;
    while (i < bytes.length) {
      c = bytes[i];
      if (c < 0x80) { s += String.fromCharCode(c); i += 1; }
      else if (c < 0xe0) { s += String.fromCharCode(((c & 31) << 6) | (bytes[i + 1] & 63)); i += 2; }
      else if (c < 0xf0) { s += String.fromCharCode(((c & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 3; }
      else {
        var cp = ((c & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63);
        cp -= 0x10000; s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023)); i += 4;
      }
    }
    return s;
  }

  // ---------- SHA-256 (FIPS 180-4), pure JS, no crypto APIs ----------
  var SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256Bytes(bytes) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = bytes.length, bitLen = len * 8;
    var pad = len % 64 < 56 ? 56 - len % 64 : 120 - len % 64;
    var msg = bytes.slice();
    var i;
    for (i = 0; i < pad; i++) msg.push(i === 0 ? 0x80 : 0);
    // 64-bit big-endian length (messages here are far below 2^32 bits, so the high word is 0)
    msg.push(0, 0, 0, 0, (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255);
    var w = new Array(64);
    for (var off = 0; off < msg.length; off += 64) {
      for (i = 0; i < 16; i++) {
        var j = off + i * 4;
        w[i] = (msg[j] << 24) | (msg[j + 1] << 16) | (msg[j + 2] << 8) | msg[j + 3];
      }
      for (i = 16; i < 64; i++) {
        var a = w[i - 15], b = w[i - 2];
        var s0 = (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) >>> 0;
        var s1 = (((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10)) >>> 0;
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var x0 = H[0], x1 = H[1], x2 = H[2], x3 = H[3], x4 = H[4], x5 = H[5], x6 = H[6], x7 = H[7];
      for (i = 0; i < 64; i++) {
        var e0 = (((x0 >>> 2) | (x0 << 30)) ^ ((x0 >>> 13) | (x0 << 19)) ^ ((x0 >>> 22) | (x0 << 10))) >>> 0;
        var e1 = (((x4 >>> 6) | (x4 << 26)) ^ ((x4 >>> 11) | (x4 << 21)) ^ ((x4 >>> 25) | (x4 << 7))) >>> 0;
        var ch = (x4 & x5) ^ (~x4 & x6);
        var t1 = (x7 + e1 + ch + SHA_K[i] + w[i]) >>> 0;
        var mj = (x0 & x1) ^ (x0 & x2) ^ (x1 & x2);
        var t2 = (e0 + mj) >>> 0;
        x7 = x6; x6 = x5; x5 = x4; x4 = (x3 + t1) >>> 0; x3 = x2; x2 = x1; x1 = x0; x0 = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + x0) >>> 0; H[1] = (H[1] + x1) >>> 0; H[2] = (H[2] + x2) >>> 0; H[3] = (H[3] + x3) >>> 0;
      H[4] = (H[4] + x4) >>> 0; H[5] = (H[5] + x5) >>> 0; H[6] = (H[6] + x6) >>> 0; H[7] = (H[7] + x7) >>> 0;
    }
    var out = [];
    for (i = 0; i < 8; i++) out.push((H[i] >>> 24) & 255, (H[i] >>> 16) & 255, (H[i] >>> 8) & 255, H[i] & 255);
    return out;
  }
  function hexOf(bytes) {
    var h = '';
    for (var i = 0; i < bytes.length; i++) h += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return h;
  }
  function sha256Hex(str) { return hexOf(sha256Bytes(utf8Bytes(str))); }

  // ---------- canonical JSON: sorted object keys, only own enumerable values, no undefined ----------
  function canon(v, depth) {
    depth = depth || 0;
    if (depth > 64) throw new TypeError('JSON nesting too deep for canonicalization');
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
    if (typeof v === 'number') return isFinite(v) ? JSON.stringify(v) : 'null';
    if (Array.isArray(v)) {
      var a = [];
      for (var i = 0; i < v.length; i++) a.push(v[i] === undefined ? 'null' : canon(v[i], depth + 1));
      return '[' + a.join(',') + ']';
    }
    if (typeof v === 'object') {
      var ks = Object.keys(v).sort(), parts = [];
      for (var j = 0; j < ks.length; j++) {
        var k = ks[j];
        if (!hasOwn(v, k)) continue;
        var val = v[k];
        if (val === undefined || typeof val === 'function') continue;
        parts.push(JSON.stringify(k) + ':' + canon(val, depth + 1));
      }
      return '{' + parts.join(',') + '}';
    }
    return 'null';
  }

  // ---------- base64url, strict ----------
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64uEncode(bytes) {
    var s = '', i;
    for (i = 0; i + 2 < bytes.length; i += 3) {
      var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      s += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    var rem = bytes.length - i;
    if (rem === 1) { var a = bytes[i]; s += B64[a >> 2] + B64[(a & 3) << 4]; }
    if (rem === 2) { var b = (bytes[i] << 8) | bytes[i + 1]; s += B64[b >> 10] + B64[(b >> 4) & 63] + B64[(b & 15) << 2]; }
    return s;
  }
  function b64uDecode(s) {
    if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
    var out = [], buf = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      var v = B64.indexOf(s[i]);
      if (v < 0) return null;
      buf = (buf << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
    }
    return out;
  }

  // ---------- bundled data access (browser: window.*, Node: read sibling files once) ----------
  var _demo = null, _i18n = null;
  function demoData() {
    if (_demo) return _demo;
    if (root.BEACON_DEMO) return (_demo = root.BEACON_DEMO);
    if (typeof require === 'function' && typeof __dirname === 'string') {
      try {
        var D = {};
        new Function('window', require('fs').readFileSync(__dirname + '/demo.js', 'utf8'))(D);
        return (_demo = D.BEACON_DEMO);
      } catch (e) { return null; }
    }
    return null;
  }
  function i18nData() {
    if (_i18n) return _i18n;
    if (root.I18N) return (_i18n = root.I18N);
    if (typeof require === 'function' && typeof __dirname === 'string') {
      try {
        var D = {};
        new Function('window', require('fs').readFileSync(__dirname + '/i18n.js', 'utf8'))(D);
        return (_i18n = D.I18N);
      } catch (e) { return null; }
    }
    return null;
  }
  function tr(lang, key) {
    var d = i18nData() || { en: {} };
    var v = d[lang] && d[lang][key];
    return v == null ? d.en[key] : v;
  }
  function fmtTpl(s, o) { return String(s).replace(/\{(\w+)\}/g, function (_, k) { return o[k] == null ? '' : o[k]; }); }
  function evName(lang, e) { var m = tr(lang, 'alert_names'); return (m && typeof m === 'object' && m[e]) || e; }
  function levelName(lang, lv) { var n = tr(lang, 'level_names') || []; return n[lv] || String(lv); }

  // ---------- #bb= bookmark codec (strict, fail-closed) ----------
  var SCEN_ORDER = ['willamette-2024-portland', 'flash-rain-surge', 'august-extreme-heat', 'multi-agency-outage', 'far-gauge-discount-16km'];
  var SCEN_IDS = {};
  SCEN_ORDER.forEach(function (id) { SCEN_IDS[id] = 1; });
  var ZONE_MODES = { auto: 1, ae: 1, outside: 1, down: 1 };
  var BB_KEYS = { v: 1, s: 1, km: 1, zone: 1, ri: 1 };
  var DEFAULT_STATE = { v: 1, s: 'willamette-2024-portland', km: null, zone: 'auto', ri: null };

  function seriesLen() { var d = demoData(); return d && d.gauge && d.gauge.series ? d.gauge.series.length : 0; }
  function crestIdx() {
    var d = demoData(), s = d.gauge.series, bi = 0;
    for (var i = 0; i < s.length; i++) if (s[i][1] > s[bi][1]) bi = i;
    return bi;
  }

  // Normalize a parsed object into a lab state, or null when anything is off.
  // Every read goes through hasOwnProperty so hostile keys (__proto__, constructor) fail closed.
  function normState(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    var proto = Object.getPrototypeOf(o);
    if (proto !== null && proto !== Object.prototype) return null;
    var out = { v: 1, s: null, km: null, zone: 'auto', ri: null };
    for (var k in o) {
      if (!hasOwn(o, k)) continue;
      if (BLOCKED_KEYS[k] || !hasOwn(BB_KEYS, k)) return null;
      var val = o[k];
      if (val === undefined) continue;
      if (k === 'v') { if (val !== 1) return null; }
      else if (k === 's') { if (typeof val !== 'string' || !hasOwn(SCEN_IDS, val)) return null; out.s = val; }
      else if (k === 'km') {
        if (val !== null) {
          if (typeof val !== 'number' || !isFinite(val) || val < 0 || val > 200) return null;
          out.km = Math.round(val * 10) / 10;
        }
      }
      else if (k === 'zone') { if (typeof val !== 'string' || !hasOwn(ZONE_MODES, val)) return null; out.zone = val; }
      else if (k === 'ri') {
        if (val !== null) {
          var n = seriesLen();
          if (typeof val !== 'number' || !isFinite(val) || Math.floor(val) !== val || val < 0 || (n && val >= n)) return null;
          out.ri = val;
        }
      }
    }
    if (out.s == null) return null;
    return out;
  }

  function encodeState(state) {
    var n = normState(state);
    if (!n) return null;
    return '#bb=' + b64uEncode(utf8Bytes(canon(n)));
  }
  function decodeHash(hash) {
    if (typeof hash !== 'string') return null;
    var h = hash;
    var hi = h.indexOf('#');
    if (hi >= 0) h = h.slice(hi + 1);
    if (h.indexOf('bb=') !== 0) return null;
    var bytes = b64uDecode(h.slice(3));
    if (!bytes) return null;
    var parsed;
    try { parsed = JSON.parse(utf8String(bytes)); } catch (e) { return null; }
    return normState(parsed);
  }
  function shareURL(state, href) {
    var n = normState(state);
    if (!n) return null;
    try {
      var u = new URL(href);
      u.hash = 'bb=' + b64uEncode(utf8Bytes(canon(n)));
      return u.href;
    } catch (e) { return null; }
  }

  // ---------- scenario engine (runs through the real logic.js functions) ----------
  function zoneInfoFor(mode, authored) {
    var k = mode === 'auto' ? authored : mode;
    if (k === 'ae') return { key: 'ae', info: L.floodZoneInfo('AE', null, 'T') };
    if (k === 'outside') return { key: 'outside', info: L.floodZoneInfo('X', 'AREA OF MINIMAL FLOOD HAZARD', 'F') };
    if (k === 'down') return { key: 'down', info: L.floodZoneInfo(null) };
    return { key: 'ae', info: L.floodZoneInfo('AE', null, 'T') };
  }

  // Mirrors app.js demoAlerts(): the re-created example warning only appears once the river
  // (observed or next-48-h "forecast") reaches minor flooding.
  function demoAlertFor(cat, fcat) {
    var lv = Math.max(L.riverLevel(cat), L.riverLevel(fcat || 'no_flooding'));
    if (lv < 2) return [];
    return [{ event: 'Flood Warning', severity: 'Severe', headline: 'Flood Warning for the Willamette River at Portland (re-created example)', areaDesc: 'Multnomah County, OR' }];
  }

  function cleanOpts(opts) {
    opts = opts || {};
    var km = (typeof opts.km === 'number' && isFinite(opts.km) && opts.km >= 0 && opts.km <= 500) ? opts.km : null;
    var zone = hasOwn(ZONE_MODES, opts.zone) ? opts.zone : 'auto';
    var n = seriesLen();
    var ri = (typeof opts.ri === 'number' && isFinite(opts.ri) && Math.floor(opts.ri) === opts.ri && opts.ri >= 0 && (!n || opts.ri < n)) ? opts.ri : null;
    return { km: km, zone: zone, ri: ri };
  }

  function verdictFor(r) {
    if (r.incomplete) return 'degraded';
    if (r.counted === false) return 'out';
    if (r.discount) return 'discount';
    if (r.zoneKey === 'down' && r.hadGauge) return 'nodiscount';
    return 'full';
  }

  function finish(res, zone, extra) {
    res.checklist = L.buildChecklist(res.risk, zone.info);
    res.level = res.risk.level;
    res.drivers = res.risk.drivers;
    res.incomplete = res.risk.incomplete;
    res.missing = res.risk.missing;
    res.zoneKey = zone.key;
    for (var k in extra) res[k] = extra[k];
    res.verdict = verdictFor(res);
    delete res.risk;
    return res;
  }

  function runScenario(id, opts) {
    var o = cleanOpts(opts);
    var demo = demoData();
    var zone, gauge, rg, alerts, risk, res;
    if (id === 'willamette-2024-portland') {
      if (!demo) return null;
      var g = demo.gauge;
      var idx = o.ri != null ? o.ri : crestIdx();
      var r = L.replayAt(g.series, g.categories, g.series[idx][0]);
      var km = o.km != null ? o.km : L.distanceKm(45.5089, -122.6621, g.latitude, g.longitude);
      zone = zoneInfoFor(o.zone, 'ae');
      gauge = { name: g.name, km: km, category: r.category, forecastCategory: r.forecastCategory };
      rg = L.riskGauges([gauge], zone.info, RISK_KM);
      alerts = demoAlertFor(r.category, r.forecastCategory);
      risk = L.overallRisk({ alerts: alerts, gauges: rg, missing: [] });
      res = { id: id, risk: risk, hadGauge: true };
      return finish(res, zone, {
        counted: rg.length > 0, discount: rg.length > 0 && rg[0].category !== gauge.category,
        gaugeKm: Math.round(km * 100) / 100, stage: r.stage, obsTime: r.obsTime, idx: idx,
        rawCategory: gauge.category, adjCategory: rg.length ? rg[0].category : null
      });
    }
    if (id === 'flash-rain-surge') {
      zone = zoneInfoFor(o.zone, 'ae');
      var fkm = o.km != null ? o.km : 6;
      gauge = { name: 'Willamette River at Portland', km: fkm, category: 'minor', forecastCategory: 'minor' };
      rg = L.riskGauges([gauge], zone.info, RISK_KM);
      alerts = [{ event: 'Flash Flood Warning', severity: 'Severe', headline: 'Flash Flood Warning (scenario example)', areaDesc: 'Multnomah County, OR' }];
      risk = L.overallRisk({ alerts: alerts, gauges: rg, maxHeatIndex: 96, rain24: 7.6, missing: [] });
      res = { id: id, risk: risk, hadGauge: true };
      return finish(res, zone, {
        counted: rg.length > 0, discount: rg.length > 0 && rg[0].category !== gauge.category,
        gaugeKm: fkm, rain24: 7.6, rawCategory: gauge.category, adjCategory: rg.length ? rg[0].category : null
      });
    }
    if (id === 'august-extreme-heat') {
      zone = zoneInfoFor(o.zone, 'ae');
      var hi = L.heatIndexF(112, 30);
      var hkm = o.km != null ? o.km : 9;
      gauge = { name: 'Willamette River at Salem', km: hkm, category: 'no_flooding', forecastCategory: 'no_flooding' };
      rg = L.riskGauges([gauge], zone.info, RISK_KM);
      alerts = [{ event: 'Heat Advisory', severity: 'Moderate', headline: 'Heat Advisory (scenario example)', areaDesc: 'Multnomah County, OR' }];
      risk = L.overallRisk({ alerts: alerts, gauges: rg, maxHeatIndex: hi, rain24: 0.1, missing: [] });
      res = { id: id, risk: risk, hadGauge: true };
      return finish(res, zone, {
        counted: rg.length > 0, discount: false, gaugeKm: hkm, tempF: 112, rh: 30, heatIndex: hi
      });
    }
    if (id === 'multi-agency-outage') {
      zone = zoneInfoFor(o.zone, 'down');
      // Every source that could raise the level failed: alerts, gauges and forecast all missing.
      risk = L.overallRisk({ alerts: [], gauges: [], missing: ['alerts', 'rivers', 'weather'] });
      res = { id: id, risk: risk, hadGauge: false };
      // And the paired invariant: if one gauge DID answer "major" while FEMA is down, no discount applies.
      var probe = L.riskGauges([{ name: 'Willamette River at Portland', km: 4, category: 'major' }], zone.info, RISK_KM);
      return finish(res, zone, {
        counted: true, discount: false, gaugeKm: null,
        probeLevel: L.overallRisk({ alerts: [], gauges: probe, missing: ['alerts', 'weather'] }).level
      });
    }
    if (id === 'far-gauge-discount-16km') {
      zone = zoneInfoFor(o.zone, 'outside');
      var dkm = o.km != null ? o.km : 16;
      gauge = { name: 'Willamette River at Salem', km: dkm, category: 'major', forecastCategory: 'major' };
      rg = L.riskGauges([gauge], zone.info, RISK_KM);
      risk = L.overallRisk({ alerts: [], gauges: rg, missing: [] });
      res = { id: id, risk: risk, hadGauge: true };
      return finish(res, zone, {
        counted: rg.length > 0, discount: rg.length > 0 && rg[0].category !== gauge.category,
        gaugeKm: dkm, rawCategory: gauge.category, adjCategory: rg.length ? rg[0].category : null
      });
    }
    return null;
  }

  function runAll(opts) {
    var out = [];
    for (var i = 0; i < SCEN_ORDER.length; i++) {
      var r = runScenario(SCEN_ORDER[i], opts);
      if (r) out.push(r);
    }
    return out;
  }

  // ---------- Willamette backtest lead-time analyzer ----------
  // levelFn mirrors app.js demoLevelFn(): gauge -> distance rule -> zone adjustment -> demo alert -> overall level.
  function labLevelFn(km, zoneInfo) {
    var g = demoData().gauge;
    return function (cat, fcat) {
      var gauge = { name: g.name, km: km, category: cat, forecastCategory: fcat };
      return L.overallRisk({ alerts: demoAlertFor(cat, fcat), gauges: L.riskGauges([gauge], zoneInfo, RISK_KM) }).level;
    };
  }

  function willametteBacktest(opts) {
    var demo = demoData();
    if (!demo) return null;
    var o = cleanOpts(opts);
    var g = demo.gauge;
    var km = o.km != null ? o.km : L.distanceKm(45.5089, -122.6621, g.latitude, g.longitude);
    var zone = zoneInfoFor(o.zone, 'ae');
    var fn = labLevelFn(km, zone.info);
    var leads = L.replayLeadTimes(g.series, g.categories, fn);
    var idx = o.ri != null ? o.ri : crestIdx();
    var at = L.replayAt(g.series, g.categories, g.series[idx][0]);
    var timeline = g.series.map(function (p) {
      var r = L.replayAt(g.series, g.categories, p[0]);
      return { t: p[0], v: p[1], cat: r.category, lv: fn(r.category, r.forecastCategory) };
    });
    return {
      crestFt: leads.crestFt, crestMs: leads.crestMs, observed: leads.observed, outlook: leads.outlook,
      km: Math.round(km * 100) / 100, zoneKey: zone.key, idx: idx,
      at: { t: g.series[idx][0], stage: at.stage, category: at.category, level: fn(at.category, at.forecastCategory) },
      timeline: timeline
    };
  }

  // ---------- CSV / Markdown / JSON exporters ----------
  // Formula-safe: cells starting with = + - @ tab CR (even behind leading whitespace)
  // get a leading quote so a hostile label can't turn a downloaded CSV into a command.
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/^[\s\u0085\u180E\u200B\u200C\u200D\u2060\uFEFF]*[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function csvRow(cells) { return cells.map(csvCell).join(',') + '\r\n'; }

  function driverText(d, lang) {
    var hz = tr(lang, 'hz') || {};
    var name = hz[d.hazard] || d.hazard;
    if (d.source === 'alert') return name + ': ' + evName(lang, d.label);
    if (d.hazard === 'river') return name + ': ' + String(d.label) + (d.rising ? ' (' + tr(lang, 'fcst_short') + ')' : '');
    if (d.hazard === 'heat') return name + ': ' + d.label + ' F';
    if (d.hazard === 'rain') return name + ': ' + d.label + ' in';
    return name + (d.label != null ? ': ' + d.label : '');
  }
  function driverTexts(res, lang) {
    return res.drivers.map(function (d) { return driverText(d, lang); });
  }
  function missingText(res, lang) {
    var names = tr(lang, 'src_names') || {};
    return res.missing.map(function (m) { return names[m] || m; }).join(', ');
  }
  function verdictText(res, lang) {
    var key = { degraded: 'lab_v_degraded', out: 'lab_v_out', discount: 'lab_v_discount', nodiscount: 'lab_v_nodiscount', full: 'lab_v_full' }[res.verdict] || 'lab_v_full';
    return fmtTpl(tr(lang, key), { km: res.gaugeKm, r: RISK_KM });
  }

  // One canonical digest-stamped payload per state key; page fingerprint, JSON, CSV and MD all reuse it.
  var briefCache = {};
  function briefKey(state, lang) { return canon({ s: state.s, km: state.km, zone: state.zone, ri: state.ri, lang: lang }); }
  function buildPayload(state, lang) {
    var n = normState(state);
    if (!n) return null;
    var o = cleanOpts(n);
    var scen = runAll(o);
    var bt = willametteBacktest(o);
    var obs4 = bt && bt.observed[4], out4 = bt && bt.outlook[4];
    var payload = {
      schema: 'willamette-beacon-brief/1',
      lang: lang,
      asOfMs: bt ? bt.at.t : null,
      state: n,
      scenarios: scen.map(function (r) {
        return { id: r.id, name: tr(lang, 'lab_s_' + ({ 'willamette-2024-portland': 'willamette', 'flash-rain-surge': 'flash', 'august-extreme-heat': 'heat', 'multi-agency-outage': 'outage', 'far-gauge-discount-16km': 'far' })[r.id]),
          level: r.level, drivers: driverTexts(r, lang), incomplete: r.incomplete, missing: res0missing(r, lang),
          verdict: verdictText(r, lang), checklistSteps: r.checklist.length };
      }),
      willamette: bt ? {
        gauge: 'Synthetic Willamette River at Portland planning gauge', crestFt: bt.crestFt, crestMs: bt.crestMs,
        observedDangerHours: obs4 ? obs4.hours : null, outlookDangerHours: out4 ? out4.hours : null,
        outlookIsHindsight: true, gaugeKm: bt.km, zoneMode: bt.zoneKey,
        selected: { ms: bt.at.t, stageFt: bt.at.stage, category: bt.at.category, level: bt.at.level }
      } : null,
      note: tr(lang, 'lab_integrity')
    };
    payload.digest = sha256Hex(canon(payload));
    return payload;
  }
  function res0missing(r, lang) {
    return r.missing.map(function (m) { var names = tr(lang, 'src_names') || {}; return names[m] || m; });
  }
  function briefFor(state, lang) {
    lang = lang === 'es' ? 'es' : 'en';
    var key = briefKey(state, lang);
    if (briefCache[key]) return briefCache[key];
    var payload = buildPayload(state, lang);
    if (!payload) return null;
    var ordered = JSON.parse(canon(payload));
    var json = JSON.stringify(ordered, null, 2) + '\n';
    var csv = '', md = '', i, r;
    csv += csvRow(['# willamette-beacon-audited-brief', 'schema', payload.schema]);
    csv += csvRow(['# generated-from', 'replay-asof-ms', payload.asOfMs]);
    csv += csvRow(['# sha256', payload.digest]);
    csv += csvRow(['# integrity', 'tamper-evident digest, not a signature']);
    csv += csvRow(['scenario', 'level', 'incomplete', 'missing', 'drivers', 'verdict', 'checklist_steps']);
    for (i = 0; i < payload.scenarios.length; i++) {
      r = payload.scenarios[i];
      csv += csvRow([r.name, r.level, r.incomplete, (r.missing || []).join(' | '), r.drivers.join(' | '), r.verdict, r.checklistSteps]);
    }
    var h = payload.willamette;
    md += '# Willamette Beacon: ' + (tr(lang, 'lab_exp_h') || 'Audited brief') + '\n\n';
    md += '| ' + tr(lang, 'lab_th_name') + ' | ' + tr(lang, 'lab_th_level') + ' | ' + tr(lang, 'lab_th_drivers') + ' | ' + tr(lang, 'lab_th_verdict') + ' |\n';
    md += '|---|---|---|---|\n';
    for (i = 0; i < payload.scenarios.length; i++) {
      r = payload.scenarios[i];
      md += '| ' + r.name + ' | ' + r.level + ' | ' + r.drivers.join('; ') + ' | ' + r.verdict + ' |\n';
    }
    if (h) {
      md += '\n' + h.gauge + ': ' + fmtTpl(tr(lang, 'lab_obs4'), { h: h.observedDangerHours, c: h.crestFt }) + '. ' +
        fmtTpl(tr(lang, 'lab_out4'), { h: h.outlookDangerHours }) + '\n';
    }
    md += '\nSHA-256: `' + payload.digest + '`\n';
    var brief = { key: key, payload: payload, digest: payload.digest, json: json, csv: csv, md: md };
    briefCache[key] = brief;
    return brief;
  }

  // Verify a previously exported JSON brief: recompute the digest over everything except the digest field.
  function verifyPayload(text) {
    var p;
    try { p = JSON.parse(text); } catch (e) { return { ok: false, reason: 'malformed' }; }
    if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.digest !== 'string' || !/^[0-9a-f]{64}$/.test(p.digest)) {
      return { ok: false, reason: 'no-digest' };
    }
    var expected = p.digest;
    delete p.digest;
    var actual;
    try { actual = sha256Hex(canon(p)); } catch (e) { return { ok: false, reason: 'malformed' }; }
    return { ok: actual === expected, reason: actual === expected ? 'match' : 'mismatch', expected: expected, actual: actual };
  }
  // Flip one field in an exported brief (the on-page "tamper" demo).
  function tamper(jsonText) {
    var p;
    try { p = JSON.parse(jsonText); } catch (e) { return null; }
    if (!p || typeof p !== 'object' || !Array.isArray(p.scenarios) || !p.scenarios.length || typeof p.scenarios[0].level !== 'number') return null;
    p.scenarios[0].level = (p.scenarios[0].level + 1) % 5;
    return JSON.stringify(p, null, 2) + '\n';
  }

  // ---------- deterministic self-tests (run in page and in Node) ----------
  function selfTests() {
    var out = [];
    function add(id, fn) {
      try { out.push({ id: id, ok: !!fn(), detail: '' }); }
      catch (e) { out.push({ id: id, ok: false, detail: String(e && e.message || e) }); }
    }
    add('t1', function () { return sha256Hex('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'; });
    add('t2', function () { return sha256Hex('') === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'; });
    add('t3', function () {
      return sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq') ===
        '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1';
    });
    add('t4', function () {
      var s = new Array(1000001).join('a');
      return sha256Hex(s) === 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0';
    });
    add('t5', function () {
      var sets = [['alerts'], ['rivers'], ['weather'], ['alerts', 'rivers'], ['alerts', 'weather'], ['rivers', 'weather'], ['alerts', 'rivers', 'weather']];
      for (var i = 0; i < sets.length; i++) {
        var r = L.overallRisk({ alerts: [], gauges: [], missing: sets[i] });
        if (!r.incomplete || r.level !== 0) return false;
      }
      return true;
    });
    add('t6', function () {
      var z = L.floodZoneInfo('AE', null, 'T');
      var inside = L.riskGauges([{ name: 'g', km: 15, category: 'major' }], z, RISK_KM);
      var outside = L.riskGauges([{ name: 'g', km: 15.01, category: 'major' }], z, RISK_KM);
      return inside.length === 1 && inside[0].category === 'major' && outside.length === 0;
    });
    add('t7', function () {
      var g = [{ name: 'g', km: 4, category: 'major' }];
      var disc = L.riskGauges(g, L.floodZoneInfo('X', 'AREA OF MINIMAL FLOOD HAZARD', 'F'), RISK_KM)[0].category === 'moderate';
      var ae = L.riskGauges(g, L.floodZoneInfo('AE', null, 'T'), RISK_KM)[0].category === 'major';
      var down = L.riskGauges(g, L.floodZoneInfo(null), RISK_KM)[0].category === 'major';
      var d = L.riskGauges(g, L.floodZoneInfo('D', '', 'F'), RISK_KM)[0].category === 'major';
      var nodata = L.riskGauges(g, { key: 'nodata', level: 0 }, RISK_KM)[0].category === 'major';
      return disc && ae && down && d && nodata;
    });
    add('t8', function () {
      // Rothfusz low-RH adjustment (RH<13, 80<=T<=112) lowers the value vs the unadjusted regression.
      var low = L.heatIndexF(105, 10) < L.heatIndexF(105, 13);
      // High-RH adjustment (RH>85, 80<=T<=87) raises the value.
      var high = L.heatIndexF(84, 90) > L.heatIndexF(84, 85);
      var table = L.heatIndexF(90, 60) >= 99 && L.heatIndexF(90, 60) <= 101;
      return low && high && table;
    });
    add('t9', function () {
      var bt = willametteBacktest({});
      return bt && bt.observed[4] && bt.observed[4].hours === 60 && bt.outlook[4] && bt.outlook[4].hours === 108 && bt.crestFt === 30.8;
    });
    add('t10', function () {
      var g = demoData().gauge;
      var r = L.replayAt(g.series, g.categories, g.series[40][0]);
      return r.stage === g.series[40][1] && r.obsTime <= g.series[40][0];
    });
    add('t11', function () {
      var d = i18nData();
      if (!d || !d.en || !d.es) return false;
      var keys = Object.keys(d.en).filter(function (k) { return k.indexOf('lab_') === 0; });
      for (var i = 0; i < keys.length; i++) if (d.es[keys[i]] == null) return false;
      var en = runAll({}), es = runAll({});
      for (i = 0; i < en.length; i++) {
        if (en[i].level !== es[i].level || en[i].drivers.length !== es[i].drivers.length || en[i].incomplete !== es[i].incomplete) return false;
      }
      return true;
    });
    add('t12', function () {
      return csvCell('=CMD()') === "'=CMD()" && csvCell('+1') === "'+1" && csvCell('-2') === "'-2" &&
        csvCell('@x') === "'@x" && csvCell('\tbad') === "'\tbad" &&
        csvCell('\uFF1D1+1') === "'\uFF1D1+1" && csvCell('\uFF0B1') === "'\uFF0B1" &&
        csvCell('\uFF0D2') === "'\uFF0D2" && csvCell('\uFF20x') === "'\uFF20x";
    });
    add('t13', function () {
      var b = briefFor(DEFAULT_STATE, 'en');
      if (!b || !verifyPayload(b.json).ok) return false;
      var bad = tamper(b.json);
      return bad != null && !verifyPayload(bad).ok && verifyPayload(bad).reason === 'mismatch';
    });
    add('t14', function () {
      var st = { v: 1, s: 'far-gauge-discount-16km', km: 16, zone: 'outside', ri: 30 };
      var h = encodeState(st);
      var back = decodeHash(h);
      if (!back || back.s !== st.s || back.km !== 16 || back.zone !== 'outside' || back.ri !== 30) return false;
      if (decodeHash('#bb=' + b64uEncode(utf8Bytes('{"__proto__":{"x":1},"s":"willamette-2024-portland","v":1}'))) !== null) return false;
      if (decodeHash('#bb=%%%') !== null || decodeHash('#bb=') !== null || decodeHash('nonsense') !== null) return false;
      return true;
    });
    add('t15', function () {
      var b = briefFor(DEFAULT_STATE, 'en');
      if (!b) return false;
      var inCsv = b.csv.indexOf('# sha256,' + b.digest) >= 0;
      var inMd = b.md.indexOf('SHA-256: `' + b.digest + '`') >= 0;
      var inJson = JSON.parse(b.json).digest === b.digest;
      return inCsv && inMd && inJson;
    });
    add('t16', function () {
      var a = sha256Hex(canon({ b: 1, a: 2 }));
      var bb = sha256Hex(canon({ a: 2, b: 1 }));
      var c = sha256Hex(canon({ a: 2, b: 3 }));
      return a === bb && a !== c;
    });
    return out;
  }

  // ---------- UI (browser only; mount() is a no-op without the lab card) ----------
  var ctx = null, S = { v: 1, s: 'willamette-2024-portland', km: null, zone: 'auto', ri: null };
  var LV_COLOR = { 0: '#1d7f46', 1: '#33669e', 2: '#e0ad12', 3: '#b4500f', 4: '#b3122e' };
  var SCEN_I18N = {
    'willamette-2024-portland': 'lab_s_willamette', 'flash-rain-surge': 'lab_s_flash', 'august-extreme-heat': 'lab_s_heat',
    'multi-agency-outage': 'lab_s_outage', 'far-gauge-discount-16km': 'lab_s_far'
  };

  function mount(c) {
    if (typeof document === 'undefined') return false;
    var card = document.getElementById('labCard');
    if (!card) return false;
    ctx = c;
    var st = decodeHash(typeof location !== 'undefined' ? location.hash : '');
    if (st) S = st;
    // A shared link can carry a replay moment: hand it to the app's own replay so both
    // sliders agree (ctx.replay is a no-op outside demo mode, where the lab marker alone
    // carries the choice).
    if (S.ri != null && ctx && ctx.replay) {
      var g = demoData() && demoData().gauge;
      if (g && g.series[S.ri]) ctx.replay(g.series[S.ri][0]);
    }
    card.hidden = false;
    render();
    return true;
  }

  function t(k) { return ctx.t(k); }
  function esc(s) { return ctx.esc(s); }
  function lang() { return ctx.lang(); }

  function updateHash() {
    if (typeof history === 'undefined' || typeof location === 'undefined') return;
    var u = shareURL(S, location.href);
    if (u) { try { history.replaceState(null, '', u); } catch (e) { } }
  }

  function labChartSVG(bt) {
    var g = demoData().gauge, s = g.series;
    var W = 640, H = 300, P = { l: 38, r: 10, t: 14, b: 44 };
    var stripH = 12, stripY = H - P.b + 26;
    var t0 = s[0][0], t1 = s[s.length - 1][0];
    var vmin = 0, vmax = 60;
    function X(ms) { return P.l + (ms - t0) / (t1 - t0) * (W - P.l - P.r); }
    function Y(v) { return P.t + (1 - (v - vmin) / (vmax - vmin)) * (stripY - 14 - P.t); }
    var out = [];
    var catCol = { action: '#8a6a00', minor: '#b4500f', moderate: '#b3122e', major: '#6b0018' };
    ['action', 'minor', 'moderate', 'major'].forEach(function (k) {
      var st = g.categories[k] && g.categories[k].stage;
      if (st == null || st < -900) return;
      out.push('<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + Y(st).toFixed(1) + '" y2="' + Y(st).toFixed(1) + '" stroke="' + catCol[k] + '" stroke-dasharray="2 4" stroke-width="1.2"/>');
      out.push('<text x="' + (P.l + 4) + '" y="' + (Y(st) - 3).toFixed(1) + '" font-size="10" fill="' + catCol[k] + '">' + esc((tr(lang(), 'cat') || {})[k] || k) + ' ' + st + '</text>');
    });
    // stage curve
    out.push('<path d="' + s.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1); }).join('') +
      '" fill="none" stroke="#0e7c86" stroke-width="2.2" stroke-linejoin="round"/>');
    // Beacon level per reading, as a color strip along the x axis
    for (var i = 0; i < bt.timeline.length; i++) {
      var p = bt.timeline[i];
      var x0 = X(p.t), x1 = i + 1 < bt.timeline.length ? X(bt.timeline[i + 1].t) : x0 + 2;
      out.push('<rect x="' + x0.toFixed(1) + '" y="' + stripY + '" width="' + Math.max(1, x1 - x0 - 0.4).toFixed(1) + '" height="' + stripH + '" fill="' + (LV_COLOR[p.lv] || '#4a5a64') + '"/>');
    }
    // lead-time markers: no look-ahead Danger (solid) and 48-h outlook Danger (open, labelled hindsight)
    function mark(ms, fill, label) {
      var pt = null;
      for (var j = 0; j < s.length; j++) if (s[j][0] === ms) { pt = s[j]; break; }
      var y = pt ? Y(pt[1]) : stripY - 2;
      out.push('<line x1="' + X(ms).toFixed(1) + '" x2="' + X(ms).toFixed(1) + '" y1="' + P.t + '" y2="' + stripY + '" stroke="#0b2a3c" stroke-width="1" stroke-dasharray="3 3"/>');
      out.push('<circle data-t="' + ms + '" class="lab-pt" cx="' + X(ms).toFixed(1) + '" cy="' + y.toFixed(1) + '" r="5" fill="' + fill + '" stroke="#0b2a3c" stroke-width="1.4"/>');
    }
    var catNames = tr(lang(), 'cat') || {};
    if (bt.observed[4]) {
      var op = null;
      for (var oi = 0; oi < s.length; oi++) if (s[oi][0] === bt.observed[4].at) { op = s[oi]; break; }
      mark(bt.observed[4].at, '#b3122e', fmtTpl(tr(lang(), 'lab_pt'), { t: ctx.fmtTime(bt.observed[4].at, true), s: op ? op[1] : '', lv: levelName(lang(), 4) }));
    }
    if (bt.outlook[4]) {
      var tp = null;
      for (var ti = 0; ti < s.length; ti++) if (s[ti][0] === bt.outlook[4].at) { tp = s[ti]; break; }
      mark(bt.outlook[4].at, '#fff', fmtTpl(tr(lang(), 'lab_pt'), { t: ctx.fmtTime(bt.outlook[4].at, true), s: tp ? tp[1] : '', lv: levelName(lang(), 4) }));
    }
    // crest marker
    out.push('<circle data-t="' + bt.crestMs + '" class="lab-pt" cx="' + X(bt.crestMs).toFixed(1) + '" cy="' + Y(bt.crestFt).toFixed(1) + '" r="5.5" fill="#0b2a3c"/>');
    // selected replay moment
    var sp = s[bt.idx];
    out.push('<circle data-t="' + sp[0] + '" class="lab-pt lab-sel" cx="' + X(sp[0]).toFixed(1) + '" cy="' + Y(sp[1]).toFixed(1) + '" r="6" fill="none" stroke="#0b2a3c" stroke-width="2.4"/>');
    // x labels: a few day ticks
    var days = Math.max(1, Math.round((t1 - t0) / 864e5)), step = Math.max(1, Math.ceil(days / 7));
    var first = Math.ceil((t0 - 8 * 36e5) / 864e5) * 864e5 + 8 * 36e5;
    for (var tm = first; tm <= t1; tm += step * 864e5) {
      out.push('<text x="' + X(tm).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle" font-size="10" fill="#5a6b76">' +
        esc(new Date(tm).toLocaleDateString(ctx.locale(), { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })) + '</text>');
    }
    return out.join('');
  }

  function scenRowHTML(r) {
    var nm = tr(lang(), SCEN_I18N[r.id]) || r.id;
    var drivers = r.drivers.length ? driverTexts(r, lang()).map(esc).join('<br>') : esc(tr(lang(), 'lab_none'));
    if (r.incomplete) drivers += '<br><span class="lab-miss">' + esc(fmtTpl(tr(lang(), 'lab_missing'), { list: missingText(r, lang()) })) + '</span>';
    var det = [];
    if (r.stage != null) det.push(r.stage + ' ' + t('ft'));
    if (r.heatIndex != null) det.push(r.heatIndex + ' F');
    if (r.gaugeKm != null) det.push(fmtTpl(t('lab_km_val'), { km: r.gaugeKm, mi: L.kmToMi(r.gaugeKm) }));
    if (det.length) drivers += '<br><span class="lab-miss">' + esc(det.join(' · ')) + '</span>';
    return '<tr data-s="' + esc(r.id) + '" aria-current="' + (r.id === S.s) + '"><th scope="row"><button type="button" class="lab-scen" data-s="' + esc(r.id) + '">' + esc(nm) + '</button></th>' +
      '<td><span class="badge b' + r.level + '">' + r.level + '</span></td><td data-label="' + esc(t('lab_th_drivers')) + '">' + drivers + '</td>' +
      '<td data-label="' + esc(t('lab_th_verdict')) + '">' + esc(verdictText(r, lang())) + '<br><span class="lab-miss">' + esc(fmtTpl(t('lab_steps'), { n: r.checklist.length })) + '</span></td></tr>';
  }

  function render() {
    if (!ctx || typeof document === 'undefined') return;
    var body = document.getElementById('labBody');
    if (!body) return;
    var opts = { km: S.km, zone: S.zone, ri: S.ri };
    var scen = runAll(opts);
    var bt = willametteBacktest(opts);
    var brief = briefFor(S, lang());
    var catNames = tr(lang(), 'cat') || {};

    var h = '<div class="lab-grid">';
    h += '<section class="lab-block"><h4>' + esc(t('lab_scen_h')) + '</h4>' +
      '<table class="lab-table"><thead><tr><th>' + esc(t('lab_th_name')) + '</th><th>' + esc(t('lab_th_level')) + '</th><th>' + esc(t('lab_th_drivers')) + '</th><th>' + esc(t('lab_th_verdict')) + '</th></tr></thead><tbody>' +
      scen.map(scenRowHTML).join('') + '</tbody></table>' +
      '<div class="lab-ctl"><label class="lab-kmon"><input type="checkbox" id="labKmOn"' + (S.km != null ? ' checked' : '') + '> ' + esc(t('lab_km_on')) + '</label>' +
      '<input type="range" id="labKm" min="1" max="30" step="0.5" aria-label="' + esc(t('lab_km_on')) + '" value="' + (S.km != null ? S.km : 16) + '"' + (S.km == null ? ' disabled' : '') + '>' +
      '<output id="labKmOut">' + (S.km != null ? esc(fmtTpl(t('lab_km_val'), { km: S.km, mi: L.kmToMi(S.km) })) : esc(t('lab_km_auto'))) + '</output></div>' +
      '<div class="lab-ctl"><label for="labZone">' + esc(t('lab_zone')) + '</label> <select id="labZone">' +
      ['auto', 'ae', 'outside', 'down'].map(function (z) {
        return '<option value="' + z + '"' + (S.zone === z ? ' selected' : '') + '>' + esc(t('lab_zone_' + z)) + '</option>';
      }).join('') + '</select></div></section>';

    h += '<section class="lab-block"><h4>' + esc(t('lab_back_h')) + '</h4>';
    if (bt) {
      var obs4 = bt.observed[4], out4 = bt.outlook[4];
      h += '<svg id="labChart" viewBox="0 0 640 300" role="group" aria-label="' + esc(t('lab_chart_aria')) + '">' + labChartSVG(bt) + '</svg>' +
        '<div class="lab-ctl"><label for="labRi" class="sr">' + esc(t('lab_replay')) + '</label>' +
        '<input type="range" id="labRi" min="0" max="' + (demoData().gauge.series.length - 1) + '" step="1" value="' + bt.idx + '">' +
        '<output id="labRiOut">' + esc(fmtTpl(t('lab_sel'), { t: ctx.fmtTime(bt.at.t, true), s: bt.at.stage, cat: catNames[bt.at.category] || bt.at.category, lv: bt.at.level })) + '</output></div>' +
        '<p class="lab-lead">' + (obs4 ? esc(fmtTpl(t('lab_obs4'), { h: obs4.hours, c: bt.crestFt })) : esc(t('lab_obs_none'))) + ' · ' +
        (out4 ? esc(fmtTpl(t('lab_out4'), { h: out4.hours })) : esc(t('lab_out_none'))) + '</p>';
    } else h += '<p class="empty">-</p>';
    h += '</section>';

    h += '<section class="lab-block"><h4>' + esc(t('lab_exp_h')) + '</h4>' +
      '<p class="lab-digest">' + esc(t('lab_digest_lbl')) + ' <code id="labDigest">' + (brief ? brief.digest : '-') + '</code></p>' +
      '<div class="lab-btns">' +
      '<button type="button" id="labJson">' + esc(t('lab_btn_json')) + '</button>' +
      '<button type="button" id="labCsv">' + esc(t('lab_btn_csv')) + '</button>' +
      '<button type="button" id="labMd">' + esc(t('lab_btn_md')) + '</button>' +
      '<button type="button" id="labLink">' + esc(t('lab_btn_link')) + '</button>' +
      '<button type="button" id="labVerify">' + esc(t('lab_btn_verify')) + '</button></div>' +
      '<p class="lab-msg" id="labMsg" role="status" aria-live="polite"></p>' +
      '<p class="fine">' + esc(t('lab_integrity')) + '</p></section>';

    h += '<section class="lab-block"><h4>' + esc(t('lab_test_h')) + '</h4>' +
      '<button type="button" id="labRun">' + esc(t('lab_btn_run')) + '</button> <output id="labCount"></output>' +
      '<ul id="labTests" class="lab-tests"></ul></section>';
    h += '</div>';
    body.innerHTML = h;
    wire();
  }

  function download(name, text, type) {
    try {
      var blob = new Blob([text], { type: type || 'text/plain' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      return true;
    } catch (e) { return false; }
  }

  function wire() {
    var $ = function (id) { return document.getElementById(id); };
    Array.prototype.forEach.call(document.querySelectorAll('.lab-scen'), function (b) {
      b.addEventListener('click', function () { S.s = b.getAttribute('data-s'); render(); updateHash(); });
    });
    var kmOn = $('labKmOn'), km = $('labKm');
    if (kmOn) kmOn.addEventListener('change', function () { S.km = kmOn.checked ? +km.value : null; render(); updateHash(); });
    if (km) km.addEventListener('input', function () { S.km = +km.value; var o = $('labKmOut'); if (o) o.textContent = fmtTpl(t('lab_km_val'), { km: S.km, mi: L.kmToMi(S.km) }); render(); updateHash(); });
    var zone = $('labZone');
    if (zone) zone.addEventListener('change', function () { S.zone = zone.value; render(); updateHash(); });
    var ri = $('labRi');
    if (ri) ri.addEventListener('input', function () {
      S.ri = +ri.value;
      var g = demoData().gauge;
      if (ctx.replay && g.series[S.ri]) ctx.replay(g.series[S.ri][0]);
      render(); updateHash();
    });
    var b = briefFor(S, lang());
    if ($('labJson')) $('labJson').addEventListener('click', function () { if (b) download('willamette-beacon-brief.json', b.json, 'application/json'); });
    if ($('labCsv')) $('labCsv').addEventListener('click', function () { if (b) download('willamette-beacon-brief.csv', b.csv, 'text/csv'); });
    if ($('labMd')) $('labMd').addEventListener('click', function () { if (b) download('willamette-beacon-brief.md', b.md, 'text/markdown'); });
    if ($('labLink')) $('labLink').addEventListener('click', function () {
      var u = shareURL(S, location.href), m = $('labMsg');
      if (!u) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(u).then(function () { m.textContent = t('lab_copied'); }, function () { m.textContent = fmtTpl(t('lab_copy_fail'), { url: u }); });
      } else m.textContent = fmtTpl(t('lab_copy_fail'), { url: u });
    });
    if ($('labVerify')) $('labVerify').addEventListener('click', function () {
      var m = $('labMsg');
      if (!b) { m.textContent = '-'; return; }
      var good = verifyPayload(b.json);
      var bad = verifyPayload(tamper(b.json) || '');
      m.textContent = good.ok && !bad.ok && bad.reason === 'mismatch' ? t('lab_verify_bad') : good.ok ? t('lab_verify_fail') : t('lab_verify_ok');
    });
    if ($('labRun')) $('labRun').addEventListener('click', function () {
      var res = selfTests(), pass = res.filter(function (x) { return x.ok; }).length;
      $('labCount').textContent = fmtTpl(t('lab_pass'), { a: pass, b: res.length });
      $('labTests').innerHTML = res.map(function (x) {
        return '<li class="' + (x.ok ? 'ok' : 'bad') + '">' + (x.ok ? '✓ ' : '✗ ') + esc(t('lab_' + x.id)) + (x.detail ? ' <small>' + esc(x.detail) + '</small>' : '') + '</li>';
      }).join('');
    });
  }

  function applyHash(hash) {
    var st = decodeHash(hash);
    if (!st || !ctx) return false;
    S = st; render(); return true;
  }
  function syncReplay(ms) {
    if (!ctx || typeof ms !== 'number' || !isFinite(ms)) return;
    var g = demoData().gauge, bi = 0, bd = Infinity;
    for (var i = 0; i < g.series.length; i++) { var d = Math.abs(g.series[i][0] - ms); if (d < bd) { bd = d; bi = i; } }
    if (bi === S.ri) return;
    S.ri = bi; render();
  }

  return {
    sha256Hex: sha256Hex, canon: canon, utf8Bytes: utf8Bytes, utf8String: utf8String,
    b64uEncode: b64uEncode, b64uDecode: b64uDecode,
    normState: normState, encodeState: encodeState, decodeHash: decodeHash, shareURL: shareURL,
    csvCell: csvCell, runScenario: runScenario, runAll: runAll, willametteBacktest: willametteBacktest,
    briefFor: briefFor, verifyPayload: verifyPayload, tamper: tamper, selfTests: selfTests,
    mount: mount, render: render, applyHash: applyHash, syncReplay: syncReplay,
    getState: function () { return S ? { v: S.v, s: S.s, km: S.km, zone: S.zone, ri: S.ri } : null; },
    SCEN_ORDER: SCEN_ORDER, RISK_KM: RISK_KM, DEFAULT_STATE: DEFAULT_STATE,
    _labChartSVG: labChartSVG, _driverTexts: driverTexts, _verdictText: verdictText, _missingText: missingText
  };
});
