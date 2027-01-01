import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

/** Runs the real service worker with an in-memory cache and a network that can be cut. */
async function startWorker() {
  const stores = new Map();
  const keyOf = request => typeof request === 'string' ? request : request.url;
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      match: async request => { const hit = store.get(keyOf(request)); return hit && Object.defineProperty(new Response(hit.body, { headers: hit.headers }), 'url', { value: hit.url }); },
      put: async (request, response) => { assert.notEqual(response.status, 206); store.set(keyOf(request), { url: response.url, body: await response.arrayBuffer(), headers: [...response.headers] }); },
      keys: async () => [...store.keys()].map(url => ({ url })),
      delete: async request => store.delete(keyOf(request)),
    };
  };
  const network = { online: true, requests: [], status: 200, files: {} };
  const background = [];
  const listeners = {};
  const context = vm.createContext({
    URL, Response, Set, Promise, console,
    self: { __WB_MANIFEST: [], location: { origin: 'http://127.0.0.1:4173' }, registration: { scope: 'http://127.0.0.1:4173/' }, addEventListener: (type, listener) => { listeners[type] = listener; } },
    caches: { open, match: async () => undefined, keys: async () => [...stores.keys()], delete: async name => stores.delete(name) },
    fetch: async input => {
      const request = typeof input === 'string' ? { url: input } : input;
      if (!network.online) throw new TypeError('Failed to fetch');
      network.requests.push(request.url);
      const response = new Response(network.files[request.url] ?? `body of ${request.url}`, { status: network.status, headers: { 'content-range': 'bytes 0-9/100' } });
      const withUrl = item => { const clone = item.clone.bind(item); return Object.defineProperties(item, { url: { value: request.url }, clone: { value: () => withUrl(clone()) } }); };
      return withUrl(response);
    },
  });
  vm.runInContext(await readFile(new URL('../root-service-worker.js', import.meta.url), 'utf8'), context);
  const get = (url, headers = {}) => {
    let answer;
    listeners.fetch({ request: { url, method: 'GET', mode: 'cors', headers: new Headers(headers) }, respondWith: value => { answer = value; }, waitUntil: work => background.push(work) });
    return answer;
  };
  return { get, network, settled: () => Promise.all(background) };
}

const tile = version => `https://tiles.openfreemap.org/planet/${version}/14/2620/6332.pbf`;

test('a street-map tile seen online opens offline, even after the weekly map update', async () => {
  const { get, network } = await startWorker();
  await get(tile('20261220_pt'));
  await get(tile('20261220_pt'));
  assert.equal(network.requests.length, 1, 'the second view comes from the cache');
  await get(tile('20261227_pt'));
  assert.equal(network.requests.length, 2, 'a new map version is fetched');
  network.online = false;
  assert.match(await (await get(tile('20270103_pt'))).text(), /20261227_pt/);
  await assert.rejects(get(tile('20270103_pt').replace('2620', '1')), /Failed to fetch/);
});

test('pieces of local map archives open when the local server cannot be reached', async () => {
  const { get, network } = await startWorker();
  const url = 'http://127.0.0.1:4173/maps/world.pmtiles';
  network.status = 206;
  await get(url, { range: 'bytes=0-9' });
  network.online = false;
  const saved = await get(url, { range: 'bytes=0-9' });
  assert.equal(saved.status, 206);
  assert.equal(saved.headers.get('content-range'), 'bytes 0-9/100');
  assert.equal((await get(url, { range: 'bytes=10-19' })).status, 404);
});

test('the whole world map is kept, so a place never opened also works without the local server', async () => {
  const { get, network, settled } = await startWorker();
  const maps = 'http://127.0.0.1:4173/maps';
  network.files[`${maps}/manifest.json`] = JSON.stringify({ world: { file: 'world.pmtiles', bytes: 10 } });
  network.files[`${maps}/world.pmtiles`] = '0123456789';
  await get(`${maps}/manifest.json`);
  await settled();
  network.online = false;
  const piece = await get(`${maps}/world.pmtiles`, { range: 'bytes=3-5' });
  assert.equal(piece.status, 206);
  assert.equal(piece.headers.get('content-range'), 'bytes 3-5/10');
  assert.equal(await piece.text(), '345');
  assert.equal(await (await get(`${maps}/world.pmtiles`, { range: 'bytes=8-99' })).text(), '89');
  assert.equal((await get(`${maps}/assets/fonts/Noto%20Sans%20Regular/0-255.pbf`)).status, 200);
});
