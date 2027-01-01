import { createEffect, onCleanup } from 'solid-js';
import { appState, setAppState } from '../store';
import { configureLink, fetchLinkStatus, linkStreamUrl, rememberedLink, shouldJoinLink, useConnectionManager } from '../services';

const POLL_MS = 1500;

/** Follows the local server's telemetry link and shows its data as soon as it arrives. */
export function useTelemetryLink(): void {
  const connectionManager = useConnectionManager();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  async function poll(): Promise<void> {
    try {
      const status = await fetchLinkStatus();
      if (stopped) return;
      if (!status) return; // This server has no link; stop asking.
      const saved = appState.linkStatus ? null : rememberedLink();
      if (saved?.mode === 'usb') {
        setAppState({ linkUsb: true, linkPaused: true, linkStatus: status });
      } else {
        const restore = saved && (saved.mode !== status.mode || (saved.mode === 'gcs' && saved.lan));
        setAppState('linkStatus', restore ? await configureLink(saved).catch(() => status) : status);
      }
    } catch {
      // The local server is restarting; the next poll finds it again.
    } finally {
      setAppState('linkKnown', true);
    }
    if (!stopped) timer = setTimeout(() => void poll(), POLL_MS);
  }
  void poll();
  onCleanup(() => { stopped = true; clearTimeout(timer); });

  createEffect(() => {
    if (!appState.isReady) return;
    const join = shouldJoinLink({
      link: appState.linkStatus,
      paused: appState.linkPaused,
      status: appState.connectionStatus,
      logActive: appState.logViewerState.isActive,
      ownWebSocket: appState.websocketAutoReconnect,
    });
    if (!join) return;
    setAppState('linkJoined', true);
    connectionManager.connect({ type: 'websocket', url: linkStreamUrl() });
  });
}
