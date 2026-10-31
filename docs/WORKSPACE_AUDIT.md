# Workspace audit (2026-10-30)

Branch `cleanup/workspace-audit`. Every item was approved ("yes to all") on
2026-10-30. Status is updated as work lands; the final recheck is at the end.

## Baseline (before any change)

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| live-viewer unit tests | 654 / 654 |
| saved-viewer tests | 17 / 17 |
| Python tests (6 folders) | 104 / 104 |
| Playwright e2e | 16 / 16 |
| `npm run build` | pass (warnings: 2 chunks > 500 kB, map-runtime.js 1.6 MB) |
| registry validation | valid, 5 sources admitted |
| `npm audit` (live-viewer) | **2 critical** (seroval via solid-js) |
| lint | not configured |

## Decisions

| # | Decision |
|---|---|
| A1 | Keep the registry approvals for ALFA, PX4 Flight Review, PinPoint |
| A2 | Use PX4 logs as CC-BY PX4; credit PX4 in the app; ask PX4 for written confirmation |
| A3 | Release gate unchanged, plus a minimum of 10 test events per fault class |
| A4 | Fix `BATTERY_VOLTAGE_RAPID_DROP` (precision 0.15, 30 false alerts/h) |
| A5 | Turn off the two old ML detectors (real-anomaly: 10.8% false warnings; basic-sensor: simulator-only) |
| Q1–Q2 | Delete only verified-unused files, via `git rm`; untracked files only by name with approval |
| Q3 | Clear bug fixes now; pilot-visible changes only as approved (A4, A5) |
| Q4 | One commit per topic on this branch; full checks before each commit |
| Q6–Q10 | Harden the bridge; fix high bugs first with failing tests; update seroval; remove the unused 37 MB binary; add ESLint |

## Work items

| # | Item | Severity | Status |
|---|---|---|---|
| B1 | Bridge accepts WebSocket connections from any web page, can bind 0.0.0.0, unbounded frame length (`scripts/mavlink-bridge.mjs`) | high | ✅ |
| B2 | Worker runs commands concurrently: connect → disconnect can end "connected" (`workers/mavlink-worker.ts`) | high | ✅ |
| B3 | Overlapping serial writes: the second throws "locked" and is lost (`services/webserial-byte-source.ts`) | high | ✅ |
| B4 | Any component's HEARTBEAT changes armed state and the command target | high | ✅ |
| B5 | MAVLink v2 signed packets: signature not consumed (frame parser, tlog reader) | medium | ✅ |
| B6 | One corrupt byte truncates the rest of a tlog | medium | ✅ |
| B7 | Frame parser does not resync after a false STX / CRC failure | medium | ✅ |
| B8 | WebSocket connect never rejects for an unreachable URL | medium | ✅ |
| B9 | Writes while the WebSocket reconnects are unhandled rejections | medium | ✅ |
| B10 | `bridge.init()` hangs forever on a worker or dialect error | medium | ✅ |
| B11 | Single-port auto-baud probe cannot be cancelled | medium | ✅ |
| B12 | Bridge crashes on a UDP send error; ignores fragmented WebSocket frames | medium | ✅ |
| B13 | DataFlash type `g` (float16) missing; `a`/`A` arrays return one element | low | ✅ `g` fixed; `a`/`A` arrays left as is (changing their shape could break plots) |
| B14 | A repeated FMT discards records already collected | low | ✅ |
| B15 | Parameter-set result cleared early by an older timer | low | ✅ |
| S1 | seroval / solid-js critical advisory | high | ✅ |
| C1 | Remove verified-unused files (TabBar.tsx, start-aerovane.sh, export_portable_mlp.py, 3 acquisition scripts, caches) | – | ✅ caches were never tracked |
| C2 | Remove unused 37 MB `bridge/mavlink-server` (stays in git history) | – | ✅ |
| C3 | Remove `mavlink-frame-detector.ts` (only its own test uses it) | – | ✅ |
| R1 | A4: battery rapid-drop rule | – | ✅ 2 s smoothing, load-sag check, 0 V skipped; 596 flights: alerts 227 → 45, labelled-normal false alerts 58 → 0 |
| R2 | A5: retire old ML detectors and their now-orphaned code | – | ✅ |
| R3 | A3: minimum events per fault class in `release.py` | – | ✅ |
| R4 | A2: PX4 credit in the app | – | ✅ in `ATTRIBUTION.md` (also ALFA, PinPoint); confirmation email drafted for the owner to send |
| L1 | ESLint with bug-focused rules | – | ✅ `npm run lint`; 4 real bugs fixed |
| S2 | New dev-tool advisories (vite, vitest, happy-dom, …) | high | ✅ 12 → 4 low (deepmerge, no fix released) |
| S3 | maplibre-gl ≤ 6.4.0 attribution XSS (GHSA-jrc7-96c5-q579) | critical | ✅ mitigated: online attribution cleaned via `aerovane-safe://`; upgrade to 6.4.1+ still open |

## Not changed (needs a separate decision)

- `.claude/`, `.codex/`, `graphify-out/` are untracked tool files: neither committed nor ignored.
- Large chunks (index 550 kB, mavlink worker 738 kB): performance work, not a bug.
- Rewriting git history to drop the 37 MB binary.

## Final recheck (2026-10-31)

All items done. On `cleanup/workspace-audit` before merging into `main`:
typecheck and lint clean; 668 unit tests, 17 saved-viewer, 21 script tests;
all Python test folders (acquisition 48, governance 7, ingestion 15,
pipeline 15, schemas 6); production build; e2e 20/20 with
`AEROVANE_E2E_ONLINE=1`. `npm audit`: live viewer 4 low (deepmerge in the PWA
build plugin); repo root 1 critical (maplibre-gl, mitigated as S3).

## Follow-ups (not done here)

- Upgrade MapLibre to 6.4.1+ (ESM-only, separate worker file: the saved
  viewer's single-file map bundle must change), then drop `aerovane-safe://`.
- Re-run the v2 ML pipeline: the B4 heartbeat fix changes ArduPilot features
  slightly (no model ships, so the app is not affected).
- The battery rule's recall on real battery faults is unmeasured: the corpus
  has no labelled battery faults (synthetic tests cover detection).
- PX4 logs can interleave an empty second battery (0 V, -1 A); the live
  normalizer does not pick one battery instance.
- Startup GitHub dialect fetch, online Dark map contrast, untracked `ml/.build/`
  and the test region in `maps/`: separate decisions.
