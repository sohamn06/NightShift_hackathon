import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { defineWorkflow, toolStep } from '@future-agi/omega-core';
import { tool } from '@future-agi/omega-sdk';
import { runSonarGuardian } from './guardian.ts';
import { newShift, type Ledger, type Shift } from './ledger.ts';
import { prioritize, runSonarScout } from './scout.ts';
import { CloudError, fetchAnalysis, projectKey, type Analysis, type Issue } from './sonar.ts';
import { proposalFor, readTarget, supported, verifySonar, type Proposal } from './sonar-target.ts';
import { requestSonarPatch } from './tirion.ts';
import { reconcile, runGraph } from './workflow.ts';

export const sonarProviders = {
  scout: runSonarScout,
  fetch: fetchAnalysis,
  repair: requestSonarPatch,
  guardian: runSonarGuardian,
};
type Providers = typeof sonarProviders;
type Decision = Issue & {
  decision: 'unsupported' | 'duplicate' | 'unsafe-or-stale' | 'selected' | 'deferred';
};
export type SonarState = {
  project: string;
  analysis?: Omit<Analysis, 'issues'>;
  decisions?: Decision[];
  selected?: Issue;
  digest?: string;
  scout?: Awaited<ReturnType<typeof runSonarScout>>;
  proposal?: Proposal;
  repair?: Awaited<ReturnType<typeof requestSonarPatch>>['receipt'];
  guardian?: Awaited<ReturnType<typeof runSonarGuardian>>;
  verification?: { passed: number; rejected: boolean; workspace?: string };
  failure?: string;
};

type Job = Shift & { sonar: SonarState };

function fingerprint(root: string) {
  return createHash('sha256').update(resolve(root)).digest('hex');
}

export function beginSonar(store: Ledger, root: string, key?: string): Job {
  const latest = store.latest();
  if (key === undefined) {
    assert.ok(latest?.sonar && latest.state === 'running', 'No interrupted SonarQube job');
    assert.ok(latest.revision === fingerprint(root), 'Resume with the original target');
    reconcile(latest, store);
    store.record(latest, 'shift.resumed');
    return latest as Job;
  }
  assert.notEqual(latest?.state, 'running', 'Resume the interrupted job first');
  const job = {
    ...newShift(15 * 60_000, 0),
    revision: fingerprint(root),
    sonar: { project: projectKey(key) },
  };
  mkdirSync(store.dir(job));
  store.record(job, 'sonar.started', { project: job.sonar.project });
  return job;
}

function select(snapshot: Analysis, root: string, store: Ledger) {
  const { issues, ...analysis } = snapshot;
  const state: SonarState = { project: analysis.project, analysis };
  const previous = store.db.prepare(`SELECT 1 FROM shifts WHERE
    json_extract(snapshot,'$.sonar.project')=? AND json_extract(snapshot,'$.sonar.analysis.id')=?
    AND json_extract(snapshot,'$.sonar.selected.id')=? AND json_extract(snapshot,'$.operation')!='idle' LIMIT 1`);
  let inspected = 0;
  state.decisions = prioritize(issues).map((issue): Decision => {
    if (!supported(issue)) return { ...issue, decision: 'unsupported' };
    if (previous.get(analysis.project, analysis.id, issue.id)) return { ...issue, decision: 'duplicate' };
    if (state.selected || inspected >= 8) return { ...issue, decision: 'deferred' };
    inspected++;
    try {
      state.digest = readTarget(root, analysis.revision, issue).digest;
      state.selected = issue;
      return { ...issue, decision: 'selected' };
    } catch {
      return { ...issue, decision: 'unsafe-or-stale' };
    }
  });
  return state;
}

async function discover(job: Job, store: Ledger, root: string, api: Providers) {
  if (job.sonar.scout) return job.scans;
  let state: SonarState | undefined;
  let failure: CloudError | undefined;
  const receipt = await api
    .scout(async () => {
      try {
        const snapshot = await api.fetch(job.sonar.project);
        assert.ok(snapshot.project === job.sonar.project);
        state = select(snapshot, root, store);
        return { open: snapshot.issues.length, selected: Number(!!state.selected) };
      } catch (error) {
        if (error instanceof CloudError) failure = error;
        throw new Error('SonarQube discovery failed');
      }
    })
    .catch(() => {
      throw failure ?? new Error('Scout unavailable');
    });
  assert.ok(state && receipt.calls === 1);
  job.sonar = { ...state, scout: receipt };
  job.scans++;
  job.findings = state.selected ? [state.selected.id] : [];
  store.record(job, 'scout.scanned', { receipt, analysis: state.analysis, decisions: state.decisions });
  return job.scans;
}

async function propose(job: Job, store: Ledger, root: string, api: Providers) {
  const state = job.sonar;
  if (job.operation !== 'idle' || !state.selected) return job.operation;
  assert.ok(Date.now() < job.deadline && state.scout && state.analysis);
  const target = readTarget(root, state.analysis.revision, state.selected);
  assert.ok(target.digest === state.digest);
  const cwd = mkdtempSync(join(store.dir(job), 'request-'));
  job.operation = 'requesting';
  store.record(job, 'repair.requested', { issue: state.selected.id });
  const response = await api.repair(cwd, target.source, target.rule).catch(() => undefined);
  if (!response) {
    reconcile(job, store);
    return job.operation;
  }
  state.repair = response.receipt;
  try {
    const proposal = proposalFor(response.output, target.statement, target.rule);
    state.proposal = proposal;
    const decision = 'action' in proposal ? proposal.action : proposal.deleteLine;
    job.operation = decision === 'reject' ? 'rejected' : 'proposed';
  } catch {
    job.operation = 'rejected'; // never persist arbitrary provider text
  }
  store.record(job, `repair.${job.operation}`, { receipt: state.repair, proposal: state.proposal });
  return job.operation;
}

async function verify(job: Job, store: Ledger, root: string, api: Providers) {
  const state = job.sonar;
  if (job.operation !== 'proposed') return job.operation;
  const { scout, selected, analysis, digest } = state;
  assert.ok(scout && selected && analysis && digest);
  const latest = await api.fetch(state.project);
  let verification: SonarState['verification'];
  const receipt = await api.guardian(scout.run, () => {
    assert.ok(!verification);
    try {
      assert.ok(
        latest.project === state.project &&
          latest.id === analysis.id &&
          latest.revision === analysis.revision,
      );
      assert.deepEqual(
        latest.issues.find((i) => i.id === selected.id),
        selected,
      );
      verification = verifySonar(store.dir(job), root, analysis.revision, selected, digest, state.proposal);
    } catch {
      verification = { passed: 0, rejected: true };
    }
    return { passed: verification.passed, rejected: verification.rejected };
  });
  assert.ok(verification && receipt.calls === 1 && receipt.run !== scout.run);
  state.guardian = receipt;
  state.verification = verification;
  job.operation = verification.rejected ? 'rejected' : 'verified';
  store.record(job, 'guardian.executed', { receipt, scoutRun: scout.run });
  if (verification.workspace)
    store.record(job, 'guardian.diff', { artifact: `${verification.workspace}/candidate.patch` });
  store.record(
    job,
    `guardian.${job.operation}`,
    verification.workspace
      ? {
          passed: verification.passed,
          artifact: `${verification.workspace}/guardian.tap`,
        }
      : { reason: 'Stale analysis, unsafe scope or failed verification' },
  );
  return job.operation;
}

export async function sonarCycle(
  job: Job,
  store: Ledger,
  root: string,
  api = sonarProviders,
  interrupt?: () => Promise<void>,
) {
  const step = (name: string, action: typeof discover | typeof propose | typeof verify) => {
    const operation = tool({
      name: `sonar_${name}`,
      description: `SonarQube ${name}`,
      execute: async () => {
        try {
          return await action(job, store, root, api);
        } catch (error) {
          if (error instanceof CloudError) job.sonar.failure = error.message;
          throw new Error('SonarQube step failed');
        }
      },
    });
    return toolStep(name, operation, { arguments: {} });
  };
  const graph = defineWorkflow({
    name: 'NightGuard SonarQube',
    steps: [step('scout', discover), step('repair', propose), step('guardian', verify)],
  });
  await runGraph(job, store, graph, interrupt);
}

export async function runSonar(job: Job, store: Ledger, root: string, api = sonarProviders) {
  assert.ok(job.state === 'running' && fingerprint(root) === job.revision);
  reconcile(job, store);
  while (
    Date.now() < job.deadline &&
    job.retries < 3 &&
    !job.sonar.failure &&
    job.operation !== 'uncertain'
  ) {
    try {
      await sonarCycle(job, store, root, api);
      break;
    } catch {
      reconcile(job, store);
      store.record(job, 'cycle.failed', { failures: ++job.retries });
      if (!job.sonar.failure && job.retries < 3) await delay(500 * job.retries);
    }
  }
  const { analysis, decisions, selected, verification } = job.sonar;
  const complete =
    job.checkpoint?.phase === 'finished' &&
    analysis &&
    decisions &&
    !decisions.some((d) => d.decision === 'unsafe-or-stale') &&
    (!selected || (job.operation === 'verified' && verification?.rejected === false));
  job.state = complete ? 'completed' : 'blocked';
  job.ended = Date.now();
  store.record(job, `sonar.${job.state}`, { gate: analysis?.gate, failure: job.sonar.failure });
  console.log(store.report(job));
  return !!complete && analysis?.gate === 'OK';
}
