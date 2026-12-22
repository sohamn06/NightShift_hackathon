// Print one sanitized artifact from this audited shift to stdout. Never write the originals.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';

const id = '65f07374-c115-480f-bc7d-ace7bbafe3f1';
const root = new URL('../', import.meta.url);
const source = new URL(`.nightguard/${id}/`, root);
const names = [
  'events.jsonl',
  'morning.json',
  'morning.md',
  'candidate.patch',
  'guardian.tap',
  ...Array.from({ length: 138 }, (_, i) => `scan-${i + 1}.tap`),
];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const load = (url) => {
  assert.ok(lstatSync(url).isFile());
  return readFileSync(url);
};
const roles = new Map();
function role(pid) {
  assert.ok(roles.has(pid), 'Unexpected process');
  return roles.get(pid);
}
function sanitize(e) {
  assert.equal(e.shift, id);
  e.pid = role(e.pid);
  if (e.event === 'preflight.passed') delete e.checks.freeMiB;
  return e;
}
function convert(name, original) {
  let text = original.toString('utf8');
  assert.ok(Buffer.from(text).equals(original));
  if (name === 'events.jsonl') {
    text =
      text
        .trimEnd()
        .split('\n')
        .map((line) => JSON.stringify(sanitize(JSON.parse(line))))
        .join('\n') + '\n';
  } else if (name === 'morning.json') {
    const report = JSON.parse(text);
    report.events.forEach(sanitize);
    text = JSON.stringify(report, null, 2);
  } else if (name === 'morning.md') {
    text = text.replace(/\(PID (\d+)\)/g, (_, pid) => `(PID ${role(Number(pid))})`);
  } else if (name === 'scan-1.tap') {
    text = text
      .replace(/(location: ')[^'\r\n]+?(?=dispatch\.test\.mjs:)/g, '$1')
      .replace(/file:\/\/\/[^\r\n)]+?(?=dispatch\.test\.mjs:)/g, '');
  }
  assert.ok(
    !/(?:file:\/\/|[a-z]:[\\/]|\/Users\/|\/home\/|\.nightguard[\\/]|bearer\s+|gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|-----BEGIN .*PRIVATE KEY|[\w.-]+@[\w.-]+\.[a-z]+)/i.test(
      text,
    ),
    `Sensitive data: ${name}`,
  );
  return text;
}
const arg = process.argv[2];
if (arg === '--list') {
  console.log(names.join('\n'));
} else {
  if (arg === 'manifest.json' || arg?.startsWith('morning.') || arg === 'events.jsonl') {
    const { events } = JSON.parse(load(new URL('morning.json', source)));
    roles.set(events[0].pid, 'supervisor');
    roles.set(events.find((e) => e.event === 'heartbeat').pid, 'worker');
    assert.equal(roles.size, 2);
  }
  if (arg === 'manifest.json') {
    const files = {};
    for (const name of names) {
      const raw = load(new URL(name, source));
      files[name] = { originalSha256: hash(raw), exportSha256: hash(convert(name, raw)) };
    }
    const paths = [
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'sonar-project.properties',
      '.github/workflows/ci.yml',
    ];
    for (const folder of ['src', 'tests', 'demo', 'fixtures']) {
      const children = readdirSync(new URL(folder + '/', root)).sort();
      for (const child of children) {
        assert.match(child, /^[\w.-]+\.(?:ts|mjs|txt|json)$/);
        paths.push(`${folder}/${child}`);
      }
    }
    const workspaceAtAuditSha256 = Object.fromEntries(
      paths.map((path) => [path, hash(load(new URL(path, root)))]),
    );
    console.log(JSON.stringify({ id, files, workspaceAtAuditSha256 }, null, 2));
  } else {
    assert.ok(names.includes(arg), 'Specify one reviewed artifact name, manifest.json or --list');
    process.stdout.write(convert(arg, load(new URL(arg, source))));
  }
}
