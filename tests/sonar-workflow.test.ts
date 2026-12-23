import assert from 'node:assert/strict';
import { linkSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { Ledger } from '../src/ledger.ts';
import { CloudError } from '../src/sonar.ts';
import { beginSonar, runSonar, sonarCycle, sonarProviders } from '../src/sonar-workflow.ts';
import {
  inspectSource,
  proposalFor,
  readTarget,
  supported,
  verifySonar,
  type RepairRule,
} from '../src/sonar-target.ts';
import { sonarPrompt } from '../src/tirion.ts';
import { sonarMain } from '../src/sonar-cli.ts';
import { fixture } from './sonar-fixture.ts';

const proposal = { deleteLine: 'const unusedDiscount = 5;' };
function setup(t: TestContext, rule: RepairRule = 'javascript:S1481') {
  const f = fixture(rule);
  t.after(f.cleanup);
  const job = beginSonar(f.store, f.root, f.analysis.project);
  const api: typeof sonarProviders = {
    fetch: async () => f.analysis,
    scout: async (discover) => {
      await discover();
      return { run: 'test-scout', calls: 1, tool: 'scan_sonar_findings', provider: 'test' };
    },
    repair: async () => ({
      output: proposal,
      receipt: { provider: 'test', effective: 'test', steps: 1, status: 'completed' },
    }),
    guardian: async (_, verify) => {
      verify();
      return { run: 'test-guardian', calls: 1, tool: 'verify_sonar_candidate', provider: 'test' };
    },
  };
  return { ...f, job, api };
}

test('Scout ranks findings, Guardian verifies only an isolated diff and the ledger deduplicates across jobs', async (t) => {
  const { job, store, root, api, issue, analysis } = setup(t);
  analysis.issues.push(
    { ...issue, id: 'blocked', severity: 'BLOCKER', rule: 'javascript:S9999' },
    { ...issue, id: 'critical', severity: 'CRITICAL' },
  );
  const original = readFileSync(join(root, issue.path!));
  assert.ok(await runSonar(job, store, root, api));
  assert.deepEqual(
    job.sonar.decisions?.map((i) => [i.id, i.decision]),
    [
      ['blocked', 'unsupported'],
      ['critical', 'selected'],
      ['fixture-only', 'deferred'],
    ],
  );
  const saved = store.latest()!;
  assert.deepEqual(saved.sonar?.proposal, proposal);
  assert.equal(saved.sonar?.verification?.passed, 5);
  assert.equal(saved.operation, 'verified');
  const dir = store.dir(job);
  const patch = readFileSync(join(dir, job.sonar.verification!.workspace!, 'candidate.patch'), 'utf8');
  assert.match(patch, /--- a\/src\/total.js/);
  assert.match(patch, /-  const unusedDiscount = 5;/);
  assert.deepEqual(readFileSync(join(root, issue.path!)), original);
  assert.equal(await sonarMain(['--report'], store.root), true);
  const report = JSON.parse(readFileSync(join(dir, 'morning.json'), 'utf8'));
  assert.deepEqual(report.sonar, saved.sonar);
  const md = readFileSync(join(dir, 'morning.md'), 'utf8');
  for (const term of [
    'fixture-analysis',
    'critical',
    'unusedDiscount',
    'test-scout',
    'test-guardian',
    'guardian.verified: 5 passed',
  ])
    assert.ok(md.includes(term));
  analysis.issues = [analysis.issues[2]!];
  const second = beginSonar(store, root, analysis.project);
  assert.ok(await runSonar(second, store, root, api));
  assert.equal(second.sonar.decisions?.[0]?.decision, 'duplicate');
  assert.ok(!store.events(second.id).some((e) => e.event === 'repair.requested'));
});

test('S1656 handoff names the rule, and only a validated self-assignment is removed in the offline sandbox', async (t) => {
  const { store, root, job, api, issue } = setup(t, 'javascript:S1656');
  const source = readFileSync(join(root, issue.path!), 'utf8');
  const deletion = { action: 'delete' };
  const response = api.repair;
  api.repair = async (cwd, text, rule) => {
    assert.equal(rule, issue.rule);
    assert.equal(text, source);
    const prompt = sonarPrompt(text, rule);
    assert.match(prompt, /javascript:S1656 \(parameter self-assignment\)/);
    assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!), { action: '?' });
    assert.doesNotMatch(prompt, /deleteLine/);
    return { ...(await response(cwd, text, rule)), output: deletion };
  };
  assert.ok(await runSonar(job, store, root, api));
  const saved = store.latest()!;
  assert.equal(saved.sonar?.selected?.rule, issue.rule);
  assert.deepEqual(saved.sonar?.proposal, deletion);
  assert.equal(saved.sonar?.verification?.passed, 5);
  const dir = join(store.dir(job), saved.sonar!.verification!.workspace!);
  assert.equal(readFileSync(join(dir, 'candidate.mjs'), 'utf8'), source.replace(/  price = price;\r?\n/, ''));
  assert.match(readFileSync(join(dir, 'candidate.patch'), 'utf8'), /^-  price = price;\r?$/m);
  assert.equal(readFileSync(join(root, issue.path!), 'utf8'), source);
});

test('S1656 denies nonlocal, effectful and cross-rule edits before model or Guardian execution', (t) => {
  const { store, root, job, issue, analysis } = setup(t, 'javascript:S1656');
  const rule = 'javascript:S1656';
  const { source, digest } = readTarget(root, analysis.revision, issue);
  assert.ok(!supported({ ...issue, line: 3 }));
  assert.ok(!supported({ ...issue, rule: 'javascript:S16560' }));
  assert.throws(() => readTarget(root, analysis.revision, { ...issue, rule: 'javascript:S1481' }));
  assert.throws(() => sonarPrompt(source, 'javascript:S1481'));
  const alternate = source.replace('price = price;', 'tax = tax;').replaceAll(/\r?\n/g, '\r\n');
  assert.equal(inspectSource(alternate, rule).statement, 'tax = tax;');
  for (const line of [
    'price = tax;',
    'global = global;',
    'total = total;',
    'price.x = price.x;',
    'price = price();',
    'price += price;',
    'price = price; tax++;',
    'const unusedDiscount = 5;',
    'price = price;\n  price = price;',
    'price = price; // extra',
  ]) {
    assert.throws(() => sonarPrompt(source.replace('price = price;', line), rule));
  }
  for (const deleteLine of [
    'reject',
    'tax = tax;',
    'return price + tax;',
    proposal.deleteLine,
    'price = price;\nexit();',
  ]) {
    assert.throws(() => verifySonar(store.dir(job), root, analysis.revision, issue, digest, { deleteLine }));
  }
  assert.throws(
    () => verifySonar(store.dir(job), root, analysis.revision, issue, 'stale', { action: 'delete' }),
    /Source changed/,
  );
  assert.throws(
    () => verifySonar(store.dir(job), root, analysis.revision, issue, digest, { action: 'reject' }),
    /Rejected proposal/,
  );
});

test('S1656 accepts only the two exact decisions; S1481 still requires source text', () => {
  const rule = 'javascript:S1656';
  const statement = 'price = price;';
  for (const action of ['delete', 'reject']) {
    assert.deepEqual(proposalFor({ action }, statement, rule), { action });
    assert.throws(() => proposalFor({ action }, proposal.deleteLine, 'javascript:S1481'));
  }
  for (const output of [
    null,
    {},
    { action: 'DELETE' },
    { action: 'delete ' },
    { action: 2 },
    { action: ['delete'] },
    { action: 'delete', line: 2 },
    { action: 'delete', path: 'elsewhere' },
    { deleteLine: statement },
    { deleteLine: statement + '}' },
    { deleteLine: 'export function total(price, tax) {\n  ' + statement },
  ]) {
    assert.throws(() => proposalFor(output, statement, rule));
  }
});

test('S1656 rejection persists the actual decision and never invokes Guardian', async (t) => {
  const { store, root, job, api } = setup(t, 'javascript:S1656');
  const response = api.repair;
  api.repair = async (...args) => ({ ...(await response(...args)), output: { action: 'reject' } });
  api.guardian = async () => assert.fail('Rejected proposal must not run');
  assert.equal(await runSonar(job, store, root, api), false);
  assert.equal(job.operation, 'rejected');
  assert.deepEqual(store.latest()?.sonar?.proposal, { action: 'reject' });
  assert.equal(job.sonar.guardian, undefined);
});

test('restart from SQLite proposal checkpoint resumes Guardian without replaying Scout or repair', async (t) => {
  const { job, store, root, api } = setup(t);
  await assert.rejects(
    sonarCycle(job, store, root, api, async () => {
      throw new Error('interrupted');
    }),
  );
  assert.throws(() => beginSonar(store, root, 'new-project'));
  assert.throws(() => beginSonar(store, store.root));
  const reopened = new Ledger(store.root);
  try {
    const resumed = beginSonar(reopened, root);
    assert.equal(resumed.operation, 'proposed');
    api.scout = api.repair = async () => assert.fail('completed step replayed');
    assert.ok(await runSonar(resumed, reopened, root, api));
    assert.equal(resumed.operation, 'verified');
    assert.equal(store.events(job.id).filter((e) => e.event === 'repair.requested').length, 1);
  } finally {
    reopened.db.close();
  }
});

test('CLI resume retries a missing Guardian execution without replaying the repair', async (t) => {
  const { store, root, job, api } = setup(t);
  let attempts = 0;
  for (const key of ['fetch', 'scout', 'repair'] as const) t.mock.method(sonarProviders, key, api[key]);
  t.mock.method(sonarProviders, 'guardian', async (...args: Parameters<typeof api.guardian>) => {
    if (++attempts === 1) return { run: 'text-only', calls: 0 };
    return api.guardian(...args);
  });
  assert.equal(await sonarMain(['--resume', '--target', root], store.root), true);
  assert.equal(attempts, 2);
  assert.equal(store.events(job.id).filter((e) => e.event === 'repair.requested').length, 1);
  assert.equal(store.latest()?.operation, 'verified');
  await assert.rejects(sonarMain(['--resume', '--target', root], store.root));
});

test('a changed analysis between proposal and Guardian blocks verification', async (t) => {
  const { job, store, root, api, analysis } = setup(t);
  let n = 0;
  api.fetch = async () => (n++ === 0 ? analysis : { ...analysis, id: 'new-analysis' });
  assert.equal(await runSonar(job, store, root, api), false);
  assert.equal(job.operation, 'rejected');
  assert.equal(job.sonar.verification?.rejected, true);
});

test('quarantine interrupted external calls and never resubmit', async (t) => {
  const { job, store, root, api } = setup(t);
  job.operation = 'requesting';
  store.record(job, 'repair.requested');
  const resumed = beginSonar(store, root);
  assert.equal(await runSonar(resumed, store, root, api), false);
  assert.equal(resumed.operation, 'uncertain');
  assert.equal(store.events(job.id).filter((e) => e.event === 'repair.requested').length, 1);
});

test('invalid repair text is rejected rather than persisted or executed', async (t) => {
  const { job, store, root, api } = setup(t);
  const response = api.repair;
  api.repair = async (...args) => ({
    ...(await response(...args)),
    output: { ...proposal, code: 'secret-text' },
  });
  assert.equal(await runSonar(job, store, root, api), false);
  assert.equal(job.operation, 'rejected');
  assert.ok(!JSON.stringify(store.events(job.id)).includes('secret-text'));
  assert.equal(job.sonar.guardian, undefined);
});

test('a blocked Cloud read is not reported as an empty scan and uses no additional workflow retries', async (t) => {
  const { job, store, root, api } = setup(t);
  api.fetch = async () => {
    throw new CloudError('SonarQube HTTP 403');
  };
  assert.equal(await runSonar(job, store, root, api), false);
  assert.equal(job.scans, 0);
  assert.equal(job.retries, 1);
  assert.equal(job.sonar.failure, 'SonarQube HTTP 403');
});

test('empty analysis never triggers repair or overrides an actual failed gate', async (t) => {
  const { job, store, root, api, analysis } = setup(t);
  analysis.issues = [];
  analysis.gate = 'ERROR';
  assert.equal(await runSonar(job, store, root, api), false);
  assert.deepEqual(job.sonar.decisions, []);
  assert.equal(job.sonar.repair, undefined);
  assert.equal(job.sonar.analysis?.gate, 'ERROR');
});

test('a stale checkout blocks selection without consulting Tirion', async (t) => {
  const { job, store, root, api, analysis } = setup(t);
  analysis.revision = '1'.repeat(40);
  assert.equal(await runSonar(job, store, root, api), false);
  assert.equal(job.sonar.decisions?.[0]?.decision, 'unsafe-or-stale');
  assert.equal(job.sonar.repair, undefined);
});

test('untrusted edits, paths, source drift and side effects are out of scope', (t) => {
  const { root, issue, analysis } = setup(t);
  const { source } = readTarget(root, analysis.revision, issue);
  assert.match(sonarPrompt(source, 'javascript:S1481'), /unused const declaration/);
  assert.throws(() => sonarPrompt(source, 'javascript:S1656'));
  for (const path of ['src/../a.js', 'src/evil.js:more', 'src/dir/a.js', 'src/a.js\n', '../src/a.js']) {
    assert.equal(supported({ ...issue, path }), false);
  }
  for (const modified of [
    source + 'process.exit(0);',
    source.replace('5;', 'call();'),
    source.replace('price +', 'unusedDiscount +'),
    source.replace('unusedDiscount', 'tax'),
  ]) {
    assert.throws(() => inspectSource(modified));
  }
  for (const output of [
    null,
    {},
    { ...proposal, extra: true },
    { deleteLine: 'return price + tax;' },
    { deleteLine: proposal.deleteLine + '\nexit();' },
  ])
    assert.throws(() => proposalFor(output, proposal.deleteLine));
  assert.throws(() => readTarget(root, '0'.repeat(40), issue));
  writeFileSync(join(root, issue.path!), source.replace('5;', '6;'));
  assert.throws(() => readTarget(root, analysis.revision, issue));
  writeFileSync(join(root, issue.path!), source);
  linkSync(join(root, issue.path!), join(root, 'alias'));
  assert.throws(() => readTarget(root, analysis.revision, issue), /Unsafe file/);
});
