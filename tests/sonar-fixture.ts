import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { data } from '../src/fixture.ts';
import { runGit } from '../src/git.ts';
import { Ledger } from '../src/ledger.ts';
import type { Analysis, Issue } from '../src/sonar.ts';

import type { RepairRule } from '../src/sonar-target.ts';

export function fixture(rule: RepairRule = 'javascript:S1481') {
  mkdirSync(data, { recursive: true });
  const directory = mkdtempSync(join(data, 'test-sonar-'));
  const store = new Ledger(directory);
  const root = join(directory, 'target');
  mkdirSync(join(root, 'src'), { recursive: true });
  const path = 'src/total.js';
  if (rule === 'javascript:S1656') {
    copyFileSync('sonar-demo/' + path, join(root, path));
  } else {
    writeFileSync(
      join(root, path),
      `export function total(price, tax) {
  const unusedDiscount = 5;
  return price + tax;
}
`,
    );
  }
  runGit(root, ['init', '--template=', '-q', '-b', 'main']);
  runGit(root, ['add', '--', path]);
  runGit(root, [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'Test target',
  ]);
  const revision = runGit(root, ['rev-parse', 'HEAD']).trim();
  const issue: Issue = {
    id: 'fixture-only',
    rule,
    severity: rule === 'javascript:S1656' ? 'MAJOR' : 'MINOR',
    path,
    line: 2,
  };
  const analysis: Analysis = {
    project: 'offline-test',
    id: 'fixture-analysis',
    revision,
    gate: 'OK',
    issues: [issue],
  };
  return {
    directory,
    store,
    root,
    issue,
    analysis,
    cleanup() {
      store.db.close();
      rmSync(directory, { recursive: true });
    },
  };
}
