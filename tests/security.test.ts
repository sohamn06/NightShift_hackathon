import assert from 'node:assert/strict';
import {
  copyFileSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { inspect, renderPatch, setupRepo } from '../src/demo.ts';
import { data, fixtures } from '../src/fixture.ts';
import { runGit, trustedGit } from '../src/git.ts';
import { candidateSource, verifyScope } from '../src/scope.ts';

function temporary(t: TestContext) {
  mkdirSync(data, { recursive: true });
  const root = mkdtempSync(join(data, 'test-security-'));
  t.after(() => rmSync(root, { recursive: true }));
  return root;
}

test('Git ignores PATH, cwd shims, installation overrides and inherited repository settings', (t) => {
  const dir = temporary(t);
  const shim = join(dir, process.platform === 'win32' ? 'git.exe' : 'git');
  writeFileSync(shim, 'not an executable', { mode: 0o755 });
  const poison = {
    PATH: dir,
    ProgramFiles: dir,
    GIT_EXEC_PATH: dir,
    GIT_DIR: join(dir, 'wrong'),
    GIT_INDEX_FILE: join(dir, 'wrong-index'),
  };
  for (const [key, value] of Object.entries(poison)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = value;
  }
  const executable = trustedGit();
  assert.ok(isAbsolute(executable));
  assert.notEqual(executable, shim);
  assert.match(runGit(dir, ['--version']), /^git version /);
  const repo = join(dir, 'isolated');
  setupRepo(repo);
  inspect(repo);
  assert.equal(runGit(repo, ['ls-files']).trim().split('\n').length, 3);
});

test('a redirected Git installation is rejected before launch', (t) => {
  t.mock.method(realpathSync, 'native', () => join(tmpdir(), 'other-git'));
  assert.throws(() => runGit(tmpdir(), ['--version']), /trusted installation path/);
});

test('a proposal must contain exactly the affected own keys, regardless of order', () => {
  const failures = ['pickupClosed offset 0', 'canRetry offset 0'];
  const edits = { canRetry: '  return attempts < maxAttempts;', pickupClosed: '  return now >= cutoff;' };
  assert.match(renderPatch(edits, failures), /return now >= cutoff;/);
  for (const patch of [
    { canRetry: edits.canRetry },
    { ...edits, unrelated: '' },
    { canRetry: edits.canRetry, PickupClosed: edits.pickupClosed },
    Object.assign(Object.create({ pickupClosed: edits.pickupClosed }), { canRetry: edits.canRetry }),
  ])
    assert.throws(() => renderPatch(patch, failures), /Unexpected patch scope/);
});

test('demo validation rejects extra or substituted names, linked files and redirected Git metadata', (t) => {
  const root = temporary(t);
  const dir = join(root, 'repo');
  setupRepo(dir);
  const extra = join(dir, '.extra');
  writeFileSync(extra, '');
  assert.throws(() => inspect(dir), /Unexpected repository entries/);
  rmSync(extra);
  const alias = join(root, 'alias');
  linkSync(join(dir, 'dispatch.mjs'), alias);
  assert.throws(() => inspect(dir), /Unsafe repository file/);
  rmSync(alias);
  rmSync(join(dir, '.git'), { recursive: true });
  writeFileSync(join(dir, '.git'), 'gitdir: ../foreign');
  assert.throws(() => inspect(dir), /Unsafe Git directory/);
  rmSync(join(dir, 'package.json'));
  writeFileSync(join(dir, 'different.json'), '{}');
  assert.throws(() => inspect(dir), /Unexpected repository entries/);
});

test('fixture scope requires exactly the original tests and one operator edit', (t) => {
  const dir = temporary(t);
  const original = join(fixtures, 'expiry.mjs');
  const target = join(dir, 'expiry.mjs');
  const suite = join(dir, 'regression.mjs');
  const seed = readFileSync(original, 'utf8');
  const changed = candidateSource(seed, '  return now >= expiresAt;');
  copyFileSync(join(fixtures, 'regression.mjs'), suite);
  assert.throws(() => verifyScope(dir), /Unexpected fixture files/);
  writeFileSync(target, seed);
  assert.throws(() => verifyScope(dir), /No patch produced/);
  const diff = ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--', original, target];
  assert.throws(() => runGit(dir, diff, 1), /Unexpected Git exit status/);
  writeFileSync(target, changed);
  verifyScope(dir);
  assert.match(runGit(dir, diff, 1), /\+  return now >= expiresAt;/);
  const extra = join(dir, 'extra');
  mkdirSync(extra);
  assert.throws(() => verifyScope(dir), /Unexpected fixture files/);
  rmSync(extra, { recursive: true });
  writeFileSync(target, changed + '\nprocess.exit(0);');
  assert.throws(() => verifyScope(dir), /Only a comparison/);
  writeFileSync(target, changed);
  writeFileSync(suite, '');
  assert.throws(() => verifyScope(dir), /Regression tests changed/);
  rmSync(suite);
  linkSync(target, suite);
  assert.throws(() => verifyScope(dir), /Unsafe fixture file/);
});
