#!/usr/bin/env node
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';

const directoryIndex = process.argv.indexOf('--directory');
const defaultDir = 'dist';
const root = resolve(directoryIndex >= 0 ? process.argv[directoryIndex + 1] : defaultDir);
const portIndex = process.argv.indexOf('--port');
const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4173;
const shouldOpen = process.argv.includes('--open');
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

const server = createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end('Bad request');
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
    // Map archives are replaced by maps:update, so they must always be revalidated.
    'Cache-Control': isMap || pathname.endsWith('/') || pathname.endsWith('.html') || pathname.endsWith('/sw.js') || pathname.endsWith('.webmanifest')
      ? 'no-cache, must-revalidate'
      : 'public, max-age=31536000, immutable',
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
