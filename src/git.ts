import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { execa } from 'execa';

export interface Worktree {
  path: string;
  branch?: string;
  locked: boolean;
  prunable: boolean;
}

export interface Repo {
  /** Root of the current worktree. */
  root: string;
  /** Root of the main worktree. */
  main: string;
  /** Shared git directory, which identifies the repository in the registry. */
  id: string;
  isMain: boolean;
  worktrees: Worktree[];
}

export async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execa('git', args, { cwd });
  return stdout;
}

export function parseWorktrees(porcelain: string): Worktree[] {
  return porcelain
    .split('\n\n')
    .map((block) => block.split('\n'))
    .filter((lines) => lines[0]?.startsWith('worktree '))
    .map((lines) => ({
      path: lines[0]!.slice('worktree '.length),
      branch: lines.find((l) => l.startsWith('branch '))?.slice('branch refs/heads/'.length),
      locked: lines.some((l) => l === 'locked' || l.startsWith('locked ')),
      prunable: lines.some((l) => l === 'prunable' || l.startsWith('prunable ')),
    }));
}

export async function openRepo(cwd: string): Promise<Repo> {
  const root = realpathSync(await git(cwd, ['rev-parse', '--show-toplevel']));
  const id = realpathSync(resolve(cwd, await git(cwd, ['rev-parse', '--git-common-dir'])));
  const worktrees = parseWorktrees(await git(cwd, ['worktree', 'list', '--porcelain']));
  const main = realpathSync(worktrees[0]!.path);
  return { root, main, id, isMain: root === main, worktrees };
}

export async function isTracked(cwd: string, file: string): Promise<boolean> {
  const result = await execa('git', ['ls-files', '--error-unmatch', '--', file], { cwd, reject: false });
  return result.exitCode === 0;
}

export async function isIgnored(cwd: string, file: string): Promise<boolean> {
  const result = await execa('git', ['check-ignore', '-q', '--', file], { cwd, reject: false });
  return result.exitCode === 0;
}
