// Custodian-only, read-only export of the reviewed Phase 2 SonarQube demo and clean engine scan.
// Never prints or forwards raw Tirion transcripts, tokens, credentials, or private SQLite databases.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { globSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../.nightguard/sonar/', import.meta.url));
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const evidenceDir = fileURLToPath(new URL('./evidence/', import.meta.url));

const project = 'sohamn06_NightGuard-sonar-demo';
const finding = {
  id: 'AaKe-kqpxf2QhHODfQJx',
  rule: 'javascript:S1656',
  severity: 'MAJOR',
  path: 'src/total.js',
  line: 2,
};
const baseline = '852958e82c71e47df0babde2481528b536471ce8';
const repairCommit = '6ca96e950eeea6ba6398e8213a25ab76a7888772';
const merged = 'c8e69462e4a925f73cc3e4d88ac0dd01047f7a6f';
const success = '6b3c2f79-2889-4504-b443-619fa2b9054d';
const run = `852958e-constrained/${success}`;
const check = `${run}/check-KtK6SN`;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const utc = (value) => new Date(value).toISOString();

const SENSITIVE_PATTERN =
  /(?:file:\/\/|(?<![a-zA-Z])[a-z]:[\\/]|\/Users\/|\/home\/|\.nightguard[\\/]|bearer\s+|gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|-----BEGIN .*PRIVATE KEY|[\w.-]+@[\w.-]+\.[a-z]+)/i;

function assertSanitized(name, text) {
  assert.ok(!SENSITIVE_PATTERN.test(text), `Sensitive data detected in ${name}`);
  return text;
}

function load(name) {
  const path = join(root, name);
  assert.ok(lstatSync(path).isFile());
  return readFileSync(path, 'utf8');
}

function loadRepo(rel) {
  const path = join(repoRoot, rel);
  assert.ok(lstatSync(path).isFile());
  return readFileSync(path, 'utf8');
}

// Never forward an arbitrary file from the private workspace, even if its name matches.
const files = new Map([
  ['candidate.patch', [`${check}/candidate.patch`, '67ae851295fc8de1e8f546589ff0c8c58240701dcb45e0cf00875adb5cfb2d62']],
  ['guardian.tap', [`${check}/guardian.tap`, 'c1e922ac8e165377e2afd4d1811a5b9ed7cba9e1d03ded1fffc3c856f9f90e69']],
  ['before.tap', ['852958e-before.tap', '6780980606655df7ae867fca332cda0d3dded0fbcfe58580f4d185902802c206']],
  ['before.lcov', ['852958e-before.lcov', 'ede76425a32841b89bbfeed7514894b8a9b319af6809f7f80b9ded95784c6050']],
  ['after.tap', [`${run}/after.tap`, 'dc05e463aab4f93818f6334c4052fd46b1397cff09e2ac9edcf3999548304144']],
  ['after.lcov', [`${run}/after.lcov`, 'ce6c14248abea5ce3923e6a039bca552fbee1fb8b2e39df2bf879c26239f9003']],
]);

function artifact(name) {
  const [path, digest] = files.get(name);
  const text = load(path);
  assert.equal(hash(text), digest, `Digest mismatch for ${name}`);
  return text.replaceAll('\r\n', '\n');
}

// Invalid free-form replies are intentionally absent from SQLite. Only the two reviewed
// source fragments may be recovered from the isolated local sessions, never a transcript.
function rejected(home, requested, rejectedAt, expected) {
  const paths = globSync(`${home}/workspaces/*/state/sessions/*/events.jsonl`, { cwd: root });
  assert.equal(paths.length, 1);
  const replies = load(paths[0])
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((e) => e.kind === 'assistant_completed');
  assert.equal(replies.length, 1);
  const [{ ts_unix_ms: time, payload }] = replies;
  assert.ok(time >= Date.parse(requested) && time <= Date.parse(rejectedAt));
  const proposal = JSON.parse(payload.text);
  assert.deepEqual(proposal, { deleteLine: expected });
  return proposal;
}

function agentReceipt(receipt, tool) {
  assert.match(receipt.run, /^run_[a-f0-9-]{36}$/);
  assert.deepEqual(receipt, { run: receipt.run, provider: 'ollama/qwen3.5:4b', tool, calls: 1 });
  return receipt;
}

function readDbShift(directory, id) {
  const db = new DatabaseSync(join(root, directory, 'shifts.db'), { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    const job = JSON.parse(db.prepare('SELECT snapshot FROM shifts WHERE id=?').get(id).snapshot);
    const events = db
      .prepare('SELECT event FROM history WHERE shift=? ORDER BY seq')
      .all(id)
      .map((row) => JSON.parse(row.event));
    return { job, events };
  } finally {
    db.close();
  }
}

function attempt(directory, id, label, rejectedReply) {
  const { job, events } = readDbShift(directory, id);
  const report = JSON.parse(load(`${directory}/${id}/morning.json`));
  const s = job.sonar;
  assert.equal(job.id, id);
  assert.deepEqual(report.events, events);
  assert.deepEqual(report.sonar, s);
  assert.equal(s.project, project);
  assert.deepEqual(s.selected, finding);
  assert.deepEqual(s.decisions, [{ ...finding, decision: 'selected' }]);
  assert.equal(s.digest, hash(load(`${check}/original.mjs`)));
  const one = (name) => {
    const selected = events.filter((e) => e.event === name);
    assert.equal(selected.length, 1, `${id}: expected one ${name}`);
    return selected[0];
  };
  const scout = one('scout.scanned');
  assert.deepEqual(scout.analysis, s.analysis);
  assert.deepEqual(scout.receipt, s.scout);
  const request = one('repair.requested');
  assert.equal(request.issue, finding.id);
  const result = one(rejectedReply ? 'repair.rejected' : 'repair.proposed');
  assert.deepEqual(result.receipt, s.repair);
  assert.deepEqual(s.repair, { provider: 'ollama', effective: 'qwen3.5:4b', steps: 1, status: 'completed' });
  let proposal;
  let guardian = null;
  let verification = null;
  if (rejectedReply) {
    assert.ok(!s.proposal && !s.guardian && !events.some((e) => e.event.startsWith('guardian.')));
    proposal = rejected(rejectedReply.home, request.time, result.time, rejectedReply.text);
  } else {
    assert.deepEqual(result.proposal, { action: 'delete' });
    assert.deepEqual(s.proposal, result.proposal);
    proposal = s.proposal;
    const executed = one('guardian.executed');
    assert.equal(executed.scoutRun, s.scout.run);
    assert.notEqual(executed.receipt.run, s.scout.run);
    assert.deepEqual(s.guardian, executed.receipt);
    const verified = one('guardian.verified');
    assert.equal(verified.passed, 5);
    assert.equal(s.verification.rejected, false);
    guardian = agentReceipt(s.guardian, 'verify_sonar_candidate');
    verification = {
      passed: verified.passed,
      total: 5,
      rejected: s.verification.rejected,
      patchArtifact: 'candidate.patch',
      tapArtifact: 'guardian.tap',
    };
  }
  const steps = events.filter((e) => e.event === 'omega.checkpoint');
  assert.ok(steps.length === 6 && steps.every((e) => e.workflow === steps[0].workflow));
  assert.equal(steps.at(-1).checkpoint, job.checkpoint.id);
  return {
    id,
    label,
    state: job.state,
    operation: job.operation,
    startedAt: utc(job.started),
    endedAt: utc(job.ended),
    wallMs: job.ended - job.started,
    analysis: s.analysis,
    sourceSha256: s.digest,
    finding: s.selected,
    scout: agentReceipt(s.scout, 'scan_sonar_findings'),
    tirion: s.repair,
    proposal,
    proposalSource: rejectedReply ? 'tirion.assistant_completed' : 'repair.proposed',
    rejectionReason: rejectedReply ? rejectedReply.reason : null,
    guardian,
    verification,
    workflow: steps[0].workflow,
    checkpoints: steps.map(({ time, checkpoint, phase, next }) => ({ time, id: checkpoint, phase, next })),
  };
}

function cleanScan(directory, id) {
  const { job, events } = readDbShift(directory, id);
  const report = JSON.parse(load(`${directory}/${id}/morning.json`));
  const s = job.sonar;
  assert.equal(job.id, id);
  assert.equal(job.state, 'completed');
  assert.equal(job.operation, 'idle');
  assert.deepEqual(report.events, events);
  assert.deepEqual(report.sonar, s);
  assert.equal(s.project, 'sohamn06_NightShift_hackathon');
  assert.equal(s.analysis.gate, 'OK');
  assert.deepEqual(s.decisions, []);
  const steps = events.filter((e) => e.event === 'omega.checkpoint');
  assert.ok(steps.length === 6 && steps.every((e) => e.workflow === steps[0].workflow));
  assert.equal(steps.at(-1).checkpoint, job.checkpoint.id);
  return {
    id,
    state: job.state,
    operation: job.operation,
    startedAt: utc(job.started),
    endedAt: utc(job.ended),
    wallMs: job.ended - job.started,
    project: s.project,
    analysis: s.analysis,
    openIssues: 0,
    scout: agentReceipt(s.scout, 'scan_sonar_findings'),
    workflow: steps[0].workflow,
    checkpoints: steps.map(({ time, checkpoint, phase, next }) => ({ time, id: checkpoint, phase, next })),
  };
}

function historicalSummary() {
  const shiftId = '65f07374-c115-480f-bc7d-ace7bbafe3f1';
  const morning = JSON.parse(loadRepo(`runs/${shiftId}/morning.json`));
  const manifest = JSON.parse(loadRepo(`runs/${shiftId}/manifest.json`));
  const s = morning.summary;
  assert.equal(s.id, shiftId);
  assert.equal(s.durationMet, false);
  assert.equal(s.monitoredMs >= 6 * 3600_000, true);
  return {
    kind: 'historical_overnight',
    note: 'Separate completed overnight run on the local demo/ fixture. Phase 2 SonarQube repair did NOT run for 7 hours.',
    shiftId,
    state: s.state,
    operation: s.operation,
    startedAt: s.started,
    endedAt: s.ended,
    wallMs: s.wallMs,
    monitoredMs: s.monitoredMs,
    unmonitoredMs: s.unmonitoredMs,
    targetMs: s.targetMs,
    sixHourRequirementMet: s.monitoredMs >= 6 * 3600_000,
    sevenHourTargetMet: s.durationMet,
    sevenHourShortfallMs: s.targetMs - s.monitoredMs,
    scans: s.scans,
    repairedCount: s.verifiedLocally,
    regressionBefore: '6/9',
    regressionAfter: '9/9',
    events: morning.events.length,
    heartbeats: s.heartbeats,
    heartbeatGaps: s.heartbeatGaps,
    longestHeartbeatMs: s.longestHeartbeatMs,
    checkpoints: new Set(morning.events.filter((e) => e.event === 'omega.checkpoint').map((e) => e.checkpoint)).size,
    agentReceipts: morning.events.filter((e) => e.event === 'scout.scanned' || e.event === 'guardian.executed').length,
    manifestFiles: Object.keys(manifest.files).length,
    evidencePath: `runs/${shiftId}/morning.json`,
  };
}

function buildExports() {
  const attempts = [
    attempt('.', '903822e3-8170-4ff2-aa96-b28ef285bb4c', 'initial-rejected', {
      home: '852958e-tirion-home',
      text: 'export function total(price, tax) {\n  price = price;',
      reason: 'Included function declaration header instead of only the flagged statement.',
    }),
    attempt('852958e-authorized-retry', 'd02e19e4-cf92-4fa3-b4fe-a458855df5bd', 'authorized-retry-rejected', {
      home: '852958e-retry-tirion-home',
      text: 'price = price;}',
      reason: 'Included closing brace instead of only the flagged statement.',
    }),
    attempt('852958e-constrained', success, 'constrained-verified', null),
  ];
  const engineScan = cleanScan('.', '0dc879cd-1f3a-4c67-9a2f-713d5204d7cf');

  const cloudSnapshots = {
    preRepair: {
      analysisId: 'bac12e12-e171-4e74-ba12-208c54bc00a2',
      revision: baseline,
      date: '2026-12-22T18:18:30+0000',
      gate: 'ERROR',
      openIssues: 1,
      findingStatus: 'OPEN',
    },
    postMerge: {
      analysisId: '46702d37-4032-47bb-ace6-e2deffe2a074',
      revision: merged,
      date: '2026-12-22T19:41:46+0000',
      gate: 'OK',
      openIssues: 0,
      findingStatus: 'CLOSED',
      findingResolution: 'FIXED',
      closeDate: '2026-12-22T19:41:46+0000',
    },
    verifiedAt: '2026-12-23T06:25:00Z',
    source: 'https://sonarcloud.io/api (anonymous read-only GET verification)',
  };

  const github = {
    demoRepository: 'https://github.com/sohamn06/NightGuard-sonar-demo',
    pullRequest: 'https://github.com/sohamn06/NightGuard-sonar-demo/pull/1',
    repairCommit,
    mergeCommit: merged,
    prCiRun: 'https://github.com/sohamn06/NightGuard-sonar-demo/actions/runs/51150632775',
    mainCiRun: 'https://github.com/sohamn06/NightGuard-sonar-demo/actions/runs/51151925528',
  };

  const attemptsDoc = {
    schemaVersion: '1.0',
    kind: 'phase2_sonar_cloud_demo',
    project,
    finding,
    baseline,
    note: 'Sanitized export of all three genuine local Qwen/Omega/Tirion attempts on the same live finding, plus the clean NightGuard engine scan. Raw Tirion session logs and private databases are excluded.',
    attempts,
    cleanEngineScan: engineScan,
  };

  const dashboardDoc = {
    schemaVersion: '1.0',
    generatedBy: 'phase2/export.mjs',
    historicalOvernight: historicalSummary(),
    phase2CloudDemo: {
      kind: 'phase2_sonar_cloud_demo',
      note: 'Bounded one-shot SonarQube Cloud repair demonstration on a separate public demo repository. Distinct from the 7-hour historical overnight shift.',
      project,
      finding,
      revisions: { baseline, repairCommit, mergeCommit: merged },
      runtimeModel: { scout: 'ollama/qwen3.5:4b', tirion: 'ollama/qwen3.5:4b', guardian: 'ollama/qwen3.5:4b' },
      cloudSnapshots,
      github,
      summary: {
        demoAttempts: attempts.length,
        rejectedAttempts: attempts.filter((a) => a.operation === 'rejected').length,
        verifiedAttempts: attempts.filter((a) => a.operation === 'verified').length,
        successfulShiftId: success,
        changedFiles: 1,
        deletedLines: 1,
        beforeTests: '5/5',
        guardianTests: '5/5',
        afterTests: '5/5',
      },
      attempts,
      cleanEngineScan: engineScan,
      artifacts: {
        patch: 'candidate.patch',
        guardianTap: 'guardian.tap',
        beforeTap: 'before.tap',
        beforeLcov: 'before.lcov',
        afterTap: 'after.tap',
        afterLcov: 'after.lcov',
        attempts: 'attempts.json',
      },
    },
  };

  const outputs = new Map([
    ['candidate.patch', artifact('candidate.patch')],
    ['guardian.tap', artifact('guardian.tap')],
    ['before.tap', artifact('before.tap')],
    ['before.lcov', artifact('before.lcov')],
    ['after.tap', artifact('after.tap')],
    ['after.lcov', artifact('after.lcov')],
    ['attempts.json', JSON.stringify(attemptsDoc, null, 2) + '\n'],
    ['dashboard.json', JSON.stringify(dashboardDoc, null, 2) + '\n'],
  ]);

  const manifestFiles = {};
  for (const [name, content] of outputs) {
    assertSanitized(name, content);
    const sourceInfo = files.get(name);
    manifestFiles[name] = {
      exportSha256: hash(content),
      ...(sourceInfo ? { originalSha256: sourceInfo[1] } : {}),
    };
  }
  const manifest = {
    schemaVersion: '1.0',
    project,
    findingId: finding.id,
    baseline,
    successfulShiftId: success,
    files: manifestFiles,
  };
  const manifestText = JSON.stringify(manifest, null, 2) + '\n';
  assertSanitized('manifest.json', manifestText);
  outputs.set('manifest.json', manifestText);
  return outputs;
}

const outputs = buildExports();
const mode = process.argv[2];
if (mode === '--list') {
  console.log([...outputs.keys()].join('\n'));
} else if (mode === '--write') {
  for (const [name, content] of outputs) {
    writeFileSync(join(evidenceDir, name), content, 'utf8');
  }
  console.log(`Wrote ${outputs.size} sanitized artifacts to phase2/evidence/`);
} else if (mode && outputs.has(mode)) {
  process.stdout.write(outputs.get(mode));
} else {
  console.error('Usage: node phase2/export.mjs --list | --write | <artifact-name>');
  process.exitCode = 1;
}
