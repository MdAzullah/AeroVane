# AeroVane optimization progress

## Current checkpoint

Phase 3 complete; Phase 4 is next. The workspace is buildable and the startup and telemetry-update optimisations are verified.

## Completed

- Phase 0: audited the workspace architecture, existing audit history, package scripts, and production dependency security state.
- Phase 0 baseline: typecheck, lint, production build, 682 Live Viewer unit tests, 17 Saved Viewer tests, 24 script tests, and 20 Playwright tests pass.
- Phase 1: changed `apps/live-viewer/src/App.tsx` so `MapView` (including MapLibre and map CSS) is dynamically imported only when the Map tab is selected. The tab has a visible loading fallback.
- Phase 2: dynamically imported `ParametersView`; it is loaded only after the user selects the Parameters tab and retains a visible loading fallback.
- Phase 3: `TimeSeriesDataManager` now caches its sorted field list until telemetry discovers a new field. This removes an array allocation and sort from each worker update while retaining the existing 60 Hz update limit, worker decoding, ring buffers, and explicit interested-field filtering.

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

The restricted sandbox cannot open localhost listeners or reach the npm audit endpoint. The network-bound audit and integration tests were rerun successfully with approved external execution.

## Modified files

- `apps/live-viewer/src/App.tsx`
- `apps/live-viewer/src/services/timeseries-manager.ts`
- `apps/live-viewer/src/services/__tests__/timeseries-manager.test.ts`
- `OPTIMIZATION_PLAN.md`
- `OPTIMIZATION_PROGRESS.md`

## Known issues / pending decisions

- Vite still warns that the deferred MapView chunk exceeds 500 kB. It is no longer startup-critical; split it further only after bundle analysis shows a useful internal boundary.
- No Lighthouse, throttled-network, physical-device, or representative telemetry-load measurements exist yet.
- The existing `docs/WORKSPACE_AUDIT.md` notes a MapLibre upgrade as a separate compatibility task.

## Exact next step

Test responsive and keyboard/touch behaviour at 320–3840px, starting with the new lazy-loaded Map and Parameters tabs. Record browser/device evidence before changing layout or interaction code; verify with the Live Viewer build, unit tests, and E2E suite.
