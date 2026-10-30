/**
 * One map setup for both AeroVane viewers (MapLibre GL).
 *
 *            online                         offline
 *  road      OpenFreeMap "positron"         Protomaps light  (world + regions)
 *  dark      OpenFreeMap "dark"             Protomaps dark   (world + regions)
 *  satellite Esri World Imagery + labels    not available -> road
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
import { layers, namedFlavor } from '@protomaps/basemaps';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';

export type MapChoice = 'road' | 'dark' | 'satellite';

export interface OfflineRegion {
  id: string;
  name: string;
  file: string;
  /** [west, south, east, north] in degrees. */
  bbox: [number, number, number, number];
  maxzoom: number;
}

export interface OfflineManifest {
  build: string | null;
  basemapVersion: string | null;
  world: { file: string; maxzoom: number } | null;
  regions: OfflineRegion[];
}

export const ONLINE_STYLES: Record<Exclude<MapChoice, 'satellite'>, string> = {
  road: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
const ESRI_IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_LABELS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
export const ATTRIBUTION = {
  protomaps: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  esri: 'Imagery © Esri — Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
} as const;
const REGION_PROTOCOL = 'aerovane-regions';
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

interface MapLibreLike {
  addProtocol(name: string, handler: (params: { url: string }, abort: AbortController) => Promise<{ data: unknown }>): void;
  removeProtocol?(name: string): void;
}

let registered: { regions: OfflineRegion[]; archives: Map<string, PMTiles> } | undefined;

/**
 * Registers pmtiles:// (the world archive) and aerovane-regions:// (downloaded
 * regions). Call again after the manifest changes (a new region was downloaded).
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
    registered = { regions: [], archives: new Map() };
  }
  registered.regions = manifest?.regions ?? [];
}

function protomapsLayers(source: string, flavor: 'light' | 'dark'): LayerSpecification[] {
  return layers(source, namedFlavor(flavor), { lang: 'en' }).map(layer => ({
    ...layer,
    id: `${source}-${layer.id}`,
    maxzoom: MAX_VIEW_ZOOM,
  }) as LayerSpecification);
}

/** The offline vector style: world archive, plus downloaded regions drawn on top. */
export function offlineStyle(flavor: 'light' | 'dark', manifest: OfflineManifest, origin = location.origin): StyleSpecification {
  const regions = manifest.regions ?? [];
  const detailMax = Math.max(0, ...regions.map(region => region.maxzoom));
  const style: StyleSpecification = {
    version: 8,
    glyphs: `${origin}/maps/assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/maps/assets/sprites/v4/${flavor}`,
    sources: {
      world: {
        type: 'vector',
        url: `pmtiles://${origin}/maps/${manifest.world!.file}`,
        attribution: ATTRIBUTION.protomaps,
      },
    },
    layers: protomapsLayers('world', flavor),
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
    style.layers.push(...protomapsLayers('detail', flavor).filter(layer => layer.type !== 'background'));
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
export function emptyStyle(dark: boolean): StyleSpecification {
  return { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': dark ? '#0b1721' : '#e9edf0' } }] };
}

/**
 * The style for a choice and situation. Online road/dark return an OpenFreeMap
 * style URL; MapLibre fetches it (fonts, sprites and tiles included).
 */
export function styleFor(choice: MapChoice, { online, manifest, origin = location.origin }: { online: boolean; manifest: OfflineManifest | null; origin?: string }): StyleSpecification | string {
  if (online) return choice === 'satellite' ? satelliteStyle() : ONLINE_STYLES[choice];
  const flavor = choice === 'dark' ? 'dark' : 'light';
  return manifest ? offlineStyle(flavor, manifest, origin) : emptyStyle(flavor === 'dark');
}

/** Whether a choice can be shown right now (satellite needs the internet). */
export function isChoiceAvailable(choice: MapChoice, online: boolean): boolean {
  return choice !== 'satellite' || online;
}

/**
 * Online means the map service answers, not just navigator.onLine (which stays
 * true on Wi-Fi without internet). Probes at most every 30 s.
 */
export function watchConnectivity(onChange: (online: boolean) => void, { probeUrl = ONLINE_STYLES.road, intervalMs = 30_000 } = {}): { stop: () => void; recheck: () => void } {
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
