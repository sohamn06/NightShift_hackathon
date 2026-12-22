import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSuite } from './fixture.ts';

const template = fileURLToPath(new URL('../demo/', import.meta.url));
const file = 'dispatch.mjs';
const suite = 'dispatch.test.mjs';
const files = [file, suite, 'package.json'];
// Pin all three trusted inputs for the lifetime of this worker.
const snapshot = new Map(files.map((name) => [name, readFileSync(join(template, name), 'utf8')]));
function seed(name: string) {
  const text = snapshot.get(name);
  assert.ok(text, 'Unknown demo input');
  return text;
}
const source = seed(file);
export const revision = createHash('sha256')
  .update(JSON.stringify(files.map(seed)))
  .digest('hex');
export const rules = ['pickupClosed', 'fitsInVan', 'canRetry'];
const originals = [
  '  return now > cutoff;',
  '  return parcelGrams < availableGrams;',
  '  return attempts <= maxAttempts;',
];

export function setupRepo(dir: string) {
  mkdirSync(dir);
  for (const name of files) writeFileSync(join(dir, name), seed(name), { flag: 'wx' });
  const options = { cwd: dir, timeout: 15_000 };
  execFileSync('git', ['init', '-q', '-b', 'main'], options);
  execFileSync('git', ['add', '--', ...files], options);
}

export function patchRequest(failures: string[]) {
  const affected = rules.filter((rule) => failures.some((f) => f.startsWith(`${rule} offset `)));
  assert.ok(affected.length && failures.every((f) => affected.includes(f.split(' ')[0] ?? '')));
  const properties = Object.fromEntries(affected.map((rule) => [rule, { type: 'string' }]));
  const schema = { type: 'object', properties, required: affected, additionalProperties: false };
  const lines = Object.fromEntries(affected.map((rule) => [rule, originals[rules.indexOf(rule)]!]));
  const prompt = `Repair these parcel dispatch failures: ${failures.join(', ')}.
For each named function supply its corrected full return line with exactly two leading spaces, a semicolon and no newline. Change only the comparison operator. Do not use tools or edit any files. The caller applies and verifies your structured patch.
${file}:\n${source}\n${suite}:\n${seed(suite)}`;
  return { schema, prompt, affected, lines };
}

// Only complete, in-scope operator substitutions can reach the filesystem.
export function renderPatch(output: unknown, failures: string[]) {
  const { affected } = patchRequest(failures);
  assert.ok(output && typeof output === 'object' && !Array.isArray(output), 'Invalid proposal');
  assert.deepEqual(Object.keys(output).sort(), [...affected].sort(), 'Unexpected patch scope');
  let candidate = source;
  for (const rule of affected) {
    const line = (output as Record<string, unknown>)[rule];
    const original = originals[rules.indexOf(rule)];
    assert.ok(original && typeof line === 'string' && original !== line, 'Missing edit');
    const allowed = ['<', '>', '<=', '>='].map((op) => original.replace(/[<>]=?/, op));
    assert.ok(allowed.includes(line), 'Unsafe change');
    candidate = candidate.replace(original, line);
  }
  assert.notEqual(candidate, source);
  return candidate;
}

export function inspect(dir: string, expected = source) {
  assert.ok(lstatSync(dir).isDirectory(), 'Unsafe repository path');
  assert.deepEqual(readdirSync(dir).sort(), ['.git', ...files].sort(), 'Unexpected repository entries');
  for (const name of files) {
    const path = join(dir, name);
    const info = lstatSync(path);
    assert.ok(info.isFile() && info.nlink === 1 && info.size < 8192, 'Unsafe repository file');
    assert.ok(readFileSync(path, 'utf8') === (name === file ? expected : seed(name)), 'Repository drift');
  }
}

export function scan(dir: string, expected?: string) {
  inspect(dir, expected);
  return runSuite(dir, suite, 9);
}

export function prepareCandidate(dir: string, candidate: string) {
  // On replay accept only the exact saved candidate, never overwrite an unknown tree.
  if (!existsSync(dir)) {
    setupRepo(dir);
    writeFileSync(join(dir, file), candidate);
  }
  inspect(dir, candidate);
}

export function verifyCandidate(dir: string, candidate: string) {
  const run = scan(dir, candidate);
  inspect(dir, candidate);
  const patch = execFileSync('git', ['diff', '--no-ext-diff', '--no-textconv', '--', file], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.ok(patch.includes('@@'), 'Expected a real diff');
  return { ...run, patch };
}
