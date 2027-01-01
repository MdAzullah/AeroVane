import type { DetectorFinding, FaultDetector } from '../detector';
import type { TelemetrySample } from '../types';
import { ConditionLatch } from './condition-latch';
import {
  DEFAULT_BATTERY_DETECTOR_CONFIG,
  type BatteryDetectorConfig,
} from './config';

interface BatteryPoint { timestampMs: number; voltageV: number; currentA?: number }

export class BatteryFaultDetector implements FaultDetector {
  readonly id = 'battery';
  private readonly voltageLatch = new ConditionLatch();
  private readonly dropLatch = new ConditionLatch();
  /** Raw samples from the last smoothing interval. */
  private readonly recent: BatteryPoint[] = [];
  /** Smoothed values over the drop window. */
  private readonly smoothed: BatteryPoint[] = [];
  private readonly config: BatteryDetectorConfig;

  constructor(config: Partial<BatteryDetectorConfig> = {}) {
    this.config = { ...DEFAULT_BATTERY_DETECTOR_CONFIG, ...config };
  }

  evaluate(sample: Readonly<TelemetrySample>): readonly DetectorFinding[] {
    const voltageV = sample.values['battery.voltage_v'];
    // 0 V (or less) means "not measured", e.g. an empty second battery slot.
    if (voltageV === undefined || !(voltageV > 0)) return [];
    const rawCurrentA = sample.values['battery.current_a'];
    const currentA = rawCurrentA !== undefined && rawCurrentA >= 0 ? rawCurrentA : undefined;

    const findings: DetectorFinding[] = [];
    const voltageState = this.voltageLatch.update(
      voltageV <= this.config.warningVoltageV,
      sample.timestampMs,
      this.config.activationDelayMs,
      this.config.recoveryDelayMs,
    );
    if (voltageState.cleared) findings.push({ status: 'cleared', key: 'low-voltage' });
    if (voltageState.breaching) {
      const critical = voltageV <= this.config.criticalVoltageV;
      const threshold = critical ? this.config.criticalVoltageV : this.config.warningVoltageV;
      findings.push({
        status: 'active',
        key: 'low-voltage',
        faultType: critical ? 'BATTERY_VOLTAGE_CRITICAL' : 'BATTERY_VOLTAGE_LOW',
        severity: critical ? 'critical' : 'warning',
        confidence: critical ? 0.98 : 0.92,
        message: critical ? 'Battery voltage is critically low' : 'Battery voltage is low',
        evidence: [{
          signal: 'battery.voltage_v', value: voltageV, unit: 'V', threshold,
          description: `Battery voltage is at or below the configured ${critical ? 'critical' : 'warning'} limit`,
        }],
        suggestedAction: critical ? 'Land immediately in the nearest safe area' : 'Prepare to land and monitor battery voltage',
      });
    }

    const drop = this.recordAndCalculateDrop(sample.timestampMs, voltageV, currentA);
    if (drop !== undefined) {
      const dropRate = drop.rateVPerSecond;
      const loadSag = drop.currentRiseA !== undefined && drop.currentRiseA >= this.config.rapidDropCurrentRiseA;
      const dropState = this.dropLatch.update(
        dropRate >= this.config.rapidDropVPerSecond && !loadSag,
        sample.timestampMs,
        this.config.activationDelayMs,
        this.config.recoveryDelayMs,
      );
      if (dropState.cleared) findings.push({ status: 'cleared', key: 'rapid-drop' });
      if (dropState.breaching) findings.push({
        status: 'active',
        key: 'rapid-drop',
        faultType: 'BATTERY_VOLTAGE_RAPID_DROP',
        severity: 'warning',
        confidence: 0.88,
        message: 'Battery voltage is falling unusually fast',
        evidence: [{
          signal: 'battery.voltage_drop_v_per_s', value: dropRate, unit: 'V/s',
          threshold: this.config.rapidDropVPerSecond,
          description: 'Observed voltage drop rate exceeds the configured limit',
        }],
        suggestedAction: 'Reduce power demand and land as soon as safely possible',
      });
    }
    return findings;
  }

  reset(): void {
    this.voltageLatch.reset();
    this.dropLatch.reset();
    this.recent.length = 0;
    this.smoothed.length = 0;
  }

  /**
   * Drop rate of the smoothed voltage over the drop window, and how much the
   * smoothed current rose over the same span (undefined without current data).
   */
  private recordAndCalculateDrop(timestampMs: number, voltageV: number, currentA: number | undefined) {
    const last = this.recent.at(-1);
    if (last && timestampMs <= last.timestampMs) return undefined;
    this.recent.push({ timestampMs, voltageV, currentA });
    const smoothingCutoff = timestampMs - this.config.rapidDropSmoothingMs;
    while (this.recent[0].timestampMs < smoothingCutoff) this.recent.shift();
    const currents = this.recent.flatMap(point => (point.currentA === undefined ? [] : [point.currentA]));
    this.smoothed.push({
      timestampMs,
      voltageV: this.recent.reduce((sum, point) => sum + point.voltageV, 0) / this.recent.length,
      currentA: currents.length ? currents.reduce((sum, value) => sum + value, 0) / currents.length : undefined,
    });
    const cutoff = timestampMs - this.config.rapidDropWindowMs;
    while (this.smoothed.length > 1 && this.smoothed[1].timestampMs <= cutoff) this.smoothed.shift();
    const first = this.smoothed[0];
    const now = this.smoothed.at(-1)!;
    const elapsedSeconds = (timestampMs - first.timestampMs) / 1_000;
    // A shorter span than the smoothing interval is still dominated by single readings.
    if (elapsedSeconds * 1_000 < this.config.rapidDropSmoothingMs) return undefined;
    return {
      rateVPerSecond: Math.max(0, (first.voltageV - now.voltageV) / elapsedSeconds),
      currentRiseA: first.currentA !== undefined && now.currentA !== undefined ? now.currentA - first.currentA : undefined,
    };
  }
}
