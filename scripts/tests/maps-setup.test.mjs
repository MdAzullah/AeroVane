import assert from 'node:assert/strict';
import { mkdtemp, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { zxyToTileId } from 'pmtiles';
import { fileSource, writeArchive } from '../maps/pmtiles-extract.mjs';

test('saveExtract creates sub-folders in a fresh maps folder (regions/, terrain/)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maps-setup-'));
  process.env.AEROVANE_MAPS_DIR = join(dir, 'maps');
  const { saveExtract } = await import(`../maps/setup.mjs?fresh=${Date.now()}`);
  const archive = writeArchive([{ tileId: zxyToTileId(0, 0, 0), data: Buffer.from('tile') }], {
    tileCompression: 1, tileType: 1, minZoom: 0, maxZoom: 0, bounds: [-180, -85, 180, 85], centerZoom: 0,
  });
  await writeFile(join(dir, 'source.pmtiles'), archive);
  const source = fileSource(join(dir, 'source.pmtiles'));
  const saved = await saveExtract(source, { maxzoom: 0 }, 'terrain/test.pmtiles');
  await source.close();
  assert.equal(saved.path, join(dir, 'maps', 'terrain', 'test.pmtiles'));
  assert.ok((await stat(saved.path)).size > 0);
  await assert.rejects(stat(`${saved.path}.part`), 'the temporary .part file must be renamed away');
});
