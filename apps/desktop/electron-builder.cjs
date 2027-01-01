const { checkPackage } = require('./check-package.cjs');

const icon = '../live-viewer/public/icon-512.png';

/** Everything in the package is listed here; nothing else from the repository gets in. */
module.exports = {
  appId: 'io.github.mdazullah.aerovane',
  productName: 'AeroVane',
  // The server reads byte ranges and sharp loads native libraries, so plain files are simplest.
  asar: false,
  directories: { output: 'release' },
  files: [
    'main.cjs',
    'package.json',
    { from: '../../dist', to: 'dist' },
    { from: '../../scripts', to: 'scripts', filter: ['serve-aerovane.mjs', 'mavlink-bridge.mjs', 'telemetry-link.mjs', 'maps/*.mjs'] },
    { from: '../..', to: 'licenses', filter: ['LICENSE', 'ATTRIBUTION.md'] },
    { from: '../saved-log-viewer', to: 'licenses', filter: ['COPYING', 'copyright.txt'] },
  ],
  electronLanguages: ['en-US'],
  afterPack: ({ appOutDir }) => checkPackage(appOutDir),
  artifactName: 'AeroVane-${version}-${arch}.${ext}',
  win: { target: ['nsis'], icon },
  nsis: { oneClick: false, allowToChangeInstallationDirectory: true, artifactName: 'AeroVane-Setup-${version}.${ext}' },
  linux: { target: ['AppImage', 'deb'], icon, category: 'Science', executableName: 'aerovane', syncDesktopName: true },
  publish: null,
};
