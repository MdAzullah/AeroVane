import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');

test('generated Log Analyzer map runtime exposes the protocol registration API', async () => {
  const [entry, runtime] = await Promise.all([
    readFile(resolve(root, 'apps/saved-log-viewer/map-entry.ts'), 'utf8'),
    readFile(resolve(root, 'apps/saved-log-viewer/map-runtime.js'), 'utf8'),
  ]);
  assert.match(entry, /registerMapProtocols/);
  assert.match(runtime, /registerMapProtocols:/);
});
