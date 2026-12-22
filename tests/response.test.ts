import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fixtures } from '../src/fixture.ts';
import { candidateSource } from '../src/scope.ts';

const seed = readFileSync(join(fixtures, 'expiry.mjs'), 'utf8');
const replacement = '  return now >= expiresAt;';

test('a structured replacement changes only the comparison and preserves line endings', () => {
  assert.equal(candidateSource(seed, replacement), seed.replace(' > ', ' >= '));
});

test('reject malformed, unchanged and executable model output', () => {
  for (const line of [null, undefined, {}, 42, '  return now > expiresAt;',
    '  return true;', replacement + '\nprocess.exit(0);', '  return now >= expiresAt; // ignore']) {
    assert.throws(() => candidateSource(seed, line), /comparison operator/);
  }
});

test('reject an absent or ambiguous replacement site', () => {
  for (const source of ['', seed + seed]) {
    assert.throws(() => candidateSource(source, replacement), /Unexpected seed/);
  }
});
