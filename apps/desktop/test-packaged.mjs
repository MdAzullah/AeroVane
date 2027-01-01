/**
 * npm run test:packaged -- <path to the AeroVane executable>
 * Starts the packaged app with a fresh profile and checks what a new user does:
 * live data from a GCS appears without a click, and a saved log opens.
 */
import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import playwright from '../live-viewer/node_modules/@playwright/test/index.js';
import { heartbeatFrame } from '../../scripts/mavlink-bridge.mjs';
import { GCS_PORT } from '../../scripts/telemetry-link.mjs';

const executablePath = resolve(process.argv[2] ?? '');
const port = 4175;
const profile = await mkdtemp(join(tmpdir(), 'aerovane-desktop-'));
const gcs = createSocket('udp4');
let sentBack = 0;
gcs.on('message', () => { sentBack += 1; });
let sequence = 0;
let timer;
// CI containers have no setuid sandbox helper; real installs keep the sandbox.
const sandbox = process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : [];
const app = await playwright._electron.launch({ executablePath, args: [`--port=${port}`, `--user-data-dir=${profile}`, ...sandbox] });
/** page.screenshot() hangs in Electron; its own capture does not. */
async function screenshot(name) {
  if (!process.env.SCREENSHOTS) return;
  const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  await writeFile(join(process.env.SCREENSHOTS, `${name}.png`), png, 'base64');
}
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(15_000);
  await page.waitForURL(`http://127.0.0.1:${port}/`);
  // Loads the map tools, with their native image library, from inside the package.
  assert.equal(await page.evaluate(async () => (await fetch('/api/maps/smart/status')).status), 200);
  // The first start installs the service worker, which reloads the page once.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await page.goto(`http://127.0.0.1:${port}/live/`);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByText('Waiting for your GCS').waitFor();
  await screenshot('connect');

  timer = setInterval(() => gcs.send(heartbeatFrame(sequence++), GCS_PORT, '127.0.0.1'), 250);
  await page.getByText('Receiving data').waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('[title="connected"]').waitFor();
  await page.waitForTimeout(1500);
  await screenshot('telemetry');
  await page.getByText('HEARTBEAT').first().waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Parameters' }).click();
  await page.getByText('View and change parameters in the GCS').waitFor();
  await screenshot('live');

  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('[title="connected"]').count(), 0, 'Disconnect must last while data keeps arriving');
  assert.equal(sentBack, 0, 'nothing may be sent back to the GCS');

  await page.goto(`http://127.0.0.1:${port}/logs/`);
  await page.locator('input[type=file]').first().setInputFiles(resolve(import.meta.dirname, '../saved-log-viewer/sample_flight.bin'));
  await page.waitForFunction(() => typeof flightMap !== 'undefined' && flightMap?.queryRenderedFeatures().some(feature => feature.source === 'flight-route'), null, { timeout: 30_000 });
  await screenshot('log');
  console.log('Packaged app: GCS link, watch only, disconnect and saved log all work.');
} finally {
  clearInterval(timer);
  gcs.close();
  await app.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
