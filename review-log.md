# Willamette Beacon review log

Earlier iterations 1-5 (Oct 10, 2026) are recorded in ../willamette-beacon-QA.md (not in the repo).

## Cycle 6 · Sat Oct 10, 2026, ~4 PM CT (scheduled improvement loop)

Fresh strict-judge review: the app was already solid on correctness and polish; the biggest gap against
Impact/UX was the moment it matters most. In a storm, data and power drop, and the page showed only
"No live sources answered". Offline support was also listed under "What's next". Built it:

| Change | Detail |
|---|---|
| Installable app | `manifest.webmanifest`, 192/512 px icons, `apple-touch-icon`. |
| Service worker (`sw.js`) | Network-first for the page, scripts, styles and the pinned Leaflet 1.9.4 files, cache only as fallback, so a new deploy always wins when online. Agency APIs (NOAA, NWS, FEMA) are never cached. |
| Last-check snapshot | After each live check, the result is saved in localStorage (browser only). If every live source fails, the app shows that snapshot only for the same spot (within 1.5 km) and only if it is under 72 hours old, with a white "Offline: … last saw here on {time} ({age})" note in the hero and a status message, EN + ES. Re-checks automatically on the `online` event. A different spot offline still gets the honest "Could not check everything / ?" state. |
| Logic + test | `logic.snapshotUsable()` (same spot, recent, rejects future clocks). New unit test added. |
| Docs | README features/tests/what's-next updated. |

## Cycle 7 · Sat Oct 10, 2026, ~7:25 PM ET (swarm)

Live site returns 200; jsdom run against live NOAA/NWS/FEMA for Portland: level 1 with heat driver, gauges listed, hydrograph, 0 console errors; unit tests passing. Fixed: README "What's next" listed Web Push twice; merged into one honest line noting it needs a server. No code changes, so no redeploy of the app files.

## Cycle 8 · Sat Oct 10, 2026, ~8:10 PM ET (research recommendations: engineering + impact)

Source: ../research-winning-patterns.md. No big new features.

| Change | Detail |
|---|---|
| Replay lead time in the UI | New `logic.replayLeadTimes(series, cats, levelFn)`: for each level, the first replay moment before the crest, computed two ways. The app runs it through its own level pipeline (zone adjustment + demo alert + `overallRisk`). A lead-time box under the replay slider (EN + ES) states the backtest result and notes 3-hour sampling. "Jump to that moment" button moves the slider. Box is cleared on every run and on language change, so it can't go stale. |
| "How it works · tested" panel | New full-width card at the bottom (EN + ES): never a false all-clear, rules-based (published NWS/FEMA thresholds), the unit-test count, data sources with links, "no keys, no server, no tracking", link to the repo. |
| Honest test count | `TEST_COUNT` in app.js feeds the panel; logic.test.js now fails if it differs from the real count. |
| Tests | New unit test for replayLeadTimes (observed-only never uses look-ahead, outlook earlier, null when never reached, sanity on the bundled series). |
| Service worker | Cache name bumped (still network-first). |
| Docs | README (features, test count), demo-script updated. |

## Cycle 9 · Sat Oct 10, 2026, ~8:35-9:30 PM ET (accessibility, performance, Spanish pass; no new features)

| Area | Change |
|---|---|
| axe-core (before) | `color-contrast` on **Copy share link** and `label-content-name-mismatch` on the **EN/ES** buttons. Replay view: `region` (replay banner outside any landmark). |
| Fixes | Share/ghost button now darkens the level colour instead of lightening it. EN/ES buttons: aria-label removed; visible text plus a visually hidden word. Replay banner is now a labelled `<section>` landmark. |
| Spanish mode leftovers | Skip link, language group, search and replay region labels, and the data-source descriptions were English-only in Spanish; all now translated. |
| Focus | Focus ring was yellow on white. Now two-tone (navy outline + yellow ring). |
| Replay keyboard | Starting the replay moves focus to Play. |
| axe-core (after) | **0 violations** in all 12 runs: 1280/390 px x EN/ES x live / Willamette replay / plan dialog open. |
| Lighthouse | Mobile performance and CLS improved by shipping English text in the HTML, deferring scripts, and lazy-loading the QR library. |
| Spanish terminology | Checked against the NWS English-Spanish dictionary, weather.gov/fsd/espanol, FEMA Spanish pages and listo.gov/es/kit. |
| Service worker | Cache bumped. |

## Cycle 10 · Sun Oct 11, 2026, ~9:45-10:45 AM ET (final polish: strict judge re-audit, top 3 fixes)

| # | Issue (judge lens) | Fix |
|---|---|---|
| 1 | **Technical craft / performance:** Leaflet's stylesheet was a render-blocking request to a second origin. | `vendor/leaflet.css` self-hosted; service worker caches it. |
| 2 | **UX / impact (replay on phones):** at 390 px the hydrograph dropped the **Major flooding** label. | Chart labels now try above-left, above-right, below-left, below-right. |
| 3 | **UX / Spanish completeness:** in Spanish the replay hero still showed the English place label and the alert chip showed the English event name. | Demo place label translated, and it now re-renders on language switch. NWS event names mapped to NWS Spanish product names. |

## Cycle 11 · Sat Nov 21, 2026, ~3:45 PM CT (adversarial audit round)

Second-pass adversarial audit (read-only probe, real headless Chromium at 1280 px and 390 px, stubbed
and live-network runs, fuzz inputs): 8 confirmed findings, all fixed with regression tests.

| # | Finding | Fix |
|---|---|---|
| 1 | **Safety:** `alertLevel` let raw CAP `severity` lift any product. | `alertLevel` now only lets flood, heat and tropical hazards inherit severity above 1 when no warning/watch wording is present. |
| 2 | **Safety:** `riskGauges` treated only `null`/unknown FEMA answers conservatively. | `inPlain` now also covers `undetermined` and `nodata`. |
| 3 | Replay entered via a shared `?lat&lon&place` link lost the original live spot on exit. | `state.prev` is seeded from the shared-link coordinates when demo mode starts. |
| 4 | When the replay never reached Danger the lead-time box kept its first-paint placeholder numbers. | `renderLead` keeps the box at the placeholder's measured height and fills it with a new honest `lead_none` line (EN + ES). |
| 5 | Malformed map geometry (bad rings/points) could reach Leaflet. | `ringsToLatLngs` validates shape, >= 3 points and finite coordinates. |
| 6 | Undetermined and no-polygon FEMA answers still drew a zone badge. | Badge hidden for `undetermined`/`nodata`. |
| 7 | Language buttons, replay buttons, replay slider and city chips were under the page's 44 px tap-target bar. | All raised to `min-height: 44px`. |
| 8 | Every Python DOM test's string `wait_for_function` predicate re-evaluated through page `eval()` and crashed under the page CSP. | All predicates converted to arrow functions. |
