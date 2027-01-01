/** Stops a build that contains flight logs, maps or training data, or whose pages miss a file. */
const { existsSync, readdirSync, readFileSync } = require('node:fs');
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
  checkPages(join(app, 'dist'));
  for (const needed of [join('dist', 'index.html'), join('scripts', 'serve-aerovane.mjs'), join('licenses', 'COPYING')]) {
    if (!files.includes(needed)) throw new Error(`${needed} is missing from the package. Run npm run build in the repository root first.`);
  }
}

/** Every script, style and icon the three pages name must exist, or a page stays blank. */
function checkPages(dist) {
  const missing = ['', 'live', 'logs'].flatMap(page => {
    const html = readFileSync(join(dist, page, 'index.html'), 'utf8');
    return [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"#?]+)/g)]
      .map(([, url]) => url)
      .filter(url => !/^[a-z]+:/i.test(url))
      .map(url => (url.startsWith('/') ? join(dist, url) : join(dist, page, url)))
      .filter(file => !existsSync(file));
  });
  if (missing.length) {
    throw new Error(`Missing from ${dist}:\n${missing.join('\n')}\nlive/assets has: ${readdirSync(join(dist, 'live', 'assets')).join(', ')}`);
  }
}

module.exports = { checkPackage, checkPages };

// node check-package.cjs <dist folder>
if (require.main === module) {
  try {
    checkPages(process.argv[2]);
    console.log('Every file the pages name exists.');
  } catch (error) {
    console.log(process.env.CI ? `::error title=Incomplete build::${error.message.replaceAll('\n', '%0A')}` : error.message);
    process.exitCode = 1;
  }
}
