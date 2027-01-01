/**
 * Runs the app's own parsers, normalizers, feature extractor and rule
 * detectors over flight logs, so training data is exactly what the app sees.
 *
 *   npm run ml:extract -- --out-dir data/interim/windows --list flights.tsv
 *
 * flights.tsv: one "<flight_id>\t<path>" per line. Supported: .bin / .log
 * (ArduPilot DataFlash), .tlog (MAVLink telemetry) and .jsonl (canonical
 * samples from ml/ingestion/ulog_adapter.py). Per flight it writes
 * <id>.windows.csv, <id>.grid.csv (5 Hz signals) and <id>.rules.jsonl; existing outputs are skipped.
 * --rules-only re-runs just the rule detectors and rewrites every <id>.rules.jsonl
 * (after a rule change; the feature windows stay as they are).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import { createDefaultFaultDetectors, FaultDetectionEngine, FaultModelDetector, MavlinkTelemetryNormalizer } from '../../apps/live-viewer/src/analysis';
import type { TelemetrySample } from '../../apps/live-viewer/src/analysis';
import { FEATURE_NAMES, WindowFeatureExtractor, type FeatureWindow, type GridPoint } from '../../apps/live-viewer/src/analysis/ml/window-features';
import { MavlinkFrameParser, MavlinkMessageDecoder, MavlinkMetadataRegistry, parseFromFileMap } from '../../apps/live-viewer/src/mavlink';
import { BUNDLED_DIALECT_FILES, BUNDLED_DIALECT_ROOT } from '../../apps/live-viewer/src/mavlink/bundled-dialect';
import { parseTlogBytes } from '../../apps/live-viewer/src/services/tlog-codec';
import { DataFlashTelemetryAdapter, type DataFlashRecord } from '../../apps/saved-log-viewer/ai-entry';

// Bundled to ml/.build/ as CommonJS, so __dirname is two levels below the repo root.
const ROOT = resolve(__dirname, '../..');
// High-rate DataFlash messages are thinned to 20 Hz; the feature grid is 5 Hz.
const DATAFLASH_INTERVAL_MS = 50;

type SampleSink = (sample: TelemetrySample) => void;

function dataflashSamples(path: string, sink: SampleSink): void {
  const context = vm.createContext({ console, TextDecoder, TextEncoder, setTimeout });
  context.window = context;
  vm.runInContext(readFileSync(join(ROOT, 'apps/saved-log-viewer/dataflash.js'), 'utf8'), context);
  const bytes = readFileSync(path);
  context.inputBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const text = extname(path).toLowerCase() === '.log';
  const records = vm.runInContext(`(() => {
    const log = new ${text ? 'textlogfile' : 'logfile'}(inputBuffer);
    return log.get_records(null, null, new Proxy({}, { get: (_, name) => ['PARM', 'MSG', 'ERR', 'VER', 'FMT'].includes(name) ? undefined : ${DATAFLASH_INTERVAL_MS} }));
  })()`, context) as DataFlashRecord[];
  const adapter = new DataFlashTelemetryAdapter();
  for (const record of records) sink(adapter.normalize(record));
}

let registry: MavlinkMetadataRegistry | undefined;
function mavlinkRegistry(): MavlinkMetadataRegistry {
  if (registry) return registry;
  (globalThis as { DOMParser?: unknown }).DOMParser = new Window().DOMParser;
  const files = new Map(BUNDLED_DIALECT_FILES.map(name =>
    [name, readFileSync(join(ROOT, 'apps/live-viewer/public/dialects', name), 'utf8')]));
  registry = new MavlinkMetadataRegistry();
  registry.loadFromJsonString(parseFromFileMap(files, BUNDLED_DIALECT_ROOT));
  return registry;
}

function tlogSamples(path: string, sink: SampleSink): void {
  const parser = new MavlinkFrameParser(mavlinkRegistry());
  const decoder = new MavlinkMessageDecoder(mavlinkRegistry());
  const normalizer = new MavlinkTelemetryNormalizer('tlog');
  let timestampMs = 0;
  parser.onFrame(frame => {
    const message = decoder.decode(frame);
    const sample = message && normalizer.normalize(message, timestampMs);
    if (sample) sink(sample);
  });
  for (const record of parseTlogBytes(new Uint8Array(readFileSync(path)))) {
    timestampMs = record.timestampUs / 1000;
    parser.parse(record.packet);
  }
}

function jsonlSamples(path: string, sink: SampleSink): void {
  for (const line of readFileSync(path, 'utf8').split('\n')) if (line.trim()) sink(JSON.parse(line) as TelemetrySample);
}

const READERS: Record<string, (path: string, sink: SampleSink) => void> = {
  '.bin': dataflashSamples, '.log': dataflashSamples, '.tlog': tlogSamples, '.jsonl': jsonlSamples,
};

/** Scalar 5 Hz signals written to <id>.grid.csv for models that read raw sequences. */
const GRID_COLUMNS = ['voltage', 'current', 'accel', 'gyro', 'roll', 'pitch', 'rollError', 'pitchError', 'rateError', 'climb', 'airspeed', 'groundSpeed',
  'ekfVelocity', 'ekfPosition', 'ekfHeight', 'ekfCompass', 'north', 'east', 'down', 'velocityNorth', 'velocityEast', 'velocityDown',
  'positionError', 'heightError'] as const satisfies ReadonlyArray<keyof GridPoint>;
const compact = (value: number | string | undefined) => typeof value === 'number' ? Number(value.toPrecision(7)) : '';

function extract(id: string, path: string, outDir: string, rulesOnly = false): string {
  const reader = READERS[extname(path).toLowerCase()];
  if (!reader) throw new Error(`unsupported file type: ${path}`);
  const grid: string[] = [['t_ms', 'phase', ...GRID_COLUMNS, 'actuator_mean', 'actuator_min', 'actuator_max'].join(',')];
  const extractor = new WindowFeatureExtractor((atMs, point, phase) => {
    const outputs = (point.actuators ?? []).filter(value => value !== undefined);
    const actuators = outputs.length ? [outputs.reduce((sum, value) => sum + value, 0) / outputs.length, Math.min(...outputs), Math.max(...outputs)] : ['', '', ''];
    grid.push([atMs, phase, ...GRID_COLUMNS.map(name => compact(point[name])), ...actuators.map(compact)].join(','));
  });
  const rules = new FaultDetectionEngine(createDefaultFaultDetectors().filter(detector => !(detector instanceof FaultModelDetector)));
  const windows: FeatureWindow[] = [];
  const findings: string[] = [];
  rules.onFaultEvent(event => {
    if (event.type !== 'created') return;
    const { detectorId, faultType, severity, confidence, startedAtMs } = event.fault;
    findings.push(JSON.stringify({ detectorId, faultType, severity, confidence, startedAtMs }));
  });
  let samples = 0;
  let firstMs: number | undefined;
  let lastMs = -Infinity;
  reader(path, sample => {
    // Detectors and the grid require non-decreasing time; drop out-of-order rows.
    if (!Number.isFinite(sample.timestampMs) || sample.timestampMs < lastMs) return;
    lastMs = sample.timestampMs;
    firstMs ??= sample.timestampMs;
    samples += 1;
    if (!rulesOnly) windows.push(...extractor.push(sample));
    rules.processSample(sample);
  });
  const base = join(outDir, id);
  writeFileSync(`${base}.rules.jsonl`, findings.join('\n') + (findings.length ? '\n' : ''));
  if (rulesOnly) return `${id}: ${samples} samples, ${findings.length} rule faults`;
  const header = ['end_ms', 'phase', 'family', ...FEATURE_NAMES].join(',');
  const rows = windows.map(window => [window.endMs, window.phase, window.family, ...window.features.map(value => value ?? '')].join(','));
  writeFileSync(`${base}.grid.csv`, grid.join('\n') + '\n');
  writeFileSync(`${base}.windows.csv.part`, [header, ...rows].join('\n') + '\n');
  renameSync(`${base}.windows.csv.part`, `${base}.windows.csv`);
  return `${id}: ${samples} samples, ${windows.length} windows, ${findings.length} rule faults, ${(((lastMs - (firstMs ?? lastMs)) / 1000)).toFixed(0)} s`;
}

function main(): number {
  const args = process.argv.slice(2);
  const option = (name: string) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };
  const outDir = option('--out-dir');
  const list = option('--list');
  const rulesOnly = args.includes('--rules-only');
  if (!outDir || !list) {
    console.error('usage: extract-windows --out-dir DIR --list FLIGHTS.tsv [--rules-only]');
    return 2;
  }
  mkdirSync(outDir, { recursive: true });
  let failures = 0;
  for (const line of readFileSync(list, 'utf8').split('\n')) {
    const [id, path] = line.split('\t');
    if (!id || !path) continue;
    if (!rulesOnly && existsSync(join(outDir, `${id}.windows.csv`))) continue;
    try {
      console.log(extract(id, path, outDir, rulesOnly));
    } catch (error) {
      failures += 1;
      console.error(`${id}: FAILED ${(error as Error).message}`);
    }
  }
  return failures ? 1 : 0;
}

process.exitCode = main();
