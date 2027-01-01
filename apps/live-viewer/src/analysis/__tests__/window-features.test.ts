import { describe, expect, it } from 'vitest';
import { FEATURE_NAMES, STRIDE_MS, WINDOW_MS, WindowFeatureExtractor, type FeatureWindow } from '../ml/window-features';
import type { TelemetrySample } from '../types';

const index = (name: typeof FEATURE_NAMES[number]) => FEATURE_NAMES.indexOf(name);

function sample(timestampMs: number, values: Record<string, number>): TelemetrySample {
  return { timestampMs, source: 'tlog', values, flightPhase: 'flying' };
}

/** Battery voltage falling 0.1 V/s from 16 V, reported at `hz`. */
function run(hz: number, seconds = 12): FeatureWindow[] {
  const extractor = new WindowFeatureExtractor();
  const windows: FeatureWindow[] = [];
  for (let t = 0; t <= seconds * 1000; t += 1000 / hz) {
    windows.push(...extractor.push(sample(t, { 'battery.voltage_v': 16 - t / 10_000, 'attitude.roll_rad': 0.1, 'attitude.target_roll_rad': 0.05 })));
  }
  return windows;
}

describe('WindowFeatureExtractor', () => {
  it('emits five-second windows every stride', () => {
    const windows = run(10);
    // The 12.5 s window needs a sample after 12.5 s, which the 12 s flight never sends.
    expect(windows.map(window => window.endMs)).toEqual([WINDOW_MS, WINDOW_MS + STRIDE_MS, WINDOW_MS + 2 * STRIDE_MS]);
    expect(windows[0].features).toHaveLength(FEATURE_NAMES.length);
  });

  it('gives nearly the same features at 3 Hz and 200 Hz', () => {
    const slow = run(3)[1].features;
    const fast = run(200)[1].features;
    const slope = index('battery_voltage_slope_pct_s');
    expect(fast[slope]).toBeCloseTo(-100 * 0.1 / 15.5, 2);
    expect(slow[slope]).toBeCloseTo(fast[slope]!, 1);
    expect(slow[index('roll_error_abs_mean')]).toBeCloseTo(0.05);
  });

  it('reports missing signals as null, never zero', () => {
    const features = run(10)[0].features;
    expect(features[index('vibration_max')]).toBeNull();
    expect(features[index('actuator_spread_mean')]).toBeNull();
  });

  it('treats a signal that stopped updating as missing', () => {
    const extractor = new WindowFeatureExtractor();
    const windows: FeatureWindow[] = [];
    windows.push(...extractor.push(sample(0, { 'battery.voltage_v': 16 })));
    for (let t = 100; t <= 8_000; t += 100) windows.push(...extractor.push(sample(t, { 'attitude.roll_rad': 0 })));
    expect(windows.at(-1)!.features[index('battery_sag_ratio')]).toBeNull();
    expect(windows.at(-1)!.features[index('roll_abs_max')]).toBe(0);
  });

  it('keeps actuator channels aligned when one drops out of PWM range', () => {
    const extractor = new WindowFeatureExtractor();
    const windows: FeatureWindow[] = [];
    for (let t = 0; t <= 6_000; t += 100) {
      const swing = t % 400 < 200 ? 1_400 : 1_600;
      windows.push(...extractor.push(sample(t, {
        'actuator.output_1_us': t % 200 ? 0 : 1_500,
        'actuator.output_2_us': swing,
      })));
    }
    const features = windows[0].features;
    expect(features[index('actuator_std_max')]).toBeCloseTo(100, -1);
  });

  it('restarts after a long time gap instead of filling it', () => {
    const extractor = new WindowFeatureExtractor();
    for (let t = 0; t <= 6_000; t += 100) extractor.push(sample(t, { 'attitude.roll_rad': 0 }));
    const afterGap = extractor.push(sample(3_600_000, { 'attitude.roll_rad': 0 }));
    expect(afterGap).toEqual([]);
    const windows: FeatureWindow[] = [];
    for (let t = 3_600_100; t <= 3_606_000; t += 100) windows.push(...extractor.push(sample(t, { 'attitude.roll_rad': 0 })));
    expect(windows.map(window => window.endMs)).toEqual([3_605_000]);
  });
});
