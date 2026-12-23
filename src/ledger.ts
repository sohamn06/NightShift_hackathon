import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { data } from './fixture.ts';
import { revision } from './demo.ts';
import type { Handoff } from './guardian.ts';
import type { SonarState } from './sonar-workflow.ts';

export type Shift = {
  id: string;
  revision: string;
  started: number;
  deadline: number;
  interval: number;
  heartbeat: number;
  nextScan: number;
  scans: number;
  retries: number;
  pilot: boolean;
  state: 'running' | 'completed' | 'blocked';
  ended?: number;
  checkpoint?: AgentWorkflowCheckpoint;
  findings: string[];
  failureDetails?: string[];
  operation: 'idle' | 'requesting' | 'proposed' | 'verified' | 'rejected' | 'uncertain';
  proposal?: unknown;
  handoff?: Handoff;
  monitoredMs?: number;
  maxHeartbeatMs?: number;
  gaps?: number;
  restarts?: number;
  rehearsal?: boolean;
  targetMs?: number;
  sonar?: SonarState;
};

export function newShift(duration: number, interval: number, pilot = false): Shift {
  const started = Date.now();
  return {
    id: randomUUID(),
    revision,
    started,
    deadline: started + duration,
    interval,
    nextScan: started,
    heartbeat: started,
    monitoredMs: 0,
    maxHeartbeatMs: 0,
    gaps: 0,
    restarts: 0,
    scans: 0,
    retries: 0,
    pilot,
    state: 'running',
    findings: [],
    operation: 'idle',
  };
}

export const heartbeatMs = 5000;
export const gapLimitMs = 3 * heartbeatMs;

// Charge only witnessed intervals within one live worker. Never interpolate a restart or a late timer.
export function sample(s: Shift, now: number, first: boolean) {
  const delta = now - s.heartbeat;
  const reason =
    delta < 0
      ? 'clock-reversal'
      : first && s.heartbeat !== s.started
        ? 'restart'
        : delta > gapLimitMs
          ? 'late'
          : undefined;
  const previous = s.heartbeat;
  s.heartbeat = now;
  s.maxHeartbeatMs = Math.max(s.maxHeartbeatMs ?? 0, delta);
  if (reason) s.gaps = (s.gaps ?? 0) + 1;
  else if (!first && s.monitoredMs !== undefined) s.monitoredMs += delta;
  return { previous, delta, reason };
}

export function acquire(root = data, name: 'owner' | 'supervisor' = 'owner') {
  mkdirSync(root, { recursive: true });
  // A separate SQLite writer lock lets status readers proceed. The OS releases it on kill.
  const lock = new DatabaseSync(join(root, `${name}.db`));
  try {
    lock.exec('BEGIN IMMEDIATE');
  } catch {
    lock.close();
    throw new Error('Shift worker lock unavailable');
  }
  return lock;
}

export class Ledger {
  readonly db: DatabaseSync;
  readonly root: string;
  constructor(root = data) {
    this.root = root;
    mkdirSync(root, { recursive: true });
    this.db = new DatabaseSync(join(root, 'shifts.db'), { timeout: 5000 });
    this.db.exec(`PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS shifts(id TEXT PRIMARY KEY, snapshot TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY, shift TEXT NOT NULL, event TEXT NOT NULL);`);
  }

  latest(): Shift | undefined {
    const row = this.db.prepare('SELECT snapshot FROM shifts ORDER BY rowid DESC LIMIT 1').get();
    return row && JSON.parse(String(row.snapshot));
  }

  dir(s: Shift) {
    assert.match(s.id, /^[a-f0-9-]{36}$/);
    return join(this.root, s.id);
  }

  record(s: Shift, event: string, details: object = {}) {
    const line = JSON.stringify({
      time: new Date().toISOString(),
      pid: process.pid,
      shift: s.id,
      event,
      ...details,
    });
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(`INSERT INTO shifts VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot`)
        .run(s.id, JSON.stringify(s));
      this.db.prepare('INSERT INTO history(shift,event) VALUES (?,?)').run(s.id, line);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    console.log(line);
  }

  events(id: string) {
    return this.db
      .prepare('SELECT event FROM history WHERE shift=? ORDER BY seq')
      .all(id)
      .map(
        (row) =>
          JSON.parse(String(row.event)) as {
            event: string;
            time: string;
            pid: number;
            [key: string]: unknown;
          },
      );
  }

  report(s: Shift) {
    const events = this.events(s.id);
    const dir = this.dir(s);
    const count = (name: string) => events.filter((e) => e.event === name).length;
    const summary = {
      ...status(s),
      heartbeats: count('heartbeat'),
      recoveries: count('shift.resumed'),
      repairRequests: count('repair.requested'),
      failedCycles: count('cycle.failed'),
      rejectedSafetyProbes: count('guardian.canary.rejected'),
      guardianRuns: count('guardian.executed'),
    };
    const results = events
      .filter((e) => typeof e.passed === 'number')
      .map(
        (e) =>
          `- ${e.event}: ${e.passed} passed; failures: ${String(e.failures) || 'none'} ([TAP](${e.artifact}))`,
      );
    const timeline = events.map(({ event, time, pid }) => `- ${time} — ${event} (PID ${pid})`);
    const summaryLines = Object.entries(summary).map(([key, value]) => `- ${key}: ${value}`);
    const artifacts = events.flatMap((e) => (typeof e.artifact === 'string' ? [e.artifact] : []));
    const text = [
      '# NightGuard morning report',
      '',
      ...summaryLines,
      '',
      ...(s.sonar
        ? [
            '## SonarQube Cloud',
            'Gate refers to the original analysis only. No candidate was published or rescanned by Cloud.',
            '```json',
            JSON.stringify(s.sonar, null, 2),
            '```',
          ]
        : ['Verification is local only. No GitHub publication or SonarQube verdict.']),
      '',
      '## Monitoring',
      `Only same-worker heartbeat intervals up to ${gapLimitMs} ms count. Startup, restart gaps and late intervals are excluded.`,
      ...events
        .filter((e) => e.event === 'heartbeat' && e.reason)
        .map((e) => `- ${e.time}: ${e.reason}, ${e.delta} ms`),
      '',
      '## Agent handoff',
      ...events
        .filter((e) => e.event === 'guardian.executed')
        .map((e) => `- Scout ${e.scoutRun} → Guardian ${(e.receipt as { run: string }).run}`),
      '',
      '## Regression results',
      ...results,
      '',
      '## Evidence',
      ...artifacts.map((a) => `- [${a}](${a})`),
      '- [Full event log](events.jsonl)',
      '',
      '## Timeline',
      ...timeline,
      '',
    ].join('\n');
    writeFileSync(join(dir, 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
    writeFileSync(
      join(dir, 'morning.json'),
      JSON.stringify({ summary, events, artifacts, sonar: s.sonar }, null, 2),
    );
    writeFileSync(join(dir, 'morning.md'), text);
    return dir;
  }
}

export function status(s: Shift) {
  const utc = (n: number) => new Date(n).toISOString();
  const wallMs = (s.ended ?? Date.now()) - s.started;
  if (s.sonar) {
    return {
      id: s.id,
      state: s.state,
      project: s.sonar.project,
      analysis: s.sonar.analysis?.id,
      revision: s.sonar.analysis?.revision,
      gate: s.sonar.analysis?.gate,
      open: s.sonar.decisions?.length,
      started: utc(s.started),
      ended: s.ended ? utc(s.ended) : null,
      wallMs,
      operation: s.operation,
      verifiedLocally: s.operation === 'verified' ? 1 : 0,
    };
  }
  return {
    id: s.id,
    state: s.state,
    revision: s.revision,
    started: utc(s.started),
    deadline: utc(s.deadline),
    lastHeartbeat: utc(s.heartbeat),
    ended: s.ended ? utc(s.ended) : null,
    scans: s.scans,
    findings: s.findings,
    operation: s.operation,
    verifiedLocally: s.operation === 'verified' ? s.findings.length : 0,
    next: s.checkpoint?.nextNodeIds ?? [],
    pilot: s.pilot,
    rehearsal: s.rehearsal ?? false,
    restarts: s.restarts ?? 0,
    wallMs,
    monitoredMs: s.monitoredMs ?? null,
    unmonitoredMs: s.monitoredMs === undefined ? null : wallMs - s.monitoredMs,
    heartbeatGaps: s.gaps ?? null,
    longestHeartbeatMs: s.maxHeartbeatMs ?? null,
    targetMs: s.targetMs ?? s.deadline - s.started,
    durationMet: (s.monitoredMs ?? 0) >= (s.targetMs ?? s.deadline - s.started),
  };
}
