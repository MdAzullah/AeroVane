import type { DetectorFinding, FaultDetector } from '../detector';
import type { TelemetrySample } from '../types';
import { ConditionLatch } from './condition-latch';
import {
  DEFAULT_BATTERY_DETECTOR_CONFIG,
  type BatteryDetectorConfig,
} from './config';

/** Pack sizes drones use. Odd sizes are left out: 5S and 6S, for example, overlap in voltage. */
const PACK_CELLS = [3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24];
/** A full high-voltage LiPo cell reaches 4.35 V. */
const MAX_CELL_V = 4.36;
/** An aircraft limit below this per cell is a leftover default (ArduPilot: 10.5 V), not a real setting for the pack. */
const MIN_PLAUSIBLE_LIMIT_CELL_V = 2.7;
/** A limit at or above a full cell would always alarm. */
const MAX_PLAUSIBLE_LIMIT_CELL_V = 4.2;
/** Below this no pack is connected, e.g. a flight controller running from USB. */
const MIN_PACK_V = 2;

interface BatteryPoint { timestampMs: number; voltageV: number; currentA?: number }

/** Watches each battery on its own; a second pack may have a different size. */
export class BatteryFaultDetector implements FaultDetector {
  readonly id = 'battery';
  private readonly packs = new Map<number, BatteryPack>();
  private readonly config: BatteryDetectorConfig;

  constructor(config: Partial<BatteryDetectorConfig> = {}) {
    this.config = { ...DEFAULT_BATTERY_DETECTOR_CONFIG, ...config };
  }

  evaluate(sample: Readonly<TelemetrySample>): readonly DetectorFinding[] {
    const index = sample.values['battery.index'] ?? 0;
    let pack = this.packs.get(index);
    if (!pack) this.packs.set(index, pack = new BatteryPack(this.config));
    const findings = pack.evaluate(sample);
    if (index === 0) return findings;
    return findings.map(finding => finding.status === 'cleared'
      ? { ...finding, key: `${finding.key}-${index + 1}` }
      : {
        ...finding, key: `${finding.key}-${index + 1}`, message: `Battery ${index + 1}: ${finding.message}`,
        evidence: finding.evidence.map(item => ({ ...item, description: `Battery ${index + 1}. ${item.description}` })),
      });
  }

  reset(): void {
    this.packs.clear();
  }
}

class BatteryPack {
  private readonly voltageLatch = new ConditionLatch();
  private readonly dropLatch = new ConditionLatch();
  /** Raw samples from the last smoothing interval. */
  private readonly recent: BatteryPoint[] = [];
  /** Smoothed values over the drop window. */
  private readonly smoothed: BatteryPoint[] = [];
  /** Highest smoothed voltage seen; one noisy reading must not change the estimated cell count. */
  private peakV = 0;
  private aircraftLowV?: number;
  private aircraftCriticalV?: number;

  constructor(private readonly config: BatteryDetectorConfig) {}

  evaluate(sample: Readonly<TelemetrySample>): readonly DetectorFinding[] {
    this.aircraftLowV = sample.values['battery.low_limit_v'] ?? this.aircraftLowV;
    this.aircraftCriticalV = sample.values['battery.critical_limit_v'] ?? this.aircraftCriticalV;
    const voltageV = sample.values['battery.voltage_v'];
    // 0 V (or less) means "not measured", e.g. an empty second battery slot.
    if (voltageV === undefined || !(voltageV > 0) || (this.peakV === 0 && voltageV < MIN_PACK_V)) return [];
    const rawCurrentA = sample.values['battery.current_a'];
    const currentA = rawCurrentA !== undefined && rawCurrentA >= 0 ? rawCurrentA : undefined;

    const drop = this.recordAndCalculateDrop(sample.timestampMs, voltageV, currentA);
    this.peakV = Math.max(this.peakV, this.smoothed.at(-1)!.voltageV);
    const limits = this.limits();

    const findings: DetectorFinding[] = [];
    const voltageState = this.voltageLatch.update(
      voltageV <= limits.warningV,
      sample.timestampMs,
      this.config.activationDelayMs,
      this.config.recoveryDelayMs,
    );
    if (voltageState.cleared) findings.push({ status: 'cleared', key: 'low-voltage' });
    if (voltageState.breaching) {
      const critical = voltageV <= limits.criticalV;
      const threshold = critical ? limits.criticalV : limits.warningV;
      findings.push({
        status: 'active',
        key: 'low-voltage',
        faultType: critical ? 'BATTERY_VOLTAGE_CRITICAL' : 'BATTERY_VOLTAGE_LOW',
        severity: critical ? 'critical' : 'warning',
        confidence: critical ? 0.98 : 0.92,
        message: critical ? 'Battery voltage is critically low' : 'Battery voltage is low',
        evidence: [{
          signal: 'battery.voltage_v', value: voltageV, unit: 'V', threshold,
          description: limits.source,
        }],
        suggestedAction: critical ? 'Land immediately in the nearest safe area' : 'Prepare to land and monitor battery voltage',
      });
    }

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

  /** The aircraft's own low-battery settings when known, otherwise an estimate from the cell count. */
  private limits(): { warningV: number; criticalV: number; source: string } {
    const { warningCellV, criticalCellV } = this.config;
    // shortcut: a pack connected part-used can look one size smaller, so the warning comes late; add a cell-count setting if users need it without parameters.
    const cells = PACK_CELLS.find(count => this.peakV <= count * MAX_CELL_V) ?? Math.ceil(this.peakV / MAX_CELL_V);
    const plausible = (limitV: number | undefined) => (limitV !== undefined && limitV >= cells * MIN_PLAUSIBLE_LIMIT_CELL_V && limitV < cells * MAX_PLAUSIBLE_LIMIT_CELL_V ? limitV : undefined);
    const low = plausible(this.aircraftLowV);
    const critical = plausible(this.aircraftCriticalV);
    const ratio = criticalCellV / warningCellV;
    if (low !== undefined || critical !== undefined) {
      return {
        warningV: low ?? roundV(critical! / ratio), criticalV: critical ?? roundV(low! * ratio),
        source: 'Limit set on the aircraft (BATT_LOW_VOLT, BATT_CRT_VOLT)',
      };
    }
    return {
      warningV: roundV(cells * warningCellV), criticalV: roundV(cells * criticalCellV),
      source: `Limit estimated for a ${cells}-cell battery. Load the aircraft parameters to use its own limit`,
    };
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

function roundV(value: number): number {
  return Number(value.toFixed(2));
}
