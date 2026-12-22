import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { revision, setupRepo } from './demo.ts';
import { acquire, Ledger, newShift, status, sample, heartbeatMs, type Shift } from './ledger.ts';
import { cycle, reconcile } from './workflow.ts';

export function duration(text: string) {
  const match = /^([1-9]\d{0,5})(s|m|h)$/.exec(text);
  assert.ok(match, 'Expected a duration like 90s, 10m or 6h');
  const ms = Number(match[1]) * (match[2] === 's' ? 1000 : match[2] === 'm' ? 60_000 : 3_600_000);
  assert.ok(ms <= 86_400_000, 'Maximum duration is 24h');
  return ms;
}

export function begin(
  store: Ledger,
  start: boolean,
  args: string[],
  mode: 'normal' | 'pilot' | 'rehearsal' = 'normal',
) {
  const existing = store.latest();
  if (!start) {
    assert.equal(args.length, 0, 'Resume uses the saved deadline and interval');
    assert.ok(existing?.state === 'running', 'No interrupted shift');
    assert.equal(existing.revision, revision, 'Demo revision changed');
    reconcile(existing, store);
    store.record(existing, 'shift.resumed');
    return existing;
  }
  assert.notEqual(existing?.state, 'running', 'Resume the interrupted shift first');
  const { values } = parseArgs({
    args,
    options: {
      duration: { type: 'string', default: '5m' },
      interval: { type: 'string', default: '30s' },
    },
  });
  const s = newShift(duration(values.duration), duration(values.interval), mode === 'pilot');
  if (mode === 'rehearsal') {
    s.rehearsal = true;
    s.targetMs = 30 * 60_000;
  }
  mkdirSync(store.dir(s));
  setupRepo(join(store.dir(s), 'repo'));
  store.record(s, 'shift.started', {
    deadline: s.deadline,
    interval: s.interval,
    pilot: s.pilot,
    rehearsal: s.rehearsal,
    targetMs: s.targetMs,
  });
  return s;
}

export async function runCycle(s: Shift, store: Ledger, api?: Parameters<typeof cycle>[2]) {
  const interrupt =
    process.send && (s.pilot || (s.rehearsal && !s.restarts))
      ? async () => {
          process.send?.({ checkpoint: s.checkpoint?.id, id: s.id });
          await delay(15_000);
          throw new Error('Pilot supervisor missed interruption');
        }
      : undefined;
  try {
    await cycle(s, store, api, interrupt);
    s.checkpoint = undefined;
    s.retries = 0;
    s.nextScan = Date.now() + s.interval;
    store.record(s, 'cycle.completed', { operation: s.operation });
  } catch {
    reconcile(s, store);
    s.retries++;
    s.nextScan = Date.now() + 2000 * s.retries;
    if (s.retries > 2) s.state = 'blocked';
    store.record(s, 'cycle.failed', { failures: s.retries, next: s.checkpoint?.nextNodeIds });
  }
}

export async function runShift(s: Shift, store: Ledger, api?: Parameters<typeof cycle>[2]) {
  let first = true;
  const beat = () => {
    const interval = sample(s, Date.now(), first);
    first = false;
    store.record(s, 'heartbeat', {
      scans: s.scans,
      operation: s.operation,
      ...interval,
      atMs: s.heartbeat,
      monitoredMs: s.monitoredMs,
    });
  };
  beat();
  const timer = setInterval(beat, heartbeatMs);
  try {
    while (s.state === 'running' && Date.now() < s.deadline) {
      const remaining = s.targetMs === undefined ? Infinity : s.targetMs - (s.monitoredMs ?? 0);
      if (remaining <= 0) break;
      if (s.nextScan > Date.now()) {
        await delay(Math.max(0, Math.min(s.nextScan, s.deadline, s.heartbeat + remaining) - Date.now()));
        if (remaining !== Infinity && Date.now() >= s.heartbeat + remaining) beat();
        continue;
      }
      await runCycle(s, store, api);
      if (s.pilot && (s.scans >= 2 || ['uncertain', 'rejected'].includes(s.operation))) break;
    }
  } finally {
    clearInterval(timer);
    beat();
  }
  const blocked =
    s.state === 'blocked' ||
    !s.scans ||
    (s.targetMs !== undefined && (s.monitoredMs ?? 0) < s.targetMs) ||
    s.retries > 0 ||
    !!s.checkpoint ||
    (s.findings.length > 0 && s.operation !== 'verified');
  s.state = blocked ? 'blocked' : 'completed';
  s.ended = Date.now();
  store.record(s, `shift.${s.state}`);
  console.log(store.report(s));
  return !blocked;
}

async function main(command: string | undefined, args: string[]) {
  const store = new Ledger();
  try {
    if (command === 'status' || command === 'report') {
      const s = store.latest();
      assert.ok(s, 'No saved shift');
      console.log(command === 'status' ? JSON.stringify(status(s), null, 2) : store.report(s));
      return;
    }
    assert.ok(
      command === 'pilot' || command === 'resume' || command === 'worker',
      'Expected supervised worker, pilot, resume, status or report',
    );
    const lock = acquire();
    try {
      const shift = command === 'worker' ? store.latest() : begin(store, command === 'pilot', args, 'pilot');
      assert.ok(shift && shift.state === 'running' && shift.revision === revision);
      if (command === 'worker') assert.equal(shift.id, args[0]);
      const ok = await runShift(shift, store);
      if (!ok) process.exitCode = 1;
    } finally {
      lock.close();
    }
  } finally {
    store.db.close();
  }
}

if (import.meta.main) await main(process.argv[2], process.argv.slice(3));
