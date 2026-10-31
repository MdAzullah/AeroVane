import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const hashOf = text => createHash('sha256').update(text).digest('hex').slice(0, 8);
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A quoted reference to `name`, with or without an old ?v= query. */
const reference = name => new RegExp(`(["'])${escapeRegExp(name)}(?:\\?v=[\\w.-]*)?(["'])`, 'g');

/**
 * Adds ?v=<content hash> to every quoted reference of the .js/.css files in
 * `dir`, so a changed file is a new URL that no browser has cached. Only
 * `pages` and `loaders` (scripts that load other files, e.g. a worker) are
 * rewritten; loaders are versioned after the files they load, so a change
 * anywhere in the chain reaches the page.
 */
export async function fingerprintQueries(dir, { pages, loaders }) {
  const names = (await readdir(dir)).filter(name => /\.(?:js|css)$/.test(name));
  const versions = new Map();
  const rewrite = text => {
    for (const [name, version] of versions) text = text.replace(reference(name), `$1${name}?v=${version}$2`);
    return text;
  };
  for (const name of names.filter(name => !loaders.includes(name))) versions.set(name, hashOf(await readFile(join(dir, name))));
  let pending = loaders.filter(name => names.includes(name));
  const texts = new Map(await Promise.all(pending.map(async name => [name, await readFile(join(dir, name), 'utf8')])));
  while (pending.length) {
    const ready = pending.filter(name => !pending.some(other => other !== name && reference(other).test(texts.get(name))));
    if (!ready.length) throw new Error(`circular references between ${pending.join(', ')}`);
    for (const name of ready) {
      const text = rewrite(texts.get(name));
      await writeFile(join(dir, name), text);
      versions.set(name, hashOf(text));
    }
    pending = pending.filter(name => !ready.includes(name));
  }
  for (const page of pages) {
    const path = join(dir, page);
    await writeFile(path, rewrite(await readFile(path, 'utf8')));
  }
}
