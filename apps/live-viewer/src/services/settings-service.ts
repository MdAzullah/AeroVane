/**
 * Settings service — persists app preferences to IndexedDB using idb-keyval.
 *
 * Owns preferences like theme, baudRate, bufferCapacity, etc.
 * Grid layout positions remain in a separate key owned by TelemetryView.
 */

import { migrateMapChoice, type MapChoice } from '../../../shared/maps/aerovane-map';
import { get, set, del } from 'idb-keyval';
import { DEFAULT_BAUD_RATE, type BaudRate } from './baud-rates';
import type { UnitProfile } from './unit-display';

const SETTINGS_KEY = 'aerovane-settings-v1';
// Saved by the SkyForge and MavDeck releases; read only when nothing is under the current key.
const LEGACY_SETTINGS_KEYS = ['skyforge-settings-v1', 'mavdeck-settings-v1'];

/** Same choices as the Log Analyser (apps/shared/maps). Offline maps follow the connection by themselves. */
export type MapLayerType = MapChoice;

/** Older settings used 'road', 'dark' or Leaflet layer names. */
export const migrateMapLayer = migrateMapChoice;

export interface AeroVaneSettings {
  activeTab: string;
  theme: 'dark' | 'light';
  debugConsoleEnabled: boolean;
  uiScale: number;
  unitProfile: UnitProfile;
  baudRate: BaudRate;
  bufferCapacity: number;
  dataRetentionMinutes: number;
  updateIntervalMs: number;
  mapShowPath: boolean;
  /** Hill shading (Mapterhorn); online everywhere, offline in regions downloaded with terrain. */
  mapTerrain: boolean;
  mapTrailLength: number;
  mapLayer: MapLayerType;
  mapZoom: number;
  mapCenterLat: number;
  mapCenterLon: number;
  mapAutoCenter: boolean;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  autoConnect: boolean;
  autoDetectBaud: boolean;
  lastPortVendorId: number | null;
  lastPortProductId: number | null;
  lastPortSerialNumber: string | null;
  lastSuccessfulBaudRate: BaudRate | null;
  dialectUrl: string;
}

// Type alias for backward compatibility
export type MavDeckSettings = AeroVaneSettings;

export const DEFAULT_SETTINGS: AeroVaneSettings = {
  activeTab: 'telemetry',
  theme: 'dark',
  debugConsoleEnabled: false,
  uiScale: 1,
  unitProfile: 'raw',
  baudRate: DEFAULT_BAUD_RATE,
  bufferCapacity: 2000,
  dataRetentionMinutes: 10,
  updateIntervalMs: 16,
  mapShowPath: true,
  mapTerrain: false,
  mapTrailLength: 500,
  mapLayer: 'map',
  mapZoom: 15,
  mapCenterLat: 34.0522,
  mapCenterLon: -118.2437,
  mapAutoCenter: true,
  sidebarCollapsed: false,
  sidebarWidth: 350,
  autoConnect: true,
  autoDetectBaud: true,
  lastPortVendorId: null,
  lastPortProductId: null,
  lastPortSerialNumber: null,
  lastSuccessfulBaudRate: null,
  dialectUrl: 'https://github.com/DanWilson00/js_c_library_v2/blob/master/message_definitions/jetshark.xml',
};

/**
 * Load settings from IndexedDB. Merges with defaults for forward-compatibility:
 * any new keys added in future versions will get their default values.
 */
export async function loadSettings(): Promise<AeroVaneSettings> {
  let saved: Partial<AeroVaneSettings> | undefined;
  for (const key of [SETTINGS_KEY, ...LEGACY_SETTINGS_KEYS]) {
    saved = await get<Partial<AeroVaneSettings>>(key);
    if (saved) break;
  }
  if (!saved) return { ...DEFAULT_SETTINGS };
  return { ...DEFAULT_SETTINGS, ...saved, mapLayer: migrateMapLayer(saved.mapLayer ?? DEFAULT_SETTINGS.mapLayer) };
}

/** Save settings to IndexedDB. */
export async function saveSettings(settings: AeroVaneSettings): Promise<void> {
  pendingSettings = null;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  await set(SETTINGS_KEY, settings);
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSettings: AeroVaneSettings | null = null;

/** Save settings with a 2-second debounce to avoid thrashing IndexedDB. */
export function saveSettingsDebounced(settings: AeroVaneSettings): void {
  pendingSettings = settings;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    const nextSettings = pendingSettings;
    pendingSettings = null;
    if (nextSettings) {
      void saveSettings(nextSettings);
    }
    debounceTimer = null;
  }, 2000);
}

export async function flushSettings(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  const nextSettings = pendingSettings;
  pendingSettings = null;
  if (nextSettings) {
    await saveSettings(nextSettings);
  }
}

const DIALECT_KEY = 'aerovane-dialect-v1';
const LEGACY_DIALECT_KEYS = ['skyforge-dialect-v1', 'mavdeck-dialect-v1'];

export interface PersistedDialect {
  name: string;       // e.g. "common" or "ardupilotmega"
  json: string;       // parsed JSON string (registry-compatible)
}

export async function saveDialect(name: string, json: string): Promise<void> {
  await set(DIALECT_KEY, { name, json });
}

export async function loadDialect(): Promise<PersistedDialect | undefined> {
  for (const key of [DIALECT_KEY, ...LEGACY_DIALECT_KEYS]) {
    const dialect = await get<PersistedDialect>(key);
    if (dialect) return dialect;
  }
  return undefined;
}

export async function clearDialect(): Promise<void> {
  // Legacy copies go too, or loadDialect would bring the cleared dialect back.
  await Promise.all([DIALECT_KEY, ...LEGACY_DIALECT_KEYS].map(key => del(key)));
}
