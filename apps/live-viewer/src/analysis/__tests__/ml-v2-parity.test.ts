import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { applyIsotonic, boostedProbabilities, isolationScore, validatePortableFaultModel } from '../ml/portable-ensemble';
import parityFixture from './fixtures/ml-v2-parity.json';

// Trained models live in ml/models/v2; only approved ones are copied into the app.
const MODELS = resolve(__dirname, '../../../../../ml/models/v2');

interface ParityCase {
  model: string;
  features: Array<number | null>;
  anomaly: number;
  probabilities?: number[];
  fault_probability?: number;
}
const fixture = parityFixture as { cases: ParityCase[] };

describe('v2 fault models: TypeScript scorer matches the Python reference', () => {
  const models = new Map<string, ReturnType<typeof validatePortableFaultModel>>();
  const model = (name: string) => {
    if (!models.has(name)) models.set(name, validatePortableFaultModel(JSON.parse(readFileSync(resolve(MODELS, name), 'utf8'))));
    return models.get(name)!;
  };

  it('validates every bundled model', () => {
    for (const name of new Set(fixture.cases.map(item => item.model))) expect(model(name), name).not.toBeNull();
  });

  it.each(fixture.cases.map((item, index) => [index, item] as [number, ParityCase]))('case %i', (_, item) => {
    const loaded = model(item.model)!;
    expect(isolationScore(loaded.normal_model, item.features)).toBeCloseTo(item.anomaly, 9);
    if (item.probabilities && loaded.classifier && loaded.calibration) {
      const probabilities = boostedProbabilities(loaded.classifier, item.features);
      probabilities.forEach((p, index) => expect(p).toBeCloseTo(item.probabilities![index], 9));
      const normal = loaded.classifier.classes.indexOf('normal');
      expect(applyIsotonic(loaded.calibration, 1 - probabilities[normal])).toBeCloseTo(item.fault_probability!, 9);
    }
  });
});
