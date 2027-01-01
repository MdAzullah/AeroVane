import type { FlightPhase, TelemetrySample, VehicleFamily } from '../types';

/**
 * Turns a stream of canonical samples into fixed five-second feature windows.
 *
 * Sources report at very different rates (PX4 ULog IMU ~200 Hz, DataFlash
 * 25-50 Hz, live telemetry 3-10 Hz). Statistics such as a standard deviation
 * change with the sample rate, so every source is first resampled onto the
 * same 5 Hz grid by holding each signal's latest value. A value older than
 * STALE_MS counts as missing. Training (via scripts/ml/extract-windows.ts)
 * and the in-app detector both run this exact code.
 */
export const GRID_MS = 200;
export const WINDOW_MS = 5_000;
export const STRIDE_MS = 2_500;
export const STALE_MS = 1_000;
const GRID_POINTS = WINDOW_MS / GRID_MS;
/** A window statistic needs at least this share of grid points present. */
const MIN_COVERAGE = 0.4;

export const FEATURE_NAMES = [
  'battery_voltage_slope_pct_s',
  'battery_sag_ratio',
  'battery_current_slope_pct_s',
  'accel_mag_mean',
  'accel_mag_std',
  'gyro_mag_mean',
  'gyro_mag_std',
  'gyro_mag_max',
  'roll_abs_max',
  'pitch_abs_max',
  'roll_std',
  'pitch_std',
  'roll_error_abs_mean',
  'pitch_error_abs_mean',
  'attitude_error_abs_max',
  'climb_rate_mean',
  'climb_rate_std',
  'airspeed_mean',
  'airspeed_slope',
  'ground_speed_mean',
  'throttle_mean',
  'vibration_max',
  'ekf_ratio_max',
  'gps_satellites_min',
  'gps_hdop_max',
  'actuator_spread_mean',
  'actuator_max_mean',
  'actuator_saturation_frac',
  'actuator_std_max',
  'rate_error_abs_mean',
  'rate_error_abs_max',
  'ekf_velocity_ratio_max',
  'ekf_position_ratio_max',
  'ekf_height_ratio_max',
  'ekf_compass_ratio_max',
  'position_jump_max',
  'height_jump_max',
  'position_velocity_gap',
  'height_velocity_gap',
  'position_error_mean',
  'height_error_mean',
  'height_std',
] as const;

export type FeatureName = typeof FEATURE_NAMES[number];
export type FeatureVector = Array<number | null>;

export interface FeatureWindow {
  /** Exclusive end of the window, in the source's timestamp domain. */
  endMs: number;
  phase: FlightPhase;
  family: VehicleFamily;
  features: FeatureVector;
}

/** One 200 ms snapshot of derived quantities; undefined = missing. */
export interface GridPoint {
  voltage?: number;
  current?: number;
  accel?: number;
  gyro?: number;
  roll?: number;
  pitch?: number;
  rollError?: number;
  pitchError?: number;
  climb?: number;
  airspeed?: number;
  groundSpeed?: number;
  throttle?: number;
  vibration?: number;
  ekf?: number;
  ekfVelocity?: number;
  ekfPosition?: number;
  ekfHeight?: number;
  ekfCompass?: number;
  /** Size of the roll/pitch/yaw rate error vector. */
  rateError?: number;
  /** Local position and velocity (NED). Only differences are used as features, never the position itself. */
  north?: number;
  east?: number;
  down?: number;
  velocityNorth?: number;
  velocityEast?: number;
  velocityDown?: number;
  positionError?: number;
  heightError?: number;
  satellites?: number;
  hdop?: number;
  /** Indexed by output channel; undefined where a channel is unused or out of PWM range. */
  actuators?: Array<number | undefined>;
}

const EKF_RATIO_SIGNALS = [
  'ekf.velocity_variance', 'ekf.position_variance', 'ekf.height_variance', 'ekf.compass_variance',
  'ekf.pos_horiz_variance', 'ekf.pos_vert_variance',
  'ekf.velocity_test_ratio', 'ekf.position_test_ratio', 'ekf.height_test_ratio', 'ekf.magnetometer_test_ratio',
];
/** PX4 log, ArduPilot log and live MAVLink names for the same check. */
const EKF_AXIS_SIGNALS = {
  ekfVelocity: ['ekf.velocity_test_ratio', 'ekf.velocity_variance'],
  ekfPosition: ['ekf.position_test_ratio', 'ekf.position_variance', 'ekf.pos_horiz_variance'],
  ekfHeight: ['ekf.height_test_ratio', 'ekf.height_variance', 'ekf.pos_vert_variance'],
  ekfCompass: ['ekf.magnetometer_test_ratio', 'ekf.compass_variance'],
} as const;
const ACTUATOR_SIGNALS = Array.from({ length: 16 }, (_, index) => `actuator.output_${index + 1}_us`);
const PWM_MIN = 800;
const PWM_MAX = 2_200;
const SATURATION_LOW = 1_050;
const SATURATION_HIGH = 1_950;

export class WindowFeatureExtractor {
  private readonly latest = new Map<string, { value: number; timestampMs: number }>();
  private readonly grid: Array<GridPoint | null> = [];
  private nextGridMs?: number;
  private nextWindowEndMs?: number;
  private phase: FlightPhase = 'unknown';
  private family: VehicleFamily = 'unknown';

  /** `onGridPoint` receives every 5 Hz snapshot, for models that read raw sequences. */
  constructor(private readonly onGridPoint?: (atMs: number, point: GridPoint, phase: FlightPhase) => void) {}

  /** Feeds one sample; returns every window that the sample completed. */
  push(sample: Readonly<TelemetrySample>): FeatureWindow[] {
    if (!Number.isFinite(sample.timestampMs)) return [];
    const windows: FeatureWindow[] = [];
    // After a gap longer than a window (clock jump, link reconnect) nothing in
    // the old grid is still relevant: restart rather than fill the gap tick by tick.
    if (this.nextGridMs !== undefined && sample.timestampMs - this.nextGridMs > WINDOW_MS) {
      this.grid.length = 0;
      this.latest.clear();
      this.nextGridMs = undefined;
      this.nextWindowEndMs = undefined;
    }
    // Grid ticks strictly before this sample see only earlier values.
    this.nextGridMs ??= sample.timestampMs;
    this.nextWindowEndMs ??= sample.timestampMs + WINDOW_MS;
    while (this.nextGridMs < sample.timestampMs) {
      const point = this.snapshot(this.nextGridMs);
      this.grid.push(point);
      this.onGridPoint?.(this.nextGridMs, point, this.phase);
      if (this.grid.length > GRID_POINTS) this.grid.shift();
      this.nextGridMs += GRID_MS;
      if (this.nextGridMs >= this.nextWindowEndMs && this.grid.length === GRID_POINTS) {
        windows.push({ endMs: this.nextWindowEndMs, phase: this.phase, family: this.family, features: computeFeatures(this.grid) });
        this.nextWindowEndMs += STRIDE_MS;
      }
    }
    for (const [signal, value] of Object.entries(sample.values)) {
      if (Number.isFinite(value)) this.latest.set(signal, { value, timestampMs: sample.timestampMs });
    }
    if (sample.flightPhase) this.phase = sample.flightPhase;
    if (sample.vehicle?.family) this.family = sample.vehicle.family;
    return windows;
  }

  reset(): void {
    this.latest.clear();
    this.grid.length = 0;
    this.nextGridMs = undefined;
    this.nextWindowEndMs = undefined;
    this.phase = 'unknown';
    this.family = 'unknown';
  }

  private value(signal: string, atMs: number): number | undefined {
    const entry = this.latest.get(signal);
    return entry && atMs - entry.timestampMs <= STALE_MS ? entry.value : undefined;
  }

  private snapshot(atMs: number): GridPoint {
    const get = (signal: string) => this.value(signal, atMs);
    const roll = get('attitude.roll_rad');
    const pitch = get('attitude.pitch_rad');
    const targetRoll = get('attitude.target_roll_rad');
    const targetPitch = get('attitude.target_pitch_rad');
    const down = get('velocity.down_mps');
    const north = get('velocity.north_mps');
    const east = get('velocity.east_mps');
    const ekf = EKF_RATIO_SIGNALS.map(get).filter(isNumber);
    const vibration = ['x', 'y', 'z'].map(axis => get(`vibration.${axis}_mps2`)).filter(isNumber);
    const first = (signals: readonly string[]) => signals.map(get).find(isNumber);
    const localNorth = get('position.north_m');
    const localEast = get('position.east_m');
    const localDown = get('position.down_m');
    const rateErrors = ([['x', 'roll'], ['y', 'pitch'], ['z', 'yaw']] as const).map(([axis, name]) =>
      difference(get(`imu.${axis}gyro_radps`) ?? get(`attitude.${name}speed_rad_per_s`), get(`attitude.target_${name}speed_rad_per_s`)));
    const actuators = ACTUATOR_SIGNALS.map(get).map(pulse => isNumber(pulse) && pulse >= PWM_MIN && pulse <= PWM_MAX ? pulse : undefined);
    return {
      voltage: get('battery.voltage_v'),
      current: get('battery.current_a'),
      accel: magnitude(get('imu.xacc_mps2'), get('imu.yacc_mps2'), get('imu.zacc_mps2')),
      gyro: magnitude(get('imu.xgyro_radps'), get('imu.ygyro_radps'), get('imu.zgyro_radps'))
        ?? magnitude(get('attitude.rollspeed_rad_per_s'), get('attitude.pitchspeed_rad_per_s'), get('attitude.yawspeed_rad_per_s')),
      roll,
      pitch,
      rollError: roll !== undefined && targetRoll !== undefined ? wrapAngle(roll - targetRoll) : undefined,
      pitchError: pitch !== undefined && targetPitch !== undefined ? wrapAngle(pitch - targetPitch) : undefined,
      climb: get('velocity.climb_mps') ?? (down !== undefined ? -down : undefined),
      airspeed: get('speed.air_mps'),
      groundSpeed: get('speed.ground_mps') ?? get('gps.ground_speed_mps') ?? magnitude(north, east),
      throttle: get('throttle.pct'),
      vibration: vibration.length ? Math.max(...vibration) : undefined,
      ekf: ekf.length ? Math.max(...ekf) : undefined,
      ekfVelocity: first(EKF_AXIS_SIGNALS.ekfVelocity),
      ekfPosition: first(EKF_AXIS_SIGNALS.ekfPosition),
      ekfHeight: first(EKF_AXIS_SIGNALS.ekfHeight),
      ekfCompass: first(EKF_AXIS_SIGNALS.ekfCompass),
      rateError: magnitude(...rateErrors),
      north: localNorth,
      east: localEast,
      down: localDown,
      velocityNorth: north,
      velocityEast: east,
      velocityDown: down,
      positionError: magnitude(difference(localNorth, get('position.target_north_m')), difference(localEast, get('position.target_east_m'))),
      heightError: magnitude(difference(localDown, get('position.target_down_m'))),
      satellites: get('gps.satellites'),
      hdop: get('gps.hdop'),
      actuators: actuators.some(isNumber) ? actuators : undefined,
    };
  }
}

/** Computes the FEATURE_NAMES vector from exactly GRID_POINTS snapshots. */
export function computeFeatures(grid: ReadonlyArray<GridPoint | null>): FeatureVector {
  const series = (key: Exclude<keyof GridPoint, 'actuators'>) => grid.map(point => point?.[key]);
  const voltage = series('voltage');
  const current = series('current');
  const accel = series('accel');
  const gyro = series('gyro');
  const roll = series('roll');
  const pitch = series('pitch');
  const rollError = series('rollError');
  const pitchError = series('pitchError');
  const climb = series('climb');
  const airspeed = series('airspeed');
  const actuators = grid.map(point => point?.actuators);
  const active = actuators.map(outputs => outputs?.filter(isNumber));
  const spreads = active.map(outputs => outputs ? Math.max(...outputs) - Math.min(...outputs) : undefined);
  const maxima = active.map(outputs => outputs ? Math.max(...outputs) : undefined);
  const saturation = active.map(outputs => outputs
    ? outputs.filter(pulse => pulse <= SATURATION_LOW || pulse >= SATURATION_HIGH).length / outputs.length
    : undefined);
  const absolute = (values: Array<number | undefined>) => values.map(value => value === undefined ? undefined : Math.abs(value));
  const voltageMean = stat(voltage, mean);
  const currentMean = stat(current, mean);
  const rollErrorMax = stat(absolute(rollError), max);
  const pitchErrorMax = stat(absolute(pitchError), max);

  const horizontal = unexplainedSteps(grid, [['north', 'velocityNorth'], ['east', 'velocityEast']]);
  const vertical = unexplainedSteps(grid, [['down', 'velocityDown']]);

  const features: Record<FeatureName, number | null> = {
    battery_voltage_slope_pct_s: ratio(stat(voltage, slope), voltageMean, 100),
    battery_sag_ratio: voltageMean !== null && voltageMean > 0 ? (voltageMean - stat(voltage, min)!) / voltageMean : null,
    // Offset keeps the ratio finite when an aircraft idles near zero amps.
    battery_current_slope_pct_s: ratio(stat(current, slope), currentMean === null ? null : Math.abs(currentMean) + 1, 100),
    accel_mag_mean: stat(accel, mean),
    accel_mag_std: stat(accel, std),
    gyro_mag_mean: stat(gyro, mean),
    gyro_mag_std: stat(gyro, std),
    gyro_mag_max: stat(gyro, max),
    roll_abs_max: stat(absolute(roll), max),
    pitch_abs_max: stat(absolute(pitch), max),
    roll_std: stat(roll, std),
    pitch_std: stat(pitch, std),
    roll_error_abs_mean: stat(absolute(rollError), mean),
    pitch_error_abs_mean: stat(absolute(pitchError), mean),
    attitude_error_abs_max: rollErrorMax === null && pitchErrorMax === null ? null : Math.max(rollErrorMax ?? 0, pitchErrorMax ?? 0),
    climb_rate_mean: stat(climb, mean),
    climb_rate_std: stat(climb, std),
    airspeed_mean: stat(airspeed, mean),
    airspeed_slope: stat(airspeed, slope),
    ground_speed_mean: stat(series('groundSpeed'), mean),
    throttle_mean: stat(series('throttle'), mean),
    vibration_max: stat(series('vibration'), max),
    ekf_ratio_max: stat(series('ekf'), max),
    gps_satellites_min: stat(series('satellites'), min),
    gps_hdop_max: stat(series('hdop'), max),
    actuator_spread_mean: stat(spreads, mean),
    actuator_max_mean: stat(maxima, mean),
    actuator_saturation_frac: stat(saturation, mean),
    actuator_std_max: channelStdMax(actuators),
    rate_error_abs_mean: stat(series('rateError'), mean),
    rate_error_abs_max: stat(series('rateError'), max),
    ekf_velocity_ratio_max: stat(series('ekfVelocity'), max),
    ekf_position_ratio_max: stat(series('ekfPosition'), max),
    ekf_height_ratio_max: stat(series('ekfHeight'), max),
    ekf_compass_ratio_max: stat(series('ekfCompass'), max),
    position_jump_max: stat(horizontal.map(length), max),
    height_jump_max: stat(vertical.map(length), max),
    position_velocity_gap: stat(horizontal, netLength),
    height_velocity_gap: stat(vertical, netLength),
    position_error_mean: stat(series('positionError'), mean),
    height_error_mean: stat(series('heightError'), mean),
    height_std: stat(series('down'), std),
  };
  return FEATURE_NAMES.map(name => features[name]);
}

type Reducer<T = number> = (values: T[], indices: number[]) => number;

/** Movement per grid step that the measured velocity does not explain: a jump or drift of the position estimate. */
function unexplainedSteps(grid: ReadonlyArray<GridPoint | null>, axes: ReadonlyArray<readonly ['north' | 'east' | 'down', 'velocityNorth' | 'velocityEast' | 'velocityDown']>): Array<number[] | undefined> {
  return grid.map((point, index) => {
    const before = index > 0 ? grid[index - 1] : undefined;
    const steps = axes.map(([position, velocity]) => {
      const moved = difference(point?.[position], before?.[position]);
      const speeds = [point?.[velocity], before?.[velocity]];
      return moved === undefined || !speeds.every(isNumber) ? undefined : moved - (speeds[0]! + speeds[1]!) / 2 * GRID_MS / 1000;
    });
    return steps.every(isNumber) ? steps as number[] : undefined;
  });
}

const length = (step: number[] | undefined) => step && Math.hypot(...step);
/** Size of the summed steps: slow drift adds up, symmetric noise cancels. */
const netLength: Reducer<number[]> = steps => Math.hypot(...steps[0].map((_, axis) => steps.reduce((sum, step) => sum + step[axis], 0)));

/** Applies a reducer to the present points, or null below MIN_COVERAGE. */
function stat<T = number>(values: ReadonlyArray<T | undefined>, reducer: Reducer<T>): number | null {
  const present: T[] = [];
  const indices: number[] = [];
  values.forEach((value, index) => { if (value !== undefined) { present.push(value); indices.push(index); } });
  if (present.length < Math.max(2, values.length * MIN_COVERAGE)) return null;
  const result = reducer(present, indices);
  return Number.isFinite(result) ? result : null;
}

const mean: Reducer = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const min: Reducer = values => Math.min(...values);
const max: Reducer = values => Math.max(...values);
const std: Reducer = values => {
  const average = mean(values, []);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length);
};
/** Least-squares slope in units per second over the grid index. */
const slope: Reducer = (values, indices) => {
  const seconds = indices.map(index => index * GRID_MS / 1000);
  const meanT = mean(seconds, []);
  const meanV = mean(values, []);
  let covariance = 0;
  let variance = 0;
  seconds.forEach((t, index) => { covariance += (t - meanT) * (values[index] - meanV); variance += (t - meanT) ** 2; });
  return variance > 0 ? covariance / variance : 0;
};

function channelStdMax(actuators: ReadonlyArray<Array<number | undefined> | undefined>): number | null {
  const width = Math.max(0, ...actuators.map(outputs => outputs?.length ?? 0));
  let best: number | null = null;
  for (let channel = 0; channel < width; channel += 1) {
    const value = stat(actuators.map(outputs => outputs?.[channel]), std);
    if (value !== null) best = Math.max(best ?? 0, value);
  }
  return best;
}

function ratio(numerator: number | null, denominator: number | null, scale: number): number | null {
  return numerator === null || denominator === null || denominator === 0 ? null : numerator / denominator * scale;
}

function magnitude(...parts: Array<number | undefined>): number | undefined {
  return parts.every(isNumber) ? Math.hypot(...parts as number[]) : undefined;
}

function difference(a: number | undefined, b: number | undefined): number | undefined {
  return a === undefined || b === undefined ? undefined : a - b;
}

function wrapAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}

function isNumber(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value);
}
