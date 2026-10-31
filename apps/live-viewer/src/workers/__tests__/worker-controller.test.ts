import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkerController, findPortByIdentity } from '../worker-controller';
import type { WorkerEvent } from '../worker-protocol';
import { loadCommonDialectJson } from '../../test-helpers/load-dialect';
import { MavlinkMetadataRegistry } from '../../mavlink/registry';
import { MavlinkFrameBuilder } from '../../mavlink/frame-builder';
import { FaultDetectionEngine } from '../../analysis';

const commonJson = loadCommonDialectJson();

/** Collects posted events for assertions. */
function createEventCollector() {
  const events: WorkerEvent[] = [];
  const postEvent = (event: WorkerEvent) => { events.push(event); };
  return {
    events,
    postEvent,
    ofType: <T extends WorkerEvent['type']>(type: T) =>
      events.filter(e => e.type === type) as Extract<WorkerEvent, { type: T }>[],
    last: <T extends WorkerEvent['type']>(type: T) => {
      const matches = events.filter(e => e.type === type) as Extract<WorkerEvent, { type: T }>[];
      return matches[matches.length - 1];
    },
    clear: () => { events.length = 0; },
  };
}

/** Build valid MAVLink v2 packets for testing loadLog. */
function buildTestPackets(dialectJson: string) {
  const registry = new MavlinkMetadataRegistry();
  registry.loadFromJsonString(dialectJson);
  const builder = new MavlinkFrameBuilder(registry);

  const packets: Uint8Array[] = [];
  const timestamps: number[] = [];

  // HEARTBEAT at t=0
  packets.push(builder.buildFrame({
    messageName: 'HEARTBEAT',
    values: { type: 0, autopilot: 0, base_mode: 0, custom_mode: 0, system_status: 0, mavlink_version: 3 },
    systemId: 1,
    componentId: 1,
    sequence: 0,
  }));
  timestamps.push(0);

  // ATTITUDE at t=100ms, 200ms, 300ms
  for (let i = 1; i <= 3; i++) {
    packets.push(builder.buildFrame({
      messageName: 'ATTITUDE',
      values: { time_boot_ms: i * 100, roll: 0.1 * i, pitch: 0.2 * i, yaw: 0.3 * i, rollspeed: 0, pitchspeed: 0, yawspeed: 0 },
      systemId: 1,
      componentId: 1,
      sequence: i,
    }));
    timestamps.push(i * 100);
  }

  return { packets, timestamps };
}

function buildBatteryFaultPackets(dialectJson: string, startMs: number) {
  const registry = new MavlinkMetadataRegistry();
  registry.loadFromJsonString(dialectJson);
  const builder = new MavlinkFrameBuilder(registry);
  const buildBattery = (millivolts: number, sequence: number) => builder.buildFrame({
    messageName: 'SYS_STATUS',
    values: { voltage_battery: millivolts, current_battery: 100, battery_remaining: 50 },
    systemId: 1,
    componentId: 1,
    sequence,
  });
  return {
    packets: [buildBattery(10_400, 0), buildBattery(10_300, 1)],
    timestamps: [startMs, startMs + 3_000],
  };
}

describe('WorkerController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Spoof connect fetches params.json; with no server, happy-dom would hit localhost:3000.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  // -----------------------------------------------------------------------
  // init
  // -----------------------------------------------------------------------

  describe('init', () => {
    it('posts initFailed instead of hanging when the dialect is invalid', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);
      await controller.handleCommand({ type: 'init', dialectJson: '{not json' });
      expect(collector.ofType('initComplete')).toEqual([]);
      expect(collector.last('initFailed')?.message).toMatch(/dialect/i);
    });

    it('posts initComplete after loading dialect', async () => {
      const { events, postEvent } = createEventCollector();
      const controller = new WorkerController(postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });

      expect(events.some(e => e.type === 'initComplete')).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // connect spoof → data flow
  // -----------------------------------------------------------------------

  describe('connect spoof', () => {
    it('transitions through connecting → connected', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      collector.clear();

      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      // connect handler fires service.connect().then(...) which resolves on next microtask
      await vi.advanceTimersByTimeAsync(0);

      const statuses = collector.ofType('statusChange').map(e => e.status);
      expect(statuses).toContain('connecting');
      expect(statuses).toContain('connected');
      expect(collector.ofType('faultReset')).toHaveLength(1);
    });

    it('forwards analysis faults through the worker protocol', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);
      const engine = (controller as unknown as { faultEngine: FaultDetectionEngine }).faultEngine;

      engine.processSample({ timestampMs: 0, source: 'simulation', values: { 'battery.voltage_v': 10.4 } });
      engine.processSample({ timestampMs: 3_000, source: 'simulation', values: { 'battery.voltage_v': 10.3 } });

      expect(collector.ofType('faultEvent')[0]).toMatchObject({
        event: { type: 'created', fault: { detectorId: 'battery', key: 'low-voltage' } },
      });
    });

    it('receives stats after spoof generates data', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(0); // let connect() resolve

      collector.clear();
      // SpoofByteSource generates data on intervals — advance time to trigger
      await vi.advanceTimersByTimeAsync(1200);

      const statsEvents = collector.ofType('stats');
      expect(statsEvents.length).toBeGreaterThan(0);

      // Should have HEARTBEAT and ATTITUDE in stats
      const lastStats = statsEvents[statsEvents.length - 1];
      expect(lastStats.stats).toHaveProperty('HEARTBEAT');
      expect(lastStats.stats).toHaveProperty('ATTITUDE');
    });

    it('receives update events with buffer data', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });

      // Set interested fields before connecting
      await controller.handleCommand({
        type: 'setInterestedFields',
        fields: ['ATTITUDE.roll', 'ATTITUDE.pitch'],
      });

      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(0);

      collector.clear();
      await vi.advanceTimersByTimeAsync(1200);

      const updates = collector.ofType('update');
      expect(updates.length).toBeGreaterThan(0);

      // At least one update should have the interested fields
      const lastUpdate = updates[updates.length - 1];
      const bufferKeys = Object.keys(lastUpdate.buffers);
      expect(bufferKeys.some(k => k.startsWith('ATTITUDE.'))).toBe(true);
    });

    it('posts availableFields when new message types arrive', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(1200);

      const fieldEvents = collector.ofType('availableFields');
      expect(fieldEvents.length).toBeGreaterThan(0);

      const lastFields = fieldEvents[fieldEvents.length - 1];
      expect(lastFields.fields.some(f => f.startsWith('ATTITUDE.'))).toBe(true);
    });

  });

  // -----------------------------------------------------------------------
  // disconnect
  // -----------------------------------------------------------------------

  describe('disconnect', () => {
    it('cleans up and posts disconnected status', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(500);

      collector.clear();
      await controller.handleCommand({ type: 'disconnect' });

      const statuses = collector.ofType('statusChange').map(e => e.status);
      expect(statuses).toContain('disconnected');
    });

    it('ends disconnected when disconnect is sent right after connect', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);
      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      collector.clear();

      // The UI does not await: both commands arrive back to back.
      const connecting = controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      const disconnecting = controller.handleCommand({ type: 'disconnect' });
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.all([connecting, disconnecting]);

      expect(collector.last('statusChange')?.status).toBe('disconnected');
      collector.clear();
      await vi.advanceTimersByTimeAsync(2000);
      expect(collector.ofType('statusChange')).toEqual([]);
      expect(collector.ofType('stats').filter(e => Object.keys(e.stats).length > 0)).toEqual([]);
    });

    it('stops data flow after disconnect', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(500);

      await controller.handleCommand({ type: 'disconnect' });
      collector.clear();

      await vi.advanceTimersByTimeAsync(2000);

      // No more stats events after disconnect (except possibly throughput=0 from stop)
      const statsEvents = collector.ofType('stats');
      // The only stats event should be the empty one from clearMainThreadTelemetryState
      for (const e of statsEvents) {
        expect(Object.keys(e.stats).length).toBe(0);
      }
    });
  });

  // -----------------------------------------------------------------------
  // loadLog
  // -----------------------------------------------------------------------

  describe('loadLog', () => {
    it('processes packets and posts loadComplete with stats and duration', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });

      const { packets, timestamps } = buildTestPackets(commonJson);
      collector.clear();

      await controller.handleCommand({
        type: 'loadLog',
        packets,
        timestamps,
        bufferCapacity: 1000,
      });

      const complete = collector.last('loadComplete');
      expect(complete).toBeDefined();
      expect(complete!.durationSec).toBeGreaterThan(0);
      expect(complete!.stats).toHaveProperty('HEARTBEAT');
      expect(complete!.stats).toHaveProperty('ATTITUDE');
      expect(complete!.stats['HEARTBEAT'].count).toBe(1);
      expect(complete!.stats['ATTITUDE'].count).toBe(3);
    });

    it('computes log-based frequency override', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });

      const { packets, timestamps } = buildTestPackets(commonJson);
      await controller.handleCommand({
        type: 'loadLog',
        packets,
        timestamps,
        bufferCapacity: 1000,
      });

      const complete = collector.last('loadComplete');
      expect(complete).toBeDefined();

      // ATTITUDE: 3 messages over durationSec
      const attitudeFreq = complete!.stats['ATTITUDE'].frequency;
      expect(attitudeFreq).toBeGreaterThan(0);
      // Frequency should be count / durationSec
      expect(attitudeFreq).toBeCloseTo(3 / complete!.durationSec, 1);
    });

    it('analyzes faults using recorded timestamps and posts one completed timeline', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);
      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      const recordedStart = 1_700_000_000_000;
      const { packets, timestamps } = buildBatteryFaultPackets(commonJson, recordedStart);

      await controller.handleCommand({ type: 'loadLog', packets, timestamps, bufferCapacity: 1000 });

      expect(collector.last('faultAnalysisStarted')).toMatchObject({ recordCount: 2 });
      const analysis = collector.last('faultAnalysisComplete');
      expect(analysis).toMatchObject({ analyzedMessages: 2, startedAtMs: recordedStart, endedAtMs: recordedStart + 3_000 });
      expect(analysis?.faults).toContainEqual(expect.objectContaining({
        detectorId: 'battery', key: 'low-voltage', startedAtMs: recordedStart + 3_000,
      }));
    });

    it('does not retain faults when a second log is loaded', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);
      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      const faulty = buildBatteryFaultPackets(commonJson, 10_000);
      await controller.handleCommand({ type: 'loadLog', ...faulty, bufferCapacity: 1000 });
      const healthy = buildTestPackets(commonJson);
      await controller.handleCommand({ type: 'loadLog', ...healthy, bufferCapacity: 1000 });

      expect(collector.last('faultAnalysisComplete')?.faults).toEqual([]);
    });

    it('returns one compact result for a large log without per-sample fault events', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);
      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      const registry = new MavlinkMetadataRegistry();
      registry.loadFromJsonString(commonJson);
      const packet = new MavlinkFrameBuilder(registry).buildFrame({
        messageName: 'ATTITUDE',
        values: { time_boot_ms: 0, roll: 0.01, pitch: 0.02, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0 },
        systemId: 1, componentId: 1, sequence: 0,
      });
      const count = 5_000;
      await controller.handleCommand({
        type: 'loadLog',
        packets: Array.from({ length: count }, () => packet),
        timestamps: Array.from({ length: count }, (_, index) => index * 20),
        bufferCapacity: count,
      });

      expect(collector.ofType('faultAnalysisComplete')).toHaveLength(1);
      expect(collector.last('faultAnalysisComplete')?.analyzedMessages).toBe(count);
      expect(collector.ofType('faultEvent')).toHaveLength(0);
    });

    it('errors when registry not initialized', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({
        type: 'loadLog',
        packets: [],
        timestamps: [],
        bufferCapacity: 1000,
      });

      const errors = collector.ofType('error');
      expect(errors.length).toBe(1);
      expect(errors[0].message).toContain('Registry not initialized');
    });
  });

  // -----------------------------------------------------------------------
  // setInterestedFields
  // -----------------------------------------------------------------------

  describe('setInterestedFields', () => {
    it('filters update buffers to only interested fields', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      await controller.handleCommand({
        type: 'setInterestedFields',
        fields: ['ATTITUDE.roll'],
      });

      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(1200);

      // Find updates with buffer data
      const updates = collector.ofType('update');
      const nonEmpty = updates.filter(u => Object.keys(u.buffers).length > 0);
      expect(nonEmpty.length).toBeGreaterThan(0);

      // All non-empty updates should only contain ATTITUDE.roll
      for (const u of nonEmpty) {
        const keys = Object.keys(u.buffers);
        for (const key of keys) {
          expect(key).toBe('ATTITUDE.roll');
        }
      }
    });
  });

  // -----------------------------------------------------------------------
  // setBufferCapacity
  // -----------------------------------------------------------------------

  describe('setBufferCapacity', () => {
    it('normalizes invalid values and triggers reconnect when capacity changes', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(0);

      // NaN normalizes to default (2000) — same as initial, so no reconnect
      collector.clear();
      await controller.handleCommand({ type: 'setBufferCapacity', bufferCapacity: NaN });
      await vi.advanceTimersByTimeAsync(100);
      expect(collector.ofType('availableFields').length).toBe(0);

      // Negative normalizes to 1, which differs from 2000 → triggers reconnect
      collector.clear();
      await controller.handleCommand({ type: 'setBufferCapacity', bufferCapacity: -5 });
      await vi.advanceTimersByTimeAsync(100);
      expect(collector.ofType('availableFields').some(e => e.fields.length === 0)).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // connect before init
  // -----------------------------------------------------------------------

  describe('error handling', () => {
    it('connect before init posts error', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });

      const errors = collector.ofType('error');
      expect(errors.length).toBe(1);
      expect(errors[0].message).toContain('Registry not initialized');
    });

    it('ftpDownloadMetadata without connection posts error', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'ftpDownloadMetadata' });

      const ftpErrors = collector.ofType('ftpMetadataError');
      expect(ftpErrors.length).toBe(1);
    });
  });

  // -----------------------------------------------------------------------
  // unloadLog
  // -----------------------------------------------------------------------

  describe('unloadLog', () => {
    it('clears telemetry state and posts disconnected', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });

      const { packets, timestamps } = buildTestPackets(commonJson);
      await controller.handleCommand({
        type: 'loadLog',
        packets,
        timestamps,
        bufferCapacity: 1000,
      });

      collector.clear();
      await controller.handleCommand({ type: 'unloadLog' });

      // Should clear fields
      const fieldEvents = collector.ofType('availableFields');
      expect(fieldEvents.some(e => e.fields.length === 0)).toBe(true);

      // Should post disconnected
      const statuses = collector.ofType('statusChange').map(e => e.status);
      expect(statuses).toContain('disconnected');
    });
  });

  // -----------------------------------------------------------------------
  // bytes (external source)
  // -----------------------------------------------------------------------

  describe('bytes', () => {
    it('forwards bytes to external source when connected', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      await controller.handleCommand({ type: 'init', dialectJson: commonJson });
      await controller.handleCommand({ type: 'connect', config: { type: 'webserial', baudRate: 115200 } });
      await vi.advanceTimersByTimeAsync(0);

      // Build a valid MAVLink packet to feed through the external source
      const registry = new MavlinkMetadataRegistry();
      registry.loadFromJsonString(commonJson);
      const builder = new MavlinkFrameBuilder(registry);
      const packet = builder.buildFrame({
        messageName: 'HEARTBEAT',
        values: { type: 0, autopilot: 0, base_mode: 0, custom_mode: 0, system_status: 0, mavlink_version: 3 },
        systemId: 1,
        componentId: 1,
        sequence: 0,
      });

      collector.clear();
      await controller.handleCommand({ type: 'bytes', data: packet });

      // Advance time to let the tracker process and emit stats
      await vi.advanceTimersByTimeAsync(200);

      const statsEvents = collector.ofType('stats');
      const nonEmptyStats = statsEvents.filter(e => Object.keys(e.stats).length > 0);
      expect(nonEmptyStats.length).toBeGreaterThan(0);
      expect(nonEmptyStats[0].stats).toHaveProperty('HEARTBEAT');
    });
  });

  // -----------------------------------------------------------------------
  // Full lifecycle: init → connect → data → disconnect → reconnect
  // -----------------------------------------------------------------------

  describe('full lifecycle', () => {
    it('can connect, receive data, disconnect, and reconnect', async () => {
      const collector = createEventCollector();
      const controller = new WorkerController(collector.postEvent);

      // Init
      await controller.handleCommand({ type: 'init', dialectJson: commonJson });

      // First connection
      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(1000);

      let stats = collector.ofType('stats');
      expect(stats.some(e => Object.keys(e.stats).length > 0)).toBe(true);

      // Disconnect
      await controller.handleCommand({ type: 'disconnect' });
      collector.clear();

      // Second connection
      await controller.handleCommand({ type: 'connect', config: { type: 'spoof' } });
      await vi.advanceTimersByTimeAsync(1000);

      stats = collector.ofType('stats');
      expect(stats.some(e => Object.keys(e.stats).length > 0)).toBe(true);

      // Clean up
      await controller.handleCommand({ type: 'disconnect' });
    });
  });
});

// ---------------------------------------------------------------------------
// findPortByIdentity (pure function)
// ---------------------------------------------------------------------------

describe('findPortByIdentity', () => {
  function mockPort(info: object): SerialPort {
    return { getInfo: () => info } as unknown as SerialPort;
  }

  it('returns null for empty ports array', () => {
    expect(findPortByIdentity([], null)).toBeNull();
  });

  it('returns first port when identity is null', () => {
    const port = mockPort({});
    expect(findPortByIdentity([port], null)).toBe(port);
  });

  it('returns matching port by USB identity', () => {
    const port1 = mockPort({ usbVendorId: 0x1234, usbProductId: 0x5678 });
    const port2 = mockPort({ usbVendorId: 0xAAAA, usbProductId: 0xBBBB });
    const identity = { usbVendorId: 0xAAAA, usbProductId: 0xBBBB };

    expect(findPortByIdentity([port1, port2], identity)).toBe(port2);
  });

  it('returns null when no port matches identity', () => {
    const port = mockPort({ usbVendorId: 0x1234, usbProductId: 0x5678 });
    const identity = { usbVendorId: 0x9999, usbProductId: 0x9999 };

    expect(findPortByIdentity([port], identity)).toBeNull();
  });
});
