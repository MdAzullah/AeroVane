/**
 * One map setup for both AeroVane viewers (MapLibre GL).
 *
 *            online                         offline
 *  map       OpenFreeMap "liberty"          Protomaps        (world + regions)
 *  satellite Esri World Imagery + labels    not available -> map
 *
 * Both "map" styles use one Google-like palette (GOOGLE_COLORS), so the map
 * looks the same online and offline.
 *
 * Offline data lives in the local server's /maps/ folder (npm run maps:setup,
 * npm run maps:download): world.pmtiles (zoom 0-6) plus region archives (zoom
 * 0-15). No service needs an API key.
 *
 * Several archives cannot feed one vector source, and MapLibre does not fall
 * back to a parent tile when a tile is missing, so the offline style stacks
 * two copies of the basemap layers: "world" (always present, overzoomed past 6)
 * and "detail" on top, served by the aerovane-regions:// protocol from
 * whichever region covers the tile. Inside a region its opaque earth/water
 * layers hide the coarse world; elsewhere detail tiles are empty and the world
 * shows through.
 */
import { layers, namedFlavor, type Flavor } from '@protomaps/basemaps';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';

export type MapChoice = 'map' | 'satellite';

export interface OfflineRegion {
  id: string;
  name: string;
  file: string;
  /** [west, south, east, north] in degrees. */
  bbox: [number, number, number, number];
  maxzoom: number;
  /** Mapterhorn elevation for this region (optional), e.g. terrain/<id>.pmtiles. */
  terrainFile?: string;
}

export interface OfflineManifest {
  build: string | null;
  basemapVersion: string | null;
  world: { file: string; maxzoom: number } | null;
  regions: OfflineRegion[];
}

export const ONLINE_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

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
const ESRI_LABELS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const TERRAIN_ONLINE = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp';
export const ATTRIBUTION = {
  protomaps: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  terrain: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
  esri: 'Imagery © Esri — Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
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
export async function loadOfflineManifest(origin = location.origin): Promise<OfflineManifest | null> {
  try {
    const response = await fetch(`${origin}/maps/manifest.json`, { cache: 'no-cache' });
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
}

let registered: { regions: OfflineRegion[]; archives: Map<string, PMTiles> } | undefined;

/**
 * Registers pmtiles:// (the world archive), aerovane-regions:// (downloaded
 * regions) and aerovane-safe:// (online styles). Call before creating the map,
 * and again after the manifest changes (a new region was downloaded).
 */
export function registerMapProtocols(maplibre: MapLibreLike, manifest: OfflineManifest | null, origin = location.origin): void {
  if (!registered) {
    const protocol = new Protocol();
    maplibre.addProtocol('pmtiles', protocol.tile);
    maplibre.addProtocol(REGION_PROTOCOL, async params => {
      const match = /\/(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
      if (!match || !registered) return { data: new Uint8Array() };
      const [z, x, y] = match.slice(1).map(Number);
      for (const region of regionsForTile(registered.regions, z, x, y)) {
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
      return { data: googleLook(cleanMapJson(await response.json()) as Parameters<typeof googleLook>[0]) };
    });
    registered = { regions: [], archives: new Map() };
  }
  registered.regions = manifest?.regions ?? [];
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
 * a flat map like Google's, and less work for the GPU.
 */
export function googleLook(style: { layers?: Array<{ id: string; type?: string; paint?: Record<string, unknown> }> }) {
  if (!Array.isArray(style.layers)) return style;
  style.layers = style.layers.filter(layer => layer.id !== 'building-3d');
  for (const layer of style.layers) {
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
  const regions = manifest.regions ?? [];
  const detailMax = Math.max(0, ...regions.map(region => region.maxzoom));
  const style: StyleSpecification = {
    version: 8,
    glyphs: `${origin}/maps/assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/maps/assets/sprites/v4/light`,
    sources: {
      world: {
        type: 'vector',
        url: `pmtiles://${origin}/maps/${manifest.world!.file}`,
        attribution: ATTRIBUTION.protomaps,
      },
    },
    layers: protomapsLayers('world'),
  };
  if (regions.length) {
    style.sources.detail = {
      type: 'vector',
      tiles: [`${REGION_PROTOCOL}://tiles/{z}/{x}/{y}`],
      minzoom: (manifest.world?.maxzoom ?? 6) + 1,
      maxzoom: detailMax,
      attribution: ATTRIBUTION.protomaps,
    };
    // Detail starts above the world's own zoom range, so it never duplicates world tiles.
    style.layers.push(...protomapsLayers('detail').filter(layer => layer.type !== 'background'));
  }
  return style;
}

export function satelliteStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      imagery: { type: 'raster', tiles: [ESRI_IMAGERY], tileSize: 256, maxzoom: 19, attribution: ATTRIBUTION.esri },
      labels: { type: 'raster', tiles: [ESRI_LABELS], tileSize: 256, maxzoom: 19 },
    },
    layers: [
      { id: 'imagery', type: 'raster', source: 'imagery', maxzoom: MAX_VIEW_ZOOM },
      { id: 'labels', type: 'raster', source: 'labels', maxzoom: MAX_VIEW_ZOOM },
    ],
  };
}

/** Fallback when no offline map is installed and the network is down. */
export function emptyStyle(): StyleSpecification {
  return { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': GOOGLE_COLORS.land } }] };
}

/**
 * The style for a choice and situation. Online "map" returns the OpenFreeMap
 * style URL (via aerovane-safe://); MapLibre fetches it (fonts, sprites and tiles included).
 */
export function styleFor(choice: MapChoice, { online, manifest, origin = location.origin }: { online: boolean; manifest: OfflineManifest | null; origin?: string }): StyleSpecification | string {
  if (online) return choice === 'satellite' ? satelliteStyle() : safeUrl(ONLINE_STYLE);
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
  const add = (id: string, source: StyleSpecification['sources'][string]) => {
    sources[id] = source;
    hillshade.push({ id: `${id}-hillshade`, type: 'hillshade', source: id, maxzoom: MAX_VIEW_ZOOM, paint } as LayerSpecification);
  };
  if (online) {
    add('terrain', { type: 'raster-dem', tiles: [TERRAIN_ONLINE], tileSize: 512, encoding: 'terrarium', maxzoom: 14, attribution: ATTRIBUTION.terrain });
  } else {
    for (const region of manifest?.regions ?? []) {
      if (!region.terrainFile) continue;
      add(`terrain-${region.id}`, {
        type: 'raster-dem', url: `pmtiles://${origin}/maps/${region.terrainFile}`, tileSize: 512,
        encoding: 'terrarium', bounds: region.bbox, attribution: ATTRIBUTION.terrain,
      });
    }
  }
  if (!hillshade.length) return style;
  // Under the first label layer, so text and icons stay on top of the shading.
  const firstSymbol = style.layers.findIndex(layer => layer.type === 'symbol');
  const at = firstSymbol < 0 ? style.layers.length : firstSymbol;
  return {
    ...style,
    sources: { ...style.sources, ...sources },
    layers: [...style.layers.slice(0, at), ...hillshade, ...style.layers.slice(at)],
  };
}

/** Tile caches of earlier versions: CARTO (now answers "API key required") and Esri (no offline use allowed). */
const RETIRED_CACHES = ['aerovane-map-labels', 'aerovane-map-satellite'];
export async function removeRetiredMapCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await Promise.all(RETIRED_CACHES.map(name => caches.delete(name).catch(() => false)));
}

/** Old saved choices ('road', 'dark', 'street', 'hybrid', ...) mapped to today's. */
export function migrateMapChoice(value: unknown): MapChoice {
  return value === 'satellite' || value === 'hybrid' ? 'satellite' : 'map';
}

/** Whether a choice can be shown right now (satellite needs the internet). */
export function isChoiceAvailable(choice: MapChoice, online: boolean): boolean {
  return choice !== 'satellite' || online;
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
