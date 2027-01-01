/**
 * Private, local-only Smart Offline Maps state.
 * The browser sends only bounded geographic boxes and preferences; flight logs
 * and telemetry samples never leave the local AeroVane server.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BUILDS_URL, MAPS_DIR, chooseBuild, readManifest, writeManifest } from './setup.mjs';
import { downloadRegion, updateAll } from './regions.mjs';

const STATE_FILE = join(MAPS_DIR, 'smart-offline.json');
const GRID = 0.02;
const MAX_USAGE = 200;
const MAX_QUEUE = 20;
const DEFAULTS = {
  consent: false,
  enabled: false,
  updates: false,
  wifiOnly: false,
  styles: { map: true, satellite: false, terrain: false },
  storageLimitBytes: 5_000_000_000,
  maxConcurrent: 1,
  cleanup: true,
  paused: false,
  updateIntervalMs: 86_400_000,
  lastUpdateCheck: null,
  lastSuccessfulUpdate: null,
  latestVersion: null,
  updateStatus: 'idle',
  lastUpdateError: null,
  networkStatus: 'unknown',
};

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function normalizeBbox(input) {
  if (!Array.isArray(input) || input.length !== 4 || !input.every(Number.isFinite)) throw new Error('bbox must be [west, south, east, north]');
  const [west, south, east, north] = input;
  if (west < -180 || east > 180 || south < -85.06 || north > 85.06 || west >= east || south >= north) throw new Error('bbox is outside the map');
  const snap = value => Math.round(value / GRID) * GRID;
  const box = [snap(west), snap(south), snap(east), snap(north)];
  return [Math.max(-180, box[0]), Math.max(-85.06, box[1]), Math.min(180, Math.max(box[2], box[0] + GRID)), Math.min(85.06, Math.max(box[3], box[1] + GRID))];
}

async function readState() {
  try {
    const saved = JSON.parse(await readFile(STATE_FILE, 'utf8'));
    return { ...DEFAULTS, ...saved, styles: { ...DEFAULTS.styles, ...(saved.styles ?? {}) }, usage: saved.usage ?? [], queue: saved.queue ?? [] };
  } catch {
    return { ...DEFAULTS, styles: { ...DEFAULTS.styles }, usage: [], queue: [] };
  }
}

async function saveState(state) {
  await mkdir(MAPS_DIR, { recursive: true });
  const part = `${STATE_FILE}.part`;
  await writeFile(part, JSON.stringify(state, null, 2) + '\n');
  await rename(part, STATE_FILE);
}

function covers(region, bbox) {
  return region.bbox[0] <= bbox[0] && region.bbox[1] <= bbox[1] && region.bbox[2] >= bbox[2] && region.bbox[3] >= bbox[3] && region.maxzoom >= 15;
}

function score(item, now = Date.now()) {
  const ageDays = Math.max(0, (now - Date.parse(item.lastAccessed)) / 86_400_000);
  return item.pinned ? 1_000_000 + item.visits * 100 : item.visits * 100 + (30 - Math.min(30, ageDays));
}

export async function configureSmartOffline(input = {}) {
  const state = await readState();
  state.consent = input.consent === true;
  state.enabled = input.enabled === true && state.consent;
  state.updates = input.updates === true && state.consent;
  state.wifiOnly = input.wifiOnly === true;
  state.cleanup = input.cleanup !== false;
  state.paused = input.paused === true;
  state.maxConcurrent = clamp(Math.round(Number(input.maxConcurrent) || 1), 1, 2);
  state.storageLimitBytes = clamp(Number(input.storageLimitBytes) || DEFAULTS.storageLimitBytes, 500_000_000, 100_000_000_000);
  state.updateIntervalMs = clamp(Number(input.updateIntervalMs) || DEFAULTS.updateIntervalMs, 3_600_000, 30 * 86_400_000);
  state.styles = {
    map: input.styles?.map !== false,
    satellite: input.styles?.satellite === true,
    terrain: input.styles?.terrain === true,
  };
  await saveState(state);
  return publicState(state);
}

export async function recordUsage(input = {}) {
  const bbox = normalizeBbox(input.bbox);
  const state = await readState();
  if (!state.consent) return publicState(state); // places flown are recorded only with consent
  const manifest = await readManifest();
  const key = bbox.join(',');
  const existing = state.usage.find(item => item.key === key);
  const now = new Date().toISOString();
  if (existing) {
    existing.visits += 1;
    existing.logs += input.log ? 1 : 0;
    existing.lastAccessed = now;
    existing.pinned ||= input.pinned === true;
  } else {
    state.usage.push({ key, bbox, visits: 1, logs: input.log ? 1 : 0, lastAccessed: now, pinned: input.pinned === true });
  }
  manifest.regions = (manifest.regions ?? []).map(region => covers(region, bbox) ? { ...region, lastAccessed: now } : region);
  await writeManifest(manifest);
  state.usage.sort((a, b) => score(b) - score(a));
  state.usage = state.usage.slice(0, MAX_USAGE);
  await saveState(state);
  return publicState(state);
}

async function packageBytes(region) {
  return (region.bytes ?? 0) + (region.terrainBytes ?? 0) + (region.satellite?.bytes ?? 0);
}

async function evictIfNeeded(state, manifest) {
  if (!state.cleanup) return manifest;
  let total = 0;
  for (const region of manifest.regions ?? []) total += await packageBytes(region);
  if (total <= state.storageLimitBytes) return manifest;
  const removable = [...(manifest.regions ?? [])].filter(region => !region.pinned && region.automatic).sort((a, b) => (a.lastAccessed ?? '') < (b.lastAccessed ?? '') ? -1 : 1);
  for (const region of removable) {
    if (total <= state.storageLimitBytes) break;
    for (const file of [region.file, region.terrainFile, region.satellite?.file].filter(Boolean)) await rm(join(MAPS_DIR, file), { force: true });
    total -= await packageBytes(region);
    manifest.regions = manifest.regions.filter(item => item.id !== region.id);
  }
  await writeManifest(manifest);
  return manifest;
}

export async function queueUsageDownloads() {
  let state = await readState();
  // Browser APIs cannot reliably distinguish Wi-Fi from metered Ethernet here;
  // wifiOnly is therefore conservative until the host supplies that signal.
  if (!state.consent || !state.enabled || state.paused || state.wifiOnly) return publicState(state);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  let reachable = false;
  try { reachable = (await fetch(BUILDS_URL, { signal: controller.signal, cache: 'no-store' })).ok; } catch { reachable = false; } finally { clearTimeout(timer); }
  state.networkStatus = reachable ? 'ready' : 'waiting-internet';
  await saveState(state);
  if (!reachable) return publicState(state);
  await checkSmartUpdates();
  state = await readState();
  const manifest = await readManifest();
  for (const usage of state.usage.filter(item => item.pinned || item.visits >= 2)) {
    const existing = (manifest.regions ?? []).find(region => covers(region, usage.bbox));
    const covered = existing
      && (!state.styles.satellite || existing.satellite)
      && (!state.styles.terrain || existing.terrainFile);
    if (covered) continue;
    const jobKey = usage.key;
    if (state.queue.some(item => item.key === jobKey)) continue;
    if (state.queue.length >= MAX_QUEUE) break;
    state.queue.push({ key: jobKey, existingId: existing?.id, name: existing?.name ?? `Auto area ${usage.bbox[1].toFixed(2)},${usage.bbox[0].toFixed(2)}`, bbox: existing?.bbox ?? usage.bbox, attempts: 0, nextAttemptAt: 0, state: 'queued', created: new Date().toISOString() });
  }
  await saveState(state);
  void processSmartQueue();
  return publicState(state);
}

/** Check for a newer compatible Protomaps build once per day, then replace local packages atomically. */
export async function checkSmartUpdates({ force = false } = {}) {
  const state = await readState();
  if (!state.consent || (!state.updates && !force) || state.paused) return publicState(state);
  if (!force && state.lastUpdateCheck && Date.now() - Date.parse(state.lastUpdateCheck) < state.updateIntervalMs) return publicState(state);
  state.updateStatus = 'checking';
  state.lastUpdateError = null;
  state.lastUpdateCheck = new Date().toISOString();
  await saveState(state);
  try {
    const manifest = await readManifest();
    const latest = await chooseBuild(null, { ...manifest, build: null });
    const current = await readState();
    current.latestVersion = latest;
    if (latest === manifest.build) {
      current.updateStatus = 'up-to-date';
      await saveState(current);
      return publicState(current);
    }
    current.updateStatus = 'available';
    await saveState(current);
    if (!current.updates && !force) return publicState(current);
    const updated = await updateAll();
    const completed = await readState();
    completed.lastSuccessfulUpdate = new Date().toISOString();
    completed.latestVersion = updated.build;
    completed.updateStatus = 'completed';
    await saveState(completed);
    return publicState(completed);
  } catch (error) {
    const failed = await readState();
    failed.updateStatus = 'failed';
    failed.lastUpdateError = error instanceof Error ? error.message : String(error);
    await saveState(failed);
    return publicState(failed);
  }
}

let processing = false;
export async function processSmartQueue() {
  if (processing) return;
  processing = true;
  try {
    const state = await readState();
    if (!state.consent || !state.enabled || state.paused) return;
    const job = state.queue.find(item => item.state === 'queued' && item.nextAttemptAt <= Date.now());
    if (!job) return;
    job.state = 'running';
    await saveState(state);
    try {
      await evictIfNeeded(state, await readManifest());
      const manifest = await readManifest();
      const existing = manifest.regions?.find(region => region.id === job.existingId);
      if (existing && state.styles.satellite && !state.styles.terrain && !existing.satellite) {
        const { installSatelliteForRegion } = await import('./regions.mjs');
        await installSatelliteForRegion(existing.id, { onProgress: progress => { job.fetched = progress.fetched; job.total = progress.total; } });
      } else {
        await downloadRegion({ name: job.name, bbox: job.bbox, maxzoom: 15, includeTerrain: state.styles.terrain, includeSatellite: state.styles.satellite, automatic: true, onProgress: progress => { job.fetched = progress.fetched; job.total = progress.total; } });
      }
      const next = await readState();
      next.queue = next.queue.filter(item => item.key !== job.key);
      await saveState(next);
    } catch (error) {
      const next = await readState();
      const failed = next.queue.find(item => item.key === job.key);
      if (failed) {
        failed.state = 'queued';
        failed.attempts += 1;
        failed.error = error.message;
        failed.nextAttemptAt = Date.now() + Math.min(3_600_000, 2 ** failed.attempts * 5_000);
        if (failed.attempts >= 6) failed.state = 'failed';
      }
      await saveState(next);
    }
  } finally {
    processing = false;
  }
}

export async function getSmartState() {
  return publicState(await readState());
}

function publicState(state) {
  return { ...state, usage: state.usage.map(item => ({ ...item, score: Math.round(score(item)) })) };
}
