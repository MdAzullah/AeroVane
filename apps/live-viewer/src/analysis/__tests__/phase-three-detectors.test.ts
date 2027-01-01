import { describe, expect, it } from 'vitest';
import {
  BatteryFaultDetector,
  COMMUNICATION_WATCHDOG_SIGNAL,
  CommunicationFaultDetector,
  FaultDetectionEngine,
  GpsFaultDetector,
  type FaultEvent,
  type TelemetrySample,
} from '..';

function sample(timestampMs: number, values: Record<string, number>): TelemetrySample {
  return { timestampMs, source: 'simulation', values };
}

function fault(events: readonly FaultEvent[], key: string): FaultEvent | undefined {
  return events.find(event => event.fault.key === key);
}

describe('BatteryFaultDetector', () => {
  function engine(): FaultDetectionEngine {
    return new FaultDetectionEngine([new BatteryFaultDetector({
      activationDelayMs: 1_000, recoveryDelayMs: 1_000,
      warningVoltageV: 10.5, criticalVoltageV: 9.9,
      rapidDropVPerSecond: 0.5, rapidDropWindowMs: 5_000,
    })]);
  }

  it('does not alert for normal data or one bad sample', () => {
    const detector = engine();
    expect(detector.processSample(sample(0, { 'battery.voltage_v': 12 }))).toEqual([]);
    expect(detector.processSample(sample(1_000, { 'battery.voltage_v': 10.4 }))).toEqual([]);
  });

  it('creates, upgrades, and clears a low-voltage fault with evidence', () => {
    const detector = engine();
    detector.processSample(sample(0, { 'battery.voltage_v': 10.4 }));
    const warning = fault(detector.processSample(sample(1_000, { 'battery.voltage_v': 10.3 })), 'low-voltage');
    expect(warning).toMatchObject({ type: 'created', fault: { severity: 'warning', faultType: 'BATTERY_VOLTAGE_LOW' } });
    expect(warning?.fault.evidence[0]).toMatchObject({ value: 10.3, threshold: 10.5, unit: 'V' });

    const critical = fault(detector.processSample(sample(2_000, { 'battery.voltage_v': 9.8 })), 'low-voltage');
    expect(critical).toMatchObject({ type: 'updated', fault: { severity: 'critical', faultType: 'BATTERY_VOLTAGE_CRITICAL' } });

    detector.processSample(sample(3_000, { 'battery.voltage_v': 11.2 }));
    expect(fault(detector.processSample(sample(4_000, { 'battery.voltage_v': 11.3 })), 'low-voltage'))
      .toMatchObject({ type: 'cleared' });
  });

  /** Feeds `voltage(t)` / `current(t)` every 200 ms; returns the first rapid-drop event. */
  function run(durationMs: number, voltage: (t: number) => number, current?: (t: number) => number) {
    const detector = engine();
    for (let t = 0; t <= durationMs; t += 200) {
      const values: Record<string, number> = { 'battery.voltage_v': voltage(t) };
      if (current) values['battery.current_a'] = current(t);
      const rapid = fault(detector.processSample(sample(t, values)), 'rapid-drop');
      if (rapid) return rapid;
    }
    return undefined;
  }

  it('keeps the last bad reading while the fault recovers', () => {
    const detector = engine();
    for (const t of [0, 1_000]) detector.processSample(sample(t, { 'battery.voltage_v': 10.3 }));
    detector.processSample(sample(1_500, { 'battery.voltage_v': 50 }));
    expect(detector.getActiveFaults()[0].evidence[0].value).toBe(10.3);
    expect(fault(detector.processSample(sample(2_500, { 'battery.voltage_v': 50 })), 'low-voltage')).toMatchObject({ type: 'cleared', fault: { evidence: [{ value: 10.3 }] } });
  });

  it('detects a sustained rapid voltage drop and ignores missing battery data', () => {
    const detector = engine();
    expect(detector.processSample(sample(0, { 'gps.fix_type': 3 }))).toEqual([]);
    const rapid = run(6_000, t => 14 - 0.8 * t / 1_000);
    expect(rapid).toMatchObject({ type: 'created', fault: { faultType: 'BATTERY_VOLTAGE_RAPID_DROP' } });
    expect(rapid?.fault.evidence[0].threshold).toBe(0.5);
  });

  it('ignores a brief voltage dip (noise or one bad reading)', () => {
    expect(run(10_000, t => (t >= 1_000 && t < 2_400 ? 12.6 : 14))).toBeUndefined();
  });

  it('ignores voltage sag caused by a current spike (punch-out, climb)', () => {
    // 1.5 V sag while current jumps from 10 A to 40 A for 4 s: load, not a failing battery.
    const load = (t: number) => t >= 2_000 && t < 6_000;
    expect(run(10_000, t => (load(t) ? 12.5 : 14), t => (load(t) ? 40 : 10))).toBeUndefined();
  });

  it('skips "not measured" readings from an empty second battery slot (0 V, -1 A)', () => {
    const detector = engine();
    for (let t = 0; t <= 10_000; t += 100) {
      const empty = t % 200 === 100;
      const events = detector.processSample(sample(t, { 'battery.voltage_v': empty ? 0 : 12, 'battery.current_a': empty ? -1 : 5 }));
      expect(events).toEqual([]);
    }
  });

  it('still detects a drop when current stays steady', () => {
    expect(run(8_000, t => 14 - 0.8 * t / 1_000, () => 10)).toMatchObject({ type: 'created' });
  });
});

describe('GpsFaultDetector', () => {
  function engine(): FaultDetectionEngine {
    return new FaultDetectionEngine([new GpsFaultDetector({ activationDelayMs: 1_000, recoveryDelayMs: 1_000 })]);
  }

  it('creates no faults for healthy or missing GPS values', () => {
    const detector = engine();
    expect(detector.processSample(sample(0, { 'gps.fix_type': 3, 'gps.satellites': 10, 'gps.hdop': 1.2 }))).toEqual([]);
    expect(detector.processSample(sample(2_000, { 'battery.voltage_v': 12 }))).toEqual([]);
  });

  it('debounces fix, satellite, and accuracy faults independently', () => {
    const detector = engine();
    const bad = { 'gps.fix_type': 2, 'gps.satellites': 4, 'gps.hdop': 3.2 };
    expect(detector.processSample(sample(0, bad))).toEqual([]);
    const events = detector.processSample(sample(1_000, bad));
    expect(events.map(event => event.fault.key)).toEqual(['fix', 'satellites', 'accuracy']);
    expect(events.map(event => event.fault.evidence[0].threshold)).toEqual([3, 6, 2.5]);
  });

  it('clears recovered GPS faults only after the recovery delay', () => {
    const detector = engine();
    detector.processSample(sample(0, { 'gps.fix_type': 2 }));
    detector.processSample(sample(1_000, { 'gps.fix_type': 2 }));
    expect(detector.processSample(sample(2_000, { 'gps.fix_type': 3 }))).toEqual([]);
    expect(detector.getActiveFaults()).toHaveLength(1);
    expect(detector.processSample(sample(3_000, { 'gps.fix_type': 3 }))[0]?.type).toBe('cleared');
  });
});

describe('CommunicationFaultDetector', () => {
  function engine(): FaultDetectionEngine {
    return new FaultDetectionEngine([new CommunicationFaultDetector({
      heartbeatTimeoutMs: 2_000, telemetryTimeoutMs: 1_000,
      activationDelayMs: 0, recoveryDelayMs: 1_000,
    })]);
  }

  const tick = (timestampMs: number) => sample(timestampMs, { [COMMUNICATION_WATCHDOG_SIGNAL]: 1 });

  it('does not create a false fault before receiving telemetry', () => {
    expect(engine().processSample(tick(10_000))).toEqual([]);
  });

  it('detects heartbeat loss while other telemetry continues', () => {
    const detector = engine();
    detector.processSample(sample(0, { 'flight.base_mode': 128 }));
    const heartbeat = fault(detector.processSample(sample(2_100, { 'battery.voltage_v': 12 })), 'heartbeat');
    expect(heartbeat).toMatchObject({ type: 'created', fault: { faultType: 'HEARTBEAT_TIMEOUT', severity: 'warning' } });
    expect(fault(detector.processSample(tick(2_100)), 'telemetry')).toBeUndefined();
  });

  it('detects a complete telemetry timeout and clears after data recovers', () => {
    const detector = engine();
    detector.processSample(sample(0, { 'flight.base_mode': 128 }));
    const timedOut = detector.processSample(tick(1_100));
    expect(fault(timedOut, 'telemetry')).toMatchObject({ type: 'created', fault: { severity: 'critical' } });

    detector.processSample(sample(2_000, { 'battery.voltage_v': 12 }));
    const recovered = detector.processSample(sample(3_000, { 'battery.voltage_v': 12 }));
    expect(fault(recovered, 'telemetry')).toMatchObject({ type: 'cleared' });
  });

  it('reset removes prior communication state', () => {
    const detector = engine();
    detector.processSample(sample(0, { 'flight.base_mode': 128 }));
    detector.processSample(tick(3_000));
    detector.reset();
    expect(detector.processSample(tick(10_000))).toEqual([]);
  });
});
