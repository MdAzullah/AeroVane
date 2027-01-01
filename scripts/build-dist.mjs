import { createHash } from 'node:crypto';
import { cp, mkdir, rm, copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fingerprintQueries } from './fingerprint.mjs';
import { injectManifest } from '../apps/live-viewer/node_modules/workbox-build/build/index.js';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'dist');

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
// apps/portal/dev holds preview pages for development; they are not shipped.
await cp(resolve(root, 'apps/portal'), output, { recursive: true, filter: source => !source.includes('/apps/portal/dev') });
await fingerprintPortalAssets(output);
await cp(resolve(root, 'apps/live-viewer/dist'), resolve(output, 'live'), { recursive: true });
await cp(resolve(root, 'apps/saved-log-viewer'), resolve(output, 'logs'), {
  recursive: true,
  filter: source => !source.includes('/tests') && !source.endsWith('.ts') && !source.endsWith('/README.md'),
});
await copyFile(resolve(root, 'apps/portal/assets/sw-register.js'), resolve(output, 'logs/sw-register.js'));
// Servers before 2026-10-31 told browsers to keep these for a year; versioned URLs replace them.
await fingerprintQueries(resolve(output, 'logs'), { pages: ['index.html'], loaders: ['analysis-worker.js', 'main.js'] });
await writeReleaseManifest(output);
await copyFile(resolve(root, 'docs/USER_GUIDE.md'), resolve(output, 'USER_GUIDE.md'));
// USER_GUIDE.md links to the maps guide.
await copyFile(resolve(root, 'docs/MAPS.md'), resolve(output, 'MAPS.md'));
await injectManifest({
  swSrc: resolve(root, 'scripts/root-service-worker.js'),
  swDest: resolve(output, 'sw.js'),
  globDirectory: output,
  globPatterns: ['**/*.{css,html,js,json,png,svg,wasm,webmanifest,woff,woff2,xml}'],
  globIgnores: ['sw.js', 'workbox-*.js'],
  maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
});

console.log(`AeroVane production package created at ${output}`);

async function writeReleaseManifest(dir) {
  const assets = ['index.html', 'live/index.html', 'logs/index.html', 'logs/map-runtime.js', 'logs/map-gl.js'];
  const hashes = Object.fromEntries(await Promise.all(assets.map(async asset => [asset, createHash('sha256').update(await readFile(join(dir, asset))).digest('hex')])));
  const buildId = createHash('sha256').update(JSON.stringify(hashes)).digest('hex').slice(0, 16);
  await writeFile(join(dir, 'release.json'), `${JSON.stringify({ buildId, assets: hashes })}\n`);
}

/**
 * The server caches content-hashed files forever, so portal assets get a hash
 * in their name (portal.css -> portal.1a2b3c4d.css) and every reference is
 * rewritten. Files are renamed leaves-first, so sky.js imports the hashed
 * aircraft.js and its own hash changes when aircraft.js does.
 */
async function fingerprintPortalAssets(dir) {
  const assets = join(dir, 'assets');
  const renamed = new Map();
  let pending = (await readdir(assets)).filter(name => /\.(?:js|css)$/.test(name));
  while (pending.length) {
    const sources = new Map(await Promise.all(pending.map(async name => [name, await readFile(join(assets, name), 'utf8')])));
    const ready = pending.filter(name => !pending.some(other => other !== name && sources.get(name).includes(`./${other}`)));
    if (!ready.length) throw new Error(`circular asset references: ${pending.join(', ')}`);
    for (const name of ready) {
      let text = sources.get(name);
      for (const [from, to] of renamed) text = text.replaceAll(`./${from}`, `./${to}`);
      const hash = createHash('sha256').update(text).digest('hex').slice(0, 8);
      const hashed = name.replace(/\.(js|css)$/, `.${hash}.$1`);
      await writeFile(join(assets, hashed), text);
      await rm(join(assets, name));
      renamed.set(name, hashed);
    }
    pending = pending.filter(name => !ready.includes(name));
  }
  const indexPath = join(dir, 'index.html');
  let html = await readFile(indexPath, 'utf8');
  for (const [from, to] of renamed) html = html.replaceAll(`./assets/${from}`, `./assets/${to}`);
  await writeFile(indexPath, html);
}
