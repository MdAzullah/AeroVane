/**
 * Reactive hook that manages the auto-connect lifecycle.
 *
 * Watches `appState.autoConnect` and `appState.isReady`. When both are true,
 * delegates serial probing to the session controller and suspends it while
 * log playback is active.
 */

import { createEffect, createMemo, onCleanup } from 'solid-js';
import { appState, maySearchUsb } from '../store';
import { useSerialSessionController, getSerialBackend, type AeroVaneSettings } from '../services';
import type { Accessor, Setter } from 'solid-js';

export function useAutoConnect(
  settingsReady: Accessor<boolean>,
  _loadedSettings: Accessor<AeroVaneSettings>,
  _setLoadedSettings: Setter<AeroVaneSettings>,
): void {
  const serialController = useSerialSessionController();

  const searchUsb = createMemo(() => appState.autoConnect && maySearchUsb());

  createEffect(() => {
    if (!appState.isReady || !settingsReady()) return;
    const backend = getSerialBackend();
    if (!backend) return;

    const isLogActive = appState.logViewerState.isActive;
    const lastPortIdentity = appState.lastPortVendorId != null && appState.lastPortProductId != null
      ? {
          usbVendorId: appState.lastPortVendorId,
          usbProductId: appState.lastPortProductId,
          ...(appState.lastPortSerialNumber ? { usbSerialNumber: appState.lastPortSerialNumber } : {}),
        }
      : null;

    const autoConnectOptions = {
      enabled: searchUsb(),
      autoBaud: appState.autoDetectBaud,
      manualBaudRate: appState.baudRate,
      lastPortIdentity,
      lastBaudRate: appState.lastSuccessfulBaudRate,
    };

    if (isLogActive) {
      if (!serialController.hasSuspendedLiveSession) {
        if (backend === 'native') {
          serialController.stopAutoConnect();
        } else {
          serialController.stopAutoConnectWebUsb();
        }
      }
    } else {
      if (serialController.hasSuspendedLiveSession) {
        return;
      }
      if (serialController.isManualSerialReconnectInProgress) {
        return;
      }
      if (backend === 'native') {
        // Desktop: worker-side probing
        serialController.syncAutoConnect(autoConnectOptions);
      } else {
        // Android: main-thread probing via WebUSB
        serialController.syncAutoConnectWebUsb(autoConnectOptions);
      }
    }

    onCleanup(() => {
      if (backend === 'native') {
        serialController.stopAutoConnect();
      } else {
        serialController.stopAutoConnectWebUsb();
      }
    });
  });
}
