/**
 * Scores the v2 portable fault models exported by ml/pipeline/portable_export.py.
 * Every function mirrors its Python reference; ml-v2-parity.test.ts checks both
 * give the same numbers on the same windows.
 */
import { FEATURE_NAMES, type FeatureVector } from './window-features';

/** Parallel arrays; node i is a leaf when feature[i] === -1. */
export interface PortableTree {
  feature: number[];
  threshold: number[];
  left: number[];
  right: number[];
  value: number[];
  /** Where a missing value goes at each split (boosted trees only). */
  missing_left?: boolean[];
}

export interface IsolationForestModel {
  kind: 'isolation-forest';
  normaliser: number;
  trees: PortableTree[];
  feature_indices: number[];
  imputation: number[];
  threshold: number;
}

export interface BoostedTreesModel {
  kind: 'gradient-boosted-trees';
  classes: string[];
  baseline: number[];
  link: 'sigmoid' | 'softmax';
  /** One list of trees per output (one output for sigmoid, one per class for softmax). */
  trees: PortableTree[][];
  feature_indices: number[];
}

export interface IsotonicCalibration { kind: 'isotonic'; x: number[]; y: number[] }

export interface PortableFaultModel {
  schema_version: '2.0.0';
  model_kind: 'aerovane-fault-model';
  advisory_only: true;
  version: string;
  family: string;
  features: string[];
  window: { grid_ms: number; window_ms: number; stride_ms: number };
  persistence_windows: number;
  explanation: { median: number[]; scale: number[] };
  normal_model: IsolationForestModel;
  classifier?: BoostedTreesModel;
  calibration?: IsotonicCalibration;
  decision_threshold?: number;
  /** Written by ml/pipeline/release.py from the test-split gate. */
  release?: { approved: boolean; approved_faults: string[]; evaluated_on: string; summary: string };
}

export function validatePortableFaultModel(value: unknown): PortableFaultModel | null {
  if (!value || typeof value !== 'object') return null;
  const model = value as PortableFaultModel;
  if (model.schema_version !== '2.0.0' || model.model_kind !== 'aerovane-fault-model' || model.advisory_only !== true) return null;
  // The extractor and the model must agree on the feature layout, name by name. New features are
  // only ever appended, so a model trained on an earlier, shorter list still lines up.
  if (!model.features?.length || model.features.some((name, index) => name !== FEATURE_NAMES[index])) return null;
  if (!Number.isInteger(model.persistence_windows) || model.persistence_windows < 1) return null;
  if (model.explanation?.median?.length !== model.features.length || model.explanation?.scale?.length !== model.features.length) return null;
  const normal = model.normal_model;
  if (normal?.kind !== 'isolation-forest' || !normal.trees?.length || normal.imputation?.length !== normal.feature_indices?.length) return null;
  if (!normal.trees.every(validTree) || !Number.isFinite(normal.threshold) || !(normal.normaliser > 0)) return null;
  if (model.classifier) {
    const classifier = model.classifier;
    if (classifier.kind !== 'gradient-boosted-trees' || !classifier.classes.includes('normal')) return null;
    if (classifier.trees.length !== classifier.baseline.length || !classifier.trees.every(trees => trees.every(validTree))) return null;
    if (!model.calibration || model.calibration.x.length !== model.calibration.y.length || model.calibration.x.length === 0) return null;
    if (!Number.isFinite(model.decision_threshold)) return null;
  }
  return model;
}

function validTree(tree: PortableTree): boolean {
  const count = tree.feature?.length;
  if (!count || ![tree.threshold, tree.left, tree.right, tree.value].every(array => array?.length === count)) return false;
  for (let node = 0; node < count; node += 1) {
    if (tree.feature[node] === -1) continue;
    if (!(tree.feature[node] >= 0 && tree.feature[node] < FEATURE_NAMES.length)) return false;
    // Children always come after their parent, so walking a tree always terminates.
    if (!(tree.left[node] > node && tree.left[node] < count && tree.right[node] > node && tree.right[node] < count)) return false;
  }
  return true;
}

function walk(tree: PortableTree, x: ReadonlyArray<number | null>): number {
  let node = 0;
  while (tree.feature[node] !== -1) {
    const value = x[tree.feature[node]];
    const goLeft = value === null || value === undefined || !Number.isFinite(value)
      ? tree.missing_left?.[node] ?? true
      : value <= tree.threshold[node];
    node = goLeft ? tree.left[node] : tree.right[node];
  }
  return tree.value[node];
}

/** Isolation-forest anomaly score in 0..1; higher = less like normal flight. */
export function isolationScore(model: IsolationForestModel, features: FeatureVector): number {
  // The forest was trained on a subset of features with missing values filled by medians.
  const x: Array<number | null> = new Array(FEATURE_NAMES.length).fill(null);
  model.feature_indices.forEach((index, position) => {
    const value = features[index];
    x[index] = value === null || !Number.isFinite(value) ? model.imputation[position] : value;
  });
  const total = model.trees.reduce((sum, tree) => sum + walk(tree, x), 0);
  return 2 ** (-(total / model.trees.length) / model.normaliser);
}

/** Class probabilities in model.classes order. */
export function boostedProbabilities(model: BoostedTreesModel, features: FeatureVector): number[] {
  const used = new Set(model.feature_indices);
  const x = features.map((value, index) => used.has(index) ? value : null);
  const raw = model.baseline.map((base, output) => model.trees[output].reduce((sum, tree) => sum + walk(tree, x), base));
  if (model.link === 'sigmoid') {
    const p = 1 / (1 + Math.exp(-raw[0]));
    return [1 - p, p];
  }
  const peak = Math.max(...raw);
  const exp = raw.map(value => Math.exp(value - peak));
  const total = exp.reduce((sum, value) => sum + value, 0);
  return exp.map(value => value / total);
}

/** Piecewise-linear isotonic map, clipped at both ends (numpy.interp semantics). */
export function applyIsotonic(calibration: IsotonicCalibration, score: number): number {
  const { x, y } = calibration;
  if (score <= x[0]) return y[0];
  if (score >= x[x.length - 1]) return y[y.length - 1];
  let high = 1;
  while (x[high] < score) high += 1;
  const low = high - 1;
  if (x[high] === x[low]) return y[high];
  return y[low] + (y[high] - y[low]) * (score - x[low]) / (x[high] - x[low]);
}
