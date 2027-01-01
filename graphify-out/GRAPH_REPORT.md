# Graph Report - AeroVane  (2027-01-02)

## Corpus Check
- 410 files · ~257,797 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 27 file(s) not represented in the graph (top: .xml 9, (none) 7, .woff2 6)

## Summary
- 3291 nodes · 8433 edges · 149 communities (128 shown, 21 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 404 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `2ebf9572`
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
- TimeSeriesDataManager
- AeroVane Local User Guide
- prepare_flights.py
- solid-js
- build_cumulative_manifests.py
- map-gl.js
- PortLike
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
- services/index.ts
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
- MavlinkCrc
- WorkerSerialByteSource
- unit-display.ts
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
- Telemetry source compatibility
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
- StatusTextLog.tsx
- 📊 AeroVane Saved Log Analyzer
- smart-offline.mjs
- settings-service.ts
- ConnectionManager
- MavDeckPage
- v3 fault models: results (2027-01-01)
- Cnn
- use-bootstrap.ts
- typing
- analysis-worker.js
- PULL_REQUEST_TEMPLATE.md
- parseTlogBytes
- solid-js-augment.d.ts
- vite-env.d.ts
- AGENTS.md
- CLAUDE.md
- acquisition/README.md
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
1. `vitest` - 72 edges
2. `SerialSessionController` - 68 edges
3. `MavlinkMetadataRegistry` - 65 edges
4. `MavlinkWorkerBridge` - 65 edges
5. `solid-js` - 55 edges
6. `MapView()` - 50 edges
7. `FtpClient` - 49 edges
8. `TelemetrySample` - 47 edges
9. `AppState` - 44 edges
10. `MavlinkMessage` - 43 edges

## Surprising Connections (you probably didn't know these)
- `Canonical schema rules` --references--> `TelemetrySample`  [INFERRED]
  ml/schemas/README.md → apps/live-viewer/src/analysis/types.ts
- `How it works (for developers)` --references--> `transformStyle()`  [INFERRED]
  docs/MAPS.md → apps/live-viewer/src/components/MapView.tsx
- `Naming (TypeScript)` --references--> `MavlinkFrame`  [INFERRED]
  CONTRIBUTING.md → apps/live-viewer/src/mavlink/frame.ts
- `Naming (TypeScript)` --references--> `MavlinkMetadataRegistry`  [INFERRED]
  CONTRIBUTING.md → apps/live-viewer/src/mavlink/registry.ts
- `Naming (TypeScript)` --references--> `parseFromFileMap()`  [INFERRED]
  CONTRIBUTING.md → apps/live-viewer/src/mavlink/xml-parser.ts

## Import Cycles
- None detected.

## Communities (149 total, 21 thin omitted)

### Community 0 - "GpsFaultDetector"
Cohesion: 0.31
Nodes (6): GpsFaultDetector, engine(), fault(), lowFaults(), run(), sample()

### Community 1 - "experiment.py"
Cohesion: 0.13
Nodes (15): compare(), decide(), flight_channels(), folds(), main(), name_fault(), prepare(), sequences() (+7 more)

### Community 2 - "with"
Cohesion: 0.05
Nodes (45): GH_TOKEN, executable, os, jobs, package, release, web, include (+37 more)

### Community 3 - "use-parameters.ts"
Cohesion: 0.15
Nodes (22): downloadMetadataFromDevice(), ensureBridge(), groupedParams, [lastSetResult, setLastSetResult], loadMetadataFromFile(), loadMetadataFromUrl(), [metadata, setMetadata], [metadataLoading, setMetadataLoading] (+14 more)

### Community 4 - "vitest"
Cohesion: 0.06
Nodes (40): MavlinkFrameBuilder, MAVLINK_MAX_PAYLOAD_LEN, MAVLINK_V1_STX, MAVLINK_V2_HEADER_LEN, MAVLINK_V2_STX, MavlinkFrame, MavlinkVersion, V1 (+32 more)

### Community 5 - "aircraft.js"
Cohesion: 0.07
Nodes (33): AIRCRAFT_TYPES, arm(), CARBON, createAircraft(), DESIGNS, discCache, drawAircraft(), drawLight() (+25 more)

### Community 6 - "store/index.ts"
Cohesion: 0.08
Nodes (45): AISafetyPanel(), DisplayStatus, emptyMessage(), exportAnalysisJson(), FaultCard(), formatLogOffset(), formatTime(), problemCount() (+37 more)

### Community 7 - "ref_node_fs"
Cohesion: 0.08
Nodes (17): root, output, root, escapeRegExp(), fingerprintQueries(), hashOf(), reference(), COPIES (+9 more)

### Community 8 - "MapView.tsx"
Cohesion: 0.13
Nodes (20): CrosshairIcon(), DownloadIcon(), FitIcon(), LAYER_ORDER, LayerIcon(), LngLat, OVERLAY_SOURCES, PathIcon() (+12 more)

### Community 9 - "PlotChart.tsx"
Cohesion: 0.10
Nodes (41): GridLayoutProps, cursorTooltipPlugin(), setCursor(), formatValue(), getChartColors(), PlotChart(), applyZoomRange(), fitToLogRange() (+33 more)

### Community 11 - "regions.mjs"
Cohesion: 0.15
Nodes (32): main(), megabytes(), option(), inspect(), urlSource(), downloadRegion(), estimateRegion(), importSatelliteForRegion() (+24 more)

### Community 12 - ".runCommand"
Cohesion: 0.10
Nodes (7): MetadataFtpDownloader, DataActivityCallbacks, DataActivityMonitor, clearMainThreadTelemetryState(), DataSource, ThroughputMonitor, WorkerController

### Community 13 - "SpoofByteSource"
Cohesion: 0.14
Nodes (9): clamp(), eulerToQuaternion(), SpoofByteSource, STATUS_MESSAGES, SpoofParamResponder, SimulationEnvironmentId, SimulationFlightProfileId, SpoofScenarioId (+1 more)

### Community 14 - "extract-windows.ts"
Cohesion: 0.09
Nodes (27): createDefaultFaultDetectors(), FaultDetectionEngine, GridPoint, FrameMetadata, VehicleIdentity, analyzeDataFlashRecords(), analyzeDataFlashRecordsWithProgress(), BUILD_MAV_TYPES (+19 more)

### Community 15 - "global-atlas.mjs"
Cohesion: 0.32
Nodes (10): buildSatellite(), buildTerrain(), GLOBAL_BOUNDS, main(), mapsDir, mercatorLatitude(), rasterTile(), sourcePixel() (+2 more)

### Community 16 - "detectors/index.ts"
Cohesion: 0.11
Nodes (37): FaultDetector, AltitudeLossFaultDetector, angularError(), AttitudeFaultDetector, CommunicationFaultDetector, ConditionLatch, ConditionLatchResult, AltitudeLossDetectorConfig (+29 more)

### Community 17 - "FtpClient"
Cohesion: 0.06
Nodes (49): crc32(), TABLE, CleanupMode, FtpClient, FtpState, MissingBlock, PendingDownload, ReadMode (+41 more)

### Community 18 - "parameter-types.ts"
Cohesion: 0.24
Nodes (6): mockBridge, PendingSet, ParameterStateSnapshot, ParameterValue, ParamFetchStatus, ParamSetResult

### Community 19 - "evaluate.py"
Cohesion: 0.20
Nodes (13): ece(), evaluate(), events(), main(), print_report(), rule_onsets(), rule_windows(), score_combined() (+5 more)

### Community 20 - "SerialSessionController"
Cohesion: 0.12
Nodes (5): MavlinkDecodeVerifier, getGrantedPorts(), requestPort(), SerialSessionController, createController()

### Community 21 - "aerovane-map.ts"
Cohesion: 0.09
Nodes (34): BERLIN, WITH_BERLIN, WORLD_ATLASES, WORLD_ONLY, ATTRIBUTION, cleanMapJson(), emptyStyle(), escapeHtml() (+26 more)

### Community 22 - "tlog-service.ts"
Cohesion: 0.11
Nodes (39): DeletingState, EditingState, useLogLibrary(), confirmClearAll(), confirmDelete(), confirmDeleteSelected(), handleExport(), handleLoad() (+31 more)

### Community 23 - "analysis/index.ts"
Cohesion: 0.11
Nodes (23): ActiveFaultFinding, ClearedFaultFinding, COMMUNICATION_WATCHDOG_SIGNAL, buildFaultRecord(), cloneFault(), DetectorErrorCallback, FaultEventCallback, isValidActiveFinding() (+15 more)

### Community 24 - "TimeSeriesDataManager"
Cohesion: 0.11
Nodes (4): RingBuffer, TimeSeriesDataManager, postUpdateFromManager(), Naming (TypeScript)

### Community 25 - "AeroVane Local User Guide"
Cohesion: 0.13
Nodes (15): AeroVane Local User Guide, Analyze a saved flight log, Appearance, ArduPilot SITL and bridge, Developer verification, Live Viewer with the built-in simulator, Maps online and offline, One-time setup (Windows, macOS, and Linux) (+7 more)

### Community 26 - "prepare_flights.py"
Cohesion: 0.10
Nodes (13): _message(), write_minimal_ulog(), alfa(), _assign_alfa_splits(), convert_ulog(), hashed_split(), main(), _merge() (+5 more)

### Community 27 - "solid-js"
Cohesion: 0.09
Nodes (34): App(), AppContent(), MapView, ParametersView, HelpOverlay(), [expandedGroups, setExpandedGroups], DetailDivider(), StatusBar() (+26 more)

### Community 28 - "build_cumulative_manifests.py"
Cohesion: 0.19
Nodes (7): _assert_same(), combine(), _load_cohort(), main(), _unique(), cohort(), CumulativeManifestTests

### Community 29 - "map-gl.js"
Cohesion: 0.09
Nodes (48): add_endpoint(), aiFaultMarkers, ALTITUDE_COLOURS, apply_map_style(), change_map_layer(), change_route_colour(), check_seen_map(), coord2dist() (+40 more)

### Community 31 - "MapView"
Cohesion: 0.15
Nodes (29): cssVar(), distanceM(), MapView(), applyStyle(), boundsOf(), clearLogFlightPath(), endpointData(), ensureOverlays() (+21 more)

### Community 32 - "desktop/package.json"
Cohesion: 0.07
Nodes (39): { app, BrowserWindow, dialog, Menu, session, shell, utilityProcess }, buildMenu(), createWindow(), downloadWorldMap(), fatal(), isOwnPage(), { join }, mapsDir() (+31 more)

### Community 33 - "TelemetryView.tsx"
Cohesion: 0.07
Nodes (39): GridLayout(), addPlotWidget(), applyColumns(), emitPositions(), Chevron(), Icon(), IconName, SHAPES (+31 more)

### Community 34 - "window-features.ts"
Cohesion: 0.11
Nodes (28): ACTUATOR_SIGNALS, channelStdMax(), computeFeatures(), difference(), EKF_AXIS_SIGNALS, EKF_RATIO_SIGNALS, GRID_MS, isNumber() (+20 more)

### Community 35 - "TelemetrySample"
Cohesion: 0.10
Nodes (12): DetectorFinding, BatteryFaultDetector, BatteryPack, BatteryPoint, PACK_CELLS, roundV(), BatteryDetectorConfig, SensorStalenessFaultDetector (+4 more)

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
Cohesion: 0.15
Nodes (7): computeBaudDivisor(), FTDI_VENDOR_ID, FtdiSerialPort, getGrantedFtdiPorts(), requestFtdiPort(), SUB_INTEGER_TABLE, ControlTransferCall

### Community 41 - "eda.py"
Cohesion: 0.18
Nodes (13): balance_table(), coverage_table(), duplicates(), flights_table(), leakage(), load(), main(), quality_lines() (+5 more)

### Community 42 - "normalize_datasets"
Cohesion: 0.13
Nodes (13): FakeDataset, ULogAdapterTests, ULogParserIntegrationTests, _add_attitude(), Dataset, _finite(), _frame_metadata(), _infer_flight_phases() (+5 more)

### Community 43 - "services/index.ts"
Cohesion: 0.13
Nodes (34): CloseIcon(), Divider(), HelpIcon(), MUTED_STYLE, SectionLabel(), SettingsModal(), handleClearDialectUrl(), handleFileSelected() (+26 more)

### Community 44 - "🛸 AeroVane"
Cohesion: 0.10
Nodes (20): 🧠 About the AI safety features, 🛸 AeroVane, 🏗️ Architecture, 👤 Author, 🧭 Common workflows, 🛠️ Development, ⬇️ Download and use, [⬇️ Download for Windows or Linux](https://github.com/MdAzullah/AeroVane/releases/latest) (+12 more)

### Community 45 - "portable_export.py"
Cohesion: 0.16
Nodes (9): apply_isotonic(), average_path_length(), boosted_probabilities(), export_hist_gradient_boosting(), export_isolation_forest(), export_isotonic(), isolation_score(), _walk() (+1 more)

### Community 46 - "Phase 2: One parser path, one feature definition"
Cohesion: 0.11
Nodes (19): Bugs found on the way (and why they matter), Detection is not identification, Feature design: relative, not absolute, How AeroVane's flight-fault AI works: a learning guide, How to repeat the whole pipeline, Labelling windows, Metrics that match what a pilot experiences, Phase 1: Collecting data (+11 more)

### Community 47 - "logfile"
Cohesion: 0.08
Nodes (8): buf2str(), gps_coord_distance(), logfile, msgformat, msgt_with_instances, readfunc, textlogfile, typelen

### Community 48 - "MavlinkTelemetryNormalizer"
Cohesion: 0.12
Nodes (15): batteryLimitValues(), addNumber(), addScaled(), buildAvailability(), decodeFirmwareVersion(), EXPECTED_SIGNALS, MavlinkTelemetryNormalizer, numericField() (+7 more)

### Community 49 - "pmtiles-extract.mjs"
Cohesion: 0.14
Nodes (17): buildDirectories(), decompress(), extract(), fileSource(), locateTiles(), lowerBound(), neededTileIds(), planRequests() (+9 more)

### Community 50 - "ParameterDetail.tsx"
Cohesion: 0.19
Nodes (15): BooleanControl(), DiscreteControl(), EditControl(), EditControlProps, formatDisplayValue(), isDiscreteLike(), ParameterDetail(), ParameterDetailProps (+7 more)

### Community 51 - "with"
Cohesion: 0.08
Nodes (28): run, defaults, needs, runs-on, steps, jobs, e2e, verify (+20 more)

### Community 52 - "services/index.ts"
Cohesion: 0.10
Nodes (27): BAUD_RATES, DEFAULT_BAUD_RATE, isSerialSupported(), isWebSerialSupported(), isWebUsbAvailable(), getSerialBackend(), isAndroid(), SerialBackend (+19 more)

### Community 53 - "fault-presentation.ts"
Cohesion: 0.12
Nodes (19): CODE_SIGNALS, CONDITION_SIGNALS, FaultContext, FaultGuide, formatEvidence(), formatReading(), formatValue(), GPS_FIXES (+11 more)

### Community 54 - "xml-parser.ts"
Cohesion: 0.18
Nodes (16): EnumDef, EnumEntryDef, FieldDef, generateJson(), getArrayLength(), getBaseType(), mergeDialects(), MessageDef (+8 more)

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
Cohesion: 0.13
Nodes (7): load(), _index(), main(), validate(), RegistryValidationTests, main(), validate()

### Community 63 - "satellite.mjs"
Cohesion: 0.35
Nodes (10): clipGeoTiff(), EARTH_SEARCH, estimateSentinelImage(), findSentinelScene(), importGeoTiffImage(), installSentinelImage(), lonLatToUtm(), nativeMaxZoom() (+2 more)

### Community 64 - "hashlib"
Cohesion: 0.23
Nodes (10): download(), is_normal(), load_dbinfo(), main(), record(), select(), summary(), vehicle_group() (+2 more)

### Community 65 - "MavlinkFrameParser"
Cohesion: 0.09
Nodes (10): MavlinkMessageDecoder, MavlinkFrameParser, CONTROL_PLANE_MESSAGES, MavlinkService, MessageCallback, PacketCallback, GenericMessageTracker, decodeResponses() (+2 more)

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
Cohesion: 0.11
Nodes (24): [consoleHeight, setConsoleHeight], DebugConsole(), [isExpanded, setIsExpanded], LEVEL_COLORS, LEVEL_LABELS, [levelFilter, setLevelFilter], [sourceFilter, setSourceFilter], ErrorCallback (+16 more)

### Community 70 - "ParametersView.tsx"
Cohesion: 0.22
Nodes (5): ParameterGroup(), ParameterGroupProps, ParametersView(), toggleGroup(), ParamGroup

### Community 72 - "validate_canonical.py"
Cohesion: 0.22
Nodes (6): CanonicalValidationTests, _finite_number(), main(), _mapping(), validate_jsonl(), validate_sample()

### Community 73 - "worker-bridge.ts"
Cohesion: 0.23
Nodes (6): EventEmitter, createPlotInteractionController(), InteractionMode, Listener, PlotInteractionSnapshot, ZoomRange

### Community 74 - "MavlinkCrc"
Cohesion: 0.28
Nodes (5): calculateFrameCrc(), MavlinkCrc, buildHeartbeat(), signedHeartbeat(), calculateCrcExtra()

### Community 75 - "WorkerSerialByteSource"
Cohesion: 0.07
Nodes (6): ByteCallback, IByteSource, ExternalByteSource, WebSocketByteSource, WebSocketLifecycleEvent, WorkerSerialByteSource

### Community 76 - "unit-display.ts"
Cohesion: 0.10
Nodes (35): toggleSetItem(), MessageMonitor(), formatValue(), toggleExpanded(), MessageMonitorProps, CUSTOM_VERSION_FIELDS, formatAutopilotVersionField(), formatCustomVersion() (+27 more)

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
Cohesion: 0.05
Nodes (35): executablePath, gcs, goOffline(), isLocal(), MAPS_INSTALLED, NOT_MAP_TRAFFIC, ROOT, RFC-6455 (+27 more)

### Community 84 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, jsx, jsxImportSource, module, moduleResolution (+6 more)

### Community 85 - "ParserState"
Cohesion: 0.13
Nodes (15): ParserState, ReadingCompatFlags, ReadingComponentId, ReadingCrcHigh, ReadingCrcLow, ReadingIncompatFlags, ReadingLength, ReadingMessageIdHigh (+7 more)

### Community 86 - "build_batch_labels.py"
Cohesion: 0.20
Nodes (6): build(), canonical_bounds(), convert_annotation(), main(), source_key(), BatchLabelTests

### Community 87 - "select_candidates.py"
Cohesion: 0.25
Nodes (9): build_outputs(), candidates(), _file_metadata(), _locator(), main(), select(), _size(), token() (+1 more)

### Community 88 - "check-package.cjs"
Cohesion: 0.29
Nodes (6): ALLOWED, APP, checkPackage(), { join, relative, sep }, { readdirSync }, SAMPLE

### Community 89 - "Toolbar.tsx"
Cohesion: 0.09
Nodes (30): ConnectPanel(), apply(), chooseTab(), ConnectPanelProps, MUTED, TABS, ModeToggle(), PauseIcon() (+22 more)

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
Cohesion: 0.12
Nodes (19): PlotTabBar(), cancelRename(), commitRename(), handleAdd(), handleDelete(), handleDoubleClick(), handleDrop(), handleInputKeyDown() (+11 more)

### Community 98 - "Quick Start"
Cohesion: 0.25
Nodes (8): 1. Connecting with USB, 2. Launching with UDP (e.g. ArduPilot / SITL / PX4 Simulator), 3. Launching with Simulated / Fake Heartbeat Telemetry, 4. Who may connect, 5. Command-line Options, AeroVane MAVLink Bridges, Features, Quick Start

### Community 100 - "worker-controller.ts"
Cohesion: 0.11
Nodes (30): MessageStats, StatsCallback, encodeTlogRecord(), controller, appendPacketToLog(), flushLogChunk(), flushPendingLogChunk(), INITIAL_LOG_STATE (+22 more)

### Community 102 - "Telemetry source compatibility"
Cohesion: 0.33
Nodes (5): ArduPilot DataFlash, Compatibility policy, MAVLink live and `.tlog`, PX4 ULog, Telemetry source compatibility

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
Cohesion: 0.12
Nodes (8): Trees, balanced_features(), main(), robust_reference(), round_floats(), source_balanced_weights(), train_classifier(), train_family()

### Community 109 - "UAV-SEAD label-fitness and leakage review"
Cohesion: 0.29
Nodes (6): Admission rules, Finding, Gate decision, Leakage controls, Pilot mapping, UAV-SEAD label-fitness and leakage review

### Community 110 - "eslint"
Cohesion: 0.40
Nodes (4): eslint@10.12.0, typescript-eslint@8.71.2, eslint, typescript-eslint

### Community 111 - "download_authorized_batch.py"
Cohesion: 0.15
Nodes (6): main(), validate_private_mapping(), PilotAuthorizationTests, main(), validate_authorization(), validate_proposal_binding()

### Community 112 - "feature_request.md"
Cohesion: 0.33
Nodes (5): Additional Context, Alternatives Considered, Problem, Proposed Solution, Summary

### Community 113 - "FrameResult"
Cohesion: 0.50
Nodes (4): FrameResult, CrcError, Emitted, UnknownMessage

### Community 114 - "StatusTextLog.tsx"
Cohesion: 0.22
Nodes (12): SEVERITY_COLORS, SEVERITY_LABELS, StatusTextLog(), addStatusTextEntry(), clearEmitter, clearStatusTextEntries(), entries, entryEmitter (+4 more)

### Community 115 - "📊 AeroVane Saved Log Analyzer"
Cohesion: 0.40
Nodes (5): 📊 AeroVane Saved Log Analyzer, Features, Files, License, Run and test

### Community 116 - "smart-offline.mjs"
Cohesion: 0.26
Nodes (20): installSatelliteForRegion(), readManifest(), writeManifest(), checkSmartUpdates(), clamp(), configureSmartOffline(), covers(), DEFAULTS (+12 more)

### Community 117 - "settings-service.ts"
Cohesion: 0.22
Nodes (13): idb-keyval@^6.2.2, handleSelectTab(), flushSettings(), LEGACY_DIALECT_KEYS, LEGACY_SETTINGS_KEYS, loadSettings(), migrateMapLayer, PersistedDialect (+5 more)

### Community 118 - "ConnectionManager"
Cohesion: 0.16
Nodes (3): ConnectionManager, ConnectionConfig, ConnectionStatus

### Community 119 - "MavDeckPage"
Cohesion: 0.18
Nodes (4): MavDeckPage, openLiveMap(), viewports, @playwright/test

### Community 120 - "v3 fault models: results (2027-01-01)"
Cohesion: 0.50
Nodes (3): 5-fold comparison (every flight scored by a model that never saw its group), Locked multicopter test (scored once, 2027-01-01), v3 fault models: results (2027-01-01)

### Community 121 - "Cnn"
Cohesion: 0.21
Nodes (4): Cnn, network(), __init__(), Residual

### Community 122 - "use-bootstrap.ts"
Cohesion: 0.22
Nodes (7): AppContentProps, BootstrapResult, useBootstrap(), logDebugInfo(), RuntimeServices, bindSessionState(), loadDialect()

### Community 123 - "typing"
Cohesion: 0.26
Nodes (4): decide(), main(), DecideTest, entry()

### Community 125 - "PULL_REQUEST_TEMPLATE.md"
Cohesion: 0.50
Nodes (3): Notes, Summary, Verification

### Community 126 - "parseTlogBytes"
Cohesion: 0.80
Nodes (4): detectLittleEndian(), findNextRecord(), parsePacketLength(), parseTlogBytes()

### Community 127 - "solid-js-augment.d.ts"
Cohesion: 0.50
Nodes (3): ExplicitProperties, JSX, solid-js

### Community 135 - "live-viewer/package.json"
Cohesion: 0.12
Nodes (19): author, bugs, url, dependencies, gridstack@^12.4.2, solid-js@1.9.17, uplot@^1.6.32, xz-decompress@^0.2.3 (+11 more)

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
Cohesion: 0.09
Nodes (18): AeroVane training data, Available but not used yet, Used by `pipeline/prepare_flights.py`, Data admission, ML data governance policy, Privacy and consent, Retention and deletion, Roles and approval (+10 more)

### Community 154 - "extract-windows.ts"
Cohesion: 0.09
Nodes (29): explain(), FAULT_NAMES, FAULT_TYPES, FaultModelDetector, FEATURE_LABELS, Score, applyIsotonic(), boostedProbabilities() (+21 more)

### Community 161 - "serial-session-controller.ts"
Cohesion: 0.10
Nodes (28): BAUD_PROBE_ORDER, BaudRate, AutoConnectStartConfig, StatusCallback, WebSerialConnectConfig, getSerialPortIdentity(), matchesSerialPortIdentity(), SerialPortInfoWithSerial (+20 more)

### Community 165 - "use-parameters.test.ts"
Cohesion: 0.27
Nodes (6): ParamDef, ParamValueOption, RawParam, RawParamsFile, buildParamGroups(), deriveFallbackParamGroupName()

## Knowledge Gaps
- **21 isolated node(s):** `WaitingForStx`, `ReadingLength`, `ReadingIncompatFlags`, `ReadingCompatFlags`, `ReadingSequence` (+16 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1005 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **21 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `🛸 AeroVane` connect `🛸 AeroVane` to `ml/README.md`?**
  _High betweenness centrality (0.211) - this node is a cross-community bridge._
- **What connects `WaitingForStx`, `ReadingLength`, `ReadingIncompatFlags` to the rest of the system?**
  _21 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `experiment.py` be split into smaller, more focused modules?**
  _Cohesion score 0.12903225806451613 - nodes in this community are weakly interconnected._
- **Why does `🛠️ Development` connect `🛸 AeroVane` to `build_batch_labels.py`?**
  _High betweenness centrality (0.207) - this node is a cross-community bridge._
- **Should `with` be split into smaller, more focused modules?**
  _Cohesion score 0.051207729468599035 - nodes in this community are weakly interconnected._
- **Why does `build()` connect `build_batch_labels.py` to `🛸 AeroVane`?**
  _High betweenness centrality (0.206) - this node is a cross-community bridge._
- **Should `use-parameters.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14624505928853754 - nodes in this community are weakly interconnected._