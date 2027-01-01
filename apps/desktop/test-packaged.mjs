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
// CI machines have no graphics card, and on Linux no setuid sandbox helper; real installs need neither flag.
const ciFlags = process.env.CI ? ['--enable-unsafe-swiftshader', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])] : [];
let appOutput = '';
let page;
const pageLog = [];
const app = await playwright._electron.launch({ executablePath, args: [`--port=${port}`, `--user-data-dir=${profile}`, ...ciFlags] });
for (const stream of [app.process().stdout, app.process().stderr]) stream.on('data', chunk => { appOutput = (appOutput + chunk).slice(-1500); });
/** page.screenshot() hangs in Electron; its own capture does not. */
async function screenshot(name) {
  if (!process.env.SCREENSHOTS) return;
  const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  await writeFile(join(process.env.SCREENSHOTS, `${name}.png`), png, 'base64');
}
try {
  page = await app.firstWindow();
  page.on('console', message => pageLog.push(message.text()));
  page.on('response', response => { if (response.status() >= 400) pageLog.push(`${response.status()} ${response.url()}`); });
  page.on('pageerror', error => pageLog.push(`error: ${error.message}`));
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
  if (process.env.VERBOSE) console.log(pageLog.join('\n'));
  console.log('Packaged app: GCS link, watch only, disconnect and saved log all work.');
} catch (error) {
  // GitHub shows ::error lines without a login; the full log needs one.
  const shown = await page?.evaluate(async () => [
    location.href, `${innerWidth}x${innerHeight}`, document.body.innerText.slice(0, 400),
    await fetch('/api/link').then(response => response.text(), String),
  ].join('\n')).catch(String);
  const report = `${error.stack}\n--- page\n${shown}\n--- page log\n${pageLog.slice(-15).join('\n').slice(-1500)}\n--- app output\n${appOutput.slice(-600)}`;
  console.log(process.env.CI ? `::error title=Packaged app test::${report.replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}` : report);
  process.exitCode = 1;
} finally {
  clearInterval(timer);
  gcs.close();
  await app.close();
  // Windows may keep files locked for a moment after the app has closed.
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(error => console.warn(`Temporary profile left behind: ${error.message}`));
}
