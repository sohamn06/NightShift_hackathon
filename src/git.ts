import { spawnSync } from 'node:child_process';
import { accessSync, constants, lstatSync, realpathSync } from 'node:fs';
import { dirname } from 'node:path';

// Trust only the machine installation, never PATH, a tool override or a repository-local shim.
const windows = process.platform === 'win32';
const executable = windows ? 'C:\\Program Files\\Git\\cmd\\git.exe' : '/usr/bin/git';

export function trustedGit() {
  const file = lstatSync(executable);
  if (!file.isFile() || realpathSync.native(executable) !== executable) {
    throw new Error('Git must be a regular file at its trusted installation path');
  }
  if (!windows) {
    for (const entry of [file, lstatSync('/usr/bin'), lstatSync('/usr')]) {
      if (entry.uid !== 0 || (entry.mode & 0o022) !== 0) {
        throw new Error('Insecure Git installation permissions');
      }
    }
    accessSync(executable, constants.X_OK);
  }
  return executable;
}

// Do not pass inherited Git repository pointers, config injection, helper paths or credentials.
export function runGit(cwd: string, args: string[], expectedStatus = 0) {
  const git = trustedGit();
  const nullFile = windows ? 'NUL' : '/dev/null';
  const run = spawnSync(git, ['-c', `core.hooksPath=${nullFile}`, '-c', 'core.fsmonitor=false', ...args], {
    cwd,
    env: {
      PATH: dirname(git),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: nullFile,
      GIT_ATTR_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
    },
    shell: false,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 15_000,
  });
  if (run.error) throw run.error;
  if (run.status !== expectedStatus) throw new Error(`Unexpected Git exit status: ${run.status}`);
  return run.stdout;
}
