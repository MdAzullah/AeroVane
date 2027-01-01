import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { MavDeckPage } from './helpers';

/**
 * Offline maps: with the internet unplugged (every request to another host is
 * aborted and navigator.onLine is false), both viewers must draw the local
 * PMTiles maps and must not even try to reach the internet.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MAPS_INSTALLED = existsSync(resolve(process.env.AEROVANE_MAPS_DIR ?? resolve(ROOT, 'maps'), 'manifest.json'));
const isLocal = (url: URL) => url.hostname === 'localhost' || url.hostname === '127.0.0.1';
/**
 * Not map traffic: the live viewer's default settings fetch a MAVLink dialect
 * from GitHub at startup (it falls back to the cached/bundled one offline).
 * Tracked separately; these tests are about the maps.
 */
const NOT_MAP_TRAFFIC = new Set(['raw.githubusercontent.com']);

/** Unplugs the internet for this page; returns the hosts it still tried to reach. */
async function goOffline(page: Page): Promise<Set<string>> {
  const attempts = new Set<string>();
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false }));
  await page.route(url => !isLocal(url), route => {
    attempts.add(new URL(route.request().url()).host);
    return route.abort('internetdisconnected');
  });
  return attempts;
}

async function openLiveMap(page: Page) {
  const mavdeck = new MavDeckPage(page);
  await mavdeck.goto();
  await mavdeck.startSimulator();
  await mavdeck.switchTab('Map');
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
}

test('the map readout follows the vehicle', async ({ page }) => {
  await goOffline(page);
  await openLiveMap(page);
  const readout = page.locator('.console-overlay', { hasText: 'Lat:' });
  const first = await readout.innerText();
  await expect.poll(() => readout.innerText()).not.toBe(first);
});

test('Fit keeps the launch point and the drone on the map until the user moves it', async ({ page }) => {
  await goOffline(page);
  await openLiveMap(page);
  const fit = page.getByTestId('map-fit-button');
  const metres = async () => {
    const [value, unit] = (await page.locator('.maplibregl-ctrl-scale').innerText()).split(/\s+/);
    return Number(value) * (unit === 'km' ? 1000 : 1);
  };
  await fit.click();
  await expect(fit).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(metres).toBeLessThanOrEqual(200);
  await expect(page.getByTitle('Auto-center: OFF')).toBeVisible();
  // The simulated drone flies on; it must stay inside the map.
  const canvas = (await page.locator('.maplibregl-canvas').boundingBox())!;
  for (let second = 0; second < 6; second += 1) {
    await page.waitForTimeout(1000);
    const drone = (await page.locator('.maplibregl-marker').boundingBox())!;
    expect(drone.x).toBeGreaterThan(canvas.x);
    expect(drone.x + drone.width).toBeLessThan(canvas.x + canvas.width);
    expect(drone.y).toBeGreaterThan(canvas.y);
    expect(drone.y + drone.height).toBeLessThan(canvas.y + canvas.height);
  }
  await page.locator('.maplibregl-ctrl-zoom-out').click();
  await expect(fit).toHaveAttribute('aria-pressed', 'false');
});

test.describe('Offline maps', () => {
  test('live viewer draws the local map offline without touching the internet', async ({ page }) => {
    test.skip(!MAPS_INSTALLED, 'no offline maps installed (run npm run maps:setup)');
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const attempts = await goOffline(page);
    await openLiveMap(page);
    await expect(page.getByTestId('map-offline-notice')).toContainText('Offline map');
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('Protomaps');
    await expect(page.getByTestId('map-layer-button')).toHaveAttribute('title', /Map style:/);
    await page.waitForTimeout(2000);
    expect([...attempts].filter(host => !NOT_MAP_TRAFFIC.has(host))).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('offline Satellite and Terrain use the installed worldwide atlases', async ({ page }) => {
    test.skip(!MAPS_INSTALLED, 'no offline maps installed (run npm run maps:setup)');
    const attempts = await goOffline(page);
    await openLiveMap(page);
    const styleButton = page.getByTestId('map-layer-button');
    await styleButton.click();
    await expect(styleButton).toHaveAttribute('title', /Satellite/);
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('NASA Earth Observatory', { timeout: 10_000 });
    await styleButton.click();
    await expect(styleButton).toHaveAttribute('title', /Terrain/);
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('NOAA National Centers', { timeout: 10_000 });
    expect([...attempts].filter(host => !NOT_MAP_TRAFFIC.has(host))).toEqual([]);
  });

  test('live viewer explains what to do when no offline map is installed', async ({ page }) => {
    await goOffline(page);
    await page.route('**/maps/manifest.json', route => route.fulfill({ status: 404, body: 'not found' }));
    await openLiveMap(page);
    await expect(page.getByTestId('map-offline-notice')).toContainText('run npm run maps:setup');
  });

  test.describe('Log Analyser', () => {
    let server: ChildProcess | undefined;
    const port = 4197;
    test.beforeAll(async () => {
      server = spawn(process.execPath, [resolve(ROOT, 'scripts/serve-aerovane.mjs'), '--directory', resolve(ROOT, 'apps/saved-log-viewer'), '--port', String(port)], { stdio: 'pipe' });
      await new Promise<void>((done, fail) => {
        server!.stdout!.on('data', chunk => { if (String(chunk).includes('available')) done(); });
        server!.on('exit', code => fail(new Error(`server exited ${code}`)));
      });
    });
    test.afterAll(() => { server?.kill(); });

    test('draws the flight on the local map offline without touching the internet', async ({ page }) => {
      test.skip(!MAPS_INSTALLED, 'no offline maps installed (run npm run maps:setup)');
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      const attempts = await goOffline(page);
      await page.goto(`http://127.0.0.1:${port}/`);
      await page.setInputFiles('#files', resolve(ROOT, 'apps/saved-log-viewer/sample_flight.bin'));
      await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('#offline-map-notice')).toContainText('Offline map');
      await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('Protomaps');
      await expect(page.locator('#map-layer-select option[value="satellite"]')).toHaveJSProperty('disabled', false);
      // map-gl.js declares the map with a top-level `let`: reachable by name, not via window.
      await expect.poll(() => page.evaluate<boolean>("typeof flightMap !== 'undefined' && Boolean(flightMap?.getLayer('flight-route'))")).toBe(true);
      // Fit path fills the map with the flight, even beyond the zoom of the installed map.
      await page.evaluate("flightMap.jumpTo({ zoom: 5 })");
      await page.getByRole('button', { name: 'Fit path' }).click();
      await expect.poll(() => page.evaluate<number>(`(() => {
        const a = flightMap.project(flightBounds.getSouthWest()), b = flightMap.project(flightBounds.getNorthEast()), box = flightMap.getContainer();
        return Math.max((b.x - a.x) / box.clientWidth, (a.y - b.y) / box.clientHeight);
      })()`)).toBeGreaterThan(0.6);
      await page.waitForTimeout(2000);
      expect([...attempts]).toEqual([]);
      expect(errors).toEqual([]);
    });
  });

  test('switches between online and offline maps while running', async ({ page }) => {
    test.skip(!process.env.AEROVANE_E2E_ONLINE || !MAPS_INSTALLED, 'needs the internet: set AEROVANE_E2E_ONLINE=1');
    let unplugged = false;
    await page.route(url => !isLocal(url), route => (unplugged ? route.abort('internetdisconnected') : route.continue()));
    await openLiveMap(page);
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('OpenFreeMap', { timeout: 15_000 });
    // Online attribution went through aerovane-safe:// (only cleaned links carry rel=noopener).
    await expect(page.locator('.maplibregl-ctrl-attrib a[href="https://openfreemap.org"]')).toHaveAttribute('rel', 'noopener');
    unplugged = true;
    await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); dispatchEvent(new Event('offline')); });
    await expect(page.getByTestId('map-offline-notice')).toBeVisible();
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('Protomaps');
    unplugged = false;
    await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); dispatchEvent(new Event('online')); });
    await expect(page.getByTestId('map-offline-notice')).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('OpenFreeMap');
  });
});
