#!/usr/bin/env node
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, extname, join, normalize, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { createTelemetryLink } from './telemetry-link.mjs';

const directoryIndex = process.argv.indexOf('--directory');
const defaultDir = 'dist';
const root = resolve(directoryIndex >= 0 ? process.argv[directoryIndex + 1] : defaultDir);
const portIndex = process.argv.indexOf('--port');
// A hash mixes letters and digits; requiring both keeps names like ai-analysis.js out.
const HASHED_ASSET = /[.-](?=[A-Za-z_-]*\d)(?=[\d_-]*[A-Za-z])[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|png|svg|webp|wasm)$/;
const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4173;
const shouldOpen = process.argv.includes('--open');
// Opt-in, because it listens on the UDP port a GCS forwards to.
const withLink = process.argv.includes('--link');
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const OWN_ORIGINS = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
// Offline map archives live outside the build so rebuilds never delete them.
const mapsDir = resolve(process.env.AEROVANE_MAPS_DIR || join(import.meta.dirname, '..', 'maps'));

if (!existsSync(join(root, 'index.html'))) {
  console.error(`${root} does not contain index.html. Run \`npm run build\` first if serving ${defaultDir}.`);
  process.exit(1);
}

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/vnd.pmtiles',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/** Offline region downloads for the map pickers (/api/maps/...). */
const jobs = new Map();
const MAX_BODY = 16 * 1024;

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', chunk => {
      body += chunk;
      if (body.length > MAX_BODY) { reject(Object.assign(new Error('request too large'), { status: 413 })); request.destroy(); }
    });
    request.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); }
    });
    request.on('error', reject);
  });
}

/**
 * The server only listens on 127.0.0.1, but any web page could still post to
 * it, so every API call must come from this server's own pages (Origin) and
 * send JSON (which a foreign page cannot do without a CORS preflight this
 * server never answers). Answers the request and returns true when refused.
 */
function refusedApiCall(request, response) {
  // Browsers label every POST/DELETE with Origin; same-origin GETs carry none.
  // A GET only reads status, and without CORS headers a foreign page cannot read it.
  const origin = request.headers.origin;
  const changesState = request.method !== 'GET' && request.method !== 'HEAD';
  if (changesState ? !OWN_ORIGINS.includes(origin) : origin !== undefined && !OWN_ORIGINS.includes(origin)) {
    sendJson(response, 403, { error: 'forbidden origin' });
    return true;
  }
  if (request.method === 'POST' && !String(request.headers['content-type'] || '').startsWith('application/json')) {
    sendJson(response, 415, { error: 'JSON required' });
    return true;
  }
  return false;
}

const link = withLink ? createTelemetryLink() : null;

/** GET reads the telemetry link's state, POST changes where it listens. */
async function handleLinkApi(request, response) {
  if (refusedApiCall(request, response)) return;
  if (!link) return sendJson(response, 404, { error: 'telemetry link is off' });
  if (request.method === 'GET') return sendJson(response, 200, link.status());
  if (request.method !== 'POST') return sendJson(response, 405, { error: 'method not allowed' });
  try {
    sendJson(response, 200, link.configure(await readJson(request)));
  } catch (error) {
    sendJson(response, error.status || 500, { error: error.message });
  }
}

async function handleMapsApi(request, response, pathname) {
  if (refusedApiCall(request, response)) return;
  const regions = await import('./maps/regions.mjs');
  const smart = await import('./maps/smart-offline.mjs');
  try {
    if (request.method === 'POST' && pathname === '/api/maps/smart/config') {
      return sendJson(response, 200, await smart.configureSmartOffline(await readJson(request)));
    }
    if (request.method === 'POST' && pathname === '/api/maps/smart/usage') {
      const body = await readJson(request);
      return sendJson(response, 200, await smart.recordUsage(body));
    }
    if (request.method === 'POST' && pathname === '/api/maps/smart/tick') {
      await smart.queueUsageDownloads();
      return sendJson(response, 200, await smart.getSmartState());
    }
    if (request.method === 'POST' && pathname === '/api/maps/smart/updates') {
      const body = await readJson(request);
      return sendJson(response, 200, await smart.checkSmartUpdates({ force: body.force === true }));
    }
    if (request.method === 'GET' && pathname === '/api/maps/smart/status') {
      return sendJson(response, 200, await smart.getSmartState());
    }
    if (request.method === 'POST' && pathname === '/api/maps/estimate') {
      const { bbox, maxzoom } = await readJson(request);
      regions.validateBbox(bbox);
      return sendJson(response, 200, await regions.estimateRegion({ bbox, maxzoom }));
    }
    if (request.method === 'POST' && pathname === '/api/maps/regions') {
      const { name, bbox, maxzoom, includeTerrain, includeSatellite } = await readJson(request);
      regions.validateBbox(bbox);
      const id = Math.random().toString(36).slice(2, 10);
      const job = { id, state: 'running', fetched: 0, total: 0 };
      jobs.set(id, job);
      regions.downloadRegion({ name, bbox, maxzoom, includeTerrain: includeTerrain === true, includeSatellite: includeSatellite === true, onProgress: ({ fetched, total }) => Object.assign(job, { fetched, total }) })
        .then(region => Object.assign(job, { state: 'done', region }))
        .catch(error => Object.assign(job, { state: 'error', error: error.message }));
      return sendJson(response, 202, job);
    }
    const jobMatch = /^\/api\/maps\/jobs\/([a-z0-9]+)$/.exec(pathname);
    if (request.method === 'GET' && jobMatch) {
      const job = jobs.get(jobMatch[1]);
      return job ? sendJson(response, 200, job) : sendJson(response, 404, { error: 'no such job' });
    }
    const regionMatch = /^\/api\/maps\/regions\/([a-z0-9-]+)$/.exec(pathname);
    if (request.method === 'DELETE' && regionMatch) {
      return sendJson(response, 200, await regions.removeRegion(regionMatch[1]));
    }
    return sendJson(response, 404, { error: 'not found' });
  } catch (error) {
    return sendJson(response, error.status || 400, { error: error.message });
  }
}

const server = createServer((request, response) => {
  // A foreign site can point its own host name at 127.0.0.1 to read local data; only local names are served.
  if (!LOCAL_HOST.test(request.headers.host ?? '')) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end('Bad request');
    return;
  }

  if (pathname.startsWith('/api/maps/')) {
    handleMapsApi(request, response, pathname).catch(error => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (pathname === '/api/link') {
    handleLinkApi(request, response).catch(error => sendJson(response, 500, { error: error.message }));
    return;
  }

  // /maps/... is served from the maps folder; everything else from the site root.
  const isMap = pathname.startsWith('/maps/');
  const base = isMap ? mapsDir : root;
  const candidate = resolve(base, `.${normalize(isMap ? pathname.slice('/maps'.length) : pathname)}`);
  if (candidate !== base && !candidate.startsWith(`${base}${sep}`)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  // Holds the places flown; the pages read it through /api/maps/smart/status.
  if (isMap && basename(candidate).startsWith('smart-offline.json')) {
    response.writeHead(404).end('Not found');
    return;
  }

  let file = candidate;
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end('Not found');
    return;
  }

  const size = statSync(file).size;
  const headers = {
    'Content-Type': mimeTypes[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Accept-Ranges': 'bytes',
    // Only content-hashed names (sky.3f9a1c2e.js, index-CWP6Xunf.js) are safe to
    // cache forever; anything else must be revalidated or edits never show up.
    // Map archives are replaced by maps:update, so they are always revalidated.
    'Cache-Control': !isMap && HASHED_ASSET.test(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache, must-revalidate',
  };

  // PMTiles readers fetch byte ranges (single range per request, RFC 9110).
  const range = request.headers.range && /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    if (range[1] === '') {
      start = Math.max(0, size - Number(range[2]));
    } else {
      start = Number(range[1]);
      if (range[2] !== '') end = Math.min(size - 1, Number(range[2]));
    }
    if (start > end || start >= size) {
      response.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes' }).end();
      return;
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = String(end - start + 1);
  response.writeHead(status, headers);
  if (request.method === 'HEAD' || size === 0) {
    response.end();
    return;
  }
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => response.destroy());
  stream.pipe(response);
});

// Live telemetry for the Live Viewer. Stricter than the bridge: only this server's own pages.
server.on('upgrade', (request, socket, head) => {
  socket.on('error', () => socket.destroy());
  if (!link || request.url !== '/api/link/stream' || !LOCAL_HOST.test(request.headers.host ?? '') || !OWN_ORIGINS.includes(request.headers.origin)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  link.acceptWebSocket(request, socket, head);
});

server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is AeroVane already running?` : error.message);
  process.exit(error.code === 'EADDRINUSE' ? 98 : 1);
});

server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/`;
  console.log(`AeroVane is available at ${url}`);
  if (!shouldOpen) return;
  const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => console.log(`Open ${url} in your browser.`));
  child.unref();
});
