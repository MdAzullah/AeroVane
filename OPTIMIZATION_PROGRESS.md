# AeroVane optimization progress

## Current checkpoint

Phase 1 complete; Phase 2 is next. The workspace is buildable and the initial bundle optimisation is verified.

## Completed

- Phase 0: audited the workspace architecture, existing audit history, package scripts, and production dependency security state.
- Phase 0 baseline: typecheck, lint, production build, 682 Live Viewer unit tests, 17 Saved Viewer tests, 24 script tests, and 20 Playwright tests pass.
- Phase 1: changed `apps/live-viewer/src/App.tsx` so `MapView` (including MapLibre and map CSS) is dynamically imported only when the Map tab is selected. The tab has a visible loading fallback.

## Measured improvement

| Asset | Before | After |
| --- | ---: | ---: |
| Initial JavaScript | 1,539.34 kB | 461.34 kB |
| Initial JavaScript (gzip) | 433.84 kB | 140.85 kB |
| Deferred map JavaScript | included initially | 1,073.43 kB (291.91 kB gzip) |
| Initial CSS | 112.70 kB | 42.78 kB |

The total application download is intentionally similar after opening the Map tab; the gain is initial load and parse work for users who do not open it.

## Verification

- `npm --prefix apps/live-viewer run verify` — pass before the change.
- `npm --prefix apps/live-viewer run build` — pass after the change; confirms split chunks.
- `npm audit --omit=dev --package-lock-only` — 0 vulnerabilities.
- `npm test` — pass: 17 saved-viewer tests, 24 script tests, 682 Live Viewer tests.
- `npm --prefix apps/live-viewer run e2e` — 20 Playwright tests pass.

The restricted sandbox cannot open localhost listeners or reach the npm audit endpoint. The network-bound audit and integration tests were rerun successfully with approved external execution.

## Modified files

- `apps/live-viewer/src/App.tsx`
- `OPTIMIZATION_PLAN.md`
- `OPTIMIZATION_PROGRESS.md`

## Known issues / pending decisions

- Vite still warns that the deferred MapView chunk exceeds 500 kB. It is no longer startup-critical; split it further only after bundle analysis shows a useful internal boundary.
- No Lighthouse, throttled-network, physical-device, or representative telemetry-load measurements exist yet.
- The existing `docs/WORKSPACE_AUDIT.md` notes a MapLibre upgrade as a separate compatibility task.

## Exact next step

Run bundle visualisation or inspect Vite metafile output, then select one non-startup dependency path to defer only if it improves the initial route without delaying a primary live-telemetry action. Verify with the Live Viewer build, unit tests, and E2E suite; update this file immediately after the task.
