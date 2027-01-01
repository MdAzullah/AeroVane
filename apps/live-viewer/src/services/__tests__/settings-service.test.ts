import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock idb-keyval with an in-memory Map
const mockStore = new Map<string, unknown>();

vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => mockStore.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    mockStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    mockStore.delete(key);
  }),
}));

import { loadSettings, saveSettings, saveSettingsDebounced, flushSettings, DEFAULT_SETTINGS, saveDialect, loadDialect, clearDialect } from '../settings-service';
import type { AeroVaneSettings, PersistedDialect } from '../settings-service';

describe('settings-service', () => {
  beforeEach(() => {
    mockStore.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns defaults when no saved settings exist', async () => {
    const settings = await loadSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('returns a new object (not the same reference as DEFAULT_SETTINGS)', async () => {
    const settings = await loadSettings();
    expect(settings).not.toBe(DEFAULT_SETTINGS);
  });

  it('returns saved settings when they exist', async () => {
    const saved: AeroVaneSettings = {
      ...DEFAULT_SETTINGS,
      activeTab: 'map',
      theme: 'light',
      debugConsoleEnabled: true,
      uiScale: 1.1,
      unitProfile: 'raw',
      baudRate: 57600,
      bufferCapacity: 5000,
      dataRetentionMinutes: 30,
      updateIntervalMs: 32,
      mapShowPath: false,
      mapTerrain: false,
      mapTrailLength: 200,
      mapLayer: 'satellite',
      mapZoom: 12,
      mapCenterLat: 47.6062,
      mapCenterLon: -122.3321,
      mapAutoCenter: false,
      sidebarCollapsed: true,
      sidebarWidth: 400,
      autoConnect: false,
      autoDetectBaud: false,
      lastPortVendorId: null,
      lastPortProductId: null,
      lastPortSerialNumber: null,
      lastSuccessfulBaudRate: null,
      dialectUrl: '',
      websocketUrl: 'ws://127.0.0.1:9988',
      websocketAutoReconnect: false,
    };
    mockStore.set('aerovane-settings-v1', saved);

    const settings = await loadSettings();
    expect(settings).toEqual(saved);
  });

  it('falls back to legacy settings key if aerovane key does not exist', async () => {
    const legacy: Partial<AeroVaneSettings> = {
      theme: 'light',
      baudRate: 57600,
    };
    mockStore.set('mavdeck-settings-v1', legacy);

    const settings = await loadSettings();
    expect(settings.theme).toBe('light');
    expect(settings.baudRate).toBe(57600);
  });

  it('falls back to SkyForge settings before MavDeck ones', async () => {
    mockStore.set('skyforge-settings-v1', { baudRate: 921600 });
    mockStore.set('mavdeck-settings-v1', { baudRate: 57600 });

    expect((await loadSettings()).baudRate).toBe(921600);
  });

  it('merges defaults for missing keys (forward-compatible)', async () => {
    const partial = {
      theme: 'light' as const,
      baudRate: 57600 as const,
    };
    mockStore.set('aerovane-settings-v1', partial);

    const settings = await loadSettings();

    // Saved values are preserved
    expect(settings.activeTab).toBe(DEFAULT_SETTINGS.activeTab);
    expect(settings.theme).toBe('light');
    expect(settings.baudRate).toBe(57600);
    expect(settings.uiScale).toBe(DEFAULT_SETTINGS.uiScale);

    // Missing keys get defaults
    expect(settings.bufferCapacity).toBe(DEFAULT_SETTINGS.bufferCapacity);
    expect(settings.dataRetentionMinutes).toBe(DEFAULT_SETTINGS.dataRetentionMinutes);
    expect(settings.updateIntervalMs).toBe(DEFAULT_SETTINGS.updateIntervalMs);
  });

  it('saveSettings persists to IndexedDB', async () => {
    const settings: AeroVaneSettings = {
      ...DEFAULT_SETTINGS,
      activeTab: 'map',
      theme: 'light',
      debugConsoleEnabled: true,
      uiScale: 0.95,
      unitProfile: 'metric',
      baudRate: 230400,
      bufferCapacity: 4000,
      dataRetentionMinutes: 20,
      updateIntervalMs: 32,
      mapShowPath: true,
      mapTerrain: true,
      mapTrailLength: 500,
      mapLayer: 'map',
      mapZoom: 15,
      mapCenterLat: 34.0522,
      mapCenterLon: -118.2437,
      mapAutoCenter: true,
      sidebarCollapsed: false,
      sidebarWidth: 350,
      autoConnect: false,
      autoDetectBaud: false,
      lastPortVendorId: null,
      lastPortProductId: null,
      lastPortSerialNumber: null,
      lastSuccessfulBaudRate: null,
      dialectUrl: '',
      websocketUrl: 'ws://127.0.0.1:9988',
      websocketAutoReconnect: false,
    };

    await saveSettings(settings);

    const stored = mockStore.get('aerovane-settings-v2') as AeroVaneSettings;
    expect(stored).toEqual(settings);
  });

  it('saveSettings round-trips through loadSettings', async () => {
    const settings: AeroVaneSettings = {
      ...DEFAULT_SETTINGS,
      activeTab: 'map',
      theme: 'light',
      debugConsoleEnabled: false,
      uiScale: 1.2,
      unitProfile: 'aviation',
      baudRate: 921600,
      bufferCapacity: 10000,
      dataRetentionMinutes: 60,
      updateIntervalMs: 50,
      mapShowPath: false,
      mapTerrain: false,
      mapTrailLength: 1000,
      mapLayer: 'satellite',
      mapZoom: 18,
      mapCenterLat: 51.5074,
      mapCenterLon: -0.1278,
      mapAutoCenter: false,
      sidebarCollapsed: true,
      sidebarWidth: 500,
      autoConnect: false,
      autoDetectBaud: false,
      lastPortVendorId: null,
      lastPortProductId: null,
      lastPortSerialNumber: null,
      lastSuccessfulBaudRate: null,
      dialectUrl: 'https://example.com/test.xml',
      websocketUrl: 'ws://127.0.0.1:9988',
      websocketAutoReconnect: true,
    };

    await saveSettings(settings);
    const loaded = await loadSettings();
    expect(loaded).toEqual(settings);
  });

  it('saveSettingsDebounced saves after 2 seconds', async () => {
    const settings: AeroVaneSettings = {
      ...DEFAULT_SETTINGS,
      theme: 'light',
    };

    saveSettingsDebounced(settings);

    // Not saved yet
    expect(mockStore.has('aerovane-settings-v2')).toBe(false);

    // Advance past debounce period
    await vi.advanceTimersByTimeAsync(2000);

    const stored = mockStore.get('aerovane-settings-v2') as AeroVaneSettings;
    expect(stored).toEqual(settings);
  });

  it('saveSettingsDebounced resets timer on rapid calls', async () => {
    const settings1: AeroVaneSettings = { ...DEFAULT_SETTINGS, theme: 'light' };
    const settings2: AeroVaneSettings = { ...DEFAULT_SETTINGS, bufferCapacity: 5000 };

    saveSettingsDebounced(settings1);
    await vi.advanceTimersByTimeAsync(1000); // 1s — not yet fired

    // Call again, should reset timer
    saveSettingsDebounced(settings2);
    await vi.advanceTimersByTimeAsync(1000); // 1s more — still within debounce of second call

    // First call's settings should NOT have been saved
    expect(mockStore.has('aerovane-settings-v2')).toBe(false);

    // Advance to complete the second debounce
    await vi.advanceTimersByTimeAsync(1000);

    const stored = mockStore.get('aerovane-settings-v2') as AeroVaneSettings;
    expect(stored).toEqual(settings2);
  });

  it('flushSettings persists the last debounced settings immediately', async () => {
    const settings: AeroVaneSettings = { ...DEFAULT_SETTINGS, mapZoom: 17 };

    saveSettingsDebounced(settings);
    await flushSettings();

    expect(mockStore.get('aerovane-settings-v2')).toEqual(settings);
  });

  it('immediate save cancels stale debounced settings', async () => {
    const staleSettings: AeroVaneSettings = { ...DEFAULT_SETTINGS, activeTab: 'telemetry' };
    const latestSettings: AeroVaneSettings = { ...DEFAULT_SETTINGS, activeTab: 'map' };

    saveSettingsDebounced(staleSettings);
    await saveSettings(latestSettings);
    await flushSettings();

    expect(mockStore.get('aerovane-settings-v2')).toEqual(latestSettings);
  });

  it('round-trips the satellite map layer setting', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, mapLayer: 'satellite' });
    expect((await loadSettings()).mapLayer).toBe('satellite');
  });

  it('round-trips the terrain map layer setting', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, mapLayer: 'terrain' });
    expect((await loadSettings()).mapLayer).toBe('terrain');
  });

  it.each([['street', 'map'], ['road', 'map'], ['dark', 'map'], ['hybrid', 'satellite'], ['offline', 'map'], ['satellite', 'satellite'], ['terrain', 'terrain']])(
    'migrates the old %s map layer to %s', async (old, expected) => {
      mockStore.set('aerovane-settings-v1', { ...DEFAULT_SETTINGS, mapLayer: old });
      expect((await loadSettings()).mapLayer).toBe(expected);
    });

  it('DEFAULT_SETTINGS has expected default values', () => {
    expect(DEFAULT_SETTINGS.activeTab).toBe('telemetry');
    expect(DEFAULT_SETTINGS.theme).toBe('dark');
    expect(DEFAULT_SETTINGS.debugConsoleEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.uiScale).toBe(1);
    expect(DEFAULT_SETTINGS.unitProfile).toBe('raw');
    expect(DEFAULT_SETTINGS.baudRate).toBe(500000);
    expect(DEFAULT_SETTINGS.bufferCapacity).toBe(2000);
    expect(DEFAULT_SETTINGS.dataRetentionMinutes).toBe(10);
    expect(DEFAULT_SETTINGS.updateIntervalMs).toBe(16);
    expect(DEFAULT_SETTINGS.autoConnect).toBe(true);
    expect(DEFAULT_SETTINGS.autoDetectBaud).toBe(true);
  });

  describe('dialect persistence', () => {
    it('loadDialect returns undefined when no dialect is cached', async () => {
      const result = await loadDialect();
      expect(result).toBeUndefined();
    });

    it('saveDialect + loadDialect round-trip', async () => {
      const json = '{"messages":[],"enums":[]}';
      await saveDialect('ardupilotmega', json);

      const loaded = await loadDialect();
      expect(loaded).toBeDefined();
      expect(loaded!.name).toBe('ardupilotmega');
      expect(loaded!.json).toBe(json);
    });

    it('clearDialect removes the cached dialect', async () => {
      await saveDialect('common', '{"messages":[]}');
      expect(await loadDialect()).toBeDefined();

      await clearDialect();
      expect(await loadDialect()).toBeUndefined();
    });

    it('loads a dialect saved by an older release, and clearDialect removes it', async () => {
      mockStore.set('mavdeck-dialect-v1', { name: 'common', json: '{}' });
      expect((await loadDialect())?.name).toBe('common');

      await clearDialect();
      expect(await loadDialect()).toBeUndefined();
    });

    it('saveDialect overwrites previous dialect', async () => {
      await saveDialect('common', '{"v":1}');
      await saveDialect('ardupilotmega', '{"v":2}');

      const loaded = await loadDialect();
      expect(loaded!.name).toBe('ardupilotmega');
      expect(loaded!.json).toBe('{"v":2}');
    });
  });
});
