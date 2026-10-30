/**
 * Bundled dialect files. ardupilotmega.xml is a superset of common.xml, so PX4
 * traffic decodes as before while ArduPilot-only messages (EKF_STATUS_REPORT,
 * AHRS, WIND, ...) become available to the analysis pipeline.
 */
export const BUNDLED_DIALECT_FILES = [
  'ardupilotmega.xml', 'common.xml', 'standard.xml', 'minimal.xml',
  'uAvionix.xml', 'icarous.xml', 'cubepilot.xml', 'csAirLink.xml', 'loweheiser.xml',
] as const;
export const BUNDLED_DIALECT_ROOT = 'ardupilotmega.xml';
