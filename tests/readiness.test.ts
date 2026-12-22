import assert from 'node:assert/strict';
import test from 'node:test';
import { gapLimitMs, newShift, sample, status } from '../src/ledger.ts';
import { powerCheck } from '../src/preflight.ts';
import { restartAllowed } from '../src/supervisor.ts';

const timeouts = `Current AC Power Setting Index: 0x00002a30
  Current DC Power Setting Index: 0x000000b4`;

test('power checks distinguish AC, battery, disabled timers and unknown readings', () => {
  assert.deepEqual(powerCheck(timeouts, 'Online', 1_920_000), { ac: 10800, battery: 180, safe: true });
  assert.equal(powerCheck(timeouts, 'Online', 21_600_000).safe, false);
  assert.equal(powerCheck(timeouts, 'Offline', 180_000).safe, false);
  assert.equal(powerCheck(timeouts, 'Unknown', 1000).safe, false);
  assert.equal(powerCheck('not a power plan', 'Online', 1000).safe, false);
  assert.equal(powerCheck(timeouts.replace('2a30', '0000'), 'Online', 21_600_000).safe, true);
});

test('monitored time excludes startup, restarts, late intervals and clock reversals', () => {
  const s = newShift(60_000, 5000);
  const start = s.started;
  sample(s, start + 3000, true);
  sample(s, start + 8000, false);
  assert.equal(s.monitoredMs, 5000);
  assert.equal(sample(s, start + 12_000, true).reason, 'restart');
  assert.equal(sample(s, start + 12_000 + gapLimitMs + 1, false).reason, 'late');
  assert.equal(sample(s, start + 26_000, false).reason, 'clock-reversal');
  sample(s, start + 31_000, false);
  s.ended = start + 31_000;
  const report = status(s);
  assert.equal(report.heartbeatGaps, 3);
  assert.equal(report.monitoredMs, 10_000);
  assert.equal(report.wallMs, 31_000);
  assert.equal(report.unmonitoredMs, 21_000);
  assert.equal(report.durationMet, false);
});

test('elapsed time alone cannot satisfy a monitored target', () => {
  const s = newShift(1_920_000, 180_000);
  s.targetMs = 1_800_000;
  s.ended = s.deadline;
  s.monitoredMs = 1_799_999;
  assert.equal(status(s).durationMet, false);
  s.monitoredMs++;
  assert.equal(status(s).durationMet, true);
});

test('supervision never restarts a finished shift, expired shift or exhausted budget', () => {
  const s = newShift(5000, 1000);
  assert.ok(restartAllowed(s, s.started));
  assert.equal(restartAllowed(s, s.deadline), false);
  assert.equal(restartAllowed({ ...s, state: 'completed' }, s.started), false);
  assert.equal(restartAllowed({ ...s, state: 'blocked' }, s.started), false);
  assert.equal(restartAllowed({ ...s, restarts: 2 }, s.started), false);
});
