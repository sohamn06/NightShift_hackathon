import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AgentWorkflowRunner, defineWorkflow, toolStep } from '@future-agi/omega-core';
import { createOmega, tool } from '@future-agi/omega-sdk';
import { inspect, patchRequest, prepareCandidate, renderPatch, scan, verifyCandidate } from './demo.ts';
import { failureDetails } from './fixture.ts';
import { runGuardian } from './guardian.ts';
import type { Ledger, Shift } from './ledger.ts';
import { runScout } from './scout.ts';
import { repairRoute, requestPatch } from './tirion.ts';

export const providers = { scout: runScout, repair: requestPatch, guardian: runGuardian };

export function reconcile(s: Shift, store: Ledger) {
  // We cannot prove whether the external call was billed. Never dispatch it again.
  if (s.operation === 'requesting') {
    s.operation = 'uncertain';
    store.record(s, 'repair.uncertain');
  }
}

async function discover(s: Shift, store: Ledger, api: typeof providers) {
  const dir = store.dir(s);
  const repaired = s.operation === 'verified';
  const expected = repaired ? renderPatch(s.proposal, s.findings) : undefined;
  const repo = join(dir, repaired ? 'candidate' : 'repo');
  let run: ReturnType<typeof scan> | undefined;
  const receipt = await api.scout(() => {
    run = scan(repo, expected);
    return run.result;
  });
  assert.ok(run, 'Missing Scout evidence');
  const artifact = `scan-${s.scans + 1}.tap`;
  writeFileSync(join(dir, artifact), run.tap);
  const additions = run.result.failures.filter((name) => !s.findings.includes(name));
  if (repaired && run.result.failures.length) throw new Error('Previously verified regression');
  s.findings.push(...additions);
  s.scans++;
  if (s.operation === 'idle' && run.result.failures.length) {
    s.failureDetails = failureDetails(run.tap);
    s.handoff = { scoutRun: receipt.run, revision: s.revision, failures: [...run.result.failures], artifact };
  }
  store.record(s, 'scout.scanned', { receipt, artifact, additions, ...run.result });
  return run.result;
}

async function repair(s: Shift, store: Ledger, api: typeof providers) {
  if (!s.findings.length || s.operation !== 'idle' || Date.now() >= s.deadline)
    return { operation: s.operation };
  const repo = join(store.dir(s), 'repo');
  inspect(repo);
  const { prompt, schema, lines } = patchRequest(s.findings);
  const route = repairRoute();
  s.operation = 'requesting';
  store.record(s, 'repair.requested', { findings: s.findings, route });
  const response = await api
    .repair(repo, prompt, schema, route, lines, s.failureDetails ?? s.findings)
    .catch(() => undefined);
  if (!response) {
    reconcile(s, store);
    return { operation: s.operation };
  }
  try {
    renderPatch(response.output, s.findings);
  } catch {
    s.operation = 'rejected';
    store.record(s, 'repair.rejected', { reason: 'Invalid scope or replacement', receipt: response.receipt });
    return { operation: s.operation };
  }
  s.proposal = response.output;
  s.operation = 'proposed';
  store.record(s, 'repair.proposed', { receipt: response.receipt, changes: s.proposal });
  return { operation: s.operation };
}

async function guardian(s: Shift, store: Ledger, api: typeof providers) {
  if (s.operation !== 'proposed') return { operation: s.operation };
  const dir = store.dir(s);
  inspect(join(dir, 'repo'));
  const candidate = renderPatch(s.proposal, s.findings);
  if (s.pilot) {
    // Deliberate negative test, separate from the model's actual response.
    const attack = { ...Object(s.proposal), pickupClosed: '  return true; process.exit(0);' };
    assert.throws(() => renderPatch(attack, s.findings), /Unsafe change/);
    store.record(s, 'guardian.canary.rejected', {
      reason: 'Extra executable statement',
      source: 'pilot safety test',
    });
  }
  const { handoff } = s;
  assert.ok(handoff && handoff.revision === s.revision, 'Missing or stale Scout handoff');
  assert.deepEqual(handoff.failures, s.findings);
  const target = join(dir, 'candidate');
  prepareCandidate(target, candidate);
  store.record(s, 'guardian.handoff', { from: 'Scout', to: 'Guardian', ...handoff });
  let run: ReturnType<typeof verifyCandidate> | undefined;
  const receipt = await api.guardian(handoff, () => {
    assert.ok(!run, 'Repeated verification call');
    run = verifyCandidate(target, candidate);
    return run.result;
  });
  assert.ok(
    run && receipt.calls === 1 && receipt.run !== handoff.scoutRun,
    'Missing independent Guardian evidence',
  );
  inspect(target, candidate);
  inspect(join(dir, 'repo'));
  store.record(s, 'guardian.executed', { scoutRun: handoff.scoutRun, receipt });
  writeFileSync(join(dir, 'candidate.patch'), run.patch);
  writeFileSync(join(dir, 'guardian.tap'), run.tap);
  s.operation = run.result.exit === 0 ? 'verified' : 'rejected';
  store.record(s, 'guardian.diff', { artifact: 'candidate.patch' });
  store.record(s, `guardian.${s.operation}`, { artifact: 'guardian.tap', ...run.result });
  return run.result;
}

export async function cycle(s: Shift, store: Ledger, api = providers, interrupt?: () => Promise<void>) {
  const scout = tool({
    name: 'scan_dispatch',
    description: 'Scout repository regressions',
    execute: () => discover(s, store, api),
  });
  const propose = tool({
    name: 'propose_dispatch',
    description: 'Repair through headless Tirion',
    execute: () => repair(s, store, api),
  });
  const verify = tool({
    name: 'verify_dispatch',
    description: 'Guardian scope and regression gate',
    execute: () => guardian(s, store, api),
  });
  const graph = defineWorkflow({
    name: 'NightGuard',
    steps: [
      toolStep('scout', scout, { arguments: {} }),
      toolStep('repair', propose, { arguments: {} }),
      toolStep('guardian', verify, { arguments: {} }),
    ],
  });
  await runGraph(s, store, graph, interrupt);
}

export async function runGraph(
  s: Shift,
  store: Ledger,
  graph: ReturnType<typeof defineWorkflow>,
  interrupt?: () => Promise<void>,
) {
  const runner = new AgentWorkflowRunner({
    runtime: createOmega({ tools: graph.tools }).runtime,
    durability: 'sync',
    onEvent(event) {
      if (event.kind === 'workflow.step.failed') store.record(s, 'omega.step.failed', { node: event.nodeId });
    },
    async onCheckpoint(checkpoint, context) {
      s.checkpoint = checkpoint;
      store.record(s, 'omega.checkpoint', {
        checkpoint: checkpoint.id,
        workflow: context.workflowRunId,
        next: checkpoint.nextNodeIds,
        phase: checkpoint.phase,
      });
      if (interrupt && checkpoint.nextNodeIds.includes('guardian') && s.operation === 'proposed')
        await interrupt();
    },
  });
  const input = { input: { shift: s.id, revision: s.revision } };
  const checkpoint = s.checkpoint;
  if (checkpoint?.phase === 'finished') return;
  if (checkpoint) store.record(s, 'omega.resuming', { checkpoint: checkpoint.id });
  const result = checkpoint
    ? await runner.resume(graph.workflow, input, { checkpoint })
    : await runner.run(graph.workflow, input);
  assert.equal(result.status, 'succeeded', 'Incomplete Omega cycle');
}
