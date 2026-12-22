import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { data, failureDetails, fixtures, log, regress } from './fixture.ts';
import { candidateSource, verifyScope } from './scope.ts';
import { repairRoute, requestPatch } from './tirion.ts';

const route = repairRoute();

const dir = mkdtempSync(join(tmpdir(), 'nightguard-'));
const id = basename(dir);
const evidence = join(data, id);
mkdirSync(evidence, { recursive: true });
for (const file of ['expiry.mjs', 'regression.mjs']) {
  copyFileSync(join(fixtures, file), join(dir, file));
}
const before = regress(dir);
writeFileSync(join(evidence, 'before.tap'), before.tap);
assert.deepEqual(before.result.failures, ['at expiry']);

const target = join(dir, 'expiry.mjs');
const source = readFileSync(target, 'utf8');
const schema = {
  type: 'object',
  properties: { replacement: { type: 'string' } },
  required: ['replacement'],
  additionalProperties: false,
};
const prompt = `Diagnose and repair the failing ${before.result.failures.join(', ')} test.
Return the complete corrected return line with its two leading spaces, semicolon and no newline as replacement.
Change only the comparison operator. Do not use tools or modify files; the caller validates and applies the patch.
expiry.mjs:\n${source}\nregression.mjs:\n${readFileSync(join(dir, 'regression.mjs'), 'utf8')}`;
const replacement = source.split(/\r?\n/).find((line) => line.startsWith('  return '));
assert.ok(replacement, 'Missing original comparison');
log('tirion.start', { id, ...route, dir });
const { receipt, output } = await requestPatch(
  dir,
  prompt,
  schema,
  route,
  { replacement },
  failureDetails(before.tap),
);
log('tirion.exit', { id, code: 0, ...receipt });
assert.ok(output && typeof output === 'object' && 'replacement' in output);
const candidate = candidateSource(source, output.replacement);
// Never write through a path that the child process could have replaced.
const verification = mkdtempSync(join(tmpdir(), 'nightguard-check-'));
writeFileSync(join(verification, 'expiry.mjs'), candidate, { flag: 'wx' });
copyFileSync(join(fixtures, 'regression.mjs'), join(verification, 'regression.mjs'));
verifyScope(verification);
log('patch.applied', { id, replacement: output.replacement });
const diff = spawnSync(
  'git',
  [
    'diff',
    '--no-index',
    '--no-ext-diff',
    '--',
    join(fixtures, 'expiry.mjs'),
    join(verification, 'expiry.mjs'),
  ],
  { encoding: 'utf8', timeout: 10_000 },
);
if (diff.error) throw diff.error;
assert.equal(diff.status, 1, 'Expected a nonempty Git diff');
const patch = '--- a/expiry.mjs\n+++ b/expiry.mjs\n' + diff.stdout.slice(diff.stdout.indexOf('@@'));
writeFileSync(join(evidence, 'candidate.patch'), patch);
console.log(patch);
const after = regress(verification);
writeFileSync(join(evidence, 'after.tap'), after.tap);
assert.equal(after.result.passed, 3);
log('repair.verified', { id, before: before.result, after: after.result });
