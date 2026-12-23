# AeroVane optimization plan

## Architecture

- `apps/live-viewer`: SolidJS/Vite PWA for live MAVLink telemetry. A worker performs protocol decoding and high-frequency processing; the UI renders telemetry, plots, parameters, and maps.
- `apps/saved-log-viewer`: static log-analysis viewer with shared analysis and map code.
- `scripts`: local server, MAVLink bridge, map tooling, and build orchestration.
- `apps/shared`: map and design-token code shared by both viewers.
- `ml`: offline data ingestion, feature extraction, training, and governance tools.

The existing workspace audit at `docs/WORKSPACE_AUDIT.md` records previously remediated bridge, telemetry, parser, dependency, and lint issues. Its remaining MapLibre upgrade should remain a separately verified compatibility task.

## Measured baseline (2026-12-24)

| Check | Result |
| --- | --- |
| Live Viewer typecheck/lint | pass |
| Live Viewer unit tests | 69 files, 682 tests pass |
| Saved viewer tests | 17 pass |
| Script tests | 24 pass |
| Playwright E2E | 20 pass |
| Production dependency audit | 0 vulnerabilities |
| Live Viewer initial JS | 1,539.34 kB / 433.84 kB gzip before Phase 1 |
| Live Viewer map code | bundled in the initial application chunk before Phase 1 |

No Lighthouse or device CPU/memory profile has been captured yet; do not infer those scores from bundle size.

## Roadmap

| Phase | Priority | Work | Expected impact |
| --- | --- | --- | --- |
| 0 | complete | Establish architecture, baseline, and repeatable checks | Safe, measurable work |
| 1 | complete | Defer MapLibre/map UI until its tab is opened | Smaller initial download and parse cost |
| 2 | high | Inspect bundle composition and defer other non-startup features only where profiling supports it | Faster startup |
| 3 | high | Profile telemetry update cadence, worker/UI boundary, and subscriptions under realistic message rates | Less UI work without losing data |
| 4 | high | Responsive and accessibility checks at 320–3840px, including keyboard/touch paths | Cross-device reliability |
| 5 | medium | Audit runtime caching, request cancellation, and asset loading with network throttling | Resilient loading |
| 6 | medium | Load-test maps, trails, plots, and log analysis; preserve bounded buffers and batching | Smooth high-volume data |
| 7 | medium | Profile bridge/server and ML paths only with representative workloads | Backend efficiency |
| 8 | high | Full production/development dependency audit and MapLibre upgrade decision | Security and stability |
| 9 | medium | Lighthouse, device/browser matrix, and memory/CPU measurements | Release evidence |
| 10 | high | Final build, documentation, and release checklist | Production handoff |

## Risks and guardrails

- Telemetry and command paths are safety-critical: optimise UI scheduling and bundle loading, never message handling semantics.
- Keep browser-only heavyweight code behind real interaction boundaries; add no dependency for code splitting.
- Verify every phase with focused checks plus the affected build/test suite.
