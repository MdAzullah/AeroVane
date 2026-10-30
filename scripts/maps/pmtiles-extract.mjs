/**
 * Cut a region (bounding box and zoom range) out of a PMTiles v3 archive,
 * local or remote, and write it as a new self-contained PMTiles archive.
 *
 * This is what `pmtiles extract` (the Go CLI) does, in plain Node so AeroVane
 * needs no extra binary. Remote archives are read with HTTP Range requests;
 * nearby tiles are fetched together, so a region costs a few requests, not
 * one per tile. Spec: https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
 */
import { open } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { bytesToHeader, readVarint, zxyToTileId } from 'pmtiles';

const HEADER_BYTES = 127;
/** The spec requires header + root directory to fit in the first 16 KiB. */
const ROOT_LIMIT = 16_384 - HEADER_BYTES;
const COMPRESSION_NONE = 1;
const COMPRESSION_GZIP = 2;
/** Merge byte ranges closer than this into one request; cap each request. */
const MERGE_GAP = 256 * 1024;
const MAX_REQUEST = 16 * 1024 * 1024;
const MAX_TILES = 4_000_000;
const USER_AGENT = 'AeroVane-maps/1.0 (+https://github.com/MdAzullah/AeroVane)';

/** Reads byte ranges from an http(s) URL. */
export function urlSource(url, { retries = 4 } = {}) {
  return {
    name: url,
    async read(offset, length) {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const response = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}`, 'User-Agent': USER_AGENT } });
          if (response.status !== 206 && !(response.status === 200 && offset === 0)) throw new Error(`HTTP ${response.status} for ${url}`);
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length < length && response.status === 206) throw new Error(`short read: ${bytes.length} of ${length} bytes`);
          return bytes.subarray(0, length);
        } catch (error) {
          if (attempt >= retries) throw error;
          await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
        }
      }
    },
  };
}

/** Reads byte ranges from a local file. */
export function fileSource(path) {
  let handle;
  return {
    name: path,
    async read(offset, length) {
      handle ??= await open(path, 'r');
      const buffer = new Uint8Array(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      return buffer.subarray(0, bytesRead);
    },
    async close() { await handle?.close(); },
  };
}

function decompress(bytes, compression) {
  if (compression === COMPRESSION_NONE || compression === 0) return bytes;
  if (compression === COMPRESSION_GZIP) return new Uint8Array(gunzipSync(bytes));
  throw new Error(`unsupported internal compression ${compression}`);
}

/** Decodes a serialized PMTiles directory into { tileId, offset, length, runLength } entries. */
export function readDirectory(bytes) {
  const position = { buf: bytes, pos: 0 };
  const count = readVarint(position);
  const entries = new Array(count);
  let lastId = 0;
  for (let i = 0; i < count; i += 1) {
    lastId += readVarint(position);
    entries[i] = { tileId: lastId, offset: 0, length: 0, runLength: 1 };
  }
  for (let i = 0; i < count; i += 1) entries[i].runLength = readVarint(position);
  for (let i = 0; i < count; i += 1) entries[i].length = readVarint(position);
  for (let i = 0; i < count; i += 1) {
    const value = readVarint(position);
    entries[i].offset = value === 0 && i > 0 ? entries[i - 1].offset + entries[i - 1].length : value - 1;
  }
  return entries;
}

function writeVarint(out, value) {
  while (value >= 0x80) {
    out.push((value % 0x80) | 0x80);
    value = Math.floor(value / 0x80);
  }
  out.push(value);
}

/** Serializes directory entries (the inverse of readDirectory). */
export function writeDirectory(entries) {
  const out = [];
  writeVarint(out, entries.length);
  let lastId = 0;
  for (const entry of entries) { writeVarint(out, entry.tileId - lastId); lastId = entry.tileId; }
  for (const entry of entries) writeVarint(out, entry.runLength);
  for (const entry of entries) writeVarint(out, entry.length);
  entries.forEach((entry, i) => {
    const contiguous = i > 0 && entry.offset === entries[i - 1].offset + entries[i - 1].length;
    writeVarint(out, contiguous ? 0 : entry.offset + 1);
  });
  return Uint8Array.from(out);
}

/** Tile x/y range covering a lon/lat box at zoom z (Web Mercator). */
function tileRange(bbox, z) {
  const n = 2 ** z;
  const lonToX = lon => Math.floor(((lon + 180) / 360) * n);
  const latToY = lat => {
    const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const rad = clamped * Math.PI / 180;
    return Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n);
  };
  const clamp = v => Math.max(0, Math.min(n - 1, v));
  const [west, south, east, north] = bbox;
  return { x0: clamp(lonToX(west)), x1: clamp(lonToX(east)), y0: clamp(latToY(north)), y1: clamp(latToY(south)) };
}

/** Sorted tile IDs needed for a bbox over a zoom range. */
export function neededTileIds(bbox, minzoom, maxzoom) {
  const ids = [];
  for (let z = minzoom; z <= maxzoom; z += 1) {
    const { x0, x1, y0, y1 } = tileRange(bbox, z);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) + ids.length > MAX_TILES) {
      throw new Error(`region too large: more than ${MAX_TILES.toLocaleString()} tiles; use a smaller box or a lower maximum zoom`);
    }
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) ids.push(zxyToTileId(z, x, y));
  }
  return ids.sort((a, b) => a - b);
}

/** First index in sorted `ids` with ids[i] >= value. */
function lowerBound(ids, value) {
  let low = 0;
  let high = ids.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (ids[mid] < value) low = mid + 1; else high = mid;
  }
  return low;
}

/**
 * Finds the source location of every needed tile.
 * Returns [{ tileId, offset, length }] sorted by tileId (offset relative to the tile data section).
 */
async function locateTiles(source, header, needed) {
  const found = [];
  const visit = async bytes => {
    const entries = readDirectory(decompress(bytes, header.internalCompression));
    const leaves = [];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const nextId = i + 1 < entries.length ? entries[i + 1].tileId : Infinity;
      if (entry.runLength === 0) {
        // Leaf directory covering [tileId, next entry's tileId).
        const first = lowerBound(needed, entry.tileId);
        if (first < needed.length && needed[first] < nextId) leaves.push(entry);
        continue;
      }
      const last = entry.tileId + entry.runLength;
      for (let k = lowerBound(needed, entry.tileId); k < needed.length && needed[k] < last; k += 1) {
        found.push({ tileId: needed[k], offset: entry.offset, length: entry.length });
      }
    }
    for (const leaf of leaves) {
      await visit(await source.read(header.leafDirectoryOffset + leaf.offset, leaf.length));
    }
  };
  await visit(await source.read(header.rootDirectoryOffset, header.rootDirectoryLength));
  return found.sort((a, b) => a.tileId - b.tileId);
}

/** Groups unique tile byte ranges into few, bounded requests. */
function planRequests(tiles) {
  const unique = [...new Map(tiles.map(tile => [tile.offset, tile])).values()].sort((a, b) => a.offset - b.offset);
  const requests = [];
  for (const tile of unique) {
    const current = requests.at(-1);
    const end = tile.offset + tile.length;
    if (current && tile.offset - current.end <= MERGE_GAP && end - current.start <= MAX_REQUEST) {
      current.end = Math.max(current.end, end);
      current.tiles.push(tile);
    } else {
      requests.push({ start: tile.offset, end, tiles: [tile] });
    }
  }
  return requests;
}

/** Builds root (+ leaf) directories so that header + root fit in 16 KiB. */
function buildDirectories(entries) {
  const root = gzipSync(writeDirectory(entries));
  if (root.length <= ROOT_LIMIT) return { root, leaves: new Uint8Array(0) };
  for (let leafSize = 4096; ; leafSize *= 2) {
    const leafChunks = [];
    const rootEntries = [];
    let offset = 0;
    for (let i = 0; i < entries.length; i += leafSize) {
      const chunk = entries.slice(i, i + leafSize);
      const bytes = gzipSync(writeDirectory(chunk));
      rootEntries.push({ tileId: chunk[0].tileId, offset, length: bytes.length, runLength: 0 });
      leafChunks.push(bytes);
      offset += bytes.length;
    }
    const rootBytes = gzipSync(writeDirectory(rootEntries));
    if (rootBytes.length <= ROOT_LIMIT) return { root: rootBytes, leaves: Buffer.concat(leafChunks) };
  }
}

function writeHeader(h) {
  const buffer = Buffer.alloc(HEADER_BYTES);
  buffer.write('PMTiles', 0, 'ascii');
  buffer.writeUInt8(3, 7);
  const u64 = (value, at) => buffer.writeBigUInt64LE(BigInt(value), at);
  u64(h.rootOffset, 8); u64(h.rootLength, 16); u64(h.metadataOffset, 24); u64(h.metadataLength, 32);
  u64(h.leafOffset, 40); u64(h.leafLength, 48); u64(h.dataOffset, 56); u64(h.dataLength, 64);
  u64(h.addressedTiles, 72); u64(h.tileEntries, 80); u64(h.tileContents, 88);
  buffer.writeUInt8(1, 96); // clustered: tile data is in tile-ID order
  buffer.writeUInt8(COMPRESSION_GZIP, 97);
  buffer.writeUInt8(h.tileCompression, 98);
  buffer.writeUInt8(h.tileType, 99);
  buffer.writeUInt8(h.minZoom, 100);
  buffer.writeUInt8(h.maxZoom, 101);
  const e7 = (value, at) => buffer.writeInt32LE(Math.round(value * 1e7), at);
  e7(h.minLon, 102); e7(h.minLat, 106); e7(h.maxLon, 110); e7(h.maxLat, 114);
  buffer.writeUInt8(h.centerZoom, 118);
  e7(h.centerLon, 119); e7(h.centerLat, 123);
  return buffer;
}

/**
 * Writes a PMTiles v3 archive. `tiles` must be sorted by tileId; tiles sharing
 * a `key` share one copy of their data (e.g. identical ocean tiles).
 */
export function writeArchive(tiles, { metadata = {}, tileCompression, tileType, minZoom, maxZoom, bounds, centerZoom }) {
  const placed = new Map();
  const chunks = [];
  let dataLength = 0;
  const entries = [];
  for (const tile of tiles) {
    const key = tile.key ?? tile.tileId;
    let offset = placed.get(key);
    if (offset === undefined) {
      offset = dataLength;
      placed.set(key, offset);
      chunks.push(tile.data);
      dataLength += tile.data.length;
    }
    const last = entries.at(-1);
    if (last && last.offset === offset && last.tileId + last.runLength === tile.tileId) last.runLength += 1;
    else entries.push({ tileId: tile.tileId, offset, length: tile.data.length, runLength: 1 });
  }
  const { root, leaves } = buildDirectories(entries);
  const meta = gzipSync(Buffer.from(JSON.stringify(metadata)));
  const rootOffset = HEADER_BYTES;
  const metadataOffset = rootOffset + root.length;
  const leafOffset = metadataOffset + meta.length;
  const dataOffset = leafOffset + leaves.length;
  const headerBytes = writeHeader({
    rootOffset, rootLength: root.length, metadataOffset, metadataLength: meta.length,
    leafOffset, leafLength: leaves.length, dataOffset, dataLength,
    addressedTiles: tiles.length, tileEntries: entries.length, tileContents: placed.size,
    tileCompression, tileType, minZoom, maxZoom,
    minLon: bounds[0], minLat: bounds[1], maxLon: bounds[2], maxLat: bounds[3],
    centerZoom, centerLon: (bounds[0] + bounds[2]) / 2, centerLat: (bounds[1] + bounds[3]) / 2,
  });
  return Buffer.concat([headerBytes, root, meta, leaves, ...chunks]);
}

/** Reads the source header and metadata. */
export async function inspect(source) {
  const bytes = await source.read(0, HEADER_BYTES);
  const header = bytesToHeader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const metadata = JSON.parse(new TextDecoder().decode(decompress(await source.read(header.jsonMetadataOffset, header.jsonMetadataLength), header.internalCompression)));
  return { header, metadata };
}

/**
 * Extracts a region. With `dryRun`, only reports what would be written.
 * Returns { tiles, bytes } and, unless dryRun, the archive as a Buffer.
 */
export async function extract(source, { bbox = [-180, -85.05112878, 180, 85.05112878], minzoom = 0, maxzoom, dryRun = false, onProgress, extraMetadata = {} } = {}) {
  const { header, metadata } = await inspect(source);
  if (header.specVersion !== 3) throw new Error(`unsupported PMTiles version ${header.specVersion}`);
  const minZoom = Math.max(minzoom, header.minZoom);
  const maxZoom = Math.min(maxzoom ?? header.maxZoom, header.maxZoom);
  const box = [
    Math.max(bbox[0], header.minLon), Math.max(bbox[1], header.minLat),
    Math.min(bbox[2], header.maxLon), Math.min(bbox[3], header.maxLat),
  ];
  const tiles = await locateTiles(source, header, neededTileIds(box, minZoom, maxZoom));
  const requests = planRequests(tiles);
  const dataBytes = requests.reduce((sum, request) => sum + request.tiles.reduce((s, tile) => s + tile.length, 0), 0);
  if (dryRun) return { tiles: tiles.length, bytes: dataBytes, header };

  // Download, then lay out tile data in tile-ID order with duplicates stored once.
  const content = new Map();
  let fetched = 0;
  for (const request of requests) {
    const bytes = await source.read(header.tileDataOffset + request.start, request.end - request.start);
    for (const tile of request.tiles) content.set(tile.offset, bytes.subarray(tile.offset - request.start, tile.offset - request.start + tile.length));
    fetched += request.end - request.start;
    onProgress?.({ fetched, total: requests.reduce((s, r) => s + r.end - r.start, 0) });
  }
  const archive = writeArchive(tiles.map(tile => ({ tileId: tile.tileId, data: content.get(tile.offset), key: tile.offset })), {
    metadata: { ...metadata, ...extraMetadata },
    tileCompression: header.tileCompression, tileType: header.tileType, minZoom, maxZoom, bounds: box,
    centerZoom: Math.min(maxZoom, Math.max(minZoom, header.centerZoom)),
  });
  return { tiles: tiles.length, bytes: archive.length, archive, header };
}
