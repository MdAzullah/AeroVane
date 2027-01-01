/** Stops a build that contains flight logs, maps or training data. */
const { readdirSync } = require('node:fs');
const { join, relative, sep } = require('node:path');

const APP = join('resources', 'app');
const SAMPLE = join('dist', 'logs', 'sample_flight.bin');
const ALLOWED = new Set(['main.cjs', 'package.json', 'dist', 'scripts', 'licenses', 'node_modules']);
const PRIVATE_FILE = /\.(bin|tlog|rlog|ulg|log|csv|parquet|jsonl|pmtiles|tiff?|env|pem|key)$/i;

function checkPackage(dir) {
  const app = join(dir, APP);
  const files = readdirSync(app, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(app, join(entry.parentPath, entry.name)));
  const bad = files.filter(file => !ALLOWED.has(file.split(sep)[0])
    || (!file.startsWith('node_modules' + sep) && PRIVATE_FILE.test(file) && file !== SAMPLE));
  if (bad.length) throw new Error(`Private or unexpected files in the package:\n${bad.join('\n')}`);
  for (const needed of [join('dist', 'index.html'), join('scripts', 'serve-aerovane.mjs'), join('licenses', 'COPYING')]) {
    if (!files.includes(needed)) throw new Error(`${needed} is missing from the package. Run npm run build in the repository root first.`);
  }
}

module.exports = { checkPackage };
