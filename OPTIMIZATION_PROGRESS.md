# AeroVane optimization progress

## Current checkpoint

Phase 13 map-style restoration checkpoint complete. The verified production package, offline workflow, safety state, Linux launcher, and three-style map selector are current.

## Smart Offline Maps checkpoint (2026-12-26)

- Added `scripts/maps/smart-offline.mjs` as a local-only layer over the existing manifest and regional installer. It stores quantized usage boxes, visit/log counts, recency, consent, queue state and storage preferences in `maps/smart-offline.json`.
- Added consent-gated automatic acquisition configuration and a persistent deduplicated queue with one active job, exponential retry, atomic installation through `downloadRegion()`, and automatic-region-only cleanup. The pre-packaged `world.pmtiles` archive is never eligible for cleanup.
- Live Viewer reports one initial live position per map session and opened flight-log bounds; Saved Log Analyzer reports opened flight bounds. No telemetry stream or full log is uploaded.
- Added Smart Offline Maps settings for consent, downloads, updates preference, style selection, storage limit, and Linux desktop launcher actions for Live Viewer and Log Analyzer.
- Verification: TypeScript typecheck, ESLint, focused smart-offline/runtime tests, and the full script suite were run. The two existing server/bridge integration tests cannot bind loopback sockets in the restricted execution sandbox; they need the normal Linux runtime.

### Global atlas and scheduled-update checkpoint (2026-12-26)

- Added `scripts/maps/global-atlas.mjs`, which packs genuine source data into PMTiles without runtime network dependencies. NASA Blue Marble Next Generation January 2004 is installed as `maps/satellite/world-blue-marble.pmtiles` (222,075 bytes, z0–4, 8 km/pixel overview). NOAA/NCEI ETOPO 2022 is installed as `maps/terrain/world-etopo2022.pmtiles` (175,197,382 bytes, z0–5, 60 arc-second Terrarium elevation overview).
- `maps/manifest.json` records both global atlases, source URLs, dataset versions, acquisition metadata, native resolution and attribution. Cleanup only considers automatic regional entries, so global atlases are protected.
- Shared MapLibre fallback now chooses the global Satellite raster or Terrain DEM independently, then layers detailed regional packages above it. Offline styles no longer substitute the vector map while claiming Satellite or Terrain.
- Added a local scheduled update check through the existing Smart Offline state and acquisition path. It records last check, latest version, last success and failure status, and replaces Protomaps packages through the existing `.part`/rename path. The settings UI has a manual “Check for map updates” action.
- Atlas source verification: the NASA page documents global Blue Marble composites and 8 km/2 km/500 m products; NOAA documents ETOPO 2022 global coverage, 60 arc-second GeoTIFF, DOI `10.25921/fd45-gt74`, and CC0 metadata. The installed package sizes above are measured from the local files.
- Production verification: `npm run build`, `npm --prefix apps/live-viewer run verify` (69 files / 689 tests), host `npm test` (17 saved-viewer tests, 29 script tests, 689 Live Viewer tests), `npm run test:offline`, and the focused Chromium Offline Maps suite (4 passed, 1 intentionally skipped online-switch case) pass. The focused suite switches through offline Satellite and Terrain and verifies NASA/NOAA attribution with external requests blocked.
- Linux verification: `npm run install:local` refreshed the per-user service and desktop actions; `systemctl --user is-active aerovane.service` is `active`, and the service exposes both atlas entries through `/maps/manifest.json`.

### Smart Offline Maps limitations

- Global Satellite is a dated, low-resolution overview (NASA Blue Marble January 2004), not current high-resolution regional imagery. Regional Sentinel-2 remains opt-in and source-dependent.
- Global Terrain is a low-zoom overview (ETOPO 2022 at 60 arc-seconds), not a substitute for detailed regional elevation packages.
- Automatic regional update checks require internet access to the Protomaps build metadata endpoint; disconnected operation retains the last valid packages.

## Completed

- Phase 0: audited the workspace architecture, existing audit history, package scripts, and production dependency security state.
- Phase 0 baseline: typecheck, lint, production build, 682 Live Viewer unit tests, 17 Saved Viewer tests, 24 script tests, and 20 Playwright tests pass.
- Phase 1: changed `apps/live-viewer/src/App.tsx` so `MapView` (including MapLibre and map CSS) is dynamically imported only when the Map tab is selected. The tab has a visible loading fallback.
- Phase 2: dynamically imported `ParametersView`; it is loaded only after the user selects the Parameters tab and retains a visible loading fallback.
- Phase 3: `TimeSeriesDataManager` now caches its sorted field list until telemetry discovers a new field. This removes an array allocation and sort from each worker update while retaining the existing 60 Hz update limit, worker decoding, ring buffers, and explicit interested-field filtering.
- Phase 4: added Chromium coverage for 320, 390, 768, 1440, and 3840px. The initial Live Viewer route has no root horizontal overflow at any tested width.
- Phase 5: confirmed the PWA build precaches 17 application assets and retains the existing keyless-map CacheFirst policy; the offline-map browser tests pass without network tile traffic.
- Phase 6: retained the worker-side decode/batch architecture and verified its 60 Hz notification cap, bounded ring buffers, adaptive large-log sampling, and map-path safety tests. No unsafe telemetry-rate reduction was introduced.
- Phase 7: verified the local bridge/server suite, including origin controls, loopback binding, frame bounds, fragmented WebSockets, UDP errors, byte-range map serving, request validation, and traversal protection.
- Phase 8: scanned tracked source files for common private-key/token patterns (none found), audited both lockfiles, and updated root `maplibre-gl` to 5.24.2. Both audits now report zero vulnerabilities.
- Phase 9: the Chromium browser suite passes at five representative widths and the full production package builds successfully.
- Phase 10: completed the release checklist and documented the home-portal launch path. The primary portal card links directly to `/live/` with an explicit accessible name.
- Phase 11: replaced the Live Viewer-only PWA worker with a single `/sw.js` generated after the complete production package is assembled. It precaches 41 current static assets across `/`, `/live/`, and `/logs/`, including scripts, styles, workers, icons, dialect XML, and generated analyzer assets. Offline navigations return the matching app shell. The old `/live/` registration is removed without touching IndexedDB, local storage, saved logs, user settings, local map files, or the existing OpenFreeMap cache.
- Phase 11 verification: `npm run build` produces only `dist/sw.js` (no `dist/live/sw.js`); `npm run test:offline` passes in Chromium with DevTools-equivalent offline mode. Homepage, Live Flight Monitor, and Saved Flight Log Analyzer each open and reload offline after precaching.
- Phase 11 regression verification: `npm test` passes (17 Saved Analyzer tests, 24 server/script tests, and 683 Live Viewer tests); Live Viewer TypeScript and ESLint checks pass.
- Plan1 Phase 1 audit: there is no `jetshark.xml` request in the workspace or production package. The nine required bundled MAVLink dialect XML files are fetched concurrently, included in the root precache, and parsed once during bootstrap; no new parser architecture was warranted.
- Plan1 Phase 7 fix: Live AI Safety now reports `UNKNOWN` while a live source is disconnected or has no data. It reports `NORMAL` only after connected live telemetry with no faults, or after a completed saved-log analysis with no faults.
- Plan1 Phase 8 verification: the complete Live Viewer suite passes with 69 files / 684 tests, and the production Chromium test verifies root, Live Monitor, and Log Analyzer offline opening and reload.
- Linux application menu: the managed per-user `aerovane.service` and `AeroVane` desktop launcher have been refreshed to open the production portal at `http://127.0.0.1:4173/`.
- Phase 12: migrated settings to `aerovane-settings-v2` and removed the accidental v1 default remote `jetshark.xml` dialect. Existing copies of that value migrate to the bundled dialect; deliberately saved custom dialects now boot from their validated IndexedDB copy and no longer make a startup network request.
- Phase 12: persisted the WebSocket endpoint and the user's reconnect choice in the existing settings store. On refresh only WebSocket telemetry is resumed; serial/USB continues to require previously granted browser device access and never replays commands.
- Phase 12: root service worker now CacheFirst-caches `/maps/manifest.json` and successfully used PMTiles byte ranges. Missing local map data resolves to the existing explicit map fallback rather than an unhandled offline request. Region-picker refreshes deliberately bypass the cached manifest.
- Phase 12: added Reset Workspace. It deletes settings and plot layout only; retained logs, recordings, cached dialects, and offline map files remain intact.
- Plan1 map checkpoint: restored Terrain as a third persisted primary style in both the Live Viewer and Saved Log Analyzer. It uses the existing MapLibre hillshade and PMTiles terrain sources; satellite remains online-only because the current Esri source does not permit offline storage. Offline terrain without an installed elevation package now explicitly states that the base map is being shown.
- Plan1 map verification: 49 focused map/settings tests, Live Viewer typecheck and ESLint, the production package build, and the Chromium `maps.spec.ts` regression pass (3 pass, 1 correctly skipped because no local map package is installed).
- Plan1 base-map checkpoint: the bundled `world.pmtiles` stops at z6 while the viewers open around z15. The shared offline style now declares the archive maximum zoom, allowing MapLibre to overzoom actual overview tiles instead of requesting blank high-zoom tiles. Production offline log-map verification confirms the `world` source is present with Protomaps attribution.
- Permanent runtime checkpoint: the root service-worker precache was versioned after the generated Log Analyzer runtime changed, and a script regression test now requires its public `registerMapProtocols` API. This prevents an old generated bundle from silently returning after a production update.
- Permanent map verification checkpoint: the fresh production Log Analyzer now renders OpenFreeMap roads, labels and POIs beneath the telemetry-coloured route. The shared offline world source declares its real `maxzoom` (z6), so MapLibre overzooms available PMTiles instead of requesting nonexistent high-zoom tiles. Removed the obsolete directional-arrow runtime and cached colour ranges once per displayed path rather than recalculating them for every segment.
- Deployment root cause and fix: content-versioned Log Analyzer assets were being collapsed by the root worker's precache `ignoreSearch: true` lookup. An older worker could therefore return an old `map-runtime.js` for a newer `?v=` page shell, yielding `api.registerMapProtocols is not a function`. Precache asset matches now keep the exact URL; the worker cache is v3; and the Log Analyzer reloads only when an already-controlled page is upgraded, never during a fresh install.
- Deployment identity: `scripts/build-dist.mjs` now writes `dist/release.json`, containing a deterministic build ID and SHA-256 hashes for the portal, Live Viewer shell, Log Analyzer shell, map runtime and map glue. The service still serves `dist/` from the single `aerovane.service` Node process on `127.0.0.1:4173`.
- Blank-base-map fallback: the shared style resolver now prefers an installed local PMTiles vector package for Default and Terrain even while the browser is online. OpenFreeMap remains the fallback only when no local package exists. The live production Log Analyzer confirms `world: true`, Protomaps attribution, a visible road beneath the route, a functional protocol API, and no page errors.

## Measured improvement

### Offline map data checkpoint

- Audited `maps/world.pmtiles`: 45,091,967 bytes, Protomaps vector overview, zoom 0–6. The existing downloader extracts PMTiles by range request and validates archives before publishing them in `maps/manifest.json`.
- Upgraded the bundled world vector atlas to zoom 0–7 (about 191 MB) so offline users get one additional worldwide detail level without turning the installation into a multi-gigabyte package. Regional zoom-15 packages remain the detailed source for operational areas.
- Installed the representative sample-flight region `[-122.425, 37.770, -122.405, 37.790]`: detailed Protomaps vector tiles at z0–15 (2,447,621 bytes) and real Mapterhorn Terrarium elevation tiles at z0–12 (1,424,024 bytes). Both are recorded in `maps/manifest.json`.
- Hardened regional installation: a newly created vector/terrain archive is removed if a multi-style install fails before its manifest commit; a pre-existing installed region is preserved.
- Chromium production verification with every non-local request aborted: Default rendered the installed `world` and `detail` sources with Protomaps attribution; Terrain rendered `terrain-sample-flight-region-2075da-hillshade` with Mapterhorn attribution; the flight route remained visible and no page errors occurred. The sole external attempt was the expected OpenFreeMap connectivity probe.
- Satellite remains unavailable offline by design because no locally stored, licensed imagery package or importer exists yet. It is not labelled or tested as offline-capable.

| Asset | Before | After |
| --- | ---: | ---: |
| Initial JavaScript | 1,539.34 kB | 461.34 kB |
| Initial JavaScript (gzip) | 433.84 kB | 140.85 kB |
| Deferred map JavaScript | included initially | 1,073.43 kB (291.91 kB gzip) |
| Initial CSS | 112.70 kB | 42.78 kB |

Phase 2 further changed the initial JavaScript payload from 461.34 kB / 140.85 kB gzip to **430.54 kB / 133.44 kB gzip**. `ParametersView` is now a 31.00 kB / 8.27 kB gzip on-demand chunk.

The total application download is intentionally similar after opening the Map tab; the gain is initial load and parse work for users who do not open it.

## Verification

- `npm --prefix apps/live-viewer run verify` — pass after Phases 2–3: typecheck, lint, production build, and 683 unit tests.
- `npm audit --omit=dev --package-lock-only` — 0 vulnerabilities.
- `npm test` — baseline pass: 17 saved-viewer tests, 24 script tests, 682 Live Viewer tests before Phases 2–3; the focused post-change verification has 683 Live Viewer tests.
- `npm --prefix apps/live-viewer run e2e` — 20 Playwright tests pass.
- `npm run test:offline` — pass: starts the production server on an isolated local port, confirms exactly one root-scoped worker, then disables browser networking and verifies open/reload for `/`, `/live/`, and `/logs/`.
- Full current verification: `npm run build` passes; `npm test` passes (17 saved-viewer, 24 script, and 683 Live Viewer tests); `npm --prefix apps/live-viewer run e2e` passes (25 Chromium tests).
- Phase 12 verification: Live Viewer typecheck, ESLint, 69 Vitest files / 684 tests, and production `npm run build` pass. `npm run test:offline` passes against the assembled package with Chromium networking disabled.
- Phase 12 browser note: the full existing Playwright run reaches the suite but has one pre-existing expectation failure: `connection.spec.ts` still expects disconnected safety state to read `NORMAL`, while the already implemented safety policy correctly renders `UNKNOWN`. This is unrelated to the persistence/offline change and should be corrected in that test before treating the full suite as green.
- Permanent map verification: `npm exec -- vitest run src/components/__tests__/aerovane-map.test.ts` passes (1 file, 22 tests); `node --test scripts/tests/map-runtime.test.mjs` passes; `npm run build` passes. A fresh Chromium production capture shows roads, labels, POIs, flight markers and the multi-colour telemetry path in the Log Analyzer map.
- Production style-switch verification: Chromium loaded a parsed sample flight, then switched Default, Satellite and Terrain. Default visibly rendered roads, labels and POIs; Satellite visibly rendered Esri aerial imagery; Terrain visibly rendered the base map with Mapterhorn hillshade attribution. In all three captures the multi-colour route and takeoff/landing markers remained visible and no console errors were emitted.
- Deployment regression verification: `npm run build`, the three script deployment/runtime tests, and `npm run test:offline` pass. Fresh Chromium and Brave sessions against the actual `:4173/logs/` URL load the runtime API as a function, decode `sample_flight.bin`, show its 29-second summary, draw the route over an OpenFreeMap base map, and emit no page errors. Firefox automation remains unverified: Firefox 162 exits when this Playwright build requests its Juggler profile (`Could not find profile folder`).
- Security: `npm audit --package-lock-only` and `npm --prefix apps/live-viewer audit --package-lock-only` both report 0 vulnerabilities.

The restricted sandbox cannot open localhost listeners or reach the npm audit endpoint. The network-bound audit and integration tests were rerun successfully with approved external execution.

## Modified files

- `apps/live-viewer/src/App.tsx`
- `apps/live-viewer/src/services/timeseries-manager.ts`
- `apps/live-viewer/src/services/__tests__/timeseries-manager.test.ts`
- `apps/live-viewer/src/components/AISafetyPanel.tsx`
- `apps/live-viewer/src/components/__tests__/AISafetyPanel.test.tsx`
- `apps/live-viewer/src/store/app-store.ts`
- `apps/live-viewer/src/store/index.ts`
- `apps/live-viewer/src/store/__tests__/fault-state.test.ts`
- `apps/live-viewer/e2e/responsive.spec.ts`
- `apps/saved-log-viewer/map-runtime.js`
- `apps/portal/index.html`
- `apps/portal/assets/sw-register.js`
- `apps/saved-log-viewer/index.html`
- `apps/live-viewer/src/index.tsx`
- `apps/live-viewer/vite.config.ts`
- `scripts/build-dist.mjs`
- `scripts/root-service-worker.js`
- `scripts/test-offline.mjs`
- `package.json`
- `README.md`
- `package-lock.json`
- `OPTIMIZATION_PLAN.md`
- `OPTIMIZATION_PROGRESS.md`

## Known issues / pending decisions

- Vite still warns that the deferred MapView chunk is 1,077.30 kB (293.06 kB gzip). It is no longer startup-critical; split it further only after bundle analysis shows a useful internal boundary.
- Lighthouse, throttled-network, physical-device, sustained live-telemetry, and ML workload benchmarks have not been captured. No Lighthouse score, INP, LCP, CLS, CPU, or memory result is claimed. The offline check covers browser network emulation, not physical-device storage eviction.
- The responsive suite uses Chromium only; Safari/Firefox and real touch hardware remain release validation work.

## Exact next step

Add Saved Flight Log Analyzer IndexedDB/file-handle restoration (bounded by storage quota and validated against parser version), then add Playwright refresh coverage for saved logs and Live Viewer layouts. Correct the stale AI Safety expectation in the existing connection browser test before using its full-suite result as a release gate.

## Offline Satellite completion (2026-12-24)

- Added one satellite package field to the existing regional manifest and reused the existing atomic region install/remove flow; no map runtime or service-worker architecture was replaced.
- Added `scripts/maps/satellite.mjs`: it searches Element 84 Earth Search's public Sentinel-2 L2A STAC catalogue, selects the clearest available scene, range-reads only the required true-colour COG window, validates its UTM georeferencing/RGB bands, and atomically writes a JPEG crop. `geotiff` and `sharp` are build-time GIS tools only, not browser dependencies.
- Installed `maps/satellite/sample-flight-region-2075da.jpg`: 23,759 bytes, 175×224 pixels, native 10 m resolution, useful through z14; source `S2B_10SEG_20250324_0_L2A`, acquired `2025-03-24T19:04:12.525Z`. Its matching manifest entry retains bounds, size, resolution, source, date and Copernicus attribution.
- Satellite style now prefers a locally installed package, places it above local base geometry and below local vector labels, and preserves telemetry overlays across style changes. With installed packages the viewers no longer make the previous periodic OpenFreeMap connectivity probe.
- Download Area now shows an estimated Sentinel-2 size/date/resolution and can install it with Default and/or Terrain. `npm run maps:satellite -- <region-id>` refreshes imagery for an installed region; `npm run maps:import-satellite -- --region <region-id> --file <georeferenced.tif>` imports a local RGB UTM GeoTIFF/UAV orthomosaic without touching its vector or terrain package.
- Verification: TypeScript typecheck passes; focused shared-map test passes (23 tests); `npm run build` passes; elevated `npm run test:scripts` passes (27 tests). A production Brave session at `http://127.0.0.1:4173/logs/`, with every non-local request aborted, decoded `sample_flight.bin`, displayed Default, Satellite and Terrain, retained the flight route, produced no page errors and made zero external requests. Screenshots: `/tmp/aerovane-offline-map.png`, `/tmp/aerovane-offline-satellite.png`, `/tmp/aerovane-offline-terrain.png`.
- Remaining scope: static local image packages are intentionally bounded for flight-sized regions. Raster PMTiles and MBTiles import are not implemented; large or tiled imagery should be prepared as a georeferenced GeoTIFF before import. Firefox automation is still unavailable in this environment, so it remains unverified.
- Final deployed build: `0e1f3fc404e32f02`, served by the refreshed `aerovane.service` on `127.0.0.1:4173`.

## Final production-readiness audit (2026-12-24)

- Baseline was the previously served `0e1f3fc404e32f02`. The rebuilt release is `287eec9a05e7e244`, and the active `aerovane.service` serves it from `dist/` on `127.0.0.1:4173`.
- Fixed a real local-map state bug in `MapView.tsx` and `apps/saved-log-viewer/map-gl.js`: when a local world package existed, initialization returned before marking the map connection as known/offline. This hid the correct offline state and made the deployed experience diverge from the tile renderer. Local packages now set the state explicitly before returning.
- Updated the offline map Playwright assertions to reflect the installed local Satellite package instead of the obsolete “Satellite requires internet” behavior. No runtime error was suppressed and no placeholder layer was added.
- Verification: `npm test` passed with 17 saved-viewer tests, 27 script/network tests, and 688 Live Viewer tests. `npm run build` passed. `npm run test:offline` passed. The complete Playwright suite passed 26/26 Chromium tests; the previously intermittent Parameters test also passed in isolation and in the full rerun.
- Production smoke checks: root, `/live/`, `/logs/`, and `release.json` returned HTTP 200 from the active service. Brave 156.1.98.62 loaded the production homepage with no page errors. Verified offline map captures are `/tmp/aerovane-offline-map.png`, `/tmp/aerovane-offline-satellite-map.png`, `/tmp/aerovane-offline-satellite.png`, and `/tmp/aerovane-offline-terrain.png`.
- Served response timings on this machine were 1.34–1.82 ms for the four local entry/manifest requests. The production bundle is 8.4 MB including local map data; the installed representative packages are vector 2,447,621 bytes, terrain 1,424,024 bytes, and satellite 23,759 bytes. The build still reports a deferred MapView chunk of 1,077.92 kB (293.27 kB gzip); it is not startup-critical and was not split speculatively.
- Linux menu/deployment was refreshed with `npm run install:local`. The desktop entry is `~/.local/share/applications/aerovane.desktop`, opens `http://127.0.0.1:4173/`, and the user service is enabled and active.
- Browser limitation: Firefox cannot be verified in this environment because the installed Snap exits before launch due to missing sandbox capabilities. Brave and Playwright Chromium were verified. Physical-device GPU, Lighthouse, and sustained hardware telemetry profiling remain unmeasured.

## Optimization and online-first maps (2027-01-01)

Supersedes the earlier local-first map checkpoints.

- Maps: with internet both viewers stream OpenFreeMap streets/buildings, Esri imagery and Mapterhorn terrain; the local PMTiles maps are the fallback without internet. Map tiles reveal the viewed area to those services.
- Maps: fixed the all-black world satellite atlas (rebuilt at 2 km/pixel, zoom 0-6), terrain hidden under downloaded areas, houses vanishing past zoom 14, and the service worker failing the connection probe.
- Maps: world tiles are no longer laid out again at each zoom level (about a third less zoom time); Fit path ignores the installed-detail limit; the Live Viewer gained a fit button for launch point and drone.
- Log Analyzer startup: Plotly loads on demand and the map runtime is minified (5.6 MB to 1.4 MB loaded, script time 970 ms to 130 ms at 4x CPU throttle).
- Fixes: GPS paths with gaps, script injection through message names in crafted logs, offline `/logs/` without styles, frozen live map readout, `BAT.Volt` removing `BAT.VoltR`.
