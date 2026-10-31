import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import {
  ONLINE_STYLE, cleanMapJson, googleLook, migrateMapChoice, isChoiceAvailable, offlineStyle, regionsForTile, safeAttribution, safeUrl, styleFor, withTerrain,
  type OfflineManifest, type OfflineRegion,
} from '../../../../shared/maps/aerovane-map';

const ORIGIN = 'http://127.0.0.1:4173';
const BERLIN: OfflineRegion = { id: 'berlin', name: 'Berlin', file: 'regions/berlin.pmtiles', bbox: [13.0, 52.3, 13.8, 52.7], maxzoom: 15 };
const WORLD_ONLY: OfflineManifest = { build: '20261030', basemapVersion: '4.15.2', world: { file: 'world.pmtiles', maxzoom: 6 }, regions: [] };
const WITH_BERLIN: OfflineManifest = { ...WORLD_ONLY, regions: [BERLIN] };

/** Tile x/y containing a lon/lat at zoom z. */
function tileAt(lon: number, lat: number, z: number) {
  const n = 2 ** z;
  const rad = lat * Math.PI / 180;
  return { x: Math.floor(((lon + 180) / 360) * n), y: Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n) };
}

describe('regionsForTile', () => {
  it('finds a region for tiles inside its box, up to its maximum zoom', () => {
    const { x, y } = tileAt(13.4, 52.5, 14);
    expect(regionsForTile([BERLIN], 14, x, y).map(r => r.id)).toEqual(['berlin']);
    const deep = tileAt(13.4, 52.5, 16);
    expect(regionsForTile([BERLIN], 16, deep.x, deep.y)).toEqual([]);
  });

  it('ignores tiles outside every region', () => {
    const { x, y } = tileAt(2.35, 48.86, 14); // Paris
    expect(regionsForTile([BERLIN], 14, x, y)).toEqual([]);
  });

  it('prefers the most detailed overlapping region', () => {
    const coarse = { ...BERLIN, id: 'germany', bbox: [5, 47, 15, 55] as OfflineRegion['bbox'], maxzoom: 12 };
    const { x, y } = tileAt(13.4, 52.5, 11);
    expect(regionsForTile([coarse, BERLIN], 11, x, y).map(r => r.id)).toEqual(['berlin', 'germany']);
  });
});

describe('offlineStyle', () => {
  it('uses only the world archive and local fonts/sprites when no region is downloaded', () => {
    const style = offlineStyle(WORLD_ONLY, ORIGIN);
    expect(Object.keys(style.sources)).toEqual(['world']);
    expect(style.sources.world).toMatchObject({ type: 'vector', url: `pmtiles://${ORIGIN}/maps/world.pmtiles` });
    expect(style.glyphs).toBe(`${ORIGIN}/maps/assets/fonts/{fontstack}/{range}.pbf`);
    expect(style.sprite).toBe(`${ORIGIN}/maps/assets/sprites/v4/light`);
    expect(style.layers.every(layer => layer.id.startsWith('world-'))).toBe(true);
    // Everything MapLibre fetches is local (attribution links are only links).
    const fetched = [style.glyphs, style.sprite, ...Object.values(style.sources).flatMap(source => 'url' in source ? [source.url] : 'tiles' in source ? source.tiles ?? [] : [])];
    expect(fetched.every(url => String(url).includes(ORIGIN))).toBe(true);
  });

  it('adds a detail source above the world zoom range when regions exist', () => {
    const style = offlineStyle(WITH_BERLIN, ORIGIN);
    expect(style.sources.detail).toMatchObject({ type: 'vector', minzoom: 7, maxzoom: 15, tiles: ['aerovane-regions://tiles/{z}/{x}/{y}'] });
    const ids = style.layers.map(layer => layer.id);
    const lastWorld = ids.length - 1 - [...ids].reverse().findIndex(id => id.startsWith('world-'));
    expect(ids.findIndex(id => id.startsWith('detail-'))).toBeGreaterThan(lastWorld);
    expect(style.layers.filter(layer => layer.type === 'background')).toHaveLength(1);
  });
});

describe('styleFor', () => {
  it('uses OpenFreeMap online, Protomaps offline, and falls back to the map for satellite offline', () => {
    expect(styleFor('map', { online: true, manifest: WORLD_ONLY, origin: ORIGIN })).toBe('aerovane-safe://tiles.openfreemap.org/styles/liberty');
    expect(styleFor('map', { online: true, manifest: null, origin: ORIGIN })).toBe(safeUrl(ONLINE_STYLE));
    const offlineSatellite = styleFor('satellite', { online: false, manifest: WORLD_ONLY, origin: ORIGIN });
    expect(typeof offlineSatellite).toBe('object');
    expect((offlineSatellite as { sprite: string }).sprite).toMatch(/light$/);
    expect(isChoiceAvailable('satellite', false)).toBe(false);
    expect(isChoiceAvailable('map', false)).toBe(true);
  });

  it('shows a plain background when offline with no maps installed', () => {
    const style = styleFor('map', { online: false, manifest: null, origin: ORIGIN });
    expect(style).toMatchObject({ layers: [{ type: 'background' }] });
  });
});

describe('withTerrain', () => {
  it('online: one keyless hillshade source, placed under the first label layer', () => {
    const style = withTerrain(offlineStyle(WORLD_ONLY, ORIGIN), { online: true, manifest: WORLD_ONLY, dark: false, origin: ORIGIN });
    expect(style.sources.terrain).toMatchObject({ type: 'raster-dem', encoding: 'terrarium' });
    const ids = style.layers.map(layer => layer.id);
    const shade = ids.indexOf('terrain-hillshade');
    expect(shade).toBeGreaterThan(0);
    expect(style.layers.slice(shade + 1).some(layer => layer.type === 'symbol')).toBe(true);
    expect(style.layers.slice(0, shade).every(layer => layer.type !== 'symbol')).toBe(true);
  });

  it('offline: only regions downloaded with terrain, each bounded to its box', () => {
    const manifest = { ...WITH_BERLIN, regions: [{ ...BERLIN, terrainFile: 'terrain/berlin.pmtiles' }, { ...BERLIN, id: 'plain', terrainFile: undefined }] };
    const style = withTerrain(offlineStyle(manifest, ORIGIN), { online: false, manifest, dark: true, origin: ORIGIN });
    expect(Object.keys(style.sources).filter(id => id.startsWith('terrain'))).toEqual(['terrain-berlin']);
    expect(style.sources['terrain-berlin']).toMatchObject({ url: `pmtiles://${ORIGIN}/maps/terrain/berlin.pmtiles`, bounds: BERLIN.bbox });
  });

  it('offline without terrain data leaves the style unchanged', () => {
    const base = offlineStyle(WITH_BERLIN, ORIGIN);
    expect(withTerrain(base, { online: false, manifest: WITH_BERLIN, dark: false, origin: ORIGIN })).toBe(base);
  });
});

describe('third-party attribution (MapLibre 5 sanitizer bypass, GHSA-jrc7-96c5-q579)', () => {
  const OPENFREEMAP = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

  it('keeps the text and plain https links', () => {
    const clean = safeAttribution(OPENFREEMAP);
    expect(clean).toContain('<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>');
    expect(clean).toContain('© OpenMapTiles');
    expect(clean).toContain('Data from');
  });

  it('drops every attribute and element that could run script', () => {
    for (const attack of [
      '<details open onload="1" ontoggle="alert(1)">x</details>',
      '<img src=x onerror=alert(1)>',
      '<a href="javascript:alert(1)">click</a>',
      '<a href="https://ok.example" onclick="alert(1)">ok</a>',
      '<svg><script>alert(1)</script></svg>',
      '<a href="https://x.example/&quot; onmouseover=&quot;alert(1)">x</a>',
    ]) {
      const clean = safeAttribution(attack);
      expect(clean).not.toMatch(/<(?!a href="https?:\/\/[^"]*" target="_blank" rel="noopener">|\/a>)/);
      expect(clean).not.toMatch(/\son\w+=/i);
      expect(clean).not.toContain('javascript:');
    }
  });

  it('cleans a style or TileJSON and routes its TileJSON through the safe protocol', () => {
    const style = cleanMapJson({
      attribution: '<b onclick="x">Top</b>',
      sources: {
        openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '<img src=x onerror=alert(1)>OSM' },
        shaded: { type: 'raster', tiles: ['https://tiles.openfreemap.org/ne/{z}/{x}/{y}.png'] },
      },
    }) as { attribution: string; sources: Record<string, { url?: string; attribution?: string; tiles?: string[] }> };
    expect(style.attribution).toBe('Top');
    expect(style.sources.openmaptiles).toMatchObject({ url: 'aerovane-safe://tiles.openfreemap.org/planet', attribution: 'OSM' });
    expect(style.sources.shaded.tiles).toEqual(['https://tiles.openfreemap.org/ne/{z}/{x}/{y}.png']);
  });
});

describe('Google-like look', () => {
  const paint = (style: { layers: Array<{ id: string; paint?: Record<string, unknown> }> }, id: string) => style.layers.find(layer => layer.id.endsWith(id))?.paint ?? {};

  it('offline and online use the same water, park and highway colours', () => {
    const offline = offlineStyle(WORLD_ONLY, ORIGIN) as unknown as { layers: Array<{ id: string; paint?: Record<string, unknown> }> };
    const online = googleLook({ layers: [
      { id: 'water', type: 'fill', paint: { 'fill-color': 'rgb(158,189,255)' } },
      { id: 'park', type: 'fill', paint: { 'fill-color': '#d8e8c8' } },
      { id: 'road_motorway', type: 'line', paint: { 'line-color': '#fc8' } },
      { id: 'road_motorway_casing', type: 'line', paint: { 'line-color': '#e9ac77' } },
      { id: 'building-3d', type: 'fill-extrusion', paint: {} },
    ] }) as { layers: Array<{ id: string; paint?: Record<string, unknown> }> };
    expect(paint(online, 'water')['fill-color']).toBe(paint(offline, '-water')['fill-color']);
    expect(paint(online, 'park')['fill-color']).toBe('#c5e8c5');
    expect(paint(online, 'road_motorway')['line-color']).toBe('#fcd770');
    expect(paint(online, 'road_motorway_casing')['line-color']).toBe('#e9b44c');
    expect(online.layers.some(layer => layer.id === 'building-3d')).toBe(false);
  });

  it('keeps a real OpenFreeMap style valid (a wrong property makes MapLibre reject it)', () => {
    const liberty = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/openfreemap-liberty.json'), 'utf8'));
    const style = googleLook(cleanMapJson(liberty) as Parameters<typeof googleLook>[0]);
    expect(validateStyleMin(style as never).map(error => error.message)).toEqual([]);
    expect(paint(style as never, 'waterway_line_label')['text-color']).toBe('#3b78b5');
  });

  it.each([['road', 'map'], ['dark', 'map'], ['street', 'map'], [undefined, 'map'], ['hybrid', 'satellite'], ['satellite', 'satellite']])(
    'old choice %s becomes %s', (old, expected) => expect(migrateMapChoice(old)).toBe(expected));
});
