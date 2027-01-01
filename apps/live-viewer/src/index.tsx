import './services/install-prompt';
import { render } from 'solid-js/web';
import App from './App';
import './global.css';
import { setAppState } from './store';
import { setUpdateSW } from './services/update-sw';

if ('serviceWorker' in navigator) {
  let lastUpdateCheck = 0;
  const UPDATE_THROTTLE_MS = 60_000;

  let registration: ServiceWorkerRegistration | undefined;
  let refreshing = false;

  navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(async value => {
    registration = value;
    // A prior version registered /live/sw.js. Removing only that registration
    // leaves IndexedDB, localStorage, and user-selected offline map files intact.
    for (const legacy of await navigator.serviceWorker.getRegistrations()) {
      if (new URL(legacy.scope).pathname === '/live/') await legacy.unregister();
    }
    setAppState('offlineReady', true);
    setAppState('offlineStatus', 'ready');
    setAppState('offlineError', null);
  }).catch(error => {
    setAppState('offlineStatus', 'error');
    setAppState('offlineError', error instanceof Error ? error.message : String(error));
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!refreshing) { refreshing = true; window.location.reload(); }
  });
  setUpdateSW(async reloadPage => {
    registration?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    if (reloadPage) window.location.reload();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !registration) return;
    const now = Date.now();
    if (now - lastUpdateCheck < UPDATE_THROTTLE_MS) return;
    lastUpdateCheck = now;
    registration.update().catch(() => undefined); // offline: retried next time
  });
} else {
  setAppState('offlineStatus', 'unsupported');
}

render(() => <App />, document.getElementById('root')!);
