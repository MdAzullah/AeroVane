/**
 * Main-thread bridge to the MAVLink Web Worker.
 *
 * Provides a clean API for the UI to interact with the worker.
 * Translates postMessage calls into typed callbacks.
 */

import { EventEmitter } from '../core';
import type { MessageStats } from './message-tracker';
import type { LogSessionChunk, LogSessionEnd, LogSessionStart } from './tlog-service';
import { logDebugError } from './debug-console';
import type {
  WorkerCommand,
  WorkerEvent,
  ConnectionConfig,
  ConnectionStatus,
  FtpMetadataProgressEvent,
} from '../workers/worker-protocol';
import type { SerialPortIdentity } from './serial-probe-service';
import type { BaudRate } from './baud-rates';
import type { ParameterStateSnapshot, ParamSetResult } from './parameter-types';
import type { FaultEvent, FaultRecord } from '../analysis';

// Re-export protocol types so existing consumers don't need to change imports.
export type { ConnectionConfig, ConnectionStatus } from '../workers/worker-protocol';
export type { FtpMetadataProgressEvent } from '../workers/worker-protocol';

export interface StatusTextEntry {
  severity: number;
  text: string;
  timestamp: number;
}

type StatsCallback = (stats: Map<string, MessageStats>) => void;
type UpdateCallback = (buffers: Map<string, { timestamps: Float64Array; values: Float64Array }>) => void;
type AvailableFieldsCallback = (fields: string[]) => void;
type StatusCallback = (status: ConnectionStatus) => void;
type StatusTextCallback = (entry: StatusTextEntry) => void;
type LogSessionStartCallback = (meta: LogSessionStart) => void;
type LogChunkCallback = (chunk: LogSessionChunk) => void;
type LogSessionEndCallback = (meta: LogSessionEnd) => void;
type LoadCompleteCallback = (data: { stats: Map<string, MessageStats>; durationSec: number }) => void;

export class MavlinkWorkerBridge {
  private worker: Worker;
  private readonly statsEmitter = new EventEmitter<StatsCallback>();
  private readonly updateEmitter = new EventEmitter<UpdateCallback>();
  private readonly availableFieldsEmitter = new EventEmitter<AvailableFieldsCallback>();
  private readonly statusEmitter = new EventEmitter<StatusCallback>();
  private readonly statustextEmitter = new EventEmitter<StatusTextCallback>();
  private readonly logSessionStartEmitter = new EventEmitter<LogSessionStartCallback>();
  private readonly logChunkEmitter = new EventEmitter<LogChunkCallback>();
  private readonly logSessionEndEmitter = new EventEmitter<LogSessionEndCallback>();
  private readonly loadCompleteEmitter = new EventEmitter<LoadCompleteCallback>();
  private readonly probeStatusEmitter = new EventEmitter<(status: string | null) => void>();
  private readonly serialConnectedEmitter = new EventEmitter<(info: { baudRate: BaudRate; portIdentity: SerialPortIdentity | null }) => void>();
  private readonly throughputEmitter = new EventEmitter<(bytesPerSec: number) => void>();
  private readonly paramStateEmitter = new EventEmitter<(state: ParameterStateSnapshot) => void>();
  private readonly paramSetResultEmitter = new EventEmitter<(result: ParamSetResult) => void>();
  private readonly ftpMetadataResultEmitter = new EventEmitter<(json: string, crcValid: boolean) => void>();
  private readonly ftpMetadataErrorEmitter = new EventEmitter<(error: string) => void>();
  private readonly ftpMetadataProgressEmitter = new EventEmitter<(progress: FtpMetadataProgressEvent) => void>();
  private readonly writeBytesEmitter = new EventEmitter<(data: Uint8Array) => void>();
  private readonly faultEventEmitter = new EventEmitter<(event: FaultEvent) => void>();
  private readonly faultResetEmitter = new EventEmitter<() => void>();
  private readonly faultAnalysisStartedEmitter = new EventEmitter<(recordCount: number) => void>();
  private readonly faultAnalysisCompleteEmitter = new EventEmitter<(result: FaultAnalysisResult) => void>();
  private initResolve: (() => void) | null = null;
  private initReject: ((error: Error) => void) | null = null;
  private lastUpdate: Map<string, { timestamps: Float64Array; values: Float64Array }> | null = null;
  private lastAvailableFields: string[] | null = null;

  constructor() {
    this.worker = new Worker(
      new URL('../workers/mavlink-worker.ts', import.meta.url),
      { type: 'module' },
    );
    this.worker.onmessage = this.handleMessage.bind(this);
    // A worker script that fails to load or a message that cannot be cloned
    // would otherwise leave init() pending forever.
    this.worker.onerror = event => {
      event.preventDefault();
      this.failInit(new Error(`MAVLink worker failed: ${event.message || 'script error'}`));
    };
    this.worker.onmessageerror = () => this.failInit(new Error('MAVLink worker sent an unreadable message'));
  }

  private failInit(error: Error): void {
    this.initReject?.(error);
    this.initResolve = null;
    this.initReject = null;
  }

  /** Type-safe wrapper for sending commands to the worker. */
  private postCommand(command: WorkerCommand): void {
    this.worker.postMessage(command);
  }

  /** Initialize worker with dialect JSON. */
  init(dialectJson: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.initResolve = resolve;
      this.initReject = reject;
      this.postCommand({ type: 'init', dialectJson });
    });
  }

  /** Connect with given configuration. */
  connect(config: ConnectionConfig): void {
    this.postCommand({ type: 'connect', config });
  }

  /** Disconnect and clean up. */
  disconnect(): void {
    this.postCommand({ type: 'disconnect' });
  }

  /** Clear log playback data without changing future reconnect eligibility. */
  unloadLog(): void {
    this.postCommand({ type: 'unloadLog' });
  }

  suspendLiveForLog(): void {
    this.postCommand({ type: 'suspendLiveForLog' });
  }

  resumeSuspendedLive(): void {
    this.postCommand({ type: 'resumeSuspendedLive' });
  }

  /** Pause message processing. */
  pause(): void {
    this.postCommand({ type: 'pause' });
  }

  /** Resume message processing. */
  resume(): void {
    this.postCommand({ type: 'resume' });
  }

  /** Send raw bytes to the worker (for Web Serial). */
  sendBytes(data: Uint8Array): void {
    this.postCommand({ type: 'bytes', data });
  }

  /** Subscribe to message stats updates. */
  onStats(callback: StatsCallback): () => void {
    return this.statsEmitter.on(callback);
  }

  /** Subscribe to ring buffer data updates. New subscribers get the last cached update immediately. */
  onUpdate(callback: UpdateCallback): () => void {
    const unsub = this.updateEmitter.on(callback);
    if (this.lastUpdate) {
      callback(this.lastUpdate);
    }
    return unsub;
  }

  /** Subscribe to known field key updates. New subscribers get the last cached fields immediately. */
  onAvailableFields(callback: AvailableFieldsCallback): () => void {
    const unsub = this.availableFieldsEmitter.on(callback);
    if (this.lastAvailableFields && this.lastAvailableFields.length > 0) {
      callback(this.lastAvailableFields);
    }
    return unsub;
  }

  /** Get the current cached list of known available field keys. */
  getAvailableFields(): string[] {
    return this.lastAvailableFields ?? [];
  }

  /** Subscribe to connection status changes. */
  onStatusChange(callback: StatusCallback): () => void {
    return this.statusEmitter.on(callback);
  }

  /** Subscribe to STATUSTEXT message events. */
  onStatusText(callback: StatusTextCallback): () => void {
    return this.statustextEmitter.on(callback);
  }

  onLogSessionStart(callback: LogSessionStartCallback): () => void {
    return this.logSessionStartEmitter.on(callback);
  }

  onLogChunk(callback: LogChunkCallback): () => void {
    return this.logChunkEmitter.on(callback);
  }

  onLogSessionEnd(callback: LogSessionEndCallback): () => void {
    return this.logSessionEndEmitter.on(callback);
  }

  /** Set the field keys that should be streamed to the main thread. */
  setInterestedFields(fields: string[]): void {
    this.postCommand({ type: 'setInterestedFields', fields });
  }

  /** Set ring-buffer capacity (samples per numeric field). */
  setBufferCapacity(bufferCapacity: number): void {
    this.postCommand({ type: 'setBufferCapacity', bufferCapacity });
  }

  /** Bulk-load tlog packets into the worker pipeline with their original timestamps. */
  loadLog(packets: Uint8Array[], timestamps: number[], bufferCapacity: number): void {
    this.postCommand({ type: 'loadLog', packets, timestamps, bufferCapacity });
  }

  /** Connect to a serial port in the worker. */
  connectSerial(config: { baudRate: BaudRate; autoDetectBaud: boolean; portIdentity: SerialPortIdentity | null; lastBaudRate: BaudRate | null }): void {
    this.postCommand({ type: 'connectSerial', ...config });
  }

  /** Start auto-connect probing in the worker. */
  startAutoConnect(config: { autoBaud: boolean; manualBaudRate: BaudRate; lastPortIdentity: SerialPortIdentity | null; lastBaudRate: BaudRate | null }): void {
    this.postCommand({ type: 'startAutoConnect', ...config });
  }

  /** Stop auto-connect probing. */
  stopAutoConnect(): void {
    this.postCommand({ type: 'stopAutoConnect' });
  }

  /** Notify the worker that available serial ports have changed. */
  notifyPortsChanged(): void {
    this.postCommand({ type: 'portsChanged' });
  }

  /** Subscribe to probe status updates. */
  onProbeStatus(callback: (status: string | null) => void): () => void {
    return this.probeStatusEmitter.on(callback);
  }

  /** Subscribe to serial connected events. */
  onSerialConnected(callback: (info: { baudRate: BaudRate; portIdentity: SerialPortIdentity | null }) => void): () => void {
    return this.serialConnectedEmitter.on(callback);
  }

  /** Subscribe to throughput updates (bytes per second). */
  onThroughput(callback: (bytesPerSec: number) => void): () => void {
    return this.throughputEmitter.on(callback);
  }

  /** Subscribe to log load completion events. */
  onLoadComplete(callback: LoadCompleteCallback): () => void {
    return this.loadCompleteEmitter.on(callback);
  }

  /** Request all parameters from the vehicle. */
  requestAllParams(): void {
    this.postCommand({ type: 'paramRequestAll' });
  }

  /** Set a parameter value on the vehicle. */
  setParam(paramId: string, value: number, systemId: number | null): void {
    this.postCommand({ type: 'paramSet', paramId, value, systemId });
  }

  /** Subscribe to parameter state updates. */
  onParamState(callback: (state: ParameterStateSnapshot) => void): () => void {
    return this.paramStateEmitter.on(callback);
  }

  /** Subscribe to parameter set result events. */
  onParamSetResult(callback: (result: ParamSetResult) => void): () => void {
    return this.paramSetResultEmitter.on(callback);
  }

  /** Request FTP metadata download from the connected device. */
  downloadFtpMetadata(): void {
    this.postCommand({ type: 'ftpDownloadMetadata' });
  }

  /** Subscribe to FTP metadata download result events. */
  onFtpMetadataResult(callback: (json: string, crcValid: boolean) => void): () => void {
    return this.ftpMetadataResultEmitter.on(callback);
  }

  /** Subscribe to FTP metadata download error events. */
  onFtpMetadataError(callback: (error: string) => void): () => void {
    return this.ftpMetadataErrorEmitter.on(callback);
  }

  /** Subscribe to FTP metadata download progress events. */
  onFtpMetadataProgress(callback: (progress: FtpMetadataProgressEvent) => void): () => void {
    return this.ftpMetadataProgressEmitter.on(callback);
  }

  /** Subscribe to write-back bytes from the worker (for WebUSB write path). */
  onWriteBytes(callback: (data: Uint8Array) => void): () => void {
    return this.writeBytesEmitter.on(callback);
  }

  /** Subscribe to live fault lifecycle events produced by the analysis worker. */
  onFaultEvent(callback: (event: FaultEvent) => void): () => void {
    return this.faultEventEmitter.on(callback);
  }

  /** Subscribe to analysis-session resets when a new connection starts. */
  onFaultReset(callback: () => void): () => void {
    return this.faultResetEmitter.on(callback);
  }

  onFaultAnalysisStarted(callback: (recordCount: number) => void): () => void {
    return this.faultAnalysisStartedEmitter.on(callback);
  }

  onFaultAnalysisComplete(callback: (result: FaultAnalysisResult) => void): () => void {
    return this.faultAnalysisCompleteEmitter.on(callback);
  }

  /** Terminate the worker. */
  dispose(): void {
    this.worker.terminate();
  }

  private handleMessage(e: MessageEvent<WorkerEvent>): void {
    const msg = e.data;

    switch (msg.type) {
      case 'initComplete': {
        this.initResolve?.();
        this.initResolve = null;
        this.initReject = null;
        break;
      }

      case 'initFailed': {
        this.failInit(new Error(msg.message));
        break;
      }

      case 'stats': {
        const statsMap = new Map<string, MessageStats>(Object.entries(msg.stats));
        this.statsEmitter.emit(statsMap);
        break;
      }

      case 'update': {
        const buffersMap = new Map(Object.entries(msg.buffers));
        this.lastUpdate = buffersMap;
        this.updateEmitter.emit(buffersMap);
        break;
      }

      case 'availableFields': {
        this.lastAvailableFields = msg.fields;
        this.availableFieldsEmitter.emit(msg.fields);
        break;
      }

      case 'statusChange': {
        this.statusEmitter.emit(msg.status);
        break;
      }

      case 'websocketDiagnostic': {
        const now = Date.now();
        const age = (value: number | null) => value === null ? 'never' : `${Math.max(0, now - value)} ms`;
        const details = { retryCount: msg.retryCount, closeCode: msg.closeCode ?? 0, reason: msg.reason ?? '', nextRetryMs: msg.delayMs ?? 0, timeSinceLastPacket: age(msg.lastPacketAt), timeSinceLastHeartbeat: age(msg.lastHeartbeatAt) };
        if (msg.state === 'reconnecting') logDebugError('worker', 'WebSocket reconnect scheduled', details);
        else if (msg.state === 'failed') logDebugError('worker', 'WebSocket connection failed', details);
        else logDebugError('worker', 'WebSocket transport connected', details);
        break;
      }

      case 'statustext': {
        const entry: StatusTextEntry = {
          severity: msg.severity,
          text: msg.text,
          timestamp: msg.timestamp,
        };
        this.statustextEmitter.emit(entry);
        break;
      }

      case 'logSessionStarted': {
        const meta: LogSessionStart = {
          sessionId: msg.sessionId,
          startedAtMs: msg.startedAtMs,
        };
        this.logSessionStartEmitter.emit(meta);
        break;
      }

      case 'logChunk': {
        const chunk: LogSessionChunk = {
          sessionId: msg.sessionId,
          seq: msg.seq,
          startUs: msg.startUs,
          endUs: msg.endUs,
          packetCount: msg.packetCount,
          bytes: msg.bytes,
        };
        this.logChunkEmitter.emit(chunk);
        break;
      }

      case 'logSessionEnded': {
        const meta: LogSessionEnd = {
          sessionId: msg.sessionId,
          endedAtMs: msg.endedAtMs,
          firstPacketUs: msg.firstPacketUs,
          lastPacketUs: msg.lastPacketUs,
          packetCount: msg.packetCount,
        };
        this.logSessionEndEmitter.emit(meta);
        break;
      }

      case 'loadComplete': {
        const statsMap = new Map<string, MessageStats>(Object.entries(msg.stats));
        this.loadCompleteEmitter.emit({ stats: statsMap, durationSec: msg.durationSec });
        break;
      }

      case 'probeStatus': {
        this.probeStatusEmitter.emit(msg.status);
        break;
      }

      case 'serialConnected': {
        this.serialConnectedEmitter.emit({ baudRate: msg.baudRate, portIdentity: msg.portIdentity });
        break;
      }

      case 'throughput': {
        this.throughputEmitter.emit(msg.bytesPerSec);
        break;
      }

      case 'paramState': {
        this.paramStateEmitter.emit(msg.state);
        break;
      }

      case 'paramSetResult': {
        this.paramSetResultEmitter.emit(msg.result);
        break;
      }

      case 'ftpMetadataResult': {
        this.ftpMetadataResultEmitter.emit(msg.json, msg.crcValid);
        break;
      }

      case 'ftpMetadataProgress': {
        this.ftpMetadataProgressEmitter.emit(msg.progress);
        break;
      }

      case 'ftpMetadataError': {
        this.ftpMetadataErrorEmitter.emit(msg.error);
        break;
      }

      case 'writeBytes': {
        this.writeBytesEmitter.emit(msg.data);
        break;
      }

      case 'faultEvent': {
        this.faultEventEmitter.emit(msg.event);
        break;
      }

      case 'faultReset': {
        this.faultResetEmitter.emit();
        break;
      }

      case 'faultAnalysisStarted': {
        this.faultAnalysisStartedEmitter.emit(msg.recordCount);
        break;
      }

      case 'faultAnalysisComplete': {
        this.faultAnalysisCompleteEmitter.emit({
          faults: msg.faults,
          analyzedMessages: msg.analyzedMessages,
          startedAtMs: msg.startedAtMs,
          endedAtMs: msg.endedAtMs,
        });
        break;
      }

      case 'error': {
        logDebugError('worker', msg.message);
        console.error('[MavlinkWorker]', msg.message);
        break;
      }
    }
  }
}

export interface FaultAnalysisResult {
  faults: FaultRecord[];
  analyzedMessages: number;
  startedAtMs: number;
  endedAtMs: number;
}
