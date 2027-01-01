/** Reads ArduPilot's own low-battery settings (BATT_LOW_VOLT, BATT2_CRT_VOLT, ...) as canonical signals. 0 means "not set". */
export function batteryLimitValues(parameter: string, value: number | undefined): Record<string, number> | undefined {
  const match = /^BATT([2-9]?)_(LOW|CRT)_VOLT$/.exec(parameter.replace(/\0/g, '').trim().toUpperCase());
  if (!match || value === undefined || !Number.isFinite(value) || value < 0) return undefined;
  return {
    [match[2] === 'LOW' ? 'battery.low_limit_v' : 'battery.critical_limit_v']: value,
    ...(match[1] ? { 'battery.index': Number(match[1]) - 1 } : {}),
  };
}
