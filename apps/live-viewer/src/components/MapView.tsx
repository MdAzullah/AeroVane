import { onMount, onCleanup, createSignal, createEffect, Show, on } from 'solid-js';
import maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  isChoiceAvailable, loadOfflineManifest, localZoomLimit, registerMapProtocols, removeRetiredMapCaches, styleFor, watchConnectivity, withTerrain,
  MAP_TYPES, missingDetailNote, prefersSeenMap, rememberArea, rememberView, reportSmartMapUsage, speedUpZoom, syncSmartOffline,
  type OfflineManifest,
} from '../../../shared/maps/aerovane-map';
import { attachRegionPicker } from '../../../shared/maps/region-picker';
import { convertDisplayValue, formatDisplayValue, getDisplayUnit, useWorkerBridge } from '../services';
import type { MapLayerType } from '../services';
import { appState, setAppState } from '../store';

/** One map setup for both viewers (apps/shared/maps): keyless online, local PMTiles offline. */
const LAYER_ORDER = Object.keys(MAP_TYPES) as MapLayerType[];
/** Sources this component owns; they are carried over whenever the basemap style changes. */
const OVERLAY_SOURCES = ['aerovane-trail', 'aerovane-endpoints'];
const MAX_LOG_PATH_POINTS = 5000;
const MAX_SEGMENT_JUMP_M = 5000;

const READOUTS = [
  { label: 'Lat', field: 'lat', unit: 'degE7' },
  { label: 'Lon', field: 'lon', unit: 'degE7' },
  { label: 'Alt', field: 'alt', unit: 'mm' },
  { label: 'Hdg', field: 'hdg', unit: 'cdeg' },
] as const;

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
  /** Where the live flight started: the autopilot's home position, or else the first position received. */
  let launch: LngLat | undefined;
  let rafId: number | undefined;
  let unsubUpdate: (() => void) | undefined;
  let latestBuffers: Map<string, { timestamps: Float64Array; values: Float64Array }> | undefined;
  let savedAutoCenter: boolean | undefined;
  let manifest: OfflineManifest | null = null;
  let connectivity: ReturnType<typeof watchConnectivity> | undefined;
  let tileFailureCount = 0;
  let usageReported = false;
  let smartTick: ReturnType<typeof setInterval> | undefined;
  let regionPicker: ReturnType<typeof attachRegionPicker> | undefined;
  // Trust the network at first so the detailed map shows at once; the probe corrects it.
  const [online, setOnline] = createSignal(navigator.onLine);
  /** Offline, but this view was opened before: its saved detailed map stays on screen. */
  const [seenOffline, setSeenOffline] = createSignal(false);
  const [view, setView] = createSignal({ lng: appState.mapCenterLon, lat: appState.mapCenterLat, zoom: appState.mapZoom });
  const showsOnlineMap = () => online() || seenOffline();
  const [connectionKnown, setConnectionKnown] = createSignal(false);
  const [offlineMaps, setOfflineMaps] = createSignal<OfflineManifest | null>(null);

  const [hasMapData, setHasMapData] = createSignal(false);
  /** Keeps the launch point and the vehicle on screen until the user moves the map. */
  const [fitFlight, setFitFlight] = createSignal(false);

  let latestLat = appState.mapCenterLat;
  let latestLon = appState.mapCenterLon;
  let latestHdg = 0;
  /** Latest values in raw MAVLink units, as shown in the readout. */
  const latestRaw = { lat: latestLat * 1e7, lon: latestLon * 1e7, alt: 0, hdg: 0 };
  const [coords, setCoords] = createSignal({ ...latestRaw });
  let hasNewData = false;

  /** What is on screen: Satellite needs local imagery or the internet. */
  const shownLayer = (): MapLayerType => (isChoiceAvailable(appState.mapLayer, showsOnlineMap(), offlineMaps()) ? appState.mapLayer : 'map');

  function trailColor(): string {
    return shownLayer() === 'satellite' ? cssVar('--accent-green', '#00ff88') : cssVar('--accent', '#00d4ff');
  }

  /** Newest home position, or else the first valid position of this connection. */
  function updateLaunch(buffers: NonNullable<typeof latestBuffers>) {
    const homeLat = (buffers.get('HOME_POSITION.latitude')?.values.at(-1) ?? NaN) / 1e7;
    const homeLon = (buffers.get('HOME_POSITION.longitude')?.values.at(-1) ?? NaN) / 1e7;
    let next = launch;
    if (validCoordinate(homeLat, homeLon)) {
      next = [homeLon, homeLat];
    } else if (!launch) {
      const lats = buffers.get('GLOBAL_POSITION_INT.lat')?.values ?? new Float64Array();
      const lons = buffers.get('GLOBAL_POSITION_INT.lon')?.values ?? new Float64Array();
      const first = lats.findIndex((lat, index) => validCoordinate(lat / 1e7, lons[index] / 1e7));
      if (first >= 0) next = [lons[first] / 1e7, lats[first] / 1e7];
    }
    if (next?.[0] === launch?.[0] && next?.[1] === launch?.[1]) return;
    launch = next;
    refreshEndpoints();
  }

  function subscribeToUpdates() {
    unsubUpdate = workerBridge.onUpdate(buffers => {
      latestBuffers = buffers;

      for (const { field } of READOUTS) {
        latestRaw[field] = buffers.get(`GLOBAL_POSITION_INT.${field}`)?.values.at(-1) ?? latestRaw[field];
      }
      latestLat = latestRaw.lat / 1e7;
      latestLon = latestRaw.lon / 1e7;
      latestHdg = latestRaw.hdg / 100;
      const hasLat = Boolean(buffers.get('GLOBAL_POSITION_INT.lat')?.values.length);
      if (hasLat || buffers.get('GLOBAL_POSITION_INT.lon')?.values.length) setHasMapData(true);
      if (hasLat && !usageReported && validCoordinate(latestLat, latestLon)) {
        usageReported = true;
        const area: [number, number, number, number] = [latestLon - 0.01, latestLat - 0.01, latestLon + 0.01, latestLat + 0.01];
        reportSmartMapUsage(area);
        rememberFlightArea(area);
      }
      hasNewData = true;

      // When a log is loaded, the worker sends all buffer data at once.
      // Show the full flight path as soon as the data arrives.
      if (appState.logViewerState.isActive) {
        showFullFlightPath();
      } else {
        updateLaunch(buffers);
      }
    });
  }

  // --- Overlays (GeoJSON sources that survive basemap changes) -------------

  function trailData(): GeoJSON.Feature {
    const coordinates = !appState.mapShowPath ? [] : logSegments ?? (trailPoints.length >= 2 ? [trailPoints] : []);
    return { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates } };
  }

  function endpointData(): GeoJSON.FeatureCollection {
    const { start, end } = endpoints ?? { start: launch, end: undefined };
    const point = (kind: string, coordinates?: LngLat): GeoJSON.Feature[] =>
      coordinates ? [{ type: 'Feature', properties: { kind }, geometry: { type: 'Point', coordinates } }] : [];
    return { type: 'FeatureCollection', features: [...point('start', start), ...point('end', end)] };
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

  /** The terrain style always has hill shading; it remains an optional detail layer on the other styles. */
  function transformStyle(previous: StyleSpecification | undefined, next: StyleSpecification): StyleSpecification {
    const shaded = (shownLayer() === 'terrain' || appState.mapTerrain)
      ? withTerrain(next, { online: showsOnlineMap(), manifest, dark: shownLayer() === 'satellite' })
      : next;
    return keepOverlays(previous, shaded);
  }

  function applyStyle() {
    if (!map) return;
    tileFailureCount = 0;
    map.setStyle(styleFor(shownLayer(), { online: showsOnlineMap(), manifest }), { transformStyle });
    // With a listener, once() returns the map, not a promise.
    void map.once('style.load', () => {
      ensureOverlays();
      if (map?.getLayer('aerovane-trail')) map.setPaintProperty('aerovane-trail', 'line-color', trailColor());
    });
  }

  /** Offline, decides between the saved detailed map and the local maps for the current view; true when that changed. */
  async function checkSeenMap(): Promise<boolean> {
    if (!map || online()) return false;
    const { lng, lat } = map.getCenter();
    const next = await prefersSeenMap({ lng, lat, zoom: map.getZoom() }, appState.mapLayer, manifest).catch(() => false);
    if (online() || next === seenOffline()) return false;
    setSeenOffline(next);
    return true;
  }

  function rememberFlightArea(area: [number, number, number, number]) {
    // The vehicle may be somewhere the user is not looking: only with the consent given in Settings.
    if (online() && appState.smartOfflineConsent) void rememberArea(area, manifest);
  }

  /** After a region download or removal: re-read the manifest and redraw. */
  async function reloadOfflineMaps() {
    manifest = await loadOfflineManifest(location.origin, false);
    setOfflineMaps(manifest);
    registerMapProtocols(maplibregl, manifest);
    applyStyle();
  }

  function openRegionPicker() {
    if (!map) return;
    regionPicker ??= attachRegionPicker(map, { regions: () => manifest?.regions ?? [], onRegionsChanged: reloadOfflineMaps });
    regionPicker.start();
  }

  // --- Fit ---------------------------------------------------------------------

  function boundsOf(points: LngLat[]): maplibregl.LngLatBounds {
    return points.reduce((bounds, point) => bounds.extend(point), new maplibregl.LngLatBounds());
  }

  /** Fits the launch point and the vehicle. With `force` false, moves only when one left the view or the view is far too wide. */
  function showLaunchAndVehicle(force: boolean) {
    if (!map || !launch || !validCoordinate(latestLat, latestLon)) return;
    const points: LngLat[] = [launch, [latestLon, latestLat]];
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const side = Math.min(60, width / 5);
    // Extra room at the top for the readout and toolbar.
    const padding = { top: Math.min(140, height / 4), bottom: Math.min(60, height / 5), left: side, right: side };
    const camera = map.cameraForBounds(boundsOf(points), { padding, maxZoom: 18 });
    if (!camera) return;
    const allVisible = points.every(point => {
      const { x, y } = map!.project(point);
      return x > 20 && x < width - 20 && y > 20 && y < height - 20;
    });
    if (force || !allVisible || (camera.zoom ?? 0) - map.getZoom() > 1) map.easeTo({ ...camera, duration: 500 });
  }

  function toggleFit() {
    if (appState.logViewerState.isActive) {
      if (trailPoints.length) map?.fitBounds(boundsOf(trailPoints), { padding: 30, maxZoom: 19, duration: 500 });
      return;
    }
    setFitFlight(!fitFlight());
    if (!fitFlight()) return;
    setAppState('mapAutoCenter', false); // would pull the view back to the vehicle
    showLaunchAndVehicle(true);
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
    const lons = fullPath.map(point => point[0]);
    const lats = fullPath.map(point => point[1]);
    const area: [number, number, number, number] = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
    reportSmartMapUsage(area, true);
    rememberFlightArea(area);
    setHasMapData(true);
    refreshTrail();
    refreshEndpoints();

    // Fit the map to show the entire path
    setFitFlight(false);
    map.fitBounds(boundsOf(fullPath), { padding: 30, animate: false, maxZoom: 19 });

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
      style: styleFor(shownLayer(), { online: showsOnlineMap(), manifest: null }),
      center: [appState.mapCenterLon, appState.mapCenterLat],
      zoom: appState.mapZoom,
      attributionControl: { compact: true },
      fadeDuration: 0,
      // Keep tiles of recently viewed zoom levels, so zooming back and forth does not reload them.
      maxTileCacheZoomLevels: 10,
      refreshExpiredTiles: false,
    });
    speedUpZoom(map);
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
    map.on('moveend', () => { setView({ ...map!.getCenter(), zoom: map!.getZoom() }); void checkSeenMap().then(changed => { if (changed) applyStyle(); }); });
    map.on('dragstart', () => { setAppState('mapAutoCenter', false); setFitFlight(false); });
    // Only zooming by hand carries an original event; the fit's own zooming does not.
    map.on('zoomstart', event => { if (event.originalEvent) setFitFlight(false); });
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
    void loadOfflineManifest().then(async loaded => {
      manifest = loaded;
      setOfflineMaps(loaded);
      registerMapProtocols(maplibregl, loaded);
      if (online()) return;
      await checkSeenMap();
      if (loaded && !seenOffline()) {
        const center = map?.getCenter();
        const limit = localZoomLimit(loaded, center?.lng ?? appState.mapCenterLon, center?.lat ?? appState.mapCenterLat);
        if (map && map.getZoom() > limit) map.setZoom(limit);
      }
      applyStyle();
    });
    connectivity = watchConnectivity(isOnline => void (async () => {
      const wasShown = showsOnlineMap();
      setOnline(isOnline);
      if (isOnline) setSeenOffline(false);
      else await checkSeenMap();
      setConnectionKnown(true);
      // Going offline where the map was seen before changes nothing on screen.
      if (wasShown !== showsOnlineMap()) applyStyle();
    })());

    const syncSmart = () => syncSmartOffline({
      consent: appState.smartOfflineConsent,
      enabled: appState.smartOfflineDownloads,
      updates: appState.smartOfflineUpdates,
      wifiOnly: appState.smartOfflineWifiOnly,
      styles: { map: appState.smartOfflineMap, satellite: appState.smartOfflineSatellite, terrain: appState.smartOfflineTerrain },
      storageLimitBytes: appState.smartOfflineStorageGb * 1_000_000_000,
      maxConcurrent: appState.smartOfflineMaxConcurrent,
      cleanup: appState.smartOfflineCleanup,
    });
    syncSmart();
    smartTick = setInterval(() => {
      if (appState.smartOfflineDownloads && navigator.onLine) syncSmart();
    }, 60_000);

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
          } else if (fitFlight() && !map.isMoving()) {
            showLaunchAndVehicle(false);
          }
        }

        setCoords({ ...latestRaw });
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
  createEffect(on(() => appState.mapLayer, () => { applyStyle(); void checkSeenMap().then(changed => { if (changed) applyStyle(); }); }, { defer: true }));

  // Terrain on/off
  createEffect(on(() => appState.mapTerrain, () => applyStyle(), { defer: true }));

  // While online, save the surroundings of what is on screen for use offline.
  createEffect(() => { if (connectionKnown() && online()) rememberView(view(), manifest); });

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

  // A new connection may be another vehicle or field.
  createEffect(on(() => appState.connectionStatus, status => {
    if (status !== 'disconnected' || !launch) return;
    launch = undefined;
    setFitFlight(false);
    refreshEndpoints();
  }, { defer: true }));

  // Show full flight path when a log is loaded, clear when unloaded. Only this flag is
  // tracked: reading mapShowPath here too would clear the trail whenever it is toggled.
  createEffect(on(() => appState.logViewerState.isActive, isLogActive => {
    // Data may already be available from the onUpdate callback
    if (isLogActive) showFullFlightPath();
    else clearLogFlightPath();
  }));

  onCleanup(() => {
    persistViewportCenter();
    if (rafId !== undefined) cancelAnimationFrame(rafId);
    unsubUpdate?.();
    connectivity?.stop();
    if (smartTick) clearInterval(smartTick);
    regionPicker?.close();
    map?.remove();
  });

  const offlineNotice = () => {
    if (seenOffline()) return `Offline · saved map of areas you opened before${shownLayer() === 'satellite' ? ' · streets shown where no photo is saved' : ''}`;
    const maps = offlineMaps();
    if (!maps) return 'Offline · no map installed (run npm run maps:setup) · flight path and coordinates remain available';
    if (shownLayer() === 'terrain' && !maps.worldTerrain && !maps.regions.some(region => region.terrainFile)) {
      return 'Offline terrain data is unavailable for this map package · showing the base map';
    }
    const missing = missingDetailNote(view(), shownLayer(), maps);
    if (missing) return missing;
    return maps.regions.length
      ? `Offline map · ${maps.regions.length} downloaded region${maps.regions.length > 1 ? 's' : ''}`
      : 'Offline map · world overview';
  };

  return (
    <div class="relative h-full w-full">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

        <div class="absolute top-3 right-3 z-[1000] flex flex-col items-end gap-2">
          <div class="console-overlay rounded-md px-3 py-2 text-xs font-mono" style={{ 'pointer-events': 'none' }}>
            {READOUTS.map(({ label, field, unit }) => {
              const displayUnit = () => getDisplayUnit(unit, appState.unitProfile, { fieldName: field });
              return (
                <div>
                  {label}: {formatDisplayValue(
                    convertDisplayValue(coords()[field], unit, appState.unitProfile, { fieldName: field }),
                    displayUnit(), 'map', { fieldName: field },
                  )} {displayUnit()}
                </div>
              );
            })}
          </div>

          <div class="console-overlay flex gap-1 rounded-md p-1">
            <button
              class="console-button rounded p-1.5 interactive-hover"
              style={{
                color: shownLayer() !== 'map' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              onClick={() => {
                // Cycle through the styles which have local data or an online source.
                const available = LAYER_ORDER.filter(layer => isChoiceAvailable(layer, online(), offlineMaps()));
                const idx = available.indexOf(shownLayer());
                setAppState('mapLayer', available[(idx + 1) % available.length]);
              }}
              title={`Map style: ${MAP_TYPES[shownLayer()]}${online() || isChoiceAvailable('satellite', false, offlineMaps()) ? '' : ' (offline; satellite atlas unavailable)'}`}
              data-testid="map-layer-button"
            >
              <LayerIcon />
            </button>
            <select
              class="console-map-layer-select rounded px-1.5 py-1 text-xs"
              aria-label="Map style"
              value={shownLayer()}
              onChange={event => {
                const layer = event.currentTarget.value as MapLayerType;
                if (isChoiceAvailable(layer, online(), offlineMaps())) setAppState('mapLayer', layer);
              }}
              title="Choose map style"
            >
              {LAYER_ORDER.map(layer => (
                <option value={layer} disabled={!isChoiceAvailable(layer, online(), offlineMaps())}>
                  {MAP_TYPES[layer]}{!isChoiceAvailable(layer, online(), offlineMaps()) ? ' (unavailable)' : ''}
                </option>
              ))}
            </select>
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
                  setFitFlight(false);
                  map.easeTo({ center: [latestLon, latestLat] });
                }
              }}
              title={appState.mapAutoCenter ? 'Auto-center: ON' : 'Auto-center: OFF'}
            >
              <CrosshairIcon />
            </button>
            <button
              class="console-button rounded p-1.5 interactive-hover disabled:opacity-40"
              style={{ color: fitFlight() ? 'var(--accent)' : 'var(--text-secondary)' }}
              onClick={toggleFit}
              disabled={!hasMapData()}
              aria-pressed={fitFlight()}
              title={appState.logViewerState.isActive ? 'Fit flight path' : `Fit launch point and drone: ${fitFlight() ? 'ON' : 'OFF'}`}
              data-testid="map-fit-button"
            >
              <FitIcon />
            </button>
            <button
              class="console-button rounded p-1.5 interactive-hover"
              style={{ color: appState.mapTerrain ? 'var(--accent)' : 'var(--text-secondary)' }}
              onClick={() => setAppState('mapTerrain', !appState.mapTerrain)}
              title={appState.mapTerrain ? 'Elevation shading: ON' : 'Elevation shading: OFF'}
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
          <div class="console-overlay pointer-events-none absolute left-14 top-3 max-[700px]:top-40 max-[700px]:right-3 z-[1000] max-w-sm rounded-md px-3 py-2 text-sm">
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

function FitIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
      <path d="M8 16l8-8" />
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
