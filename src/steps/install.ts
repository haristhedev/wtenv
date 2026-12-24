import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execa } from 'execa';
import type { Config } from '../config.js';

/** The install command for the lockfile in this directory, if there is one. */
export function installCommand(root: string): [string, string[]] | undefined {
  const has = (file: string) => existsSync(join(root, file));
  if (has('pnpm-lock.yaml')) return ['pnpm', ['install', '--frozen-lockfile', '--prefer-offline']];
  if (has('yarn.lock')) {
    // Yarn 2 and later mark their lockfiles with __metadata.
    const berry = readFileSync(join(root, 'yarn.lock'), 'utf8').includes('__metadata:');
    return ['yarn', ['install', berry ? '--immutable' : '--frozen-lockfile']];
  }
  if (has('package-lock.json')) return ['npm', ['ci', '--prefer-offline']];
  return undefined;
}

export async function install(root: string, setting: Config['install']): Promise<string | undefined> {
  if (setting === false) return undefined;
  const options = { cwd: root, stdio: 'inherit' } as const;
  if (setting !== 'auto') {
    await execa(setting, { ...options, shell: true });
    return setting;
  }
  const command = installCommand(root);
  if (!command) return undefined;
  await execa(command[0], command[1], options);
  return `${command[0]} ${command[1].join(' ')}`;
}
