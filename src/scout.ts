import assert from 'node:assert/strict';
import { createOllamaChatProvider } from '@future-agi/omega-core';
import { agent, runAgent, tool } from '@future-agi/omega-sdk';
import { log, regress } from './fixture.ts';

export const provider = createOllamaChatProvider({
  model: 'qwen3.5:4b',
  baseUrl: 'http://localhost:11434',
  think: false,
  numCtx: 4096,
  options: { temperature: 0 },
  totalTimeoutMs: 120_000,
});

export async function runScout(probe: () => ReturnType<typeof regress>['result']) {
  let calls = 0;
  const baseline = tool({
    name: 'run_regression',
    description: 'Run the repository regression tests and return failing test names. Takes no arguments.',
    annotations: { readOnly: true },
    execute: () => {
      calls++;
      return probe();
    },
  });
  const scout = agent({
    name: 'Scout',
    model: provider.id,
    tools: [baseline],
    toolUseBehavior: 'stop_on_first_tool',
    instructions: 'Call run_regression once to discover the failed tests. Never guess a result.',
  });
  const run = await runAgent(scout, 'Which regressions are failing? Use your tool now.', {
    providers: [provider],
    run: { maxToolCalls: 1 },
  });
  assert.equal(calls, 1, 'Qwen did not invoke the regression tool exactly once');
  assert.equal(run.toolResults.length, 1);
  assert.equal(run.toolResults[0]?.ok, true, 'Omega tool execution failed');
  return { run: run.id, provider: provider.id, tool: baseline.name, calls, usage: run.usage };
}

if (import.meta.main) {
  log('scout.start', { provider: provider.id });
  const receipt = await runScout(() => {
    const { result } = regress();
    assert.deepEqual(result.failures, ['at expiry']);
    return result;
  });
  log('scout.completed', receipt);
}
