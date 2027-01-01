if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(async () => {
    for (const registration of await navigator.serviceWorker.getRegistrations()) {
      if (new URL(registration.scope).pathname === '/live/') await registration.unregister();
    }
  }).catch(() => undefined);
  // Logs is plain JavaScript, so it has no Live Viewer's update handler. Reload
  // once when a new worker claims this page to avoid mixing its old scripts.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !refreshing) { refreshing = true; location.reload(); }
  });
}
