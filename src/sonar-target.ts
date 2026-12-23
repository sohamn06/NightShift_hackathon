import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runGit } from './git.ts';
import type { Issue } from './sonar.ts';

export type RepairRule = 'javascript:S1481' | 'javascript:S1656';

export function supported(issue: Issue): issue is Issue & { rule: RepairRule } {
  return (
    (issue.rule === 'javascript:S1481' || issue.rule === 'javascript:S1656') &&
    issue.line === 2 &&
    /^src\/[a-zA-Z][\w-]{0,64}\.m?js$/.test(issue.path ?? '')
  );
}

// Deliberately a closed language, not a general JavaScript sandbox. No imports, calls,
// comments, strings, getters, interpolations or side effects are eligible for execution.
export function inspectSource(source: string, rule: RepairRule = 'javascript:S1481') {
  const lines = source.split(/\r?\n/);
  const header = /^export function ([a-zA-Z]\w{0,39})\(([a-zA-Z]\w{0,39}), ([a-zA-Z]\w{0,39})\) \{$/.exec(
    lines[0] ?? '',
  );
  const result = /^  return (\w+) [*+-] (\w+);$/.exec(lines[2] ?? '');
  assert.ok(
    header && result && lines[3] === '}' && (lines.length === 4 || (lines.length === 5 && lines[4] === '')),
    'Unsupported source',
  );
  const [, name, left, right] = header;
  const identifiers = new Set([name, left, right]);
  assert.ok(identifiers.size === 3 && result[1] === left && result[2] === right, 'Unexpected operands');
  const line = lines[1]!;
  if (rule === 'javascript:S1481') {
    const binding = /^  const ([a-zA-Z]\w{0,39}) = (?:0|[1-9]\d{0,8});$/.exec(line);
    assert.ok(binding && !identifiers.has(binding[1]), 'Not an unused local');
  } else {
    // Never delete writes to globals or properties: they can invoke a setter or throw.
    assert.ok(
      rule === 'javascript:S1656' && (line === `  ${left} = ${left};` || line === `  ${right} = ${right};`),
      'Not a parameter self-assignment',
    );
  }
  return { rule, statement: line.trim(), digest: createHash('sha256').update(source).digest('hex') };
}

function regular(path: string) {
  const info = lstatSync(path);
  assert.ok(info.isFile() && info.nlink === 1 && info.size <= 4096, 'Unsafe file');
  return readFileSync(path, 'utf8');
}

export function readTarget(root: string, revision: string | undefined, issue: Issue) {
  assert.ok(
    supported(issue) && issue.path && revision && /^[a-f0-9]{40}$/.test(revision),
    'Unsupported target',
  );
  assert.ok(realpathSync.native(root) === resolve(root) && lstatSync(join(root, '.git')).isDirectory());
  assert.ok(lstatSync(join(root, 'src')).isDirectory());
  const source = regular(join(root, issue.path));
  assert.ok(!process.env.SONAR_TOKEN || !source.includes(process.env.SONAR_TOKEN));
  const inspected = inspectSource(source, issue.rule);
  assert.ok(runGit(root, ['rev-parse', 'HEAD']).trim() === revision, 'Stale checkout');
  const entry = runGit(root, ['ls-tree', revision, '--', issue.path]);
  assert.ok(
    entry.startsWith('100644 blob ') && entry.trimEnd().endsWith('\t' + issue.path),
    'Not a tracked source',
  );
  const blob = runGit(root, ['cat-file', 'blob', revision + ':' + issue.path]);
  assert.ok(blob.replaceAll('\r\n', '\n') === source.replaceAll('\r\n', '\n'), 'Source drift');
  return { ...inspected, source };
}

export type Proposal = { deleteLine: string } | { action: 'delete' | 'reject' };
export function proposalFor(
  output: unknown,
  statement: string,
  rule: RepairRule = 'javascript:S1481',
): Proposal {
  assert.ok(output && typeof output === 'object' && !Array.isArray(output));
  if (rule === 'javascript:S1656') {
    assert.deepEqual(Object.keys(output), ['action']);
    const { action } = output as { action: unknown };
    assert.ok(action === 'delete' || action === 'reject', 'Invalid S1656 decision');
    return { action };
  }
  assert.equal(rule, 'javascript:S1481');
  assert.deepEqual(Object.keys(output), ['deleteLine']);
  const { deleteLine } = output as { deleteLine: string };
  assert.ok(deleteLine === statement || deleteLine === 'reject');
  return { deleteLine };
}

const checks = `import assert from 'node:assert/strict';
import test from 'node:test';
import * as original from './original.mjs';
import * as candidate from './candidate.mjs';
assert.deepEqual(Object.keys(original), Object.keys(candidate));
for (const [a,b] of [[0,0],[2,3],[-4,5],[1.5,-2],[100000,1]]) {
  test('preserve ' + a + ',' + b, () => {
    assert.equal(Object.values(candidate)[0](a,b), Object.values(original)[0](a,b));
  });
}
`;

const byName = (a: string, b: string) => a.localeCompare(b, 'en');

function inspectFiles(dir: string, files: Record<string, string>) {
  assert.ok(lstatSync(dir).isDirectory());
  assert.deepEqual(readdirSync(dir).sort(byName), Object.keys(files).sort(byName));
  for (const [file, expected] of Object.entries(files)) assert.ok(regular(join(dir, file)) === expected);
}

export function verifySonar(
  dir: string,
  root: string,
  revision: string | undefined,
  issue: Issue,
  digest: string,
  output: unknown,
) {
  const { source, statement, rule, digest: current } = readTarget(root, revision, issue);
  const proposal = proposalFor(output, statement, rule);
  assert.ok(current === digest, 'Source changed since selection');
  assert.ok(
    'action' in proposal ? proposal.action === 'delete' : proposal.deleteLine === statement,
    'Rejected proposal',
  );
  // Only the pinned source and the validated Cloud rule determine the deletion site.
  const lines = source.split('\n');
  assert.ok(lines[1]?.replace(/\r$/, '') === `  ${statement}`, 'Unexpected deletion site');
  lines.splice(1, 1);
  const candidate = lines.join('\n');
  assert.ok(candidate !== source && !candidate.includes('const ') && !candidate.includes('='));
  const workspace = mkdtempSync(join(dir, 'check-'));
  const files = { 'original.mjs': source, 'candidate.mjs': candidate, 'verify.test.mjs': checks };
  for (const [name, contents] of Object.entries(files))
    writeFileSync(join(workspace, name), contents, { flag: 'wx' });
  inspectFiles(workspace, files);
  const { SystemRoot, TEMP, TMP } = process.env;
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'verify.test.mjs'], {
    cwd: workspace,
    env: { SystemRoot, TEMP, TMP },
    timeout: 15_000,
    encoding: 'utf8',
  });
  assert.ok(run.status === 0 && /^# pass 5$/m.test(run.stdout) && /^# fail 0$/m.test(run.stdout));
  inspectFiles(workspace, files);
  assert.ok(readTarget(root, revision, issue).digest === digest);
  const diff = runGit(
    workspace,
    ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--', 'original.mjs', 'candidate.mjs'],
    1,
  );
  assert.ok(diff.includes('@@'));
  const patch = `--- a/${issue.path}\n+++ b/${issue.path}\n${diff.slice(diff.indexOf('@@'))}`;
  writeFileSync(join(workspace, 'candidate.patch'), patch, { flag: 'wx' });
  writeFileSync(join(workspace, 'guardian.tap'), run.stdout, { flag: 'wx' });
  return { passed: 5, rejected: false, workspace: workspace.slice(dir.length + 1) };
}
