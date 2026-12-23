import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { runGuardian, runSonarGuardian } from '../src/guardian.ts';
import { provider, runScout, runSonarScout } from '../src/scout.ts';

const handoff = {
  scoutRun: 'offline-scout',
  revision: 'test-revision',
  failures: ['pickupClosed offset 0'],
  artifact: 'scan-1.tap',
};

// Stub both provider entry points so the SDK cannot reach the local model during offline tests.
function offlineModel(t: TestContext, generate: typeof provider.generate) {
  t.mock.method(provider, 'generate', generate);
  t.mock.method(provider, 'stream', async function* (request: Parameters<typeof generate>[0]) {
    const response = await generate(request);
    for (const toolCall of response.toolCalls ?? []) yield { kind: 'model.stream.tool_call', toolCall };
    yield { kind: 'model.stream.completed', response };
  });
}
test('offline Omega agents expose only the intended tool and run their respective callbacks', async (t) => {
  const calls: string[] = [];
  const tools: string[][] = [];
  offlineModel(t, async (request) => {
    const names = request.tools.map((tool) => tool.name);
    tools.push(names);
    return { content: '', toolCalls: [{ id: 'test-call', name: names[0]!, arguments: {} }] };
  });
  const scout = await runScout(() => {
    calls.push('scan');
    return { passed: 8, failures: handoff.failures, exit: 1 };
  });
  const guardian = await runGuardian({ ...handoff, scoutRun: scout.run }, () => {
    calls.push('verify');
    return { passed: 9, failures: [], exit: 0 };
  });
  assert.deepEqual(tools, [['run_regression'], ['verify_regressions']]);
  assert.deepEqual(calls, ['scan', 'verify']);
  assert.notEqual(guardian.run, scout.run);
  assert.equal(scout.calls, 1);
  assert.equal(guardian.calls, 1);
});

test('a text-only model answer cannot substitute for either regression tool', async (t) => {
  offlineModel(t, async () => ({ content: 'All tests pass.' }));
  const unexpected = () => assert.fail('Model never requested a tool');
  await assert.rejects(runScout(unexpected), /did not invoke/);
  await assert.rejects(runGuardian(handoff, unexpected), /must call/);
  await assert.rejects(runSonarScout(unexpected), /Missing Scout/);
  await assert.rejects(runSonarGuardian('scout', unexpected), /Missing independent/);
});

test('SonarQube agents require independent executions of their single allowed tools', async (t) => {
  const tools: string[][] = [];
  offlineModel(t, async (request) => {
    const names = request.tools.map((tool) => tool.name);
    tools.push(names);
    return { content: '', toolCalls: [{ id: 'test-call', name: names[0]!, arguments: {} }] };
  });
  const scout = await runSonarScout(async () => ({ open: 3, selected: 1 }));
  const guardian = await runSonarGuardian(scout.run, () => ({ passed: 5, rejected: false }));
  assert.deepEqual(tools, [['scan_sonar_findings'], ['verify_sonar_candidate']]);
  assert.notEqual(scout.run, guardian.run);
  assert.equal(scout.calls, 1);
  assert.equal(guardian.calls, 1);
});
