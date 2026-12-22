import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Ledger } from './ledger.ts';

const cli = fileURLToPath(new URL('./cli.ts', import.meta.url));
const store = new Ledger();
try {
  const worker = fork(cli, ['pilot', '--duration', '5m', '--interval', '5s'], { timeout: 330_000 });
  let killed: { id: string; checkpoint: string } | undefined;
  worker.once('message', (message) => {
    const state = store.latest();
    if (state?.operation === 'proposed' && state.checkpoint?.nextNodeIds.includes('guardian')) {
      const expected = { id: state.id, checkpoint: state.checkpoint.id };
      assert.deepEqual(message, expected);
      if (worker.kill('SIGKILL')) killed = expected;
    }
  });
  const [code, signal] = await once(worker, 'exit');
  assert.ok(killed && code !== 0, 'Worker did not reach the durable repair checkpoint');
  const interrupted = store.latest();
  assert.ok(interrupted && interrupted.id === killed.id);
  store.record(interrupted, 'pilot.external-kill', {
    worker: worker.pid,
    code,
    signal,
    checkpoint: killed.checkpoint,
  });
  const recovery = fork(cli, ['resume'], { timeout: 330_000 });
  const [exit] = await once(recovery, 'exit');
  assert.equal(exit, 0, 'Recovery worker failed');
  const s = store.latest();
  assert.ok(s && s.id === killed.id && s.state === 'completed');
  const events = store.events(s.id);
  const count = (name: string) => events.filter((e) => e.event === name).length;
  assert.equal(count('repair.requested'), 1);
  assert.equal(count('repair.proposed'), 1);
  assert.equal(count('guardian.canary.rejected'), 1);
  assert.equal(count('guardian.verified'), 1);
  assert.ok(
    events.some(
      (e) => e.event === 'omega.resuming' && e.checkpoint === killed?.checkpoint && e.pid === recovery.pid,
    ),
  );
  assert.equal(s.scans, 2);
  assert.equal(s.findings.length, 3);
  assert.equal(s.operation, 'verified');
  assert.equal(events.filter((e) => e.event === 'scout.scanned').at(-1)?.passed, 9);
  console.log('Pilot passed:', s.id);
} finally {
  store.db.close();
}
