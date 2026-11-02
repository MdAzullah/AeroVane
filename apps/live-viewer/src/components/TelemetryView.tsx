import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js';
import { get, set, del } from 'idb-keyval';
import { appState, setAppState } from '../store';
import MessageMonitor from './MessageMonitor';
import LogLibraryPane from './LogLibraryPane';
import GridLayout from './GridLayout';
import SignalSelector from './SignalSelector';
import PlotTabBar from './PlotTabBar';
import type { PlotConfig, PlotSignalConfig } from '../models';
import { SIGNAL_COLORS, getThemeColor } from '../models';
import { createPlotInteractionController } from '../core';
import { deserializePlotTabs, serializePlotTabs, logDebugError, type PersistedPlotTabV1 } from '../services';

/** Pick the first SIGNAL_COLORS entry not already used by existing signals. */
function pickNextColor(existingSignals: PlotSignalConfig[]): string {
  const usedColors = new Set(existingSignals.map(s => s.color));
  for (const color of SIGNAL_COLORS) {
    if (!usedColors.has(color)) return color;
  }
  // All 10 used — fall back to modulo
  return SIGNAL_COLORS[existingSignals.length % SIGNAL_COLORS.length];
}

const LAYOUT_KEY_V2 = 'aerovane-layout-v2';
const LAYOUT_KEY_V1 = 'aerovane-layout-v1';
const ACTIVE_SUBTAB_KEY = 'aerovane-active-subtab';
// Saved by the SkyForge and MavDeck releases; read only when nothing is under the current key.
const LEGACY_BRANDS = ['skyforge', 'mavdeck'];
const layoutV2Keys = [LAYOUT_KEY_V2, ...LEGACY_BRANDS.map(b => `${b}-layout-v2`)];
const layoutV1Keys = [LAYOUT_KEY_V1, ...LEGACY_BRANDS.map(b => `${b}-layout-v1`)];
const activeSubtabKeys = [ACTIVE_SUBTAB_KEY, ...LEGACY_BRANDS.map(b => `${b}-active-subtab`)];

async function getFirstSaved<T>(keys: string[]): Promise<T | undefined> {
  for (const key of keys) {
    const value = await get<T>(key);
    if (value) return value;
  }
  return undefined;
}

let plotIdCounter = 0;
function nextPlotId(): string {
  return `plot-${++plotIdCounter}`;
}

function nextSignalId(): string {
  return `sig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function TelemetryView() {
  const [selectorPlotId, setSelectorPlotId] = createSignal<string | null>(null);
  const [selectedPlotId, setSelectedPlotId] = createSignal<string | null>(null);
  const [layoutRestored, setLayoutRestored] = createSignal(false);

  const interactionController = createPlotInteractionController();
  const interactionGroupId = 'telemetry-linked';

  createEffect(on(() => appState.faultNavigationRequest, () => {
    const targetMs = appState.faultNavigationTargetMs;
    if (!appState.logViewerState.isActive || targetMs === null) return;
    const targetSeconds = targetMs / 1_000;
    interactionController.emitZoom({ min: targetSeconds - 5, max: targetSeconds + 5 }, '__fault_timeline__');
    setAppState('isPaused', true);
  }));

  // Bridge isPaused store flag <-> interaction controller so pause freezes charts
  // while data keeps flowing in the worker.
  createEffect(on(() => appState.isPaused, (paused) => {
    const snap = interactionController.getSnapshot();
    if (paused && snap.mode === 'live') {
      // Don't emit zoom for loaded logs — let fitToLogRange() handle it
      if (!appState.logViewerState.isActive) {
        const now = Date.now() / 1000;
        interactionController.emitZoom({ min: now - appState.timeWindow, max: now }, '__pause__');
      }
    } else if (!paused) {
      interactionController.emitReset('__pause__');
    }
  }));

  // Sync store isPaused when user scroll-zooms or double-click-resets a chart.
  // Skip events from the pause button itself ('__pause__') to avoid loops.
  const unsubInteraction = interactionController.subscribe(snapshot => {
    if (snapshot.lastSourcePlotId === '__pause__') return;
    if (snapshot.mode === 'zoomed' && !appState.isPaused) {
      setAppState('isPaused', true);
    } else if (snapshot.mode === 'live' && appState.isPaused) {
      setAppState('isPaused', false);
    }
  });
  onCleanup(unsubInteraction);

  // Toolbar "+" button increments addPlotCounter -> trigger handleAddPlot.
  createEffect(on(() => appState.addPlotCounter, (count) => {
    if (count > 0) handleAddPlot();
  }));

  // Persist activeSubTab when user switches tabs (only after layout restore completes).
  createEffect(on(() => appState.activeSubTab, () => {
    if (!layoutRestored()) return;
    set(ACTIVE_SUBTAB_KEY, appState.activeSubTab).catch(err => {
      logDebugError('layout', `Failed to save active telemetry subtab: ${err instanceof Error ? err.message : String(err)}`, {
        activeSubTab: appState.activeSubTab,
      });
      console.error('[TelemetryView] Failed to save active subtab:', err);
    });
  }));

  // Toolbar window selector writes appState.timeWindow -> update all plots.
  createEffect(on(() => appState.timeWindow, (tw) => {
    updatePlots(plots => plots.map(p => ({ ...p, timeWindow: tw })));
    scheduleLayoutSave();
  }));

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let saveQueue: Promise<void> = Promise.resolve();

  // Get current tab's plots
  function currentPlots(): PlotConfig[] {
    const tab = appState.plotTabs.find(t => t.id === appState.activeSubTab);
    return tab?.plots ?? [];
  }

  function updatePlots(fn: (plots: PlotConfig[]) => PlotConfig[]) {
    const tabIdx = appState.plotTabs.findIndex(t => t.id === appState.activeSubTab);
    if (tabIdx === -1) return;
    setAppState('plotTabs', tabIdx, 'plots', prev => fn(prev));
  }

  function persistLayout(): void {
    const snapshot = serializePlotTabs(appState.plotTabs);
    saveQueue = saveQueue
      .then(() => Promise.all([
        set(LAYOUT_KEY_V2, snapshot),
        set(ACTIVE_SUBTAB_KEY, appState.activeSubTab),
      ]).then(() => {}))
      .catch(err => {
        logDebugError('layout', `Failed to save telemetry layout: ${err instanceof Error ? err.message : String(err)}`, {
          tabCount: appState.plotTabs.length,
        });
        console.error('[TelemetryView] Failed to save layout:', err);
      });
  }

  function scheduleLayoutSave(): void {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persistLayout();
      saveTimer = undefined;
    }, 300);
  }

  function flushLayoutSave(): void {
    clearTimeout(saveTimer);
    persistLayout();
    saveTimer = undefined;
  }

  onMount(() => {
    restoreLayout()
      .catch(err => {
        logDebugError('layout', `Failed to restore telemetry layout: ${err instanceof Error ? err.message : String(err)}`);
        console.error('[TelemetryView] Failed to restore layout:', err);
      })
      // Even after a failed restore, keep saving the active sub-tab from now on.
      .finally(() => setLayoutRestored(true));
  });

  async function restoreLayout() {
    // Try v2 first
    let savedTabs = await getFirstSaved<PersistedPlotTabV1[]>(layoutV2Keys);

    if (!savedTabs) {
      // Try v1 migration
      const v1 = await getFirstSaved<{ [tabId: string]: PlotConfig[] }>(layoutV1Keys);
      if (v1) {
        savedTabs = Object.entries(v1).map(([tabId, plots], i) => ({
          id: tabId,
          name: `Tab ${i + 1}`,
          plots: serializePlotTabs([{ id: tabId, name: `Tab ${i + 1}`, plots }])[0].plots,
        }));
        // Save as v2 and remove legacy v1
        await set(LAYOUT_KEY_V2, savedTabs);
        await Promise.all(layoutV1Keys.map(key => del(key)));
      }
    }

    if (!savedTabs || savedTabs.length === 0) return;
    const restoredTabs = deserializePlotTabs(savedTabs);

    // Restore plotIdCounter from ALL tabs' plots
    for (const tab of restoredTabs) {
      for (const p of tab.plots) {
        const num = parseInt(p.id.replace('plot-', ''), 10);
        if (!isNaN(num) && num >= plotIdCounter) {
          plotIdCounter = num;
        }
      }
    }

    const savedSubTab = await getFirstSaved<string>(activeSubtabKeys);
    const restoredSubTab = savedSubTab && restoredTabs.some(t => t.id === savedSubTab)
      ? savedSubTab
      : restoredTabs[0].id;

    batch(() => {
      setAppState('plotTabs', restoredTabs);
      setAppState('activeSubTab', restoredSubTab);
    });
  }

  onCleanup(() => {
    flushLayoutSave();
  });

  function handleFieldSelected(messageName: string, fieldName: string) {
    let plotId = selectedPlotId();
    const fieldKey = `${messageName}.${fieldName}`;
    const plots = currentPlots();

    if (!plotId && plots.length > 0) {
      plotId = plots[0].id;
      setSelectedPlotId(plotId);
    }

    if (!plotId) {
      const newPlot: PlotConfig = {
        id: nextPlotId(),
        title: messageName,
        signals: [{
          id: nextSignalId(),
          messageType: messageName,
          fieldName,
          fieldKey,
          color: pickNextColor([]),
          visible: true,
        }],
        scalingMode: 'auto',
        timeWindow: appState.timeWindow,
        gridPos: { x: 0, y: 0, w: 6, h: 4 },
      };
      updatePlots(p => [...p, newPlot]);
      setSelectedPlotId(newPlot.id);
      scheduleLayoutSave();
      return;
    }

    handleToggleSignal(plotId, fieldKey);
  }

  function handleClosePlot(plotId: string, tabId: string) {
    const tabIdx = appState.plotTabs.findIndex(t => t.id === tabId);
    if (tabIdx === -1) return;
    setAppState('plotTabs', tabIdx, 'plots', prev => prev.filter(p => p.id !== plotId));
    scheduleLayoutSave();
  }

  function handleOpenSignalSelector(plotId: string) {
    setSelectorPlotId(plotId);
  }

  function handleGridChange(positions: Map<string, { x: number; y: number; w: number; h: number }>, tabId: string) {
    const tabIdx = appState.plotTabs.findIndex(t => t.id === tabId);
    if (tabIdx === -1) return;
    batch(() => {
      for (const [plotId, pos] of positions) {
        const plotIdx = appState.plotTabs[tabIdx].plots.findIndex(p => p.id === plotId);
        if (plotIdx !== -1) {
          setAppState('plotTabs', tabIdx, 'plots', plotIdx, 'gridPos', pos);
        }
      }
    });
    scheduleLayoutSave();
  }

  function handleToggleSignal(plotId: string, fieldKey: string) {
    const tabIdx = appState.plotTabs.findIndex(t => t.id === appState.activeSubTab);
    if (tabIdx === -1) return;
    const plotIdx = appState.plotTabs[tabIdx].plots.findIndex(p => p.id === plotId);
    if (plotIdx === -1) return;

    const plot = appState.plotTabs[tabIdx].plots[plotIdx];
    const existingIdx = plot.signals.findIndex(s => s.fieldKey === fieldKey);

    if (existingIdx >= 0) {
      // Remove signal
      setAppState('plotTabs', tabIdx, 'plots', plotIdx, 'signals',
        sigs => sigs.filter(s => s.fieldKey !== fieldKey));
    } else {
      // Add signal
      const dotIdx = fieldKey.indexOf('.');
      const messageType = fieldKey.substring(0, dotIdx);
      const fieldName = fieldKey.substring(dotIdx + 1);
      const newSignal: PlotSignalConfig = {
        id: nextSignalId(),
        messageType,
        fieldName,
        fieldKey,
        color: pickNextColor([...plot.signals]),
        visible: true,
      };

      setAppState('plotTabs', tabIdx, 'plots', plotIdx, 'signals',
        sigs => [...sigs, newSignal]);
    }
    scheduleLayoutSave();
  }

  function handleSelectPlot(plotId: string) {
    setSelectedPlotId(prev => prev === plotId ? null : plotId);
  }

  function handleClearSignals(plotId: string, tabId: string) {
    const tabIdx = appState.plotTabs.findIndex(t => t.id === tabId);
    if (tabIdx === -1) return;
    const plotIdx = appState.plotTabs[tabIdx].plots.findIndex(p => p.id === plotId);
    if (plotIdx === -1) return;
    setAppState('plotTabs', tabIdx, 'plots', plotIdx, 'signals', []);
    scheduleLayoutSave();
  }

  function handleAddPlot() {
    const plot: PlotConfig = {
      id: nextPlotId(),
      title: 'New Plot',
      signals: [],
      scalingMode: 'auto',
      timeWindow: appState.timeWindow,
      gridPos: { x: 0, y: 0, w: 6, h: 4 },
    };
    updatePlots(plots => [...plots, plot]);
    setSelectedPlotId(plot.id);
    scheduleLayoutSave();
  }

  function handleAddPresetPlot(title: string, signalDefs: Array<{ msg: string; field: string }>) {
    const signals: PlotSignalConfig[] = signalDefs.map((def, idx) => ({
      id: nextSignalId(),
      messageType: def.msg,
      fieldName: def.field,
      fieldKey: `${def.msg}.${def.field}`,
      color: SIGNAL_COLORS[idx % SIGNAL_COLORS.length],
      visible: true,
    }));
    const plot: PlotConfig = {
      id: nextPlotId(),
      title,
      signals,
      scalingMode: 'auto',
      timeWindow: appState.timeWindow,
      gridPos: { x: 0, y: 0, w: 6, h: 4 },
    };
    updatePlots(plots => [...plots, plot]);
    setSelectedPlotId(plot.id);
    scheduleLayoutSave();
  }

  function selectorPlot(): PlotConfig | undefined {
    return currentPlots().find(p => p.id === selectorPlotId());
  }

  /** Map<fieldKey, color> of visible signals on the selected plot. */
  const activeSignals = createMemo(() => {
    const plotId = selectedPlotId();
    if (!plotId) return new Map<string, string>();
    const plot = currentPlots().find(p => p.id === plotId);
    if (!plot) return new Map<string, string>();
    const map = new Map<string, string>();
    for (const sig of plot.signals) {
      if (sig.visible) {
        map.set(sig.fieldKey, getThemeColor(sig.color, appState.theme));
      }
    }
    return map;
  });

  let dragStartX = 0;
  let dragStartWidth = 0;

  return (
    <div class="telemetry-layout flex h-full">
        {/* Left pane: collapsible sidebar */}
        <Show
          when={!appState.sidebarCollapsed}
          fallback={
            <div
              class="telemetry-sidebar-collapsed flex flex-col items-center py-2"
              style={{
              width: '32px',
              'min-width': '32px',
              'background-color': 'var(--bg-panel-2)',
              'border-right': '1px solid var(--border-subtle)',
            }}
          >
              <button
                onClick={() => setAppState('sidebarCollapsed', false)}
                class="p-1 rounded transition-colors interactive-hover"
                style={{ color: 'var(--text-secondary)' }}
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                <ChevronRightIcon />
              </button>
            </div>
          }
        >
          <div
            class="telemetry-sidebar flex flex-col h-full relative"
            style={{
              'background-color': 'var(--bg-panel-2)',
              'border-right': '1px solid var(--border-subtle)',
              width: `${appState.sidebarWidth}px`,
              'min-width': '200px',
              'max-width': '600px',
            }}
          >
            <div
              class="flex items-center justify-between px-3 py-2 border-b"
              style={{ 'border-color': 'var(--border-subtle)' }}
            >
              <div>
                <div
                  class="text-[10px] uppercase tracking-[0.14em]"
                  style={{
                    color: 'var(--text-quiet)',
                    'font-family': 'var(--av-font-mono)',
                  }}
                >
                  Signals
                </div>
              </div>
              <button
                onClick={() => setAppState('sidebarCollapsed', true)}
                class="p-1 rounded transition-colors interactive-hover"
                style={{ color: 'var(--text-secondary)' }}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <ChevronLeftIcon />
              </button>
            </div>

            <div class="min-h-0 flex-1">
              <MessageMonitor
                onFieldSelected={handleFieldSelected}
                activeSignals={activeSignals()}
              />
            </div>

            <Show when={!appState.isLogPaneCollapsed}>
              <div style={{ height: '1px', 'background-color': 'var(--border-subtle)' }} />
            </Show>
            <LogLibraryPane />

            <div
              class="telemetry-sidebar-resize"
              style={{
                position: 'absolute',
                top: '0',
                right: '0',
                width: '4px',
                height: '100%',
                cursor: 'col-resize',
                'touch-action': 'none',
              }}
              onPointerDown={(e) => {
                dragStartX = e.clientX;
                dragStartWidth = appState.sidebarWidth;
                e.currentTarget.setPointerCapture(e.pointerId);
                document.body.style.cursor = 'col-resize';
                document.body.style.userSelect = 'none';
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const newWidth = Math.min(600, Math.max(200, dragStartWidth + (e.clientX - dragStartX)));
                setAppState('sidebarWidth', newWidth);
              }}
              onPointerUp={(e) => {
                e.currentTarget.releasePointerCapture(e.pointerId);
                document.body.style.cursor = '';
                document.body.style.userSelect = '';
              }}
            />
          </div>
        </Show>

        {/* Right: Plot area */}
        <div class="telemetry-plots flex-1 flex flex-col min-w-0">
          <PlotTabBar onLayoutDirty={scheduleLayoutSave} />
          <div class="flex-1 min-h-0 relative">
            <For each={appState.plotTabs}>
              {(tab) => {
                const isActive = () => appState.activeSubTab === tab.id;
                const tabPlots = () => tab.plots;
                return (
                  <div
                    class="absolute inset-0"
                    style={{
                      visibility: isActive() ? 'visible' : 'hidden',
                      'z-index': isActive() ? 1 : 0,
                      'overflow-y': 'auto',
                    }}
                  >
                    <Show
                      when={tabPlots().length > 0}
                      fallback={
                        <div class="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
                          <div
                            class="max-w-md p-6 rounded-xl border shadow-lg"
                            style={{
                              'background-color': 'var(--bg-panel)',
                              'border-color': 'var(--border-subtle)',
                            }}
                          >
                            <div class="w-12 h-12 mx-auto mb-3 rounded-full flex items-center justify-center" style={{ 'background-color': 'var(--bg-hover)', color: 'var(--accent)' }}>
                              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <line x1="18" y1="20" x2="18" y2="10" />
                                <line x1="12" y1="20" x2="12" y2="4" />
                                <line x1="6" y1="20" x2="6" y2="14" />
                              </svg>
                            </div>
                            <h3 class="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                              No Telemetry Plots in this Tab
                            </h3>
                            <p class="text-xs mt-1.5 mb-5" style={{ color: 'var(--text-secondary)' }}>
                              Add a blank plot to pick custom telemetry signals, or choose a quick starter preset below. You can also click any numeric field in the left <strong>Signals</strong> panel to start plotting immediately.
                            </p>

                            <button
                              class="console-button w-full py-2 px-4 rounded text-sm font-medium mb-4 flex items-center justify-center gap-2"
                              style={{
                                'background-color': 'var(--accent)',
                                color: '#ffffff',
                              }}
                              onClick={() => handleAddPlot()}
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                                <line x1="12" y1="5" x2="12" y2="19" />
                                <line x1="5" y1="12" x2="19" y2="12" />
                              </svg>
                              <span>Create Blank Plot</span>
                            </button>

                            <div class="text-[11px] font-medium uppercase tracking-wider mb-2" style={{ color: 'var(--text-quiet)' }}>
                              Quick Flight Presets
                            </div>

                            <div class="grid grid-cols-2 gap-2 text-left">
                              <button
                                class="p-2 rounded text-xs border interactive-hover flex flex-col"
                                style={{ 'border-color': 'var(--border-subtle)', 'background-color': 'var(--bg-panel-2)' }}
                                onClick={() => handleAddPresetPlot('Attitude (Roll & Pitch)', [
                                  { msg: 'ATTITUDE', field: 'roll' },
                                  { msg: 'ATTITUDE', field: 'pitch' },
                                ])}
                              >
                                <span class="font-medium" style={{ color: 'var(--text-primary)' }}>✈️ Attitude</span>
                                <span class="text-[10px]" style={{ color: 'var(--text-secondary)' }}>Roll & Pitch</span>
                              </button>

                              <button
                                class="p-2 rounded text-xs border interactive-hover flex flex-col"
                                style={{ 'border-color': 'var(--border-subtle)', 'background-color': 'var(--bg-panel-2)' }}
                                onClick={() => handleAddPresetPlot('Altitude & Climb', [
                                  { msg: 'VFR_HUD', field: 'alt' },
                                  { msg: 'VFR_HUD', field: 'climb' },
                                ])}
                              >
                                <span class="font-medium" style={{ color: 'var(--text-primary)' }}>⛰️ Altitude</span>
                                <span class="text-[10px]" style={{ color: 'var(--text-secondary)' }}>Alt & Climb Rate</span>
                              </button>

                              <button
                                class="p-2 rounded text-xs border interactive-hover flex flex-col"
                                style={{ 'border-color': 'var(--border-subtle)', 'background-color': 'var(--bg-panel-2)' }}
                                onClick={() => handleAddPresetPlot('Battery & Power', [
                                  { msg: 'SYS_STATUS', field: 'voltage_battery' },
                                  { msg: 'SYS_STATUS', field: 'current_battery' },
                                ])}
                              >
                                <span class="font-medium" style={{ color: 'var(--text-primary)' }}>🔋 Battery</span>
                                <span class="text-[10px]" style={{ color: 'var(--text-secondary)' }}>Voltage & Current</span>
                              </button>

                              <button
                                class="p-2 rounded text-xs border interactive-hover flex flex-col"
                                style={{ 'border-color': 'var(--border-subtle)', 'background-color': 'var(--bg-panel-2)' }}
                                onClick={() => handleAddPresetPlot('GPS & Satellites', [
                                  { msg: 'GPS_RAW_INT', field: 'satellites_visible' },
                                  { msg: 'GPS_RAW_INT', field: 'eph' },
                                ])}
                              >
                                <span class="font-medium" style={{ color: 'var(--text-primary)' }}>📡 GPS Health</span>
                                <span class="text-[10px]" style={{ color: 'var(--text-secondary)' }}>Satellites & HDOP</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      }
                    >
                      <GridLayout
                        plots={tabPlots()}
                        onClose={(plotId) => handleClosePlot(plotId, tab.id)}
                        onOpenSignalSelector={handleOpenSignalSelector}
                        onGridChange={(positions) => handleGridChange(positions, tab.id)}
                        selectedPlotId={selectedPlotId()}
                        onSelectPlot={handleSelectPlot}
                        onClearSignals={(plotId) => handleClearSignals(plotId, tab.id)}
                        interactionGroupId={interactionGroupId}
                        interactionController={interactionController}
                      />
                    </Show>
                  </div>
                );
              }}
            </For>
          </div>
        </div>

      {/* Signal selector modal */}
      <Show when={selectorPlotId() !== null && selectorPlot()}>
        <SignalSelector
          plotConfig={selectorPlot()!}
          onToggleSignal={handleToggleSignal}
          onClose={() => setSelectorPlotId(null)}
        />
      </Show>
    </div>
  );
}

function ChevronLeftIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}
