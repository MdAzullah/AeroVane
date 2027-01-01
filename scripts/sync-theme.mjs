#!/usr/bin/env node
// The portal and the Saved Log Analyzer are served as plain folders, so they
// cannot reach apps/shared at runtime: each holds a copy of the design tokens and fonts.
// The Live viewer imports the source directly through Vite.
import { cp, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SOURCE = 'apps/shared/theme/tokens.css';
export const FONTS = 'apps/shared/theme/fonts';
export const COPIES = ['apps/portal/assets/tokens.css', 'apps/saved-log-viewer/tokens.css'];
export const HEADER = `/* Generated from ${SOURCE} by scripts/sync-theme.mjs. Do not edit. */\n`;

export async function expectedCopy(root) {
  return HEADER + await readFile(resolve(root, SOURCE), 'utf8');
}

export async function syncTheme(root) {
  const text = await expectedCopy(root);
  await Promise.all(COPIES.flatMap(copy => [
    writeFile(resolve(root, copy), text),
    cp(resolve(root, FONTS), resolve(root, dirname(copy), 'fonts'), { recursive: true }),
  ]));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await syncTheme(resolve(import.meta.dirname, '..'));
  console.log(`Design tokens copied to ${COPIES.join(', ')}`);
}
