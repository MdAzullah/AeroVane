import { describe, expect, it } from 'vitest';
import {
  ONLINE_STYLES, isChoiceAvailable, offlineStyle, regionsForTile, styleFor, withTerrain,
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
    const style = offlineStyle('light', WORLD_ONLY, ORIGIN);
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
    const style = offlineStyle('dark', WITH_BERLIN, ORIGIN);
    expect(style.sources.detail).toMatchObject({ type: 'vector', minzoom: 7, maxzoom: 15, tiles: ['aerovane-regions://tiles/{z}/{x}/{y}'] });
    const ids = style.layers.map(layer => layer.id);
    const lastWorld = ids.length - 1 - [...ids].reverse().findIndex(id => id.startsWith('world-'));
    expect(ids.findIndex(id => id.startsWith('detail-'))).toBeGreaterThan(lastWorld);
    expect(style.layers.filter(layer => layer.type === 'background')).toHaveLength(1);
  });
});

describe('styleFor', () => {
  it('uses OpenFreeMap online, Protomaps offline, and falls back to road for satellite offline', () => {
    expect(styleFor('road', { online: true, manifest: WORLD_ONLY, origin: ORIGIN })).toBe(ONLINE_STYLES.road);
    expect(styleFor('dark', { online: true, manifest: null, origin: ORIGIN })).toBe(ONLINE_STYLES.dark);
    const offlineSatellite = styleFor('satellite', { online: false, manifest: WORLD_ONLY, origin: ORIGIN });
    expect(typeof offlineSatellite).toBe('object');
    expect((offlineSatellite as { sprite: string }).sprite).toMatch(/light$/);
    expect(isChoiceAvailable('satellite', false)).toBe(false);
    expect(isChoiceAvailable('road', false)).toBe(true);
  });

  it('shows a plain background when offline with no maps installed', () => {
    const style = styleFor('road', { online: false, manifest: null, origin: ORIGIN });
    expect(style).toMatchObject({ layers: [{ type: 'background' }] });
  });
});

describe('withTerrain', () => {
  it('online: one keyless hillshade source, placed under the first label layer', () => {
    const style = withTerrain(offlineStyle('light', WORLD_ONLY, ORIGIN), { online: true, manifest: WORLD_ONLY, dark: false, origin: ORIGIN });
    expect(style.sources.terrain).toMatchObject({ type: 'raster-dem', encoding: 'terrarium' });
    const ids = style.layers.map(layer => layer.id);
    const shade = ids.indexOf('terrain-hillshade');
    expect(shade).toBeGreaterThan(0);
    expect(style.layers.slice(shade + 1).some(layer => layer.type === 'symbol')).toBe(true);
    expect(style.layers.slice(0, shade).every(layer => layer.type !== 'symbol')).toBe(true);
  });

  it('offline: only regions downloaded with terrain, each bounded to its box', () => {
    const manifest = { ...WITH_BERLIN, regions: [{ ...BERLIN, terrainFile: 'terrain/berlin.pmtiles' }, { ...BERLIN, id: 'plain', terrainFile: undefined }] };
    const style = withTerrain(offlineStyle('dark', manifest, ORIGIN), { online: false, manifest, dark: true, origin: ORIGIN });
    expect(Object.keys(style.sources).filter(id => id.startsWith('terrain'))).toEqual(['terrain-berlin']);
    expect(style.sources['terrain-berlin']).toMatchObject({ url: `pmtiles://${ORIGIN}/maps/terrain/berlin.pmtiles`, bounds: BERLIN.bbox });
  });

  it('offline without terrain data leaves the style unchanged', () => {
    const base = offlineStyle('light', WITH_BERLIN, ORIGIN);
    expect(withTerrain(base, { online: false, manifest: WITH_BERLIN, dark: false, origin: ORIGIN })).toBe(base);
  });
});
