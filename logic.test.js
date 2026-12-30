// Run: node logic.test.js
const L = require('./logic.js');
const assert = require('assert');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('heat index matches NWS table (90F/60% ~ 100F)', () => { const hi = L.heatIndexF(90, 60); assert(hi >= 99 && hi <= 101, hi); });
t('heat index matches NWS table (100F/50% ~ 118F)', () => { const hi = L.heatIndexF(100, 50); assert(hi >= 117 && hi <= 119, hi); });
t('mild weather uses simple formula', () => { const hi = L.heatIndexF(70, 50); assert(hi > 68 && hi < 71, hi); });
t('heat index handles missing input', () => { assert.strictEqual(L.heatIndexF(null, 50), null); assert.strictEqual(L.heatIndexF(90, NaN), null); });
t('NWS heat categories', () => { assert.strictEqual(L.heatLevel(79), 0); assert.strictEqual(L.heatLevel(95), 2); assert.strictEqual(L.heatLevel(110), 3); assert.strictEqual(L.heatLevel(130), 4); });
t('heat raises the level at NWS Portland advisory/warning criteria (108/113 F), not on an ordinary day', () => {
  assert.strictEqual(L.heatRiskLevel(85), 0); assert.strictEqual(L.heatRiskLevel(95), 1); assert.strictEqual(L.heatRiskLevel(107), 1);
  assert.strictEqual(L.heatRiskLevel(108), 2); assert.strictEqual(L.heatRiskLevel(113), 3); assert.strictEqual(L.heatRiskLevel(null), 0);
});
const cats = { action: { stage: 14 }, minor: { stage: 18 }, moderate: { stage: 21 }, major: { stage: 25 } }; // Willamette at Portland (PRTO3)
t('river category - normal', () => assert.strictEqual(L.riverCategory(10.06, cats), 'no_flooding'));
t('river category - Willamette crest 30.8 ft is major', () => assert.strictEqual(L.riverCategory(30.8, cats), 'major'));
t('river category - action stage boundary', () => { assert.strictEqual(L.riverCategory(14, cats), 'action'); assert.strictEqual(L.riverCategory(13.99, cats), 'no_flooding'); });
t('river category - missing data', () => { assert.strictEqual(L.riverCategory(null, cats), 'unknown'); assert.strictEqual(L.riverCategory(-999, cats), 'unknown'); assert.strictEqual(L.riverCategory(10, null), 'unknown'); });
t('river category ignores -9999 category stages', () => {
  const c = { action: { stage: -9999 }, minor: { stage: 30 }, moderate: { stage: -9999 }, major: { stage: -9999 } };
  assert.strictEqual(L.riverCategory(35, c), 'minor'); assert.strictEqual(L.riverCategory(25, c), 'no_flooding');
});
t('feet to flood stage works for elevation-datum gauges', () => {
  assert.strictEqual(L.feetToFlood(10.08, cats), 7.9);
  assert.strictEqual(L.feetToFlood(30.8, cats), -12.8);
  assert.strictEqual(L.feetToFlood(85.36, { minor: { stage: 90 } }), 4.6);
  assert.strictEqual(L.feetToFlood(10, { minor: { stage: -9999 } }), null);
});
t('forecast peak picks the crest, not the next point', () => {
  const now = 0, fc = [1, 2, 3, 4].map(h => ({ t: h * 3600e3, v: [10, 14, 12, 11][h - 1] }));
  assert.strictEqual(L.forecastPeak(fc, now).v, 14); assert.strictEqual(L.forecastPeak([], now), null);
});
t('alert levels', () => {
  assert.strictEqual(L.alertLevel({ event: 'Flash Flood Warning', severity: 'Severe' }), 3);
  assert.strictEqual(L.alertLevel({ event: 'Flash Flood Emergency', severity: 'Extreme' }), 4);
  assert.strictEqual(L.alertLevel({ event: 'Heat Advisory', severity: 'Moderate' }), 2);
  assert.strictEqual(L.alertLevel({ event: 'Flood Watch', severity: 'Moderate' }), 2);
  assert.strictEqual(L.alertLevel({ event: 'Extreme Heat Warning', severity: 'Extreme' }), 4);
});
t('alert hazard labels: cold events are never filed under storm, flood or rain', () => {
  const h = e => L.alertHazard({ event: e });
  ['Wind Chill Advisory', 'Wind Chill Warning', 'Extreme Cold Warning', 'Winter Storm Warning', 'Ice Storm Warning',
    'Freezing Rain Advisory', 'Freezing Fog Advisory', 'Hard Freeze Warning', 'Freeze Watch', 'Frost Advisory']
    .forEach(e => assert.strictEqual(h(e), 'cold', e));
  [['Flash Flood Warning', 'flood'], ['Coastal Flood Advisory', 'flood'], ['Flood Watch', 'flood'],
    ['Excessive Heat Warning', 'heat'], ['Heat Advisory', 'heat'], ['Tropical Storm Warning', 'tropical'],
    ['Storm Surge Watch', 'tropical'], ['Hurricane Warning', 'tropical'], ['Severe Thunderstorm Warning', 'storm'],
    ['Tornado Warning', 'storm'], ['High Wind Warning', 'storm'], ['Dense Fog Advisory', 'other'],
    ['Rip Current Statement', 'other'], ['Special Weather Statement', 'other']]
    .forEach(([e, k]) => assert.strictEqual(h(e), k, e));
  assert.strictEqual(L.alertHazard(null), 'other');
});
t('overall risk takes the worst driver', () => {
  const r = L.overallRisk({ alerts: [{ event: 'Heat Advisory', severity: 'Moderate' }], gauges: [{ name: 'Willamette', category: 'minor', forecastCategory: 'moderate' }], maxHeatIndex: 95 });
  assert.strictEqual(r.level, 3); assert.strictEqual(r.drivers[0].hazard, 'river'); assert.strictEqual(r.drivers[0].rising, true);
});
t('all clear only when every source answered', () => {
  const ok = L.overallRisk({ alerts: [], gauges: [], maxHeatIndex: 75 });
  assert.strictEqual(ok.level, 0); assert.strictEqual(ok.incomplete, false);
  const bad = L.overallRisk({ alerts: [], gauges: [], missing: ['alerts'] });
  assert.strictEqual(bad.incomplete, true); assert.deepStrictEqual(bad.missing, ['alerts']);
});
t('distant gauges and out-of-floodplain points are discounted', () => {
  const g = [{ name: 'Near', km: 3, category: 'major', forecastCategory: 'major' }, { name: 'Far', km: 40, category: 'major' }];
  const inPlain = L.riskGauges(g, L.floodZoneInfo('AE', null, 'T'));
  assert.strictEqual(inPlain.length, 1); assert.strictEqual(inPlain[0].category, 'major');
  const outside = L.riskGauges(g, L.floodZoneInfo('X', 'AREA OF MINIMAL FLOOD HAZARD', 'F'));
  assert.strictEqual(outside[0].category, 'moderate');
  const unknownZone = L.riskGauges(g, L.floodZoneInfo(null));
  assert.strictEqual(unknownZone[0].category, 'major', 'if FEMA is down, do not discount');
  // "Risk not studied" (Zone D) and "no digital polygon" are also unknowns, not mapped-outside answers.
  const zoneD = L.riskGauges(g, L.floodZoneInfo('D', '', 'F'));
  assert.strictEqual(zoneD[0].category, 'major', 'Zone D is undetermined, not outside the floodplain');
  const noPoly = L.riskGauges(g, { key: 'nodata', level: 0 });
  assert.strictEqual(noPoly[0].category, 'major', 'no FEMA polygon is not an outside-the-plain answer');
});
t('distance Portland -> Willamette gauge ~0.8 km / 0.5 mi', () => { const d = L.distanceKm(45.5152, -122.6784, 45.5117, -122.6694); assert(d > 0.5 && d < 1.2, d); assert(Math.abs(L.kmToMi(d) - 0.5) < 0.3); });
t('trend', () => { const s = [0,1,2,3].map(h => ({ t: h * 3600e3, v: 10 + h * 0.5 })); assert.strictEqual(L.trendFtPerHour(s, 6), 0.5); });
t('observation age', () => { assert.strictEqual(L.ageHours(0, 3 * 36e5), 3); assert.strictEqual(L.ageHours(null, 5), null); });
t('flood zones', () => {
  assert.strictEqual(L.floodZoneInfo('AE', null, 'T').key, 'sfha');
  assert.strictEqual(L.floodZoneInfo('AE', 'FLOODWAY', 'T').level, 4);
  assert.strictEqual(L.floodZoneInfo('X', 'AREA OF MINIMAL FLOOD HAZARD', 'F').key, 'minimal');
  assert.strictEqual(L.floodZoneInfo('X', '0.2 PCT ANNUAL CHANCE FLOOD HAZARD', 'F').key, 'moderate');
  assert.strictEqual(L.floodZoneInfo('X', 'AREA WITH REDUCED FLOOD RISK DUE TO LEVEE', 'F').key, 'moderate');
  assert.strictEqual(L.floodZoneInfo(null).key, 'unknown');
});
t('parse NWS interval', () => {
  const p = L.parseValidTime('2026-10-10T12:00:00+00:00/PT6H'); assert.strictEqual(p.hours, 6); assert.strictEqual(p.start, Date.parse('2026-10-10T12:00:00Z'));
  assert.strictEqual(L.parseValidTime('2026-10-10T12:00:00+00:00/P1DT2H').hours, 26);
});
t('rain sums with partial overlap', () => {
  const now = Date.parse('2026-10-10T15:00:00Z');
  const vals = [{ validTime: '2026-10-10T12:00:00+00:00/PT6H', value: 25.4 }, { validTime: '2026-10-10T18:00:00+00:00/PT6H', value: 50.8 }];
  assert.strictEqual(L.rainInches(vals, now, 24), 2.5); // half of 1 in + all of 2 in
});
t('rain levels', () => { assert.strictEqual(L.rainLevel(0.5), 0); assert.strictEqual(L.rainLevel(4), 2); assert.strictEqual(L.rainLevel(8), 3); });
t('grid valueAt + hourly heat index with misaligned intervals', () => {
  const now = Date.parse('2026-07-10T18:00:00Z');
  const T = [{ validTime: '2026-07-10T18:00:00+00:00/PT1H', value: 35 }, { validTime: '2026-07-10T19:00:00+00:00/PT3H', value: 36 }];
  const RH = [{ validTime: '2026-07-10T17:00:00+00:00/PT4H', value: 50 }, { validTime: '2026-07-10T21:00:00+00:00/PT2H', value: 40 }];
  assert.strictEqual(L.valueAt(T, now + 1), 35); assert.strictEqual(L.valueAt(T, now + 2 * 36e5), 36); assert.strictEqual(L.valueAt(T, now + 9 * 36e5), null);
  const hi = L.hourlyHeatIndex(T, RH, now, 6);
  assert.strictEqual(hi.length, 4); // hours 18,19,20,21 UTC have both fields
  assert.strictEqual(hi[3].v, L.heatIndexF(36 * 9 / 5 + 32, 40));
});
t('Willamette flood replay never peeks past "now" for the observed stage', () => {
  const s = [[0, 8], [36e5, 16], [2 * 36e5, 30.8], [3 * 36e5, 28]];
  const r = L.replayAt(s, cats, 36e5);
  assert.strictEqual(r.stage, 16); assert.strictEqual(r.category, 'action'); assert.strictEqual(r.fstage, 30.8); assert.strictEqual(r.forecastCategory, 'major');
});
t('checklist escalates', () => {
  const calm = L.buildChecklist({ drivers: [] }, L.floodZoneInfo('X', '', 'F'));
  assert(calm.includes('kit_basics') && !calm.includes('leave_now'));
  const bad = L.buildChecklist(L.overallRisk({ gauges: [{ name: 'Willamette', category: 'major' }] }), L.floodZoneInfo('AE', null, 'T'));
  assert(bad.includes('leave_now') && bad.includes('flood_insurance') && bad.includes('evac_ready'));
  const hot = L.buildChecklist(L.overallRisk({ maxHeatIndex: 110 }), null);
  assert(hot.includes('check_elderly') && hot.includes('water'));
  assert.strictEqual(new Set(bad).size, bad.length, 'no duplicates');
});
t('family plan picks nearest gauge with a flood stage inside the risk radius', () => {
  const c = { action: { stage: 40 }, minor: { stage: 45 }, moderate: { stage: 48 }, major: { stage: 50 } };
  const gs = [{ lid: 'FAR', name: 'Far', km: 30, cats: c }, { lid: 'NOFS', name: 'No stage', km: 2, cats: { minor: { stage: -9999 } } },
    { lid: 'B', name: 'Second', km: 8, cats: c }, { lid: 'A', name: 'Nearest', km: 5, cats: c }];
  const p = L.familyPlan(L.floodZoneInfo('AE', null, 'T'), gs, 15);
  assert.strictEqual(p.gauge.lid, 'A'); assert.strictEqual(p.gauge.flood, 45); assert.strictEqual(p.gauge.major, 50);
  assert(p.sfha && p.extras.includes('insurance'));
  assert.strictEqual(L.familyPlan(L.floodZoneInfo('X', '', 'F'), [gs[0], gs[1]], 15).gauge, null);
  assert.deepStrictEqual(L.familyPlan(null, null, 15), { gauge: null, sfha: false, extras: [] });
  assert(L.familyPlan(L.floodZoneInfo('AE', 'FLOODWAY', 'T'), [], 15).extras.includes('leave_early'));
});
t('offline snapshot only stands in for the same spot while recent', () => {
  const now = Date.UTC(2026, 9, 10, 20);
  const snap = { lat: 45.5152, lon: -122.6784, savedAt: now - 3 * 36e5 };
  assert.deepStrictEqual(L.snapshotUsable(snap, 45.5152, -122.6784, now), { ok: true, ageH: 3 });
  assert.strictEqual(L.snapshotUsable(snap, 45.5200, -122.6784, now).ok, true, '~0.6 km away still counts');
  assert.strictEqual(L.snapshotUsable(snap, 44.9429, -123.0351, now).reason, 'far', 'Salem is not Portland');
  assert.strictEqual(L.snapshotUsable({ ...snap, savedAt: now - 80 * 36e5 }, 45.5152, -122.6784, now).reason, 'old');
  assert.strictEqual(L.snapshotUsable({ ...snap, savedAt: now + 36e5 }, 45.5152, -122.6784, now).reason, 'old', 'future clock is not trusted');
  assert.strictEqual(L.snapshotUsable(null, 45.5, -122.6, now).reason, 'none');
  assert.strictEqual(L.snapshotUsable({ lat: 45.5 }, 45.5, -122.6, now).reason, 'none');
});
t('offline snapshot fails closed on non-numeric or non-finite savedAt', () => {
  const now = Date.UTC(2026, 9, 10, 20);
  const base = { lat: 45.5152, lon: -122.6784 };
  ['y', {}, [], true, '2026-10-10'].forEach((bad) => {
    const r = L.snapshotUsable({ ...base, savedAt: bad }, 45.5152, -122.6784, now);
    assert.strictEqual(r.ok, false, 'savedAt=' + JSON.stringify(bad) + ' must not be ok');
  });
  [NaN, Infinity, -Infinity].forEach((bad) => {
    const r = L.snapshotUsable({ ...base, savedAt: bad }, 45.5152, -122.6784, now);
    assert.strictEqual(r.ok, false, 'savedAt=' + bad + ' must not be ok');
  });
  assert.strictEqual(L.snapshotUsable({ ...base, savedAt: now - 3 * 36e5 }, 45.5152, -122.6784, now).ok, true, 'valid savedAt still works');
});
t('replay lead time: observed-only never uses look-ahead; outlook is earlier', () => {
  const s = [[0, 8], [36e5, 16], [2 * 36e5, 19], [3 * 36e5, 26], [4 * 36e5, 30.8], [5 * 36e5, 28]];
  const r = L.replayLeadTimes(s, cats);
  assert.strictEqual(r.crestMs, 4 * 36e5); assert.strictEqual(r.crestFt, 30.8);
  assert.strictEqual(r.observed[4].at, 3 * 36e5); assert.strictEqual(r.observed[4].hours, 1);
  assert.strictEqual(r.outlook[4].hours, 4, 'outlook sees the major stage 48 h ahead');
  assert.strictEqual(r.observed[2].hours, 2);
  const flat = L.replayLeadTimes([[0, 5], [36e5, 6]], cats);
  assert.strictEqual(flat.observed[1], null); assert.strictEqual(flat.outlook[4], null);
  const willamette = require('fs').readFileSync(__dirname + '/demo.js', 'utf8');
  const D = {}; new Function('window', willamette)(D);
  const h = L.replayLeadTimes(D.BEACON_DEMO.gauge.series, D.BEACON_DEMO.gauge.categories);
  assert.strictEqual(h.crestFt, 30.8); assert(h.observed[4].hours > 0 && h.outlook[4].hours >= h.observed[4].hours);
});
t('a failed source (e.g. NWPS 429) with no hazards is incomplete, never All clear', () => {
  const r = L.overallRisk({ alerts: [], gauges: [], missing: ['river gauges'] });
  assert.strictEqual(r.level, 0); assert.strictEqual(r.incomplete, true); assert.deepStrictEqual(r.missing, ['river gauges']);
});
t('a failed source does not hide a real hazard from another source', () => {
  const r = L.overallRisk({ alerts: [{ event: 'Flash Flood Warning', severity: 'Severe' }], missing: ['river gauges'] });
  assert(r.level >= 1); assert.strictEqual(r.incomplete, true);
});
t('all sources answering is complete', () => {
  const r = L.overallRisk({ alerts: [], gauges: [], missing: [] });
  assert.strictEqual(r.incomplete, false);
});
t('gauge card: list-only gauge (metadata not loaded) keeps the list flood category and says "not loaded", never "no flood stage set"', () => {
  const r = L.gaugeFloodStatus(82.33, null, false, 'no_flooding'); // e.g. a far gauge, 10.4 mi from Portland
  assert.deepStrictEqual(r, { category: 'no_flooding', ft: null, note: 'not_loaded' });
  assert.strictEqual(L.gaugeFloodStatus(82.33, null, false, 'fcst_not_current').category, 'unknown');
  assert.strictEqual(L.gaugeFloodStatus(null, null, false, 'no_flooding').note, null);
  assert.strictEqual(L.gaugeFloodStatus(-999, null, false, 'no_flooding').note, null);
});
t('gauge card: loaded flood stages give feet below/above; loaded-but-none says "no flood stage set"', () => {
  const barker = { action: { stage: 90.2 }, minor: { stage: 93.2 }, moderate: { stage: -9999 }, major: { stage: -9999 } };
  assert.deepStrictEqual(L.gaugeFloodStatus(82.33, barker, true, 'no_flooding'), { category: 'no_flooding', ft: 10.9, note: 'below' });
  assert.deepStrictEqual(L.gaugeFloodStatus(30.8, cats, true, 'no_flooding'), { category: 'major', ft: -12.8, note: 'above' });
  const none = L.gaugeFloodStatus(5, { minor: { stage: -9999 } }, true, 'not_defined');
  assert.strictEqual(none.note, 'no_fs'); assert.strictEqual(none.category, 'unknown');
  // a loaded gauge with no stages must not borrow the list category
  assert.strictEqual(L.gaugeFloodStatus(5, null, true, 'minor').category, 'unknown');
});
t('i18n: every English string has a Spanish one (same keys, list lengths and {placeholders}); no English copied into ES', () => {
  const sandbox = { window: {} };
  require('vm').runInNewContext(require('fs').readFileSync(__dirname + '/i18n.js', 'utf8'), sandbox);
  const { en, es } = sandbox.window.I18N;
  const ES_ONLY = ['alert_names']; // Spanish names for NWS alert types (English shows NWS's own names)
  const SAME_OK = /^(https?:\/\/|[\d-]+$|weather\.gov\/|[a-z0-9-]+(\.[a-z0-9-]+)+$|Tropical$|Normal$|JSON$|CSV$|Markdown$)/; // URLs, phone numbers, domain-only strings, format names, words spelled the same in Spanish
  const ph = (v) => (v.match(/\{\w+\}/g) || []).sort().join();
  const walk = (a, b, path) => {
    Object.keys(a).forEach((k) => {
      const p = path + k;
      assert(k in b, 'missing in es: ' + p);
      if (a[k] && typeof a[k] === 'object') {
        assert(b[k] && typeof b[k] === 'object', 'not an object/list in es: ' + p);
        if (Array.isArray(a[k])) assert.strictEqual(b[k].length, a[k].length, 'list length differs: ' + p);
        walk(a[k], b[k], p + '.');
      } else {
        assert.strictEqual(typeof b[k], typeof a[k], 'type differs: ' + p);
        if (typeof a[k] === 'string') {
          assert.strictEqual(ph(b[k]), ph(a[k]), 'placeholders differ: ' + p);
          if (a[k].trim().length > 3 && !SAME_OK.test(a[k])) assert.notStrictEqual(b[k], a[k], 'English text copied into es: ' + p);
        }
      }
    });
    if (path === '') Object.keys(b).forEach((k) => assert(k in a || ES_ONLY.includes(k), 'extra key in es: ' + k));
  };
  walk(en, es, '');
  ['fs_not_loaded', 'no_fs', 'too_far', 'incomplete_name', 'incomplete_desc', 'incomplete_note', 'err_src', 'offline', 'offline_snap', 'map_attr', 'inch'].forEach((k) => {
    assert(typeof en[k] === 'string' && typeof es[k] === 'string' && es[k] !== en[k], 'far-gauge / rate-limit string not translated: ' + k);
  });
});
t('NWS events Portland sees get sensible levels and hazards (table)', () => {
  [['Red Flag Warning', 3, 'other'], ['Dense Fog Advisory', 1, 'other'], ['Air Quality Alert', 1, 'other'],
   ['Rip Current Statement', 1, 'other'], ['Coastal Flood Warning', 3, 'flood'], ['Storm Surge Warning', 3, 'tropical'],
   ['High Wind Warning', 3, 'storm'], ['Special Weather Statement', 1, 'other']].forEach(([ev, lvl, hz]) => {
    assert.strictEqual(L.alertLevel({ event: ev }), lvl, ev + ' level');
    assert.strictEqual(L.alertHazard({ event: ev }), hz, ev + ' hazard');
  });
  // Real NWS payloads carry a severity field, and routine products ship "Moderate" on ordinary
  // days. Raw CAP severity alone must not lift them to "Get ready"; only flood/heat/tropical
  // hazards may ride severity past "Stay aware".
  [['Special Weather Statement', 'Moderate', 1], ['Dense Fog Advisory', 'Moderate', 1],
   ['Rip Current Statement', 'Moderate', 1], ['Wind Advisory', 'Moderate', 1],
   ['Winter Weather Advisory', 'Moderate', 1], ['Lake Wind Advisory', 'Moderate', 1],
   ['Air Quality Alert', 'Unknown', 1], ['Coastal Flood Advisory', 'Minor', 1],
   ['Heat Advisory', 'Moderate', 2], ['Flood Advisory', 'Moderate', 2],
   ['Heat Advisory', 'Severe', 3], ['Flood Advisory', 'Severe', 3]].forEach(([ev, sev, lvl]) => {
    assert.strictEqual(L.alertLevel({ event: ev, severity: sev }), lvl, ev + ' @ ' + sev);
  });
  const r = L.overallRisk({ alerts: [{ event: 'Dense Fog Advisory' }] });
  assert.strictEqual(r.drivers[0].label, 'Dense Fog Advisory', 'drivers keep the NWS event name as label');
});
t('alertLevel: prototype-chain severity keys return a number, never a function or object', () => {
  // A malformed CAP feed or hand-edited localStorage snapshot must not read Object.prototype
  // members (constructor, __proto__, toString, ...) as a severity level. Before the fix,
  // severity='constructor' returned the Object constructor FUNCTION, which poisoned overallRisk
  // (level became a function) and collapsed buildChecklist to NaN -- every NaN >= n comparison
  // is false, silently dropping ALL flood evacuation actions. The hasOwnProperty guard makes
  // these read as undefined, so the (sev || 1) fallback yields the baseline level 1.
  // 'Flood Advisory' has no "warning"/"watch" in the event text, so the severity lookup is reached.
  ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'prototype'].forEach((sev) => {
    const lvl = L.alertLevel({ event: 'Flood Advisory', severity: sev });
    assert.strictEqual(typeof lvl, 'number', 'severity=' + sev + ' returns a number, got ' + typeof lvl);
    assert.strictEqual(lvl, 1, 'severity=' + sev + ' flood advisory stays at baseline 1 (not ' + lvl + ')');
  });
  // The evacuation checklist must still include the baseline flood actions, not collapse to empty.
  const risk = L.overallRisk({ alerts: [{ event: 'Flood Advisory', severity: 'constructor' }] });
  assert.strictEqual(typeof risk.level, 'number', 'overallRisk level is a number, not a function');
  const checklist = L.buildChecklist(risk, null);
  ['go_bag', 'docs_up', 'car_high'].forEach((id) => {
    assert.ok(checklist.includes(id), 'checklist still includes ' + id + ' with poisoned severity (got: ' + JSON.stringify(checklist) + ')');
  });
});
t('heat index rejects impossible physical inputs instead of computing a number', () => {
  assert.strictEqual(L.heatIndexF(-999, 50), null, 'sentinel temperature');
  assert.strictEqual(L.heatIndexF(90, -999), null, 'sentinel humidity');
  assert.strictEqual(L.heatIndexF(90, 150), null, 'humidity above 100 percent');
  assert.strictEqual(L.heatIndexF(90, -5), null, 'negative humidity');
  assert.strictEqual(L.heatIndexF(201, 50), null, 'temperature above 200 F');
  assert.strictEqual(L.heatIndexF(-101, 50), null, 'temperature below -100 F');
});
t('heat index still accepts boundary physical values', () => {
  [-100, 200].forEach((T) => assert.strictEqual(typeof L.heatIndexF(T, 50), 'number', 'T=' + T));
  [0, 100].forEach((RH) => assert.strictEqual(typeof L.heatIndexF(90, RH), 'number', 'RH=' + RH));
});
t('hourly heat index skips hours with out-of-range grid values instead of emitting null', () => {
  const now = Date.parse('2026-07-10T18:00:00Z');
  const T = [{ validTime: '2026-07-10T18:00:00+00:00/PT6H', value: 35 }];
  const RH = [{ validTime: '2026-07-10T18:00:00+00:00/PT1H', value: 50 }, { validTime: '2026-07-10T19:00:00+00:00/PT5H', value: 150 }];
  const hi = L.hourlyHeatIndex(T, RH, now, 6);
  assert.strictEqual(hi.length, 1, 'only the first hour has a valid humidity');
  assert.strictEqual(hi[0].v, L.heatIndexF(35 * 9 / 5 + 32, 50));
  hi.forEach((h) => assert.strictEqual(typeof h.v, 'number', 'no null values in the series'));
});
t('hourly heat index terminates on non-finite or huge hours', () => {
  const now = Date.parse('2026-07-10T18:00:00Z');
  const T = [{ validTime: '2026-07-10T18:00:00+00:00/PT6H', value: 35 }];
  const RH = [{ validTime: '2026-07-10T18:00:00+00:00/PT1H', value: 50 }];
  [Infinity, 1e308, NaN, 'abc', null, undefined].forEach((bad) => {
    const hi = L.hourlyHeatIndex(T, RH, now, bad);
    assert.ok(Array.isArray(hi), 'hours=' + bad + ' returns an array');
    assert.ok(hi.length <= 720, 'hours=' + bad + ' is capped, got ' + hi.length);
  });
  assert.strictEqual(L.hourlyHeatIndex(T, RH, now, 6).length, 1, 'valid hours unchanged');
  assert.strictEqual(L.hourlyHeatIndex(T, RH, now, 0).length, 1, 'zero hours falls back to default 72 like before');
});
t('distanceKm returns null for invalid coordinates and keeps valid ones numeric', () => {
  assert.strictEqual(L.distanceKm(91, 0, 0, 0), null, 'lat above 90');
  assert.strictEqual(L.distanceKm(-91, 0, 0, 0), null, 'lat below -90');
  assert.strictEqual(L.distanceKm(0, 181, 0, 0), null, 'lon above 180');
  assert.strictEqual(L.distanceKm(0, -181, 0, 0), null, 'lon below -180');
  assert.strictEqual(L.distanceKm(NaN, -122, 45, -122), null, 'NaN coordinate');
  assert.strictEqual(L.distanceKm(Infinity, 0, 0, 0), null, 'infinite coordinate');
  assert.strictEqual(L.distanceKm('45.5', -122, 45, -122), null, 'string coordinate');
  const d = L.distanceKm(45.5152, -122.6784, 45.5117, -122.6694);
  assert.strictEqual(typeof d, 'number'); assert(d > 0.5 && d < 1.2, d);
  const anti = L.distanceKm(90, 180, -90, -180);
  assert.strictEqual(typeof anti, 'number'); assert(isFinite(anti) && anti > 20000, anti);
});
t('gauges with no valid distance never count toward the risk level', () => {
  const zone = L.floodZoneInfo('AE', null, 'T');
  assert.deepStrictEqual(L.riskGauges([{ name: 'g', km: null, category: 'major' }], zone, 15), [], 'null km is not close');
  assert.deepStrictEqual(L.riskGauges([{ name: 'g', km: NaN, category: 'major' }], zone, 15), [], 'NaN km is not close');
  assert.strictEqual(L.riskGauges([{ name: 'g', km: 5, category: 'major' }], zone, 15).length, 1, 'valid km still counts');
});
t('offline snapshot fails closed when either coordinate is invalid', () => {
  const now = Date.UTC(2026, 9, 10, 20);
  const snap = { lat: 45.5152, lon: -122.6784, savedAt: now - 3 * 36e5 };
  assert.strictEqual(L.snapshotUsable(snap, 91, 0, now).ok, false, 'invalid requested latitude');
  assert.strictEqual(L.snapshotUsable(snap, 45.5152, 181, now).ok, false, 'invalid requested longitude');
  assert.strictEqual(L.snapshotUsable({ ...snap, lat: 91 }, 45.5152, -122.6784, now).ok, false, 'invalid saved latitude');
  assert.strictEqual(L.snapshotUsable(snap, 45.5152, -122.6784, now).ok, true, 'valid spot still works');
});
t('overall risk never throws on null or malformed input and never claims all-clear', () => {
  [null, undefined, 42, 'x', []].forEach((bad) => {
    const r = L.overallRisk(bad);
    assert.strictEqual(r.level, 0, 'level for ' + String(bad));
    assert.strictEqual(r.incomplete, true, 'incomplete for ' + String(bad));
    assert.ok(Array.isArray(r.drivers) && r.missing.length > 0, 'shape for ' + String(bad));
  });
  assert.strictEqual(L.overallRisk({}).incomplete, false, 'a real empty object is still a calm complete 0');
});
t('aqiLevel: EPA breakpoints map to levels 0-4 with fail-closed invalid input', () => {
  assert.strictEqual(L.aqiLevel(0), 0); assert.strictEqual(L.aqiLevel(50), 0);
  assert.strictEqual(L.aqiLevel(51), 1); assert.strictEqual(L.aqiLevel(100), 1);
  assert.strictEqual(L.aqiLevel(101), 2); assert.strictEqual(L.aqiLevel(150), 2);
  assert.strictEqual(L.aqiLevel(151), 3); assert.strictEqual(L.aqiLevel(200), 3);
  assert.strictEqual(L.aqiLevel(201), 4); assert.strictEqual(L.aqiLevel(301), 4); assert.strictEqual(L.aqiLevel(500), 4);
  assert.strictEqual(L.aqiLevel(null), 0); assert.strictEqual(L.aqiLevel(NaN), 0);
  assert.strictEqual(L.aqiLevel(Infinity), 0); assert.strictEqual(L.aqiLevel(-1), 0);
  assert.strictEqual(L.aqiLevel('150'), 0); assert.strictEqual(L.aqiLevel(undefined), 0);
});
t('aqiCategory: EPA category keys for each breakpoint band', () => {
  assert.strictEqual(L.aqiCategory(25), 'good'); assert.strictEqual(L.aqiCategory(50), 'good');
  assert.strictEqual(L.aqiCategory(75), 'moderate'); assert.strictEqual(L.aqiCategory(100), 'moderate');
  assert.strictEqual(L.aqiCategory(125), 'usg'); assert.strictEqual(L.aqiCategory(150), 'usg');
  assert.strictEqual(L.aqiCategory(175), 'unhealthy'); assert.strictEqual(L.aqiCategory(200), 'unhealthy');
  assert.strictEqual(L.aqiCategory(250), 'very_unhealthy'); assert.strictEqual(L.aqiCategory(300), 'very_unhealthy');
  assert.strictEqual(L.aqiCategory(301), 'hazardous'); assert.strictEqual(L.aqiCategory(500), 'hazardous');
  assert.strictEqual(L.aqiCategory(null), 'unknown'); assert.strictEqual(L.aqiCategory(NaN), 'unknown');
  assert.strictEqual(L.aqiCategory(-5), 'unknown');
});
t('overallRisk: AQI driver raises the level and appears in drivers', () => {
  const calm = L.overallRisk({ alerts: [], gauges: [], aqi: 40 });
  assert.strictEqual(calm.level, 0); assert.strictEqual(calm.drivers.length, 0);
  const moderate = L.overallRisk({ alerts: [], gauges: [], aqi: 75 });
  assert.strictEqual(moderate.level, 1); assert.strictEqual(moderate.drivers[0].hazard, 'air');
  const usg = L.overallRisk({ alerts: [], gauges: [], aqi: 130 });
  assert.strictEqual(usg.level, 2); assert.strictEqual(usg.drivers[0].hazard, 'air');
  const unhealthy = L.overallRisk({ alerts: [], gauges: [], aqi: 180 });
  assert.strictEqual(unhealthy.level, 3); assert.strictEqual(unhealthy.drivers[0].hazard, 'air');
  const veryUnhealthy = L.overallRisk({ alerts: [], gauges: [], aqi: 250 });
  assert.strictEqual(veryUnhealthy.level, 4); assert.strictEqual(veryUnhealthy.drivers[0].hazard, 'air');
  // AQI driver label carries the numeric value
  assert.strictEqual(veryUnhealthy.drivers[0].label, 250);
  // AQI combines with other hazards: worst driver wins
  const mixed = L.overallRisk({ alerts: [], gauges: [{ name: 'Willamette', category: 'minor' }], aqi: 180 });
  assert.strictEqual(mixed.level, 3);
  assert.strictEqual(mixed.drivers[0].hazard, 'air');
});
t('overallRisk: null or invalid aqi adds no driver and does not raise the level', () => {
  [null, undefined, NaN, Infinity, -1, '150', {}].forEach((bad) => {
    const r = L.overallRisk({ alerts: [], gauges: [], aqi: bad });
    assert.strictEqual(r.level, 0, 'aqi=' + JSON.stringify(bad));
    assert.strictEqual(r.drivers.length, 0, 'aqi=' + JSON.stringify(bad));
  });
});
t('buildChecklist: air quality hazard adds smoke safety actions at each threshold', () => {
  const none = L.buildChecklist(L.overallRisk({ alerts: [], gauges: [] }), null);
  assert(!none.includes('air_indoor') && !none.includes('air_n95') && !none.includes('air_purifier') && !none.includes('air_limit_outdoor'));
  const l1 = L.buildChecklist(L.overallRisk({ alerts: [], gauges: [], aqi: 75 }), null);
  assert(l1.includes('air_limit_outdoor') && !l1.includes('air_indoor'), 'level 1 air: limit outdoor only');
  const l2 = L.buildChecklist(L.overallRisk({ alerts: [], gauges: [], aqi: 130 }), null);
  assert(l2.includes('air_indoor') && l2.includes('air_n95') && !l2.includes('air_purifier'), 'level 2 air: indoor + n95');
  const l3 = L.buildChecklist(L.overallRisk({ alerts: [], gauges: [], aqi: 180 }), null);
  assert(l3.includes('air_indoor') && l3.includes('air_n95') && l3.includes('air_purifier'), 'level 3 air: all three');
  assert.strictEqual(new Set(l3).size, l3.length, 'no duplicates');
});
t('priorityActions: empty below level 2, escalating urgent keys at each level', () => {
  assert.deepStrictEqual(L.priorityActions({ level: 0, drivers: [] }, null), []);
  assert.deepStrictEqual(L.priorityActions({ level: 1, drivers: [] }, null), []);
  assert.deepStrictEqual(L.priorityActions(null, null), []);
  assert.deepStrictEqual(L.priorityActions(undefined, null), []);
  // Level 2 flood: turn_around is the top priority
  const l2 = L.priorityActions({ level: 2, drivers: [{ hazard: 'river', level: 2 }] }, null);
  assert(l2.includes('turn_around') && l2.length <= 3, 'level 2 flood: turn_around, cap 3');
  // Level 3 flood: evac_ready and turn_around
  const l3 = L.priorityActions({ level: 3, drivers: [{ hazard: 'river', level: 3 }] }, null);
  assert(l3.includes('evac_ready') && l3.includes('turn_around') && l3.length <= 3);
  // Level 4 flood: leave_now first
  const l4 = L.priorityActions({ level: 4, drivers: [{ hazard: 'river', level: 4 }] }, null);
  assert.strictEqual(l4[0], 'leave_now'); assert(l4.length <= 3);
  // Heat-only level 2: water and cool_place
  const heat = L.priorityActions({ level: 2, drivers: [{ hazard: 'heat', level: 2 }] }, null);
  assert(heat.includes('water') && heat.includes('cool_place'));
  // Air-only level 2: air_indoor and air_n95
  const air2 = L.priorityActions({ level: 2, drivers: [{ hazard: 'air', level: 2 }] }, null);
  assert(air2.includes('air_indoor') && air2.includes('air_n95'));
  // Air-only level 3: air_indoor and air_purifier
  const air3 = L.priorityActions({ level: 3, drivers: [{ hazard: 'air', level: 3 }] }, null);
  assert(air3.includes('air_indoor') && air3.includes('air_purifier'));
  // Mixed: capped at 3, most urgent first
  const mixed = L.priorityActions({ level: 4, drivers: [{ hazard: 'river', level: 4 }, { hazard: 'air', level: 3 }, { hazard: 'heat', level: 2 }] }, null);
  assert.strictEqual(mixed.length, 3); assert.strictEqual(mixed[0], 'leave_now');
});
t('compareSpots: sorts by danger, flags safest and worst, handles edge cases', () => {
  // Empty and malformed input
  assert.deepStrictEqual(L.compareSpots(null), { spots: [], safest: null, worst: null });
  assert.deepStrictEqual(L.compareSpots([]), { spots: [], safest: null, worst: null });
  assert.deepStrictEqual(L.compareSpots('x'), { spots: [], safest: null, worst: null });
  assert.deepStrictEqual(L.compareSpots([null, 42, 'x']), { spots: [], safest: null, worst: null });
  // Single spot: no safest/worst flags
  const single = L.compareSpots([{ label: 'Home', level: 2, incomplete: false }]);
  assert.strictEqual(single.spots.length, 1); assert.strictEqual(single.safest, null); assert.strictEqual(single.worst, null);
  // Two spots: sorted descending by level, worst first, safest last
  const two = L.compareSpots([{ label: 'Home', level: 1, incomplete: false }, { label: 'School', level: 3, incomplete: false }]);
  assert.strictEqual(two.spots.length, 2);
  assert.strictEqual(two.spots[0].label, 'School'); assert.strictEqual(two.spots[1].label, 'Home');
  assert.strictEqual(two.worst, 0); assert.strictEqual(two.safest, 1);
  // Three spots with mixed levels
  const three = L.compareSpots([
    { label: 'Home', level: 0, incomplete: false },
    { label: 'Work', level: 4, incomplete: false },
    { label: 'School', level: 2, incomplete: false }
  ]);
  assert.strictEqual(three.spots[0].label, 'Work'); assert.strictEqual(three.spots[2].label, 'Home');
  assert.strictEqual(three.worst, 0); assert.strictEqual(three.safest, 2);
  // Incomplete level-0 spot ranks as unknown (0.5), above a confirmed level-0
  const inc = L.compareSpots([
    { label: 'A', level: 0, incomplete: false },
    { label: 'B', level: 0, incomplete: true }
  ]);
  assert.strictEqual(inc.spots[0].label, 'B', 'incomplete ranks above confirmed calm');
  // Invalid level values are clamped to 0
  const clamped = L.compareSpots([{ label: 'X', level: 99, incomplete: false }, { label: 'Y', level: -3, incomplete: false }]);
  assert.strictEqual(clamped.spots[0].level, 0); assert.strictEqual(clamped.spots[1].level, 0);
  // Labels are truncated to 80 chars
  const long = L.compareSpots([{ label: 'x'.repeat(200), level: 1, incomplete: false }]);
  assert.strictEqual(long.spots[0].label.length, 80);
});
const appCount = +(/var TEST_COUNT = (\d+);/.exec(require('fs').readFileSync(__dirname + '/app.js', 'utf8')) || [])[1];
assert.strictEqual(appCount, n, 'app.js TEST_COUNT (shown in the "How it works" panel) must match the number of tests');
console.log(`\n${n} tests passed`);
