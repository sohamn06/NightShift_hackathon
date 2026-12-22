import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { data } from '../src/fixture.ts';
import { trustedGit } from '../src/git.ts';
import { acquire, Ledger, newShift } from '../src/ledger.ts';
import { powerCheck, preflight } from '../src/preflight.ts';

const power = 'Current AC Power Setting Index: 0x00000000\nCurrent DC Power Setting Index: 0x00000001';

// Exercise real SQLite and worker locks without requiring CI machines to have local model tools.
function environment(t: TestContext) {
  mkdirSync(data, { recursive: true });
  const root = mkdtempSync(join(data, 'test-preflight-'));
  const store = new Ledger(root);
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    store.db.close();
    rmSync(root, { recursive: true });
  });
  const commands = new Map([
    [trustedGit(), 'git version 2.56.0'],
    ['ollama', 'NAME ID\nqwen3.5:4b local'],
    ['tirion', 'test CLI'],
    ['powershell.exe', 'Online'],
    ['powercfg', power],
  ]);
  t.mock.method(childProcess, 'spawnSync', (command: string) => {
    const stdout = commands.get(command);
    return { status: stdout === undefined ? 1 : 0, stdout };
  });
  syncBuiltinESMExports();
  return { store, commands };
}

test('preflight distinguishes a fresh shift, a valid resume and a locked worker', (t) => {
  const { store } = environment(t);
  assert.equal(preflight(store, 5000).ready, true);
  assert.deepEqual(preflight(store, 5000, true).blockers, ['No shift to resume']);
  store.record(newShift(5000, 1000), 'test.running');
  assert.deepEqual(preflight(store, 5000).blockers, ['Interrupted shift: resume it first']);
  assert.equal(preflight(store, 5000, true).ready, true);
  const lock = acquire(store.root);
  try {
    assert.deepEqual(preflight(store, 5000, true).blockers, ['Worker or ledger locked']);
  } finally {
    lock.close();
  }
});

test('preflight fails closed without trusted Git, Tirion or the exact local model', (t) => {
  const { store, commands } = environment(t);
  commands.set(trustedGit(), '');
  assert.equal(preflight(store, 5000).ready, false);
  commands.set('git', 'git version 2.56.0');
  commands.delete('tirion');
  commands.set('ollama', 'qwen3.5:4b-other local');
  t.mock.method(realpathSync, 'native', () => join(store.root, 'git'));
  const result = preflight(store, 5000);
  assert.equal(result.ready, false);
  assert.deepEqual(result.blockers, [
    'Trusted Git unavailable or unsafe',
    'Tirion CLI unavailable',
    'Ollama or local qwen3.5:4b unavailable',
  ]);
});

test('malformed power values cannot masquerade as a disabled timeout', () => {
  for (const bad of ['0x0garbage', '0x', '0x000000000', 'not-hex']) {
    const result = powerCheck(power.replace('0x00000000', bad), 'Online', 5000);
    assert.ok(Number.isNaN(result.ac));
    assert.equal(result.safe, false);
  }
  assert.equal(powerCheck(power, 'Offline', 999).safe, true);
  assert.equal(powerCheck(power, 'Offline', 1000).safe, false);
  assert.equal(powerCheck(power, 'Unknown', 1).safe, false);
});
