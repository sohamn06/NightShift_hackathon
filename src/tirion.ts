import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export type RepairRoute = { provider: string; model: string };

export function repairRoute(env: NodeJS.ProcessEnv = process.env): RepairRoute {
  const provider = env.NIGHTGUARD_REPAIR_PROVIDER ?? 'ollama';
  const model = env.NIGHTGUARD_REPAIR_MODEL ?? (provider === 'ollama' ? 'qwen3.5:4b' : '');
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(provider) || !/^[a-zA-Z0-9][a-zA-Z0-9_./:-]*$/.test(model)) {
    throw new Error('Set NIGHTGUARD_REPAIR_PROVIDER and NIGHTGUARD_REPAIR_MODEL to valid Tirion identifiers');
  }
  if (provider === 'ollama' && model !== 'qwen3.5:4b') {
    throw new Error('Local repair requires the installed qwen3.5:4b model');
  }
  return { provider, model };
}

export function repairEnvironment(route: RepairRoute, env: NodeJS.ProcessEnv = process.env) {
  // Only the child receives these settings. Never lift a caller-imposed offline restriction.
  return {
    ...env,
    TIRION_BUILD_PROVIDER_PROFILE: route.provider,
    TIRION_BUILD_BASE_MODEL: route.model,
    ...(route.provider === 'ollama' ? { TIRION_OFFLINE: '1', OLLAMA_NUM_CTX: '16384' } : {}),
  };
}

// Both fixtures require a closed object of string replacements. Reject any other schema.
type PatchSchema = {
  type: string;
  properties: Record<string, { type: string }>;
  required: string[];
  additionalProperties: boolean;
};

export function validateOutput(output: unknown, schema: PatchSchema) {
  const fields = Object.keys(schema.properties);
  if (
    schema.type !== 'object' ||
    schema.additionalProperties !== false ||
    !fields.length ||
    fields.length !== schema.required.length ||
    !output ||
    typeof output !== 'object' ||
    Array.isArray(output) ||
    Object.keys(output).length !== fields.length ||
    !fields.every(
      (key) =>
        schema.properties[key]?.type === 'string' &&
        schema.required.includes(key) &&
        Object.hasOwn(output, key) &&
        typeof (output as Record<string, unknown>)[key] === 'string',
    )
  ) {
    throw new Error('Invalid replacement schema or patch fields');
  }
  return output;
}

type Lines = Record<string, string>;

export function operatorPrompt(lines: Lines, details: string[]) {
  const choices = Object.entries(lines).map(([name, line]) => {
    const evidence = details.find(
      (detail) => detail.startsWith(`${name} `) || Object.keys(lines).length === 1,
    );
    // Older Scout checkpoints saved the failing equality test name but not the TAP booleans.
    if (evidence === `${name} offset 0`) return `${name}: ${line.trim()} fails only at equality.`;
    const equal = /expected (true|false)/.exec(evidence ?? '')?.[1];
    if (!equal) throw new Error('Missing assertion evidence');
    return `${name}: ${line.trim()} fails at equality. The test requires ${equal} at equality.`;
  });
  const template = Object.fromEntries(Object.keys(lines).map((name) => [name, '?']));
  return `Fix these boundary bugs. Select an inclusive or exclusive comparison for each function. Keep the direction unchanged.
${choices.join('\n')}
Use the word "inclusive" if equality should return true or "exclusive" if equality should return false. Replace every ? with one of these words. Return only JSON:
${JSON.stringify(template)}`;
}

export function expandOperators(output: object, lines: Lines) {
  const entries = Object.entries(output).map(([name, choice]) => {
    const line = lines[name];
    if (!Object.hasOwn(lines, name) || !line || (choice !== 'inclusive' && choice !== 'exclusive'))
      throw new Error('Invalid comparison proposal');
    const proposal = line.replace(/([<>])=?/, choice === 'inclusive' ? '$1=' : '$1');
    if (proposal === line) throw new Error('Invalid comparison proposal');
    return [name, proposal];
  });
  return Object.fromEntries(entries);
}

// Never put process stderr, stdout or prompts into exception messages or logs.
export async function requestPatch(
  cwd: string,
  prompt: string,
  schema: PatchSchema,
  route: RepairRoute,
  lines: Lines,
  details: string[],
) {
  const local = route.provider === 'ollama';
  // Headless Tirion rejects --output-schema on native Ollama even with all tools denied.
  const instruction = local ? operatorPrompt(lines, details) : prompt;
  const args = [
    '--cd',
    cwd,
    '--mode',
    'ask',
    '--build-base-model',
    route.model,
    '--no-subagents',
    '--no-memory-auto-save',
    '--deny-tool',
    '*',
    ...(local
      ? [
          '--reasoning-effort',
          'off',
          '--instructions-file',
          fileURLToPath(new URL('./repair-instructions.txt', import.meta.url)),
        ]
      : ['--output-schema', JSON.stringify(schema)]),
    '--prompt-permission-mode',
    'fail-on-ask',
    '--format',
    'result-json',
    '--timeout',
    '240',
    '--prompt',
    instruction,
  ];
  const { stdout } = await promisify(execFile)('tirion', args, {
    cwd,
    env: repairEnvironment(route),
    timeout: 270_000,
    maxBuffer: 2_000_000,
    encoding: 'utf8',
  }).catch((error: { code?: string | number; stdout?: string }) => {
    // Classify only known failure signals, never echo remote diagnostics.
    let detail = '';
    try {
      detail = String(JSON.parse(error.stdout ?? '{}')?.error ?? '');
    } catch {
      /* No structured diagnostic. */
    }
    const hint =
      ['schema', 'offline', 'context', 'permission', 'timeout', 'authentication', 'model not found'].find(
        (word) => detail.toLowerCase().includes(word),
      ) ?? 'check local CLI and model availability';
    throw new Error(`Headless Tirion failed (${error.code ?? 'timeout'}): ${hint}`);
  });
  const response = decodePatch(stdout, route);
  validateOutput(response.output, schema);
  if (local) response.output = expandOperators(response.output, lines);
  return response;
}

export function decodePatch(stdout: string, route: RepairRoute) {
  let result;
  try {
    result = JSON.parse(stdout);
  } catch {
    throw new Error('Invalid Tirion response');
  }
  const effective = result?.effective_model ?? result?.configured_model;
  if (
    result?.outcome?.status !== 'completed' ||
    effective !== route.model ||
    result.provider !== route.provider ||
    result.structured_output_error != null ||
    !Number.isSafeInteger(result.model_steps) ||
    result.model_steps < 1
  ) {
    throw new Error('Unconfirmed Tirion model or outcome');
  }
  let output: unknown = result.structured_output;
  if (route.provider === 'ollama' && output == null && typeof result.final_text === 'string') {
    // Qwen sometimes wraps its entire reply in a JSON fence. Never extract fragments from prose.
    const text = result.final_text.trim();
    const fenced = /^```(?:json)?\r?\n([\s\S]*)\r?\n```$/i.exec(text);
    try {
      output = JSON.parse(fenced?.[1] ?? text);
    } catch {
      throw new Error('Invalid local patch JSON');
    }
  }
  if (!output || typeof output !== 'object' || Array.isArray(output))
    throw new Error('Unconfirmed Tirion output');
  return {
    receipt: {
      effective,
      provider: result.provider,
      steps: result.model_steps,
      status: result.outcome.status,
    },
    output,
  };
}
