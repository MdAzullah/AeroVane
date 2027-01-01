import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../serve-aerovane.mjs', import.meta.url));

async function freePort() {
  return new Promise(resolve => {
    const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}

/** Serves a temp site plus a temp maps folder holding a 1000-byte map file. */
async function startServer(t) {
  const dir = await mkdtemp(join(tmpdir(), 'serve-test-'));
  const site = join(dir, 'site');
  const maps = join(dir, 'maps');
  await mkdir(site);
  await mkdir(maps);
  await writeFile(join(site, 'index.html'), '<!doctype html><title>t</title>');
  await writeFile(join(dir, 'secret.txt'), 'outside both roots');
  const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
  await writeFile(join(maps, 'world.pmtiles'), bytes);
  await writeFile(join(maps, 'smart-offline.json'), '{}');
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER, '--directory', site, '--port', String(port)], {
    env: { ...process.env, AEROVANE_MAPS_DIR: maps }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  await new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => { if (String(chunk).includes('available')) resolve(); });
    child.on('exit', code => reject(new Error(`server exited ${code}`)));
  });
  return { base: `http://127.0.0.1:${port}`, bytes };
}

test('serves byte ranges of map files (PMTiles needs them)', async t => {
  const { base, bytes } = await startServer(t);
  const response = await fetch(`${base}/maps/world.pmtiles`, { headers: { Range: 'bytes=100-199' } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes 100-199/1000');
  assert.equal(response.headers.get('content-type'), 'application/vnd.pmtiles');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes.subarray(100, 200));
});

test('handles open-ended and suffix ranges', async t => {
  const { base, bytes } = await startServer(t);
  const tail = await fetch(`${base}/maps/world.pmtiles`, { headers: { Range: 'bytes=990-' } });
  assert.equal(tail.headers.get('content-range'), 'bytes 990-999/1000');
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), bytes.subarray(990));
  const suffix = await fetch(`${base}/maps/world.pmtiles`, { headers: { Range: 'bytes=-10' } });
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), bytes.subarray(990));
});

test('rejects ranges outside the file with 416', async t => {
  const { base } = await startServer(t);
  const response = await fetch(`${base}/maps/world.pmtiles`, { headers: { Range: 'bytes=5000-6000' } });
  assert.equal(response.status, 416);
  assert.equal(response.headers.get('content-range'), 'bytes */1000');
});

test('full responses advertise range support and maps are never cached', async t => {
  const { base } = await startServer(t);
  const response = await fetch(`${base}/maps/world.pmtiles`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('accept-ranges'), 'bytes');
  assert.equal(response.headers.get('content-length'), '1000');
  assert.match(response.headers.get('cache-control'), /no-cache/);
});

test('HEAD returns headers without a body', async t => {
  const { base } = await startServer(t);
  const response = await fetch(`${base}/maps/world.pmtiles`, { method: 'HEAD' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-length'), '1000');
  assert.equal((await response.arrayBuffer()).byteLength, 0);
});

test('the maps route cannot escape its folder', async t => {
  const { base } = await startServer(t);
  const response = await fetch(`${base}/maps/%2e%2e/secret.txt`);
  assert.ok([403, 404].includes(response.status), `status ${response.status}`);
  assert.notEqual(await response.text(), 'outside both roots');
});

test('keeps the record of places flown private and refuses foreign host names', async t => {
  const { base } = await startServer(t);
  assert.equal((await fetch(`${base}/maps/smart-offline.json`)).status, 404);
  const status = host => new Promise((resolve, reject) => get(`${base}/`, { headers: { Host: host } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject));
  assert.equal(await status('evil.example:4173'), 403);
  assert.equal(await status('localhost:4173'), 200);
});

test('map API refuses calls from other web sites and non-JSON posts', async t => {
  const { base } = await startServer(t);
  const foreign = await fetch(`${base}/api/maps/estimate`, {
    method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(foreign.status, 403);
  const form = await fetch(`${base}/api/maps/estimate`, {
    method: 'POST', headers: { Origin: base, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'bbox=1',
  });
  assert.equal(form.status, 415);
  const noOriginPost = await fetch(`${base}/api/maps/regions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(noOriginPost.status, 403);
  const foreignGet = await fetch(`${base}/api/maps/jobs/nope`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(foreignGet.status, 403);
  // Same-origin GETs carry no Origin header; job polling must still work.
  const sameOriginGet = await fetch(`${base}/api/maps/jobs/nope`);
  assert.equal(sameOriginGet.status, 404);
});

test('map API validates input before touching the network', async t => {
  const { base } = await startServer(t);
  const response = await fetch(`${base}/api/maps/estimate`, {
    method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox: [10, 10, 5, 5] }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /west\/south must be less/);
  const unknownJob = await fetch(`${base}/api/maps/jobs/does-not-exist`, { headers: { Origin: base } });
  assert.equal(unknownJob.status, 404);
});

test('the telemetry link is off unless asked for, and foreign pages cannot reach it', async t => {
  const { base } = await startServer(t);
  assert.equal((await fetch(`${base}/api/link`)).status, 404);
  const response = await fetch(`${base}/api/link`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{"mode":"gcs"}' });
  assert.equal(response.status, 403);
});
