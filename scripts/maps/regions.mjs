/**
 * Offline map regions: estimate, download, list, remove and update.
 * Shared by the CLI (scripts/maps/cli.mjs) and the local server's /api/maps.
 *
 * A region is a PMTiles extract (zoom 0-15) of the Protomaps build recorded in
 * maps/manifest.json, saved as maps/regions/<id>.pmtiles. Manifest writes go
 * through one queue so concurrent requests cannot lose an update.
 */
import { createHash } from 'node:crypto';
import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { extract, inspect, urlSource } from './pmtiles-extract.mjs';
import { BUILD_URL, MAPS_DIR, chooseBuild, readManifest, saveExtract, writeManifest } from './setup.mjs';
import { estimateSentinelImage, importGeoTiffImage, installSentinelImage } from './satellite.mjs';

export const REGION_MAX_ZOOM = 15;
/** Mapterhorn elevation (Terrarium WebP, zoom 0-12); attribution: https://mapterhorn.com/attribution */
export const TERRAIN_URL = 'https://download.mapterhorn.com/planet.pmtiles';
const TERRAIN_MAX_ZOOM = 12;
/** A region larger than this is refused; split it or lower the zoom. */
export const MAX_REGION_BYTES = 2_000_000_000;
const WORLD_FILE = 'world.pmtiles';

let queue = Promise.resolve();
/** Runs manifest-changing work one job at a time. */
function serialized(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export function validateBbox(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)) throw new Error('bbox must be [west, south, east, north] in degrees');
  const [west, south, east, north] = bbox;
  if (west < -180 || east > 180 || south < -85.06 || north > 85.06) throw new Error('bbox is outside the map');
  if (west >= east || south >= north) throw new Error('bbox west/south must be less than east/north');
  return bbox.map(value => Math.round(value * 1e6) / 1e6);
}

function validateZoom(maxzoom) {
  const zoom = Number(maxzoom ?? REGION_MAX_ZOOM);
  if (!Number.isInteger(zoom) || zoom < 7 || zoom > REGION_MAX_ZOOM) throw new Error(`maxzoom must be an integer from 7 to ${REGION_MAX_ZOOM}`);
  return zoom;
}

export function regionId(name, bbox) {
  const slug = String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'region';
  return `${slug}-${createHash('sha256').update(JSON.stringify(bbox)).digest('hex').slice(0, 6)}`;
}

async function sourceFor(manifest) {
  const build = await chooseBuild(null, manifest);
  return { build, source: urlSource(BUILD_URL(build)) };
}

/** Size and tile count a region would take (map and optional terrain/satellite), without downloading it. */
export async function estimateRegion({ bbox, maxzoom }) {
  const box = validateBbox(bbox);
  const zoom = validateZoom(maxzoom);
  const manifest = await readManifest();
  const { build, source } = await sourceFor(manifest);
  const [plan, terrain, satellite] = await Promise.all([
    extract(source, { bbox: box, maxzoom: zoom, dryRun: true }),
    extract(urlSource(TERRAIN_URL), { bbox: box, maxzoom: TERRAIN_MAX_ZOOM, dryRun: true }).catch(() => null),
    estimateSentinelImage(box).catch(() => null),
  ]);
  return {
    bbox: box, maxzoom: zoom, build, tiles: plan.tiles, bytes: plan.bytes, tooLarge: plan.bytes > MAX_REGION_BYTES,
    terrainBytes: terrain?.bytes ?? null,
    satellite,
  };
}

async function saveTerrain(id, box, onProgress) {
  const file = `terrain/${id}.pmtiles`;
  const saved = await saveExtract(urlSource(TERRAIN_URL), { bbox: box, maxzoom: TERRAIN_MAX_ZOOM, onProgress }, file);
  return { terrainFile: file, terrainBytes: saved.bytes };
}

/** Downloads a region and adds it to the manifest. `onProgress({ fetched, total })`. */
export function downloadRegion({ name, bbox, maxzoom, includeTerrain = false, includeSatellite = false, automatic = false, onProgress }) {
  const box = validateBbox(bbox);
  const zoom = validateZoom(maxzoom);
  const label = String(name || 'Region').trim().slice(0, 80) || 'Region';
  return serialized(async () => {
    const manifest = await readManifest();
    if (!manifest.world) throw new Error('no offline world map yet: run npm run maps:setup first');
    const { build, source } = await sourceFor(manifest);
    const plan = await extract(source, { bbox: box, maxzoom: zoom, dryRun: true });
    if (plan.bytes > MAX_REGION_BYTES) throw new Error(`region is ${(plan.bytes / 1e9).toFixed(1)} GB; the limit is ${MAX_REGION_BYTES / 1e9} GB. Choose a smaller area or a lower zoom.`);
    const id = regionId(label, box);
    const file = `regions/${id}.pmtiles`;
    const existing = (manifest.regions ?? []).find(region => region.id === id);
    try {
      const saved = await saveExtract(source, {
        bbox: box, maxzoom: zoom, onProgress,
        extraMetadata: { 'aerovane:build': build, 'aerovane:region': label },
      }, file);
      const terrain = includeTerrain ? await saveTerrain(id, box, onProgress) : {};
      const satellite = includeSatellite ? { satellite: await installSentinelImage({ mapsDir: MAPS_DIR, id, bbox: box, onProgress }) } : {};
      const region = {
        ...existing,
        id, name: label, file, bbox: box, maxzoom: zoom, bytes: saved.bytes,
        ...(includeTerrain ? terrain : existing?.terrainFile ? { terrainFile: existing.terrainFile, terrainBytes: existing.terrainBytes } : {}),
        ...(includeSatellite ? satellite : existing?.satellite ? { satellite: existing.satellite } : {}),
        automatic: existing ? existing.automatic === true : automatic,
        pinned: existing?.pinned === true,
        build, created: new Date().toISOString(), lastAccessed: new Date().toISOString(),
      };
      const latest = await readManifest();
      await writeManifest({ ...latest, regions: [...(latest.regions ?? []).filter(item => item.id !== id), region] });
      return region;
    } catch (error) {
      // A region is usable only after its manifest entry is committed. Remove
      // new partial archives while preserving a previously installed region.
      if (!existing) await Promise.all([rm(join(MAPS_DIR, file), { force: true }), rm(join(MAPS_DIR, `terrain/${id}.pmtiles`), { force: true }), rm(join(MAPS_DIR, `satellite/${id}.jpg`), { force: true })]);
      throw error;
    }
  });
}

export function removeRegion(id) {
  return serialized(async () => {
    const manifest = await readManifest();
    const region = (manifest.regions ?? []).find(item => item.id === id);
    if (!region) throw new Error(`no region with id ${id}`);
    await rm(join(MAPS_DIR, region.file), { force: true });
    if (region.terrainFile) await rm(join(MAPS_DIR, region.terrainFile), { force: true });
    if (region.satellite?.file) await rm(join(MAPS_DIR, region.satellite.file), { force: true });
    await writeManifest({ ...manifest, regions: manifest.regions.filter(item => item.id !== id) });
    return region;
  });
}

/** Adds or replaces only a region's imagery, leaving its working vector/terrain files untouched. */
export function installSatelliteForRegion(id, { onProgress } = {}) {
  return serialized(async () => {
    const manifest = await readManifest();
    const region = (manifest.regions ?? []).find(item => item.id === id);
    if (!region) throw new Error(`no region with id ${id}`);
    const satellite = await installSentinelImage({ mapsDir: MAPS_DIR, id, bbox: region.bbox, onProgress });
    const latest = await readManifest();
    await writeManifest({ ...latest, regions: latest.regions.map(item => item.id === id ? { ...item, satellite } : item) });
    return { ...region, satellite };
  });
}

/** Imports a georeferenced local GeoTIFF without touching vector or terrain packages. */
export function importSatelliteForRegion(id, options) {
  return serialized(async () => {
    const manifest = await readManifest();
    const region = (manifest.regions ?? []).find(item => item.id === id);
    if (!region) throw new Error(`no region with id ${id}`);
    if (!options?.input) throw new Error('a GeoTIFF input file is required');
    const satellite = await importGeoTiffImage({ mapsDir: MAPS_DIR, id, bbox: region.bbox, ...options });
    const latest = await readManifest();
    await writeManifest({ ...latest, regions: latest.regions.map(item => item.id === id ? { ...item, satellite } : item) });
    return { ...region, satellite };
  });
}

export async function listRegions() {
  const manifest = await readManifest();
  const world = manifest.world ? { ...manifest.world, present: Boolean(await stat(join(MAPS_DIR, WORLD_FILE)).catch(() => null)) } : null;
  return { build: manifest.build, basemapVersion: manifest.basemapVersion, world, regions: manifest.regions ?? [] };
}

/**
 * Re-downloads the world map and every region from the newest compatible
 * Protomaps build. Only runs when asked (npm run maps:update).
 */
export function updateAll({ onStatus = () => undefined, onProgress } = {}) {
  return serialized(async () => {
    const manifest = await readManifest();
    if (!manifest.world) throw new Error('no offline maps installed: run npm run maps:setup');
    const build = await chooseBuild(null, { ...manifest, build: null });
    if (build === manifest.build) {
      onStatus(`Already on the newest build (${build}).`);
      return { build, updated: 0 };
    }
    const source = urlSource(BUILD_URL(build));
    const { metadata } = await inspect(source);
    onStatus(`Updating world map to build ${build}`);
    const world = await saveExtract(source, { maxzoom: manifest.world.maxzoom, onProgress, extraMetadata: { 'aerovane:build': build } }, WORLD_FILE);
    const regions = [];
    for (const region of manifest.regions ?? []) {
      onStatus(`Updating ${region.name}`);
      const saved = await saveExtract(source, { bbox: region.bbox, maxzoom: region.maxzoom, onProgress, extraMetadata: { 'aerovane:build': build, 'aerovane:region': region.name } }, region.file);
      const terrain = region.terrainFile ? await saveTerrain(region.id, region.bbox, onProgress) : {};
      regions.push({ ...region, bytes: saved.bytes, ...terrain, build, created: new Date().toISOString() });
    }
    await writeManifest({
      ...manifest, build, basemapVersion: metadata.version,
      world: { ...manifest.world, bytes: world.bytes, build, created: new Date().toISOString() }, regions,
    });
    return { build, updated: regions.length + 1 };
  });
}
