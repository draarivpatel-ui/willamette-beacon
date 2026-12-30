# Willamette Beacon

**Live demo:** https://aariv.xyz/willamette-beacon/ · **Willamette flood replay:** https://aariv.xyz/willamette-beacon/?demo=willamette

**Live flood & heat risk for your Willamette Valley street, in plain language, in English and Spanish.**

![Willamette Beacon showing a "Stay aware" level for Portland, the FEMA flood-zone card, the map and the next-72-hours card](docs/hero.png)

*Screenshot of the live site (Oct 2026), taken with headless Chromium.*

Built for **WarriorHacks 2.0** (Hackathon track): *"Create a project that solves an issue in your community, county, state, or nation."*

---

## Judge it in 60 seconds
1. Open https://aariv.xyz/willamette-beacon/ and click **Run 30s Judge Demo**. It starts the Willamette flood replay and the live proof card reports the Danger lead time, crest and level verdict computed by the same rules engine.
2. Enter any Portland metro address or ZIP, or open https://aariv.xyz/willamette-beacon/?demo=willamette for the Willamette River flood replay.
3. Toggle English/Español; every string has a Spanish twin.
4. On the replay page, scroll to the **Stress and lead-time lab**: five stress scenarios compared side by side, the Willamette backtest with distance and floodplain sliders, digest-stamped exports, and the in-page self-test runner.
5. Run `node logic.test.js` (54 unit tests), `node tests/dom-smoke.test.js` (32 checks), `node tests/static-integrity.test.js` (3 checks) and `node tests/stress-lab.test.js` (328 checks): 417 Node checks in total (`npm test` runs the same Node suites), plus the headless-Chromium suites in `tests/` (listed under Testing). GitHub Actions runs the unit tests and every stubbed browser suite on each push.

Honest limits: live data comes from public NOAA/NWS/FEMA services and can lag, rate-limit or fail (the page then says *"Could not check everything"*); the browser suites run in headless Chromium only, not on real phones or Safari. In the lab, the SHA-256 digest is tamper-evident, not a signature (anyone can recompute it), the 48-hour outlook lead time is hindsight (the NWS forecasts are not archived in the app), and the replay's Flood Warning is a re-created example, not an archived NWS product.

---

## Why I built this

In the Willamette Valley, the Willamette River and its tributaries meet near Portland. During winter atmospheric river events the Willamette at Portland can rise many feet in days, and summer extreme heat is the other everyday danger across the region.

All of the data families need to stay safe is public, but during a storm it is scattered across different government sites and map viewers:

| Question a resident has | Where the answer lives today |
|---|---|
| "Is the river near me rising?" | NOAA's National Water Prediction Service hydrographs |
| "Is there a warning for my street?" | National Weather Service alerts |
| "Am I in a flood zone?" | FEMA's National Flood Hazard Layer (a GIS map) |
| "How hot will it actually feel?" | NWS forecast grids |
| "What should I do *right now*?" | County preparedness pages |

I built Willamette Beacon so you can type one address and get all five combined into **a single 0-4 risk level, a plain-language reason for it, and a short checklist**, in English or Spanish. Nobody has to read a hydrograph or click through GIS layers when the rain starts.

## Features

- **Address → answer.** Type an address or ZIP, tap "Use my location", pick a city chip (Portland, Salem, Eugene, Vancouver WA, Oregon City, Corvallis, Milwaukie, Lake Oswego), or click the map.
- **One Beacon level (0-4):** *All clear · Stay aware · Get ready · Take action · Danger*, with the specific drivers listed ("River: Willamette River at Portland (Major flooding)", "Max heat index (3 days) 109°F").
- **Never a false "All clear".** If NWS alerts, NOAA gauges, or the NWS forecast don't answer, the page says *"Could not check everything"* instead of showing green, and names the missing source.
- **FEMA flood zone at your exact point**, explained in plain words, with your zone's polygon and nearby high-risk areas drawn on the map, plus a link to the official FEMA map for that spot.
- **Nearest 4 river gauges** (distance in miles): current stage, **how many feet below or above flood stage**, the **crest of the official NWS forecast** (not just its next point), when it was observed, and a warning if the reading is more than 6 hours old. Gauges farther than about 9 miles get the same flood-stage distance and forecast high, but are marked *"too far to change your level"* and never raise it.
- **SVG hydrograph:** 7 days observed plus the NWS forecast, with action / minor / moderate / major flood lines.
- **Active NWS watches and warnings** for that exact point, with "until" times.
- **Next 72 hours:** "feels like" now, max heat index, forecast rain totals for 24 h and 72 h, and the current **Air Quality Index (AQI)** from Open-Meteo with its EPA category (Good through Hazardous). Wildfire smoke is the Willamette Valley's dominant summer hazard.
- **Decision-first "Do this now" banner:** when the Beacon level reaches 2 or higher, a color-coded banner at the top of the page surfaces the 1-3 most urgent actions (leave now, turn around don't drown, stay indoors, drink water) so a resident in an emergency sees what to do first without scrolling.
- **Compare saved spots:** save up to 3 locations (home, work, kid's school) and see their current Beacon levels side by side, with the safest and highest-risk spots flagged. Saved spots stay in your browser's localStorage only.
- **A personalized action checklist** that changes with the level and your zone (flood insurance's 30-day waiting period if you're in a high-risk zone, "Turn Around, Don't Drown", heat safety, evacuation readiness).
- **Works when the signal drops:** it can be installed to a phone's home screen, and a service worker keeps the app itself (page, scripts, map library) available offline. Each successful check is saved in your browser; if you open it later with no connection and no agency answers, it shows that last check for the same spot, with a clear "Offline: last saw here on … (2 h ago)" note, instead of a blank screen. It never uses a saved check from more than 1.5 km away or older than 72 hours, and live agency data is never served from the cache.
- **Willamette Valley resources:** PublicAlerts sign-up (publicalerts.org), Ready.gov, Portland Emergency Management, FEMA Map Service Center, 211info.
- **English and Spanish**, auto-detected from the browser, switchable anytime (NWS alert text itself stays in English, and the app says so).
- **Printable family flood plan.** One tap builds a one-page, fridge-ready plan for that exact spot (English or Spanish): the FEMA zone and what it means, the Beacon level when printed, the nearest NOAA river gauge with its action / flood / moderate / major stages, a "when to do what" ladder for levels 2-4, a Ready.gov go-bag checklist, local key numbers, and a QR code back to the live page. The family fills in who lives there, an out-of-area contact, two meeting places, where they would evacuate, medicines and pets (or leaves blanks to write by hand). Those answers are kept only in the browser's localStorage and are never sent anywhere. Print it or save it as a PDF.
- **Shareable links** (`?lat=…&lon=…&lang=es`) so a parent can text the exact view to family. Refreshes every 15 minutes while open.
- **"Replay Willamette flood" mode with a time slider.** It loads a **synthetic planning scenario** for the Willamette at Portland (Dec 10 - Dec 26, 2024) at a point inside the FEMA floodplain. Drag the slider or press **Play the flood** and watch the level climb from *All clear* to *Danger* as the forecast crest approaches, then fall again. The app only uses readings up to the chosen moment; what the river actually did over the next 48 h stands in for the forecast. The flood warning shown is a clearly labeled re-created example, not an archived NWS product. A **lead-time box** in the replay states the backtest result: using only readings up to each moment (no look-ahead), the level reached *Danger* at 12 PM PST on Dec 17, 2024, **60 hours (2.5 days) before the 30.8 ft crest**. With the 48-hour outlook it would be 108 hours (4.5 days), and the box says plainly that this second number is hindsight, because the NWS forecasts are not archived in the app. Readings are every 3 hours, so times are within 3 hours. "Jump to that moment" moves the slider there.
- **"How it works · tested" panel** at the bottom of the page: the never-a-false-all-clear rule, why the level is rules-based (published NWS/FEMA thresholds) instead of generated, the unit-test count, and the data sources.
- **Stress & lead-time lab** on the replay page: a five-scenario fail-closed comparator (Willamette crest, a flash-rain surge, August extreme heat, a full multi-agency outage, and a major gauge just past the 15 km cutoff) that runs through the same `logic.js` functions the live page uses. A gauge-distance override (1-30 km) and a FEMA-answer override (scenario default / Zone AE / outside the floodplain / FEMA down) show exactly where the 15 km rule and the outside-floodplain discount bite, including the paired invariant that a FEMA outage never triggers the discount. A Willamette backtest chart draws the synthetic stage curve, the Beacon level at every reading, and the strict no-look-ahead vs 48-hour-outlook lead-time markers (the second honestly labeled hindsight). An export bar writes the same audited brief as JSON, formula-safe CSV, and Markdown, all carrying one SHA-256 fingerprint for the current lab state; a verify/tamper demo shows the digest catch a flipped field. `#bb=` bookmark links encode the active scenario, distance override, FEMA answer and replay index, restore them after a full reload, and reject malformed or hostile payloads instead of guessing. Sixteen deterministic self-tests run in the page and in Node (hash vectors, the outage matrix, the 15 km cutoff, the FEMA rules, NWS heat-index edge cases, the exact 60 h / 108 h lead times, EN/ES parity, CSV escaping, tamper detection and hash round-trips).

## Tech (how it works)

```
 address ──► Esri World Geocoder (fallback: OpenStreetMap Nominatim)
                │ lat/lon
   ┌────────────┼──────────────┬──────────────────────┬──────────────────────┐
   ▼            ▼              ▼                      ▼                      ▼
 FEMA NFHL   NOAA NWPS       NWS /alerts/active   NWS /points → gridData   Open-Meteo AQ   (map: Leaflet + OSM)
 flood zone  gauges in bbox  for the point        heat index + QPF rain   us_aqi now
 polygon     → nearest 4 →
             gauge detail +
             stageflow series
   └────────────┴──────────────┴──────────────────────┴──────────────────────┴──────────────┘
                              ▼
                logic.js  (pure functions, unit-tested)
     riverCategory · floodZoneInfo · alertLevel · heatIndexF · rainInches · aqiLevel
     overallRisk → level 0-4 + drivers  ·  buildChecklist · priorityActions · compareSpots
                              ▼
                     render (EN / ES strings in i18n.js)
```

- **100% static.** HTML, CSS, and vanilla JS on GitHub Pages: no server, no build step, no API keys, no tracking.
- Every source is a **free, public, CORS-enabled** government or open API.
- Each source loads independently (`Promise.all` over "settled" wrappers with timeouts), so if one agency is down the rest of the page still works and says which source is unavailable.
- **Risk logic is honest about distance:** only gauges within 15 km (about 9 miles) can raise your level, and if FEMA maps you *outside* the 1% and 0.2% floodplains, river stage counts one category lower. (If FEMA's service is down, nothing is discounted.) Farther gauges among the nearest 4 are still listed with their flood-stage distance and forecast high, labeled "too far to change your level". A flood at a gauge across the county shouldn't make your phone scream.
- **Heat uses NWS Portland's own thresholds** ([criteria](https://www.weather.gov/pqr/WWA_criteria)): a forecast heat index of 90°F+ is *Stay aware*, 108°F+ (Heat Advisory criterion) is *Get ready*, 113°F+ (Extreme Heat Warning criterion) is *Take action*. Official heat alerts count at full weight.
- The heat index comes from NWS's grid; if that field is missing, we compute it hour by hour with the **NWS Rothfusz regression** (including both NWS adjustment terms), sampling temperature and humidity at each hour because NWS grid intervals don't line up between fields.
- Many river gauges report water-surface *elevation*, so the app shows **feet to flood stage** rather than a misleading percentage.

### Data sources

| Data | API |
|---|---|
| River gauges, flood categories, forecasts | NOAA National Water Prediction Service: `api.water.noaa.gov/nwps/v1` |
| Watches and warnings | National Weather Service: `api.weather.gov/alerts/active?point=` |
| Heat index, rain (QPF) | NWS gridpoints: `api.weather.gov/points → forecastGridData` |
| Air Quality Index (AQI) | Open-Meteo air quality: `air-quality-api.open-meteo.com/v1/air-quality` |
| Flood zones | FEMA NFHL ArcGIS REST, layer 28 (Flood Hazard Zones) |
| Geocoding | Esri World Geocoder `findAddressCandidates`, OpenStreetMap Nominatim |
| Willamette flood replay | Synthetic planning scenario (clearly labeled, not an archived record) |
| Map base | Same-origin offline reference grid and city reference points (no raster tile server) |

## Run it locally

```bash
git clone https://github.com/draarivpatel-ui/willamette-beacon.git
cd willamette-beacon
python3 -m http.server 8000      # then open http://localhost:8000
node logic.test.js               # 54 unit tests for the risk logic
pip install playwright && python3 -m playwright install chromium
python3 tests/dom_search_map_test.py   # or any other tests/*.py (see Testing)
```

## Project structure

```
index.html      layout + accessibility landmarks
style.css       responsive, mobile-first styles, colour-coded levels
app.js          data loading, rendering, map, SVG hydrograph, share links
logic.js        pure risk logic (runs in browser and Node)
logic.test.js   54 unit tests (node logic.test.js)
stress-lab.js   the stress lab: scenario engine, Willamette backtester, SHA-256 exporter, #bb= codec (browser + Node)
i18n.js         English + Spanish strings
demo.js         synthetic Willamette flood planning scenario for the replay mode
tests/stress-lab.test.js  328 Node checks for the lab (scenarios, codec, digests, hostile inputs)
tests/dom-smoke.test.js   32 Node DOM-source checks (metadata, controls, accessibility rules, no dashes)
vendor/qrcode.js  QR code generator for the printable plan (qrcode-generator 1.4.4, MIT, Kazuhiko Arase)
vendor/leaflet.css and vendor/leaflet.js  Leaflet 1.9.4, self-hosted unchanged with SRI (BSD-2-Clause)
og-image.png    link-preview image
```

## Accessibility

Skip link, ARIA live regions for the level and status messages, `aria-pressed` toggles, visible focus rings, a labelled replay slider with spoken time values, a text summary on the hydrograph for screen readers, `prefers-reduced-motion` support, and colour plus text labels so levels are never conveyed by colour alone. Text and badge colours were checked against WCAG AA (4.5:1). The Spanish UI covers the region's large Spanish-speaking population.

Audited Oct 10, 2026 with **axe-core** (WCAG 2.0/2.1/2.2 A and AA plus best practices) in headless Chromium at 1280 px and 390 px, English and Spanish, on the live view, the Willamette flood replay and the open plan dialog: **0 violations** in all 12 runs. Keyboard-only checks: every control is reachable by Tab with a visible two-tone focus ring; starting the replay moves focus to Play; Space/Enter play and pause; the slider moves 3 hours per arrow key and Home/End jump to the ends; the plan dialog traps focus, Escape closes it and focus returns to the button. Lighthouse mobile on the live site: Accessibility 100, Best practices 100, SEO 100. Scripts are deferred and the QR library loads only when the plan opens.

Spanish flood terms follow the agencies' own Spanish: NWS *vigilancia* / *aviso* (watch / warning), *nivel de inundación* (flood stage), *inundación menor / moderada / mayor*, *marejada ciclónica*, *índice de calor* ([NWS English-Spanish dictionary](https://www.weather.gov/mfl/EngSpaDict)); the NWS slogan *¡Dé la vuelta, no se ahogue!* ([weather.gov](https://www.weather.gov/fsd/espanol)); FEMA *Área Especial de Riesgo de Inundación (SFHA)* ([FEMA](https://www.fema.gov/es/flood-maps), [FloodSmart](https://www.floodsmart.gov/es/glosario)) and *cauce mayor reglamentario* for the regulatory floodway ([FEMA](https://www.fema.gov/es/about/organization/region-2/floodplain-management-training)); go-bag items worded as on [Listo.gov](https://www.listo.gov/es/kit), Ready.gov's Spanish site.

## Testing

- `node logic.test.js`: **54 unit tests, all passing** (flood categories incl. missing/-9999 values, feet-to-flood-stage, what each gauge card may say, forecast crest, distance and floodplain discounting, heat index and NWS Portland thresholds, misaligned NWS grid intervals, rain prorating, impossible heat-index inputs and invalid coordinates failing closed to null, "never a false all-clear", Willamette replay never peeking into the future, the replay's lead-time numbers (with and without look-ahead), checklist escalation, the family plan choosing the nearest in-range gauge that has an official flood stage, the offline fallback only reusing a saved check for the same spot (within 1.5 km) from the last 72 hours, EPA AQI breakpoints and category keys with fail-closed invalid input, the AQI driver raising the overall level, air-quality checklist actions at each threshold, decision-first priority actions for levels 0-4 across flood/heat/air/mixed hazards, and multi-spot comparison sorting with safest/worst flagging). The test file also checks that the test count shown in the app's "How it works" panel matches.
- `node tests/dom-smoke.test.js` (32 checks): HTML metadata and CSP, replay controls, hero/map/card IDs, accessibility and tap-target rules, the service-worker shell list, core risk logic, the in-app AI coding disclosure, no em/en dashes and no personal-email leaks anywhere in the tracked files.
- `node tests/stress-lab.test.js` (328 checks): the stress lab end to end. SHA-256 known-answer vectors and padding-boundary checks against Node's crypto, canonical-JSON stability, the full scenario x distance x FEMA-answer matrix (15.0 km counts, 15.01 km does not; outside-floodplain discounts only when FEMA answers), every replay index's stage read with no look-ahead, the exact 60 h / 108 h lead times, one canonical digest shared by the page fingerprint and all three exports, verify/tamper catching a flipped field, `#bb=` round-trips for every scenario x zone combination, and a hostile-input battery.
- `node tests/static-integrity.test.js` (3 checks): DOM id uniqueness, ARIA reference integrity, local-only runtime assets, and print CSS rules.
- Python Playwright suites in `tests/` (dom_429, dom_far_gauge, dom_replay, dom_search_map, plan_print, dom_cls, dom_wait, dom_live): headless Chromium with every API stubbed. They check honest degradation on rate limits, far-gauge behaviour, replay slider accessibility, address search error handling, print layout, layout shift (CLS), slow-source messaging, and screen-reader announcement behaviour.
- `python3 tests/live_regression.py` and `python3 tests/readme_tour.py` (run by hand, real NOAA/NWS/FEMA data): full end-to-end checks against the real services.

## What's next

- Push alerts (Web Push / PWA) when *your* saved spot's level goes up, not the whole region's (needs a small server, which this no-backend project avoids for now).
- Show the inundation map NOAA publishes for forecast flood stages.
- Add more local gauge networks and road closure feeds.
- Vietnamese, Chinese, Hindi and Urdu strings (all widely spoken in the Willamette Valley).

## Limits and honesty

- **Not an official warning system.** Willamette Beacon is a student project that summarizes public data. Always follow the National Weather Service and local officials. In an emergency, call 911.
- **Only as current as the agencies.** Gauge readings, alerts and forecasts come straight from NOAA, NWS and FEMA. If a source is slow or down, the page says *"Could not check everything"* instead of showing green.
- **The level is rules-based, not a prediction model.** It applies published NWS and FEMA thresholds; it does not forecast flooding on its own, and street-level flooding from heavy rain can happen outside mapped flood zones.
- **The Willamette replay is a backtest on synthetic planning data, not proof.** It uses a clearly labeled synthetic scenario sampled every 3 hours; the "with outlook" lead time uses hindsight because the NWS forecasts are not archived in the app. The flood warning shown in the replay is a labelled re-creation.
- **The lab digest proves integrity, not authorship.** The SHA-256 fingerprint is unkeyed: it shows an exported brief was not edited after export, but anyone can recompute it over their own content, so it is not a signature and not a certification of the numbers.
- **NWS alert text stays in English** even in the Spanish UI (the app says so).
- **No push alerts yet**: you have to open the page to see a change.

## Runtime architecture

The risk rules use published NWS and FEMA thresholds, not generated judgments, and the app calls no generation service at runtime.

AI coding tools wrote most of the code and tests under solo human direction. Every flood-level rule, replay calculation, and test check is deterministic and verified by the automated suite.

## License

MIT License (see LICENSE)
