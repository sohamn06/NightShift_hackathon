import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { data } from './fixture.ts';
import { acquire, Ledger } from './ledger.ts';
import { beginSonar, runSonar } from './sonar-workflow.ts';

export async function sonarMain(args: string[], directory = join(data, 'sonar')) {
  const { values } = parseArgs({
    args,
    options: {
      project: { type: 'string' },
      target: { type: 'string' },
      resume: { type: 'boolean' },
      report: { type: 'boolean' },
    },
  });
  const lock = acquire(directory);
  try {
    const store = new Ledger(directory);
    try {
      if (values.report) {
        const job = store.latest();
        assert.ok(job?.sonar, 'No SonarQube job');
        console.log(store.report(job));
        return true;
      }
      const root = resolve(values.target ?? '.');
      assert.ok(!values.resume || values.project === undefined, 'Resume uses saved project');
      const key = values.resume ? undefined : (values.project ?? process.env.SONAR_PROJECT_KEY ?? '');
      const job = beginSonar(store, root, key);
      return await runSonar(job, store, root);
    } finally {
      store.db.close();
    }
  } finally {
    lock.close();
  }
}

if (import.meta.main) {
  try {
    if (!(await sonarMain(process.argv.slice(2)))) process.exitCode = 1;
  } catch {
    console.error('SonarQube job unavailable. Check project, target, lock and --resume or --report.');
    process.exitCode = 1;
  }
}
