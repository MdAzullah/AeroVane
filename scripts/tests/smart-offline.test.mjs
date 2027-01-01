import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('smart offline usage is quantized and persists privately', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aerovane-smart-'));
  process.env.AEROVANE_MAPS_DIR = join(dir, 'maps');
  const smart = await import(`../maps/smart-offline.mjs?test=${Date.now()}`);
  const refused = await smart.recordUsage({ bbox: [-122.425, 37.77, -122.405, 37.79], log: true });
  assert.equal(refused.usage.length, 0, 'nothing is recorded without consent');
  await smart.configureSmartOffline({ consent: true });
  const first = await smart.recordUsage({ bbox: [-122.425, 37.77, -122.405, 37.79], log: true });
  const second = await smart.recordUsage({ bbox: [-122.424, 37.771, -122.404, 37.791] });
  assert.equal(first.usage.length, 1);
  assert.equal(second.usage.length, 1);
  assert.equal(second.usage[0].visits, 2);
  assert.equal(second.usage[0].logs, 1);
  const state = await smart.configureSmartOffline({ enabled: true, styles: { map: true } });
  assert.equal(state.consent, false);
  assert.equal(state.enabled, false);
  await rm(dir, { recursive: true, force: true });
});
