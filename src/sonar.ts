import { setTimeout as delay } from 'node:timers/promises';

export const priorities = ['BLOCKER', 'CRITICAL', 'MAJOR', 'MINOR', 'INFO'] as const;
export type Issue = {
  id: string;
  rule: string;
  severity: (typeof priorities)[number];
  path?: string;
  line?: number;
};
export type Analysis = {
  project: string;
  id: string;
  revision?: string;
  gate: 'OK' | 'WARN' | 'ERROR' | 'NONE';
  issues: Issue[];
};

export class CloudError extends Error {}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new CloudError('Invalid SonarQube response');
}

export function projectKey(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/^[\w.:-]{1,200}$/.test(value) ||
    (process.env.SONAR_TOKEN && value.includes(process.env.SONAR_TOKEN))
  ) {
    throw new CloudError('Invalid SonarQube project key');
  }
  return value;
}

function identifier(value: unknown) {
  requireValid(typeof value === 'string' && /^[\w.:-]{1,200}$/.test(value));
  return value;
}

function object(value: unknown): Record<string, unknown> {
  requireValid(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

// Buffer at most 1 MiB, including when the server omits Content-Length or compresses the response.
async function body(response: Response) {
  const reader = response.body?.getReader();
  requireValid(reader);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 1024 * 1024) {
      await reader.cancel();
      throw new CloudError('SonarQube response too large');
    }
    chunks.push(value);
  }
  try {
    return object(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  } catch {
    throw new CloudError('Invalid SonarQube response');
  }
}

async function get(endpoint: string, params: Record<string, string>, token: string | undefined) {
  const url = new URL('/api/' + endpoint, 'https://sonarcloud.io');
  url.search = new URLSearchParams(params).toString();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.ok) return await body(response);
      await response.body?.cancel();
      if (attempt === 2 || (response.status !== 429 && response.status < 500)) {
        throw new CloudError(`SonarQube HTTP ${response.status}`);
      }
    } catch (error) {
      // Never forward headers, response bodies, transport diagnostics or JSON parser errors.
      if (error instanceof CloudError) throw error;
      if (attempt === 2) throw new CloudError('SonarQube unavailable or timed out');
    }
    await delay(250 * 2 ** attempt);
  }
  throw new CloudError('SonarQube unavailable');
}

function parseIssue(value: unknown, project: string): Issue {
  const row = object(value);
  requireValid(row.project === project && typeof row.component === 'string');
  requireValid(row.component === project || row.component.startsWith(project + ':'));
  requireValid(row.issueStatus === 'OPEN' || row.issueStatus === 'CONFIRMED');
  requireValid(
    !row.resolution && (row.status == null || ['OPEN', 'REOPENED', 'CONFIRMED'].includes(String(row.status))),
  );
  const path = row.component.slice(project.length + 1);
  const severity = priorities.find((level) => level === row.severity);
  requireValid(severity && (row.line == null || (Number.isSafeInteger(row.line) && Number(row.line) > 0)));
  return {
    id: identifier(row.key),
    rule: identifier(row.rule),
    severity,
    path: /^[\w./-]{1,240}$/.test(path) ? path : undefined,
    line: typeof row.line === 'number' ? row.line : undefined,
  };
}

async function openIssues(project: string, token?: string) {
  const issues = new Map<string, Issue>();
  let total: number | undefined;
  for (let p = 1; p <= 10; p++) {
    const response = await get(
      'issues/search',
      {
        componentKeys: project,
        issueStatuses: 'OPEN,CONFIRMED',
        p: String(p),
        ps: '100',
      },
      token,
    );
    const paging = object(response.paging);
    requireValid(paging.pageIndex === p && paging.pageSize === 100 && typeof paging.total === 'number');
    total ??= paging.total;
    requireValid(Number.isSafeInteger(total) && total >= 0 && total === paging.total);
    requireValid(
      Array.isArray(response.issues) && response.issues.length === Math.min(100, total - (p - 1) * 100),
    );
    for (const row of response.issues) {
      const issue = parseIssue(row, project);
      const previous = issues.get(issue.id);
      requireValid(!previous || JSON.stringify(previous) === JSON.stringify(issue));
      issues.set(issue.id, issue);
    }
    if (p * 100 >= total) return [...issues.values()];
  }
  throw new CloudError('SonarQube issue limit exceeded');
}

export async function fetchAnalysis(key: string): Promise<Analysis> {
  const project = projectKey(key);
  const token = process.env.SONAR_TOKEN;
  const latest = async () => {
    const { analyses } = await get('project_analyses/search', { project, ps: '1' }, token);
    requireValid(Array.isArray(analyses) && analyses.length === 1);
    const row = object(analyses[0]);
    return { id: identifier(row.key), revision: row.revision ? identifier(row.revision) : undefined };
  };
  const analysis = await latest();
  const result = await get('qualitygates/project_status', { analysisId: analysis.id }, token);
  const gate = object(result.projectStatus).status;
  requireValid(gate === 'OK' || gate === 'ERROR' || gate === 'WARN' || gate === 'NONE');
  const issues = await openIssues(project, token);
  // Issue search is not historical. Never attribute a moving main branch to a stale gate.
  const end = await latest();
  requireValid(end.id === analysis.id && end.revision === analysis.revision);
  const snapshot: Analysis = { project, ...analysis, gate, issues };
  requireValid(!token || !JSON.stringify(snapshot).includes(token));
  return snapshot;
}
