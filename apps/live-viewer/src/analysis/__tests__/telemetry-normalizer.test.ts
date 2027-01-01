import { describe, expect, it } from 'vitest';
import type { MavlinkMessage } from '../../mavlink/decoder';
import { MavlinkTelemetryNormalizer } from '../telemetry-normalizer';

function message(name: string, values: MavlinkMessage['values'], systemId = 1): MavlinkMessage {
  return { id: 0, name, values, systemId, componentId: 1, sequence: 0 };
}

describe('MavlinkTelemetryNormalizer', () => {
  it('normalizes battery values into SI units', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const sample = normalizer.normalize(message('SYS_STATUS', {
      voltage_battery: 15_750,
      current_battery: 123,
      battery_remaining: 82,
    }), 1_000);

    expect(sample).toMatchObject({
      timestampMs: 1_000,
      source: 'live',
      vehicleId: '1:1',
      values: {
        'battery.voltage_v': 15.75,
        'battery.current_a': 1.23,
        'battery.remaining_pct': 82,
      },
      units: {
        'battery.voltage_v': 'V',
        'battery.current_a': 'A',
        'battery.remaining_pct': '%',
      },
    });
  });

  it('sums valid BATTERY_STATUS cell voltages and ignores unavailable fields', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const sample = normalizer.normalize(message('BATTERY_STATUS', {
      voltages: [4_100, 4_090, 4_080, 65_535, 0],
      current_battery: -1,
      battery_remaining: -1,
      temperature: 2_525,
    }), 2_000)!;

    expect(sample.values['battery.voltage_v']).toBeCloseTo(12.27);
    expect(sample.values['battery.temperature_c']).toBe(25.25);
    expect(sample.values).not.toHaveProperty('battery.current_a');
    expect(sample.values).not.toHaveProperty('battery.remaining_pct');
    expect(sample.availability).toMatchObject({
      'battery.voltage_v': true,
      'battery.current_a': false,
      'battery.remaining_pct': false,
      'battery.temperature_c': true,
    });
    expect(sample.qualityFlags).toMatchObject({
      'battery.current_a': ['missing_or_invalid'],
      'battery.remaining_pct': ['missing_or_invalid'],
    });
  });

  it('adds cells 11 to 14 and names a second battery', () => {
    const sample = new MavlinkTelemetryNormalizer().normalize(message('BATTERY_STATUS', { id: 1, voltages: Array(10).fill(4_000), voltages_ext: [4_000, 4_000, 0, 0] }), 1)!;
    expect(sample.values['battery.voltage_v']).toBeCloseTo(48);
    expect(sample.values['battery.index']).toBe(1);
  });

  it('reads the low-battery limits set on the aircraft and ignores other parameters', () => {
    const read = (param_id: string, param_value: number, componentId = 1) => {
      const normalizer = new MavlinkTelemetryNormalizer();
      normalizer.normalize(message('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 0 }), 0);
      return normalizer.normalize({ ...message('PARAM_VALUE', { param_id, param_value }), componentId }, 1)?.values;
    };
    expect(read('BATT_LOW_VOLT', 42.5)).toEqual({ 'battery.low_limit_v': 42.5 });
    expect(read('BATT2_CRT_VOLT\0', 17.5)).toEqual({ 'battery.critical_limit_v': 17.5, 'battery.index': 1 });
    expect(read('BATT_CAPACITY', 4200)).toBeUndefined();
    expect(read('BATT_LOW_VOLT', 42.5, 154)).toBeUndefined(); // a gimbal
  });

  it('normalizes GPS position, accuracy, and speed', () => {
    const normalizer = new MavlinkTelemetryNormalizer('tlog');
    const sample = normalizer.normalize(message('GPS_RAW_INT', {
      fix_type: 3,
      satellites_visible: 14,
      eph: 85,
      epv: 130,
      lat: 340_522_000,
      lon: -1_182_437_000,
      alt: 12_345,
      vel: 450,
    }), 3_000)!;

    expect(sample.source).toBe('tlog');
    expect(sample.values).toMatchObject({
      'gps.fix_type': 3,
      'gps.satellites': 14,
      'gps.hdop': 0.85,
      'gps.vdop': 1.3,
      'gps.altitude_m': 12.345,
      'gps.ground_speed_mps': 4.5,
    });
    expect(sample.values['gps.latitude_deg']).toBeCloseTo(34.0522);
    expect(sample.values['gps.longitude_deg']).toBeCloseTo(-118.2437);
  });

  it('rejects non-finite values and invalid timestamps safely', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    expect(normalizer.normalize(message('ATTITUDE', { roll: 0.1 }), Number.NaN)).toBeNull();
    const sample = normalizer.normalize(message('ATTITUDE', {
      roll: Number.NaN,
      pitch: Number.POSITIVE_INFINITY,
      yaw: 0.2,
    }), 4_000)!;
    expect(sample.values).toEqual({ 'attitude.yaw_rad': 0.2 });
    expect(sample.availability?.['attitude.roll_rad']).toBe(false);
    expect(sample.availability?.['attitude.pitch_rad']).toBe(false);
    expect(sample.availability?.['attitude.yaw_rad']).toBe(true);
  });

  it('preserves status text with its severity', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const sample = normalizer.normalize(message('STATUSTEXT', {
      severity: 2,
      text: '  EKF variance  ',
    }), 5_000)!;
    expect(sample.values).toEqual({ 'status.severity': 2 });
    expect(sample.textValues).toEqual({ 'status.text': 'EKF variance' });
  });

  it('converts attitude-target quaternions to roll and pitch', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const halfAngle = Math.PI / 8;
    const sample = normalizer.normalize(message('ATTITUDE_TARGET', {
      type_mask: 0,
      q: [Math.cos(halfAngle), Math.sin(halfAngle), 0, 0],
    }), 5_100)!;
    expect(sample.values['attitude.target_roll_rad']).toBeCloseTo(Math.PI / 4);
    expect(sample.values['attitude.target_pitch_rad']).toBeCloseTo(0);
  });

  it('normalizes indexed ESC RPM, current, voltage, and temperature', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const status = normalizer.normalize(message('ESC_STATUS', {
      index: 4, rpm: [4_000, 4_100], voltage: [15.8, 15.7], current: [3.1, 3.2],
    }), 5_200)!;
    expect(status.values).toMatchObject({
      'esc.4.rpm': 4_000, 'esc.5.rpm': 4_100,
      'esc.4.voltage': 15.8, 'esc.5.current': 3.2,
    });
    const info = normalizer.normalize(message('ESC_INFO', {
      index: 4, temperature: [6_500, 32_767],
    }), 5_300)!;
    expect(info.values).toEqual({ 'esc.4.temperature_c': 65 });
  });

  it('reads ArduPilot navigation targets, servo outputs, and scaled IMU', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const nav = normalizer.normalize(message('NAV_CONTROLLER_OUTPUT', { nav_roll: 30, nav_pitch: -5, alt_error: 2, aspd_error: -1.5, xtrack_error: 4 }), 1_000);
    expect(nav!.values['attitude.target_roll_rad']).toBeCloseTo(Math.PI / 6);
    expect(nav!.values['nav.airspeed_error_mps']).toBe(-1.5);

    const servo = normalizer.normalize(message('SERVO_OUTPUT_RAW', { port: 0, servo1_raw: 1500, servo2_raw: 0, servo3_raw: 1900 }), 1_100);
    expect(servo!.values).toEqual({ 'actuator.output_1_us': 1500, 'actuator.output_3_us': 1900 });

    const imu = normalizer.normalize(message('SCALED_IMU', { xacc: 0, yacc: 0, zacc: -1000, xgyro: 0, ygyro: 0, zgyro: 250 }), 1_200);
    expect(imu!.values['imu.zacc_mps2']).toBeCloseTo(-9.80665);
    expect(imu!.values['imu.zgyro_radps']).toBeCloseTo(0.25);
  });

  it('accepts RAW_IMU only from ArduPilot, which sends it pre-scaled', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const raw = message('RAW_IMU', { xacc: 0, yacc: 0, zacc: -1000, xgyro: 0, ygyro: 0, zgyro: 0 });
    expect(normalizer.normalize(raw, 1_000)).toBeNull();
    normalizer.normalize(message('HEARTBEAT', { type: 1, autopilot: 3, base_mode: 0, custom_mode: 0, system_status: 4, mavlink_version: 3 }), 1_100);
    expect(normalizer.normalize(raw, 1_200)!.values['imu.zacc_mps2']).toBeCloseTo(-9.80665);
  });

  it('treats 0 V from SYS_STATUS as no battery monitor', () => {
    const sample = new MavlinkTelemetryNormalizer().normalize(message('SYS_STATUS', { voltage_battery: 0, current_battery: -1, battery_remaining: -1 }), 1_000);
    expect(sample!.values['battery.voltage_v']).toBeUndefined();
    expect(sample!.availability!['battery.voltage_v']).toBe(false);
  });

  it('ignores heartbeats from gimbals, cameras and ground stations', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    normalizer.normalize(message('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 128, custom_mode: 0, system_status: 4, mavlink_version: 3 }), 1_000);
    expect(normalizer.getFlightPhase()).toBe('armed');
    // A gimbal on the same system reports itself unarmed with MAV_AUTOPILOT_INVALID.
    expect(normalizer.normalize(message('HEARTBEAT', { type: 26, autopilot: 8, base_mode: 0, custom_mode: 0, system_status: 4, mavlink_version: 3 }), 1_100)).toBeNull();
    // A GCS heartbeat (MAV_TYPE_GCS) must not change the vehicle either.
    expect(normalizer.normalize(message('HEARTBEAT', { type: 6, autopilot: 8, base_mode: 0, custom_mode: 0, system_status: 4, mavlink_version: 3 }, 255), 1_200)).toBeNull();
    expect(normalizer.getFlightPhase()).toBe('armed');
  });

  it('ignores unsupported messages', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    expect(normalizer.normalize(message('COMMAND_ACK', { command: 1 }), 1)).toBeNull();
  });

  it('tracks on-ground, armed, flying, landing, landed, and disconnected phases', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    expect(normalizer.normalize(message('HEARTBEAT', { base_mode: 0, system_status: 3 }), 1)?.flightPhase).toBe('on_ground');
    expect(normalizer.normalize(message('HEARTBEAT', { base_mode: 128, system_status: 4 }), 2)?.flightPhase).toBe('armed');
    expect(normalizer.normalize(message('EXTENDED_SYS_STATE', { landed_state: 2 }), 3)?.flightPhase).toBe('flying');
    expect(normalizer.normalize(message('EXTENDED_SYS_STATE', { landed_state: 4 }), 4)?.flightPhase).toBe('landing');
    expect(normalizer.normalize(message('EXTENDED_SYS_STATE', { landed_state: 1 }), 5)?.flightPhase).toBe('landed');
    normalizer.setConnected(false);
    expect(normalizer.getFlightPhase()).toBe('disconnected');
  });

  it('retains HEARTBEAT identity and routes subsequent samples by system', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const heartbeat = normalizer.normalize(message('HEARTBEAT', {
      type: 2,
      autopilot: 3,
      base_mode: 128,
      custom_mode: 7,
      system_status: 4,
      mavlink_version: 3,
    }, 42), 10)!;

    expect(heartbeat.vehicle).toEqual({
      systemId: 42,
      componentId: 1,
      mavType: 2,
      autopilot: 3,
      family: 'multicopter',
    });
    expect(heartbeat.values).toMatchObject({
      'vehicle.mav_type': 2,
      'vehicle.autopilot': 3,
      'flight.custom_mode': 7,
      'vehicle.mavlink_version': 3,
    });

    const attitude = normalizer.normalize(message('ATTITUDE', { roll: 0.1 }, 42), 11)!;
    expect(attitude.vehicle).toEqual(heartbeat.vehicle);
    const otherVehicle = normalizer.normalize(message('ATTITUDE', { roll: 0.2 }, 43), 12)!;
    expect(otherVehicle.vehicle).toBeUndefined();
  });

  it('does not fabricate identity from incomplete HEARTBEAT fields', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const sample = normalizer.normalize(message('HEARTBEAT', { type: 1, base_mode: 0 }), 10)!;
    expect(sample.vehicle).toBeUndefined();
    expect(sample.values['vehicle.mav_type']).toBe(1);
    expect(sample.values).not.toHaveProperty('vehicle.autopilot');
  });

  it('retains decoded AUTOPILOT_VERSION metadata for later samples', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    normalizer.normalize(message('HEARTBEAT', { type: 1, autopilot: 3, base_mode: 0 }, 7), 1);
    const encoded = (4 << 24) | (5 << 16) | (6 << 8) | 192;
    const version = normalizer.normalize(message('AUTOPILOT_VERSION', {
      capabilities: 31,
      flight_sw_version: encoded,
      middleware_sw_version: 0,
      os_sw_version: 0,
      board_version: 9001,
      vendor_id: 120,
      product_id: 44,
    }, 7), 2)!;
    expect(version.textValues?.['vehicle.firmware_version']).toBe('4.5.6-rc');
    expect(version.vehicle).toMatchObject({
      family: 'fixed_wing',
      firmwareVersion: '4.5.6-rc',
      firmwareVersionEncoded: encoded,
      boardVersion: 9001,
      vendorId: 120,
      productId: 44,
    });
    expect(normalizer.normalize(message('ATTITUDE', { roll: 0.1 }, 7), 3)?.vehicle).toEqual(version.vehicle);
  });

  it('does not invent firmware metadata before HEARTBEAT identity exists', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    const version = normalizer.normalize(message('AUTOPILOT_VERSION', { flight_sw_version: 1 << 24 }, 9), 1)!;
    expect(version.vehicle).toBeUndefined();
    expect(version.textValues?.['vehicle.firmware_version']).toBe('1.0.0-dev');
  });

  it('resets retained flight state between sessions', () => {
    const normalizer = new MavlinkTelemetryNormalizer();
    normalizer.normalize(message('HEARTBEAT', { base_mode: 128 }), 1);
    normalizer.normalize(message('EXTENDED_SYS_STATE', { landed_state: 2 }), 2);
    normalizer.reset();
    expect(normalizer.getFlightPhase()).toBe('on_ground');
    expect(normalizer.normalize(message('ATTITUDE', { roll: 0.1 }), 3)?.vehicle).toBeUndefined();
  });
});
