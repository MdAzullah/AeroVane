import type { ConnectionStatus } from '../services';

export const STATUS_COLORS: Record<ConnectionStatus, string> = {
  disconnected: 'var(--text-quiet)',
  connecting: 'var(--accent-yellow)',
  connected: 'var(--accent-green)',
  no_data: 'var(--accent-yellow)',
  reconnecting: 'var(--accent-yellow)',
  error: 'var(--accent-red)',
  probing: 'var(--accent-yellow)',
};

export {
  SIGNAL_COLORS,
  DEFAULT_TIME_WINDOW,
  getThemeColor,
  type ScalingMode,
  type TimeWindow,
  type PlotSignalConfig,
  type PlotConfig,
  type PlotTab,
} from './plot-config';

export type {
  ParamDef,
  ParamValueOption,
} from './parameter-metadata';
