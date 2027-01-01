import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fingerprintQueries } from '../fingerprint.mjs';

async function viewer(files) {
  const dir = await mkdtemp(join(tmpdir(), 'aerovane-fingerprint-'));
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  return dir;
}

const FILES = {
  'index.html': '<link href="app.css"><script src="lib.js"></script><script src="main.js?v=2"></script>',
  'app.css': 'body{}',
  'lib.js': 'console.log("lib")',
  'main.js': "new Worker('worker.js?v=2');",
  'worker.js': "importScripts('dataflash.js?v=2');",
  'dataflash.js': 'parse()',
};
const versionOf = (text, name) => new RegExp(`${name.replace('.', '\\.')}\\?v=([0-9a-f]{8})`).exec(text)?.[1];

test('every reference gets a content version, through the worker chain', async () => {
  const dir = await viewer(FILES);
  try {
    await fingerprintQueries(dir, { pages: ['index.html'], loaders: ['main.js', 'worker.js'] });
    const html = await readFile(join(dir, 'index.html'), 'utf8');
    for (const name of ['app.css', 'lib.js', 'main.js']) assert.ok(versionOf(html, name), `${name} in ${html}`);
    assert.ok(versionOf(await readFile(join(dir, 'main.js'), 'utf8'), 'worker.js'));
    assert.ok(versionOf(await readFile(join(dir, 'worker.js'), 'utf8'), 'dataflash.js'));
    assert.equal(await readFile(join(dir, 'lib.js'), 'utf8'), FILES['lib.js'], 'leaf files are not modified');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a change deep in the chain gives the page a new main.js URL', async () => {
  const before = await viewer(FILES);
  const after = await viewer({ ...FILES, 'dataflash.js': 'parse(2)' });
  try {
    for (const dir of [before, after]) await fingerprintQueries(dir, { pages: ['index.html'], loaders: ['main.js', 'worker.js'] });
    const [a, b] = await Promise.all([before, after].map(dir => readFile(join(dir, 'index.html'), 'utf8')));
    assert.notEqual(versionOf(a, 'main.js'), versionOf(b, 'main.js'));
    assert.equal(versionOf(a, 'lib.js'), versionOf(b, 'lib.js'));
  } finally {
    await rm(before, { recursive: true, force: true });
    await rm(after, { recursive: true, force: true });
  }
});
