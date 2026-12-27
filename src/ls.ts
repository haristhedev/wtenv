import { existsSync, realpathSync } from 'node:fs';
import { openRepo } from './git.js';
import { readRegistry } from './registry.js';
import { staleEntries } from './prune.js';

export function table(rows: string[][]): string {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows.map((r) => r.map((cell, i) => cell.padEnd(widths[i]!)).join('  ').trimEnd()).join('\n');
}

export async function ls(cwd: string): Promise<void> {
  const repo = await openRepo(cwd);
  const entries = (await readRegistry()).entries.filter((e) => e.repo === repo.id);
  const rows = [['WORKTREE', 'BRANCH', 'PORTS', 'DATABASE', 'REDIS', 'STATUS']];
  const stale = staleEntries(repo, entries);

  for (const worktree of repo.worktrees) {
    const path = existsSync(worktree.path) ? realpathSync(worktree.path) : worktree.path;
    const entry = entries.find((e) => e.path === path && !stale.includes(e));
    const status = path === repo.main ? 'main' : worktree.prunable ? 'missing' : (entry?.status ?? 'not set up');
    rows.push([
      path,
      worktree.branch ?? '(detached)',
      entry?.ports?.join('-') ?? '-',
      entry?.database ?? '-',
      entry?.redis ? String(entry.redis.db ?? entry.redis.prefix) : '-',
      status,
    ]);
  }
  for (const entry of stale) {
    rows.push([entry.path, entry.branch ?? '-', entry.ports?.join('-') ?? '-', entry.database ?? '-', '-', 'removed (run prune)']);
  }
  console.log(table(rows));
}
