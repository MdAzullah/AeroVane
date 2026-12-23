# AeroVane optimization progress

## Current checkpoint

Phase 10 complete. The workspace is buildable, cross-viewport tested, audited, and has a documented production handoff.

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

## Measured improvement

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
- Full current verification: `npm run build` passes; `npm test` passes (17 saved-viewer, 24 script, and 683 Live Viewer tests); `npm --prefix apps/live-viewer run e2e` passes (25 Chromium tests).
- Security: `npm audit --package-lock-only` and `npm --prefix apps/live-viewer audit --package-lock-only` both report 0 vulnerabilities.

The restricted sandbox cannot open localhost listeners or reach the npm audit endpoint. The network-bound audit and integration tests were rerun successfully with approved external execution.

## Modified files

- `apps/live-viewer/src/App.tsx`
- `apps/live-viewer/src/services/timeseries-manager.ts`
- `apps/live-viewer/src/services/__tests__/timeseries-manager.test.ts`
- `apps/live-viewer/e2e/responsive.spec.ts`
- `apps/saved-log-viewer/map-runtime.js`
- `apps/portal/index.html`
- `README.md`
- `package-lock.json`
- `OPTIMIZATION_PLAN.md`
- `OPTIMIZATION_PROGRESS.md`

## Known issues / pending decisions

- Vite still warns that the deferred MapView chunk is 1,077.30 kB (293.06 kB gzip). It is no longer startup-critical; split it further only after bundle analysis shows a useful internal boundary.
- Lighthouse, throttled-network, physical-device, sustained live-telemetry, and ML workload benchmarks have not been captured. No Lighthouse score, INP, LCP, CLS, CPU, or memory result is claimed.
- The responsive suite uses Chromium only; Safari/Firefox and real touch hardware remain release validation work.

## Exact next step

For an external release, collect Lighthouse, multi-browser/device, realistic telemetry-load, CPU, and memory measurements before claiming the corresponding performance targets. The verified local package can be launched with `npm start`, then opened from the home portal or directly at `/live/`.
