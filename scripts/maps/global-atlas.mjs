#!/usr/bin/env node
/**
 * Build the two small, local world-overview PMTiles archives.
 *
 * These are deliberately overview atlases: NASA Blue Marble is 2 km/pixel and
 * ETOPO is 60 arc-seconds. Regional Sentinel-2 and Mapterhorn packages remain
 * the detailed sources. The inputs are never shipped or fetched at runtime.
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fromFile } from 'geotiff';
import sharp from 'sharp';
import { zxyToTileId } from 'pmtiles';
import { writeArchive } from './pmtiles-extract.mjs';

const mapsDir = resolve(process.env.AEROVANE_MAPS_DIR || join(import.meta.dirname, '..', '..', 'maps'));
const SATELLITE_SOURCE = 'https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/';
const TERRAIN_SOURCE = 'https://www.ncei.noaa.gov/products/etopo-global-relief-model';
const GLOBAL_BOUNDS = [-180, -85.05112878, 180, 85.05112878];
const WORLD_WIDTH = 360;

function mercatorLatitude(y, n) {
  return Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180 / Math.PI;
}

function sourcePixel(lon, lat, width, height) {
  const x = ((lon + 180) / WORLD_WIDTH * width + width) % width;
  const y = Math.max(0, Math.min(height - 1, (90 - lat) / 180 * height));
  return [Math.floor(x), Math.floor(y)];
}

function tilePixels(z, x, y, source, width, height, channels, encode) {
  const size = 256;
  const out = Buffer.allocUnsafe(size * size * channels);
  const n = 2 ** z;
  for (let py = 0; py < size; py += 1) {
    const lat = mercatorLatitude((y * size + py + 0.5) / (n * size), 1);
    for (let px = 0; px < size; px += 1) {
      const lon = ((x * size + px + 0.5) / (n * size)) * WORLD_WIDTH - 180;
      const [sx, sy] = sourcePixel(lon, lat, width, height);
      const value = encode(source, sy * width + sx);
      const at = (py * size + px) * channels;
      for (let c = 0; c < channels; c += 1) out[at + c] = value[c];
    }
  }
  return out;
}

async function rasterTile(data, channels, format) {
  const image = sharp(data, { raw: { width: 256, height: 256, channels } });
  return format === 'png'
    ? image.png({ compressionLevel: 9, palette: false }).toBuffer()
    : image.jpeg({ quality: 82, chromaSubsampling: '4:2:0' }).toBuffer();
}

async function writeAtlas(file, tiles, metadata, tileType) {
  const output = join(mapsDir, file);
  await mkdir(dirname(output), { recursive: true });
  const archive = writeArchive(tiles.sort((a, b) => a.tileId - b.tileId), {
    metadata, tileCompression: 1, tileType, minZoom: 0, maxZoom: metadata.maxzoom,
    bounds: GLOBAL_BOUNDS, centerZoom: 2,
  });
  const part = `${output}.part`;
  await writeFile(part, archive);
  await rename(part, output);
  return { file, bytes: (await stat(output)).size, metadata };
}

async function buildSatellite(input) {
  const { width } = await sharp(input).metadata();
  const tiles = [];
  const maxzoom = Math.floor(Math.log2(width / 256));
  for (let z = 0; z <= maxzoom; z += 1) {
    const n = 2 ** z;
    // Scaled to this zoom level first, so overview tiles are smooth instead of speckled.
    const decoded = await sharp(input).resize(n * 256, n * 128, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let x = 0; x < n; x += 1) for (let y = 0; y < n; y += 1) {
      const raw = tilePixels(z, x, y, decoded.data, decoded.info.width, decoded.info.height, 3, (pixels, index) => pixels.subarray(index * 3, index * 3 + 3));
      tiles.push({ tileId: zxyToTileId(z, x, y), data: await rasterTile(raw, 3, 'jpg') });
    }
  }
  return writeAtlas('satellite/world-blue-marble.pmtiles', tiles, {
    name: 'Aerovane worldwide satellite overview', maxzoom, format: 'jpg',
    source: SATELLITE_SOURCE, dataset: 'NASA Blue Marble Next Generation January 2004',
    resolution: `${Math.round(40_075 / width)} km/pixel`, acquired: '2004-01', attribution: 'NASA Earth Observatory / Reto Stöckli',
  }, 3);
}

async function buildTerrain(input) {
  const image = await (await fromFile(input)).getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  const rasters = await image.readRasters({ interleave: true });
  const tiles = [];
  const maxzoom = 5;
  const encode = (elevations, index) => {
    const elevation = elevations[index];
    const metres = Number.isFinite(Number(elevation)) ? Number(elevation) : 0;
    const value = Math.max(0, Math.min(65535.996, metres + 32768));
    const whole = Math.floor(value);
    return [whole >> 8, whole & 255, Math.floor((value - whole) * 256)];
  };
  for (let z = 0; z <= maxzoom; z += 1) {
    const n = 2 ** z;
    for (let x = 0; x < n; x += 1) for (let y = 0; y < n; y += 1) {
      const raw = tilePixels(z, x, y, rasters, width, height, 3, encode);
      tiles.push({ tileId: zxyToTileId(z, x, y), data: await rasterTile(raw, 3, 'png') });
    }
  }
  return writeAtlas('terrain/world-etopo2022.pmtiles', tiles, {
    name: 'Aerovane worldwide terrain overview', maxzoom, format: 'png',
    source: TERRAIN_SOURCE, dataset: 'NOAA ETOPO 2022 surface elevation',
    resolution: '60 arc-seconds', acquired: '2022', encoding: 'terrarium',
    attribution: 'NOAA National Centers for Environmental Information, ETOPO 2022 (CC0)',
  }, 2);
}

async function main() {
  const args = process.argv.slice(2);
  const option = name => {
    const inline = args.find(value => value.startsWith(`${name}=`));
    if (inline) return inline.slice(name.length + 1);
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const satellite = option('--satellite');
  const terrain = option('--terrain');
  if (!satellite && !terrain) throw new Error('usage: global-atlas.mjs --satellite IMAGE.jpg --terrain ETOPO.tif');
  const results = [];
  if (satellite) results.push(await buildSatellite(satellite));
  if (terrain) results.push(await buildTerrain(terrain));
  const manifestPath = join(mapsDir, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  for (const result of results) {
    const atlas = {
      file: result.file, maxzoom: result.metadata.maxzoom, bytes: result.bytes,
      version: result.metadata.dataset, acquired: result.metadata.acquired,
      source: result.metadata.source, attribution: result.metadata.attribution, format: 'pmtiles',
    };
    if (result.file.startsWith('satellite/')) manifest.worldSatellite = atlas;
    if (result.file.startsWith('terrain/')) manifest.worldTerrain = atlas;
  }
  await writeFile(`${manifestPath}.part`, JSON.stringify(manifest, null, 2) + '\n');
  await rename(`${manifestPath}.part`, manifestPath);
  console.log(JSON.stringify(results, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(error => { console.error('global atlas:', error); process.exitCode = 1; });

export { buildSatellite, buildTerrain };
