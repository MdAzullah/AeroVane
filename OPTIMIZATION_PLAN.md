# AeroVane optimization plan

## Offline Satellite work (completed 2026-12-24)

- Reuse the existing regional manifest/atomic install path for a local Sentinel-2 image package.
- Keep imagery resolution truthful: a clipped 10 m source image with recorded provenance, no fabricated high-zoom tiles.
- Verify the deployed production Log Analyzer with external traffic blocked before declaring Satellite offline-capable.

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
| 12 | complete | Remove the accidental remote default dialect, persist safe WebSocket recovery, and cache installed local-map resources | Offline startup and refresh recovery |
| 13 | complete | Restore Terrain as the third persisted map style in both viewers, reusing the shared MapLibre/PMTiles elevation stack | Complete three-style map selector without another map library |
| 14 | in progress | Add consent-gated local usage history, persistent automatic acquisition queue, storage-aware cleanup, Smart Offline Maps settings, Linux launcher actions, global Satellite/Terrain atlases, and scheduled updates | Improve detailed coverage without replacing MapLibre/PMTiles |

## Global offline atlases (2026-12-26)

- Satellite baseline: NASA Blue Marble Next Generation January 2004 global true-colour composite, 8 km/pixel source, packed locally as `maps/satellite/world-blue-marble.pmtiles`, zoom 0–4.
- Terrain baseline: NOAA/NCEI ETOPO 2022 surface elevation, 60 arc-second source, encoded locally as Terrarium raster PMTiles in `maps/terrain/world-etopo2022.pmtiles`, zoom 0–5.
- The global atlases are overview data only. Regional Sentinel-2 and Mapterhorn packages remain the detailed sources and are never silently substituted by another map type.

## Risks and guardrails

- Telemetry and command paths are safety-critical: optimise UI scheduling and bundle loading, never message handling semantics.
- Keep browser-only heavyweight code behind real interaction boundaries; add no dependency for code splitting.
- Verify every phase with focused checks plus the affected build/test suite.

## Release checklist

- [x] Production package builds into `dist/`.
- [x] Typecheck, lint, unit, script, browser, and production dependency-audit checks pass.
- [x] The local server remains loopback-only and the portal opens the Live Viewer at `/live/`.
- [x] Optimisation history and known measurement limits are recorded in `OPTIMIZATION_PROGRESS.md`.
- [x] Final production audit completed; active service serves release `287eec9a05e7e244`, full unit/script/offline/Chromium regression suites pass, and the Linux launcher is refreshed.
- [ ] Before an external release, collect the remaining Lighthouse, Firefox/device, realistic sustained telemetry-load, CPU, and memory measurements.
# Offline map data continuation (2026-12-24)

- Complete: verified existing world overview; installed and browser-verified one representative detailed vector + terrain region (`sample-flight-region-2075da`) with external requests blocked.
- Complete: regional installer now removes new partial archives when an uncommitted multi-style install fails.
- Pending: implement a licensed local satellite imagery package/import pipeline and extend the manifest/style resolver to select it. Do not advertise Satellite as offline-capable until a real package is installed and browser-verified.
