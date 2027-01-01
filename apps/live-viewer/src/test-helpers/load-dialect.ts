/**
 * Test helper — loads bundled XML dialect files and parses to JSON string.
 * Used by tests that need a registry-compatible JSON string.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseFromFileMap } from '../mavlink/xml-parser';
import { BUNDLED_DIALECT_FILES, BUNDLED_DIALECT_ROOT } from '../mavlink/bundled-dialect';

const DIALECTS_DIR = resolve(__dirname, '../../public/dialects');

export function loadCommonDialectJson(): string {
  const fileMap = new Map<string, string>();
  fileMap.set('common.xml', readFileSync(resolve(DIALECTS_DIR, 'common.xml'), 'utf-8'));
  fileMap.set('standard.xml', readFileSync(resolve(DIALECTS_DIR, 'standard.xml'), 'utf-8'));
  fileMap.set('minimal.xml', readFileSync(resolve(DIALECTS_DIR, 'minimal.xml'), 'utf-8'));
  return parseFromFileMap(fileMap, 'common.xml');
}

/** The dialect the app bundles by default (ardupilotmega.xml and its includes). */
export function loadBundledDialectJson(): string {
  const fileMap = new Map(BUNDLED_DIALECT_FILES.map(name => [name, readFileSync(resolve(DIALECTS_DIR, name), 'utf-8')] as const));
  return parseFromFileMap(fileMap, BUNDLED_DIALECT_ROOT);
}
