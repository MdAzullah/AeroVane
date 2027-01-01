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
      warningCellV: 3.5, criticalCellV: 3.3,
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

  /** Feeds one value per second and returns the low-voltage faults that were raised. */
  function lowFaults(voltages: number[], limits: Record<string, number> = {}, extra: Record<string, number> = {}) {
    const detector = engine();
    detector.processSample(sample(0, limits));
    return voltages.flatMap((v, i) => detector.processSample(sample((i + 1) * 1_000, { 'battery.voltage_v': v, ...extra })))
      .filter(event => event.type === 'created' && event.fault.key.startsWith('low-voltage')).map(event => event.fault);
  }

  it('estimates the limit from the pack size when the aircraft limit is unknown', () => {
    expect(lowFaults([25, 24, 22, 22])).toEqual([]);
    expect(lowFaults([25, 24, 20.5, 20.5])[0]).toMatchObject({ severity: 'warning', evidence: [{ threshold: 21, description: expect.stringContaining('6-cell') }] });
    expect(lowFaults([50, 50, 39, 39])[0]).toMatchObject({ severity: 'critical', evidence: [{ threshold: 39.6 }] });
    expect(lowFaults([12.3, 12.3, 11, 11])).toEqual([]);
  });

  it("uses the aircraft's own limits, but not a leftover default that cannot fit the pack", () => {
    expect(lowFaults([25, 20, 20], { 'battery.low_limit_v': 18, 'battery.critical_limit_v': 17 })).toEqual([]);
    expect(lowFaults([50, 45, 45], { 'battery.low_limit_v': 45.6 })[0].evidence[0]).toMatchObject({ threshold: 45.6, description: expect.stringContaining('BATT_LOW_VOLT') });
    expect(lowFaults([25, 20.5, 20.5], { 'battery.low_limit_v': 10.5 })[0].evidence[0].threshold).toBe(21);
    expect(lowFaults([25, 24, 24], { 'battery.low_limit_v': 45.6 })).toEqual([]);
  });

  it('ignores USB power, and one noisy reading does not change the pack size', () => {
    expect(lowFaults([0.11, 0.11, 0.11, 50, 50, 50])).toEqual([]);
    const detector = engine();
    for (let t = 0; t <= 6_000; t += 100) expect(detector.processSample(sample(t, { 'battery.voltage_v': t === 3_000 ? 60 : 24 }))).toEqual([]);
  });

  it('watches a second battery of another size on its own', () => {
    const detector = engine();
    const events = [0, 1_000, 2_000].flatMap(t => [
      ...detector.processSample(sample(t, { 'battery.voltage_v': 50 })),
      ...detector.processSample(sample(t + 1, { 'battery.voltage_v': 10.2, 'battery.index': 1 })),
    ]);
    expect(events.filter(event => event.type === 'created').map(event => event.fault.key)).toEqual(['low-voltage-2']);
  });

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
