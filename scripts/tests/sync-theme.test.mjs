import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { COPIES, FONTS, expectedCopy } from '../sync-theme.mjs';

const root = resolve(import.meta.dirname, '../..');

test('committed token copies match apps/shared/theme/tokens.css', async () => {
  const expected = await expectedCopy(root);
  for (const copy of COPIES) {
    assert.equal(await readFile(resolve(root, copy), 'utf8'), expected, `${copy} is stale: run node scripts/sync-theme.mjs`);
    for (const [, font] of expected.matchAll(/url\("\.\/fonts\/([^"]+)"\)/g)) {
      assert.deepEqual(await readFile(resolve(root, dirname(copy), 'fonts', font)), await readFile(resolve(root, FONTS, font)), `${font} is missing or stale beside ${copy}`);
    }
  }
});
