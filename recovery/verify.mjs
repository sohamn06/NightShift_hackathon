// Offline, read-only verification. Only reviewed public files enter the dashboard build.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const approvedManifest = '5e915b86286ba3fd8cf049a7703aed4d9c2027131c9892c9b3e35b866bdd1a3a';
const files = ['REPORT.md', 'candidate.patch', 'guardian.tap', 'recovery.json', 'scan-1.tap', 'scan-2.tap'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sensitive = /file:\/\/|(?<![a-z])[a-z]:[\\/]|\/(?:Users|home|tmp|private)\/|\.(?:nightguard|omega|tirion)[\\/]|bearer\s+|gh[pousr]_|github_pat_|sk-[\w-]{16}|-----BEGIN .*PRIVATE KEY|[\w.-]+@[\w.-]+\.[a-z]+|(?:password|api[_-]?key|secret|access[_-]?token|authorization)["']?\s*[:=]/i;

export function verifyRecovery(dir = join(import.meta.dirname, 'evidence')) {
  assert(lstatSync(dir).isDirectory());
  assert.deepEqual(readdirSync(dir).sort(), [...files, 'manifest.json'].sort());
  const assets = new Map();
  function load(name, digest) {
    const path = join(dir, name);
    assert(lstatSync(path).isFile(), name);
    const bytes = readFileSync(path);
    assert.equal(hash(bytes), digest, `SHA-256 mismatch: ${name}`);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    assert.doesNotMatch(text, sensitive, `Potential private data: ${name}`);
    assets.set(name, bytes);
    return text;
  }
  const manifest = JSON.parse(load('manifest.json', approvedManifest));
  assert.deepEqual(Object.keys(manifest.files).sort(), files);
  for (const name of files) load(name, manifest.files[name].exportSha256);
  const doc = JSON.parse(assets.get('recovery.json'));
  assert.equal(doc.id, manifest.id);
  validateRecovery(doc, assets);
  return { doc, assets };
}

function checkInterruption(doc, { first, request, proposal, saved, resume, omega, guardian, verified, last }) {
  const [launch, before, kill, exit, after] = doc.observations;
  assert.deepEqual(doc.observations.map(o => o.observation), ['launch', 'beforeKill', 'killSent', 'exit', 'afterExit']);
  assert.deepEqual(after, { ...before, utc: after.utc, observation: 'afterExit' });
  assert.equal(before.id, doc.id);
  assert.equal(before.state, 'running');
  assert.equal(before.operation, 'proposed');
  assert.equal(before.requests, 1);
  assert.equal(before.proposals, 1);
  assert.equal(before.guardianHandoffs, 0);
  assert.deepEqual(before.next, saved.next);
  assert.equal(before.checkpoint, saved.checkpoint);
  assert.equal(omega.checkpoint, saved.checkpoint);
  assert.match(before.checkpointSha256, /^[0-9a-f]{64}$/);
  assert.equal(before.proposalSha256, hash(JSON.stringify(proposal.changes)));
  assert.equal(kill.signal, 'SIGKILL');
  assert.equal(exit.signal, kill.signal);
  assert([launch.worker, kill.worker, exit.worker, first.pid, request.pid, proposal.pid, saved.pid].every(pid => pid === doc.originalPid));
  assert.notEqual(doc.originalPid, doc.recoveryPid);
  assert([omega, guardian, verified, last].every(e => e.pid === doc.recoveryPid));
  assert.deepEqual([doc.saved, doc.killed, doc.exited, doc.resumed, doc.omegaResume],
    [saved.time, kill.utc, exit.utc, resume.time, omega.time]);
  const times = [launch.utc, doc.started, first.time, request.time, proposal.time, saved.time, before.utc, kill.utc,
    exit.utc, after.utc, resume.time, omega.time, guardian.time, verified.time, last.time, doc.ended];
  assert(times.every((time, i) => Number.isFinite(Date.parse(time)) && (!i || time > times[i - 1])), 'Recovery order');
}

function checkTests(doc, assets, records) {
  const names = ['scan-1.tap', 'guardian.tap', 'scan-2.tap'];
  let baseline;
  assert.equal(doc.tests.length, 3);
  records.forEach(({ time, artifact, passed, failures, exit }, i) => {
    assert.deepEqual(doc.tests[i], { time, artifact, passed, failures, exit });
    assert.equal(artifact, names[i]);
    assert.equal(passed, i === 0 ? 6 : 9);
    assert.equal(exit, i === 0 ? 1 : 0);
    const tap = assets.get(artifact).toString();
    const cases = [...tap.matchAll(/^(not )?ok \d+ - (.+)$/gm)];
    const titles = cases.map(m => m[2]);
    baseline ??= titles;
    assert.equal(new Set(titles).size, 9);
    assert.deepEqual(titles, baseline);
    assert.deepEqual(cases.filter(m => m[1]).map(m => m[2]), failures);
    assert.equal(failures.length, 9 - passed);
    for (const [key, value] of Object.entries({ tests: 9, pass: passed, fail: 9 - passed, skipped: 0, todo: 0 })) {
      assert.match(tap, new RegExp(`^# ${key} ${value}$`, 'm'));
    }
  });
  // The baseline had paths removed. These three files are byte-identical to the capture.
  for (const name of ['guardian.tap', 'scan-2.tap', 'candidate.patch']) {
    assert.equal(hash(assets.get(name)), doc.hashes[name]);
  }
}

export function validateRecovery(doc, assets) {
  assert.equal(doc.kind, 'final_engine_recovery');
  assert.equal(doc.id, '3c557d88-d47b-4571-83a3-debfd1e2df1b');
  assert.equal(doc.engine, 'f282c660c94f3ede4288811f0a0c916ca4a951f3');
  assert.equal(doc.result, 'PASS');
  assert.equal(Date.parse(doc.ended) - Date.parse(doc.started), doc.wallMs);
  assert.equal(doc.monitoredMs + doc.unmonitoredMs, doc.wallMs);
  assert.equal(doc.durationMet, doc.monitoredMs >= doc.targetMs);
  const events = doc.timeline;
  assert(events.every((e, i) => e.shift === doc.id && (!i || e.time >= events[i - 1].time)));
  const all = kind => events.filter(e => e.event === kind);
  function one(kind) {
    const matches = all(kind);
    assert.equal(matches.length, 1, kind);
    return matches[0];
  }
  const request = one('repair.requested');
  const proposal = one('repair.proposed');
  const saved = all('omega.checkpoint').find(e => e.checkpoint === doc.checkpoint);
  assert.deepEqual(saved.next, ['guardian']);
  const resume = one('shift.resumed');
  const omega = one('omega.resuming');
  const guardian = one('guardian.executed');
  const verified = one('guardian.verified');
  const [first, last] = all('scout.scanned');
  assert.equal(all('scout.scanned').length, 2);
  assert.equal(doc.requests, all('repair.requested').length);
  assert.equal(doc.duplicates, doc.requests - 1);
  assert.equal(doc.requestsAfterRestart, 0);
  assert.equal(doc.failedCycles, all('cycle.failed').length);
  assert.equal(doc.failedCycles, 0);
  assert.equal(one('guardian.canary.rejected').pid, omega.pid);
  assert.equal(one('guardian.handoff').scoutRun, first.receipt.run);
  assert.equal(guardian.scoutRun, first.receipt.run);
  assert.deepEqual(request.findings, first.failures);
  assert.deepEqual(request.route, { provider: 'ollama', model: 'qwen3.5:4b' });
  assert.deepEqual(proposal.receipt, { effective: request.route.model, provider: request.route.provider, steps: 1, status: 'completed' });
  assert.deepEqual(doc.receipts, [first, proposal, guardian, last].map(({ time, event, receipt }) => ({ time, event, receipt })));
  assert.equal(new Set([first, guardian, last].map(e => e.receipt.run)).size, 3);
  for (const e of [first, guardian, last]) {
    assert.equal(e.receipt.provider, 'ollama/qwen3.5:4b');
    assert.equal(e.receipt.tool, e === guardian ? 'verify_regressions' : 'run_regression');
    assert.equal(e.receipt.calls, 1);
  }
  checkTests(doc, assets, [first, verified, last]);
  checkInterruption(doc, { first, request, proposal, saved, resume, omega, guardian, verified, last });
  assert.equal(one('shift.completed').time, doc.ended);
  const earlier = doc.earlierAttempt;
  assert.equal(earlier.summary.id, '02da1912-4b51-45ea-be0c-630298cf2e06');
  assert.equal(earlier.summary.state, 'blocked');
  assert.equal(earlier.summary.operation, 'uncertain');
  assert.equal(earlier.summary.guardianRuns, 0);
  assert(earlier.summary.ended < doc.started && earlier.timeline.every(e => e.shift === earlier.summary.id));
  assert.deepEqual(earlier.timeline.map(e => e.event), ['scout.scanned', 'repair.requested', 'repair.uncertain', 'shift.blocked']);
}

if (import.meta.main) {
  const { doc, assets } = verifyRecovery();
  console.log({ result: doc.result, shift: doc.id, verifiedFiles: assets.size, checkpoint: doc.checkpoint,
    worker: [doc.originalPid, doc.recoveryPid], requests: doc.requests, duplicates: doc.duplicates,
    passed: doc.tests.map(t => t.passed), earlierAttempt: doc.earlierAttempt.summary.state });
}
