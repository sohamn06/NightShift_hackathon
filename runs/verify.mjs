// Read-only verifier for the formal run. No test replay, database writes, or model calls.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const id = '65f07374-c115-480f-bc7d-ace7bbafe3f1';
const original = process.argv[2] === '--original';
const dir = new URL(original ? `../.nightguard/${id}/` : `./${id}/`, import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const { summary: s, events, artifacts } = JSON.parse(read('morning.json'));
const md = read('morning.md');
const select = (kind) => events.filter((e) => e.event === kind);
function one(kind) {
  const matches = select(kind);
  assert.equal(matches.length, 1, kind);
  return matches[0];
}
assert.equal(s.id, id);
assert.equal(s.state, 'completed');
assert.equal(s.operation, 'verified');
assert.equal(s.pilot, false);
assert.equal(s.rehearsal, false);
assert.equal(events.length, 6134);
assert.ok(
  read('events.jsonl') === events.map((e) => JSON.stringify(e) + '\n').join(''),
  'event log mismatch',
);
assert.ok(events.every((e, i) => e.shift === id && (!i || e.time >= events[i - 1].time)));
assert.equal(events[0], one('shift.started'));
assert.equal(events.at(-1), one('shift.completed'));
assert.ok(
  md.split('## Timeline\n')[1] === events.map((e) => `- ${e.time} — ${e.event} (PID ${e.pid})\n`).join(''),
  'timeline mismatch',
);
for (const [k, v] of Object.entries(s)) assert.ok(md.includes(`- ${k}: ${v}\n`), k);
assert.deepEqual(
  artifacts,
  events.filter((e) => e.artifact).map((e) => e.artifact),
);
assert.equal(new Set(artifacts).size, 140);
assert.ok(artifacts.every((a) => /^(?:scan-\d+\.tap|guardian\.tap|candidate\.patch)$/.test(a)));
for (const name of new Set(artifacts)) assert.ok(md.includes(`- [${name}](${name})\n`));

const start = Date.parse(s.started);
const end = Date.parse(s.ended);
const target = Date.parse(s.deadline) - start;
const beats = select('heartbeat');
assert.equal(target, 7 * 3600000);
assert.equal(s.targetMs, target);
assert.equal(s.wallMs, end - start);
assert.equal(s.heartbeats, beats.length);
assert.equal(s.heartbeatGaps, 0);
assert.equal(s.restarts, 0);
assert.equal(s.recoveries, 0);
assert.equal(s.failedCycles, 0);
assert.equal(s.rejectedSafetyProbes, 0);
let previous = start;
let monitored = 0;
for (const [i, b] of beats.entries()) {
  assert.equal(b.previous, previous);
  assert.equal(b.pid, beats[0].pid);
  assert.equal(b.delta, b.atMs - previous);
  assert.ok(!b.reason && b.delta >= 0 && b.delta <= 15000);
  if (i) monitored += b.delta;
  assert.equal(b.monitoredMs, monitored);
  previous = b.atMs;
}
assert.equal(Date.parse(s.lastHeartbeat), previous);
assert.equal(s.longestHeartbeatMs, Math.max(...beats.map((b) => b.delta)));
assert.equal(s.monitoredMs, monitored);
assert.equal(s.unmonitoredMs, s.wallMs - monitored);
assert.equal(s.durationMet, monitored >= target);

const route = { provider: 'ollama', model: 'qwen3.5:4b' };
const checks = one('preflight.passed').checks;
assert.equal(checks.ready, true);
assert.deepEqual(checks.blockers, []);
assert.equal(checks.requestedMs, target);
assert.deepEqual(checks.repair, route);
const scans = select('scout.scanned');
const guardian = one('guardian.executed');
const handoff = one('guardian.handoff');
const request = one('repair.requested');
const proposal = one('repair.proposed');
assert.equal(s.repairRequests, 1);
assert.equal(s.guardianRuns, 1);
assert.equal(s.verifiedLocally, 3);
assert.deepEqual(request.route, route);
assert.deepEqual(request.findings, s.findings);
assert.deepEqual(proposal.receipt, {
  provider: route.provider,
  effective: route.model,
  steps: 1,
  status: 'completed',
});
assert.equal(handoff.revision, s.revision);
assert.equal(handoff.artifact, scans[0].artifact);
assert.deepEqual(handoff.failures, scans[0].failures);
assert.equal(handoff.scoutRun, scans[0].receipt.run);
assert.equal(guardian.scoutRun, handoff.scoutRun);
assert.ok(md.includes(`Scout ${guardian.scoutRun} → Guardian ${guardian.receipt.run}`));
assert.equal(scans.length, s.scans);
assert.equal(scans.length, 138);
const runs = new Set();
for (const e of [...scans, guardian]) {
  const r = e.receipt;
  assert.match(r.run, /^run_[a-f\d-]{36}$/);
  assert.equal(r.calls, 1);
  assert.equal(r.provider, 'ollama/qwen3.5:4b');
  assert.equal(r.tool, e === guardian ? 'verify_regressions' : 'run_regression');
  const { inputTokens, outputTokens, totalTokens } = r.usage;
  assert.ok(inputTokens > 0 && outputTokens > 0 && inputTokens + outputTokens === totalTokens);
  assert.ok(!runs.has(r.run));
  runs.add(r.run);
}
const checkpoints = select('omega.checkpoint');
assert.equal(new Set(checkpoints.map((e) => e.checkpoint)).size, 828);
const workflows = Object.values(Object.groupBy(checkpoints, (e) => e.workflow));
assert.equal(workflows.length, scans.length);
const cycles = select('cycle.completed');
assert.equal(cycles.length, scans.length);
for (const [i, group] of workflows.entries()) {
  assert.deepEqual(
    group.map((e) => e.next),
    [['scout'], ['repair'], ['guardian'], ['final'], [], []],
  );
  assert.deepEqual(
    group.map((e) => e.phase),
    [...Array(5).fill('after_superstep'), 'finished'],
  );
  assert.equal(cycles[i].operation, 'verified');
  assert.ok(
    group[0].time <= scans[i].time && scans[i].time <= group[1].time && group[5].time <= cycles[i].time,
  );
  assert.equal(scans[i].artifact, `scan-${i + 1}.tap`);
  assert.deepEqual(scans[i].additions, i ? [] : s.findings);
}
const verified = one('guardian.verified');
assert.equal(verified.artifact, 'guardian.tap');
assert.equal(one('guardian.diff').artifact, 'candidate.patch');
const order = [scans[0], request, proposal, handoff, guardian, verified, cycles[0]];
assert.ok(order.every((e, i) => !i || events.indexOf(e) > events.indexOf(order[i - 1])));
const rules = ['pickupClosed', 'fitsInVan', 'canRetry'];
const names = rules.flatMap((r) => [-1, 0, 1].map((n) => `${r} offset ${n}`));
assert.deepEqual(
  s.findings,
  rules.map((r) => `${r} offset 0`),
);
for (const e of [...scans, verified]) {
  const tap = read(e.artifact);
  const cases = [...tap.matchAll(/^(not )?ok (\d+) - (.+)$/gm)];
  assert.deepEqual(
    cases.map((c) => c[3]),
    names,
  );
  assert.deepEqual(
    cases.filter((c) => c[1]).map((c) => c[3]),
    e.failures,
  );
  assert.equal(e.passed, e === scans[0] ? 6 : 9);
  assert.equal(e.exit, e === scans[0] ? 1 : 0);
  assert.equal(cases.filter((c) => !c[1]).length, e.passed);
  for (const [k, n] of Object.entries({
    tests: 9,
    fail: e.failures.length,
    pass: e.passed,
    cancelled: 0,
    skipped: 0,
    todo: 0,
  })) {
    assert.ok(tap.includes(`# ${k} ${n}\n`), e.artifact);
  }
  assert.ok(
    md.includes(
      `- ${e.event}: ${e.passed} passed; failures: ${String(e.failures) || 'none'} ([TAP](${e.artifact}))\n`,
    ),
  );
}
const patch = read('candidate.patch');
assert.deepEqual(
  [...patch.matchAll(/^\+(?!\+)(.*)$/gm)].map((m) => m[1]),
  rules.map((r) => proposal.changes[r]),
);
assert.deepEqual(
  [...patch.matchAll(/^-(?!-)(.*)$/gm)].map((m) => m[1]),
  ['  return now > cutoff;', '  return parcelGrams < availableGrams;', '  return attempts <= maxAttempts;'],
);
const expected = ['events.jsonl', 'morning.md', 'morning.json', ...new Set(artifacts)].sort();
const manifest = JSON.parse(readFileSync(new URL(`./${id}/manifest.json`, import.meta.url), 'utf8'));
assert.equal(manifest.id, id);
assert.deepEqual(Object.keys(manifest.files).sort(), expected);
for (const name of expected) {
  const text = read(name);
  const key = original ? 'originalSha256' : 'exportSha256';
  assert.equal(createHash('sha256').update(text).digest('hex'), manifest.files[name][key], name);
  if (!original) {
    assert.ok(
      !/(?:file:\/\/|[a-z]:[\\/]|\/Users\/|\/home\/|\.nightguard[\\/]|bearer\s+|gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|-----BEGIN .*PRIVATE KEY|[\w.-]+@[\w.-]+\.[a-z]+)/i.test(
        text,
      ),
      `Sensitive data: ${name}`,
    );
  }
}
console.log({
  id,
  events: events.length,
  heartbeats: beats.length,
  workflows: workflows.length,
  checkpoints: checkpoints.length,
  agentRuns: runs.size,
  tapFiles: scans.length + 1,
  files: expected.length,
  wallMs: end - start,
  monitoredMs: monitored,
  uncreditedMs: end - start - monitored,
  sixHourMarginMs: monitored - 21600000,
  sevenHourTargetMet: s.durationMet,
});
