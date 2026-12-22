import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fixtures } from './fixture.ts';

// Accept a model-written replacement line, not an executable patch or a path.
export function candidateSource(source: string, replacement: unknown) {
  assert.ok(typeof replacement === 'string' && /^  return now (?:>=|<=|<|===|!==) expiresAt;$/.test(replacement),
    'Only a comparison operator may change');
  const original = '  return now > expiresAt;';
  assert.equal(source.split(original).length, 2, 'Unexpected seed');
  return source.replace(original, replacement);
}

export function verifyScope(dir: string) {
  assert.deepEqual(readdirSync(dir).sort(), ['expiry.mjs', 'regression.mjs'], 'Unexpected fixture files');
  for (const file of ['expiry.mjs', 'regression.mjs']) {
    const stat = lstatSync(join(dir, file));
    assert.ok(stat.isFile() && stat.nlink === 1 && stat.size < 4096, 'Unsafe fixture file');
  }
  assert.ok(readFileSync(join(dir, 'regression.mjs')).equals(readFileSync(join(fixtures, 'regression.mjs'))),
    'Regression tests changed');
  const before = readFileSync(join(fixtures, 'expiry.mjs'), 'utf8');
  const after = readFileSync(join(dir, 'expiry.mjs'), 'utf8');
  assert.notEqual(after, before, 'No patch produced');
  const normalized = after.replace(/now (?:>=|<=|<|===|!==) expiresAt/, 'now > expiresAt');
  assert.ok(normalized === before, 'Only a comparison operator may change');
}
