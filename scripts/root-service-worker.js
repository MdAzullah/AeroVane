// Bump when cache matching semantics or a legacy runtime migration changes.
const PRECACHE = 'aerovane-precache-v3';
const MAP_CACHE = 'aerovane-map-openfreemap';
const LOCAL_MAP_CACHE = 'aerovane-local-maps-v1';
const PRECACHE_URLS = self.__WB_MANIFEST.map(entry => typeof entry === 'string' ? entry : entry.url);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(PRECACHE).then(cache => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const precache = await caches.open(PRECACHE);
    const current = new Set(PRECACHE_URLS.map(url => new URL(url, self.registration.scope).href));
    await Promise.all((await precache.keys()).filter(request => !current.has(request.url)).map(request => precache.delete(request)));
    // The old Live Viewer worker's Workbox precache contains only generated
    // assets. Leave IndexedDB, user settings, logs, and map caches untouched.
    await Promise.all((await caches.keys()).filter(name => name.startsWith('workbox-precache')).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

function offlinePage(pathname) {
  if (pathname === '/live' || pathname.startsWith('/live/')) return '/live/index.html';
  if (pathname === '/logs' || pathname.startsWith('/logs/')) return '/logs/index.html';
  return '/index.html';
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

const MAX_ONLINE_TILES = 6000;
const MAX_LOCAL_RANGES = 1500;
/** OpenFreeMap puts the weekly map version in the tile address; saved tiles are found without it. */
const VERSIONED_TILE = /^(https:\/\/tiles\.openfreemap\.org\/planet)\/[^/]+(\/\d+\/\d+\/\d+\.pbf)$/;

let savedTiles = 0;

const isTile = url => /\/\d+\/\d+\/\d+\.\w+$/.test(url);

async function trim(cache, isOld, limit) {
  const keys = (await cache.keys()).filter(request => isOld(request.url));
  await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map(key => cache.delete(key)));
}

/** A tile already seen comes from the cache; after a map update the new one is fetched, and the old one still works offline. */
async function onlineTile(request) {
  const cache = await caches.open(MAP_CACHE);
  const key = request.url.replace(VERSIONED_TILE, '$1$2');
  const cached = await cache.match(key, { ignoreVary: true });
  if (cached && cached.url === request.url) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(key, response.clone());
      // Listing thousands of entries is slow, so not after every tile.
      if (++savedTiles % 50 === 0) await trim(cache, isTile, MAX_ONLINE_TILES);
    }
    return !response.ok && cached ? cached : response;
  } catch (error) {
    return cached ?? Promise.reject(error);
  }
}

/** Online map: tiles already seen come from the cache. The style and its tile index change weekly, so those ask the network first. */
async function onlineMap(request) {
  // The viewers' HEAD connection probe must reach the network; it also cannot be cached.
  if (request.method !== 'GET') return fetch(request);
  if (VERSIONED_TILE.test(request.url) || request.url.endsWith('.webp')) return onlineTile(request);
  if (/\.(pbf|png|json)$/.test(new URL(request.url).pathname)) return cacheFirst(request, MAP_CACHE);
  const cache = await caches.open(MAP_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
      // Only tiles: fonts and icons are few, and no map can be drawn without them.
      await trim(cache, isTile, MAX_ONLINE_TILES);
    }
    return response;
  } catch (error) {
    return (await cache.match(request)) ?? Promise.reject(error);
  }
}

const worldBlobs = new Map();
const worldChecked = new Set();

/**
 * Keeps whole copies of the two world maps (about 220 MB) and their label fonts, so any place opens
 * even when the local server cannot be reached. Runs once per worker start; a full disk only skips it.
 * shortcut: a new map build with exactly the same size is not noticed, compare builds if that ever happens.
 */
async function keepWorldMaps(manifest, cache) {
  for (const atlas of [manifest.worldSatellite, manifest.world]) {
    const url = atlas?.file && `${self.location.origin}/maps/${atlas.file}`;
    if (!url || worldChecked.has(url)) continue;
    worldChecked.add(url);
    const saved = await cache.match(url);
    if (saved?.headers.get('content-length') === String(atlas.bytes)) continue;
    const response = await fetch(url);
    if (response.status !== 200) continue;
    await cache.put(url, response);
    worldBlobs.delete(url);
  }
  if (worldChecked.has('fonts')) return;
  worldChecked.add('fonts');
  const files = ['', '@2x'].flatMap(size => ['json', 'png'].map(type => `sprites/v4/light${size}.${type}`));
  // All alphabets up to U+30FF plus the presentation forms; the map draws Chinese, Japanese and Korean with system fonts.
  const starts = [...Array.from({ length: 49 }, (_, index) => index * 256), ...[251, 252, 253, 254, 255].map(index => index * 256)];
  for (const font of ['Noto Sans Regular', 'Noto Sans Italic', 'Noto Sans Medium', 'Noto Sans Devanagari Regular v1']) {
    files.push(...starts.map(start => `fonts/${encodeURIComponent(font)}/${start}-${start + 255}.pbf`));
  }
  for (const file of files) {
    const url = `${self.location.origin}/maps/assets/${file}`;
    if (await cache.match(url)) continue;
    const response = await fetch(url);
    if (response.status === 200) await cache.put(url, response);
  }
}

/** The requested bytes of a stored world map, as the local server would answer. */
async function worldRange(url, range, cache) {
  if (!worldBlobs.has(url)) {
    const saved = await cache.match(url);
    if (!saved) return undefined;
    worldBlobs.set(url, await saved.blob());
  }
  const blob = worldBlobs.get(url);
  const [, first, last] = /^bytes=(\d+)-(\d*)$/.exec(range) ?? [];
  if (first === undefined || Number(first) >= blob.size) return undefined;
  const end = Math.min(last ? Number(last) : Infinity, blob.size - 1);
  return new Response(blob.slice(Number(first), end + 1), { status: 206, headers: { 'content-range': `bytes ${first}-${end}/${blob.size}`, 'content-length': String(end - first + 1) } });
}

/** A piece of a local map archive. Kept so it also opens when the local server cannot be reached. */
async function localRange(request, cache) {
  const key = `${request.url.split('?')[0]}?range=${request.headers.get('range')}`;
  try {
    const response = await fetch(request);
    // Cache Storage refuses 206 responses, so the piece is stored as a 200 and turned back below.
    if (response.status === 206) await cache.put(key, new Response(await response.clone().arrayBuffer(), { headers: response.headers }));
    return response;
  } catch {
    const world = await worldRange(request.url.split('?')[0], request.headers.get('range'), cache);
    if (world) return world;
    const cached = await cache.match(key, { ignoreVary: true });
    return cached ? new Response(cached.body, { status: 206, headers: cached.headers }) : new Response('', { status: 404, statusText: 'Offline map data unavailable' });
  }
}

async function localMap(request, event) {
  const cache = await caches.open(LOCAL_MAP_CACHE);
  if (request.headers.has('range')) return localRange(request, cache);
  // The manifest is mutable: map updates and regional installs must become
  // visible without waiting for a cache eviction.
  if (new URL(request.url).pathname === '/maps/manifest.json') {
    try {
      const response = await fetch(request, { cache: 'no-store' });
      if (response.ok) {
        await cache.put(request, response.clone());
        event.waitUntil(response.clone().json().then(manifest => keepWorldMaps(manifest, cache)).catch(() => undefined));
      }
      await trim(cache, url => url.includes('?range='), MAX_LOCAL_RANGES);
      return response;
    } catch {
      return (await cache.match(request, { ignoreSearch: true }))
        || new Response('', { status: 404, statusText: 'Offline map manifest unavailable' });
    }
  }
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.status === 200) await cache.put(request, response.clone());
    return response;
  } catch {
    // /maps is optional. A 404 lets the UI render its explicit local-map
    // fallback instead of producing an unhandled failed network request.
    return new Response('', { status: 404, statusText: 'Offline map data unavailable' });
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/maps/')) {
    event.respondWith(caches.open(PRECACHE).then(cache => cache.match(offlinePage(url.pathname))).then(response => response || fetch(request)));
    return;
  }
  if (url.href.startsWith('https://tiles.openfreemap.org/') || url.href.startsWith('https://tiles.mapterhorn.com/')) {
    event.respondWith(onlineMap(request));
    return;
  }
  if (url.origin === self.location.origin && url.pathname.startsWith('/maps/')) {
    if (request.method !== 'GET') return; // a HEAD asks whether the local server is there
    event.respondWith(localMap(request, event));
    return;
  }
  // API requests and WebSocket telemetry deliberately remain network-only: a
  // disconnected local backend is reported by the app, never faked as offline.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  // Asset URLs carry a content hash in ?v=. Never ignore it: doing so lets an
  // older worker answer a newer Log Analyzer shell with an incompatible runtime.
  event.respondWith(caches.open(PRECACHE).then(cache => cache.match(request)).then(response => response || fetch(request))
    // The precache stores assets without ?v=. Offline, the cached shell and assets
    // come from the same install, so matching without the query is safe here only.
    .catch(async error => (await caches.match(request, { cacheName: PRECACHE, ignoreSearch: true })) ?? Promise.reject(error)));
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
