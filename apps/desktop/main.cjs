/**
 * AeroVane desktop app: starts the local server and shows its pages in a
 * window. All features live in the web apps; this file only adds what a
 * browser has and Electron lacks (USB port list) and the map download menu.
 */
const { app, BrowserWindow, dialog, Menu, session, shell, utilityProcess } = require('electron');
const { join } = require('node:path');

const root = app.isPackaged ? app.getAppPath() : join(__dirname, '..', '..');
// The pages keep settings per address, so the port must stay the same between starts. --port is for tests.
const port = Number(app.commandLine.getSwitchValue('port')) || 4173;
const origin = `http://127.0.0.1:${port}`;
const PORT_IN_USE = 98;

let window;
let server;
let mapDownload;
let quitting = false;

const mapsDir = () => join(app.getPath('userData'), 'maps');
const isOwnPage = url => URL.canParse(url) && new URL(url).origin === origin;

function runScript(script, args = []) {
  return utilityProcess.fork(join(root, 'scripts', script), args, {
    stdio: 'pipe',
    env: { ...process.env, AEROVANE_MAPS_DIR: mapsDir() },
  });
}

/** Resolves when the server answers; rejects with its exit code. */
function startServer() {
  return new Promise((resolve, reject) => {
    server = runScript('serve-aerovane.mjs', ['--directory', join(root, 'dist'), '--port', String(port), '--link']);
    let output = '';
    let ready = false;
    server.stdout.on('data', chunk => {
      if (String(chunk).includes('is available at')) { ready = true; resolve(); }
    });
    server.stderr.on('data', chunk => { output = (output + chunk).slice(-2000); });
    server.on('exit', code => {
      if (!ready) return reject(Object.assign(new Error(output || `The local server stopped (code ${code}).`), { code }));
      if (!quitting) fatal(`The local server stopped.\n\n${output}`);
    });
  });
}

function fatal(detail) {
  dialog.showErrorBox('AeroVane has to close', detail);
  app.quit();
}

async function startServerOrAsk() {
  for (;;) {
    try {
      return await startServer();
    } catch (error) {
      if (error.code !== PORT_IN_USE) throw error;
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        message: 'AeroVane is already running, or another program uses its port',
        detail: `Port ${port} on this computer is in use. Close the other program, then try again.`
          + (process.platform === 'linux' ? '\n\nIf you installed AeroVane from source, its background service may be running:\nsystemctl --user stop aerovane' : ''),
        buttons: ['Try again', 'Quit'],
        cancelId: 1,
      });
      if (response === 1) return false;
    }
  }
}

/** Browsers show their own serial port list; Electron leaves it to the app. */
function setUpUsb() {
  session.defaultSession.on('select-serial-port', (event, ports, _contents, choose) => {
    event.preventDefault();
    let chosen = '';
    const label = item => [item.displayName || 'Serial port', item.portName && `(${item.portName})`].filter(Boolean).join(' ');
    const menu = Menu.buildFromTemplate([
      { label: ports.length ? 'Choose your drone:' : 'No USB drone found. Plug it in and try again.', enabled: false },
      ...ports.map(item => ({ label: label(item), click: () => { chosen = item.portId; } })),
    ]);
    // The close callback can run before the click handler.
    menu.popup({ window, callback: () => setTimeout(() => choose(chosen), 50) });
  });
  // Only AeroVane's own pages may use the serial port, clipboard, notifications, ...
  session.defaultSession.setPermissionCheckHandler((_contents, _permission, requestingOrigin) => isOwnPage(requestingOrigin));
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, allow, details) => allow(isOwnPage(details.requestingUrl)));
}

async function downloadWorldMap() {
  if (mapDownload) return;
  const { response } = await dialog.showMessageBox(window, {
    message: 'Download the offline world map?',
    detail: 'About 190 MB. It shows the whole world without internet. Places you have already viewed are kept either way.',
    buttons: ['Download', 'Cancel'],
    cancelId: 1,
  });
  if (response === 1) return;
  let errors = '';
  window.setProgressBar(2); // Working, amount not known yet.
  mapDownload = runScript('maps/setup.mjs');
  mapDownload.stdout.on('data', chunk => {
    const percent = /Downloading: (\d+)%/.exec(String(chunk))?.[1];
    if (!percent) return;
    window?.setProgressBar(Number(percent) / 100);
    window?.setTitle(`AeroVane: downloading world map ${percent}%`);
  });
  mapDownload.stderr.on('data', chunk => { errors += chunk; });
  mapDownload.on('exit', code => {
    mapDownload = undefined;
    if (quitting || !window) return;
    window.setProgressBar(-1);
    window.setTitle(window.webContents.getTitle());
    void dialog.showMessageBox(window, code === 0
      ? { message: 'The world map is ready', detail: 'Open the map again to use it offline.' }
      : { type: 'error', message: 'The world map was not downloaded', detail: `Check the internet connection and try again.\n\n${errors}` });
  });
}

function buildMenu() {
  const open = path => () => window?.loadURL(`${origin}${path}`);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'AeroVane',
      submenu: [
        { label: 'Home', click: open('/') },
        { label: 'Live Viewer', click: open('/live/') },
        { label: 'Log Analyzer', click: open('/logs/') },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      label: 'Maps',
      submenu: [
        { label: 'Download world map…', click: () => void downloadWorldMap() },
        { label: 'Open maps folder', click: () => { require('node:fs').mkdirSync(mapsDir(), { recursive: true }); void shell.openPath(mapsDir()); } },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'User guide', click: () => void shell.openExternal('https://github.com/MdAzullah/AeroVane/blob/main/docs/USER_GUIDE.md') },
        { label: 'Source code and licences', click: () => void shell.openExternal('https://github.com/MdAzullah/AeroVane') },
        { label: `Version ${app.getVersion()}`, enabled: false },
      ],
    },
  ]));
}

function openExternally(url) {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url);
}

function createWindow() {
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 480,
    minHeight: 400,
    backgroundColor: '#07111d',
    icon: join(root, 'dist', 'live', 'icon-512.png'),
    webPreferences: {
      // Warnings must keep working while the GCS window is in front.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      // The spell checker downloads dictionaries from Google; AeroVane contacts only the map services.
      spellcheck: false,
    },
  });
  window.on('closed', () => { window = undefined; });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isOwnPage(url)) return { action: 'allow' };
    openExternally(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', event => {
    if (isOwnPage(event.url)) return;
    event.preventDefault();
    openExternally(event.url);
  });
  void window.loadURL(origin);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { server?.kill(); mapDownload?.kill(); });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(async () => {
    if (await startServerOrAsk() === false) return app.quit();
    setUpUsb();
    buildMenu();
    createWindow();
  }).catch(error => fatal(error.message));
}
