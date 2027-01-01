#!/usr/bin/env node
/**
 * npm run maps:setup [-- --force] [-- --build 20261029]
 *
 * Downloads the offline world map (Protomaps basemap, zoom 0-7, ~191 MB) into
 * maps/world.pmtiles, the label fonts and icon sprites the offline style needs
 * into maps/assets/, and records the source build in maps/manifest.json.
 * Protomaps keeps daily builds for about two months, so the manifest's build is
 * reused while it exists; otherwise the newest build with the same basemap
 * schema (major version) is taken, so the bundled style keeps working.
 */
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extract, fileSource, inspect, urlSource } from './pmtiles-extract.mjs';

export const MAPS_DIR = resolve(process.env.AEROVANE_MAPS_DIR || join(import.meta.dirname, '..', '..', 'maps'));
export const BUILDS_URL = 'https://build-metadata.protomaps.dev/builds.json';
export const BUILD_URL = build => `https://build.protomaps.com/${build}.pmtiles`;
/** The bundled style (@protomaps/basemaps) targets this basemap schema major version. */
export const SCHEMA_MAJOR = '4';
// z7 is the practical worldwide baseline: one extra detail level is visible
// when users zoom into towns, while the archive remains small enough to ship.
const WORLD = { file: 'world.pmtiles', maxzoom: 7 };
/** Glyphs and sprites of @protomaps/basemaps (fonts: SIL OFL; sprites: MIT). */
const ASSETS_URL = 'https://protomaps.github.io/basemaps-assets';
export const FONT_STACKS = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic', 'Noto Sans Devanagari Regular v1'];
const SPRITES = ['light', 'dark'].flatMap(name => [`${name}.json`, `${name}.png`, `${name}@2x.json`, `${name}@2x.png`]);

/** Downloads fonts and sprites once; files already present are kept. */
export async function setupAssets({ concurrency = 6 } = {}) {
  const jobs = [
    ...FONT_STACKS.flatMap(stack => Array.from({ length: 256 }, (_, i) => `fonts/${stack}/${i * 256}-${i * 256 + 255}.pbf`)),
    ...SPRITES.map(file => `sprites/v4/${file}`),
  ];
  let done = 0;
  let bytes = 0;
  const worker = async () => {
    while (jobs.length) {
      const path = jobs.shift();
      const target = join(MAPS_DIR, 'assets', path);
      if (!(await stat(target).catch(() => null))) {
        const response = await fetch(`${ASSETS_URL}/${path.split('/').map(encodeURIComponent).join('/')}`);
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
        const data = Buffer.from(await response.arrayBuffer());
        await mkdir(join(target, '..'), { recursive: true });
        await writeFile(target, data);
        bytes += data.length;
      }
      done += 1;
      if (done % 64 === 0) process.stdout.write(`\rFonts and icons: ${done} files`);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  process.stdout.write(`\rFonts and icons: ${done} files (${(bytes / 1e6).toFixed(1)} MB new)\n`);
}

export async function readManifest() {
  try {
    return JSON.parse(await readFile(join(MAPS_DIR, 'manifest.json'), 'utf8'));
  } catch {
    return { schema: 1, build: null, basemapVersion: null, world: null, regions: [] };
  }
}

export async function writeManifest(manifest) {
  await mkdir(MAPS_DIR, { recursive: true });
  const path = join(MAPS_DIR, 'manifest.json');
  await writeFile(`${path}.part`, JSON.stringify(manifest, null, 2) + '\n');
  await rename(`${path}.part`, path);
}

/** The build to use: an explicit one, the manifest's if still published, else the newest compatible. */
export async function chooseBuild(requested, manifest) {
  if (requested) return requested;
  const response = await fetch(BUILDS_URL);
  if (!response.ok) throw new Error(`cannot list Protomaps builds: HTTP ${response.status}`);
  const builds = (await response.json()).filter(item => String(item.version).split('.')[0] === SCHEMA_MAJOR);
  if (!builds.length) throw new Error(`no published build with basemap schema v${SCHEMA_MAJOR}`);
  const keys = builds.map(item => item.key.replace(/\.pmtiles$/, ''));
  if (manifest.build && keys.includes(manifest.build)) return manifest.build;
  return keys.sort().at(-1);
}

/** Writes an extract atomically (.part then rename) and verifies it reads back. */
export async function saveExtract(source, options, file) {
  const path = join(MAPS_DIR, file);
  // Regions and terrain live in sub-folders (maps/regions, maps/terrain).
  await mkdir(dirname(path), { recursive: true });
  const result = await extract(source, options);
  await writeFile(`${path}.part`, result.archive);
  const check = fileSource(`${path}.part`);
  try {
    await inspect(check);
  } finally {
    await check.close();
  }
  await rename(`${path}.part`, path);
  return { path, bytes: result.bytes, tiles: result.tiles };
}

export function progressPrinter(label) {
  let lastPercent = -1;
  return ({ fetched, total }) => {
    const percent = Math.floor((fetched / total) * 100);
    if (percent === lastPercent) return;
    lastPercent = percent;
    process.stdout.write(`\r${label}: ${percent}% of ${(total / 1e6).toFixed(1)} MB`);
    if (percent === 100) process.stdout.write('\n');
  };
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const buildIndex = args.indexOf('--build');
  const manifest = await readManifest();
  const build = await chooseBuild(buildIndex >= 0 ? args[buildIndex + 1] : null, manifest);
  await setupAssets();
  const existing = await stat(join(MAPS_DIR, WORLD.file)).catch(() => null);
  if (existing && manifest.world?.build === build && !force) {
    console.log(`World map is up to date (Protomaps build ${build}, ${(existing.size / 1e6).toFixed(1)} MB). Use --force to download again.`);
    return;
  }
  const source = urlSource(BUILD_URL(build));
  const { metadata } = await inspect(source);
  const plan = await extract(source, { maxzoom: WORLD.maxzoom, dryRun: true });
  console.log(`Offline world map: Protomaps build ${build} (basemap v${metadata.version}), zoom 0-${WORLD.maxzoom}, ${plan.tiles} tiles, about ${(plan.bytes / 1e6).toFixed(0)} MB.`);
  const saved = await saveExtract(source, {
    maxzoom: WORLD.maxzoom, onProgress: progressPrinter('Downloading'),
    extraMetadata: { 'aerovane:build': build, 'aerovane:extract': `world z0-${WORLD.maxzoom}` },
  }, WORLD.file);
  await rm(join(MAPS_DIR, `${WORLD.file}.part`), { force: true });
  await writeManifest({
    ...manifest, schema: 1, build, basemapVersion: metadata.version,
    world: { file: WORLD.file, maxzoom: WORLD.maxzoom, bytes: saved.bytes, build, created: new Date().toISOString() },
    regions: manifest.regions ?? [],
  });
  console.log(`Saved ${saved.path} (${(saved.bytes / 1e6).toFixed(1)} MB). Map data © OpenStreetMap contributors, Protomaps.`);
}

// pathToFileURL: a plain file:// prefix never matches on Windows or in folders with spaces.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(`maps:setup failed: ${error.message}`);
    process.exitCode = 1;
  });
}
