import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { createOmega, tool } from '@future-agi/omega-sdk';
import { AgentWorkflowRunner, defineWorkflow, outputStep, toolStep,
  type AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { data, log, regress } from './fixture.ts';

const interrupted = 86;
const input = { input: 'Check expiry' };

async function worker(id: string, restart: boolean) {
  const db = new DatabaseSync(join(data, 'state.db'));
  db.exec(`PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS checkpoints (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS probes (id TEXT NOT NULL, pid INTEGER NOT NULL);`);
  const probe = tool({
    name: 'check_expiry', description: 'Collect the regression result',
    execute: () => {
      db.prepare('INSERT INTO probes VALUES (?, ?)').run(id, process.pid);
      return regress().result;
    },
  });
  const graph = defineWorkflow({
    name: 'Expiry check', steps: [toolStep('baseline', probe, { arguments: {} }), outputStep('report')],
  });
  const runner = new AgentWorkflowRunner({
    runtime: createOmega({ tools: graph.tools }).runtime,
    onCheckpoint(checkpoint) {
      db.prepare('INSERT OR REPLACE INTO checkpoints VALUES (?, ?)').run(id, JSON.stringify(checkpoint));
      log('checkpoint.saved', { id, checkpoint: checkpoint.id, phase: checkpoint.phase, next: checkpoint.nextNodeIds });
      // Fault injection after SQLite commits, before the runner can finish or close the DB.
      if (!restart && checkpoint.nextNodeIds.includes('report')) process.exit(interrupted);
    },
  });
  if (!restart) {
    const result = await runner.run(graph.workflow, input);
    throw new Error(`Missed interruption point: ${result.status}`);
  }
  const row = db.prepare('SELECT body FROM checkpoints WHERE id = ?').get(id);
  assert.ok(row && typeof row.body === 'string');
  const checkpoint: AgentWorkflowCheckpoint = JSON.parse(row.body);
  assert.equal(checkpoint.phase, 'after_superstep');
  assert.ok(checkpoint.completedNodeIds.includes('baseline'));
  assert.deepEqual(checkpoint.nextNodeIds, ['report']);
  log('checkpoint.resuming', { id, checkpoint: checkpoint.id });
  const result = await runner.resume(graph.workflow, input, { checkpoint });
  assert.equal(result.status, 'succeeded');
  assert.ok(result.steps.some(step => step.nodeId === 'report'));
  assert.match(JSON.stringify(result.output), /at expiry/);
  const probes = db.prepare('SELECT pid FROM probes WHERE id = ?').all(id);
  assert.equal(probes.length, 1, 'Completed probe replayed');
  db.close();
  log('recovery.completed', { id, probePid: probes[0]?.pid, probes: probes.length, output: result.output });
}

const [, , mode, id] = process.argv;
if (mode === 'start' || mode === 'resume') {
  assert.ok(id, 'Missing run ID');
  await worker(id, mode === 'resume');
} else {
  const run = randomUUID();
  log('recovery.start', { id: run });
  for (const phase of ['start', 'resume']) {
    const child = spawnSync(process.execPath, [import.meta.filename, phase, run], {
      stdio: 'inherit', timeout: 30_000,
    });
    if (child.error) throw child.error;
    assert.equal(child.status, phase === 'start' ? interrupted : 0);
    log('worker.exit', { id: run, phase, code: child.status });
  }
}
