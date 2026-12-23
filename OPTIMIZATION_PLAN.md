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
| 2 | complete | Deferred the Parameters tab after confirming it is not on the initial telemetry route | Faster startup |
| 3 | complete | Profiled the worker/UI update path and cached the unchanged field catalogue | Less UI work without losing data |
| 4 | complete | Added Chromium viewport regression coverage at 320, 390, 768, 1440, and 3840px | Cross-device reliability |
| 5 | complete | Verified PWA precache/runtime map cache policy and offline-map browser coverage | Resilient loading |
| 6 | complete | Verified worker batching, 60 Hz UI-update cap, bounded log sampling, and map-path tests | Smooth high-volume data |
| 7 | complete | Verified bridge and local-server network/error-path tests | Backend reliability |
| 8 | complete | Audited both lockfiles, updated MapLibre to 5.24.2, and scanned tracked sources for common secret patterns | Security and stability |
| 9 | complete | Ran Chromium cross-viewport suite and production build benchmark | Release evidence |
| 10 | complete | Final build, documentation, release checklist, and verified home-portal Live Viewer launch | Production handoff |

## Risks and guardrails

- Telemetry and command paths are safety-critical: optimise UI scheduling and bundle loading, never message handling semantics.
- Keep browser-only heavyweight code behind real interaction boundaries; add no dependency for code splitting.
- Verify every phase with focused checks plus the affected build/test suite.

## Release checklist

- [x] Production package builds into `dist/`.
- [x] Typecheck, lint, unit, script, browser, and production dependency-audit checks pass.
- [x] The local server remains loopback-only and the portal opens the Live Viewer at `/live/`.
- [x] Optimisation history and known measurement limits are recorded in `OPTIMIZATION_PROGRESS.md`.
- [ ] Before an external release, collect the remaining Lighthouse, multi-browser/device, realistic telemetry-load, CPU, and memory measurements.
