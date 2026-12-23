import assert from 'node:assert/strict';
import { agent, runAgent, tool } from '@future-agi/omega-sdk';
import { provider } from './scout.ts';
import type { runSuite } from './fixture.ts';

export type Handoff = {
  scoutRun: string;
  revision: string;
  failures: string[];
  artifact: string;
};

export async function runSonarGuardian(
  scoutRun: string,
  verify: () => { passed: number; rejected: boolean },
) {
  let calls = 0;
  const check = tool({
    name: 'verify_sonar_candidate',
    description: 'Independently verify scope and behavior in an isolated candidate workspace. No arguments.',
    execute: () => {
      assert.equal(++calls, 1);
      return verify();
    },
  });
  const guardian = agent({
    name: 'Guardian',
    model: provider.id,
    tools: [check],
    toolUseBehavior: 'stop_on_first_tool',
    instructions: 'Call verify_sonar_candidate exactly once. Do not infer a verdict from text.',
  });
  const run = await runAgent(guardian, `Verify Scout run ${scoutRun} with your tool now.`, {
    providers: [provider],
    run: { maxToolCalls: 1 },
  });
  assert.ok(
    calls === 1 && run.toolResults.length === 1 && run.toolResults[0]?.ok && run.id !== scoutRun,
    'Missing independent Guardian execution',
  );
  return { run: run.id, provider: provider.id, tool: check.name, calls };
}

// No model-supplied paths, commands, edits, or verdicts. Only the fixed verifier is exposed.
export async function runGuardian(handoff: Handoff, verify: () => ReturnType<typeof runSuite>['result']) {
  let calls = 0;
  const check = tool({
    name: 'verify_regressions',
    description: 'Check candidate integrity and run the full dispatch regression suite. No arguments.',
    annotations: { readOnly: true },
    execute: () => {
      assert.equal(++calls, 1);
      return verify();
    },
  });
  const guardian = agent({
    name: 'Guardian',
    model: provider.id,
    tools: [check],
    toolUseBehavior: 'stop_on_first_tool',
    instructions:
      'Receive the Scout findings. Call verify_regressions once on the repaired candidate. Never infer a verdict from text.',
  });
  const run = await runAgent(
    guardian,
    `Scout handoff: ${JSON.stringify(handoff)}. Verify the candidate with your tool now.`,
    {
      providers: [provider],
      run: { maxToolCalls: 1 },
    },
  );
  assert.equal(calls, 1, 'Guardian must call the verification tool');
  assert.equal(run.toolResults.length, 1);
  assert.equal(run.toolResults[0]?.ok, true, 'Guardian tool failed');
  return { run: run.id, provider: provider.id, tool: check.name, calls, usage: run.usage };
}
