import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const fixtures = fileURLToPath(new URL('../fixtures/', import.meta.url));
export const data = fileURLToPath(new URL('../.nightguard/', import.meta.url));

export function log(event: string, fields: Record<string, unknown> = {}) {
  const record = JSON.stringify({ time: new Date().toISOString(), pid: process.pid, event, ...fields });
  mkdirSync(data, { recursive: true });
  appendFileSync(`${data}events.jsonl`, record + '\n');
  console.log(record);
}

// This probe only runs the fixed, reviewed fixture, never a model-supplied command.
export function regress(cwd = fixtures) {
  const run = runSuite(cwd, 'regression.mjs', 3);
  log('regression', run.result);
  return run;
}

// Only pass boolean assertion evidence to the model, not TAP paths, stacks or arbitrary diagnostics.
export function failureDetails(tap: string) {
  const details: string[] = [];
  for (const block of tap.split(/^not ok \d+ - /m).slice(1)) {
    const name = block.split(/\r?\n/, 1)[0];
    const expected = /^  expected: (true|false)$/m.exec(block)?.[1];
    const actual = /^  actual: (true|false)$/m.exec(block)?.[1];
    if (expected && actual) details.push(`${name}: expected ${expected}, got ${actual}`);
  }
  return details;
}

export function runSuite(cwd: string, suite: 'regression.mjs' | 'dispatch.test.mjs', count: number) {
  // Isolate the child from parent test-runner IPC and provider credentials.
  const { SystemRoot, TEMP, TMP, PATH } = process.env;
  const test = spawnSync(process.execPath, ['--test', '--test-reporter=tap', suite], {
    cwd,
    env: { SystemRoot, TEMP, TMP, PATH },
    encoding: 'utf8',
    timeout: 15_000,
  });
  if (test.error) throw test.error;
  const failures = Array.from(test.stdout.matchAll(/^not ok \d+ - (.+)$/gm), (m) => m[1] ?? 'unnamed');
  const passed = Number(/^# pass (\d+)/m.exec(test.stdout)?.[1]);
  assert.equal(passed + failures.length, count, 'Incomplete regression run');
  assert.equal(test.status, failures.length ? 1 : 0, 'Unexpected test exit');
  const result = { passed, failures, exit: test.status };
  return { result, tap: test.stdout };
}
