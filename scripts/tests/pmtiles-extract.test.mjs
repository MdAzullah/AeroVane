import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PMTiles, zxyToTileId } from 'pmtiles';
import { extract, fileSource, neededTileIds, readDirectory, writeArchive, writeDirectory } from '../maps/pmtiles-extract.mjs';

const WORLD = [-180, -85.05112878, 180, 85.05112878];

/** A synthetic archive: every tile z0..maxZoom holds "z/x/y" (row 0 tiles all share one "sea" tile). */
async function syntheticArchive(maxZoom) {
  const tiles = [];
  // Varied tile sizes, like real data, so large archives cannot squeeze their
  // whole directory into the 16 KiB root and must use leaf directories.
  let seed = 7;
  const padding = () => { seed = (seed * 16807) % 2147483647; return '.'.repeat(seed % 400); };
  for (let z = 0; z <= maxZoom; z += 1) {
    for (let x = 0; x < 2 ** z; x += 1) {
      for (let y = 0; y < 2 ** z; y += 1) {
        const sea = z > 0 && y === 0;
        tiles.push({ tileId: zxyToTileId(z, x, y), data: Buffer.from(sea ? 'sea' : `${z}/${x}/${y}|${padding()}`), key: sea ? 'sea' : undefined });
      }
    }
  }
  tiles.sort((a, b) => a.tileId - b.tileId);
  const archive = writeArchive(tiles, {
    metadata: { name: 'synthetic', vector_layers: [] }, tileCompression: 1, tileType: 1,
    minZoom: 0, maxZoom, bounds: WORLD, centerZoom: 0,
  });
  const dir = await mkdtemp(join(tmpdir(), 'pmtiles-test-'));
  const path = join(dir, 'source.pmtiles');
  await writeFile(path, archive);
  return { path, archive };
}

/** The official pmtiles reader over an in-memory archive. */
function officialReader(buffer) {
  const bytes = new Uint8Array(buffer);
  return new PMTiles({
    getKey: () => 'memory',
    getBytes: async (offset, length) => ({ data: bytes.slice(offset, offset + length).buffer }),
  });
}

const text = async (reader, z, x, y) => {
  const tile = await reader.getZxy(z, x, y);
  return tile ? Buffer.from(tile.data).toString().split('|')[0] : undefined;
};

test('directories round-trip, including run lengths and gaps', () => {
  const entries = [
    { tileId: 0, offset: 0, length: 10, runLength: 1 },
    { tileId: 1, offset: 10, length: 5, runLength: 3 },
    { tileId: 9, offset: 0, length: 10, runLength: 1 },
    { tileId: 42, offset: 15, length: 7, runLength: 0 },
  ];
  assert.deepEqual(readDirectory(writeDirectory(entries)), entries);
});

test('written archives are readable by the official pmtiles library', async () => {
  const { archive } = await syntheticArchive(4);
  const reader = officialReader(archive);
  const header = await reader.getHeader();
  assert.equal(header.maxZoom, 4);
  assert.equal(await text(reader, 3, 5, 6), '3/5/6');
  assert.equal(await text(reader, 4, 9, 0), 'sea');
});

test('extract keeps exactly the tiles inside the box', async () => {
  const { path } = await syntheticArchive(6);
  const source = fileSource(path);
  // Roughly central Europe.
  const bbox = [5, 45, 15, 55];
  const result = await extract(source, { bbox, maxzoom: 6 });
  await source.close();
  const reader = officialReader(result.archive);
  assert.equal(result.tiles, neededTileIds(bbox, 0, 6).length);
  assert.equal(await text(reader, 0, 0, 0), '0/0/0');
  assert.equal(await text(reader, 6, 33, 21), '6/33/21'); // inside the box
  assert.equal(await text(reader, 6, 0, 40), undefined); // far outside
  const header = await reader.getHeader();
  assert.deepEqual([header.minLon, header.minLat, header.maxLon, header.maxLat].map(v => Math.round(v)), bbox);
});

test('a maximum zoom below the source is honoured', async () => {
  const { path } = await syntheticArchive(5);
  const source = fileSource(path);
  const result = await extract(source, { maxzoom: 3 });
  await source.close();
  const reader = officialReader(result.archive);
  assert.equal((await reader.getHeader()).maxZoom, 3);
  assert.equal(await text(reader, 3, 7, 7), '3/7/7');
  assert.equal(await text(reader, 4, 0, 0), undefined);
});

test('large archives get leaf directories and still read correctly', async () => {
  const { path, archive } = await syntheticArchive(8);
  const reader = officialReader(archive);
  assert.ok((await reader.getHeader()).leafDirectoryLength > 0, 'expected leaf directories');
  assert.equal(await text(reader, 8, 200, 100), '8/200/100');
  const source = fileSource(path);
  const result = await extract(source, { bbox: [-10, 35, 30, 60], maxzoom: 8 });
  await source.close();
  assert.equal(await text(officialReader(result.archive), 8, 140, 85), '8/140/85');
});

test('dry run reports the size without building an archive', async () => {
  const { path } = await syntheticArchive(4);
  const source = fileSource(path);
  const result = await extract(source, { maxzoom: 4, dryRun: true });
  await source.close();
  assert.equal(result.archive, undefined);
  assert.equal(result.tiles, (4 ** 5 - 1) / 3);
  assert.ok(result.bytes > 0);
});
