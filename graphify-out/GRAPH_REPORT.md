# Graph Report - AeroVane  (2027-01-02)

## Corpus Check
- 412 files · ~259,246 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 27 file(s) not represented in the graph (top: .xml 9, (none) 7, .woff2 6)

## Summary
- 3310 nodes · 8482 edges · 152 communities (132 shown, 20 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 409 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `86875822`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- GpsFaultDetector
- experiment.py
- with
- use-parameters.ts
- vitest
- aircraft.js
- store/index.ts
- ref_node_fs
- MapView.tsx
- PlotChart.tsx
- MavlinkWorkerBridge
- regions.mjs
- .runCommand
- SpoofByteSource
- extract-windows.ts
- global-atlas.mjs
- detectors/index.ts
- FtpClient
- parameter-types.ts
- evaluate.py
- SerialSessionController
- aerovane-map.ts
- tlog-service.ts
- analysis/index.ts
- tlog-service.ts
- AeroVane Local User Guide
- prepare_flights.py
- App.tsx
- build_cumulative_manifests.py
- map-gl.js
- .connectWebUsbAtBaud
- MapView
- desktop/package.json
- TelemetryView.tsx
- window-features.ts
- TelemetrySample
- LogViewerService
- build_dataset.py
- overrides
- FtdiSerialPort
- ParameterManager
- eda.py
- normalize_datasets
- services/index.ts
- 🛸 AeroVane
- portable_export.py
- Phase 2: One parser path, one feature definition
- logfile
- MavlinkTelemetryNormalizer
- pmtiles-extract.mjs
- ParameterDetail.tsx
- with
- worker-bridge.ts
- fault-presentation.ts
- xml-parser.ts
- MemoryDirectoryHandle
- worker-controller-serial.test.ts
- main.js
- webusb.d.ts
- serve-aerovane.mjs
- ParameterArrayDetail.tsx
- scripts
- RegistryValidationTests
- satellite.mjs
- hashlib
- MavlinkFrameParser
- InstallPrompt.tsx
- Third-Party Attributions & Open Source Notices
- navbar.js
- debug-console.ts
- ParametersView.tsx
- serve-aerovane.py
- validate_canonical.py
- worker-bridge.ts
- PlotChart
- mavlink-service.ts
- unit-display.ts
- WorkerSerialByteSource
- 📡 AeroVane Live Viewer
- devDependencies
- build_inventory.py
- inspect_archive.py
- FakeWebSocket
- mavlink-bridge.test.mjs
- compilerOptions
- ParserState
- build_batch_labels.py
- select_candidates.py
- check-package.cjs
- Toolbar.tsx
- Contributor Covenant Code of Conduct
- ai-ui.js
- v3 dataset EDA
- attachRegionPicker
- Phase 4: Models
- prefersSeenMap
- scripts
- PlotTabBar
- Quick Start
- worker-controller.ts
- SplitValidationTests
- autopilot-version-format.ts
- Contributing to AeroVane
- MockSerial
- param-metadata-service.test.ts
- bug_report.md
- Public UAV fault-data source review
- train.py
- UAV-SEAD label-fitness and leakage review
- eslint
- download_authorized_batch.py
- feature_request.md
- FrameResult
- sync-theme.mjs
- 📊 AeroVane Saved Log Analyzer
- smart-offline.mjs
- use-settings-sync.ts
- layout-persistence.ts
- MavDeckPage
- v3 fault models: results (2027-01-01)
- Cnn
- Phase 2: One parser path, one feature definition
- typing
- analysis-worker.js
- PULL_REQUEST_TEMPLATE.md
- parseTlogBytes
- solid-js
- vite-env.d.ts
- SignalSelector
- AGENTS.md
- CLAUDE.md
- maps.spec.ts
- acquisition/README.md
- GridLayout
- live-viewer/package.json
- ingestion/README.md
- install-local-service.sh
- SerialProbeService
- AeroVane design language
- v2 per-family fault models: results (2026-10-30)
- repository
- v2 dataset EDA (Phase 3)
- Maps: online, offline, no API keys
- root-service-worker.js
- ml/README.md
- extract-windows.ts
- serial-session-controller.ts
- use-parameters.test.ts
- update-local-maps.sh

## God Nodes (most connected - your core abstractions)
1. `vitest` - 73 edges
2. `SerialSessionController` - 68 edges
3. `MavlinkMetadataRegistry` - 65 edges
4. `MavlinkWorkerBridge` - 65 edges
5. `solid-js` - 55 edges
6. `MapView()` - 50 edges
7. `MavlinkMessage` - 49 edges
8. `FtpClient` - 49 edges
9. `TelemetrySample` - 47 edges
10. `AppState` - 44 edges

## Surprising Connections (you probably didn't know these)
- `Canonical schema rules` --references--> `TelemetrySample`  [INFERRED]
  ml/schemas/README.md → apps/live-viewer/src/analysis/types.ts
- `How it works (for developers)` --references--> `transformStyle()`  [INFERRED]
  docs/MAPS.md → apps/live-viewer/src/components/MapView.tsx
- `Naming (TypeScript)` --references--> `RingBuffer`  [INFERRED]
  CONTRIBUTING.md → apps/live-viewer/src/core/ring-buffer.ts
- `Naming (TypeScript)` --references--> `parseFromFileMap()`  [INFERRED]
  CONTRIBUTING.md → apps/live-viewer/src/mavlink/xml-parser.ts
- `🛠️ Development` --references--> `build()`  [INFERRED]
  README.md → ml/acquisition/build_batch_labels.py

## Import Cycles
- None detected.

## Communities (152 total, 20 thin omitted)

### Community 0 - "GpsFaultDetector"
Cohesion: 0.23
Nodes (7): BatteryFaultDetector, GpsFaultDetector, engine(), fault(), lowFaults(), run(), sample()

### Community 1 - "experiment.py"
Cohesion: 0.12
Nodes (16): compare(), decide(), flight_channels(), folds(), main(), name_fault(), prepare(), sequences() (+8 more)

### Community 2 - "with"
Cohesion: 0.05
Nodes (46): GH_TOKEN, executable, os, jobs, package, release, web, include (+38 more)

### Community 3 - "use-parameters.ts"
Cohesion: 0.15
Nodes (20): downloadMetadataFromDevice(), ensureBridge(), groupedParams, [lastSetResult, setLastSetResult], loadMetadataFromFile(), loadMetadataFromUrl(), [metadata, setMetadata], [metadataLoading, setMetadataLoading] (+12 more)

### Community 4 - "vitest"
Cohesion: 0.06
Nodes (41): MavlinkFrameBuilder, MAVLINK_MAX_PAYLOAD_LEN, MAVLINK_V1_STX, MAVLINK_V2_HEADER_LEN, MAVLINK_V2_STX, MavlinkFrame, MavlinkVersion, V1 (+33 more)

### Community 5 - "aircraft.js"
Cohesion: 0.07
Nodes (33): AIRCRAFT_TYPES, arm(), CARBON, createAircraft(), DESIGNS, discCache, drawAircraft(), drawLight() (+25 more)

### Community 6 - "store/index.ts"
Cohesion: 0.10
Nodes (41): AISafetyPanel(), DisplayStatus, emptyMessage(), exportAnalysisJson(), FaultCard(), formatLogOffset(), formatTime(), problemCount() (+33 more)

### Community 7 - "ref_node_fs"
Cohesion: 0.08
Nodes (11): root, output, root, escapeRegExp(), fingerprintQueries(), hashOf(), reference(), MAPS_DIR (+3 more)

### Community 8 - "MapView.tsx"
Cohesion: 0.13
Nodes (20): CrosshairIcon(), DownloadIcon(), FitIcon(), LAYER_ORDER, LayerIcon(), LngLat, OVERLAY_SOURCES, PathIcon() (+12 more)

### Community 9 - "PlotChart.tsx"
Cohesion: 0.18
Nodes (18): GridLayoutProps, cursorTooltipPlugin(), setCursor(), formatValue(), PlotChartProps, PlotPanelProps, SignalSelectorProps, PlotInteractionController (+10 more)

### Community 11 - "regions.mjs"
Cohesion: 0.16
Nodes (36): main(), megabytes(), option(), extract(), inspect(), urlSource(), downloadRegion(), estimateRegion() (+28 more)

### Community 12 - ".runCommand"
Cohesion: 0.09
Nodes (8): MetadataFtpDownloader, DataActivityCallbacks, DataActivityMonitor, clearMainThreadTelemetryState(), DataSource, ThroughputMonitor, isForUs(), WorkerController

### Community 13 - "SpoofByteSource"
Cohesion: 0.14
Nodes (9): clamp(), eulerToQuaternion(), SpoofByteSource, STATUS_MESSAGES, SpoofParamResponder, SimulationEnvironmentId, SimulationFlightProfileId, SpoofScenarioId (+1 more)

### Community 14 - "extract-windows.ts"
Cohesion: 0.08
Nodes (32): createDefaultFaultDetectors(), FaultDetectionEngine, GridPoint, run(), FrameMetadata, VehicleIdentity, BUNDLED_DIALECT_FILES, BUNDLED_DIALECT_ROOT (+24 more)

### Community 15 - "global-atlas.mjs"
Cohesion: 0.32
Nodes (10): buildSatellite(), buildTerrain(), GLOBAL_BOUNDS, main(), mapsDir, mercatorLatitude(), rasterTile(), sourcePixel() (+2 more)

### Community 16 - "detectors/index.ts"
Cohesion: 0.09
Nodes (42): ActiveFaultFinding, ClearedFaultFinding, FaultDetector, AltitudeLossFaultDetector, AttitudeFaultDetector, BatteryPoint, PACK_CELLS, CommunicationFaultDetector (+34 more)

### Community 17 - "FtpClient"
Cohesion: 0.06
Nodes (49): crc32(), TABLE, CleanupMode, FtpClient, FtpState, MissingBlock, PendingDownload, ReadMode (+41 more)

### Community 18 - "parameter-types.ts"
Cohesion: 0.24
Nodes (6): mockBridge, PendingSet, ParameterStateSnapshot, ParameterValue, ParamFetchStatus, ParamSetResult

### Community 19 - "evaluate.py"
Cohesion: 0.22
Nodes (12): ece(), evaluate(), events(), main(), print_report(), rule_onsets(), rule_windows(), score_combined() (+4 more)

### Community 20 - "SerialSessionController"
Cohesion: 0.12
Nodes (3): getGrantedPorts(), SerialSessionController, createController()

### Community 21 - "aerovane-map.ts"
Cohesion: 0.09
Nodes (34): BERLIN, WITH_BERLIN, WORLD_ATLASES, WORLD_ONLY, ATTRIBUTION, cleanMapJson(), emptyStyle(), escapeHtml() (+26 more)

### Community 22 - "tlog-service.ts"
Cohesion: 0.16
Nodes (21): DeletingState, EditingState, useLogLibrary(), confirmClearAll(), confirmDelete(), confirmDeleteSelected(), handleExport(), handleLoad() (+13 more)

### Community 23 - "analysis/index.ts"
Cohesion: 0.12
Nodes (20): COMMUNICATION_WATCHDOG_SIGNAL, buildFaultRecord(), cloneFault(), DetectorErrorCallback, FaultEventCallback, isValidActiveFinding(), isValidKey(), sanitizeEvidence() (+12 more)

### Community 24 - "tlog-service.ts"
Cohesion: 0.21
Nodes (18): saveEdit(), kvStore, adoptLegacyStagedSessions(), buildLogFileName(), buildUniqueName(), cleanupStagedSession(), finalizeSession(), LEGACY_BRANDS (+10 more)

### Community 25 - "AeroVane Local User Guide"
Cohesion: 0.12
Nodes (16): AeroVane Local User Guide, Analyze a saved flight log, Appearance, ArduPilot SITL and bridge, Developer verification, How AeroVane stays out of the way, Live Viewer with the built-in simulator, Maps online and offline (+8 more)

### Community 26 - "prepare_flights.py"
Cohesion: 0.11
Nodes (12): _message(), write_minimal_ulog(), alfa(), _assign_alfa_splits(), hashed_split(), main(), _merge(), own_fleet() (+4 more)

### Community 27 - "App.tsx"
Cohesion: 0.12
Nodes (25): App(), AppContent(), handleSelectTab(), AppContentProps, MapView, ParametersView, HelpOverlay(), [expandedGroups, setExpandedGroups] (+17 more)

### Community 28 - "build_cumulative_manifests.py"
Cohesion: 0.18
Nodes (7): _assert_same(), combine(), _load_cohort(), main(), _unique(), cohort(), CumulativeManifestTests

### Community 29 - "map-gl.js"
Cohesion: 0.09
Nodes (48): add_endpoint(), aiFaultMarkers, ALTITUDE_COLOURS, apply_map_style(), change_map_layer(), change_route_colour(), check_seen_map(), coord2dist() (+40 more)

### Community 30 - ".connectWebUsbAtBaud"
Cohesion: 0.14
Nodes (4): MavlinkDecodeVerifier, PortLike, SerialBytesCallback, WebSerialByteSource

### Community 31 - "MapView"
Cohesion: 0.15
Nodes (29): cssVar(), distanceM(), MapView(), applyStyle(), boundsOf(), clearLogFlightPath(), endpointData(), ensureOverlays() (+21 more)

### Community 32 - "desktop/package.json"
Cohesion: 0.07
Nodes (39): { app, BrowserWindow, dialog, Menu, session, shell, utilityProcess }, buildMenu(), createWindow(), downloadWorldMap(), fatal(), isOwnPage(), { join }, mapsDir() (+31 more)

### Community 33 - "TelemetryView.tsx"
Cohesion: 0.11
Nodes (27): LogLibraryPane(), activeSubtabKeys, ChevronLeftIcon(), ChevronRightIcon(), createSignalConfig(), layoutV1Keys, layoutV2Keys, LEGACY_BRANDS (+19 more)

### Community 34 - "window-features.ts"
Cohesion: 0.11
Nodes (29): ACTUATOR_SIGNALS, channelStdMax(), computeFeatures(), difference(), EKF_AXIS_SIGNALS, EKF_RATIO_SIGNALS, FEATURE_NAMES, GRID_MS (+21 more)

### Community 35 - "TelemetrySample"
Cohesion: 0.11
Nodes (9): DetectorFinding, angularError(), BatteryPack, roundV(), mapMavSeverity(), TemperatureFaultDetector, DEFAULT_SAMPLE, TelemetrySample (+1 more)

### Community 36 - "LogViewerService"
Cohesion: 0.17
Nodes (5): INITIAL_STATE, LogViewerService, LogViewerStateCallback, SerialSessionControllerConfig, TlogRecord

### Community 37 - "build_dataset.py"
Cohesion: 0.18
Nodes (7): alfa_label(), fingerprint(), label_window(), main(), range_label(), AlfaLabelTests, RangeLabelTests

### Community 38 - "overrides"
Cohesion: 0.67
Nodes (3): overrides, seroval, seroval-plugins

### Community 39 - "FtdiSerialPort"
Cohesion: 0.11
Nodes (12): isWebUsbAvailable(), computeBaudDivisor(), FTDI_VENDOR_ID, FtdiSerialPort, getGrantedFtdiPorts(), requestFtdiPort(), SUB_INTEGER_TABLE, getSerialBackend() (+4 more)

### Community 41 - "eda.py"
Cohesion: 0.18
Nodes (13): balance_table(), coverage_table(), duplicates(), flights_table(), leakage(), load(), main(), quality_lines() (+5 more)

### Community 42 - "normalize_datasets"
Cohesion: 0.12
Nodes (14): FakeDataset, ULogAdapterTests, ULogParserIntegrationTests, _add_attitude(), Dataset, _finite(), _frame_metadata(), _infer_flight_phases() (+6 more)

### Community 43 - "services/index.ts"
Cohesion: 0.09
Nodes (48): CloseIcon(), Divider(), HelpIcon(), MUTED_STYLE, SectionLabel(), SettingsModal(), handleClearDialectUrl(), handleFileSelected() (+40 more)

### Community 44 - "🛸 AeroVane"
Cohesion: 0.10
Nodes (20): 🧠 About the AI safety features, 🛸 AeroVane, 🏗️ Architecture, 👤 Author, 🧭 Common workflows, 🛠️ Development, ⬇️ Download and use, [⬇️ Download for Windows or Linux](https://github.com/MdAzullah/AeroVane/releases/latest) (+12 more)

### Community 45 - "portable_export.py"
Cohesion: 0.16
Nodes (9): apply_isotonic(), average_path_length(), boosted_probabilities(), export_hist_gradient_boosting(), export_isolation_forest(), export_isotonic(), isolation_score(), _walk() (+1 more)

### Community 46 - "Phase 2: One parser path, one feature definition"
Cohesion: 0.17
Nodes (11): Detection is not identification, How AeroVane's flight-fault AI works: a learning guide, How to repeat the whole pipeline, Metrics that match what a pilot experiences, Phase 1: Collecting data, Phase 3: Exploratory data analysis (EDA), Phase 5: Evaluation, the release gate, and integration, Results on the test set (+3 more)

### Community 47 - "logfile"
Cohesion: 0.08
Nodes (8): buf2str(), gps_coord_distance(), logfile, msgformat, msgt_with_instances, readfunc, textlogfile, typelen

### Community 48 - "MavlinkTelemetryNormalizer"
Cohesion: 0.10
Nodes (19): batteryLimitValues(), addNumber(), addScaled(), buildAvailability(), decodeFirmwareVersion(), EXPECTED_SIGNALS, MavlinkTelemetryNormalizer, numericField() (+11 more)

### Community 49 - "pmtiles-extract.mjs"
Cohesion: 0.17
Nodes (15): buildDirectories(), decompress(), fileSource(), locateTiles(), lowerBound(), neededTileIds(), planRequests(), readDirectory() (+7 more)

### Community 50 - "ParameterDetail.tsx"
Cohesion: 0.16
Nodes (18): BooleanControl(), DiscreteControl(), EditControl(), EditControlProps, formatDisplayValue(), isDiscreteLike(), ParameterDetail(), ParameterDetailProps (+10 more)

### Community 51 - "with"
Cohesion: 0.08
Nodes (28): run, defaults, needs, runs-on, steps, jobs, e2e, verify (+20 more)

### Community 52 - "worker-bridge.ts"
Cohesion: 0.14
Nodes (13): LogSessionChunk, LogSessionEnd, LogSessionStart, AvailableFieldsCallback, LoadCompleteCallback, LogChunkCallback, LogSessionEndCallback, LogSessionStartCallback (+5 more)

### Community 53 - "fault-presentation.ts"
Cohesion: 0.12
Nodes (18): CODE_SIGNALS, CONDITION_SIGNALS, FaultContext, FaultGuide, formatEvidence(), formatReading(), formatValue(), GPS_FIXES (+10 more)

### Community 54 - "xml-parser.ts"
Cohesion: 0.12
Nodes (21): calculateFrameCrc(), MavlinkCrc, buildHeartbeat(), signedHeartbeat(), calculateCrcExtra(), EnumDef, EnumEntryDef, FieldDef (+13 more)

### Community 55 - "MemoryDirectoryHandle"
Cohesion: 0.11
Nodes (4): MemoryDirectoryHandle, MemoryFile, MemoryFileHandle, MemoryWritable

### Community 56 - "worker-controller-serial.test.ts"
Cohesion: 0.10
Nodes (3): commonJson, connectSerial(), initController()

### Community 57 - "main.js"
Cohesion: 0.14
Nodes (19): apply_plot_theme(), cancel_log_analysis(), escape_app_html(), get_plot_theme(), handle_ondrop(), handle_onfilechange(), init_main_plot(), init_theme() (+11 more)

### Community 58 - "webusb.d.ts"
Cohesion: 0.08
Nodes (10): Navigator, USB, USBAlternateInterface, USBConfiguration, USBConnectionEvent, USBControlTransferParameters, USBDevice, USBEndpoint (+2 more)

### Community 59 - "serve-aerovane.mjs"
Cohesion: 0.19
Nodes (16): RFC-9110, directoryIndex, handleLinkApi(), handleMapsApi(), jobs, mapsDir, mimeTypes, OWN_ORIGINS (+8 more)

### Community 60 - "ParameterArrayDetail.tsx"
Cohesion: 0.36
Nodes (7): ElementSlider(), formatArrayValues(), ParameterArrayDetail(), ParameterArrayDetailProps, formatValue(), getArrayDisplayName(), ArrayParamGroup

### Community 61 - "scripts"
Cohesion: 0.05
Nodes (47): author, dependencies, @protomaps/basemaps@5.7.2, description, devDependencies, geotiff@^3.0.5, maplibre-gl@^5.24.0, pmtiles@^4.5.0 (+39 more)

### Community 62 - "RegistryValidationTests"
Cohesion: 0.21
Nodes (3): RegistryValidationTests, main(), validate()

### Community 63 - "satellite.mjs"
Cohesion: 0.35
Nodes (10): clipGeoTiff(), EARTH_SEARCH, estimateSentinelImage(), findSentinelScene(), importGeoTiffImage(), installSentinelImage(), lonLatToUtm(), nativeMaxZoom() (+2 more)

### Community 64 - "hashlib"
Cohesion: 0.21
Nodes (10): download(), is_normal(), load_dbinfo(), main(), record(), select(), summary(), vehicle_group() (+2 more)

### Community 65 - "MavlinkFrameParser"
Cohesion: 0.15
Nodes (5): MavlinkMessageDecoder, MavlinkFrameParser, decodeResponses(), batchProcessPackets(), tlogSamples()

### Community 66 - "InstallPrompt.tsx"
Cohesion: 0.23
Nodes (9): InstallPrompt(), handleInstall(), BeforeInstallPromptEvent, clearDeferredPrompt(), getDeferredPrompt(), listeners, onPromptAvailable(), setUpdateSW() (+1 more)

### Community 67 - "Third-Party Attributions & Open Source Notices"
Cohesion: 0.14
Nodes (14): 10. UAV-SEAD flight anomaly dataset, 11. PX4 Flight Review public logs, 12. ALFA (AirLab Failure and Anomaly) dataset, 13. PinPoint VTOL flight logs, 1. MavDeck, 2. SearchWing ArduPilot LogViewer, 3. Plotly.js, 4. MapLibre GL, PMTiles and map data (+6 more)

### Community 68 - "navbar.js"
Cohesion: 0.20
Nodes (18): activeTraces, add_trace_to_plot(), apply_signal_preset(), build_navbar(), change_trace_axis(), clear_all_traces(), create_entry(), downsample_signal() (+10 more)

### Community 69 - "debug-console.ts"
Cohesion: 0.08
Nodes (41): [consoleHeight, setConsoleHeight], DebugConsole(), [isExpanded, setIsExpanded], LEVEL_COLORS, LEVEL_LABELS, [levelFilter, setLevelFilter], [sourceFilter, setSourceFilter], SEVERITY_COLORS (+33 more)

### Community 72 - "validate_canonical.py"
Cohesion: 0.13
Nodes (9): _index(), main(), validate(), CanonicalValidationTests, _finite_number(), main(), _mapping(), validate_jsonl() (+1 more)

### Community 73 - "worker-bridge.ts"
Cohesion: 0.14
Nodes (7): EventEmitter, createPlotInteractionController(), InteractionMode, Listener, PlotInteractionSnapshot, ZoomRange, RingBuffer

### Community 74 - "PlotChart"
Cohesion: 0.22
Nodes (17): getChartColors(), PlotChart(), applyZoomRange(), fitToLogRange(), getVisibleSignals(), recreateChart(), resetToDefaultRange(), tick() (+9 more)

### Community 75 - "mavlink-service.ts"
Cohesion: 0.05
Nodes (15): ByteCallback, IByteSource, ExternalByteSource, CONTROL_PLANE_MESSAGES, MavlinkService, MessageCallback, PacketCallback, GenericMessageTracker (+7 more)

### Community 76 - "unit-display.ts"
Cohesion: 0.16
Nodes (23): MessageMonitor(), formatValue(), MessageMonitorProps, useRegistry(), convertDisplayArray(), convertDisplayValue(), convertDisplayValues(), DisplaySurface (+15 more)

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

### Community 83 - "mavlink-bridge.test.mjs"
Cohesion: 0.06
Nodes (30): executablePath, gcs, RFC-6455, crcAccumulate(), createBridge(), acceptWebSocket(), attachWebSocket(), reportSendError() (+22 more)

### Community 84 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, jsx, jsxImportSource, module, moduleResolution (+6 more)

### Community 85 - "ParserState"
Cohesion: 0.13
Nodes (15): ParserState, ReadingCompatFlags, ReadingComponentId, ReadingCrcHigh, ReadingCrcLow, ReadingIncompatFlags, ReadingLength, ReadingMessageIdHigh (+7 more)

### Community 86 - "build_batch_labels.py"
Cohesion: 0.23
Nodes (6): build(), canonical_bounds(), convert_annotation(), main(), source_key(), BatchLabelTests

### Community 87 - "select_candidates.py"
Cohesion: 0.22
Nodes (10): validate_private_mapping(), build_outputs(), candidates(), _file_metadata(), _locator(), main(), select(), _size() (+2 more)

### Community 88 - "check-package.cjs"
Cohesion: 0.29
Nodes (6): ALLOWED, APP, checkPackage(), { join, relative, sep }, { readdirSync }, SAMPLE

### Community 89 - "Toolbar.tsx"
Cohesion: 0.08
Nodes (35): ConnectPanel(), apply(), chooseTab(), resume(), ConnectPanelProps, MUTED, TABS, serialSessionController (+27 more)

### Community 90 - "Contributor Covenant Code of Conduct"
Cohesion: 0.15
Nodes (12): 1. Correction, 2. Warning, 3. Temporary Ban, 4. Permanent Ban, Attribution, Contributor Covenant Code of Conduct, Enforcement, Enforcement Guidelines (+4 more)

### Community 91 - "ai-ui.js"
Cohesion: 0.38
Nodes (7): draw_ai_fault_regions(), escape_ai_html(), format_ai_time(), render_ai_analysis_error(), render_dataflash_ai_analysis(), render_fault_event_rail(), show_fault_on_graph()

### Community 92 - "v3 dataset EDA"
Cohesion: 0.22
Nodes (8): Duplicate flights (identical first 20 windows), Feature coverage (share of windows where the feature is present), Flights, How well each feature alone separates faults from normal flight, Label balance (windows), Leakage check (a group must live in exactly one split), v3 dataset EDA, Value ranges (all windows)

### Community 93 - "attachRegionPicker"
Cohesion: 0.38
Nodes (12): OfflineRegion, attachRegionPicker(), beginDrawing(), close(), confirm(), regionList(), showPanel(), start() (+4 more)

### Community 94 - "Phase 4: Models"
Cohesion: 0.25
Nodes (8): Algorithm 1: Isolation Forest (normal-behaviour model), Algorithm 2: Gradient-boosted trees (fault classifier), Calibration: making "80%" mean 80%, Explanations, One model file, two languages, Phase 4: Models, The domain-shift lesson, Thresholds and persistence

### Community 95 - "prefersSeenMap"
Cohesion: 0.33
Nodes (7): checkSeenMap(), areaTiles(), prefersSeenMap(), rememberArea(), rememberView(), seenTileUrl(), tileAt()

### Community 96 - "scripts"
Cohesion: 0.20
Nodes (10): scripts, build, dev, e2e, e2e:headed, lint, preview, test (+2 more)

### Community 97 - "PlotTabBar"
Cohesion: 0.10
Nodes (23): Chevron(), Icon(), IconName, SHAPES, PlotTabBar(), cancelRename(), commitRename(), handleAdd() (+15 more)

### Community 98 - "Quick Start"
Cohesion: 0.25
Nodes (8): 1. Connecting with USB, 2. Launching with UDP (e.g. ArduPilot / SITL / PX4 Simulator), 3. Launching with Simulated / Fake Heartbeat Telemetry, 4. Who may connect, 5. Command-line Options, AeroVane MAVLink Bridges, Features, Quick Start

### Community 100 - "worker-controller.ts"
Cohesion: 0.11
Nodes (28): MessageStats, encodeTlogRecord(), controller, appendPacketToLog(), flushLogChunk(), flushPendingLogChunk(), INITIAL_LOG_STATE, LogState (+20 more)

### Community 102 - "autopilot-version-format.ts"
Cohesion: 0.29
Nodes (9): CUSTOM_VERSION_FIELDS, formatAutopilotVersionField(), formatCustomVersion(), formatSwVersion(), formatUid(), formatUid2(), readLeUint32(), SW_VERSION_FIELDS (+1 more)

### Community 103 - "Contributing to AeroVane"
Cohesion: 0.18
Nodes (11): Branches, commits, and pull requests, Coding conventions, Contributing to AeroVane, Development setup, Licensing of contributions, Prerequisites, Pull request checklist, Rules (+3 more)

### Community 106 - "bug_report.md"
Cohesion: 0.29
Nodes (6): Actual Behavior, Additional Context, Environment, Expected Behavior, Steps To Reproduce, Summary

### Community 107 - "Public UAV fault-data source review"
Cohesion: 0.29
Nodes (6): Accuracy target, Admitted for controlled acquisition, ALFA — DOI 10.1184/R1/12707963, BASiC — Zenodo 8199999, Public UAV fault-data source review, Quarantined or supplemental only

### Community 108 - "train.py"
Cohesion: 0.11
Nodes (8): Trees, balanced_features(), main(), robust_reference(), round_floats(), source_balanced_weights(), train_classifier(), train_family()

### Community 109 - "UAV-SEAD label-fitness and leakage review"
Cohesion: 0.29
Nodes (6): Admission rules, Finding, Gate decision, Leakage controls, Pilot mapping, UAV-SEAD label-fitness and leakage review

### Community 110 - "eslint"
Cohesion: 0.40
Nodes (4): eslint@10.12.0, typescript-eslint@8.71.2, eslint, typescript-eslint

### Community 111 - "download_authorized_batch.py"
Cohesion: 0.19
Nodes (5): main(), PilotAuthorizationTests, main(), validate_authorization(), validate_proposal_binding()

### Community 112 - "feature_request.md"
Cohesion: 0.33
Nodes (5): Additional Context, Alternatives Considered, Problem, Proposed Solution, Summary

### Community 113 - "FrameResult"
Cohesion: 0.50
Nodes (4): FrameResult, CrcError, Emitted, UnknownMessage

### Community 114 - "sync-theme.mjs"
Cohesion: 0.29
Nodes (7): COPIES, expectedCopy(), FONTS, HEADER, SOURCE, syncTheme(), root

### Community 115 - "📊 AeroVane Saved Log Analyzer"
Cohesion: 0.40
Nodes (5): 📊 AeroVane Saved Log Analyzer, Features, Files, License, Run and test

### Community 116 - "smart-offline.mjs"
Cohesion: 0.28
Nodes (17): checkSmartUpdates(), clamp(), configureSmartOffline(), covers(), DEFAULTS, evictIfNeeded(), getSmartState(), normalizeBbox() (+9 more)

### Community 117 - "use-settings-sync.ts"
Cohesion: 0.17
Nodes (15): serialController, connectionManager, serialController, workerBridge, useAutoConnect(), settingsEqual(), useSettingsSync(), useSerialSessionController() (+7 more)

### Community 118 - "layout-persistence.ts"
Cohesion: 0.42
Nodes (7): restoreLayout(), PlotTab, clonePlot(), cloneSignal(), deserializePlotTabs(), PersistedPlotSignalV1, serializePlotTabs()

### Community 119 - "MavDeckPage"
Cohesion: 0.18
Nodes (4): MavDeckPage, openLiveMap(), viewports, @playwright/test

### Community 120 - "v3 fault models: results (2027-01-01)"
Cohesion: 0.50
Nodes (3): 5-fold comparison (every flight scored by a model that never saw its group), Locked multicopter test (scored once, 2027-01-01), v3 fault models: results (2027-01-01)

### Community 121 - "Cnn"
Cohesion: 0.21
Nodes (4): Cnn, network(), __init__(), Residual

### Community 122 - "Phase 2: One parser path, one feature definition"
Cohesion: 0.25
Nodes (8): Bugs found on the way (and why they matter), Feature design: relative, not absolute, Labelling windows, Phase 2: One parser path, one feature definition, Resampling: why a 5 Hz grid, Splitting without leakage, Why training must use the app's own code, Windows

### Community 123 - "typing"
Cohesion: 0.29
Nodes (4): decide(), main(), DecideTest, entry()

### Community 125 - "PULL_REQUEST_TEMPLATE.md"
Cohesion: 0.50
Nodes (3): Notes, Summary, Verification

### Community 126 - "parseTlogBytes"
Cohesion: 0.80
Nodes (4): detectLittleEndian(), findNextRecord(), parsePacketLength(), parseTlogBytes()

### Community 127 - "solid-js"
Cohesion: 0.15
Nodes (10): FALLBACK_POPULAR_FIELDS, DetailDivider(), StatusBar(), TONE_COLORS, serialSessionController, isSerialSupported(), ExplicitProperties, JSX (+2 more)

### Community 129 - "SignalSelector"
Cohesion: 0.33
Nodes (4): toggleSetItem(), toggleExpanded(), SignalSelector(), toggleGroup()

### Community 132 - "maps.spec.ts"
Cohesion: 0.40
Nodes (5): goOffline(), isLocal(), MAPS_INSTALLED, NOT_MAP_TRAFFIC, ROOT

### Community 134 - "GridLayout"
Cohesion: 0.50
Nodes (4): GridLayout(), addPlotWidget(), applyColumns(), emitPositions()

### Community 135 - "live-viewer/package.json"
Cohesion: 0.11
Nodes (21): author, bugs, url, dependencies, gridstack@^12.4.2, idb-keyval@^6.2.2, solid-js@1.9.17, uplot@^1.6.32 (+13 more)

### Community 143 - "SerialProbeService"
Cohesion: 0.18
Nodes (4): getSerialPortIdentity(), matchesSerialPortIdentity(), SerialPortInfoWithSerial, SerialProbeService

### Community 144 - "AeroVane design language"
Cohesion: 0.40
Nodes (5): Adding UI, AeroVane design language, Responsive behaviour, The language, Where the tokens live

### Community 145 - "v2 per-family fault models: results (2026-10-30)"
Cohesion: 0.22
Nodes (8): Data, Measurement bug found and fixed after the first test run, Method in one paragraph, Rule-detector precision (all labelled flights; `rule_precision.py`), Test results (class-correct: an alert must name the right fault), v2 per-family fault models: results (2026-10-30), What was tried on validation, and why it changed, What would move the gate

### Community 146 - "repository"
Cohesion: 0.67
Nodes (3): repository, type, url

### Community 149 - "v2 dataset EDA (Phase 3)"
Cohesion: 0.25
Nodes (7): Duplicate flights (identical first 20 windows), Feature coverage (share of windows where the feature is present), Flights, Label balance (windows), Leakage check (a group must live in exactly one split), v2 dataset EDA (Phase 3), Value ranges (all windows)

### Community 150 - "Maps: online, offline, no API keys"
Cohesion: 0.25
Nodes (8): Data sources and licences, Download the areas where you fly, Importing higher-resolution imagery, Keeping maps current, Maps: online, offline, no API keys, One-time setup, Smart Offline Maps, What works offline

### Community 151 - "root-service-worker.js"
Cohesion: 0.25
Nodes (12): cacheFirst(), isTile(), keepWorldMaps(), localMap(), localRange(), onlineMap(), onlineTile(), PRECACHE_URLS (+4 more)

### Community 153 - "ml/README.md"
Cohesion: 0.07
Nodes (23): AeroVane training data, Available but not used yet, Used by `pipeline/prepare_flights.py`, Data admission, ML data governance policy, Privacy and consent, Retention and deletion, Roles and approval (+15 more)

### Community 154 - "extract-windows.ts"
Cohesion: 0.09
Nodes (29): explain(), FAULT_NAMES, FAULT_TYPES, FaultModelDetector, FEATURE_LABELS, Score, applyIsotonic(), boostedProbabilities() (+21 more)

### Community 161 - "serial-session-controller.ts"
Cohesion: 0.09
Nodes (23): BaudRate, AutoConnectStartConfig, ConnectionManager, StatusCallback, WebSerialConnectConfig, ProbeConfig, ProbeResult, SerialPortIdentity (+15 more)

### Community 165 - "use-parameters.test.ts"
Cohesion: 0.27
Nodes (6): ParamDef, ParamValueOption, RawParam, RawParamsFile, buildParamGroups(), deriveFallbackParamGroupName()

## Knowledge Gaps
- **21 isolated node(s):** `WaitingForStx`, `ReadingLength`, `ReadingIncompatFlags`, `ReadingCompatFlags`, `ReadingSequence` (+16 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1010 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **20 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `🛸 AeroVane` connect `🛸 AeroVane` to `ml/README.md`?**
  _High betweenness centrality (0.205) - this node is a cross-community bridge._
- **What connects `WaitingForStx`, `ReadingLength`, `ReadingIncompatFlags` to the rest of the system?**
  _21 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `experiment.py` be split into smaller, more focused modules?**
  _Cohesion score 0.12299465240641712 - nodes in this community are weakly interconnected._
- **Why does `🛠️ Development` connect `🛸 AeroVane` to `build_batch_labels.py`?**
  _High betweenness centrality (0.201) - this node is a cross-community bridge._
- **Should `with` be split into smaller, more focused modules?**
  _Cohesion score 0.04995374653098982 - nodes in this community are weakly interconnected._
- **Why does `build()` connect `build_batch_labels.py` to `🛸 AeroVane`?**
  _High betweenness centrality (0.200) - this node is a cross-community bridge._
- **Should `vitest` be split into smaller, more focused modules?**
  _Cohesion score 0.060867293625914316 - nodes in this community are weakly interconnected._