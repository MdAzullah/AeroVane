import { createSignal, lazy, Show, Suspense } from 'solid-js';
import { appState, setAppState } from '../store';
import { rememberLink, useLogViewerService, useSerialSessionController, useConnectionManager, isSerialSupported, isWebSerialSupported } from '../services';
import { STATUS_COLORS } from '../models';
import InstallPrompt from './InstallPrompt';
import ConnectPanel from './ConnectPanel';

const SettingsModal = lazy(() => import('./SettingsModal'));

interface ToolbarProps {
  onSelectTab: (tabId: 'telemetry' | 'map' | 'parameters') => void;
}

export default function Toolbar(props: ToolbarProps) {
  const serialSessionController = useSerialSessionController();
  const logViewerService = useLogViewerService();
  const connectionManager = useConnectionManager();

  const [connectOpen, setConnectOpen] = createSignal(false);

  const wsActive = () => appState.websocketAutoReconnect;

  function handleConnectWebSocket() {
    if (!appState.isReady) return;
    if (wsActive()) {
      connectionManager.disconnect();
      setAppState('websocketAutoReconnect', false);
      return;
    }
    if (!appState.websocketUrl.trim()) return;
    setAppState('websocketAutoReconnect', true);
    setAppState('linkJoined', false);
    connectionManager.connect({ type: 'websocket', url: appState.websocketUrl.trim() });
  }

  async function handleConnectSerial() {
    if (!appState.isReady) return;
    if (appState.connectionStatus === 'connected' || appState.connectionStatus === 'connecting' || appState.connectionStatus === 'no_data') {
      serialSessionController.disconnectLiveSession();
      return;
    }
    await serialSessionController.connectManual({
      baudRate: appState.baudRate,
      autoDetectBaud: appState.autoDetectBaud,
      lastBaudRate: appState.lastSuccessfulBaudRate,
      unloadLog: appState.logViewerState.isActive,
    });
  }

  function handleDisconnectSerial() {
    if (!appState.isReady) return;
    serialSessionController.disconnectLiveSession();
  }

  /** Ends any live connection and keeps the telemetry link from rejoining by itself. */
  function handleDisconnectAll() {
    setAppState('linkPaused', true);
    setAppState('linkJoined', false);
    setAppState('linkUsb', false);
    setAppState('websocketAutoReconnect', false);
    handleDisconnectSerial();
  }

  async function handleChooseUsb() {
    handleDisconnectAll();
    await serialSessionController.connectManual({
      baudRate: appState.baudRate,
      autoDetectBaud: appState.autoDetectBaud,
      lastBaudRate: appState.lastSuccessfulBaudRate,
    });
    setAppState('linkUsb', true);
    rememberLink({ mode: 'usb' });
  }

  async function handleGrantAccess() {
    if (!appState.isReady) return;
    await serialSessionController.grantAccess();
  }

  function handlePause() {
    if (!appState.isReady) return;
    if (appState.logViewerState.isActive) return;
    setAppState('isPaused', !appState.isPaused);
  }

  const isConnected = () => appState.connectionStatus === 'connected' || appState.connectionStatus === 'connecting' || appState.connectionStatus === 'no_data';
  const shouldShowGrantAccess = () =>
    serialSessionController.backend === 'webusb'
      ? appState.webusbAvailability === 'needs_grant' || appState.webusbAvailability === 'needs_regrant_android'
      : !isConnected();

  // WebSocket connection (network MAVLink bridge, e.g. mavlink-server wsserver://)
  const webSocketControls = () => (
    <>
      <input
        type="text"
        value={appState.websocketUrl}
        onInput={(e) => setAppState('websocketUrl', e.currentTarget.value)}
        disabled={wsActive()}
        placeholder="ws://localhost:9988"
        class="ui-field toolbar-address w-44 font-mono"
        aria-label="WebSocket address"
      />
      <button
        onClick={handleConnectWebSocket}
        class="ui-button"
      >
        {wsActive() ? 'Disconnect WS' : 'Connect WS'}
      </button>
    </>
  );

  return (
    <header
      class="aerovane-toolbar flex items-center justify-between px-4 h-12 border-b"
      style={{
        'background-color': 'var(--bg-panel)',
        'border-color': 'var(--border-subtle)',
        'box-shadow': 'none',
      }}
    >
      {/* Left: Tab navigation */}
      <div class="toolbar-primary flex items-center gap-2">
        <a href="/" class="live-brand" aria-label="AeroVane home"><span>AV</span><b>AERO<i>VANE</i></b></a>
        <div
          class="flex overflow-hidden"
          style={{ border: '1px solid var(--border-subtle)', 'background-color': 'transparent' }}
        >
          <SegmentButton id="telemetry" label="Telemetry" onSelect={props.onSelectTab} />
          <SegmentButton id="map" label="Map" onSelect={props.onSelectTab} />
          <SegmentButton id="parameters" label="Parameters" isLast={true} onSelect={props.onSelectTab} />
        </div>
        <ModeToggle />
      </div>

      {/* Right: Controls */}
      <div class="flex items-center gap-2.5">
        <InstallPrompt />

        {/* Connection state, next to the controls that change it */}
        <div
          class="w-2 h-2 shrink-0 rounded-full transition-colors"
          data-testid="connection-status"
          role="img"
          aria-label={`Connection: ${appState.connectionStatus}`}
          title={appState.connectionStatus}
          style={{ 'background-color': STATUS_COLORS[appState.connectionStatus] }}
        />

        {/* With the telemetry link, one button opens every way to connect. */}
        <Show when={appState.linkStatus && !appState.logViewerState.isActive}>
          <Show when={isConnected() || appState.connectionStatus === 'reconnecting'}>
            <button onClick={handleDisconnectAll} class="ui-button">Disconnect</button>
          </Show>
          <button onClick={() => setConnectOpen(true)} class="ui-button" aria-haspopup="dialog">
            {isConnected() ? 'Connection' : 'Connect'}
          </button>
          {/* Only after choosing USB; while waiting for a GCS the USB search is noise. */}
          <Show when={appState.linkPaused && appState.probeStatus && !isConnected()}>
            <span class="text-xs" style={{ color: 'var(--text-secondary)' }}>{appState.probeStatus}</span>
          </Show>
        </Show>

        {/* Serial connection */}
        <Show when={!appState.linkStatus && isSerialSupported() && !appState.logViewerState.isActive}>
          <Show when={!appState.autoConnect} fallback={
            /* Auto-connect mode: only grant access + probe status */
            <>
              <Show when={shouldShowGrantAccess()}>
                <button
                  onClick={handleGrantAccess}
                  class="ui-button"
                >
                  {serialSessionController.backend === 'webusb' ? 'Grant USB Access' : 'Grant Serial Access'}
                </button>
              </Show>
              <Show when={appState.probeStatus && !isConnected()}>
                <span class="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {appState.probeStatus}
                </span>
              </Show>
            </>
          }>
            {/* Manual mode */}
            <Show when={!isConnected()} fallback={
              <button
                onClick={handleDisconnectSerial}
                class="ui-button"
              >
                Disconnect
              </button>
            }>
              <button
                onClick={handleConnectSerial}
                class="ui-button"
              >
                {isWebSerialSupported() ? 'Connect Serial' : 'Connect USB'}
              </button>
            </Show>
            <Show when={appState.probeStatus}>
              <span class="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {appState.probeStatus}
              </span>
            </Show>
          </Show>
        </Show>

        <Show when={!appState.linkStatus}>{webSocketControls()}</Show>

        {/* Pause/Resume — only when connected */}
        <Show when={(appState.connectionStatus === 'connected' || appState.connectionStatus === 'no_data') && !appState.logViewerState.isActive}>
          <button
            onClick={handlePause}
            class="p-1.5 rounded interactive-hover"
            style={{ color: 'var(--text-secondary)' }}
            title={appState.isPaused ? 'Resume' : 'Pause'}
            aria-label={appState.isPaused ? 'Resume' : 'Pause'}
          >
            {appState.isPaused ? <PlayIcon /> : <PauseIcon />}
          </button>
        </Show>

        {/* Unload log button — only when a log is loaded */}
        <Show when={appState.logViewerState.isActive}>
          <button
            class="ui-button"
            onClick={() => logViewerService.unload()}
          >
            Unload Log
          </button>
        </Show>

        <button
          onClick={() => setAppState('isSettingsOpen', true)}
          class="p-1.5 rounded transition-colors interactive-hover"
          style={{
            color: 'var(--text-secondary)',
          }}
          title="Open settings"
          aria-label="Open settings"
        >
          <SettingsIcon />
        </button>
      </div>

      <Show when={appState.isSettingsOpen}>
        <Suspense><SettingsModal onClose={() => setAppState('isSettingsOpen', false)} /></Suspense>
      </Show>
      <Show when={connectOpen()}>
        <ConnectPanel
          onClose={() => setConnectOpen(false)}
          onChooseUsb={() => void handleChooseUsb()}
          onDisconnect={handleDisconnectAll}
          advanced={webSocketControls()}
        />
      </Show>
    </header>
  );
}

function SegmentButton(props: { id: 'telemetry' | 'map' | 'parameters'; label: string; isLast?: boolean; onSelect: (tabId: 'telemetry' | 'map' | 'parameters') => void }) {
  const isActive = () => appState.activeTab === props.id;
  return (
    <button
      onClick={() => props.onSelect(props.id)}
      aria-current={isActive() ? 'page' : undefined}
      class="px-3.5 h-[30px] text-sm font-medium transition-colors"
      style={{
        'background-color': isActive() ? 'var(--av-accent-soft)' : 'transparent',
        color: isActive() ? 'var(--text-primary)' : 'var(--text-secondary)',
        'border-bottom': isActive() ? '1px solid var(--accent)' : '1px solid transparent',
        'border-right': props.isLast ? 'none' : '1px solid var(--border-subtle)',
      }}
    >
      {props.label}
    </button>
  );
}


function ModeToggle() {
  return (
    <Show when={appState.logViewerState.isActive}>
      <span
        class="ml-1 text-2xs"
        style={{
          color: 'var(--text-quiet)',
          'font-family': 'var(--av-font-mono)',
        }}
      >
        Log: {appState.logViewerState.sourceName}
      </span>
    </Show>
  );
}

function PauseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <polygon points="6,4 20,12 6,20" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.6 1.6 0 0 0 .32 1.76l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.98 1.47V21a2 2 0 1 1-4 0v-.09a1.6 1.6 0 0 0-.98-1.47 1.6 1.6 0 0 0-1.76.32l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.6 1.6 0 0 0 .32-1.76 1.6 1.6 0 0 0-1.47-.98H3a2 2 0 1 1 0-4h.09a1.6 1.6 0 0 0 1.47-.98 1.6 1.6 0 0 0-.32-1.76l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.6 1.6 0 0 0 1.76.32h.02a1.6 1.6 0 0 0 .96-1.47V3a2 2 0 1 1 4 0v.09a1.6 1.6 0 0 0 .98 1.47 1.6 1.6 0 0 0 1.76-.32l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.6 1.6 0 0 0-.32 1.76v.02a1.6 1.6 0 0 0 1.47.96H21a2 2 0 1 1 0 4h-.09a1.6 1.6 0 0 0-1.51 1.19z" />
    </svg>
  );
}
