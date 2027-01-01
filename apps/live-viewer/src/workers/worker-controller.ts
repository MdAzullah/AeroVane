/**
 * WorkerController — encapsulates all MAVLink worker state and logic.
 *
 * Extracted from mavlink-worker.ts so the entire command dispatch,
 * pipeline lifecycle, and serial management can be tested without
 * a real Web Worker environment.
 *
 * The worker file is reduced to a thin shell:
 *   const controller = new WorkerController(postEvent);
 *   self.onmessage = (e) => void controller.handleCommand(e.data);
 */

import { MavlinkMetadataRegistry } from '../mavlink/registry';
import { MavlinkFrameBuilder } from '../mavlink/frame-builder';
import {
  SpoofByteSource,
  ExternalByteSource,
  GenericMessageTracker,
  TimeSeriesDataManager,
  MavlinkService,
} from '../services';
import { ParameterManager } from '../services/parameter-manager';
import { MetadataFtpDownloader } from '../services/metadata-ftp-downloader';
import { WorkerSerialByteSource } from '../services/worker-serial-byte-source';
import { WebSocketByteSource } from '../services/websocket-byte-source';
import { SerialProbeService } from '../services/serial-probe-service';
import type { SerialPortIdentity } from '../services/serial-probe-service';
import type { BaudRate } from '../services/baud-rates';
import { getSerialPortIdentity, matchesSerialPortIdentity } from '../services/serial-port-identity';
import type { WorkerCommand, WorkerEvent, FtpMetadataProgressEvent } from './worker-protocol';
import { PROBE_TIMEOUT_MS } from '../services/baud-rates';
import {
  INITIAL_LOG_STATE,
  appendPacketToLog,
  flushPendingLogChunk,
  stopLogSession,
  type LogState,
} from './mavlink-worker-log';
import {
  batchProcessPackets,
  clearMainThreadTelemetryState,
  clearStatusTextAssembly,
  forwardStatusText,
  postUpdateFromManager,
  serializeStats,
  type StatusTextAssemblyState,
} from './mavlink-worker-pipeline-helpers';
import { ThroughputMonitor } from './throughput-monitor';
import { DataActivityMonitor } from './data-activity-monitor';
import {
  createCommunicationWatchdogSample,
  createDefaultFaultDetectors,
  FaultDetectionEngine,
  MavlinkTelemetryNormalizer,
} from '../analysis';
import { VehicleLock } from '../mavlink/vehicle-lock';
import type { MavlinkMessage } from '../mavlink/decoder';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PostEventFn = (event: WorkerEvent, transfer?: Transferable[]) => void;

interface PipelineState {
  service: MavlinkService | null;
  spoofSource: SpoofByteSource | null;
  externalSource: ExternalByteSource | null;
  websocketSource: WebSocketByteSource | null;
  tracker: GenericMessageTracker | null;
  timeseriesManager: TimeSeriesDataManager | null;
  bufferCapacity: number;
  interestedFields: Set<string>;
  lastAvailableFieldsSignature: string;
  statsUnsub: (() => void) | null;
  updateUnsub: (() => void) | null;
  statustextUnsub: (() => void) | null;
  packetUnsub: (() => void) | null;
  paramMessageUnsub: (() => void) | null;
  ftpMessageUnsub: (() => void) | null;
  analysisMessageUnsub: (() => void) | null;
  statusTextAssembly: StatusTextAssemblyState;
}

interface SerialState {
  serialSource: WorkerSerialByteSource | null;
  probeService: SerialProbeService | null;
  autoConnectConfig: { autoBaud: boolean; manualBaudRate: BaudRate; lastPortIdentity: SerialPortIdentity | null; lastBaudRate: BaudRate | null } | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  logGraceTimer: ReturnType<typeof setTimeout> | null;
  suspendedForLog: boolean;
  suspendedStatus: 'connected' | 'no_data' | null;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_BUFFER_CAPACITY = 2000;
const NO_DATA_TIMEOUT_MS = 30_000;
const GCS_SYSTEM_ID = 255;
/**
 * MAV_COMP_ID_USER18. A GCS on the same link is 255/190; with its ID the drone's
 * file transfer replies to one program would also be taken by the other.
 */
const GCS_COMPONENT_ID = 42;
const LOG_FLUSH_INTERVAL_MS = 1000;
const LOG_FLUSH_BYTES = 256 * 1024;
const LOG_GRACE_PERIOD_MS = 30_000;
/** Commands that create or tear down the data source run strictly one after another. */
const LIFECYCLE_COMMANDS: ReadonlySet<WorkerCommand['type']> = new Set([
  'init', 'connect', 'disconnect', 'suspendLiveForLog', 'resumeSuspendedLive', 'unloadLog',
  'loadLog', 'connectSerial', 'startAutoConnect', 'stopAutoConnect', 'portsChanged',
]);
/** Commands that replace the current source: late callbacks of an older one must stay silent. */
const SUPERSEDING_COMMANDS: ReadonlySet<WorkerCommand['type']> = new Set([
  'connect', 'disconnect', 'unloadLog', 'loadLog', 'connectSerial',
]);

// ---------------------------------------------------------------------------
// Pure utility
// ---------------------------------------------------------------------------

/** Find a previously-granted serial port by its USB identity. */
export function findPortByIdentity(ports: SerialPort[], identity: SerialPortIdentity | null): SerialPort | null {
  if (ports.length === 0) return null;
  if (!identity) return ports[0];
  for (const port of ports) {
    if (matchesSerialPortIdentity(port, identity)) {
      return port;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// WorkerController
// ---------------------------------------------------------------------------

/** A GCS's own file transfers pass by on a shared link; some firmware leaves the component at 0. */
function isForUs(msg: MavlinkMessage): boolean {
  const component = msg.values['target_component'];
  return msg.values['target_system'] === GCS_SYSTEM_ID && (component === GCS_COMPONENT_ID || component === 0);
}

export class WorkerController {
  private readonly postEvent: PostEventFn;

  // Persistent state (survives connections)
  private registry: MavlinkMetadataRegistry | null = null;
  private frameBuilder: MavlinkFrameBuilder | null = null;

  // Connection state
  private paramManager: ParameterManager | null = null;
  private metadataDownloader: MetadataFtpDownloader | null = null;
  private sendSequence = 0;
  private readonly vehicle = new VehicleLock(
    (target, previous) => {
      if (previous) this.paramManager?.cancelSet('The drone on this link changed. Nothing more was sent.');
      if (previous && previous.systemId !== target.systemId) {
        this.telemetryNormalizer.reset();
        this.faultEngine.reset();
        this.postEvent({ type: 'faultReset' });
        this.postLinkNote(`Now showing drone ${target.systemId}. Drone ${previous.systemId} stopped sending.`);
      }
      // Parameters asked for before the first heartbeat, or read from the previous drone.
      if (this.paramManager?.isRequested) this.paramManager.requestAll();
    },
    (systemId, target) => this.postLinkNote(
      `Drone ${systemId} is also on this link. Showing only drone ${target.systemId}.`,
    ),
  );
  private lifecycleQueue: Promise<void> = Promise.resolve();
  private lifecycleGeneration = 0;
  private serialConnectAbort: AbortController | null = null;

  // Sub-states
  private readonly pipeline: PipelineState = {
    service: null,
    spoofSource: null,
    externalSource: null,
    websocketSource: null,
    tracker: null,
    timeseriesManager: null,
    bufferCapacity: DEFAULT_BUFFER_CAPACITY,
    interestedFields: new Set(),
    lastAvailableFieldsSignature: '',
    statsUnsub: null,
    updateUnsub: null,
    statustextUnsub: null,
    packetUnsub: null,
    paramMessageUnsub: null,
    ftpMessageUnsub: null,
    analysisMessageUnsub: null,
    statusTextAssembly: { partials: new Map() },
  };

  private readonly log: LogState = { ...INITIAL_LOG_STATE, chunkParts: [] };

  private readonly serial: SerialState = {
    serialSource: null,
    probeService: null,
    autoConnectConfig: null,
    reconnectTimer: null,
    logGraceTimer: null,
    suspendedForLog: false,
    suspendedStatus: null,
  };

  private readonly throughputMonitor: ThroughputMonitor;
  private readonly dataActivityMonitor: DataActivityMonitor;
  private readonly faultEngine = new FaultDetectionEngine(createDefaultFaultDetectors());
  private readonly telemetryNormalizer = new MavlinkTelemetryNormalizer('live');
  private analysisWatchdogTimer: ReturnType<typeof setInterval> | null = null;

  constructor(postEvent: PostEventFn) {
    this.postEvent = postEvent;

    this.faultEngine.onFaultEvent(event => {
      this.postEvent({ type: 'faultEvent', event });
    });

    this.throughputMonitor = new ThroughputMonitor(bytesPerSec => {
      this.postEvent({ type: 'throughput', bytesPerSec });
    });

    this.dataActivityMonitor = new DataActivityMonitor(NO_DATA_TIMEOUT_MS, {
      onNoData: () => {
        if (!this.serial.serialSource?.isConnected && !this.pipeline.websocketSource?.isConnected) return;
        this.throughputMonitor.stop();
        stopLogSession(this.log, this.postEvent);
        this.postEvent({ type: 'statusChange', status: 'no_data' });
      },
      onDataResumed: () => {
        this.postEvent({ type: 'statusChange', status: 'connected' });
      },
    });
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * The worker posts commands without waiting for the previous one. Lifecycle
   * commands are queued so that, e.g., connect then disconnect always ends
   * disconnected; a superseding command first cancels an in-flight serial probe
   * so it does not have to wait for it. Data commands (bytes, params) run at once.
   */
  handleCommand(msg: WorkerCommand): Promise<void> {
    if (!LIFECYCLE_COMMANDS.has(msg.type)) return this.runCommand(msg, this.lifecycleGeneration);
    if (SUPERSEDING_COMMANDS.has(msg.type)) {
      this.lifecycleGeneration += 1;
      this.serialConnectAbort?.abort();
    }
    const generation = this.lifecycleGeneration;
    const run = this.lifecycleQueue.then(() => this.runCommand(msg, generation));
    this.lifecycleQueue = run.catch(() => undefined);
    return run;
  }

  private isCurrent(generation: number): boolean {
    return generation === this.lifecycleGeneration;
  }

  private async runCommand(msg: WorkerCommand, generation: number): Promise<void> {
    switch (msg.type) {
      case 'init': {
        const registry = new MavlinkMetadataRegistry();
        try {
          registry.loadFromJsonString(msg.dialectJson);
        } catch (err) {
          // Without this the main thread's init() would wait forever.
          this.postEvent({ type: 'initFailed', message: `Invalid MAVLink dialect: ${err instanceof Error ? err.message : String(err)}` });
          return;
        }
        this.registry = registry;
        this.frameBuilder = new MavlinkFrameBuilder(this.registry);
        void this.reconnectWithCurrentSource();
        this.postEvent({ type: 'initComplete' });
        break;
      }

      case 'connect': {
        if (!this.registry) {
          this.postEvent({ type: 'error', message: 'Registry not initialized' });
          return;
        }

        this.cancelLogGraceTimer();
        await this.cleanupService();

        const { config } = msg;

        let source: SpoofByteSource | ExternalByteSource | WebSocketByteSource;
        if (config.type === 'spoof') {
          let metadataJson = '';
          try {
            const resp = await fetch(`${import.meta.env.BASE_URL}params.json`);
            if (resp.ok) metadataJson = await resp.text();
          } catch { /* spoof FTP will serve empty metadata */ }
          source = this.pipeline.spoofSource = new SpoofByteSource(
            this.registry, 1, 1, metadataJson, config.scenario, config.environment, config.flightProfile,
          );
        } else if (config.type === 'websocket') {
          source = this.pipeline.websocketSource = new WebSocketByteSource(config.url, event => {
            this.postEvent({ type: 'websocketDiagnostic', ...event, lastHeartbeatAt: this.vehicle.target?.lastHeartbeatMs ?? null });
            this.postEvent({ type: 'statusChange', status: event.state === 'reconnecting' ? 'reconnecting' : event.state === 'failed' ? 'error' : 'connected' });
          });
        } else {
          source = this.pipeline.externalSource = new ExternalByteSource((data) => {
            this.postEvent({ type: 'writeBytes', data });
          });
        }

        this.setupService(source);

        this.postEvent({ type: 'statusChange', status: 'connecting' });
        this.pipeline.service!.connect().then(() => {
          if (!this.isCurrent(generation)) return;
          this.throughputMonitor.start(source);
          this.postEvent({ type: 'statusChange', status: 'connected' });
        }).catch((err: Error) => {
          // A later command already replaced this source; do not tear down its successor.
          if (!this.isCurrent(generation)) return;
          void this.cleanupService();
          this.postEvent({ type: 'error', message: err.message });
          this.postEvent({ type: 'statusChange', status: 'error' });
        });
        break;
      }

      case 'disconnect': {
        this.cancelLogGraceTimer();
        this.vehicle.reset();
        await this.cleanupService();
        await this.cleanupSerial();
        this.telemetryNormalizer.setConnected(false);
        this.faultEngine.reset();
        this.postEvent({ type: 'faultReset' });
        clearMainThreadTelemetryState(this.pipeline, this.postEvent);
        this.postEvent({ type: 'statusChange', status: 'disconnected' });
        break;
      }

      case 'suspendLiveForLog': {
        this.cancelLogGraceTimer();
        await this.suspendLiveSerialForLog();
        break;
      }

      case 'resumeSuspendedLive': {
        this.cancelLogGraceTimer();
        await this.resumeSuspendedLiveSerial();
        break;
      }

      case 'unloadLog': {
        this.cancelLogGraceTimer();
        await this.cleanupService();
        this.faultEngine.reset();
        this.postEvent({ type: 'faultReset' });
        clearMainThreadTelemetryState(this.pipeline, this.postEvent);
        if (!this.serial.suspendedForLog) {
          this.postEvent({ type: 'statusChange', status: 'disconnected' });
        }
        break;
      }

      case 'pause':
      case 'resume':
        break;

      case 'bytes': {
        this.pipeline.externalSource?.emitBytes(msg.data);
        break;
      }

      case 'setInterestedFields': {
        this.pipeline.interestedFields = new Set(msg.fields);
        break;
      }

      case 'setBufferCapacity': {
        const nextCapacity = msg.bufferCapacity;
        const normalizedCapacity = Number.isFinite(nextCapacity)
          ? Math.max(1, Math.floor(nextCapacity))
          : DEFAULT_BUFFER_CAPACITY;
        if (normalizedCapacity === this.pipeline.bufferCapacity) break;
        this.pipeline.bufferCapacity = normalizedCapacity;
        void this.reconnectWithCurrentSource();
        break;
      }

      case 'loadLog': {
        if (!this.registry) {
          this.postEvent({ type: 'error', message: 'Registry not initialized' });
          return;
        }

        const { packets, timestamps, bufferCapacity: logCapacity } = msg;

        this.cancelLogGraceTimer();
        await this.cleanupService();
        this.faultEngine.reset();
        this.postEvent({ type: 'faultReset' });
        if (!this.serial.suspendedForLog) {
          await this.cleanupSerial();
        }
        clearMainThreadTelemetryState(this.pipeline, this.postEvent);
        if (!this.serial.suspendedForLog) {
          this.postEvent({ type: 'statusChange', status: 'disconnected' });
        }

        this.pipeline.bufferCapacity = logCapacity;

        this.pipeline.tracker = new GenericMessageTracker();
        this.pipeline.timeseriesManager = new TimeSeriesDataManager({ bufferCapacity: this.pipeline.bufferCapacity });
        this.postEvent({ type: 'faultAnalysisStarted', recordCount: packets.length });
        const logEngine = new FaultDetectionEngine(createDefaultFaultDetectors());
        const logNormalizer = new MavlinkTelemetryNormalizer('tlog');
        const faultTimeline = new Map<string, ReturnType<typeof logEngine.getActiveFaults>[number]>();
        let analyzedMessages = 0;
        let analysisStartedAtMs = Number.POSITIVE_INFINITY;
        let analysisEndedAtMs = Number.NEGATIVE_INFINITY;
        let previousTimestampMs: number | undefined;
        logEngine.onFaultEvent(event => {
          faultTimeline.set(event.fault.id, {
            ...event.fault,
            evidence: event.fault.evidence.map(item => ({ ...item })),
          });
        });
        batchProcessPackets(
          this.registry,
          this.pipeline.tracker,
          this.pipeline.timeseriesManager,
          packets,
          timestamps,
          this.postEvent,
          (message, timestampMs) => {
            if (previousTimestampMs !== undefined && timestampMs - previousTimestampMs > 1_000) {
              for (let tickMs = previousTimestampMs + 1_000; tickMs < timestampMs; tickMs += 1_000) {
                logEngine.processSample(createCommunicationWatchdogSample(
                  tickMs, 'tlog', logNormalizer.getFlightPhase(),
                ));
              }
            }
            const normalized = logNormalizer.normalize(message, timestampMs);
            if (normalized) logEngine.processSample(normalized);
            analyzedMessages += 1;
            analysisStartedAtMs = Math.min(analysisStartedAtMs, timestampMs);
            analysisEndedAtMs = Math.max(analysisEndedAtMs, timestampMs);
            previousTimestampMs = timestampMs;
          },
        );
        this.postEvent({
          type: 'faultAnalysisComplete',
          faults: Array.from(faultTimeline.values()),
          analyzedMessages,
          startedAtMs: Number.isFinite(analysisStartedAtMs) ? analysisStartedAtMs : 0,
          endedAtMs: Number.isFinite(analysisEndedAtMs) ? analysisEndedAtMs : 0,
        });

        let durationSec = 0;
        const allFields = this.pipeline.timeseriesManager.getAvailableFields();
        let minTs = Infinity;
        let maxTs = -Infinity;
        for (const field of allFields) {
          const buf = this.pipeline.timeseriesManager.getBuffer(field);
          if (!buf || buf.length === 0) continue;
          const [ts] = buf.toUplotData();
          if (ts.length > 0) {
            if (ts[0] < minTs) minTs = ts[0];
            if (ts[ts.length - 1] > maxTs) maxTs = ts[ts.length - 1];
          }
        }
        if (minTs < Infinity && maxTs > -Infinity) {
          durationSec = maxTs - minTs;
        }

        this.pipeline.interestedFields = new Set(allFields);
        postUpdateFromManager(this.pipeline, this.pipeline.timeseriesManager, this.postEvent);

        const statsMap = this.pipeline.tracker.getStats();
        // Override real-time frequency with log-based frequency.
        // Build a new map to avoid mutating the tracker's cached snapshot.
        const overriddenStats = new Map(statsMap);
        if (durationSec > 0) {
          for (const [name, stat] of overriddenStats) {
            overriddenStats.set(name, { ...stat, frequency: stat.count / durationSec });
          }
        }

        const stats = serializeStats(overriddenStats);
        this.postEvent({ type: 'stats', stats });
        this.postEvent({ type: 'loadComplete', stats, durationSec });
        break;
      }

      case 'connectSerial': {
        if (!this.registry) {
          this.postEvent({ type: 'error', message: 'Registry not initialized' });
          return;
        }

        await this.resetForSerialConnect();

        const { baudRate: serialBaudRate, autoDetectBaud, portIdentity, lastBaudRate: serialLastBaud } = msg;
        await this.connectSerialPort(serialBaudRate, autoDetectBaud, portIdentity, serialLastBaud, generation);
        break;
      }

      case 'startAutoConnect': {
        this.serial.autoConnectConfig = {
          autoBaud: msg.autoBaud,
          manualBaudRate: msg.manualBaudRate,
          lastPortIdentity: msg.lastPortIdentity,
          lastBaudRate: msg.lastBaudRate,
        };
        this.doStartAutoConnect();
        break;
      }

      case 'stopAutoConnect': {
        this.cancelLogGraceTimer();
        if (this.serial.reconnectTimer !== null) {
          clearTimeout(this.serial.reconnectTimer);
          this.serial.reconnectTimer = null;
        }
        const wasProbing = this.serial.probeService?.isProbing ?? false;
        this.stopActiveProbe();
        this.serial.autoConnectConfig = null;
        if (wasProbing) {
          this.postEvent({ type: 'statusChange', status: 'disconnected' });
        }
        break;
      }

      case 'portsChanged': {
        if (this.serial.autoConnectConfig && !this.serial.serialSource) {
          this.stopActiveProbe();
          this.doStartAutoConnect();
        }
        break;
      }

      case 'paramRequestAll': {
        this.paramManager?.requestAll();
        break;
      }

      case 'paramSet': {
        this.paramManager?.setValue(msg.paramId, msg.value, msg.readId);
        break;
      }

      case 'ftpDownloadMetadata': {
        if (!this.metadataDownloader) {
          this.postFtpMetadataProgress({
            level: 'error',
            stage: 'download:not-connected',
            message: 'Metadata download requested while no metadata downloader is available',
          });
          this.postEvent({ type: 'ftpMetadataError', error: 'Not connected' });
          break;
        }
        this.postFtpMetadataProgress({
          level: 'info',
          stage: 'download:requested',
          message: 'Metadata download requested from main thread',
        });
        this.metadataDownloader.download()
          .then(result => this.postEvent({ type: 'ftpMetadataResult', json: result.json, crcValid: result.crcValid }))
          .catch(err => {
            this.postFtpMetadataProgress({
              level: 'error',
              stage: 'download:error',
              message: err instanceof Error ? err.message : String(err),
            });
            this.postEvent({ type: 'ftpMetadataError', error: err instanceof Error ? err.message : String(err) });
          });
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Pipeline lifecycle
  // -------------------------------------------------------------------------

  private setupService(source: SpoofByteSource | ExternalByteSource | WorkerSerialByteSource | WebSocketByteSource): void {
    this.faultEngine.reset();
    this.postEvent({ type: 'faultReset' });
    this.telemetryNormalizer.reset();
    this.vehicle.reset();
    this.stopAnalysisWatchdog();
    this.pipeline.tracker = new GenericMessageTracker();
    this.pipeline.timeseriesManager = new TimeSeriesDataManager({ bufferCapacity: this.pipeline.bufferCapacity });
    this.pipeline.service = new MavlinkService(this.registry!, source, this.pipeline.tracker, this.pipeline.timeseriesManager,
      msg => this.vehicle.accept(msg, Date.now()));
    clearStatusTextAssembly(this.pipeline.statusTextAssembly);

    this.pipeline.statsUnsub = this.pipeline.tracker.onStats(stats => {
      this.postEvent({ type: 'stats', stats: serializeStats(stats) });
    });

    this.pipeline.updateUnsub = this.pipeline.timeseriesManager.onUpdate(() => {
      postUpdateFromManager(this.pipeline, this.pipeline.timeseriesManager!, this.postEvent);
    });

    this.pipeline.statustextUnsub = this.pipeline.service.onMessage(msg => {
      forwardStatusText(this.pipeline.statusTextAssembly, msg, Date.now(), this.postEvent);
    });

    this.pipeline.analysisMessageUnsub = this.pipeline.service.onMessage(msg => {
      const sample = this.telemetryNormalizer.normalize(msg, Date.now());
      if (sample) this.faultEngine.processSample(sample);
    });
    this.analysisWatchdogTimer = setInterval(() => {
      this.faultEngine.processSample(createCommunicationWatchdogSample(
        Date.now(), 'live', this.telemetryNormalizer.getFlightPhase(),
      ));
    }, 1_000);

    this.pipeline.packetUnsub = this.pipeline.service.onPacket((packet, timestampUs) => {
      if (this.serial.serialSource || this.pipeline.websocketSource) this.dataActivityMonitor.recordActivity();
      appendPacketToLog(this.log, packet, timestampUs, LOG_FLUSH_BYTES, LOG_FLUSH_INTERVAL_MS, this.postEvent);
    });

    this.paramManager = new ParameterManager(
      (name, values) => this.sendMavlinkMessage(name, values),
      () => this.getVehicleTarget(),
    );
    this.pipeline.paramMessageUnsub = this.pipeline.service.onMessage(msg => {
      if (this.vehicle.isTarget(msg)) this.paramManager?.handleMessage(msg);
    });
    this.paramManager.onStateChange(state => {
      this.postEvent({ type: 'paramState', state });
    });
    this.paramManager.onSetResult(result => {
      this.postEvent({ type: 'paramSetResult', result });
    });

    this.metadataDownloader = new MetadataFtpDownloader(
      (name, values) => this.sendMavlinkMessage(name, values),
      () => this.getVehicleTarget(),
      progress => { this.postEvent({ type: 'ftpMetadataProgress', progress }); },
    );
    this.pipeline.ftpMessageUnsub = this.pipeline.service.onMessage(msg => {
      if (msg.name === 'FILE_TRANSFER_PROTOCOL' && this.vehicle.isTarget(msg) && isForUs(msg)) {
        this.metadataDownloader?.handleMessage(msg);
      }
    });
  }

  private resetPipelineConnection(): void {
    this.stopAnalysisWatchdog();
    this.pipeline.service = null;
    this.pipeline.spoofSource = null;
    this.pipeline.externalSource = null;
    this.pipeline.websocketSource = null;
    this.pipeline.tracker = null;
    this.pipeline.timeseriesManager = null;
    this.pipeline.lastAvailableFieldsSignature = '';
    this.pipeline.statsUnsub = null;
    this.pipeline.updateUnsub = null;
    this.pipeline.statustextUnsub = null;
    this.pipeline.packetUnsub = null;
    this.pipeline.paramMessageUnsub = null;
    this.pipeline.ftpMessageUnsub = null;
    this.pipeline.analysisMessageUnsub = null;
    this.paramManager?.dispose();
    this.paramManager = null;
    this.metadataDownloader?.dispose();
    this.metadataDownloader = null;
  }

  private releasePipelineSubscriptions(): void {
    this.pipeline.statsUnsub?.();
    this.pipeline.updateUnsub?.();
    this.pipeline.statustextUnsub?.();
    this.pipeline.packetUnsub?.();
    this.pipeline.paramMessageUnsub?.();
    this.pipeline.ftpMessageUnsub?.();
    this.pipeline.analysisMessageUnsub?.();
    this.pipeline.statsUnsub = null;
    this.pipeline.updateUnsub = null;
    this.pipeline.statustextUnsub = null;
    this.pipeline.packetUnsub = null;
    this.pipeline.paramMessageUnsub = null;
    this.pipeline.ftpMessageUnsub = null;
    this.pipeline.analysisMessageUnsub = null;
  }

  private stopAnalysisWatchdog(): void {
    if (this.analysisWatchdogTimer !== null) {
      clearInterval(this.analysisWatchdogTimer);
      this.analysisWatchdogTimer = null;
    }
  }

  /** Awaited inside the lifecycle queue; a superseding command aborts it. */
  private async connectSerialPort(
    serialBaudRate: BaudRate,
    autoDetectBaud: boolean,
    portIdentity: SerialPortIdentity | null,
    serialLastBaud: BaudRate | null,
    generation: number,
  ): Promise<void> {
    const abort = new AbortController();
    this.serialConnectAbort = abort;
    // A command that arrived while this one was still queued could not abort it yet.
    if (!this.isCurrent(generation)) abort.abort();
    try {
      const port = findPortByIdentity(await navigator.serial.getPorts(), portIdentity);
      if (abort.signal.aborted || !this.isCurrent(generation)) return;
      if (!port) {
        this.postEvent({ type: 'statusChange', status: 'disconnected' });
        return;
      }

      if (autoDetectBaud) {
        const probeService = new SerialProbeService(this.registry!);
        this.serial.probeService = probeService;

        this.postEvent({ type: 'statusChange', status: 'probing' });

        try {
          const result = await probeService.probeSinglePort(port, {
            autoBaud: true,
            manualBaudRate: serialBaudRate,
            lastBaudRate: serialLastBaud,
            onStatus: (s) => this.postEvent({ type: 'probeStatus', status: s }),
          }, abort.signal);

          if (abort.signal.aborted || !this.isCurrent(generation)) {
            this.postEvent({ type: 'probeStatus', status: null });
          } else if (result) {
            await this.completeSerialConnect(result.port, result.baudRate, { clearProbeStatus: true });
          } else {
            this.postEvent({ type: 'probeStatus', status: null });
            this.postEvent({ type: 'statusChange', status: 'disconnected' });
          }
        } catch (err) {
          if (!abort.signal.aborted) await this.failSerialConnect('disconnected', err);
        }
      } else {
        try {
          await this.completeSerialConnect(port, serialBaudRate);
        } catch (err) {
          if (!abort.signal.aborted) await this.failSerialConnect('error', err);
        }
      }
    } catch (err) {
      this.postEvent({ type: 'error', message: err instanceof Error ? err.message : String(err) });
      this.postEvent({ type: 'statusChange', status: 'error' });
    } finally {
      if (this.serialConnectAbort === abort) this.serialConnectAbort = null;
    }
  }

  private async resetPipeline(options: { disconnectSource?: boolean } = {}): Promise<void> {
    const timeseriesManager = this.pipeline.timeseriesManager;

    if (this.pipeline.service) {
      if (options.disconnectSource) {
        await this.pipeline.service.disconnect();
      } else {
        this.pipeline.service.detach();
      }
    }

    this.releasePipelineSubscriptions();
    this.resetPipelineConnection();
    timeseriesManager?.dispose();
  }

  private async cleanupService(): Promise<void> {
    this.dataActivityMonitor.reset();
    this.throughputMonitor.stop();
    await this.resetPipeline({ disconnectSource: true });
  }

  private async reconnectWithCurrentSource(): Promise<void> {
    if (!this.registry) return;
    const source = this.pipeline.spoofSource ?? this.pipeline.externalSource ?? this.pipeline.websocketSource ?? this.serial.serialSource;
    if (!source) return;

    this.dataActivityMonitor.clearTimer();
    this.throughputMonitor.stop();
    await this.resetPipeline({ disconnectSource: false });
    clearMainThreadTelemetryState(this.pipeline, this.postEvent);

    this.setupService(source);

    try {
      if (source === this.serial.serialSource) {
        this.pipeline.service?.attach();
        this.throughputMonitor.start(source);
        if (!this.dataActivityMonitor.isIdle) {
          this.dataActivityMonitor.resetTimer();
        }
        this.postEvent({ type: 'statusChange', status: this.dataActivityMonitor.isIdle ? 'no_data' : 'connected' });
      } else {
        if (source.isConnected) {
          this.pipeline.service?.attach();
        } else {
          await this.pipeline.service?.connect();
        }
        this.throughputMonitor.start(source);
      }
    } catch (err) {
      await this.cleanupService();
      this.postEvent({ type: 'error', message: err instanceof Error ? err.message : String(err) });
      this.postEvent({ type: 'statusChange', status: 'error' });
    }
  }

  // -------------------------------------------------------------------------
  // Serial lifecycle
  // -------------------------------------------------------------------------

  private async cleanupSerial(options?: { preserveAutoConnect?: boolean }): Promise<void> {
    await this.serial.serialSource?.disconnect();
    this.serial.serialSource = null;
    this.stopActiveProbe();
    this.dataActivityMonitor.reset();
    this.serial.suspendedForLog = false;
    this.serial.suspendedStatus = null;
    if (!options?.preserveAutoConnect) {
      this.serial.autoConnectConfig = null;
    }
    if (this.serial.reconnectTimer !== null) {
      clearTimeout(this.serial.reconnectTimer);
      this.serial.reconnectTimer = null;
    }
    if (this.serial.logGraceTimer !== null) {
      clearTimeout(this.serial.logGraceTimer);
      this.serial.logGraceTimer = null;
    }
  }

  private async resetForSerialConnect(): Promise<void> {
    this.cancelLogGraceTimer();
    await this.cleanupService();
    await this.cleanupSerial();
  }

  private stopActiveProbe(): void {
    this.serial.probeService?.stopProbing();
    this.serial.probeService = null;
  }

  private async suspendLiveSerialForLog(): Promise<void> {
    if (!this.serial.serialSource || !this.pipeline.service) return;

    this.serial.suspendedForLog = true;
    this.serial.suspendedStatus = this.dataActivityMonitor.isIdle ? 'no_data' : 'connected';
    this.dataActivityMonitor.reset();
    this.throughputMonitor.stop();
    this.pipeline.service.detach();
    await this.serial.serialSource.suspend();
    this.releasePipelineSubscriptions();
    this.resetPipelineConnection();
    clearMainThreadTelemetryState(this.pipeline, this.postEvent);
  }

  private async resumeSuspendedLiveSerial(): Promise<void> {
    if (!this.registry || !this.serial.serialSource || !this.serial.suspendedForLog) return;

    await this.cleanupService();
    clearMainThreadTelemetryState(this.pipeline, this.postEvent);

    this.serial.suspendedForLog = false;
    this.dataActivityMonitor.idle = this.serial.suspendedStatus === 'no_data';
    const resumeStatus = this.serial.suspendedStatus ?? 'connected';
    this.serial.suspendedStatus = null;

    this.setupService(this.serial.serialSource);
    this.serial.serialSource.resumeAttached();
    this.pipeline.service!.attach();
    this.throughputMonitor.start(this.serial.serialSource);

    if (resumeStatus === 'connected') {
      this.dataActivityMonitor.resetTimer();
    } else {
      this.dataActivityMonitor.clearTimer();
    }

    this.postEvent({ type: 'statusChange', status: resumeStatus });
  }

  private async handleSerialDisconnect(): Promise<void> {
    const source = this.serial.serialSource;
    this.serial.serialSource = null;

    if (source) {
      await source.disconnect();
    }

    if (this.serial.logGraceTimer !== null) {
      clearTimeout(this.serial.logGraceTimer);
      this.serial.logGraceTimer = null;
    }

    if (this.serial.autoConnectConfig && this.log.sessionId) {
      flushPendingLogChunk(this.log, this.postEvent);
      this.serial.logGraceTimer = setTimeout(() => {
        this.serial.logGraceTimer = null;
        stopLogSession(this.log, this.postEvent);
      }, LOG_GRACE_PERIOD_MS);
    } else {
      stopLogSession(this.log, this.postEvent);
    }

    await this.cleanupService();

    this.postEvent({ type: 'statusChange', status: 'disconnected' });
    this.postEvent({ type: 'stats', stats: {} });

    if (this.serial.autoConnectConfig) {
      this.serial.reconnectTimer = setTimeout(() => {
        this.serial.reconnectTimer = null;
        this.doStartAutoConnect();
      }, 2000);
    }
  }

  private async failSerialConnect(status: 'disconnected' | 'error', err?: unknown): Promise<void> {
    this.cancelLogGraceTimer();
    await this.cleanupService();
    await this.cleanupSerial();
    if (err) {
      this.postEvent({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    this.postEvent({ type: 'probeStatus', status: null });
    this.postEvent({ type: 'statusChange', status });
  }

  private async completeSerialConnect(
    port: SerialPort,
    baudRate: BaudRate,
    options?: { clearProbeStatus?: boolean },
  ): Promise<void> {
    this.stopActiveProbe();
    this.dataActivityMonitor.reset();
    this.serial.serialSource = new WorkerSerialByteSource(port, baudRate, () => void this.handleSerialDisconnect());
    this.setupService(this.serial.serialSource);
    await this.pipeline.service!.connect();
    this.throughputMonitor.start(this.serial.serialSource);
    await this.waitForFirstDecodedMessage();
    this.dataActivityMonitor.resetTimer();
    this.postEvent({ type: 'statusChange', status: 'connected' });
    this.postEvent({ type: 'serialConnected', baudRate, portIdentity: getSerialPortIdentity(port) });
    if (options?.clearProbeStatus) {
      this.postEvent({ type: 'probeStatus', status: null });
    }
  }

  private waitForFirstDecodedMessage(timeoutMs = PROBE_TIMEOUT_MS): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (!this.pipeline.service) {
        reject(new Error('MAVLink service not initialized'));
        return;
      }

      const timeout = setTimeout(() => {
        unsub();
        reject(new Error('No decoded MAVLink packet received on the live serial connection'));
      }, timeoutMs);

      const unsub = this.pipeline.service.onMessage(() => {
        clearTimeout(timeout);
        unsub();
        resolve();
      });
    });
  }

  private doStartAutoConnect(): void {
    if (!this.registry) return;
    if (this.serial.serialSource) return;

    if (this.serial.reconnectTimer !== null) {
      clearTimeout(this.serial.reconnectTimer);
      this.serial.reconnectTimer = null;
    }

    this.stopActiveProbe();

    this.serial.probeService = new SerialProbeService(this.registry);

    this.postEvent({ type: 'statusChange', status: 'probing' });

    const config = this.serial.autoConnectConfig;
    if (!config) return;

    this.serial.probeService.startProbing({
      autoBaud: config.autoBaud,
      manualBaudRate: config.manualBaudRate,
      lastPortIdentity: config.lastPortIdentity,
      lastBaudRate: config.lastBaudRate,
      onResult: (result) => {
        if (this.serial.logGraceTimer !== null) {
          clearTimeout(this.serial.logGraceTimer);
          this.serial.logGraceTimer = null;
        }
        void this.completeSerialConnect(result.port, result.baudRate, { clearProbeStatus: true }).catch(err => {
          void (async () => {
            this.cancelLogGraceTimer();
            await this.cleanupService();
            await this.cleanupSerial({ preserveAutoConnect: true });
            this.postEvent({ type: 'error', message: err instanceof Error ? err.message : String(err) });
            this.postEvent({ type: 'statusChange', status: 'error' });
          })();
        });
      },
      onStatus: (status) => {
        this.postEvent({ type: 'probeStatus', status });
      },
    });
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private cancelLogGraceTimer(): void {
    if (this.serial.logGraceTimer !== null) {
      clearTimeout(this.serial.logGraceTimer);
      this.serial.logGraceTimer = null;
    }
    stopLogSession(this.log, this.postEvent);
  }

  private sendMavlinkMessage(
    messageName: string,
    values: Record<string, number | string | number[]>,
  ): void {
    const source = this.serial.serialSource ?? this.pipeline.externalSource ?? this.pipeline.websocketSource ?? this.pipeline.spoofSource;
    // Never guess which drone is meant; PARAM/FTP retry once its first heartbeat is in.
    if (!source || !this.frameBuilder || !this.vehicle.target) return;
    const frame = this.frameBuilder.buildFrame({
      messageName,
      values,
      systemId: GCS_SYSTEM_ID,
      componentId: GCS_COMPONENT_ID,
      sequence: this.sendSequence++ & 0xFF,
    });
    // Sends fail while a link reconnects; PARAM/FTP retry on their own timers.
    source.write(frame).catch(error => {
      console.warn(`[worker] ${messageName} not sent:`, error instanceof Error ? error.message : error);
    });
  }

  /** Component 0 addresses nobody in particular; sends are dropped while no drone is known. */
  private getVehicleTarget(): { systemId: number; componentId: number } {
    return this.vehicle.target ?? { systemId: 0, componentId: 0 };
  }

  private postLinkNote(text: string): void {
    this.postEvent({ type: 'statustext', severity: 5, text: `AeroVane: ${text}`, timestamp: Date.now() });
  }

  private postFtpMetadataProgress(progress: FtpMetadataProgressEvent): void {
    this.postEvent({ type: 'ftpMetadataProgress', progress });
  }
}
