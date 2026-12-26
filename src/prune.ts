import { existsSync, realpathSync } from 'node:fs';
import { loadConfig } from './config.js';
import { postgresUrl } from './database-url.js';
import type { Repo } from './git.js';
import { log, warn } from './log.js';
import { readRegistry, updateRegistry, withLock, type Entry } from './registry.js';
import { composeDown } from './steps/compose.js';
import { dropDatabase } from './steps/postgres.js';

/** Entries of this repository whose worktree git no longer has. */
export function staleEntries(repo: Repo, entries: Entry[]): Entry[] {
  const live = new Set(
    repo.worktrees
      // A locked worktree may live on a drive that is not mounted right now.
      .filter((w) => w.locked || (!w.prunable && existsSync(w.path)))
      .map((w) => (existsSync(w.path) ? realpathSync(w.path) : w.path)),
  );
  return entries.filter((e) => e.repo === repo.id && !live.has(e.path));
}

async function release(repo: Repo, entry: Entry): Promise<void> {
  if (entry.compose) await composeDown(entry.compose, repo.main);
  if (entry.database) {
    const url = postgresUrl(repo.main, loadConfig(repo.main, repo.root));
    if (!url) throw new Error('the config no longer has a "postgres" section');
    await dropDatabase(url, entry.database);
  }
}

/** Frees what stale worktrees held. An entry that cannot be cleaned up is kept for next time. */
export async function prune(repo: Repo): Promise<number> {
  return withLock('prune', async () => {
    let removed = 0;
    for (const entry of staleEntries(repo, (await readRegistry()).entries)) {
      try {
        await release(repo, entry);
      } catch (error) {
        warn(`could not clean up ${entry.name}: ${(error as Error).message.split('\n')[0]}`);
        continue;
      }
      await updateRegistry((registry) => {
        registry.entries = registry.entries.filter((e) => e.repo !== entry.repo || e.path !== entry.path);
      });
      log(`removed ${entry.name}`);
      removed++;
    }
    return removed;
  });
}
