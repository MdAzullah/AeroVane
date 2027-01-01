import type { DetectorFinding, FaultDetector } from '../detector';
import type { FaultEvidence, TelemetrySample, VehicleFamily } from '../types';
import { applyIsotonic, boostedProbabilities, isolationScore, validatePortableFaultModel, type PortableFaultModel } from './portable-ensemble';
import { FEATURE_NAMES, STRIDE_MS, WindowFeatureExtractor, type FeatureName, type FeatureVector, type FeatureWindow } from './window-features';

/** Classifier classes -> app fault types (see fault-presentation.ts). */
const FAULT_TYPES: Readonly<Record<string, string>> = {
  engine_failure: 'ML_ENGINE_FAILURE',
  control_surface_failure: 'ML_CONTROL_SURFACE_FAILURE',
  navigation_state_estimation: 'ML_NAVIGATION_ANOMALY',
  vibration_mechanical: 'ML_MECHANICAL_ANOMALY',
};

const FAULT_NAMES: Readonly<Record<string, string>> = {
  engine_failure: 'engine or motor failure',
  control_surface_failure: 'control-surface failure',
  navigation_state_estimation: 'navigation or estimator fault',
  vibration_mechanical: 'mechanical fault',
};

export const FEATURE_LABELS: Readonly<Record<FeatureName, { label: string; unit?: string }>> = {
  battery_voltage_slope_pct_s: { label: 'Battery voltage trend', unit: '%/s' },
  battery_sag_ratio: { label: 'Battery voltage sag', unit: 'ratio' },
  battery_current_slope_pct_s: { label: 'Battery current trend', unit: '%/s' },
  accel_mag_mean: { label: 'Acceleration', unit: 'm/s²' },
  accel_mag_std: { label: 'Acceleration variation', unit: 'm/s²' },
  gyro_mag_mean: { label: 'Rotation rate', unit: 'rad/s' },
  gyro_mag_std: { label: 'Rotation-rate variation', unit: 'rad/s' },
  gyro_mag_max: { label: 'Peak rotation rate', unit: 'rad/s' },
  roll_abs_max: { label: 'Peak roll', unit: 'rad' },
  pitch_abs_max: { label: 'Peak pitch', unit: 'rad' },
  roll_std: { label: 'Roll variation', unit: 'rad' },
  pitch_std: { label: 'Pitch variation', unit: 'rad' },
  roll_error_abs_mean: { label: 'Roll error', unit: 'rad' },
  pitch_error_abs_mean: { label: 'Pitch error', unit: 'rad' },
  attitude_error_abs_max: { label: 'Peak attitude error', unit: 'rad' },
  climb_rate_mean: { label: 'Climb rate', unit: 'm/s' },
  climb_rate_std: { label: 'Climb-rate variation', unit: 'm/s' },
  airspeed_mean: { label: 'Airspeed', unit: 'm/s' },
  airspeed_slope: { label: 'Airspeed trend', unit: 'm/s²' },
  ground_speed_mean: { label: 'Ground speed', unit: 'm/s' },
  throttle_mean: { label: 'Throttle', unit: '%' },
  vibration_max: { label: 'Peak vibration', unit: 'm/s²' },
  ekf_ratio_max: { label: 'EKF innovation ratio', unit: 'ratio' },
  gps_satellites_min: { label: 'Satellites', unit: 'count' },
  gps_hdop_max: { label: 'GPS HDOP', unit: 'ratio' },
  actuator_spread_mean: { label: 'Output spread', unit: 'us' },
  actuator_max_mean: { label: 'Highest output', unit: 'us' },
  actuator_saturation_frac: { label: 'Outputs at their limit', unit: 'ratio' },
  actuator_std_max: { label: 'Output activity', unit: 'us' },
  rate_error_abs_mean: { label: 'Rotation-rate error', unit: 'rad/s' },
  rate_error_abs_max: { label: 'Peak rotation-rate error', unit: 'rad/s' },
  ekf_velocity_ratio_max: { label: 'EKF velocity check', unit: 'ratio' },
  ekf_position_ratio_max: { label: 'EKF position check', unit: 'ratio' },
  ekf_height_ratio_max: { label: 'EKF height check', unit: 'ratio' },
  ekf_compass_ratio_max: { label: 'EKF compass check', unit: 'ratio' },
  position_jump_max: { label: 'Position jump', unit: 'm' },
  height_jump_max: { label: 'Height jump', unit: 'm' },
  position_velocity_gap: { label: 'Position drift', unit: 'm' },
  height_velocity_gap: { label: 'Height drift', unit: 'm' },
  position_error_mean: { label: 'Distance from target position', unit: 'm' },
  height_error_mean: { label: 'Distance from target height', unit: 'm' },
  height_std: { label: 'Height variation', unit: 'm' },
};

interface Score { probability: number; fault: string; source: 'classifier' | 'normal_model' }

/**
 * Advisory ML detector for the v2 per-family models. It shares the feature
 * extractor with training, routes by vehicle family, and alerts only after
 * `persistence_windows` consecutive windows meet the validated threshold.
 * Families without an approved model (and `unknown`) produce nothing.
 */
export class FaultModelDetector implements FaultDetector {
  readonly id = 'ml-fault-model';
  private readonly models = new Map<VehicleFamily, PortableFaultModel>();
  private readonly extractor = new WindowFeatureExtractor();
  private run = 0;
  private lastWindowEndMs?: number;
  private activeKey?: string;

  constructor(artifacts: readonly unknown[]) {
    for (const artifact of artifacts) {
      const model = validatePortableFaultModel(artifact);
      if (model?.release?.approved) this.models.set(model.family as VehicleFamily, model);
    }
  }

  get families(): VehicleFamily[] { return [...this.models.keys()]; }

  evaluate(sample: Readonly<TelemetrySample>): readonly DetectorFinding[] {
    if (this.models.size === 0) return [];
    const findings: DetectorFinding[] = [];
    for (const window of this.extractor.push(sample)) {
      const model = this.models.get(window.family);
      const score = model && window.phase === 'flying' ? this.score(model, window.features) : undefined;
      // Only fault classes that passed the release gate may alert.
      const approved = score !== undefined && model!.release!.approved_faults.includes(score.fault);
      const above = approved && score!.probability >= this.threshold(model!, score!);
      // Persistence counts windows exactly one stride apart, as in ml/pipeline/train.py.
      const consecutive = this.lastWindowEndMs !== undefined && window.endMs - this.lastWindowEndMs === STRIDE_MS;
      this.lastWindowEndMs = window.endMs;
      this.run = above ? (consecutive ? this.run + 1 : 1) : 0;
      if (above && this.run >= model!.persistence_windows) {
        const key = `ml-${score!.fault}`;
        if (this.activeKey && this.activeKey !== key) findings.push({ status: 'cleared', key: this.activeKey });
        this.activeKey = key;
        findings.push(this.finding(model!, window, score!));
      } else if (!above && this.activeKey) {
        findings.push({ status: 'cleared', key: this.activeKey });
        this.activeKey = undefined;
      }
    }
    return findings;
  }

  reset(): void {
    this.extractor.reset();
    this.run = 0;
    this.lastWindowEndMs = undefined;
    this.activeKey = undefined;
  }

  private threshold(model: PortableFaultModel, score: Score): number {
    return score.source === 'classifier' ? model.decision_threshold! : model.normal_model.threshold;
  }

  private score(model: PortableFaultModel, features: FeatureVector): Score {
    if (!model.classifier || !model.calibration) {
      return { probability: isolationScore(model.normal_model, features), fault: 'unusual_behaviour', source: 'normal_model' };
    }
    const probabilities = boostedProbabilities(model.classifier, features);
    const classes = model.classifier.classes;
    const normalIndex = classes.indexOf('normal');
    let best = -1;
    probabilities.forEach((p, index) => { if (index !== normalIndex && (best < 0 || p > probabilities[best])) best = index; });
    return { probability: applyIsotonic(model.calibration, 1 - probabilities[normalIndex]), fault: classes[best], source: 'classifier' };
  }

  private finding(model: PortableFaultModel, window: FeatureWindow, score: Score): DetectorFinding {
    const drivers = explain(model, window.features);
    const name = FAULT_NAMES[score.fault] ?? 'unusual flight behaviour';
    const calibrated = score.source === 'classifier';
    const evidence: FaultEvidence[] = [
      calibrated
        ? { signal: 'ml.fault_probability', value: score.probability, unit: 'probability', threshold: model.decision_threshold, description: `Calibrated on past flights, from the last 5 s (model ${model.version})` }
        : { signal: 'ml.anomaly_probability', value: score.probability, unit: 'probability', threshold: model.normal_model.threshold, description: `How unlike normal flight this is; not a probability (model ${model.version})` },
      ...drivers.map(({ name: feature, value, typical }) => ({
        signal: `ml.feature.${feature}`, value, unit: FEATURE_LABELS[feature].unit,
        typical, description: 'Compared with normal flights of this aircraft type',
      })),
    ];
    const because = drivers.map(driver => FEATURE_LABELS[driver.name].label.toLowerCase()).join(', ');
    return {
      status: 'active', key: `ml-${score.fault}`, faultType: FAULT_TYPES[score.fault] ?? 'ML_FLIGHT_ANOMALY',
      severity: score.probability >= 0.9 ? 'warning' : 'caution',
      confidence: calibrated ? score.probability : 0.5,
      message: `Possible ${name}${because ? `: unusual ${because}` : ''}`,
      evidence,
      suggestedAction: 'Cross-check with the rule-based findings and the graphs; land safely for inspection if it persists',
    };
  }
}

/** Top three features by robust z-score against normal flight of this family. */
export function explain(model: PortableFaultModel, features: FeatureVector): Array<{ name: FeatureName; value: number; typical: number; z: number }> {
  const used = new Set(model.classifier?.feature_indices ?? model.normal_model.feature_indices);
  return FEATURE_NAMES.flatMap((name, index) => {
    const value = features[index];
    if (!used.has(index) || value === null || !Number.isFinite(value)) return [];
    const typical = model.explanation.median[index];
    return [{ name, value, typical, z: Math.abs(value - typical) / model.explanation.scale[index] }];
  }).sort((a, b) => b.z - a.z).slice(0, 3);
}
