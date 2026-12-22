import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodePatch,
  expandOperators,
  repairEnvironment,
  repairRoute,
  validateOutput,
} from '../src/tirion.ts';

const local = { provider: 'ollama', model: 'qwen3.5:4b' };
const hosted = { provider: 'openai_codex', model: 'gpt-6.3-astra' };

function response(overrides: object = {}) {
  return JSON.stringify({
    outcome: { status: 'completed' },
    configured_model: local.model,
    effective_model: local.model,
    provider: local.provider,
    model_steps: 1,
    structured_output: { replacement: '  return now >= expiresAt;' },
    ...overrides,
  });
}

test('headless repair defaults to local Qwen regardless of the development route', () => {
  const parent = { TIRION_BUILD_PROVIDER_PROFILE: hosted.provider, TIRION_BUILD_BASE_MODEL: hosted.model };
  assert.deepEqual(repairRoute(parent), local);
  const child = repairEnvironment(local, parent);
  assert.equal(child.TIRION_OFFLINE, '1');
  assert.equal(child.TIRION_BUILD_PROVIDER_PROFILE, local.provider);
  assert.equal(child.TIRION_BUILD_BASE_MODEL, local.model);
  assert.equal(parent.TIRION_BUILD_PROVIDER_PROFILE, hosted.provider);
  assert.equal(parent.TIRION_BUILD_BASE_MODEL, hosted.model);
});

test('hosted providers require explicit selection and do not override caller offline policy', () => {
  for (const route of [hosted, { provider: 'example', model: 'org/model-v2' }]) {
    const config = repairRoute({
      NIGHTGUARD_REPAIR_PROVIDER: route.provider,
      NIGHTGUARD_REPAIR_MODEL: route.model,
    });
    assert.deepEqual(config, route);
    assert.equal(repairEnvironment(config, { TIRION_OFFLINE: '1' }).TIRION_OFFLINE, '1');
    const receipt = response({
      provider: route.provider,
      configured_model: route.model,
      effective_model: route.model,
    });
    assert.equal(decodePatch(receipt, route).receipt.effective, route.model);
    assert.throws(() => decodePatch(receipt, local), /Unconfirmed/);
    assert.throws(() => decodePatch(response(), route), /Unconfirmed/);
  }
});

test('reject incomplete, malformed or nonlocal default settings', () => {
  for (const env of [
    { NIGHTGUARD_REPAIR_PROVIDER: 'openai_codex' },
    { NIGHTGUARD_REPAIR_PROVIDER: '' },
    { NIGHTGUARD_REPAIR_MODEL: 'qwen:cloud' },
    { NIGHTGUARD_REPAIR_MODEL: '--mode' },
    { NIGHTGUARD_REPAIR_PROVIDER: 'other profile', NIGHTGUARD_REPAIR_MODEL: 'other' },
  ])
    assert.throws(() => repairRoute(env));
});

test('only Ollama can supply JSON via final_text, and the entire answer must parse', () => {
  const patch = { replacement: '  return now >= expiresAt;' };
  const localText = { structured_output: null, final_text: JSON.stringify(patch) };
  assert.deepEqual(decodePatch(response(localText), local).output, patch);
  const fenced = '```json\n' + localText.final_text + '\n```';
  for (const text of [fenced, fenced.replaceAll('\n', '\r\n'), fenced.replace('json', '')]) {
    assert.deepEqual(decodePatch(response({ ...localText, final_text: text }), local).output, patch);
  }
  for (const text of [
    'not JSON',
    '```json\nnot JSON\n```',
    '{} {}',
    '[]',
    'null',
    'preamble\n' + fenced,
    fenced + '\nextra',
    fenced + '\n' + fenced,
    fenced.replace('json', 'js'),
  ]) {
    assert.throws(() => decodePatch(response({ ...localText, final_text: text }), local));
  }
  const hostedText = response({ ...localText, provider: hosted.provider, effective_model: hosted.model });
  assert.throws(() => decodePatch(hostedText, hosted), /Unconfirmed/);
});

test('application schema check requires exactly the expected string fields', () => {
  const schema = {
    type: 'object',
    properties: { one: { type: 'string' }, two: { type: 'string' } },
    required: ['one', 'two'],
    additionalProperties: false,
  };
  const patch = { one: 'a', two: 'b' };
  assert.deepEqual(validateOutput(patch, schema), patch);
  for (const value of [
    null,
    [],
    'json',
    {},
    { one: 'a' },
    { one: 'a', wrong: 'b' },
    { ...patch, extra: 'c' },
    { ...patch, one: false },
    { ...patch, two: 42 },
  ])
    assert.throws(() => validateOutput(value, schema), /Invalid replacement/);
  assert.throws(
    () => validateOutput(patch, { ...schema, additionalProperties: true }),
    /Invalid replacement/,
  );
});

test('local operators are restricted before constructing a line and never corrected by the adapter', () => {
  const lines = { replacement: '  return now > expiresAt;' };
  assert.deepEqual(expandOperators({ replacement: 'inclusive' }, lines), {
    replacement: '  return now >= expiresAt;',
  });
  for (const op of [
    'exclusive',
    'inclusive;',
    ' inclusive',
    'inclusive\n',
    '>=; process.exit()',
    '==',
    null,
    ['inclusive'],
  ]) {
    assert.throws(() => expandOperators({ replacement: op }, lines), /Invalid comparison/);
  }
  assert.throws(() => expandOperators({ unknown: 'inclusive' }, lines), /Invalid comparison/);
});

test('local receipts require exact identity, a real step and usable structured output', () => {
  assert.equal(decodePatch(response(), local).receipt.provider, 'ollama');
  for (const change of [
    { provider: 'openai_codex' },
    { effective_model: 'wrong' },
    { model_steps: 0 },
    { outcome: { status: 'incomplete' } },
    { structured_output: null },
    { structured_output: [] },
    { structured_output: 'not a patch' },
    { structured_output_error: 'invalid' },
  ])
    assert.throws(() => decodePatch(response(change), local), /Unconfirmed/);
});
