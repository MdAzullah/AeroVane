import { describe, expect, it } from 'vitest';
import { presentFaultNotification } from '../fault-presentation';

describe('presentFaultNotification', () => {
  it('turns detector fields into a clear actionable warning', () => {
    const result = presentFaultNotification({
      detectorId: 'gps', faultType: 'GPS_FIX_INVALID', severity: 'warning',
      message: 'GPS does not have a valid 3D fix', suggestedAction: 'Wait for a stable GPS fix; land safely if navigation remains unreliable',
      evidence: [{ signal: 'gps.fix_type', value: 2, unit: 'enum', threshold: 3, description: 'Below required fix type' }],
    });
    expect(result.title).toBe('GPS position lost');
    expect(result.summary).toContain('does not know where it is');
    expect(result.reading).toBe('GPS fix 2D only (minimum 3D)');
    expect(result.urgencyLabel).toBe('Do now');
    expect(result.urgency).toBe('Land as soon as it is safe.');
    expect(result.actions).toHaveLength(2);
    expect(result.evidence[0].label).toBe('GPS fix');
    expect(result.sourceLabel).toBe('Safety rule');
    expect(result.note).toBeUndefined();
  });

  it('gives inspection steps instead of flying instructions after the flight', () => {
    const result = presentFaultNotification({
      detectorId: 'battery', faultType: 'BATTERY_VOLTAGE_CRITICAL', severity: 'critical',
      message: 'Battery voltage is critically low', suggestedAction: 'Land immediately in the nearest safe area',
      evidence: [{ signal: 'battery.voltage_v', value: 13.04, unit: 'V', threshold: 13.2, description: 'Below limit' }],
    }, 'post-flight');
    expect(result.urgencyLabel).toBe('Next step');
    expect(result.urgency).toBe('Do not fly again until this is fixed.');
    expect(result.actions.join(' ')).not.toMatch(/land/i);
    expect(result.reading).toBe('Battery voltage 13.04 V (minimum 13.2 V)');
  });

  it('keeps unknown faults readable and short', () => {
    const result = presentFaultNotification({
      detectorId: 'x', faultType: 'NEW_FAULT_KIND', severity: 'caution', message: 'Something odd',
      suggestedAction: 'One; two; three; four', evidence: [],
    });
    expect(result.title).toBe('New fault kind');
    expect(result.summary).toBe('Something odd');
    expect(result.actions).toEqual(['One', 'Two', 'Three']);
  });

  it('clearly labels ML findings as advisory with a short caveat', () => {
    const result = presentFaultNotification({
      detectorId: 'ml-fault-model', faultType: 'ML_FLIGHT_ANOMALY', severity: 'caution',
      message: 'Advisory anomaly', suggestedAction: 'Inspect telemetry', evidence: [],
    });
    expect(result.title).toBe('Unusual flight behaviour');
    expect(result.sourceLabel).toBe('AI advisory');
    expect(result.note).toContain('not a confirmed fault');
    expect(result.certainty).toContain('not known');
  });

  it('explains an AI finding with its most unusual signal and an honest certainty', () => {
    const result = presentFaultNotification({
      detectorId: 'ml-fault-model', faultType: 'ML_MECHANICAL_ANOMALY', severity: 'caution', message: 'x', suggestedAction: 'x',
      evidence: [
        { signal: 'ml.fault_probability', value: 0.84, unit: 'probability', threshold: 0.6, description: '' },
        { signal: 'ml.feature.vibration_max', value: 32, unit: 'm/s²', typical: 8, description: '' },
      ],
    });
    expect(result.reading).toBe('Peak vibration 32 m/s² (normally about 8 m/s²)');
    expect(result.certainty).toBe('AI estimate: 84% chance of a fault');
  });

  it('shows plain numbers and degrees instead of raw units', () => {
    const text = (signal: string, value: number, unit: string, threshold: number) => presentFaultNotification({
      detectorId: 'x', faultType: 'X', severity: 'warning', message: 'x', suggestedAction: 'x', evidence: [{ signal, value, unit, threshold, description: '' }],
    }).evidence[0].text;
    expect(text('gps.hdop', 3.1, 'ratio', 2.5)).toBe('3.1 (limit 2.5)');
    expect(text('attitude.roll_error_rad', Math.PI / 6, 'rad', Math.PI / 9)).toBe('30° (limit 20°)');
    expect(text('throttle.pct', 88, '%', 70)).toBe('88%');
  });

  it('names known aircraft messages and never says "land" for a pre-flight check', () => {
    const present = (message: string) => presentFaultNotification({
      detectorId: 'vehicle-status', faultType: 'IMPORTANT_STATUS_TEXT', severity: 'warning', message, suggestedAction: 'x', evidence: [],
    });
    expect(present('PreArm: Radio failsafe on')).toMatchObject({ title: 'Not ready to fly', urgency: 'Do not take off until this is fixed.' });
    expect(present('RC Short Failsafe: switched to CIRCLE').title).toBe('Remote control signal lost');
    expect(present('Battery failsafe (error 6/1)').title).toBe('Battery warning');
    expect(present('Crash Dump incomplete').title).toBe('Flight controller crashed earlier');
    expect(present('CrashDump data detected').title).toBe('Flight controller crashed earlier');
    expect(present('Motor error 4')).toMatchObject({ title: 'Warning from aircraft', summary: 'Message: “Motor error 4”' });
  });
});
