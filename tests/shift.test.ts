import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { parse } from 'yaml';
import { begin, duration, runCycle, runShift } from '../src/cli.ts';
import { decodePatch, expandOperators, operatorPrompt } from '../src/tirion.ts';
import { inspect, patchRequest, renderPatch, revision } from '../src/demo.ts';
import { data } from '../src/fixture.ts';
import { acquire, Ledger } from '../src/ledger.ts';
import { cycle, type providers } from '../src/workflow.ts';

test('Tirion receipts must confirm Astra, an actual model step and a completed response', () => {
  const route = { provider: 'openai_codex', model: 'gpt-6.3-astra' };
  const receipt = {
    outcome: { status: 'completed' },
    effective_model: route.model,
    provider: 'openai_codex',
    model_steps: 1,
    structured_output: { replacement: 'test' },
  };
  assert.deepEqual(decodePatch(JSON.stringify(receipt), route).output, receipt.structured_output);
  for (const override of [
    { outcome: { status: 'failed' } },
    { model_steps: 0 },
    { model_steps: '1' },
    { effective_model: 'unexpected' },
    { provider: 'unexpected' },
  ]) {
    assert.throws(() => decodePatch(JSON.stringify({ ...receipt, ...override }), route), /Unconfirmed/);
  }
  assert.throws(() => decodePatch('not JSON', route), /Invalid Tirion/);
});

test('a fresh shift records a heartbeat and reports failure if the deadline passed while down', async (t) => {
  const store = ledger(t);
  const s = begin(store, true, []);
  s.deadline = Date.now() - 1;
  assert.equal(await runShift(s, store, offline()), false);
  assert.equal(store.latest()?.state, 'blocked');
  assert.equal(store.events(s.id).at(-2)?.event, 'heartbeat');
});

test('an allowed but incorrect edit is rejected by actual tests during a bounded shift', async (t) => {
  const store = ledger(t);
  const s = begin(store, true, []);
  s.pilot = true;
  const wrong = offline({ ...lines, canRetry: '  return attempts > maxAttempts;' });
  assert.equal(await runShift(s, store, wrong), false);
  assert.equal(s.operation, 'rejected');
  assert.ok(store.events(s.id).some((e) => e.event === 'guardian.rejected'));
});

function ledger(t: TestContext) {
  mkdirSync(data, { recursive: true });
  const root = mkdtempSync(join(data, 'test-'));
  const store = new Ledger(root);
  t.after(() => {
    store.db.close();
    rmSync(root, { recursive: true });
  });
  return store;
}

// Explicit offline adapters exercise real Omega, SQLite, Git and Node tests without provider credentials.
const lines = {
  pickupClosed: '  return now >= cutoff;',
  fitsInVan: '  return parcelGrams <= availableGrams;',
  canRetry: '  return attempts < maxAttempts;',
};
function offline(output: object = lines): typeof providers {
  return {
    scout: async (probe) => {
      probe();
      return { run: 'offline', provider: 'test', calls: 1, tool: 'test', usage: undefined };
    },
    guardian: async (_, verify) => {
      verify();
      return {
        run: 'offline-guardian',
        provider: 'test',
        calls: 1,
        tool: 'verify_regressions',
        usage: undefined,
      };
    },
    repair: async () => ({
      output,
      receipt: { provider: 'test', effective: 'test', steps: 1, status: 'completed' },
    }),
  };
}

test('duration parsing rejects malformed, zero and excessive values', () => {
  assert.equal(duration('6h'), 21_600_000);
  assert.equal(duration('3m'), 180_000);
  assert.equal(duration('1s'), 1000);
  for (const invalid of ['1', '0s', '-1m', '25h', '1.2s', '1m extra']) assert.throws(() => duration(invalid));
});

test('exclusive worker lock and original deadline survive re-opening', (t) => {
  const store = ledger(t);
  const lock = acquire(store.root);
  assert.throws(() => acquire(store.root), /lock unavailable/);
  lock.close();
  acquire(store.root).close();
  assert.throws(() => begin(store, false, []), /No interrupted/);
  const s = begin(store, true, ['--duration', '2m', '--interval', '5s']);
  assert.throws(() => begin(store, true, []), /Resume/);
  assert.throws(() => begin(store, false, ['--duration', '6h']), /saved deadline/);
  assert.equal(begin(store, false, []).deadline, s.started + 120_000);
  assert.equal(s.revision, revision);
});

test('the proposal template leaves operators to the model and limits keys to affected functions', () => {
  const failures = ['fitsInVan offset 0', 'canRetry offset 0'];
  const { lines: originals, schema } = patchRequest(failures);
  const evidence = [
    'fitsInVan offset 0: expected true, got false',
    'canRetry offset 0: expected false, got true',
  ];
  const template = JSON.parse(operatorPrompt(originals, evidence).split('\n').at(-1)!);
  assert.deepEqual(template, { fitsInVan: '?', canRetry: '?' });
  assert.deepEqual(Object.keys(template), schema.required);
  assert.throws(() => expandOperators(template, originals), /Invalid comparison/);
  const result = expandOperators({ fitsInVan: 'inclusive', canRetry: 'exclusive' }, originals);
  assert.deepEqual(result, { fitsInVan: lines.fitsInVan, canRetry: lines.canRetry });
  renderPatch(result, failures);
});

test('pre-migration Scout checkpoints can still describe failed boundaries without TAP details', () => {
  const failures = ['canRetry offset 0'];
  const { lines } = patchRequest(failures);
  assert.match(
    operatorPrompt(lines, failures),
    /canRetry: return attempts <= maxAttempts; fails only at equality/,
  );
  assert.throws(() => operatorPrompt(lines, []), /Missing assertion evidence/);
  assert.throws(() => operatorPrompt(lines, ['other offset 0']), /Missing assertion evidence/);
});

test('one batch fixes three failures, second scan finds none; evidence is reproducible', async (t) => {
  const store = ledger(t);
  const s = begin(store, true, []);
  await runCycle(s, store, offline());
  assert.equal(s.operation, 'verified');
  await runCycle(s, store, offline());
  assert.equal(s.scans, 2);
  assert.equal(s.findings.length, 3);
  const dir = store.report(s);
  const report = JSON.parse(readFileSync(join(dir, 'morning.json'), 'utf8'));
  assert.equal(report.summary.verifiedLocally, 3);
  assert.equal(report.summary.repairRequests, 1);
  assert.equal(report.summary.guardianRuns, 1);
  assert.deepEqual(s.failureDetails, [
    'pickupClosed offset 0: expected true, got false',
    'fitsInVan offset 0: expected true, got false',
    'canRetry offset 0: expected false, got true',
  ]);
  const prompt = operatorPrompt(patchRequest(s.findings).lines, s.failureDetails);
  assert.match(prompt, /pickupClosed: .*requires true at equality/);
  assert.match(prompt, /fitsInVan: .*requires true at equality/);
  assert.match(prompt, /canRetry: .*requires false at equality/);
  assert.deepEqual(s.handoff, {
    scoutRun: 'offline',
    revision,
    failures: s.findings,
    artifact: 'scan-1.tap',
  });
  assert.match(readFileSync(join(dir, 'morning.md'), 'utf8'), /Scout offline → Guardian offline-guardian/);
  assert.match(readFileSync(join(dir, 'morning.md'), 'utf8'), /guardian.verified: 9 passed/);
  assert.match(readFileSync(join(dir, 'candidate.patch'), 'utf8'), /\+  return now >= cutoff;/);
  inspect(join(dir, 'repo'));
  writeFileSync(join(dir, 'candidate', 'dispatch.test.mjs'), '');
  assert.throws(() => inspect(join(dir, 'candidate'), renderPatch(lines, s.findings)), /drift/);
});

test('Guardian cannot certify by text alone, and a retry uses the saved handoff without another repair', async (t) => {
  const store = ledger(t);
  const s = begin(store, true, []);
  const noTool = offline();
  noTool.guardian = async (handoff) => {
    assert.equal(handoff.scoutRun, 'offline');
    return { run: 'no-execution', provider: 'test', calls: 1, tool: 'verify_regressions', usage: undefined };
  };
  await runCycle(s, store, noTool);
  assert.equal(s.operation, 'proposed');
  assert.equal(s.retries, 1);
  assert.ok(!store.events(s.id).some((e) => e.event === 'guardian.verified'));
  const saved = store.latest()!;
  await runCycle(saved, store, offline());
  assert.equal(saved.operation, 'verified');
  assert.equal(store.events(s.id).filter((e) => e.event === 'repair.requested').length, 1);
});

test('interrupted provider intent is quarantined, not dispatched again', async (t) => {
  const store = ledger(t);
  const s = begin(store, true, []);
  s.operation = 'requesting';
  store.record(s, 'test.interruption');
  const resumed = begin(store, false, []);
  assert.equal(resumed.operation, 'uncertain');
  await cycle(resumed, store, offline());
  assert.ok(!store.events(s.id).some((e) => e.event === 'repair.requested'));
});

test('reject executable changes and deduplicate persistent failures across scans', async (t) => {
  const store = ledger(t);
  const s = begin(store, true, []);
  const unsafe = offline({ ...lines, canRetry: '  return true; process.exit(0);' });
  await runCycle(s, store, unsafe);
  await runCycle(s, store, unsafe);
  assert.equal(s.operation, 'rejected');
  assert.equal(s.findings.length, 3);
  assert.equal(store.events(s.id).filter((e) => e.event === 'repair.requested').length, 1);
  assert.throws(() => renderPatch({ ...lines, tests: '' }, s.findings), /scope/);
  assert.throws(() => renderPatch(null, s.findings), /Invalid proposal/);
});

test('bounded retries block repeated Scout failure without calling Repair', async (t) => {
  const store = ledger(t);
  const s = begin(store, true, []);
  const unavailable = {
    ...offline(),
    scout: async () => {
      throw new Error('test offline');
    },
  };
  for (let n = 0; n < 3; n++) await runCycle(s, store, unavailable);
  assert.equal(s.state, 'blocked');
  assert.equal(s.retries, 3);
  assert.equal(s.operation, 'idle');
});

const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
const verify = workflow.jobs.verify;

test('CI fails fork PRs before checkout or any secret-bearing step', () => {
  assert.deepEqual(workflow.on, { push: { branches: ['main'] }, pull_request: { branches: ['main'] } });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow.env, undefined);
  assert.equal(verify.env, undefined);
  const [guard, config, checkout] = verify.steps;
  assert.equal(
    guard.if,
    "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name != github.repository",
  );
  assert.equal(guard.env, undefined);
  assert.match(guard.run, /^exit 1$/m);
  assert.match(checkout.uses, /^actions\/checkout@/);
  assert.equal(checkout.with['persist-credentials'], false);
  assert.equal(checkout.with.ref, '${{ github.event.pull_request.head.sha || github.sha }}');
  assert.deepEqual(config.env, {
    PROJECT: '${{ vars.SONAR_PROJECT_KEY }}',
    ORG: '${{ vars.SONAR_ORGANIZATION }}',
    SONAR_TOKEN: '${{ secrets.SONAR_TOKEN }}',
  });
  assert.ok(config.run.includes('[ -z "$PROJECT" ] || [ -z "$ORG" ] || [ -z "$SONAR_TOKEN" ]'));
  assert.match(config.run, /^\s*exit 1$/m);
});

test('CI requires coverage, analysis and the quality gate on main pushes and trusted PRs', () => {
  assert.equal(verify.if, undefined);
  assert.equal(verify['continue-on-error'], undefined);
  for (const [index, step] of verify.steps.entries()) {
    assert.equal(step['continue-on-error'], undefined);
    if (index !== 0) assert.equal(step.if, undefined);
    if (index !== 1 && index !== verify.steps.length - 1)
      assert.doesNotMatch(JSON.stringify(step), /secrets\./);
  }
  const scan = verify.steps.at(-1);
  assert.equal(verify.steps.at(-3).run, 'npm run coverage');
  assert.equal(verify.steps.at(-2).run, 'test -s lcov.info');
  assert.match(scan.uses, /^SonarSource\/sonarqube-scan-action@/);
  assert.equal(scan.env.SONAR_TOKEN, '${{ secrets.SONAR_TOKEN }}');
  assert.ok(scan.with.args.includes('-Dsonar.organization=${{ vars.SONAR_ORGANIZATION }}'));
  assert.ok(scan.with.args.includes('-Dsonar.projectKey=${{ vars.SONAR_PROJECT_KEY }}'));
  assert.match(scan.with.args, /-Dsonar\.qualitygate\.wait=true$/);
  assert.match(readFileSync('sonar-project.properties', 'utf8'), /^sonar\.qualitygate\.wait=true\r?$/m);
});
