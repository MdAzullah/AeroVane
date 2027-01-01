/**
 * One map setup for both AeroVane viewers (MapLibre GL).
 *
 *            online                         offline
 *  map       OpenFreeMap "liberty"          Protomaps        (world + regions)
 *  satellite Esri imagery + street names    NASA global atlas + regions
 *  terrain   Map + elevation hill shading   NOAA global atlas + regions
 *
 * With internet the online maps are used: full street and house detail streams
 * in for the part on screen, nothing to download first. Offline, areas opened
 * before keep that same detailed map (the service worker saved its tiles, see
 * prefersSeenMap); the local maps cover everything else.
 *
 * Both "map" styles use one Google-like palette (GOOGLE_COLORS), so the map
 * looks the same online and offline.
 *
 * Offline data lives in the local server's /maps/ folder (npm run maps:setup,
 * npm run maps:download): world.pmtiles (zoom 0-7) plus region archives (zoom
 * 0-15). No service needs an API key.
 *
 * Several archives cannot feed one vector source, and MapLibre does not fall
 * back to a parent tile when a tile is missing, so the offline style stacks
 * two copies of the basemap layers: "world" (always present, overzoomed past 6)
 * and "detail" on top, served by the aerovane-regions:// protocol from
 * whichever region covers the tile (one source per maximum zoom). Inside a region its opaque earth/water
 * layers hide the coarse world; elsewhere detail tiles are empty and the world
 * shows through.
 */
import { layers, namedFlavor, type Flavor } from '@protomaps/basemaps';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';

/** Map types of both viewers, in menu order (the Log Analyser repeats them in index.html and map-gl.js). */
export const MAP_TYPES = { map: 'Map', satellite: 'Satellite', terrain: 'Terrain' } as const;
export type MapChoice = keyof typeof MAP_TYPES;

export interface OfflineRegion {
  id: string;
  name: string;
  file: string;
  /** [west, south, east, north] in degrees. */
  bbox: [number, number, number, number];
  maxzoom: number;
  /** Mapterhorn elevation for this region (optional), e.g. terrain/<id>.pmtiles. */
  terrainFile?: string;
  /** Locally installed imagery. `image` is a georeferenced JPEG/PNG; `pmtiles` is a raster PMTiles archive. */
  satellite?: {
    file: string;
    format: 'image' | 'pmtiles';
    bytes: number;
    /** Native spatial resolution, in metres per pixel. */
    resolution: number;
    /** Highest useful Web Mercator zoom at that resolution. */
    maxzoom: number;
    acquired: string;
    source: string;
    attribution: string;
  };
}

export interface OfflineManifest {
  build: string | null;
  basemapVersion: string | null;
  world: { file: string; maxzoom: number } | null;
  worldSatellite?: GlobalAtlas | null;
  worldTerrain?: GlobalAtlas | null;
  regions: OfflineRegion[];
}

export interface GlobalAtlas {
  file: string;
  maxzoom: number;
  bytes: number;
  version: string;
  acquired: string;
  source: string;
  attribution: string;
  format: 'pmtiles';
}

export const ONLINE_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
/** Same style; the fragment tells the aerovane-safe protocol to put imagery under its labels. */
const ONLINE_SATELLITE = `${ONLINE_STYLE}#satellite`;

/** Google-like colours, shared by the online and offline map. */
export const GOOGLE_COLORS = {
  land: '#f1f3f4', urban: '#e8eaed', park: '#c5e8c5', wood: '#b7dfb0', grass: '#cfeccb', farmland: '#e4f1d9',
  water: '#9fd3f5', sand: '#f6efd9', hospital: '#f9e1e1', school: '#f2eedc', industrial: '#ebe8e3',
  aerodrome: '#e2e5ea', runway: '#cfd3d9', building: '#e2e0dc', buildingOutline: '#d3d0cb',
  minor: '#ffffff', minorCasing: '#dadce0', major: '#ffffff', majorCasing: '#c7cbd1', trunk: '#fde9a8',
  highway: '#fcd770', highwayCasing: '#e9b44c', rail: '#bcc0c6', boundary: '#9aa0a6',
  roadLabel: '#5f6368', placeLabel: '#202124', waterLabel: '#3b78b5', halo: '#ffffff',
} as const;
const ESRI_IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const TERRAIN_ONLINE = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp';
export const ATTRIBUTION = {
  protomaps: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  terrain: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
  esri: 'Imagery © Esri — Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
  sentinel: 'Contains modified Copernicus Sentinel data',
} as const;
const REGION_PROTOCOL = 'aerovane-regions';
/**
 * Third-party styles and TileJSON (OpenFreeMap) load through this protocol so
 * their attribution HTML is cleaned before MapLibre renders it: MapLibre GL 5's
 * attribution sanitizer can be bypassed (GHSA-jrc7-96c5-q579, fixed in 6.4.1).
 */
const SAFE_PROTOCOL = 'aerovane-safe';
export const safeUrl = (url: string) => url.replace(/^https:\/\//, `${SAFE_PROTOCOL}://`);
/** Layers draw up to this zoom; vector tiles stay sharp when overzoomed. */
const MAX_VIEW_ZOOM = 22;

/** Reads /maps/manifest.json; null when no offline maps are installed. */
export async function loadOfflineManifest(origin = location.origin, preferCached = true): Promise<OfflineManifest | null> {
  try {
    const url = `${origin}/maps/manifest.json`;
    // The service worker caches this optional local manifest after its first
    // successful read. Prefer that copy so reopening a map does not revalidate
    // it or create duplicate manifest traffic.
    const cached = preferCached && 'caches' in globalThis
      ? await caches.match(url, { ignoreSearch: true }).catch(() => undefined)
      : undefined;
    // The manifest changes when maps:update or a regional install completes.
    // Try the server first so an old service-worker copy cannot hide new atlases;
    // retain the cached copy only as an offline fallback.
    let response: Response | undefined;
    try { response = await fetch(url, { cache: 'no-store' }); } catch { response = cached; }
    if ((!response || !response.ok) && cached) response = cached;
    if (!response) return null;
    if (!response.ok) return null;
    const manifest = await response.json() as OfflineManifest;
    return manifest.world ? { ...manifest, regions: manifest.regions ?? [] } : null;
  } catch {
    return null;
  }
}

/** Regions (most detailed first) whose box covers tile z/x/y at that zoom. */
export function regionsForTile(regions: readonly OfflineRegion[], z: number, x: number, y: number): OfflineRegion[] {
  const n = 2 ** z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const lat = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) * 180) / Math.PI;
  const north = lat(y);
  const south = lat(y + 1);
  return regions
    .filter(region => z <= region.maxzoom && west < region.bbox[2] && east > region.bbox[0] && south < region.bbox[3] && north > region.bbox[1])
    .sort((a, b) => b.maxzoom - a.maxzoom);
}

/** Highest native offline zoom at a geographic point; never advertises detail that is not installed. */
export function localZoomLimit(manifest: OfflineManifest | null | undefined, lon: number, lat: number): number {
  if (!manifest?.world) return 22;
  let limit = manifest.world.maxzoom;
  for (const region of manifest.regions ?? []) {
    if (lon >= region.bbox[0] && lon <= region.bbox[2] && lat >= region.bbox[1] && lat <= region.bbox[3]) limit = Math.max(limit, region.maxzoom);
  }
  return limit;
}

/** Offline on the local maps: says so when this place has no close-up data, instead of leaving an empty screen unexplained. */
/** Shown offline while no world map is on this computer; the desktop app has a menu item for it. */
export const NO_MAP_INSTALLED = `Offline · no map installed (${/Electron/.test(globalThis.navigator?.userAgent ?? '') ? 'use Maps, Download world map' : 'run npm run maps:setup'}) · flight path and coordinates remain available`;

export function missingDetailNote(view: { lng: number; lat: number; zoom: number }, choice: MapChoice, manifest: OfflineManifest | null): string | null {
  if (!manifest?.world) return null;
  const photo = choice === 'satellite' && !manifest.regions.some(({ bbox, satellite }) => satellite && view.lng >= bbox[0] && view.lng <= bbox[2] && view.lat >= bbox[1] && view.lat <= bbox[3]);
  const limit = photo ? manifest.worldSatellite?.maxzoom ?? 0 : localZoomLimit(manifest, view.lng, view.lat);
  // Overview data still reads well when enlarged a little.
  if (view.zoom < limit + 4) return null;
  return `Offline · no close-up ${photo ? 'satellite photo' : 'map'} saved for this place · zoom out, or go online and use Download area`;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

/** Attribution HTML reduced to text and plain http(s) links; everything else is escaped. */
export function safeAttribution(html: string): string {
  if (typeof DOMParser === 'undefined') return escapeHtml(html.replace(/<[^>]*>/g, ''));
  // DOMParser documents are inert: nothing in them loads or runs.
  const body = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html').body;
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent ?? '');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const element = node as Element;
    if (['SCRIPT', 'STYLE', 'TEMPLATE'].includes(element.tagName)) return '';
    const inner = Array.from(element.childNodes, walk).join('');
    const href = element.tagName === 'A' ? element.getAttribute('href') ?? '' : '';
    return /^https?:\/\/[^\s"'<>]+$/i.test(href) ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${inner}</a>` : inner;
  };
  return walk(body);
}

/** Cleans the attribution in a style or TileJSON and routes its TileJSON sources through aerovane-safe://. */
export function cleanMapJson(json: unknown): unknown {
  if (!json || typeof json !== 'object') return json;
  const clean = (item: Record<string, unknown>) => {
    if (typeof item.attribution === 'string') item.attribution = safeAttribution(item.attribution);
  };
  const map = json as Record<string, unknown>;
  clean(map);
  for (const source of Object.values((map.sources ?? {}) as Record<string, Record<string, unknown>>)) {
    if (!source || typeof source !== 'object') continue;
    clean(source);
    if (typeof source.url === 'string') source.url = safeUrl(source.url);
  }
  return json;
}

interface MapLibreLike {
  addProtocol(name: string, handler: (params: { url: string }, abort: AbortController) => Promise<{ data: unknown }>): void;
  removeProtocol?(name: string): void;
  setWorkerCount?(count: number): void;
}

let registered: { regions: OfflineRegion[]; worldSatellite?: GlobalAtlas | null; archives: Map<string, PMTiles> } | undefined;

/**
 * Registers pmtiles:// (the world archive), aerovane-regions:// (downloaded
 * regions) and aerovane-safe:// (online styles). Call before creating the map,
 * and again after the manifest changes (a new region was downloaded).
 */
export function registerMapProtocols(maplibre: MapLibreLike, manifest: OfflineManifest | null, origin = location.origin): void {
  if (!registered) {
    // MapLibre prepares tiles on one thread by default; more make new zoom levels appear sooner.
    maplibre.setWorkerCount?.(Math.min(4, Math.max(1, Math.floor(navigator.hardwareConcurrency / 2))));
    const protocol = new Protocol();
    maplibre.addProtocol('pmtiles', protocol.tile);
    maplibre.addProtocol(REGION_PROTOCOL, async params => {
      const match = /(\d+)\/(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
      if (!match || !registered) return { data: new Uint8Array() };
      const [maxzoom, z, x, y] = match.slice(1).map(Number);
      for (const region of regionsForTile(registered.regions.filter(item => item.maxzoom === maxzoom), z, x, y)) {
        let archive = registered.archives.get(region.file);
        if (!archive) {
          archive = new PMTiles(`${origin}/maps/${region.file}`);
          registered.archives.set(region.file, archive);
        }
        const tile = await archive.getZxy(z, x, y);
        if (tile) return { data: new Uint8Array(tile.data) };
      }
      // No region covers this tile: an empty tile lets the world layer show through.
      return { data: new Uint8Array() };
    });
    maplibre.addProtocol(SAFE_PROTOCOL, async (params, abort) => {
      const response = await fetch(params.url.replace(`${SAFE_PROTOCOL}://`, 'https://'), { signal: abort.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${response.url}`);
      const json = googleLook(cleanMapJson(await response.json()) as Parameters<typeof googleLook>[0]);
      return { data: params.url === safeUrl(ONLINE_SATELLITE) ? hybridStyle(json as StyleSpecification, registered?.regions, origin, registered?.worldSatellite) : json };
    });
    registered = { regions: [], archives: new Map() };
  }
  registered.regions = manifest?.regions ?? [];
  registered.worldSatellite = manifest?.worldSatellite;
}

/**
 * Past its own zoom range the world map is stretched, not laid out again at every
 * zoom level. That relayout was a third of the zooming time, mostly spent on a
 * world map hidden under a downloaded area. Call once per map.
 */
export function speedUpZoom(map: { on(type: 'styledata', listener: () => void): unknown; getSource(id: string): unknown }): void {
  map.on('styledata', () => {
    const world = map.getSource('world') as { reparseOverscaled?: boolean } | undefined;
    if (world) world.reparseOverscaled = false;
  });
}

const C = GOOGLE_COLORS;
const LIGHT = namedFlavor('light');
/** The Protomaps "light" flavour recoloured with GOOGLE_COLORS. */
const GOOGLE_FLAVOR: Flavor = {
  ...LIGHT,
  background: C.land, earth: C.land, park_a: C.park, park_b: C.park, hospital: C.hospital, industrial: C.industrial,
  school: C.school, wood_a: C.wood, wood_b: C.wood, pedestrian: '#eef0f2', scrub_a: C.grass, scrub_b: C.grass,
  sand: C.sand, beach: C.sand, aerodrome: C.aerodrome, runway: C.runway, water: C.water, zoo: C.park,
  military: C.industrial, buildings: C.building,
  minor_service_casing: C.minorCasing, minor_casing: C.minorCasing, link_casing: C.majorCasing,
  major_casing_early: C.majorCasing, major_casing_late: C.majorCasing,
  highway_casing_early: C.highwayCasing, highway_casing_late: C.highwayCasing,
  other: C.minor, minor_service: C.minor, minor_a: C.minor, minor_b: C.minor, link: C.major, major: C.trunk, highway: C.highway,
  bridges_other_casing: C.minorCasing, bridges_minor_casing: C.minorCasing, bridges_link_casing: C.majorCasing,
  bridges_major_casing: C.majorCasing, bridges_highway_casing: C.highwayCasing,
  bridges_other: C.minor, bridges_minor: C.minor, bridges_link: C.major, bridges_major: C.trunk, bridges_highway: C.highway,
  railway: C.rail, boundaries: C.boundary,
  roads_label_minor: C.roadLabel, roads_label_minor_halo: C.halo, roads_label_major: C.roadLabel, roads_label_major_halo: C.halo,
  ocean_label: C.waterLabel, city_label: C.placeLabel, city_label_halo: C.halo, subplace_label: C.roadLabel,
  subplace_label_halo: C.halo, state_label: C.boundary, state_label_halo: C.halo, country_label: C.roadLabel,
  address_label: C.roadLabel, address_label_halo: C.halo,
  landcover: { ...LIGHT.landcover!, forest: C.wood, grassland: C.grass, farmland: C.farmland, scrub: C.grass, urban_area: C.urban, barren: C.sand },
};

/** OpenFreeMap "liberty" layer ids -> paint changes for the GOOGLE_COLORS look (first match for the layer's type wins). */
const ONLINE_RECOLOR: Array<[RegExp, Record<string, string>]> = [
  [/^background$/, { 'background-color': C.land }],
  [/^park$/, { 'fill-color': C.park, 'fill-outline-color': C.park }],
  [/^park_outline$/, { 'line-color': C.park }],
  [/^landuse_residential$/, { 'fill-color': C.urban }],
  [/^landcover_wood$/, { 'fill-color': C.wood }],
  [/^(landcover_grass|landuse_pitch|landuse_track|landuse_cemetery)$/, { 'fill-color': C.grass }],
  [/^landuse_hospital$/, { 'fill-color': C.hospital }],
  [/^landuse_school$/, { 'fill-color': C.school }],
  [/^landcover_sand$/, { 'fill-color': C.sand }],
  [/^water$/, { 'fill-color': C.water }],
  [/^waterway_/, { 'line-color': C.water }],
  [/^aeroway_fill$/, { 'fill-color': C.aerodrome }],
  [/^aeroway_(runway|taxiway)$/, { 'line-color': C.runway }],
  [/motorway.*casing$/, { 'line-color': C.highwayCasing }],
  [/(link|trunk_primary|secondary_tertiary)_casing$/, { 'line-color': C.majorCasing }],
  [/(street|minor|service_track)_casing$/, { 'line-color': C.minorCasing }],
  [/^(road|bridge|tunnel)_motorway(_link)?$/, { 'line-color': C.highway }],
  [/^(road|bridge|tunnel)_trunk_primary$/, { 'line-color': C.trunk }],
  [/^(road|bridge|tunnel)_(secondary_tertiary|link|minor|street|service_track)$/, { 'line-color': C.major }],
  [/_rail(_hatching)?$/, { 'line-color': C.rail }],
  [/^building$/, { 'fill-color': C.building, 'fill-outline-color': C.buildingOutline }],
  [/^boundary_/, { 'line-color': C.boundary }],
  [/^highway-name-/, { 'text-color': C.roadLabel, 'text-halo-color': C.halo }],
  [/^water_name_|^waterway_line_label$/, { 'text-color': C.waterLabel }],
  [/^label_/, { 'text-color': C.placeLabel, 'text-halo-color': C.halo }],
];

/**
 * Gives an OpenFreeMap style the GOOGLE_COLORS look. 3D buildings are dropped:
 * a flat map like Google's, and less work for the GPU. The flat buildings, which
 * the style ends where the 3D ones start, then stay on at every closer zoom.
 */
export function googleLook(style: { layers?: Array<{ id: string; type?: string; maxzoom?: number; paint?: Record<string, unknown> }> }) {
  if (!Array.isArray(style.layers)) return style;
  style.layers = style.layers.filter(layer => layer.id !== 'building-3d');
  for (const layer of style.layers) {
    if (layer.id === 'building') delete layer.maxzoom;
    // Only properties of the layer's own type: a wrong one makes MapLibre reject the whole style.
    const prefix = layer.type === 'symbol' ? 'text-' : `${layer.type}-`;
    const valid = (patch: Record<string, string>) => Object.entries(patch).filter(([property]) => property.startsWith(prefix));
    const rule = ONLINE_RECOLOR.find(([pattern, patch]) => pattern.test(layer.id) && valid(patch).length);
    if (rule) layer.paint = { ...layer.paint, ...Object.fromEntries(valid(rule[1])) };
  }
  return style;
}

function protomapsLayers(source: string): LayerSpecification[] {
  return layers(source, GOOGLE_FLAVOR, { lang: 'en' }).map(layer => ({
    ...layer,
    id: `${source}-${layer.id}`,
    maxzoom: MAX_VIEW_ZOOM,
  }) as LayerSpecification);
}

/** The offline vector style: world archive, plus downloaded regions drawn on top. */
export function offlineStyle(manifest: OfflineManifest, origin = location.origin): StyleSpecification {
  const worldMax = manifest.world!.maxzoom;
  // One source per maximum zoom: a source stretches its last zoom level, so a zoom 13
  // area sharing a source with a zoom 15 one would turn blank at zoom 14.
  const detailZooms = [...new Set((manifest.regions ?? []).map(region => region.maxzoom))].filter(zoom => zoom > worldMax).sort((a, b) => a - b);
  const style: StyleSpecification = {
    version: 8,
    glyphs: `${origin}/maps/assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/maps/assets/sprites/v4/light`,
    sources: {
      world: {
        type: 'vector',
        url: `pmtiles://${origin}/maps/${manifest.world!.file}`,
        // The bundled overview archive ends at z6. Declaring that limit makes
        // MapLibre overzoom its real tiles instead of requesting blank z15 data.
        maxzoom: worldMax,
        attribution: ATTRIBUTION.protomaps,
      },
    },
    layers: protomapsLayers('world'),
  };
  for (const maxzoom of detailZooms) {
    const id = `detail-${maxzoom}`;
    style.sources[id] = {
      type: 'vector',
      tiles: [`${REGION_PROTOCOL}://tiles/${maxzoom}/{z}/{x}/{y}`],
      minzoom: worldMax + 1,
      maxzoom,
      attribution: ATTRIBUTION.protomaps,
    };
    // Detail starts above the world's own zoom range, so it never duplicates world tiles.
    style.layers.push(...protomapsLayers(id).filter(layer => layer.type !== 'background'));
  }
  return style;
}

/** Imagery installed for single areas, one source and layer each. */
function regionImagery(regions: readonly OfflineRegion[], origin: string) {
  const sources: StyleSpecification['sources'] = {};
  const layers: LayerSpecification[] = [];
  for (const { id: regionId, bbox, satellite } of regions) {
    if (!satellite) continue;
    const id = `satellite-${regionId}`;
    const url = `${origin}/maps/${satellite.file}`;
    sources[id] = satellite.format === 'pmtiles'
      ? { type: 'raster', url: `pmtiles://${url}`, tileSize: 256, bounds: bbox, attribution: satellite.attribution }
      : { type: 'image', url, coordinates: [[bbox[0], bbox[3]], [bbox[2], bbox[3]], [bbox[2], bbox[1]], [bbox[0], bbox[1]]] };
    layers.push({ id, type: 'raster', source: id });
  }
  return { sources, layers };
}

function worldSatelliteSource(atlas: GlobalAtlas, origin: string): StyleSpecification['sources'][string] {
  return { type: 'raster', url: `pmtiles://${origin}/maps/${atlas.file}`, tileSize: 256, maxzoom: atlas.maxzoom, attribution: atlas.attribution };
}

/** Past this zoom the 2 km world picture is only a blur, and the street map below it says more. */
const WORLD_PICTURE_MAX_ZOOM = 10;

function worldPicture(): LayerSpecification {
  return { id: 'world-satellite', type: 'raster', source: 'worldSatellite', maxzoom: WORLD_PICTURE_MAX_ZOOM };
}

/** Online satellite: imagery under the street map's sharp vector labels. */
export function hybridStyle(street: StyleSpecification, regions: readonly OfflineRegion[] = [], origin = location.origin, world?: GlobalAtlas | null): StyleSpecification {
  // Your own imported drone imagery is sharper than the online imagery; Sentinel-2 (10 m) is not.
  const own = regionImagery(regions.filter(region => (region.satellite?.resolution ?? Infinity) < 1), origin);
  return {
    ...street,
    sources: {
      ...street.sources,
      // Past zoom 18 many rural areas only have a "not yet available" picture; zoom 18 is stretched instead.
      // Wherever the imagery cannot load, the local world picture shows through, and the streets when zoomed in.
      ...(world ? { worldSatellite: worldSatelliteSource(world, origin) } : {}),
      imagery: { type: 'raster', tiles: [ESRI_IMAGERY], tileSize: 256, maxzoom: 18, attribution: ATTRIBUTION.esri },
      ...own.sources,
    },
    layers: [
      ...street.layers.filter(layer => layer.type !== 'symbol' && layer.type !== 'fill-extrusion'),
      ...(world ? [worldPicture()] : []),
      { id: 'imagery', type: 'raster', source: 'imagery', maxzoom: MAX_VIEW_ZOOM },
      ...own.layers,
      ...street.layers.filter(layer => layer.type === 'symbol').map(imageryLabel),
    ],
  };
}

/** White labels with a dark edge, readable over imagery. Road shields keep their own colours. */
function imageryLabel(layer: LayerSpecification): LayerSpecification {
  if (layer.type !== 'symbol' || /shield/.test(layer.id)) return layer;
  return { ...layer, paint: { ...layer.paint, 'text-color': '#ffffff', 'text-halo-color': 'rgba(0, 0, 0, 0.8)', 'text-halo-width': 1.5 } };
}

/** Installed imagery is drawn above local land/roads and below local place labels. */
export function localSatelliteStyle(manifest: OfflineManifest, origin = location.origin): StyleSpecification {
  const base = offlineStyle(manifest, origin);
  const sources = { ...base.sources };
  const imagery: LayerSpecification[] = [];
  if (manifest.worldSatellite) {
    sources.worldSatellite = worldSatelliteSource(manifest.worldSatellite, origin);
    imagery.push(worldPicture());
  }
  const regional = regionImagery(manifest.regions ?? [], origin);
  Object.assign(sources, regional.sources);
  imagery.push(...regional.layers);
  // An image source cannot carry its own attribution, so the base map's shows it.
  const credits = new Set((manifest.regions ?? []).flatMap(region => region.satellite?.format === 'image' ? [region.satellite.attribution] : []));
  if (credits.size) sources.world = { ...sources.world, attribution: [ATTRIBUTION.protomaps, ...credits].join(' | ') } as typeof sources.world;
  const labels = base.layers.filter(layer => layer.type === 'symbol').map(imageryLabel);
  const ground = base.layers.filter(layer => layer.type !== 'symbol');
  return { ...base, sources, layers: [...ground, ...imagery, ...labels] };
}

/** Fallback when no offline map is installed and the network is down. */
export function emptyStyle(): StyleSpecification {
  return { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': GOOGLE_COLORS.land } }] };
}

/** Online maps while the map service answers (or its saved tiles cover the view, see prefersSeenMap), the local maps otherwise. */
export function styleFor(choice: MapChoice, { online, manifest, origin = location.origin }: { online: boolean; manifest: OfflineManifest | null; origin?: string }): StyleSpecification | string {
  if (online) return safeUrl(choice === 'satellite' ? ONLINE_SATELLITE : ONLINE_STYLE);
  if (choice === 'satellite' && manifest && (manifest.worldSatellite || manifest.regions.some(region => region.satellite))) return localSatelliteStyle(manifest, origin);
  return manifest ? offlineStyle(manifest, origin) : emptyStyle();
}

/**
 * Adds hill shading (Mapterhorn elevation, Terrarium encoding) under the labels.
 * Online it uses the keyless tile service; offline only regions downloaded with
 * terrain have it, one source per region bounded to that region, so no tile is
 * ever requested where no data exists.
 */
export function withTerrain(style: StyleSpecification, { online, manifest, dark, origin = location.origin }: { online: boolean; manifest: OfflineManifest | null; dark: boolean; origin?: string }): StyleSpecification {
  const paint = dark
    ? { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#000000', 'hillshade-highlight-color': '#5b6b78', 'hillshade-accent-color': '#000000' }
    : { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#473b24', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#5a4a2f' };
  const sources: StyleSpecification['sources'] = {};
  const hillshade: LayerSpecification[] = [];
  const relief = ['interpolate', ['linear'], ['elevation'], -500, '#496b83', 0, '#d8e2c3', 300, '#a7c98a', 1200, '#b48a61', 3000, '#f3eee2'] as unknown as LayerSpecification['paint'];
  const add = (id: string, source: StyleSpecification['sources'][string]) => {
    sources[id] = source;
    // Height colours only tint the map: roads stay visible. Over imagery, shading alone.
    if (!dark) hillshade.push({ id: `${id}-relief`, type: 'color-relief', source: id, maxzoom: MAX_VIEW_ZOOM, paint: { 'color-relief-color': relief, 'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 0.15] } } as LayerSpecification);
    hillshade.push({ id: `${id}-hillshade`, type: 'hillshade', source: id, maxzoom: MAX_VIEW_ZOOM, paint } as LayerSpecification);
  };
  if (!online && manifest?.worldTerrain) {
    add('world-terrain', {
      type: 'raster-dem', url: `pmtiles://${origin}/maps/${manifest.worldTerrain.file}`, tileSize: 256,
      encoding: 'terrarium', maxzoom: manifest.worldTerrain.maxzoom, attribution: manifest.worldTerrain.attribution,
    });
  }
  if (online) {
    add('terrain', { type: 'raster-dem', tiles: [TERRAIN_ONLINE], tileSize: 512, encoding: 'terrarium', maxzoom: 12, attribution: ATTRIBUTION.terrain });
  }
  if (!online) {
    for (const region of manifest?.regions ?? []) {
      if (!region.terrainFile) continue;
      add(`terrain-${region.id}`, {
        type: 'raster-dem', url: `pmtiles://${origin}/maps/${region.terrainFile}`, tileSize: 512,
        encoding: 'terrarium', bounds: region.bbox, attribution: ATTRIBUTION.terrain,
      });
    }
  }
  if (!hillshade.length) return style;
  // Above the ground of every source (a region's would hide the shading) and under all labels.
  return {
    ...style,
    sources: { ...style.sources, ...sources },
    layers: [...style.layers.filter(layer => layer.type !== 'symbol'), ...hillshade, ...style.layers.filter(layer => layer.type === 'symbol')],
  };
}

/** Tile caches of earlier versions: CARTO (now answers "API key required") and Esri (no offline use allowed). */
const RETIRED_CACHES = ['aerovane-map-labels', 'aerovane-map-satellite'];
export async function removeRetiredMapCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await Promise.all(RETIRED_CACHES.map(name => caches.delete(name).catch(() => false)));
}

/** Old saved choices ('road', 'dark', 'light', 'hybrid', ...) mapped to today's. */
export function migrateMapChoice(value: unknown): MapChoice {
  if (value === 'hybrid') return 'satellite';
  return typeof value === 'string' && Object.hasOwn(MAP_TYPES, value) ? value as MapChoice : 'map';
}

/** Whether a choice can be shown right now (Satellite needs local imagery or the internet). */
export function isChoiceAvailable(choice: MapChoice, online: boolean, manifest?: OfflineManifest | null): boolean {
  return choice !== 'satellite' || online || Boolean(manifest?.worldSatellite || manifest?.regions.some(region => region.satellite));
}

/**
 * Online means the map service answers, not just navigator.onLine (which stays
 * true on Wi-Fi without internet). Probes at most every 30 s.
 */
export function watchConnectivity(onChange: (online: boolean) => void, { probeUrl = ONLINE_STYLE, intervalMs = 30_000 } = {}): { stop: () => void; recheck: () => void } {
  let current: boolean | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const report = (online: boolean) => {
    if (online !== current) { current = online; onChange(online); }
  };
  const probe = async () => {
    if (stopped) return;
    if (!navigator.onLine) {
      report(false);
    } else {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4_000);
        const response = await fetch(probeUrl, { method: 'HEAD', cache: 'no-store', signal: controller.signal });
        clearTimeout(timeout);
        report(response.ok);
      } catch {
        report(false);
      }
    }
    timer = setTimeout(probe, intervalMs);
  };
  const recheck = () => { clearTimeout(timer); void probe(); };
  addEventListener('online', recheck);
  addEventListener('offline', recheck);
  void probe();
  return {
    // e.g. after repeated tile errors: probe now instead of waiting for the interval.
    recheck,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      removeEventListener('online', recheck);
      removeEventListener('offline', recheck);
    },
  };
}

// --- Areas seen before, usable offline ---------------------------------------
// The service worker (scripts/root-service-worker.js) saves every OpenFreeMap tile it
// passes on, under an address without the weekly map version.
const SEEN_CACHE = 'aerovane-map-openfreemap';
const LOCAL_CACHE = 'aerovane-local-maps-v1';
const ONLINE_TILES_MAX_ZOOM = 14;
const seenTileUrl = (z: number, x: number, y: number) => `https://tiles.openfreemap.org/planet/${z}/${x}/${y}.pbf`;

function tileAt(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const rad = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
  const clamp = (value: number) => Math.max(0, Math.min(n - 1, Math.floor(value)));
  return { x: clamp((lon + 180) / 360 * n), y: clamp((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * n) };
}

/** Tiles to keep for a flight: the whole world at zoom 0-2, then its surroundings at every zoom. */
export function areaTiles([west, south, east, north]: [number, number, number, number]): Array<{ z: number; x: number; y: number }> {
  const tiles: Array<{ z: number; x: number; y: number }> = [];
  for (let z = 0; z <= ONLINE_TILES_MAX_ZOOM; z += 1) {
    const last = 2 ** z - 1;
    const from = z <= 2 ? { x: 0, y: 0 } : tileAt(west, north, z);
    const to = z <= 2 ? { x: last, y: last } : tileAt(east, south, z);
    const margin = z <= 2 ? 0 : 2; // enough to fill a large screen and to move around
    const [x0, x1, y0, y1] = [Math.max(0, from.x - margin), Math.min(last, to.x + margin), Math.max(0, from.y - margin), Math.min(last, to.y + margin)];
    // A very long flight keeps its overview; its close-up tiles are saved as they are viewed.
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 100) break;
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) tiles.push({ z, x, y });
  }
  return tiles;
}

const rememberedAreas = new Set<string>();

/** While online, saves the map around a flight (a few MB at most) so it also opens offline. Asks only the map service already on screen. */
export async function rememberArea(bbox: [number, number, number, number], manifest: OfflineManifest | null, origin = location.origin): Promise<void> {
  if (!navigator.onLine || !navigator.serviceWorker?.controller) return; // nothing would save the tiles
  const area = bbox.join();
  if (rememberedAreas.has(area)) return;
  rememberedAreas.add(area);
  const getJson = async (url: string) => (await fetch(url)).json() as Promise<Record<string, unknown>>;
  try {
    const style = await getJson(ONLINE_STYLE) as unknown as StyleSpecification;
    const source = Object.values(style.sources).find(item => item.type === 'vector' && 'url' in item && item.url) as { url: string } | undefined;
    const template = source && ((await getJson(source.url)).tiles as string[] | undefined)?.[0];
    if (!template) throw new Error('The map service lists no tiles');
    // The closest streets first. The installed world map already covers the lowest zooms.
    const installed = manifest?.world?.maxzoom ?? -1;
    const queue = areaTiles(bbox).filter(tile => tile.z > installed).reverse();
    const worker = async () => {
      for (let tile = queue.shift(); tile; tile = queue.shift()) {
        const url = template.replace('{z}', String(tile.z)).replace('{x}', String(tile.x)).replace('{y}', String(tile.y));
        await fetch(url).catch(() => undefined);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (manifest?.worldSatellite) {
      const archive = new PMTiles(`${origin}/maps/${manifest.worldSatellite.file}`);
      for (let z = 0; z <= manifest.worldSatellite.maxzoom; z += 1) {
        const { x, y } = tileAt((bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2, z);
        await archive.getZxy(z, x, y);
      }
    }
  } catch {
    rememberedAreas.delete(area); // Best effort: tried again with the next flight drawn.
  }
}

/** While online, saves the streets around what is on screen at every zoom, so moving and zooming nearby stays sharp offline. */
export function rememberView(view: { lng: number; lat: number; zoom: number }, manifest: OfflineManifest | null): void {
  if (view.zoom < 11) return; // browsing a whole country
  // Rounded to about 2 km, so a map that follows the vehicle starts a new area only now and then.
  const lng = Math.round(view.lng * 50) / 50, lat = Math.round(view.lat * 50) / 50;
  void rememberArea([lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01], manifest);
}

/**
 * Offline: whether to keep the detailed online map, drawn from saved tiles. Yes where the
 * view was seen before, or when there are no local maps to show instead: not from the local
 * server (developer tools set to "Offline" block it too), nor the service worker's copy.
 * A downloaded area wins.
 */
export async function prefersSeenMap(view: { lng: number; lat: number; zoom: number }, choice: MapChoice, manifest: OfflineManifest | null, origin = location.origin): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  const cache = await caches.open(SEEN_CACHE);
  if (!await cache.match(ONLINE_STYLE, { ignoreVary: true })) return false;
  const local = Boolean(manifest?.world) && await fetch(`${origin}/maps/${manifest!.world!.file}`, { method: 'HEAD', cache: 'no-store' }).then(response => response.ok, () => false);
  const downloaded = manifest?.regions.some(({ bbox, satellite }) => view.lng >= bbox[0] && view.lng <= bbox[2] && view.lat >= bbox[1] && view.lat <= bbox[3]
    && (choice !== 'satellite' || satellite));
  if (local && downloaded) return false;
  const stored = !local && manifest?.world && await (await caches.open(LOCAL_CACHE)).match(`${origin}/maps/${manifest.world.file}`);
  if (!local && !stored) return true;
  // The world map is complete at these zooms; the saved tiles would leave empty edges.
  if (view.zoom < manifest!.world!.maxzoom + 1) return false;
  const z = Math.min(ONLINE_TILES_MAX_ZOOM, Math.max(0, Math.floor(view.zoom)));
  const { x, y } = tileAt(view.lng, view.lat, z);
  return Boolean(await cache.match(seenTileUrl(z, x, y), { ignoreVary: true }));
}

/** Best-effort local usage reporting; the map remains fully usable if the API is absent. */
export function reportSmartMapUsage(bbox: [number, number, number, number], log = false): void {
  if (typeof fetch !== 'function') return;
  void fetch('/api/maps/smart/usage', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox, log }),
  }).catch(() => undefined);
}

/** Sends the user's consent/preferences to the local server and starts one queue tick. */
export function syncSmartOffline(config: {
  consent: boolean; enabled: boolean; updates: boolean; wifiOnly: boolean;
  styles: { map: boolean; satellite: boolean; terrain: boolean };
  storageLimitBytes: number; maxConcurrent: number; cleanup: boolean;
}): void {
  if (typeof fetch !== 'function') return;
  void fetch('/api/maps/smart/config', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config),
  }).then(() => fetch('/api/maps/smart/tick', { method: 'POST' })).catch(() => undefined);
}
