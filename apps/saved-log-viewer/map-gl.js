/* WebGL flight map. A custom MapLibre style URL can be supplied as window.AEROVANE_MAP_STYLE_URL. */
let flightMap = null; // The MapLibre map (also used by main.js to resize it).
let currentGpsData = null;
let aiFaultMarkers = [];
let flightBounds = null;
let droneCursorMarker = null;
let endpointMarkers = [];
let selectedMapLayer = 'map';
let tileFailureCount = 0;
// Trust the network at first so the detailed map shows at once; the probe corrects it.
let mapOnline = typeof navigator !== 'undefined' && navigator.onLine;
let connectionKnown = false;
/** Offline, but this view was opened before: its saved detailed map stays on screen. */
let seenMapOffline = false;
let offlineManifest = null;
let connectivity = null;
let terrainEnabled = false;
let routeColourMode = 'altitude';
/** Flight overlays carried over when the basemap style changes (they are not part of it). */
const OVERLAY_SOURCES = ['flight-route'];
const MAP_CHOICES = ['map', 'satellite', 'terrain'];

function shows_online_map() { return mapOnline || seenMapOffline; }

/** Offline, decides between the saved detailed map and the local maps for the current view. */
async function check_seen_map() {
    const view = flightMap && { lng: flightMap.getCenter().lng, lat: flightMap.getCenter().lat, zoom: flightMap.getZoom() };
    const next = !mapOnline && Boolean(view) && await window.AeroVaneMap.prefersSeenMap(view, selectedMapLayer, offlineManifest).catch(() => false);
    if (mapOnline || next === seenMapOffline) return false;
    seenMapOffline = next;
    return true;
}

/** What is actually shown: Satellite needs local imagery or the internet. */
function effective_map_layer() {
    return window.AeroVaneMap?.isChoiceAvailable(selectedMapLayer, shows_online_map(), offlineManifest) === false ? 'map' : selectedMapLayer;
}

/** The basemap for the current choice and connection, from the shared map module. */
function map_style() {
    if (window.AEROVANE_MAP_STYLE_URL) return window.AEROVANE_MAP_STYLE_URL;
    return window.AeroVaneMap.styleFor(selectedMapLayer, { online: shows_online_map(), manifest: offlineManifest });
}

/** Terrain always adds hill shading; it remains optional on the other styles. */
function keep_flight_overlays(previous, next) {
    if (terrainEnabled || effective_map_layer() === 'terrain') next = window.AeroVaneMap.withTerrain(next, { online: shows_online_map(), manifest: offlineManifest, dark: effective_map_layer() === 'satellite' });
    if (!previous) return next;
    const sources = { ...next.sources };
    OVERLAY_SOURCES.forEach(id => { if (previous.sources?.[id]) sources[id] = previous.sources[id]; });
    const overlays = (previous.layers || []).filter(layer => OVERLAY_SOURCES.includes(layer.source));
    return { ...next, sources, layers: [...next.layers, ...overlays] };
}

function apply_map_style() {
    update_map_menu();
    set_map_offline_status(connectionKnown && !mapOnline);
    if (!flightMap) return;
    tileFailureCount = 0;
    flightMap.setStyle(map_style(), { transformStyle: keep_flight_overlays });
    flightMap.once('style.load', update_route_contrast);
}

/** The saved choice; older Road/Dark names migrate to Map. */
function preferred_map_layer() {
    try {
        const saved = localStorage.getItem('aerovane-map-layer') || localStorage.getItem('skyforge-map-layer');
        return MAP_CHOICES.includes(saved) ? saved : 'map';
    } catch (_) { return 'map'; /* Storage can be disabled in privacy mode. */ }
}

/** Satellite stays enabled offline when this installed region has local imagery. */
function update_map_menu() {
    const selector = document.getElementById('map-layer-select');
    if (!selector) return;
    // The menu shows what is on screen; the saved preference returns when online again.
    selector.value = effective_map_layer();
    const satellite = selector.querySelector('option[value="satellite"]');
    if (satellite) {
        const available = window.AeroVaneMap?.isChoiceAvailable('satellite', shows_online_map(), offlineManifest) ?? mapOnline;
        satellite.disabled = !available;
        satellite.textContent = available ? 'Satellite' : 'Satellite (not installed)';
    }
}

function set_map_offline_status(offline) {
    const map = document.getElementById('map');
    if (!map) return;
    map.classList.toggle('offline-map', offline && !offlineManifest && !seenMapOffline);
    let notice = document.getElementById('offline-map-notice');
    if (!offline) { notice?.remove(); return; }
    if (!notice) { notice = document.createElement('div'); notice.id = 'offline-map-notice'; notice.className = 'offline-map-notice'; map.appendChild(notice); }
    const view = flightMap && { lng: flightMap.getCenter().lng, lat: flightMap.getCenter().lat, zoom: flightMap.getZoom() };
    const missing = !seenMapOffline && view && window.AeroVaneMap?.missingDetailNote?.(view, effective_map_layer(), offlineManifest);
    notice.textContent = missing ? missing : seenMapOffline
        ? `Offline · saved map of areas you opened before${effective_map_layer() === 'satellite' ? ' · streets shown where no photo is saved' : ''}`
        : offlineManifest
        ? effective_map_layer() === 'satellite' && !offlineManifest.worldSatellite && !offlineManifest.regions?.some(region => region.satellite)
            ? 'Offline satellite imagery is unavailable for this map package · showing the base map'
            : effective_map_layer() === 'terrain' && !offlineManifest.worldTerrain && !offlineManifest.regions?.some(region => region.terrainFile)
            ? 'Offline terrain data is unavailable for this map package · showing the base map'
            : `Offline map${offlineManifest.regions?.length ? ` · ${offlineManifest.regions.length} downloaded region${offlineManifest.regions.length > 1 ? 's' : ''}` : ' · world overview'}`
        : 'Offline · no map installed (run npm run maps:setup) · flight path and coordinates remain available';
}

function toggle_map_terrain(enabled) {
    terrainEnabled = Boolean(enabled);
    try { localStorage.setItem('aerovane-map-terrain', terrainEnabled ? '1' : '0'); } catch (_) { /* Optional preference only. */ }
    apply_map_style();
}

function change_map_layer(layer, button) {
    if (!MAP_CHOICES.includes(layer) || selectedMapLayer === layer) return;
    selectedMapLayer = layer;
    if (!mapOnline) void check_seen_map().then(changed => { if (changed) apply_map_style(); });
    try { localStorage.setItem('aerovane-map-layer', layer); } catch (_) { /* Optional preference only. */ }
    apply_map_style();
    if (button) button.blur();
}

/** Re-reads maps/manifest.json (after a region download or removal) and redraws. */
async function reload_offline_maps() {
    const api = window.AeroVaneMap;
    offlineManifest = await api.loadOfflineManifest(location.origin, false);
    api.registerMapProtocols(offlineManifest);
    apply_map_style();
}

let regionPicker = null;
/** "Download area": drag a box on the map to save it for offline use (via the local server). */
function open_region_picker(button) {
    const api = window.AeroVaneMap;
    if (!flightMap || !api?.attachRegionPicker) { set_map_path_notice('Open a log with GPS first, then download its area.'); return; }
    regionPicker ??= api.attachRegionPicker(flightMap, { regions: () => offlineManifest?.regions ?? [], onRegionsChanged: reload_offline_maps });
    regionPicker.start();
    button?.blur();
}

/** Loads the offline map manifest and follows the connection; the style switches by itself. */
async function start_map_services() {
    const api = window.AeroVaneMap;
    if (!api) return;
    void api.removeRetiredMapCaches?.();
    connectivity = api.watchConnectivity(async online => {
        const wasShown = shows_online_map();
        connectionKnown = true;
        mapOnline = online;
        if (online) seenMapOffline = false;
        else await check_seen_map();
        // Going offline where the map was seen before changes nothing on screen.
        if (wasShown !== shows_online_map()) apply_map_style();
        else { update_map_menu(); set_map_offline_status(!mapOnline); }
    });
    offlineManifest = await api.loadOfflineManifest();
    api.registerMapProtocols(offlineManifest);
    if (!mapOnline) { await check_seen_map(); apply_map_style(); }
}

function coord2dist(a, b) {
    const radius = 6378388;
    const dLat = (a.lat - b.lat) * Math.PI / 180;
    const dLon = (a.lon - b.lon) * Math.PI / 180;
    const lat1 = a.lat * Math.PI / 180;
    const lat2 = b.lat * Math.PI / 180;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return radius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatDuration(ms) {
    if (!ms || !Number.isFinite(ms) || ms <= 0) return '0s';
    const seconds = Math.floor(ms / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return hours ? `${hours}h ${minutes}m ${remainder}s` : minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
}

function init_or_get_map(centerLat, centerLon, zoom = 15) {
    if (flightMap) { flightMap.jumpTo({ center: [centerLon, centerLat], zoom }); return flightMap; }
    const api = window.AeroVaneMap;
    if (!api) throw new Error('MapLibre runtime did not load.');
    api.registerMapProtocols(offlineManifest ?? null); // the first style may already be online (aerovane-safe://)
    const localZoom = api.localZoomLimit?.(offlineManifest, centerLon, centerLat) ?? zoom;
    const initialZoom = mapOnline ? zoom : Math.min(zoom, localZoom);
    flightMap = new api.maplibregl.Map({ container: 'map', style: map_style(), center: [centerLon, centerLat], zoom: initialZoom,
        attributionControl: true, cooperativeGestures: false, fadeDuration: 0,
        // Keep tiles of recently viewed zoom levels, so zooming back and forth does not reload them.
        maxTileCacheZoomLevels: 10, refreshExpiredTiles: false });
    api.speedUpZoom(flightMap);
    // Laptop trackpads and mouse wheels should zoom immediately while the
    // pointer is over the map; Ctrl/Cmd must not be required.
    flightMap.scrollZoom.enable();
    // The constructor cannot transform a style; re-apply so hill shading shows from the start.
    if (terrainEnabled || effective_map_layer() === 'terrain') flightMap.once('style.load', apply_map_style);
    flightMap.addControl(new api.maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    flightMap.addControl(new api.maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    flightMap.on('error', event => {
        if (!mapOnline) return;
        const message = String(event?.error?.message || '');
        if (!/tile|image|network|fetch|403|401|style/i.test(message)) return;
        // Several failed tiles: probe the map service now rather than wait 30 s.
        tileFailureCount += 1;
        if (tileFailureCount >= 4) { tileFailureCount = 0; connectivity?.recheck(); }
    });
    flightMap.on('moveend', async () => {
        if (mapOnline) {
            if (!window.AEROVANE_MAP_STYLE_URL) window.AeroVaneMap.rememberView({ ...flightMap.getCenter(), zoom: flightMap.getZoom() }, offlineManifest);
            return;
        }
        if (await check_seen_map()) apply_map_style();
        else set_map_offline_status(connectionKnown && !mapOnline);
    });
    flightMap.on('data', event => { if (event.dataType === 'source' && event.isSourceLoaded) tileFailureCount = 0; });
    return flightMap;
}

function route_feature(gpsds) {
    const features = [];
    for (const indices of gpsds.segmentIndices || [gpsds.lat.map((_, index) => index)]) for (let i = 1; i < indices.length; i++) {
        const a = indices[i - 1], b = indices[i];
        features.push({ type: 'Feature', properties: { color: route_colour(gpsds, a, b) }, geometry: { type: 'LineString', coordinates: [[gpsds.lon[a], gpsds.lat[a]], [gpsds.lon[b], gpsds.lat[b]]] } });
    }
    return { type: 'FeatureCollection', features };
}

const SPEED_COLOURS = ['#164e9b', '#06b6d4', '#22c55e', '#f59e0b', '#ef4444'];
const ALTITUDE_COLOURS = ['#123b8c', '#06b6d4', '#22c55e', '#f59e0b', '#ef4444'];
const heading_colour = heading => `hsl(${heading}, 78%, 48%)`;

function interpolate(value, low, high, colors) {
    const t = Math.max(0, Math.min(1, (value - low) / Math.max(high - low, .001)));
    return colors[Math.min(colors.length - 1, Math.floor(t * colors.length))];
}
function numeric_range(values) {
    let low = Infinity, high = -Infinity;
    values.forEach(value => { value = Number(value); if (Number.isFinite(value)) { low = Math.min(low, value); high = Math.max(high, value); } });
    return Number.isFinite(low) ? [low, high] : null;
}
function route_colour(gps, a, b) {
    const alt = Number(gps.alt?.[b]); const speed = Number(gps.vel?.[b]);
    const dt = Math.max(.05, (Number(gps.time?.[b]) - Number(gps.time?.[a])) || 1);
    const vertical = (alt - Number(gps.alt?.[a])) / dt;
    if (routeColourMode === 'speed') return interpolate(speed, 0, Math.max(1, gps.colourRange?.speed?.[1] || 1), SPEED_COLOURS);
    if (routeColourMode === 'direction') { const heading = (Math.atan2(gps.lon[b] - gps.lon[a], gps.lat[b] - gps.lat[a]) * 180 / Math.PI + 360) % 360; return heading_colour(heading); }
    if (routeColourMode === 'vertical-speed') return vertical > .4 ? '#06b6d4' : vertical < -.4 ? '#a855f7' : '#22c55e';
    if (routeColourMode === 'phase') return vertical > .4 ? '#06b6d4' : vertical < -.4 ? '#a855f7' : speed < 1.5 ? '#f59e0b' : '#22c55e';
    const range = gps.colourRange?.altitude;
    return range ? interpolate(alt, range[0], range[1], ALTITUDE_COLOURS) : '#06b6d4';
}
function change_route_colour(mode, control) { if (!['altitude', 'speed', 'direction', 'phase', 'vertical-speed'].includes(mode)) return; routeColourMode = mode; try { localStorage.setItem('aerovane-route-colour', mode); } catch (_) {} if (currentGpsData) draw_flight_map(currentGpsData); control?.blur(); }

/** What each colour of the path means. `ticks` are the values where one colour ends and the next starts. */
function route_legend(mode, gps) {
    const bands = (title, colors, [low, high], unit) => {
        const step = (high - low) / colors.length;
        const ticks = [low, ...colors.map((_, index) => low + (index + 1) * step)].map(value => value.toFixed(step < 2 ? 1 : 0).replace(/\.0$/, ''));
        return { title: `${title} (${unit})`, ticks, items: colors.map((color, index) => [color, `${ticks[index]} – ${ticks[index + 1]} ${unit}`]) };
    };
    const climb = ['#06b6d4', 'Climb'], level = ['#22c55e', 'Level'], descend = ['#a855f7', 'Descend'];
    if (mode === 'speed') return bands('Speed', SPEED_COLOURS, [0, Math.max(1, gps.colourRange?.speed?.[1] || 1)], 'm/s');
    if (mode === 'direction') return { title: 'Direction', items: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((label, index) => [heading_colour(index * 45), label]) };
    if (mode === 'vertical-speed') return { title: 'Vertical', items: [climb, level, descend] };
    if (mode === 'phase') return { title: 'Phase', items: [climb, level, ['#f59e0b', 'Hover'], descend] };
    const range = gps.colourRange?.altitude;
    return range ? bands('Altitude', ALTITUDE_COLOURS, range, 'm') : { title: 'Altitude', items: [['#06b6d4', 'Not in log']] };
}

/** One colour bar with its values (or names) right below it. */
function update_route_legend() {
    const box = document.getElementById('route-legend');
    if (!box || !currentGpsData) return;
    const { title, items, ticks } = route_legend(routeColourMode, currentGpsData);
    const element = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
    const scale = element('div', 'route-scale'), bar = element('div', 'route-bar'), labels = element('div', `route-labels${ticks ? ' ticks' : ''}`);
    scale.setAttribute('role', 'img');
    scale.setAttribute('aria-label', items.map(([, label]) => label).join(', '));
    bar.append(...items.map(([color]) => { const part = element('i', ''); part.style.background = color; return part; }));
    labels.append(...(ticks ?? items.map(([, label]) => label)).map(text => element('b', '', text)));
    scale.append(bar, labels);
    box.replaceChildren(element('strong', '', title), scale);
    box.hidden = false;
}


function prepare_gps_path(gpsds) {
    const length = Math.min(gpsds?.lat?.length || 0, gpsds?.lon?.length || 0);
    const valid = [];
    for (let index = 0; index < length; index++) {
        const lat = Number(gpsds.lat[index]), lon = Number(gpsds.lon[index]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;
        valid.push(index);
    }
    const segments = []; let segment = [];
    for (const index of valid) {
        const point = [Number(gpsds.lon[index]), Number(gpsds.lat[index])];
        const previous = segment.at(-1);
        const previousIndex = previous ? previous.index : null;
        if (previousIndex != null) {
            const distance = coord2dist({ lat: gpsds.lat[previousIndex], lon: gpsds.lon[previousIndex] }, { lat: point[1], lon: point[0] });
            const previousTime = gps_time_as_ms(gpsds, previousIndex, 0), currentTime = gps_time_as_ms(gpsds, index, 0);
            const elapsed = previousTime != null && currentTime != null ? Math.max(.05, (currentTime - previousTime) / 1000) : 1;
            if (distance > Math.max(250, elapsed * 150)) {
                if (segment.length >= 2) segments.push(segment);
                segment = [];
            }
        }
        segment.push({ index, point });
    }
    if (segment.length >= 2) segments.push(segment);
    // One stride for all segments, always keeping each segment's last point.
    const stride = Math.max(1, Math.ceil(segments.reduce((total, line) => total + line.length, 0) / 5000));
    const sampledSegments = segments.map(line => line.filter((_, index) => index % stride === 0 || index === line.length - 1));
    const indices = sampledSegments.flatMap(line => line.map(item => item.index));
    const select = key => indices.map(index => gpsds[key]?.[index]);
    let position = 0; // segments are consecutive runs of the sampled arrays
    const lat = select('lat'), lon = select('lon'), alt = select('alt'), vel = select('vel'), time = select('time');
    return { ...gpsds, lat, lon, alt, vel, time, colourRange: { altitude: numeric_range(alt), speed: numeric_range(vel) }, segments: sampledSegments.map(line => line.map(item => item.point)), segmentIndices: sampledSegments.map(line => line.map(() => position++)),
        cenlat: lat.length ? lat.reduce((a,b) => a + b, 0) / lat.length : gpsds.cenlat,
        cenlon: lon.length ? lon.reduce((a,b) => a + b, 0) / lon.length : gpsds.cenlon };
}

function marker_element(className, label) {
    const element = document.createElement('button');
    element.className = `map-point ${className}`;
    element.type = 'button';
    element.setAttribute('aria-label', label);
    return element;
}

function add_endpoint(coordinates, className, html) {
    const api = window.AeroVaneMap;
    return new api.maplibregl.Marker({ element: marker_element(className, className) })
        .setLngLat(coordinates).setPopup(new api.maplibregl.Popup({ offset: 14 }).setHTML(html)).addTo(flightMap);
}

function draw_flight_map(gpsds) {
    const card = document.querySelector('.map-card');
    if (!gpsds?.lat?.length || !Number.isFinite(gpsds.cenlat) || !Number.isFinite(gpsds.cenlon) || Math.abs(gpsds.cenlat) > 90 || Math.abs(gpsds.cenlon) > 180) { if (card) card.style.display = 'none'; return; }
    if (card) card.style.display = 'block';
    gpsds = prepare_gps_path(gpsds);
    if (!gpsds.lat.length || !gpsds.segments?.length) {
        if (card) card.style.display = 'block';
        set_map_path_notice('No reliable flight path: GPS coordinates contain impossible jumps or insufficient valid points.');
        return;
    }
    set_map_path_notice('');
    currentGpsData = gpsds;
    update_route_legend();
    const area = [Math.min(...gpsds.lon), Math.min(...gpsds.lat), Math.max(...gpsds.lon), Math.max(...gpsds.lat)];
    window.AeroVaneMap?.reportSmartMapUsage?.(area, true);
    // With a custom map style the public map service is not used, so it must not learn the flight area either.
    if (mapOnline && !window.AEROVANE_MAP_STYLE_URL) void window.AeroVaneMap?.rememberArea?.(area, offlineManifest);
    const map = init_or_get_map(gpsds.cenlat, gpsds.cenlon);
    if (!map._aerovaneRouteClickBound) {
        map._aerovaneRouteClickBound = true;
        map.on('click', event => focus_graph_from_map(event.lngLat));
    }
    const render = () => {
        if (map.getSource('flight-route')) map.getSource('flight-route').setData(route_feature(gpsds));
        else {
            map.addSource('flight-route', { type: 'geojson', data: route_feature(gpsds) });
            map.addLayer({ id: 'flight-route-outline', type: 'line', source: 'flight-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': route_outline_color(), 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 4, 16, 6], 'line-opacity': .55 } });
            map.addLayer({ id: 'flight-route', type: 'line', source: 'flight-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 2, 16, 3.5], 'line-opacity': .95 } });
        }
        aiFaultMarkers.forEach(marker => marker.remove()); aiFaultMarkers = [];
        endpointMarkers.forEach(marker => marker.remove()); endpointMarkers = [];
        const first = [gpsds.lon[0], gpsds.lat[0]], lastIndex = gpsds.lat.length - 1;
        endpointMarkers.push(add_endpoint(first, 'map-endpoint takeoff', '<strong>Takeoff</strong>'));
        endpointMarkers.push(add_endpoint([gpsds.lon[lastIndex], gpsds.lat[lastIndex]], 'map-endpoint landing', '<strong>Landing</strong>'));
        const api = window.AeroVaneMap;
        flightBounds = new api.maplibregl.LngLatBounds();
        gpsds.lat.forEach((lat, index) => flightBounds.extend([gpsds.lon[index], lat]));
        fit_flight_path(false); // open straight on the flight, no fly-in
    };
    map.isStyleLoaded() ? render() : map.once('style.load', render);
}

function set_map_path_notice(message) {
    const map = document.getElementById('map'); if (!map) return;
    let notice = document.getElementById('map-path-notice');
    if (!message) { notice?.remove(); return; }
    if (!notice) { notice = document.createElement('div'); notice.id = 'map-path-notice'; notice.className = 'map-path-notice'; map.appendChild(notice); }
    notice.textContent = message;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    selectedMapLayer = preferred_map_layer();
    try { routeColourMode = localStorage.getItem('aerovane-route-colour') || routeColourMode; } catch (_) {}
    try { terrainEnabled = localStorage.getItem('aerovane-map-terrain') === '1'; } catch (_) { /* default off */ }
    document.addEventListener('DOMContentLoaded', () => {
        const toggle = document.getElementById('map-terrain-toggle');
        if (toggle) toggle.checked = terrainEnabled;
        const colour = document.getElementById('route-colour-select'); if (colour) colour.value = routeColourMode;
        void start_map_services();
    });
}

function route_outline_color() {
    return effective_map_layer() === 'satellite' ? '#f8fafc' : '#07182d';
}

function update_route_contrast() {
    if (flightMap?.getLayer('flight-route-outline')) flightMap.setPaintProperty('flight-route-outline', 'line-color', route_outline_color());
}

function gps_time_as_ms(gpsds, index, bootTimeMs) {
    const value = gpsds.time?.[index];
    return value instanceof Date ? value.getTime() : Number.isFinite(value) ? (bootTimeMs > 0 ? bootTimeMs + value * 1000 : value * 1000) : null;
}

/** Index with the smallest distance, or -1; NaN distances are skipped. */
function nearest_index(count, distanceAt) {
    let best = -1, smallest = Infinity;
    for (let index = 0; index < count; index++) {
        const distance = distanceAt(index);
        if (distance < smallest) { best = index; smallest = distance; }
    }
    return best;
}

function find_nearest_gps_index(gpsds, faultTimestampMs, bootTimeMs) {
    const target = bootTimeMs > 0 ? bootTimeMs + faultTimestampMs : faultTimestampMs;
    return nearest_index(gpsds.time?.length || 0, index => {
        const time = gps_time_as_ms(gpsds, index, bootTimeMs);
        return time == null ? NaN : Math.abs(time - target);
    });
}

function draw_ai_fault_markers(analysis, bootTimeMs) {
    aiFaultMarkers.forEach(marker => marker.remove()); aiFaultMarkers = [];
    if (!flightMap || !currentGpsData) return;
    const colors = { critical: '#ef4444', warning: '#f59e0b', caution: '#eab308', info: '#38bdf8' };
    analysis.faults.forEach((fault, index) => {
        const gpsIndex = find_nearest_gps_index(currentGpsData, fault.startedAtMs, bootTimeMs);
        if (gpsIndex < 0) return;
        const element = marker_element('fault', `${fault.severity} fault`); element.style.setProperty('--marker-color', colors[fault.severity] || colors.info);
        const api = window.AeroVaneMap;
        const popup = new api.maplibregl.Popup({ offset: 12 }).setHTML(`<strong>${escape_map_html(window.AeroVaneAI.presentFaultNotification(fault, 'post-flight').title)}</strong><br>${escape_map_html(format_ai_time(fault.startedAtMs))}<br><button onclick="show_fault_on_graph(${index})">Show on graph</button>`);
        aiFaultMarkers[index] = new api.maplibregl.Marker({ element }).setLngLat([currentGpsData.lon[gpsIndex], currentGpsData.lat[gpsIndex]]).setPopup(popup).addTo(flightMap);
    });
}

function set_map_cursor_time(plotTime) {
    if (!flightMap || !currentGpsData?.time?.length) return;
    const boot = document.logfile?.boot_time_ms_since_epoch || 0;
    const timestamp = plotTime instanceof Date ? plotTime.getTime() : Number.isFinite(plotTime) ? (boot > 0 ? plotTime : plotTime * 1000) : new Date(plotTime).getTime();
    if (!Number.isFinite(timestamp)) return;
    const best = Math.max(0, nearest_index(currentGpsData.time.length, index => Math.abs(gps_time_as_ms(currentGpsData, index, 0) - timestamp)));
    const api = window.AeroVaneMap;
    if (!droneCursorMarker) droneCursorMarker = new api.maplibregl.Marker({ element: marker_element('cursor', 'Graph cursor position') }).setLngLat([currentGpsData.lon[best], currentGpsData.lat[best]]).addTo(flightMap);
    else droneCursorMarker.setLngLat([currentGpsData.lon[best], currentGpsData.lat[best]]);
}

function show_fault_on_map(index) { const marker = aiFaultMarkers[index]; if (!flightMap || !marker) { set_map_path_notice('This finding has no timestamped GPS position in the loaded log.'); return; } flightMap.easeTo({ center: marker.getLngLat(), zoom: Math.max(flightMap.getZoom(), 16), duration: 700 }); marker.getPopup()?.addTo(flightMap); document.querySelector('.map-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
function fit_flight_path(animate = true) {
    // Zooms to the flight even past the installed map detail: that map only stretches, while a capped zoom shrank the path to a dot.
    if (flightMap && flightBounds) flightMap.fitBounds(flightBounds, { padding: { top: 56, bottom: 88, left: 56, right: 56 }, maxZoom: 18, duration: animate ? 600 : 0 });
}
function reset_map_orientation() { if (flightMap) flightMap.easeTo({ bearing: 0, pitch: 0, duration: 450 }); }
function focus_graph_from_map(lngLat) {
    if (!currentGpsData?.lat?.length || !lngLat) return;
    const best = Math.max(0, nearest_index(currentGpsData.lat.length, index => (currentGpsData.lon[index] - lngLat.lng) ** 2 + (currentGpsData.lat[index] - lngLat.lat) ** 2));
    const timestamp = gps_time_as_ms(currentGpsData, best, document.logfile?.boot_time_ms_since_epoch || 0);
    if (timestamp == null) return;
    set_map_cursor_time(new Date(timestamp));
    if (window.Plotly && document.getElementById('plot')?.data?.length) {
        const boot = document.logfile?.boot_time_ms_since_epoch || 0;
        Plotly.Fx.hover('plot', [{ curveNumber: 0, xval: boot > 0 ? new Date(timestamp) : timestamp / 1000 }]);
    }
}
function escape_map_html(value) { return String(value).replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]); }
function toggle_map_fullscreen() { const card = document.querySelector('.map-card'); if (!card) return; const active = card.classList.toggle('fullscreen-active'); document.getElementById('map-fullscreen-btn').textContent = active ? 'Exit fullscreen' : 'Fullscreen'; setTimeout(() => { flightMap?.resize(); fit_flight_path(); }, 150); }

function get_overview(gps, bootTime) {
    const set = (id, value) => { const element = document.getElementById(id); if (element) element.textContent = value; };
    set('logstart', bootTime > 0 ? new Date(bootTime).toLocaleString() : 'Relative Time (No GPS Epoch)');
    if (!gps?.lat?.length) { ['logduration', 'flighttime'].forEach(id => set(id, '0s')); return; }
    const millis = value => value instanceof Date ? value.getTime() : Number(value) * 1000;
    const duration = Math.max(0, millis(gps.time.at(-1)) - millis(gps.time[0]));
    let distance = 0, flyingMs = 0, flightStart = null, maximumSpeed = 0;
    for (let index = 1; index < gps.lat.length; index++) {
        const speed = Number(gps.vel?.[index]) || 0;
        maximumSpeed = Math.max(maximumSpeed, speed);
        if (speed > 1.5 && flightStart == null) flightStart = millis(gps.time[index]);
        if (speed < .8 && flightStart != null) { flyingMs += millis(gps.time[index]) - flightStart; flightStart = null; }
        if (speed > .8) distance += coord2dist({ lat: gps.lat[index - 1], lon: gps.lon[index - 1] }, { lat: gps.lat[index], lon: gps.lon[index] });
    }
    if (flightStart != null) flyingMs += millis(gps.time.at(-1)) - flightStart;
    const [low, high] = numeric_range((gps.alt || []).filter(Number.isFinite)) ?? [0, 0];
    set('logduration', formatDuration(duration));
    set('distance', `${(distance / 1000).toFixed(2)} km`);
    set('maxaltdiff', `${(high - low).toFixed(1)} m`);
    set('flighttime', formatDuration(flyingMs));
    set('avgspeed', `${(flyingMs ? distance / (flyingMs / 1000) * 3.6 : 0).toFixed(1)} km/h`);
    set('maxspeed', `${(maximumSpeed * 3.6).toFixed(1)} km/h`);
}
