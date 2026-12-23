// Read-only verifier for exported Phase 2 evidence and dashboard JSON.
// No database access, test replay, network requests, or model calls.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const dir = new URL('./evidence/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const hash = (text) => createHash('sha256').update(text).digest('hex');

const SENSITIVE_PATTERN =
  /(?:file:\/\/|(?<![a-zA-Z])[a-z]:[\\/]|\/Users\/|\/home\/|\.nightguard[\\/]|bearer\s+|gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|-----BEGIN .*PRIVATE KEY|[\w.-]+@[\w.-]+\.[a-z]+)/i;

const manifest = JSON.parse(read('manifest.json'));
const expectedFiles = [
  'after.lcov',
  'after.tap',
  'attempts.json',
  'before.lcov',
  'before.tap',
  'candidate.patch',
  'dashboard.json',
  'guardian.tap',
];
assert.deepEqual(Object.keys(manifest.files).sort(), expectedFiles);
for (const name of expectedFiles) {
  const text = read(name);
  assert.equal(hash(text), manifest.files[name].exportSha256, `SHA-256 mismatch: ${name}`);
  assert.ok(!SENSITIVE_PATTERN.test(text), `Sensitive content detected: ${name}`);
}

const attemptsDoc = JSON.parse(read('attempts.json'));
const dashboard = JSON.parse(read('dashboard.json'));
assert.equal(attemptsDoc.kind, 'phase2_sonar_cloud_demo');
assert.equal(attemptsDoc.finding.id, 'AaKe-kqpxf2QhHODfQJx');
assert.equal(attemptsDoc.finding.rule, 'javascript:S1656');
assert.equal(attemptsDoc.baseline, '852958e82c71e47df0babde2481528b536471ce8');
assert.equal(attemptsDoc.attempts.length, 3);

const [a1, a2, a3] = attemptsDoc.attempts;
assert.equal(a1.id, '903822e3-8170-4ff2-aa96-b28ef285bb4c');
assert.equal(a1.state, 'blocked');
assert.equal(a1.operation, 'rejected');
assert.equal(a1.guardian, null);
assert.equal(a1.proposalSource, 'tirion.assistant_completed');

assert.equal(a2.id, 'd02e19e4-cf92-4fa3-b4fe-a458855df5bd');
assert.equal(a2.state, 'blocked');
assert.equal(a2.operation, 'rejected');
assert.equal(a2.guardian, null);
assert.equal(a2.proposalSource, 'tirion.assistant_completed');

assert.equal(a3.id, '6b3c2f79-2889-4504-b443-619fa2b9054d');
assert.equal(a3.state, 'completed');
assert.equal(a3.operation, 'verified');
assert.deepEqual(a3.proposal, { action: 'delete' });
assert.equal(a3.proposalSource, 'repair.proposed');
assert.ok(a3.guardian && a3.guardian.run !== a3.scout.run);
assert.equal(a3.guardian.tool, 'verify_sonar_candidate');
assert.equal(a3.verification.passed, 5);
assert.equal(a3.verification.rejected, false);

for (const a of attemptsDoc.attempts) {
  assert.equal(a.analysis.id, 'bac12e12-e171-4e74-ba12-208c54bc00a2');
  assert.equal(a.analysis.gate, 'ERROR');
  assert.equal(a.scout.provider, 'ollama/qwen3.5:4b');
  assert.equal(a.scout.tool, 'scan_sonar_findings');
  assert.equal(a.scout.calls, 1);
  assert.equal(a.tirion.provider, 'ollama');
  assert.equal(a.tirion.effective, 'qwen3.5:4b');
  assert.equal(a.tirion.steps, 1);
  assert.equal(a.checkpoints.length, 6);
}

const clean = attemptsDoc.cleanEngineScan;
assert.equal(clean.id, '0dc879cd-1f3a-4c67-9a2f-713d5204d7cf');
assert.equal(clean.project, 'sohamn06_NightShift_hackathon');
assert.equal(clean.analysis.gate, 'OK');
assert.equal(clean.openIssues, 0);

// Patch and TAP checks
const patch = read('candidate.patch');
assert.equal(patch.split('\n').filter((l) => l.startsWith('--- ')).length, 1);
assert.deepEqual(patch.match(/^-(?!-).*$/gm), ['-  price = price;']);
assert.equal(patch.match(/^\+(?!\+).*$/gm), null);

for (const tapName of ['before.tap', 'guardian.tap', 'after.tap']) {
  const tap = read(tapName);
  assert.match(tap, /^# tests 5$/m, tapName);
  assert.match(tap, /^# pass 5$/m, tapName);
  assert.match(tap, /^# fail 0$/m, tapName);
}

// Ensure historical overnight metrics match runs/ exactly and stay distinct from Phase 2.
const histPath = new URL('../runs/65f07374-c115-480f-bc7d-ace7bbafe3f1/morning.json', import.meta.url);
const histManifestPath = new URL('../runs/65f07374-c115-480f-bc7d-ace7bbafe3f1/manifest.json', import.meta.url);
const hist = JSON.parse(readFileSync(histPath, 'utf8')).summary;
const histManifest = JSON.parse(readFileSync(histManifestPath, 'utf8'));
const dHist = dashboard.historicalOvernight;
assert.equal(dHist.kind, 'historical_overnight');
assert.equal(dHist.shiftId, hist.id);
assert.equal(dHist.wallMs, hist.wallMs);
assert.equal(dHist.monitoredMs, hist.monitoredMs);
assert.equal(dHist.sixHourRequirementMet, true);
assert.equal(dHist.sevenHourTargetMet, false);
assert.equal(dHist.scans, 138);
assert.equal(dHist.heartbeats, 5021);
assert.equal(dHist.manifestFiles, Object.keys(histManifest.files).length);

const dP2 = dashboard.phase2CloudDemo;
assert.equal(dP2.kind, 'phase2_sonar_cloud_demo');
assert.deepEqual(dP2.attempts, attemptsDoc.attempts);
assert.equal(dP2.cloudSnapshots.preRepair.gate, 'ERROR');
assert.equal(dP2.cloudSnapshots.postMerge.gate, 'OK');
assert.equal(dP2.cloudSnapshots.postMerge.openIssues, 0);

console.log({
  verifiedFiles: expectedFiles.length + 1,
  demoAttempts: attemptsDoc.attempts.length,
  rejectedAttempts: 2,
  verifiedAttempts: 1,
  cleanEngineScan: clean.id,
  historicalShiftId: dHist.shiftId,
  historicalMonitoredMs: dHist.monitoredMs,
  preRepairGate: dP2.cloudSnapshots.preRepair.gate,
  postMergeGate: dP2.cloudSnapshots.postMerge.gate,
  findingStatus: dP2.cloudSnapshots.postMerge.findingStatus,
});
