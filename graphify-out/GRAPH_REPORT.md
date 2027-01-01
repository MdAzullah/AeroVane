# Graph Report - AeroVane  (2027-01-01)

## Corpus Check
- 662 files · ~294,455 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 20 file(s) not represented in the graph (top: .xml 9, (none) 6, .css 3)

## Summary
- 3174 nodes · 8073 edges · 161 communities (139 shown, 22 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 401 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `2ce2bad7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- default-detectors.ts
- numpy
- window-features.ts
- use-parameters.ts
- vitest
- aircraft.js
- store/index.ts
- pmtiles-extract.mjs
- build_cumulative_manifests.py
- unit-display.ts
- MavlinkWorkerBridge
- regions.mjs
- .runCommand
- SpoofByteSource
- extract-windows.ts
- build_dataset.py
- detectors/index.ts
- FtpClient
- parameter-types.ts
- numpy
- SerialSessionController
- aerovane-map.ts
- useLogLibrary
- analysis/index.ts
- serial-session-controller.test.ts
- AeroVane Local User Guide
- models/index.ts
- InstallPrompt.tsx
- build_cumulative_manifests.py
- map-gl.js
- serial-session-controller.ts
- FrameResult
- worker-bridge.ts
- TelemetryView.tsx
- Toolbar.tsx
- MapView
- mavlink-bridge.mjs
- AeroVane optimization progress
- overrides
- FtdiSerialPort
- ParameterManager
- mavlink-bridge.test.mjs
- normalize_datasets
- services/index.ts
- 🛸 AeroVane
- AeroVane optimization plan
- Phase 2: One parser path, one feature definition
- logfile
- MavlinkTelemetryNormalizer
- TelemetrySample
- ParameterDetail.tsx
- with
- status-text-log.ts
- fault-presentation.ts
- xml-parser.ts
- store/index.ts
- worker-controller-serial.test.ts
- main.js
- webusb.d.ts
- satellite.mjs
- ParameterArrayDetail.tsx
- scripts
- param-metadata-service.test.ts
- build-dist.mjs
- json
- ParametersView.tsx
- hashlib
- Third-Party Attributions & Open Source Notices
- navbar.js
- debug-console.ts
- mavlink-bridge.test.mjs
- maps.spec.ts
- validate_canonical.py
- xml-parser.ts
- ML data governance policy
- MavlinkFrameParser
- AeroVane machine-learning workspace
- unittest
- 📡 AeroVane Live Viewer
- devDependencies
- build_inventory.py
- inspect_archive.py
- SpoofByteSource
- serve-aerovane.mjs
- compilerOptions
- ParserState
- build_batch_labels.py
- select_candidates.py
- SerialProbeService
- autopilot-version-format.ts
- Contributor Covenant Code of Conduct
- ai-ui.js
- argparse
- serve-aerovane.py
- attachRegionPicker
- MavlinkCrc
- scripts
- package.json
- Quick Start
- worker-controller.ts
- unittest
- MockSerial
- Contributing to AeroVane
- Model evaluation
- PlotChart.tsx
- bug_report.md
- Public UAV fault-data source review
- UAV-SEAD cumulative corpus report
- UAV-SEAD label-fitness and leakage review
- eslint
- UAV-SEAD Phase C precheck
- feature_request.md
- UAV-SEAD pilot report
- Experiment 2: nonlinear fresh-cohort evaluation
- 📊 AeroVane Saved Log Analyzer
- smart-offline.mjs
- UAV-SEAD Batch 003 acquisition report
- download_authorized_batch.py
- MavDeckPage
- AeroVane anomaly-model datasets
- BASiC simulated sensor classifier 1
- Professional candidate 1 development report
- Reviewed-v1 logistic experiment
- analysis-worker.js
- PULL_REQUEST_TEMPLATE.md
- UAV-SEAD Batch 001 acquisition report
- UAV-SEAD Batch 002 acquisition report
- vite-env.d.ts
- Controlled-experiment corpus admission
- AGENTS.md
- CLAUDE.md
- BASIC_SOURCE_REVIEW.md
- acquisition/README.md
- UAV_SEAD_REVIEWED_V1_ADMISSION.md
- live-viewer/package.json
- UAVFD_PROPULSION_1_REPORT.md
- ingestion/README.md
- PlotPanel.tsx
- SignalSelector
- MapView.tsx
- install-local-service.sh
- .connectWebUsbAtBaud
- AeroVane design language
- v2 per-family fault models: results (2026-10-30)
- repository
- parseTlogBytes
- Workspace audit (2026-10-30)
- v2 dataset EDA (Phase 3)
- Maps: online, offline, no API keys
- root-service-worker.js
- solid-js-augment.d.ts
- fault-model-detector.ts
- TimeSeriesDataManager
- GridLayout
- ConnectionManager
- MavlinkMetadataRegistry
- use-parameters.test.ts
- update-local-maps.sh

## God Nodes (most connected - your core abstractions)
1. `vitest` - 71 edges
2. `SerialSessionController` - 68 edges
3. `MavlinkMetadataRegistry` - 65 edges
4. `MavlinkWorkerBridge` - 65 edges
5. `solid-js` - 52 edges
6. `FtpClient` - 49 edges
7. `TelemetrySample` - 46 edges
8. `MapView()` - 45 edges
9. `MavlinkMessage` - 43 edges
10. `AppState` - 41 edges

## Surprising Connections (you probably didn't know these)
- `Offline map data checkpoint` --references--> `ParametersView()`  [INFERRED]
  OPTIMIZATION_PROGRESS.md → apps/live-viewer/src/components/ParametersView.tsx
- `Canonical schema rules` --references--> `TelemetrySample`  [INFERRED]
  ml/schemas/README.md → apps/live-viewer/src/analysis/types.ts
- `Completed` --references--> `MapView()`  [INFERRED]
  OPTIMIZATION_PROGRESS.md → apps/live-viewer/src/components/MapView.tsx
- `Completed` --references--> `ParametersView()`  [INFERRED]
  OPTIMIZATION_PROGRESS.md → apps/live-viewer/src/components/ParametersView.tsx
- `Naming (TypeScript)` --references--> `RingBuffer`  [INFERRED]
  CONTRIBUTING.md → apps/live-viewer/src/core/ring-buffer.ts

## Import Cycles
- None detected.

## Communities (161 total, 22 thin omitted)

### Community 0 - "default-detectors.ts"
Cohesion: 0.13
Nodes (7): BatteryFaultDetector, CommunicationFaultDetector, GpsFaultDetector, engine(), fault(), run(), sample()

### Community 1 - "numpy"
Cohesion: 0.14
Nodes (12): classifier_inputs(), main(), normal_inputs(), apply_isotonic(), average_path_length(), boosted_probabilities(), export_hist_gradient_boosting(), export_isolation_forest() (+4 more)

### Community 2 - "window-features.ts"
Cohesion: 0.12
Nodes (27): ACTUATOR_SIGNALS, channelStdMax(), computeFeatures(), EKF_RATIO_SIGNALS, FEATURE_NAMES, FeatureWindow, GRID_MS, GridPoint (+19 more)

### Community 3 - "use-parameters.ts"
Cohesion: 0.15
Nodes (20): downloadMetadataFromDevice(), ensureBridge(), groupedParams, [lastSetResult, setLastSetResult], loadMetadataFromFile(), loadMetadataFromUrl(), [metadata, setMetadata], [metadataLoading, setMetadataLoading] (+12 more)

### Community 4 - "vitest"
Cohesion: 0.07
Nodes (39): BUNDLED_DIALECT_FILES, BUNDLED_DIALECT_ROOT, MAVLINK_CRC_LEN, MAVLINK_MAX_PAYLOAD_LEN, MAVLINK_V1_HEADER_LEN, MAVLINK_V1_STX, MAVLINK_V2_HEADER_LEN, MAVLINK_V2_STX (+31 more)

### Community 5 - "aircraft.js"
Cohesion: 0.07
Nodes (33): AIRCRAFT_TYPES, arm(), CARBON, createAircraft(), DESIGNS, discCache, drawAircraft(), drawLight() (+25 more)

### Community 6 - "store/index.ts"
Cohesion: 0.06
Nodes (56): AISafetyPanel(), DisplayStatus, emptyMessage(), exportAnalysisJson(), FaultCard(), formatLogOffset(), formatNumber(), formatTime() (+48 more)

### Community 7 - "pmtiles-extract.mjs"
Cohesion: 0.18
Nodes (14): buildDirectories(), decompress(), locateTiles(), lowerBound(), neededTileIds(), planRequests(), readDirectory(), tileRange() (+6 more)

### Community 8 - "build_cumulative_manifests.py"
Cohesion: 0.21
Nodes (3): RegistryValidationTests, main(), validate()

### Community 9 - "unit-display.ts"
Cohesion: 0.12
Nodes (27): toggleSetItem(), MessageMonitor(), formatValue(), toggleExpanded(), MessageMonitorProps, useRegistry(), SignalIdentity, convertDisplayArray() (+19 more)

### Community 11 - "regions.mjs"
Cohesion: 0.15
Nodes (35): main(), megabytes(), option(), extract(), inspect(), urlSource(), downloadRegion(), estimateRegion() (+27 more)

### Community 12 - ".runCommand"
Cohesion: 0.11
Nodes (6): DataActivityCallbacks, DataActivityMonitor, clearMainThreadTelemetryState(), DataSource, ThroughputMonitor, WorkerController

### Community 13 - "SpoofByteSource"
Cohesion: 0.17
Nodes (9): clamp(), eulerToQuaternion(), SpoofByteSource, isSpoofScenarioId(), SIMULATION_ENVIRONMENTS, SIMULATION_FLIGHT_PROFILES, SimulationEnvironmentId, SimulationFlightProfileId (+1 more)

### Community 14 - "extract-windows.ts"
Cohesion: 0.10
Nodes (24): createDefaultFaultDetectors(), FaultDetectionEngine, FrameMetadata, VehicleIdentity, analyzeDataFlashRecords(), analyzeDataFlashRecordsWithProgress(), BUILD_MAV_TYPES, DataFlashRecord (+16 more)

### Community 15 - "build_dataset.py"
Cohesion: 0.18
Nodes (7): alfa_label(), fingerprint(), label_window(), main(), range_label(), AlfaLabelTests, RangeLabelTests

### Community 16 - "detectors/index.ts"
Cohesion: 0.10
Nodes (40): ClearedFaultFinding, FaultDetector, AltitudeLossFaultDetector, AttitudeFaultDetector, BatteryPoint, ConditionLatch, ConditionLatchResult, AltitudeLossDetectorConfig (+32 more)

### Community 17 - "FtpClient"
Cohesion: 0.05
Nodes (52): crc32(), TABLE, CleanupMode, FtpClient, FtpState, MissingBlock, PendingDownload, ReadMode (+44 more)

### Community 18 - "parameter-types.ts"
Cohesion: 0.24
Nodes (6): mockBridge, PendingSet, ParameterStateSnapshot, ParameterValue, ParamFetchStatus, ParamSetResult

### Community 19 - "numpy"
Cohesion: 0.07
Nodes (31): balance_table(), coverage_table(), duplicates(), flights_table(), leakage(), load(), main(), quality_lines() (+23 more)

### Community 20 - "SerialSessionController"
Cohesion: 0.12
Nodes (4): getGrantedPorts(), requestPort(), SerialSessionController, bindSessionState()

### Community 21 - "aerovane-map.ts"
Cohesion: 0.10
Nodes (32): BERLIN, WITH_BERLIN, WORLD_ATLASES, WORLD_ONLY, ATTRIBUTION, cleanMapJson(), emptyStyle(), escapeHtml() (+24 more)

### Community 22 - "useLogLibrary"
Cohesion: 0.11
Nodes (39): DeletingState, EditingState, useLogLibrary(), confirmClearAll(), confirmDelete(), confirmDeleteSelected(), handleExport(), handleLoad() (+31 more)

### Community 23 - "analysis/index.ts"
Cohesion: 0.11
Nodes (21): COMMUNICATION_WATCHDOG_SIGNAL, buildFaultRecord(), cloneFault(), DetectorErrorCallback, FaultEventCallback, isValidActiveFinding(), isValidKey(), sanitizeEvidence() (+13 more)

### Community 24 - "serial-session-controller.test.ts"
Cohesion: 0.11
Nodes (7): INITIAL_STATE, LogViewerService, LogViewerState, LogViewerStateCallback, SerialSessionControllerConfig, createController(), TlogRecord

### Community 25 - "AeroVane Local User Guide"
Cohesion: 0.14
Nodes (14): AeroVane Local User Guide, Analyze a saved flight log, Appearance, ArduPilot SITL and bridge, Developer verification, Live Viewer with the built-in simulator, Maps online and offline, One-time setup (Windows, macOS, and Linux) (+6 more)

### Community 26 - "models/index.ts"
Cohesion: 0.21
Nodes (15): PlotChartProps, restoreLayout(), DARK_TO_LIGHT, DEFAULT_TIME_WINDOW, PlotSignalConfig, PlotTab, ScalingMode, SIGNAL_COLORS (+7 more)

### Community 27 - "InstallPrompt.tsx"
Cohesion: 0.23
Nodes (9): InstallPrompt(), handleInstall(), BeforeInstallPromptEvent, clearDeferredPrompt(), getDeferredPrompt(), listeners, onPromptAvailable(), setUpdateSW() (+1 more)

### Community 28 - "build_cumulative_manifests.py"
Cohesion: 0.21
Nodes (7): _assert_same(), combine(), _load_cohort(), main(), _unique(), cohort(), CumulativeManifestTests

### Community 29 - "map-gl.js"
Cohesion: 0.10
Nodes (42): add_endpoint(), aiFaultMarkers, apply_map_style(), change_map_layer(), change_route_colour(), coord2dist(), draw_ai_fault_markers(), draw_flight_map() (+34 more)

### Community 30 - "serial-session-controller.ts"
Cohesion: 0.11
Nodes (26): BaudRate, AutoConnectStartConfig, StatusCallback, WebSerialConnectConfig, getSerialPortIdentity(), matchesSerialPortIdentity(), SerialPortInfoWithSerial, ProbeConfig (+18 more)

### Community 31 - "FrameResult"
Cohesion: 0.50
Nodes (4): FrameResult, CrcError, Emitted, UnknownMessage

### Community 32 - "worker-bridge.ts"
Cohesion: 0.14
Nodes (13): LogSessionChunk, LogSessionEnd, LogSessionStart, AvailableFieldsCallback, LoadCompleteCallback, LogChunkCallback, LogSessionEndCallback, LogSessionStartCallback (+5 more)

### Community 33 - "TelemetryView.tsx"
Cohesion: 0.11
Nodes (28): LogLibraryPane(), activeSubtabKeys, ChevronLeftIcon(), ChevronRightIcon(), createSignalConfig(), layoutV1Keys, layoutV2Keys, LEGACY_BRANDS (+20 more)

### Community 34 - "Toolbar.tsx"
Cohesion: 0.11
Nodes (20): serialSessionController, ModeToggle(), PauseIcon(), PlayIcon(), PlusIcon(), SegmentButton(), SettingsIcon(), SettingsModal (+12 more)

### Community 35 - "MapView"
Cohesion: 0.18
Nodes (25): cssVar(), distanceM(), MapView(), applyStyle(), boundsOf(), clearLogFlightPath(), endpointData(), ensureOverlays() (+17 more)

### Community 36 - "mavlink-bridge.mjs"
Cohesion: 0.18
Nodes (16): allowedOrigins, args, attachWebSocket(), crcAccumulate(), endpointArgs, heartbeat(), isAllowedOrigin(), outputs (+8 more)

### Community 37 - "AeroVane optimization progress"
Cohesion: 0.13
Nodes (14): AeroVane optimization progress, Current checkpoint, Exact next step, Final production-readiness audit (2026-12-24), Global atlas and scheduled-update checkpoint (2026-12-26), Known issues / pending decisions, Measured improvement, Modified files (+6 more)

### Community 38 - "overrides"
Cohesion: 0.67
Nodes (3): overrides, seroval, seroval-plugins

### Community 39 - "FtdiSerialPort"
Cohesion: 0.15
Nodes (7): computeBaudDivisor(), FTDI_VENDOR_ID, FtdiSerialPort, getGrantedFtdiPorts(), requestFtdiPort(), SUB_INTEGER_TABLE, ControlTransferCall

### Community 41 - "mavlink-bridge.test.mjs"
Cohesion: 0.14
Nodes (3): RFC-6455, server, BRIDGE

### Community 42 - "normalize_datasets"
Cohesion: 0.15
Nodes (11): FakeDataset, ULogAdapterTests, ULogParserIntegrationTests, _add_attitude(), Dataset, _finite(), _frame_metadata(), _infer_flight_phases() (+3 more)

### Community 43 - "services/index.ts"
Cohesion: 0.08
Nodes (59): BUTTON_STYLE, CloseIcon(), Divider(), FIELD_STYLE, HelpIcon(), MUTED_STYLE, SectionLabel(), SettingsModal() (+51 more)

### Community 44 - "🛸 AeroVane"
Cohesion: 0.12
Nodes (17): 🧠 About the AI safety features, 🛸 AeroVane, 🏗️ Architecture, 👤 Author, 🧭 Common workflows, 🛠️ Development, ✨ Features, Install, build, run (+9 more)

### Community 45 - "AeroVane optimization plan"
Cohesion: 0.20
Nodes (9): AeroVane optimization plan, Architecture, Global offline atlases (2026-12-26), Measured baseline (2026-12-24), Offline map data continuation (2026-12-24), Offline Satellite work (completed 2026-12-24), Release checklist, Risks and guardrails (+1 more)

### Community 46 - "Phase 2: One parser path, one feature definition"
Cohesion: 0.07
Nodes (27): Algorithm 1: Isolation Forest (normal-behaviour model), Algorithm 2: Gradient-boosted trees (fault classifier), Bugs found on the way (and why they matter), Calibration: making "80%" mean 80%, Detection is not identification, Explanations, Feature design: relative, not absolute, How AeroVane's flight-fault AI works: a learning guide (+19 more)

### Community 47 - "logfile"
Cohesion: 0.08
Nodes (8): buf2str(), gps_coord_distance(), logfile, msgformat, msgt_with_instances, readfunc, textlogfile, typelen

### Community 48 - "MavlinkTelemetryNormalizer"
Cohesion: 0.14
Nodes (14): addNumber(), addScaled(), buildAvailability(), decodeFirmwareVersion(), EXPECTED_SIGNALS, MavlinkTelemetryNormalizer, numericField(), Units (+6 more)

### Community 49 - "TelemetrySample"
Cohesion: 0.17
Nodes (5): DetectorFinding, angularError(), DEFAULT_SAMPLE, TelemetrySample, Canonical schema rules

### Community 50 - "ParameterDetail.tsx"
Cohesion: 0.19
Nodes (15): BooleanControl(), DiscreteControl(), EditControl(), EditControlProps, formatDisplayValue(), isDiscreteLike(), ParameterDetail(), ParameterDetailProps (+7 more)

### Community 51 - "with"
Cohesion: 0.08
Nodes (28): run, defaults, needs, runs-on, steps, jobs, e2e, verify (+20 more)

### Community 52 - "status-text-log.ts"
Cohesion: 0.22
Nodes (12): SEVERITY_COLORS, SEVERITY_LABELS, StatusTextLog(), addStatusTextEntry(), clearEmitter, clearStatusTextEntries(), entries, entryEmitter (+4 more)

### Community 53 - "fault-presentation.ts"
Cohesion: 0.17
Nodes (14): ActiveFaultFinding, FaultContext, FaultGuide, formatReading(), formatValue(), GUIDES, humanize(), PresentedFault (+6 more)

### Community 54 - "xml-parser.ts"
Cohesion: 0.17
Nodes (16): EnumDef, EnumEntryDef, FieldDef, generateJson(), getArrayLength(), getBaseType(), mergeDialects(), MessageDef (+8 more)

### Community 55 - "store/index.ts"
Cohesion: 0.10
Nodes (32): App(), AppContent(), handleSelectTab(), AppContentProps, MapView, ParametersView, HelpOverlay(), DetailDivider() (+24 more)

### Community 56 - "worker-controller-serial.test.ts"
Cohesion: 0.10
Nodes (3): commonJson, connectSerial(), initController()

### Community 57 - "main.js"
Cohesion: 0.14
Nodes (19): apply_plot_theme(), cancel_log_analysis(), escape_app_html(), get_plot_theme(), handle_ondrop(), handle_onfilechange(), init_main_plot(), init_theme() (+11 more)

### Community 58 - "webusb.d.ts"
Cohesion: 0.08
Nodes (10): Navigator, USB, USBAlternateInterface, USBConfiguration, USBConnectionEvent, USBControlTransferParameters, USBDevice, USBEndpoint (+2 more)

### Community 59 - "satellite.mjs"
Cohesion: 0.35
Nodes (10): clipGeoTiff(), EARTH_SEARCH, estimateSentinelImage(), findSentinelScene(), importGeoTiffImage(), installSentinelImage(), lonLatToUtm(), nativeMaxZoom() (+2 more)

### Community 60 - "ParameterArrayDetail.tsx"
Cohesion: 0.36
Nodes (7): ElementSlider(), formatArrayValues(), ParameterArrayDetail(), ParameterArrayDetailProps, formatValue(), getArrayDisplayName(), ArrayParamGroup

### Community 61 - "scripts"
Cohesion: 0.07
Nodes (29): scripts, bridge, build, build:saved-ai, build:saved-map, dev, dev:bridge, dev:live (+21 more)

### Community 63 - "build-dist.mjs"
Cohesion: 0.23
Nodes (6): output, root, escapeRegExp(), fingerprintQueries(), hashOf(), reference()

### Community 64 - "json"
Cohesion: 0.09
Nodes (19): main(), digest(), load_metadata(), main(), acquire(), records(), BasicCorpusTests, main() (+11 more)

### Community 65 - "ParametersView.tsx"
Cohesion: 0.23
Nodes (6): ParameterGroup(), ParameterGroupProps, [expandedGroups, setExpandedGroups], ParametersView(), toggleGroup(), ParamGroup

### Community 66 - "hashlib"
Cohesion: 0.23
Nodes (10): download(), is_normal(), load_dbinfo(), main(), record(), select(), summary(), vehicle_group() (+2 more)

### Community 67 - "Third-Party Attributions & Open Source Notices"
Cohesion: 0.14
Nodes (14): 10. UAV-SEAD flight anomaly dataset, 11. PX4 Flight Review public logs, 12. ALFA (AirLab Failure and Anomaly) dataset, 13. PinPoint VTOL flight logs, 1. MavDeck, 2. SearchWing ArduPilot LogViewer, 3. Plotly.js, 4. MapLibre GL, PMTiles and map data (+6 more)

### Community 68 - "navbar.js"
Cohesion: 0.20
Nodes (18): activeTraces, add_trace_to_plot(), apply_signal_preset(), build_navbar(), change_trace_axis(), clear_all_traces(), create_entry(), downsample_signal() (+10 more)

### Community 69 - "debug-console.ts"
Cohesion: 0.11
Nodes (24): [consoleHeight, setConsoleHeight], DebugConsole(), [isExpanded, setIsExpanded], LEVEL_COLORS, LEVEL_LABELS, [levelFilter, setLevelFilter], [sourceFilter, setSourceFilter], ErrorCallback (+16 more)

### Community 70 - "mavlink-bridge.test.mjs"
Cohesion: 0.09
Nodes (15): root, fileSource(), MAPS_DIR, COPIES, expectedCopy(), HEADER, SOURCE, syncTheme() (+7 more)

### Community 71 - "maps.spec.ts"
Cohesion: 0.40
Nodes (5): goOffline(), isLocal(), MAPS_INSTALLED, NOT_MAP_TRAFFIC, ROOT

### Community 72 - "validate_canonical.py"
Cohesion: 0.10
Nodes (10): _message(), write_minimal_ulog(), main(), parse_ulog(), CanonicalValidationTests, _finite_number(), main(), _mapping() (+2 more)

### Community 73 - "xml-parser.ts"
Cohesion: 0.11
Nodes (4): MemoryDirectoryHandle, MemoryFile, MemoryFileHandle, MemoryWritable

### Community 74 - "ML data governance policy"
Cohesion: 0.11
Nodes (14): Data admission, ML data governance policy, Privacy and consent, Retention and deletion, Roles and approval, Security and incidents, ArduPilot DataFlash, Compatibility policy (+6 more)

### Community 75 - "MavlinkFrameParser"
Cohesion: 0.11
Nodes (7): MavlinkMessageDecoder, MavlinkFrameParser, MavlinkService, GenericMessageTracker, decodeResponses(), batchProcessPackets(), tlogSamples()

### Community 76 - "AeroVane machine-learning workspace"
Cohesion: 0.33
Nodes (6): AeroVane machine-learning workspace, Frozen taxonomies, Governance gate, Portable model contract, Running tests, Training preflight

### Community 77 - "unittest"
Cohesion: 0.29
Nodes (4): decide(), main(), DecideTest, entry()

### Community 78 - "📡 AeroVane Live Viewer"
Cohesion: 0.40
Nodes (5): 📡 AeroVane Live Viewer, Development, Features, License, Source map

### Community 79 - "devDependencies"
Cohesion: 0.11
Nodes (19): devDependencies, happy-dom@^21.0.4, @playwright/test@^1.58.2, tailwindcss@^4.2.1, @tailwindcss/vite@^4.2.1, @types/w3c-web-serial@^1.0.8, typescript@^5.9.3, vite@^7.3.7 (+11 more)

### Community 80 - "build_inventory.py"
Cohesion: 0.25
Nodes (5): build_inventory(), classify(), main(), sha256_file(), InventoryTests

### Community 81 - "inspect_archive.py"
Cohesion: 0.20
Nodes (8): inspect_archive(), main(), Member, _report(), _tar_members(), _unsafe_path(), _zip_members(), ArchiveInspectionTests

### Community 82 - "SpoofByteSource"
Cohesion: 0.06
Nodes (7): ByteCallback, IByteSource, ExternalByteSource, FakeWebSocket, WebSocketByteSource, WebSocketLifecycleEvent, WorkerSerialByteSource

### Community 83 - "serve-aerovane.mjs"
Cohesion: 0.21
Nodes (12): RFC-9110, directoryIndex, handleMapsApi(), jobs, mapsDir, mimeTypes, portIndex, readJson() (+4 more)

### Community 84 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, jsx, jsxImportSource, module, moduleResolution (+6 more)

### Community 85 - "ParserState"
Cohesion: 0.13
Nodes (15): ParserState, ReadingCompatFlags, ReadingComponentId, ReadingCrcHigh, ReadingCrcLow, ReadingIncompatFlags, ReadingLength, ReadingMessageIdHigh (+7 more)

### Community 86 - "build_batch_labels.py"
Cohesion: 0.21
Nodes (6): build(), canonical_bounds(), convert_annotation(), main(), source_key(), BatchLabelTests

### Community 87 - "select_candidates.py"
Cohesion: 0.22
Nodes (10): validate_private_mapping(), build_outputs(), candidates(), _file_metadata(), _locator(), main(), select(), _size() (+2 more)

### Community 89 - "autopilot-version-format.ts"
Cohesion: 0.29
Nodes (9): CUSTOM_VERSION_FIELDS, formatAutopilotVersionField(), formatCustomVersion(), formatSwVersion(), formatUid(), formatUid2(), readLeUint32(), SW_VERSION_FIELDS (+1 more)

### Community 90 - "Contributor Covenant Code of Conduct"
Cohesion: 0.15
Nodes (12): 1. Correction, 2. Warning, 3. Temporary Ban, 4. Permanent Ban, Attribution, Contributor Covenant Code of Conduct, Enforcement, Enforcement Guidelines (+4 more)

### Community 91 - "ai-ui.js"
Cohesion: 0.33
Nodes (9): draw_ai_fault_regions(), escape_ai_html(), format_ai_time(), format_ai_value(), render_ai_analysis_error(), render_dataflash_ai_analysis(), render_fault_event_rail(), run_dataflash_ai_analysis() (+1 more)

### Community 92 - "argparse"
Cohesion: 0.29
Nodes (5): assess(), _check(), main(), ReleaseGateTests, report()

### Community 94 - "attachRegionPicker"
Cohesion: 0.38
Nodes (12): OfflineRegion, attachRegionPicker(), beginDrawing(), close(), confirm(), regionList(), showPanel(), start() (+4 more)

### Community 95 - "MavlinkCrc"
Cohesion: 0.28
Nodes (5): calculateFrameCrc(), MavlinkCrc, buildHeartbeat(), signedHeartbeat(), calculateCrcExtra()

### Community 96 - "scripts"
Cohesion: 0.20
Nodes (10): scripts, build, dev, e2e, e2e:headed, lint, preview, test (+2 more)

### Community 97 - "package.json"
Cohesion: 0.11
Nodes (26): author, dependencies, @protomaps/basemaps@5.7.2, description, devDependencies, geotiff@^3.0.5, maplibre-gl@^5.24.0, pmtiles@^4.5.0 (+18 more)

### Community 98 - "Quick Start"
Cohesion: 0.25
Nodes (8): 1. Connecting with USB, 2. Launching with UDP (e.g. ArduPilot / SITL / PX4 Simulator), 3. Launching with Simulated / Fake Heartbeat Telemetry, 4. Who may connect, 5. Command-line Options, AeroVane MAVLink Bridges, Features, Quick Start

### Community 100 - "worker-controller.ts"
Cohesion: 0.11
Nodes (30): MessageStats, StatsCallback, encodeTlogRecord(), controller, appendPacketToLog(), flushLogChunk(), flushPendingLogChunk(), INITIAL_LOG_STATE (+22 more)

### Community 101 - "unittest"
Cohesion: 0.10
Nodes (8): assess(), main(), CorpusReadinessTests, load(), SplitValidationTests, _index(), main(), validate()

### Community 103 - "Contributing to AeroVane"
Cohesion: 0.17
Nodes (12): Branches, commits, and pull requests, Coding conventions, Contributing to AeroVane, Development setup, Licensing of contributions, Naming (TypeScript), Prerequisites, Pull request checklist (+4 more)

### Community 104 - "Model evaluation"
Cohesion: 0.25
Nodes (7): BASiC simulated sensor classifier 1, First controlled real-data experiment, Historical synthetic integration prototype, Model evaluation, Professional candidate 1, Prospective advisory release gate, Second controlled real-data experiment

### Community 105 - "PlotChart.tsx"
Cohesion: 0.20
Nodes (20): cursorTooltipPlugin(), setCursor(), formatValue(), getChartColors(), PlotChart(), applyZoomRange(), fitToLogRange(), getVisibleSignals() (+12 more)

### Community 106 - "bug_report.md"
Cohesion: 0.29
Nodes (6): Actual Behavior, Additional Context, Environment, Expected Behavior, Steps To Reproduce, Summary

### Community 107 - "Public UAV fault-data source review"
Cohesion: 0.29
Nodes (6): Accuracy target, Admitted for controlled acquisition, ALFA — DOI 10.1184/R1/12707963, BASiC — Zenodo 8199999, Public UAV fault-data source review, Quarantined or supplemental only

### Community 108 - "UAV-SEAD cumulative corpus report"
Cohesion: 0.29
Nodes (6): Cumulative feature evidence, Leakage and lineage checks, Readiness gate, Reproduction, Result, UAV-SEAD cumulative corpus report

### Community 109 - "UAV-SEAD label-fitness and leakage review"
Cohesion: 0.29
Nodes (6): Admission rules, Finding, Gate decision, Leakage controls, Pilot mapping, UAV-SEAD label-fitness and leakage review

### Community 110 - "eslint"
Cohesion: 0.40
Nodes (4): eslint@10.12.0, typescript-eslint@8.71.2, eslint, typescript-eslint

### Community 111 - "UAV-SEAD Phase C precheck"
Cohesion: 0.29
Nodes (6): Frozen source, License and attribution, Precheck result, Privacy plan, Provenance finding, UAV-SEAD Phase C precheck

### Community 112 - "feature_request.md"
Cohesion: 0.33
Nodes (5): Additional Context, Alternatives Considered, Problem, Proposed Solution, Summary

### Community 113 - "UAV-SEAD pilot report"
Cohesion: 0.33
Nodes (5): Artifacts, Gate decision, Outcome, Results, UAV-SEAD pilot report

### Community 114 - "Experiment 2: nonlinear fresh-cohort evaluation"
Cohesion: 0.33
Nodes (5): Controlled project integration, Experiment 2: nonlinear fresh-cohort evaluation, Limitations and release decision, Protocol and leakage repair, Results

### Community 115 - "📊 AeroVane Saved Log Analyzer"
Cohesion: 0.40
Nodes (5): 📊 AeroVane Saved Log Analyzer, Features, Files, License, Run and test

### Community 116 - "smart-offline.mjs"
Cohesion: 0.28
Nodes (18): readManifest(), checkSmartUpdates(), clamp(), configureSmartOffline(), covers(), DEFAULTS, evictIfNeeded(), getSmartState() (+10 more)

### Community 117 - "UAV-SEAD Batch 003 acquisition report"
Cohesion: 0.40
Nodes (4): Data-quality finding, Outcome, Preprocessing and safety boundary, UAV-SEAD Batch 003 acquisition report

### Community 118 - "download_authorized_batch.py"
Cohesion: 0.18
Nodes (4): PilotAuthorizationTests, main(), validate_authorization(), validate_proposal_binding()

### Community 119 - "MavDeckPage"
Cohesion: 0.18
Nodes (4): MavDeckPage, openLiveMap(), viewports, @playwright/test

### Community 120 - "AeroVane anomaly-model datasets"
Cohesion: 0.40
Nodes (4): AeroVane anomaly-model datasets, Historical synthetic integration dataset, Reviewed real-data corpus, UAV-FD real propulsion-fault corpus

### Community 121 - "BASiC simulated sensor classifier 1"
Cohesion: 0.40
Nodes (4): BASiC simulated sensor classifier 1, Decision and limitations, Protocol, Results

### Community 122 - "Professional candidate 1 development report"
Cohesion: 0.40
Nodes (4): Data needed for the requested capability, Professional candidate 1 development report, Training protocol, Validation result

### Community 123 - "Reviewed-v1 logistic experiment"
Cohesion: 0.40
Nodes (4): Decision and next research step, Protocol, Results, Reviewed-v1 logistic experiment

### Community 125 - "PULL_REQUEST_TEMPLATE.md"
Cohesion: 0.50
Nodes (3): Notes, Summary, Verification

### Community 126 - "UAV-SEAD Batch 001 acquisition report"
Cohesion: 0.50
Nodes (3): Outcome, Safety boundary, UAV-SEAD Batch 001 acquisition report

### Community 127 - "UAV-SEAD Batch 002 acquisition report"
Cohesion: 0.50
Nodes (3): Labels and preprocessing, Outcome, UAV-SEAD Batch 002 acquisition report

### Community 135 - "live-viewer/package.json"
Cohesion: 0.11
Nodes (21): author, bugs, url, dependencies, gridstack@^12.4.2, idb-keyval@^6.2.2, solid-js@1.9.17, uplot@^1.6.32 (+13 more)

### Community 139 - "PlotPanel.tsx"
Cohesion: 0.36
Nodes (7): GridLayoutProps, PlotPanelProps, FALLBACK_POPULAR_FIELDS, SignalSelectorProps, PlotInteractionController, PlotConfig, PersistedPlotV1

### Community 141 - "MapView.tsx"
Cohesion: 0.11
Nodes (22): CrosshairIcon(), DownloadIcon(), FitIcon(), LAYER_ORDER, LayerIcon(), LngLat, keepOverlays(), transformStyle() (+14 more)

### Community 143 - ".connectWebUsbAtBaud"
Cohesion: 0.15
Nodes (4): MavlinkDecodeVerifier, PortLike, SerialBytesCallback, WebSerialByteSource

### Community 144 - "AeroVane design language"
Cohesion: 0.40
Nodes (5): Adding UI, AeroVane design language, Responsive behaviour, The language, Where the tokens live

### Community 145 - "v2 per-family fault models: results (2026-10-30)"
Cohesion: 0.22
Nodes (8): Data, Measurement bug found and fixed after the first test run, Method in one paragraph, Rule-detector precision (all labelled flights; `rule_precision.py`), Test results (class-correct: an alert must name the right fault), v2 per-family fault models: results (2026-10-30), What was tried on validation, and why it changed, What would move the gate

### Community 146 - "repository"
Cohesion: 0.67
Nodes (3): repository, type, url

### Community 147 - "parseTlogBytes"
Cohesion: 0.80
Nodes (4): detectLittleEndian(), findNextRecord(), parsePacketLength(), parseTlogBytes()

### Community 148 - "Workspace audit (2026-10-30)"
Cohesion: 0.25
Nodes (7): Baseline (before any change), Decisions, Final recheck (2026-10-31), Follow-ups (not done here), Not changed (needs a separate decision), Work items, Workspace audit (2026-10-30)

### Community 149 - "v2 dataset EDA (Phase 3)"
Cohesion: 0.25
Nodes (7): Duplicate flights (identical first 20 windows), Feature coverage (share of windows where the feature is present), Flights, Label balance (windows), Leakage check (a group must live in exactly one split), v2 dataset EDA (Phase 3), Value ranges (all windows)

### Community 150 - "Maps: online, offline, no API keys"
Cohesion: 0.29
Nodes (7): Data sources and licences, Download the areas where you fly, Importing higher-resolution imagery, Keeping maps current, Maps: online, offline, no API keys, One-time setup, Smart Offline Maps

### Community 151 - "root-service-worker.js"
Cohesion: 0.40
Nodes (3): cacheFirst(), onlineMap(), PRECACHE_URLS

### Community 152 - "solid-js-augment.d.ts"
Cohesion: 0.50
Nodes (3): ExplicitProperties, JSX, solid-js

### Community 154 - "fault-model-detector.ts"
Cohesion: 0.09
Nodes (27): explain(), FAULT_NAMES, FAULT_TYPES, FaultModelDetector, FEATURE_LABELS, formatNumber(), Score, applyIsotonic() (+19 more)

### Community 155 - "TimeSeriesDataManager"
Cohesion: 0.10
Nodes (9): EventEmitter, createPlotInteractionController(), InteractionMode, Listener, PlotInteractionSnapshot, ZoomRange, RingBuffer, TimeSeriesDataManager (+1 more)

### Community 160 - "GridLayout"
Cohesion: 0.50
Nodes (4): GridLayout(), addPlotWidget(), applyColumns(), emitPositions()

### Community 161 - "ConnectionManager"
Cohesion: 0.15
Nodes (3): ConnectionManager, ConnectionConfig, ConnectionStatus

### Community 164 - "MavlinkMetadataRegistry"
Cohesion: 0.11
Nodes (10): MavlinkFrameBuilder, MavlinkFieldMetadata, MavlinkMetadataRegistry, SpoofParamResponder, createResponder(), buildHeartbeatPacket(), buildBatteryFaultPackets(), buildTestPackets() (+2 more)

### Community 165 - "use-parameters.test.ts"
Cohesion: 0.27
Nodes (6): ParamDef, ParamValueOption, RawParam, RawParamsFile, buildParamGroups(), deriveFallbackParamGroupName()

## Knowledge Gaps
- **21 isolated node(s):** `WaitingForStx`, `ReadingLength`, `ReadingIncompatFlags`, `ReadingCompatFlags`, `ReadingSequence` (+16 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 999 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **22 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `🛸 AeroVane` connect `🛸 AeroVane` to `ml/README.md`?**
  _High betweenness centrality (0.217) - this node is a cross-community bridge._
- **What connects `WaitingForStx`, `ReadingLength`, `ReadingIncompatFlags` to the rest of the system?**
  _21 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `default-detectors.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12554112554112554 - nodes in this community are weakly interconnected._
- **Why does `🛠️ Development` connect `🛸 AeroVane` to `build_batch_labels.py`?**
  _High betweenness centrality (0.216) - this node is a cross-community bridge._
- **Should `numpy` be split into smaller, more focused modules?**
  _Cohesion score 0.13709677419354838 - nodes in this community are weakly interconnected._
- **Why does `build()` connect `build_batch_labels.py` to `🛸 AeroVane`?**
  _High betweenness centrality (0.209) - this node is a cross-community bridge._
- **Should `window-features.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12121212121212122 - nodes in this community are weakly interconnected._