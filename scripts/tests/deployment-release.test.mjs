import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const hash = text => createHash('sha256').update(text).digest('hex');

test('the production release manifest identifies the exact critical map assets', async () => {
  const release = JSON.parse(await readFile(resolve(root, 'dist/release.json'), 'utf8'));
  assert.match(release.buildId, /^[0-9a-f]{16}$/);
  for (const [asset, expected] of Object.entries(release.assets)) {
    assert.equal(hash(await readFile(resolve(root, 'dist', asset))), expected, asset);
  }
});

test('the service worker keeps content-versioned assets as distinct cache keys', async () => {
  const worker = await readFile(resolve(root, 'scripts/root-service-worker.js'), 'utf8');
  assert.match(worker, /caches\.open\(PRECACHE\)\.then\(cache => cache\.match\(request\)\)\.then\(response => response \|\| fetch\(request\)\)/);
});
