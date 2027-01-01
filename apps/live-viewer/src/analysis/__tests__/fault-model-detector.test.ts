import { describe, expect, it } from 'vitest';
import type { DetectorFinding } from '../detector';
import { FaultModelDetector, explain } from '../ml/fault-model-detector';
import type { PortableFaultModel, PortableTree } from '../ml/portable-ensemble';
import { FEATURE_NAMES } from '../ml/window-features';
import { presentFaultNotification } from '../fault-presentation';
import type { TelemetrySample, VehicleFamily } from '../types';

const leaf = (value: number): PortableTree => ({ feature: [-1], threshold: [0], left: [-1], right: [-1], value: [value] });
const zeros = () => FEATURE_NAMES.map(() => 0);

/** A fixed-wing model whose classifier always says P(engine failure) ≈ 0.88. */
function model(overrides: Partial<PortableFaultModel> = {}): PortableFaultModel {
  return {
    schema_version: '2.0.0', model_kind: 'aerovane-fault-model', advisory_only: true, version: 'test',
    family: 'fixed_wing', features: [...FEATURE_NAMES], window: { grid_ms: 200, window_ms: 5000, stride_ms: 2500 },
    persistence_windows: 2,
    explanation: { median: zeros(), scale: FEATURE_NAMES.map(() => 1) },
    normal_model: { kind: 'isolation-forest', normaliser: 1, trees: [leaf(1)], feature_indices: [0], imputation: [0], threshold: 0.99 },
    classifier: { kind: 'gradient-boosted-trees', classes: ['engine_failure', 'normal'], baseline: [0, 0], link: 'softmax',
      trees: [[leaf(2)], [leaf(0)]], feature_indices: FEATURE_NAMES.map((_, index) => index) },
    calibration: { kind: 'isotonic', x: [0, 1], y: [0, 1] },
    decision_threshold: 0.5,
    release: { approved: true, approved_faults: ['engine_failure'], evaluated_on: 'test', summary: '' },
    ...overrides,
  };
}

function fly(detector: FaultModelDetector, family: VehicleFamily, seconds = 12): Array<{ t: number; finding: DetectorFinding }> {
  const out: Array<{ t: number; finding: DetectorFinding }> = [];
  for (let t = 0; t <= seconds * 1000; t += 100) {
    const sample: TelemetrySample = {
      timestampMs: t, source: 'tlog', flightPhase: 'flying', values: { 'speed.air_mps': 18 - t / 2000, 'attitude.roll_rad': 0 },
      vehicle: { systemId: 1, componentId: 1, mavType: 1, autopilot: 3, family },
    };
    for (const finding of detector.evaluate(sample)) out.push({ t, finding });
  }
  return out;
}

describe('FaultModelDetector', () => {
  it('alerts only after two consecutive windows, with a calibrated confidence', () => {
    const findings = fly(new FaultModelDetector([model()]), 'fixed_wing');
    const first = findings.find(item => item.finding.status === 'active')!;
    expect(first.t).toBeGreaterThanOrEqual(7_500);
    expect(first.t).toBeLessThan(10_000);
    if (first.finding.status !== 'active') throw new Error('expected an active finding');
    expect(first.finding.faultType).toBe('ML_ENGINE_FAILURE');
    expect(first.finding.confidence).toBeCloseTo(Math.exp(2) / (Math.exp(2) + 1));
    expect(first.finding.evidence[0].signal).toBe('ml.fault_probability');
  });

  it('stays silent for fault classes that did not pass the release gate', () => {
    const blocked = model({ release: { approved: true, approved_faults: ['control_surface_failure'], evaluated_on: 'test', summary: '' } });
    expect(fly(new FaultModelDetector([blocked]), 'fixed_wing')).toEqual([]);
  });

  it('ignores unapproved models and families without a model', () => {
    const unapproved = model({ release: { approved: false, approved_faults: [], evaluated_on: 'test', summary: '' } });
    expect(new FaultModelDetector([unapproved]).families).toEqual([]);
    expect(fly(new FaultModelDetector([model()]), 'multicopter')).toEqual([]);
    expect(fly(new FaultModelDetector([model()]), 'unknown')).toEqual([]);
  });

  it('rejects a model whose feature layout differs from the extractor', () => {
    expect(new FaultModelDetector([model({ features: [...FEATURE_NAMES].reverse() })]).families).toEqual([]);
  });

  it('explains with the features furthest from normal flight', () => {
    const features = FEATURE_NAMES.map(() => 0) as Array<number | null>;
    features[FEATURE_NAMES.indexOf('airspeed_slope')] = -4;
    features[FEATURE_NAMES.indexOf('roll_error_abs_mean')] = 0.5;
    expect(explain(model(), features).map(item => item.name).slice(0, 2)).toEqual(['airspeed_slope', 'roll_error_abs_mean']);
  });

  it('is presented as a plain-language AI advisory', () => {
    const active = fly(new FaultModelDetector([model()]), 'fixed_wing').find(item => item.finding.status === 'active')!.finding;
    if (active.status !== 'active') throw new Error('expected an active finding');
    const presented = presentFaultNotification({ ...active, detectorId: 'ml-fault-model' });
    expect(presented.title).toBe('Possible engine failure');
    expect(presented.isMachineLearned).toBe(true);
    expect(presented.reading).toMatch(/normally about/);
    expect(presented.certainty).toMatch(/^AI estimate: \d+% chance of a fault$/);
  });
});
