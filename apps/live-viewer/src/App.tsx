import { createEffect, lazy, Show, Suspense } from 'solid-js';
import ThemeProvider from './components/ThemeProvider';
import Toolbar from './components/Toolbar';
import TelemetryView from './components/TelemetryView';
import StatusBar from './components/StatusBar';
import HelpOverlay from './components/HelpOverlay';
import DebugConsole from './components/DebugConsole';
import AISafetyPanel from './components/AISafetyPanel';
import { appState, setAppState } from './store';
import {
  useBootstrap,
  useSettingsSync,
  useAutoConnect,
  useTelemetryLink,
  useInterestedFields,
  useLogSession,
  useKeyboardShortcuts,
  useStatusTextCapture,
  useFaultEvents,
} from './hooks';
import { RuntimeServicesProvider, saveSettings } from './services';
import type { AeroVaneSettings } from './services';

const MapView = lazy(() => import('./components/MapView'));
const ParametersView = lazy(() => import('./components/ParametersView'));

interface AppContentProps {
  settingsReady: () => boolean;
  loadedSettings: ReturnType<typeof useBootstrap>['loadedSettings'];
  setLoadedSettings: ReturnType<typeof useBootstrap>['setLoadedSettings'];
}

function AppContent(props: AppContentProps) {
  useSettingsSync(props.settingsReady, props.loadedSettings, props.setLoadedSettings);
  useAutoConnect(props.settingsReady, props.loadedSettings, props.setLoadedSettings);
  useTelemetryLink();
  useInterestedFields();
  useLogSession();
  useKeyboardShortcuts();
  useStatusTextCapture();
  useFaultEvents();

  function handleSelectTab(tabId: 'telemetry' | 'map' | 'parameters') {
    if (appState.activeTab === tabId) return;
    setAppState('activeTab', tabId);
    const nextSettings: AeroVaneSettings = {
      ...props.loadedSettings(),
      activeTab: tabId,
    };
    props.setLoadedSettings(nextSettings);
    void saveSettings(nextSettings);
  }

  // Migrate away from removed "logs" tab
  createEffect(() => {
    if (appState.activeTab === 'logs') setAppState('activeTab', 'telemetry');
  });

  return (
    <div class="flex flex-col h-screen" style={{ 'background-color': 'var(--bg-primary)' }}>
      <Toolbar onSelectTab={handleSelectTab} />
      <main class="flex-1 overflow-hidden">
        <Show when={appState.activeTab === 'telemetry'}>
          <TelemetryView />
        </Show>
        <Show when={appState.activeTab === 'map'}>
          <Suspense fallback={<div class="flex h-full items-center justify-center" style={{ color: 'var(--text-secondary)' }}>Loading map…</div>}>
            <MapView />
          </Suspense>
        </Show>
        <Show when={appState.activeTab === 'parameters'}>
          <Suspense fallback={<div class="flex h-full items-center justify-center" style={{ color: 'var(--text-secondary)' }}>Loading parameters…</div>}>
            <ParametersView />
          </Suspense>
        </Show>
      </main>
      <AISafetyPanel />
      <DebugConsole />
      <StatusBar />
      <HelpOverlay />
    </div>
  );
}

export default function App() {
  const { loading, settingsReady, loadedSettings, setLoadedSettings, runtimeServices } = useBootstrap();

  return (
    <ThemeProvider>
      <Show when={!loading()} fallback={
        <div class="flex items-center justify-center h-screen" style={{ 'background-color': 'var(--bg-primary)' }}>
          <div class="text-center">
            <div class="text-lg font-medium" style={{ color: 'var(--text-primary)' }}>AeroVane</div>
            <div class="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>Loading dialect...</div>
          </div>
        </div>
      }>
        <RuntimeServicesProvider services={runtimeServices()!}>
          <AppContent
            settingsReady={settingsReady}
            loadedSettings={loadedSettings}
            setLoadedSettings={setLoadedSettings}
          />
        </RuntimeServicesProvider>
      </Show>
    </ThemeProvider>
  );
}
