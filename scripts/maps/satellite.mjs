/**
 * Create a small, genuinely local Sentinel-2 image package for one offline
 * region.  It deliberately stores a clipped JPEG, not a fake high-zoom tile
 * pyramid: Sentinel's native 10 m pixels remain honest and a typical flight
 * area is only a few hundred kilobytes.
 */
import { rename, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fromFile, fromUrl } from 'geotiff';
import sharp from 'sharp';

export const EARTH_SEARCH = 'https://earth-search.aws.element84.com/v1/search';
const MAX_PIXELS = 16_000_000;

function utmForEpsg(epsg) {
  const value = Number(epsg);
  if (value >= 32601 && value <= 32660) return { zone: value - 32600, north: true };
  if (value >= 32701 && value <= 32760) return { zone: value - 32700, north: false };
  throw new Error(`unsupported imagery projection EPSG:${epsg}; import a WGS84 UTM GeoTIFF`);
}

/** WGS84 longitude/latitude to UTM metres; Sentinel L2A visual COGs use this CRS. */
function lonLatToUtm(lon, lat, { zone, north }) {
  const a = 6378137;
  const e2 = 0.00669438;
  const ePrime = e2 / (1 - e2);
  const k0 = 0.9996;
  const radians = Math.PI / 180;
  const phi = lat * radians;
  const lambda = lon * radians;
  const lambda0 = ((zone - 1) * 6 - 180 + 3) * radians;
  const n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const t = Math.tan(phi) ** 2;
  const c = ePrime * Math.cos(phi) ** 2;
  const A = Math.cos(phi) * (lambda - lambda0);
  const m = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi)
    - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  const east = k0 * n * (A + (1 - t + c) * A ** 3 / 6 + (5 - 18 * t + t ** 2 + 72 * c - 58 * ePrime) * A ** 5 / 120) + 500000;
  let northing = k0 * (m + n * Math.tan(phi) * (A ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * A ** 4 / 24 + (61 - 58 * t + t ** 2 + 600 * c - 330 * ePrime) * A ** 6 / 720));
  if (!north) northing += 10_000_000;
  return [east, northing];
}

function selectionDate(now = new Date()) {
  const start = new Date(now);
  start.setUTCFullYear(start.getUTCFullYear() - 2);
  return `${start.toISOString()}/${now.toISOString()}`;
}

/** Finds the clearest recent Sentinel-2 L2A scene with a public true-colour COG. */
export async function findSentinelScene(bbox, { now = new Date() } = {}) {
  const response = await fetch(EARTH_SEARCH, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collections: ['sentinel-2-l2a'], bbox, datetime: selectionDate(now), limit: 100,
      query: { 'eo:cloud_cover': { lt: 30 } },
    }),
  });
  if (!response.ok) throw new Error(`Sentinel scene search failed: HTTP ${response.status}`);
  const body = await response.json();
  const scenes = (body.features ?? []).map(feature => ({
    id: feature.id,
    acquired: feature.properties?.datetime,
    cloud: Number(feature.properties?.['eo:cloud_cover']),
    url: feature.assets?.visual?.href,
  })).filter(scene => scene.url && scene.acquired && Number.isFinite(scene.cloud));
  if (!scenes.length) throw new Error('no Sentinel-2 true-colour scene below 30% cloud cover was found for this area');
  // Cloud cover is the primary constraint; among equally clear scenes, prefer newer imagery.
  scenes.sort((a, b) => a.cloud - b.cloud || String(b.acquired).localeCompare(String(a.acquired)));
  return scenes[0];
}

function nativeMaxZoom(metres) {
  return Math.max(0, Math.round(Math.log2(156543.03392804097 / metres)));
}

/** Clips a remote or local Sentinel-style RGB GeoTIFF into an atomically written JPEG image source. */
export async function clipGeoTiff({ input, bbox, output, scene = {} }) {
  const tiff = /^https?:\/\//.test(input) ? await fromUrl(input) : await fromFile(input);
  const image = await tiff.getImage();
  if (image.getSamplesPerPixel() < 3) throw new Error('imagery must contain red, green and blue bands');
  const [originX, originY] = image.getOrigin();
  const [resolutionX, resolutionY] = image.getResolution();
  const { zone, north } = utmForEpsg(image.getGeoKeys().ProjectedCSTypeGeoKey);
  const [west, south, east, northLat] = bbox;
  const [minX, minY] = lonLatToUtm(west, south, { zone, north });
  const [maxX, maxY] = lonLatToUtm(east, northLat, { zone, north });
  const x0 = Math.max(0, Math.floor((minX - originX) / resolutionX));
  const x1 = Math.min(image.getWidth(), Math.ceil((maxX - originX) / resolutionX));
  const y0 = Math.max(0, Math.floor((maxY - originY) / resolutionY));
  const y1 = Math.min(image.getHeight(), Math.ceil((minY - originY) / resolutionY));
  const width = x1 - x0;
  const height = y1 - y0;
  if (width <= 0 || height <= 0) throw new Error('requested area is outside the imagery coverage');
  if (width * height > MAX_PIXELS) throw new Error(`imagery area has ${(width * height / 1e6).toFixed(1)} million pixels; choose a smaller region`);
  const pixels = await image.readRasters({ window: [x0, y0, x1, y1], interleave: true, samples: [0, 1, 2] });
  await mkdir(dirname(output), { recursive: true });
  const temporary = `${output}.part`;
  await sharp(Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength), { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 88, chromaSubsampling: '4:2:0' }).toFile(temporary);
  const checked = await sharp(temporary).metadata();
  if (checked.width !== width || checked.height !== height) throw new Error('generated satellite image failed validation');
  await rename(temporary, output);
  const size = (await stat(output)).size;
  return {
    file: output,
    bytes: size,
    resolution: Math.abs(resolutionX),
    maxzoom: nativeMaxZoom(Math.abs(resolutionX)),
    acquired: scene.acquired ?? new Date().toISOString(),
    source: scene.id ?? input,
    attribution: 'Contains modified Copernicus Sentinel data',
  };
}

export async function installSentinelImage({ mapsDir, id, bbox, onProgress = () => undefined }) {
  onProgress({ fetched: 0, total: 1 });
  const scene = await findSentinelScene(bbox);
  const file = `satellite/${id}.jpg`;
  const satellite = await clipGeoTiff({ input: scene.url, bbox, output: join(mapsDir, file), scene });
  onProgress({ fetched: 1, total: 1 });
  return { ...satellite, file, format: 'image' };
}

/** Import a properly georeferenced RGB GeoTIFF (aerial or UAV orthomosaic included). */
export async function importGeoTiffImage({ mapsDir, id, bbox, input, acquired, source, attribution = 'User-provided imagery' }) {
  const file = `satellite/${id}.jpg`;
  const satellite = await clipGeoTiff({
    input, bbox, output: join(mapsDir, file),
    scene: { acquired: acquired ?? new Date().toISOString(), id: source ?? input },
  });
  return { ...satellite, file, format: 'image', attribution };
}

/** An intentionally conservative JPEG estimate, after selecting the actual scene metadata. */
export async function estimateSentinelImage(bbox) {
  const scene = await findSentinelScene(bbox);
  const [west, south, east, north] = bbox;
  const latitude = (south + north) / 2 * Math.PI / 180;
  const metresWide = (east - west) * 111320 * Math.cos(latitude);
  const metresHigh = (north - south) * 110574;
  const pixels = Math.ceil(metresWide / 10) * Math.ceil(metresHigh / 10);
  return {
    bytes: Math.max(16_000, Math.ceil(pixels * 1.2)), resolution: 10, maxzoom: nativeMaxZoom(10),
    acquired: scene.acquired, source: scene.id, cloud: scene.cloud,
  };
}
