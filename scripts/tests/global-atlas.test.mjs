import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { PMTiles } from 'pmtiles';
import sharp from 'sharp';
import { MAPS_DIR, readManifest } from '../maps/setup.mjs';
import { fileSource, inspect } from '../maps/pmtiles-extract.mjs';

test('installed global Satellite and Terrain atlases are real PMTiles coverage', async t => {
  const manifest = await readManifest();
  if (!manifest.worldSatellite || !manifest.worldTerrain) return t.skip('no world atlases installed (maps/ is not versioned)');
  for (const [atlas, type, maxzoom] of [[manifest.worldSatellite, 3, 6], [manifest.worldTerrain, 2, 5]]) {
    const path = join(MAPS_DIR, atlas.file);
    const file = await stat(path);
    assert.equal(file.size, atlas.bytes);
    const source = fileSource(path);
    const { header, metadata } = await inspect(source);
    await source.close();
    assert.equal(header.tileType, type);
    assert.equal(header.minZoom, 0);
    assert.equal(header.maxZoom, maxzoom);
    assert.equal(header.minLon, -180);
    assert.equal(header.maxLon, 180);
    assert.equal(metadata.source, atlas.source);
  }
});

test('satellite tiles keep the colours of the source image', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aerovane-atlas-'));
  try {
    const input = join(dir, 'world.png');
    await sharp({ create: { width: 512, height: 256, channels: 3, background: { r: 200, g: 120, b: 40 } } }).png().toFile(input);
    const script = new URL('../maps/global-atlas.mjs', import.meta.url);
    await writeFile(join(dir, 'manifest.json'), '{}');
    await promisify(execFile)(process.execPath, [script.pathname, '--satellite', input], { env: { ...process.env, AEROVANE_MAPS_DIR: dir } });
    const source = fileSource(join(dir, 'satellite/world-blue-marble.pmtiles'));
    const archive = new PMTiles({ getKey: () => 'test', getBytes: async (offset, length) => ({ data: Uint8Array.from(await source.read(offset, length)).buffer }) });
    const tile = await archive.getZxy(1, 1, 0);
    const { channels } = await sharp(Buffer.from(tile.data)).stats();
    await source.close();
    [200, 120, 40].forEach((expected, index) => assert.ok(Math.abs(channels[index].mean - expected) < 4, `channel ${index}: ${channels[index].mean}`));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
