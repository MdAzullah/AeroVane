import { spawn } from 'node:child_process';
import { once } from 'node:events';
import playwright from '../apps/live-viewer/node_modules/@playwright/test/index.js';

const { chromium } = playwright;

const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['scripts/serve-aerovane.mjs', '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });

try {
  await once(server.stdout, 'data');
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto(`${baseURL}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  // A new worker claims this first page and deliberately reloads it once.
  await page.waitForTimeout(750);
  await page.goto(`${baseURL}/`, { waitUntil: 'networkidle' });
  const registrations = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map(registration => registration.scope));
  if (registrations.length !== 1 || registrations[0] !== `${baseURL}/`) throw new Error(`expected one root service worker, got ${registrations.join(', ')}`);

  // Visit each shell online once, then emulate DevTools Offline and ensure the
  // service worker answers every reload/navigation from its precache.
  for (const path of ['/', '/live/', '/logs/']) {
    await page.goto(`${baseURL}${path}`, { waitUntil: 'networkidle' });
    if (path === '/logs/') {
      const runtime = await page.evaluate(() => typeof window.AeroVaneMap?.registerMapProtocols);
      if (runtime !== 'function') throw new Error(`Log Analyzer map runtime API is ${runtime}, expected function`);
    }
  }
  // The flight map must really draw, not only the page around it (still on /logs/ here).
  const openFlight = async () => {
    await page.locator('input[type=file]').first().setInputFiles('apps/saved-log-viewer/sample_flight.bin');
    await mapDraws();
  };
  const mapDraws = () => page.waitForFunction(() => flightMap?.queryRenderedFeatures().some(feature => feature.source !== 'flight-route'), null, { timeout: 20_000 });
  const mapsInstalled = (await page.request.get(`${baseURL}/maps/manifest.json`)).ok();
  if (mapsInstalled) await openFlight();
  await context.setOffline(true);
  if (mapsInstalled) {
    await page.waitForFunction(() => document.getElementById('offline-map-notice')?.textContent.startsWith('Offline'), null, { timeout: 15_000 });
    await mapDraws();
    await page.goto(`${baseURL}/logs/`, { waitUntil: 'load' });
    await openFlight();
  } else console.log('Map check skipped: no maps installed.');
  for (const path of ['/', '/live/', '/logs/']) {
    await page.goto(`${baseURL}${path}`, { waitUntil: 'domcontentloaded' });
    if (!await page.locator('body').innerText()) throw new Error(`offline ${path} rendered no page content`);
    await page.reload({ waitUntil: 'domcontentloaded' });
    if (!await page.locator('body').innerText()) throw new Error(`offline ${path} reload rendered no page content`);
  }

  await browser.close();
  console.log('Production offline test passed: root, live, and logs load and reload offline.');
} finally {
  server.kill();
}
