import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { fetchAnalysis } from '../src/sonar.ts';
import { repairEnvironment, repairRoute } from '../src/tirion.ts';

const project = 'project:key';
const token = 'secret-test-value';
const row = {
  key: 'issue1',
  project,
  component: project + ':src/total.js',
  rule: 'javascript:S1481',
  severity: 'MAJOR',
  status: 'OPEN',
  issueStatus: 'OPEN',
  line: 2,
  message: token,
  author: token,
};
const latest = { analyses: [{ key: 'analysis1', revision: 'abc' }] };
const gate = { projectStatus: { status: 'ERROR' } };
function page(issues: unknown[], total = issues.length, pageIndex = 1) {
  return { issues, paging: { total, pageSize: 100, pageIndex } };
}

function network(t: TestContext, replies: unknown[], authenticated = false) {
  const previous = process.env.SONAR_TOKEN;
  if (authenticated) process.env.SONAR_TOKEN = token;
  else delete process.env.SONAR_TOKEN;
  t.after(() => {
    if (previous === undefined) delete process.env.SONAR_TOKEN;
    else process.env.SONAR_TOKEN = previous;
  });
  const requests: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    requests.push(url);
    assert.equal(url.origin, 'https://sonarcloud.io');
    assert.ok(!url.href.includes(token));
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(init.headers, authenticated ? { Authorization: 'Bearer ' + token } : {});
    const next = replies.shift();
    if (next instanceof Error) throw next;
    if (next instanceof Response) return next;
    return Response.json(next);
  });
  return requests;
}

test('Cloud GETs bind the gate to the analysis, page open findings and drop free text and duplicates', async (t) => {
  const first = Array.from({ length: 100 }, (_, i) => ({ ...row, key: 'k' + i }));
  const calls = network(t, [latest, gate, page(first, 101), page([first[0]], 101, 2), latest], true);
  const result = await fetchAnalysis(project);
  assert.equal(result.gate, 'ERROR');
  assert.equal(result.issues.length, 100);
  assert.equal(result.issues[0]?.path, 'src/total.js');
  assert.equal(calls[1]?.searchParams.get('analysisId'), 'analysis1');
  assert.equal(calls[2]?.searchParams.get('componentKeys'), project);
  assert.equal(calls[2]?.searchParams.get('issueStatuses'), 'OPEN,CONFIRMED');
  assert.equal(calls[3]?.searchParams.get('p'), '2');
  assert.ok(!JSON.stringify(result).includes(token));
  const env = repairEnvironment(repairRoute({}), { SONAR_TOKEN: token, sonar_token: token });
  assert.ok(!JSON.stringify(env).includes(token));
});

test('anonymous Cloud reads retry timeout and throttling but preserve a genuine empty result', async (t) => {
  const calls = network(t, [
    new DOMException('timeout', 'TimeoutError'),
    new Response(null, { status: 429 }),
    latest,
    gate,
    page([]),
    latest,
  ]);
  assert.deepEqual((await fetchAnalysis(project)).issues, []);
  assert.equal(calls.length, 6);
});

test('Cloud transport errors have bounded retries and sanitized diagnostics', async (t) => {
  const calls = network(
    t,
    Array.from({ length: 3 }, () => new Error(token)),
    true,
  );
  await assert.rejects(fetchAnalysis(project), /^Error: SonarQube unavailable or timed out$/);
  assert.equal(calls.length, 3);
});

test('reject absent access, malformed responses, scope drift and credential reflection instead of reporting clean', async (t) => {
  const replies: unknown[] = [];
  const calls = network(t, replies, true);
  await assert.rejects(fetchAnalysis('../project'));
  await assert.rejects(fetchAnalysis(token));
  assert.equal(calls.length, 0);
  const failures = [
    [new Response(token, { status: 403 })],
    [new Response(token, { status: 302 })],
    [new Response(token)],
    [new Response('x'.repeat(1024 * 1024 + 1))],
    [{ analyses: [] }],
    [latest, { projectStatus: { status: 'GREEN' } }],
    [latest, gate, page([], 1)],
    [latest, gate, page([]), { analyses: [{ key: 'new' }] }],
    [latest, gate, page([{ ...row, key: token }]), latest],
    ...[
      { project: 'other' },
      { component: 'other:src/a.js' },
      { issueStatus: 'ACCEPTED' },
      { status: 'CLOSED' },
      { resolution: 'FIXED' },
      { severity: 'unknown' },
      { line: 0 },
    ].map((change) => [latest, gate, page([{ ...row, ...change }])]),
  ];
  for (const responses of failures) {
    replies.push(...responses);
    await assert.rejects(fetchAnalysis(project), (e: Error) => !e.message.includes(token));
    assert.equal(replies.length, 0);
  }
  assert.equal(calls.length, failures.flat().length);
});
