import { spawnSync } from 'node:child_process';
import { statfsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { duration } from './cli.ts';
import { runGit } from './git.ts';
import { acquire, Ledger } from './ledger.ts';
import { repairRoute } from './tirion.ts';

function read(command: string, args: string[]) {
  const run = spawnSync(command, args, { encoding: 'utf8', timeout: 60_000, windowsHide: true });
  return run.status === 0 ? run.stdout.trim() : '';
}

export function powerCheck(text: string, source: string, requestedMs: number) {
  const values = [...text.matchAll(/Current\s+(AC|DC)\s+Power Setting Index:\s*0x([0-9a-f]{1,8})(?=\s|$)/gi)];
  const seconds = (kind: string) =>
    Number.parseInt(values.find((m) => m[1]?.toUpperCase() === kind)?.[2] ?? '', 16);
  const ac = seconds('AC');
  const battery = seconds('DC');
  const active = source === 'Online' ? ac : source === 'Offline' ? battery : Number.NaN;
  return { ac, battery, safe: active === 0 || active * 1000 > requestedMs };
}

export function preflight(store: Ledger, requestedMs: number, resume = false) {
  const blockers: string[] = [];
  const route = repairRoute();
  const warnings =
    route.provider === 'ollama'
      ? ['Model availability does not verify inference.']
      : ['Hosted Tirion authentication and quota are not tested by the version check.'];
  const node = process.versions.node;
  if (Number(node.split('.')[0]) < 24) blockers.push('Node 24 or later required');
  let git = '';
  try {
    git = runGit(store.root, ['--version']).trim();
  } catch {
    // A missing, unsafe or unlaunchable installation blocks the shift; never fall back to PATH.
  }
  if (!/^git version \d/.test(git)) blockers.push('Trusted Git unavailable or unsafe');
  const tirion = read('tirion', ['--version']);
  if (!tirion) blockers.push('Tirion CLI unavailable');
  const qwen = /^qwen3\.5:4b\s/m.test(read('ollama', ['list']));
  if (!qwen) blockers.push('Ollama or local qwen3.5:4b unavailable');
  const { bavail, bsize } = statfsSync(store.root);
  const freeMiB = Math.floor((bavail * bsize) / 2 ** 20);
  if (freeMiB < 512) blockers.push('Less than 512 MiB free');
  const healthy = store.db.prepare('PRAGMA quick_check').get()?.quick_check === 'ok';
  if (!healthy) blockers.push('SQLite integrity check failed');
  try {
    acquire(store.root).close();
    store.db.exec('BEGIN IMMEDIATE; ROLLBACK');
  } catch {
    blockers.push('Worker or ledger locked');
  }
  const running = store.latest()?.state === 'running';
  if (resume !== running)
    blockers.push(running ? 'Interrupted shift: resume it first' : 'No shift to resume');
  let power;
  if (process.platform === 'win32') {
    const source = read('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus',
    ]);
    const timeout = (alias: string) =>
      powerCheck(read('powercfg', ['/query', 'SCHEME_CURRENT', 'SUB_SLEEP', alias]), source, requestedMs);
    power = { source, sleepSeconds: timeout('STANDBYIDLE'), hibernateSeconds: timeout('HIBERNATEIDLE') };
    if (!power.sleepSeconds.safe || !power.hibernateSeconds.safe)
      blockers.push('Active sleep or hibernate timeout too short or unknown');
    if (source !== 'Online') blockers.push('AC power not confirmed');
  } else warnings.push('Verify host sleep policy manually; automatic power checks are Windows-only.');
  const result = {
    requestedMs,
    repair: route,
    node,
    git,
    tirion,
    qwen,
    freeMiB,
    healthy,
    power,
    warnings,
    blockers,
    ready: blockers.length === 0,
  };
  console.log(JSON.stringify(result));
  return result;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { duration: { type: 'string', default: '6h' } } });
  const store = new Ledger();
  try {
    if (!preflight(store, duration(values.duration)).ready) process.exitCode = 1;
  } finally {
    store.db.close();
  }
}
