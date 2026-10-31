import { onMount, onCleanup, createSignal, createEffect, Show, on } from 'solid-js';
import maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  isChoiceAvailable, loadOfflineManifest, registerMapProtocols, removeRetiredMapCaches, styleFor, watchConnectivity, withTerrain,
  type OfflineManifest,
} from '../../../shared/maps/aerovane-map';
import { attachRegionPicker } from '../../../shared/maps/region-picker';
import { convertDisplayValue, formatDisplayValue, getDisplayUnit, useWorkerBridge } from '../services';
import type { MapLayerType } from '../services';
import { appState, setAppState } from '../store';

/** One map setup for both viewers (apps/shared/maps): keyless online, local PMTiles offline. */
const LAYER_ORDER: MapLayerType[] = ['map', 'satellite'];
const LAYER_LABELS: Record<MapLayerType, string> = { map: 'Map', satellite: 'Satellite' };
/** Sources this component owns; they are carried over whenever the basemap style changes. */
const OVERLAY_SOURCES = ['aerovane-trail', 'aerovane-endpoints'];
const MAX_LOG_PATH_POINTS = 5000;
const MAX_SEGMENT_JUMP_M = 5000;

type LngLat = [number, number];

function validCoordinate(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
}

/** Great-circle distance in metres. */
function distanceM(a: LngLat, b: LngLat): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Log path as line segments (split at GPS jumps), sampled to at most 5000 points. */
export function sampledPath(latitudes: Float64Array, longitudes: Float64Array): LngLat[][] {
  const length = Math.min(latitudes.length, longitudes.length);
  const stride = Math.max(1, Math.ceil(length / MAX_LOG_PATH_POINTS));
  const segments: LngLat[][] = [];
  let segment: LngLat[] = [];
  const add = (index: number) => {
    const lat = latitudes[index] / 1e7;
    const lon = longitudes[index] / 1e7;
    if (!validCoordinate(lat, lon)) return;
    const point: LngLat = [lon, lat];
    const previous = segment.at(-1);
    if (previous && previous[0] === point[0] && previous[1] === point[1]) return;
    if (previous && distanceM(previous, point) > MAX_SEGMENT_JUMP_M) {
      if (segment.length >= 2) segments.push(segment);
      segment = [];
    }
    segment.push(point);
  };
  for (let index = 0; index < length; index += stride) add(index);
  if (length > 0) add(length - 1);
  if (segment.length >= 2) segments.push(segment);
  return segments;
}

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** The vehicle arrow, built with DOM calls (no innerHTML) in the current theme colours. */
function vehicleSvg(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '24');
  svg.setAttribute('height', '24');
  const arrow = document.createElementNS(ns, 'polygon');
  arrow.setAttribute('points', '12,2 4,20 12,16 20,20');
  arrow.setAttribute('fill', cssVar('--accent', '#00d4ff'));
  arrow.setAttribute('stroke', cssVar('--map-marker-stroke', '#000'));
  arrow.setAttribute('stroke-width', '1');
  svg.append(arrow);
  return svg;
}

export default function MapView() {
  const workerBridge = useWorkerBridge();
  let containerRef: HTMLDivElement | undefined;
  let map: maplibregl.Map | undefined;
  let marker: maplibregl.Marker | undefined;
  let vehicleElement: HTMLDivElement | undefined;
  let trailPoints: LngLat[] = [];
  let logSegments: LngLat[][] | undefined;
  let endpoints: { start: LngLat; end: LngLat } | undefined;
  let rafId: number | undefined;
  let unsubUpdate: (() => void) | undefined;
  let latestBuffers: Map<string, { timestamps: Float64Array; values: Float64Array }> | undefined;
  let savedAutoCenter: boolean | undefined;
  let manifest: OfflineManifest | null = null;
  let connectivity: ReturnType<typeof watchConnectivity> | undefined;
  let tileFailureCount = 0;
  let regionPicker: ReturnType<typeof attachRegionPicker> | undefined;
  // Offline until the map service answers: a downloaded map shows at once instead of waiting for the probe.
  const [online, setOnline] = createSignal(false);
  const [connectionKnown, setConnectionKnown] = createSignal(false);
  const [offlineMaps, setOfflineMaps] = createSignal<OfflineManifest | null>(null);

  const [, setCoords] = createSignal({
    lat: appState.mapCenterLat,
    lon: appState.mapCenterLon,
    alt: 0,
    hdg: 0,
  });
  const [hasMapData, setHasMapData] = createSignal(false);

  let latestLat = appState.mapCenterLat;
  let latestLon = appState.mapCenterLon;
  let latestAlt = 0;
  let latestHdg = 0;
  let latestLatRaw = appState.mapCenterLat * 1e7;
  let latestLonRaw = appState.mapCenterLon * 1e7;
  let latestAltRaw = 0;
  let latestHdgRaw = 0;
  let hasNewData = false;

  /** What is on screen: satellite needs the internet, so offline it shows the map. */
  const shownLayer = (): MapLayerType => (isChoiceAvailable(appState.mapLayer, online()) ? appState.mapLayer : 'map');

  function trailColor(): string {
    return shownLayer() === 'satellite' ? cssVar('--accent-green', '#00ff88') : cssVar('--accent', '#00d4ff');
  }

  function subscribeToUpdates() {
    unsubUpdate = workerBridge.onUpdate(buffers => {
      latestBuffers = buffers;

      const latBuf = buffers.get('GLOBAL_POSITION_INT.lat');
      const lonBuf = buffers.get('GLOBAL_POSITION_INT.lon');
      const altBuf = buffers.get('GLOBAL_POSITION_INT.alt');
      const hdgBuf = buffers.get('GLOBAL_POSITION_INT.hdg');

      if (latBuf && latBuf.values.length > 0) {
        latestLatRaw = latBuf.values[latBuf.values.length - 1];
        latestLat = latestLatRaw / 1e7;
        setHasMapData(true);
      }
      if (lonBuf && lonBuf.values.length > 0) {
        latestLonRaw = lonBuf.values[lonBuf.values.length - 1];
        latestLon = latestLonRaw / 1e7;
        setHasMapData(true);
      }
      if (altBuf && altBuf.values.length > 0) {
        latestAltRaw = altBuf.values[altBuf.values.length - 1];
        latestAlt = latestAltRaw / 1000;
      }
      if (hdgBuf && hdgBuf.values.length > 0) {
        latestHdgRaw = hdgBuf.values[hdgBuf.values.length - 1];
        latestHdg = latestHdgRaw / 100;
      }
      hasNewData = true;

      // When a log is loaded, the worker sends all buffer data at once.
      // Show the full flight path as soon as the data arrives.
      if (appState.logViewerState.isActive) {
        showFullFlightPath();
      }
    });
  }

  // --- Overlays (GeoJSON sources that survive basemap changes) -------------

  function trailData(): GeoJSON.Feature {
    const coordinates = !appState.mapShowPath ? [] : logSegments ?? (trailPoints.length >= 2 ? [trailPoints] : []);
    return { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates } };
  }

  function endpointData(): GeoJSON.FeatureCollection {
    const features: GeoJSON.Feature[] = endpoints ? [
      { type: 'Feature', properties: { kind: 'start' }, geometry: { type: 'Point', coordinates: endpoints.start } },
      { type: 'Feature', properties: { kind: 'end' }, geometry: { type: 'Point', coordinates: endpoints.end } },
    ] : [];
    return { type: 'FeatureCollection', features };
  }

  function ensureOverlays() {
    if (!map || !map.isStyleLoaded()) return;
    if (!map.getSource('aerovane-trail')) {
      map.addSource('aerovane-trail', { type: 'geojson', data: trailData() });
      map.addLayer({
        id: 'aerovane-trail', type: 'line', source: 'aerovane-trail',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': trailColor(), 'line-width': 2, 'line-opacity': 0.75 },
      });
    }
    if (!map.getSource('aerovane-endpoints')) {
      map.addSource('aerovane-endpoints', { type: 'geojson', data: endpointData() });
      map.addLayer({
        id: 'aerovane-endpoints', type: 'circle', source: 'aerovane-endpoints',
        paint: {
          'circle-radius': 6,
          'circle-opacity': 0.8,
          'circle-stroke-width': 2,
          'circle-color': ['match', ['get', 'kind'], 'start', cssVar('--map-start-fill', '#00ff00'), cssVar('--map-end-fill', '#ff0000')],
          'circle-stroke-color': ['match', ['get', 'kind'], 'start', cssVar('--map-start-color', '#00cc00'), cssVar('--map-end-color', '#cc0000')],
        },
      });
    }
  }

  function refreshTrail() {
    ensureOverlays();
    (map?.getSource('aerovane-trail') as GeoJSONSource | undefined)?.setData(trailData());
  }

  function refreshEndpoints() {
    ensureOverlays();
    (map?.getSource('aerovane-endpoints') as GeoJSONSource | undefined)?.setData(endpointData());
  }

  /** setStyle keeps the trail and endpoints: their sources and layers are copied into the new style. */
  function keepOverlays(previous: StyleSpecification | undefined, next: StyleSpecification): StyleSpecification {
    if (!previous) return next;
    const sources = { ...next.sources };
    for (const id of OVERLAY_SOURCES) if (previous.sources[id]) sources[id] = previous.sources[id];
    const overlays = previous.layers.filter(layer => 'source' in layer && OVERLAY_SOURCES.includes(layer.source as string));
    return { ...next, sources, layers: [...next.layers, ...overlays] };
  }

  /** The new basemap, plus hill shading if enabled, plus our overlays on top. */
  function transformStyle(previous: StyleSpecification | undefined, next: StyleSpecification): StyleSpecification {
    const shaded = appState.mapTerrain ? withTerrain(next, { online: online(), manifest, dark: shownLayer() === 'satellite' }) : next;
    return keepOverlays(previous, shaded);
  }

  function applyStyle() {
    if (!map) return;
    tileFailureCount = 0;
    map.setStyle(styleFor(shownLayer(), { online: online(), manifest }), { transformStyle });
    // With a listener, once() returns the map, not a promise.
    void map.once('style.load', () => {
      ensureOverlays();
      if (map?.getLayer('aerovane-trail')) map.setPaintProperty('aerovane-trail', 'line-color', trailColor());
    });
  }

  /** After a region download or removal: re-read the manifest and redraw. */
  async function reloadOfflineMaps() {
    manifest = await loadOfflineManifest();
    setOfflineMaps(manifest);
    registerMapProtocols(maplibregl, manifest);
    applyStyle();
  }

  function openRegionPicker() {
    if (!map) return;
    regionPicker ??= attachRegionPicker(map, { regions: () => manifest?.regions ?? [], onRegionsChanged: reloadOfflineMaps });
    regionPicker.start();
  }

  // --- Log mode ---------------------------------------------------------------

  function showFullFlightPath() {
    if (!map || !latestBuffers) return;

    const latBuf = latestBuffers.get('GLOBAL_POSITION_INT.lat');
    const lonBuf = latestBuffers.get('GLOBAL_POSITION_INT.lon');
    if (!latBuf || !lonBuf || latBuf.values.length === 0 || lonBuf.values.length === 0) return;

    const pathSegments = sampledPath(latBuf.values, lonBuf.values);
    const fullPath = pathSegments.flat();
    if (fullPath.length === 0) return;

    logSegments = pathSegments;
    trailPoints = fullPath;
    endpoints = { start: fullPath[0], end: fullPath[fullPath.length - 1] };
    setHasMapData(true);
    refreshTrail();
    refreshEndpoints();

    // Fit the map to show the entire path
    const bounds = new maplibregl.LngLatBounds(fullPath[0], fullPath[0]);
    for (const point of fullPath) bounds.extend(point);
    map.fitBounds(bounds, { padding: 30, animate: false, maxZoom: 19 });

    // Save and disable auto-center in log mode
    if (savedAutoCenter === undefined) {
      savedAutoCenter = appState.mapAutoCenter;
    }
    setAppState('mapAutoCenter', false);
  }

  function clearLogFlightPath() {
    endpoints = undefined;
    logSegments = undefined;
    trailPoints = [];
    latestBuffers = undefined;
    setHasMapData(false);
    refreshTrail();
    refreshEndpoints();

    // Restore auto-center preference
    if (savedAutoCenter !== undefined) {
      setAppState('mapAutoCenter', savedAutoCenter);
      savedAutoCenter = undefined;
    }
  }

  function persistViewportCenter(): void {
    if (!map) return;
    const center = map.getCenter();
    if (center.lat !== appState.mapCenterLat) setAppState('mapCenterLat', center.lat);
    if (center.lng !== appState.mapCenterLon) setAppState('mapCenterLon', center.lng);
  }

  onMount(() => {
    if (!containerRef) return;

    // The first style may already be online (aerovane-safe://); regions follow once the manifest loads.
    registerMapProtocols(maplibregl, null);
    map = new maplibregl.Map({
      container: containerRef,
      style: styleFor(shownLayer(), { online: online(), manifest: null }),
      center: [appState.mapCenterLon, appState.mapCenterLat],
      zoom: appState.mapZoom,
      attributionControl: { compact: true },
      fadeDuration: 0,
      // Keep tiles of recently viewed zoom levels, so zooming back and forth does not reload them.
      maxTileCacheZoomLevels: 10,
      refreshExpiredTiles: false,
    });
    void removeRetiredMapCaches();
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    map.on('load', ensureOverlays);

    map.on('zoomend', () => {
      const z = map!.getZoom();
      if (z !== appState.mapZoom) setAppState('mapZoom', z);
      persistViewportCenter();
    });
    map.on('moveend', persistViewportCenter);
    map.on('dragstart', () => setAppState('mapAutoCenter', false));
    map.on('error', event => {
      if (!online()) return;
      const message = String((event as { error?: Error }).error?.message ?? '');
      if (!/tile|image|network|fetch|403|401|style/i.test(message)) return;
      // Several failed tiles: probe the map service now rather than wait 30 s.
      tileFailureCount += 1;
      if (tileFailureCount >= 4) { tileFailureCount = 0; connectivity?.recheck(); }
    });

    vehicleElement = document.createElement('div');
    vehicleElement.style.width = '24px';
    vehicleElement.style.height = '24px';
    vehicleElement.replaceChildren(vehicleSvg());
    marker = new maplibregl.Marker({ element: vehicleElement, rotationAlignment: 'map' })
      .setLngLat([appState.mapCenterLon, appState.mapCenterLat])
      .addTo(map);

    // Offline maps and the connection decide the style; both may change at any time.
    void loadOfflineManifest().then(loaded => {
      manifest = loaded;
      setOfflineMaps(loaded);
      registerMapProtocols(maplibregl, loaded);
      if (loaded && !connectionKnown()) applyStyle();
      connectivity = watchConnectivity(isOnline => {
        setConnectionKnown(true);
        setOnline(isOnline);
        applyStyle();
      });
    });

    if (appState.isReady) {
      subscribeToUpdates();
    }

    function tick() {
      if (hasNewData && map && marker) {
        hasNewData = false;
        const position: LngLat = [latestLon, latestLat];

        // Always update the vehicle marker position
        marker.setLngLat(position);
        marker.setRotation(latestHdg);

        // In log mode, the full flight path is drawn by showFullFlightPath().
        // Only append trail points and auto-center in live mode.
        if (!appState.logViewerState.isActive && validCoordinate(latestLat, latestLon)) {
          trailPoints.push(position);
          if (trailPoints.length > appState.mapTrailLength) {
            trailPoints = trailPoints.slice(-appState.mapTrailLength);
          }
          refreshTrail();

          if (appState.mapAutoCenter) {
            map.jumpTo({ center: position });
          }
        }

        setCoords({ lat: latestLat, lon: latestLon, alt: latestAlt, hdg: latestHdg });
      }
      rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
  });

  // Subscribe once worker is ready (if not already)
  createEffect(() => {
    if (appState.isReady && !unsubUpdate) {
      subscribeToUpdates();
      onCleanup(() => {
        unsubUpdate?.();
        unsubUpdate = undefined;
      });
    }
  });

  // Keep map visuals synchronized with current theme tokens.
  createEffect(() => {
    appState.theme;
    vehicleElement?.replaceChildren(vehicleSvg());
    if (map?.getLayer('aerovane-trail')) map.setPaintProperty('aerovane-trail', 'line-color', trailColor());
  });

  // Switch basemap when the choice changes.
  createEffect(on(() => appState.mapLayer, () => applyStyle(), { defer: true }));

  // Terrain on/off
  createEffect(on(() => appState.mapTerrain, () => applyStyle(), { defer: true }));

  // Toggle trail visibility
  createEffect(on(() => appState.mapShowPath, () => refreshTrail(), { defer: true }));

  // Trim trail when length setting decreases
  createEffect(() => {
    const maxLen = appState.mapTrailLength;
    if (!logSegments && trailPoints.length > maxLen) {
      trailPoints = trailPoints.slice(-maxLen);
      refreshTrail();
    }
  });

  // Show full flight path when a log is loaded, clear when unloaded
  createEffect(() => {
    const isLogActive = appState.logViewerState.isActive;
    if (isLogActive) {
      // Data may already be available from the onUpdate callback
      showFullFlightPath();
    } else {
      clearLogFlightPath();
    }
  });

  onCleanup(() => {
    persistViewportCenter();
    if (rafId !== undefined) cancelAnimationFrame(rafId);
    unsubUpdate?.();
    connectivity?.stop();
    regionPicker?.close();
    map?.remove();
  });

  const offlineNotice = () => {
    const maps = offlineMaps();
    if (!maps) return 'Offline · no map installed (run npm run maps:setup) · flight path and coordinates remain available';
    return maps.regions.length
      ? `Offline map · ${maps.regions.length} downloaded region${maps.regions.length > 1 ? 's' : ''}`
      : 'Offline map · world overview';
  };

  return (
    <div class="relative h-full w-full">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

        <div class="absolute top-3 right-3 z-[1000] flex flex-col items-end gap-2">
          <div class="console-overlay rounded-md px-3 py-2 text-xs font-mono" style={{ 'pointer-events': 'none' }}>
            <div>
              Lat: {formatDisplayValue(
                convertDisplayValue(latestLatRaw, 'degE7', appState.unitProfile, { fieldName: 'lat' }),
                getDisplayUnit('degE7', appState.unitProfile, { fieldName: 'lat' }),
                'map',
                { fieldName: 'lat' },
              )} {getDisplayUnit('degE7', appState.unitProfile, { fieldName: 'lat' })}
            </div>
            <div>
              Lon: {formatDisplayValue(
                convertDisplayValue(latestLonRaw, 'degE7', appState.unitProfile, { fieldName: 'lon' }),
                getDisplayUnit('degE7', appState.unitProfile, { fieldName: 'lon' }),
                'map',
                { fieldName: 'lon' },
              )} {getDisplayUnit('degE7', appState.unitProfile, { fieldName: 'lon' })}
            </div>
            <div>
              Alt: {formatDisplayValue(
                convertDisplayValue(latestAltRaw, 'mm', appState.unitProfile, { fieldName: 'alt' }),
                getDisplayUnit('mm', appState.unitProfile, { fieldName: 'alt' }),
                'map',
                { fieldName: 'alt' },
              )} {getDisplayUnit('mm', appState.unitProfile, { fieldName: 'alt' })}
            </div>
            <div>
              Hdg: {formatDisplayValue(
                convertDisplayValue(latestHdgRaw, 'cdeg', appState.unitProfile, { fieldName: 'hdg' }),
                getDisplayUnit('cdeg', appState.unitProfile, { fieldName: 'hdg' }),
                'map',
                { fieldName: 'hdg' },
              )} {getDisplayUnit('cdeg', appState.unitProfile, { fieldName: 'hdg' })}
            </div>
          </div>

          <div class="console-overlay flex gap-1 rounded-md p-1">
            <button
              class="console-button rounded p-1.5 interactive-hover"
              style={{
                color: shownLayer() !== 'map' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              onClick={() => {
                // Cycle through the choices available now (satellite only online).
                const available = LAYER_ORDER.filter(layer => isChoiceAvailable(layer, online()));
                const idx = available.indexOf(shownLayer());
                setAppState('mapLayer', available[(idx + 1) % available.length]);
              }}
              title={`Map: ${LAYER_LABELS[shownLayer()]}${online() ? '' : ' (offline; satellite needs the internet)'}`}
              data-testid="map-layer-button"
            >
              <LayerIcon />
            </button>
            <button
              class="console-button rounded p-1.5 interactive-hover"
              style={{
                color: appState.mapShowPath ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              onClick={() => setAppState('mapShowPath', !appState.mapShowPath)}
              title={appState.mapShowPath ? 'Hide flight path' : 'Show flight path'}
            >
              <PathIcon />
            </button>
            <button
              class="console-button rounded p-1.5 interactive-hover"
              style={{
                color: appState.mapAutoCenter ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              onClick={() => {
                const newState = !appState.mapAutoCenter;
                setAppState('mapAutoCenter', newState);
                if (newState && map) {
                  map.easeTo({ center: [latestLon, latestLat] });
                }
              }}
              title={appState.mapAutoCenter ? 'Auto-center: ON' : 'Auto-center: OFF'}
            >
              <CrosshairIcon />
            </button>
            <button
              class="console-button rounded p-1.5 interactive-hover"
              style={{ color: appState.mapTerrain ? 'var(--accent)' : 'var(--text-secondary)' }}
              onClick={() => setAppState('mapTerrain', !appState.mapTerrain)}
              title={appState.mapTerrain ? 'Terrain: ON (hill shading)' : 'Terrain: OFF'}
              data-testid="map-terrain-button"
            >
              <TerrainIcon />
            </button>
            <button
              class="console-button rounded p-1.5 interactive-hover"
              style={{ color: 'var(--text-secondary)' }}
              onClick={openRegionPicker}
              title="Download an area for offline use"
              data-testid="map-download-area"
            >
              <DownloadIcon />
            </button>
          </div>
        </div>

        <Show when={!hasMapData()}>
          <div class="console-overlay pointer-events-none absolute left-14 top-3 z-[1000] max-w-sm rounded-md px-3 py-2 text-sm">
            <div class="font-medium">
              {appState.logViewerState.isActive ? 'No log path yet' : 'No live position yet'}
            </div>
            <div class="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {appState.logViewerState.isActive
                ? 'Path appears when the log contains position data.'
                : 'Connect telemetry to update the map.'}
            </div>
          </div>
        </Show>
        <Show when={connectionKnown() && !online()}>
          <div class="console-overlay pointer-events-none absolute left-3 bottom-10 z-[1000] rounded-md px-3 py-2 text-xs" data-testid="map-offline-notice">
            {offlineNotice()}
          </div>
        </Show>
    </div>
  );
}

function CrosshairIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="12" cy="12" r="8" />
      <line x1="12" y1="2" x2="12" y2="6" />
      <line x1="12" y1="18" x2="12" y2="22" />
      <line x1="2" y1="12" x2="6" y2="12" />
      <line x1="18" y1="12" x2="22" y2="12" />
    </svg>
  );
}

function TerrainIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 20l6-10 4 6 3-4 5 8z" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3v12" />
      <polyline points="7 10 12 15 17 10" />
      <path d="M5 21h14" />
    </svg>
  );
}

function PathIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 17l4-4 4 4 4-8 6 6" />
    </svg>
  );
}

function LayerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  );
}
