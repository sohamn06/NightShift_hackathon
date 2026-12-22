import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { begin, duration } from './cli.ts';
import { acquire, Ledger, type Shift } from './ledger.ts';
import { preflight } from './preflight.ts';
import { reconcile } from './workflow.ts';

const workerPath = new URL('./cli.ts', import.meta.url);
const maxRestarts = 2;

export function restartAllowed(s: Shift, now: number) {
  return s.state === 'running' && (s.restarts ?? 0) < maxRestarts && now < s.deadline;
}

async function watch(store: Ledger, s: Shift) {
  const child = fork(workerPath, ['worker', s.id]);
  let reason = 'exit';
  let stopping = false;
  const stop = () => {
    stopping = true;
    child.kill('SIGTERM');
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const launched = Date.now();
  const watchdog = setInterval(() => {
    const current = store.latest();
    if (current?.id !== s.id || current.state !== 'running') return;
    if (Date.now() - Math.max(launched, current.heartbeat) > 90_000 || Date.now() > s.deadline + 300_000) {
      reason = 'watchdog';
      child.kill('SIGKILL');
    }
  }, 10_000);
  // Only a rehearsal requests fault injection. Ordinary workers never send this message.
  if (s.rehearsal && !s.restarts)
    child.once('message', (message) => {
      const saved = store.latest();
      if (
        saved?.id === s.id &&
        saved.operation === 'proposed' &&
        saved.checkpoint?.nextNodeIds.includes('guardian')
      ) {
        assert.deepEqual(message, { id: s.id, checkpoint: saved.checkpoint.id });
        if (child.kill('SIGKILL')) reason = 'rehearsal-kill';
      }
    });
  try {
    const [code, signal] = await once(child, 'exit');
    return { code, signal, worker: child.pid, reason, stopping };
  } finally {
    clearInterval(watchdog);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

async function supervise(store: Ledger, shift: Shift) {
  let s = shift;
  while (s.state === 'running') {
    const exit = await watch(store, s);
    const saved = store.latest();
    assert.ok(saved?.id === s.id, 'Unexpected shift change');
    s = saved;
    if (exit.stopping) return false;
    if (s.state !== 'running') return exit.code === 0 && s.state === 'completed';
    store.record(s, 'worker.interrupted', { ...exit, checkpoint: s.checkpoint?.id });
    reconcile(s, store);
    if (!restartAllowed(s, Date.now())) {
      s.state = 'blocked';
      s.ended = Date.now();
      store.record(s, 'shift.blocked', { reason: 'Restart budget exhausted or deadline reached' });
      store.report(s);
      return false;
    }
    s.restarts = (s.restarts ?? 0) + 1;
    await delay(1000 * s.restarts);
    store.record(s, 'shift.resumed', { restart: s.restarts });
  }
  return false;
}

export function checkRehearsal(store: Ledger) {
  const s = store.latest();
  assert.ok(s?.rehearsal && s.state === 'completed' && (s.monitoredMs ?? 0) >= 1_800_000);
  const events = store.events(s.id);
  const killed = events.find((e) => e.event === 'worker.interrupted' && e.reason === 'rehearsal-kill');
  assert.ok(
    killed?.checkpoint &&
      events.some(
        (e) => e.event === 'omega.resuming' && e.checkpoint === killed.checkpoint && e.pid !== killed.worker,
      ),
  );
  for (const event of ['repair.requested', 'repair.proposed', 'guardian.executed', 'guardian.verified']) {
    assert.equal(events.filter((e) => e.event === event).length, 1, event);
  }
  assert.ok(s.operation === 'verified' && s.scans > 1 && s.findings.length === 3);
  console.log('Rehearsal verified:', s.id);
}

async function main(command: string, args: string[]) {
  const store = new Ledger();
  const lock = acquire(store.root, 'supervisor');
  try {
    const rehearsal = command === 'rehearsal';
    const resume = command === 'resume';
    assert.ok(command === 'start' || rehearsal || resume);
    if (rehearsal) args = ['--duration', '32m', '--interval', '3m'];
    const { values } = parseArgs({
      args,
      options: { duration: { type: 'string', default: '5m' }, interval: { type: 'string' } },
    });
    const requested = resume
      ? Math.max(0, (store.latest()?.deadline ?? 0) - Date.now())
      : duration(values.duration);
    const checks = preflight(store, requested, resume);
    assert.ok(checks.ready, 'Environment preflight blocked the shift');
    const s = begin(store, !resume, args, rehearsal ? 'rehearsal' : 'normal');
    store.record(s, 'preflight.passed', { checks });
    if (!(await supervise(store, s))) process.exitCode = 1;
    else if (s.rehearsal) checkRehearsal(store);
  } finally {
    lock.close();
    store.db.close();
  }
}

if (import.meta.main) await main(process.argv[2] ?? '', process.argv.slice(3));
