import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { CONFIG_FILE, loadConfig } from './config.js';
import { mainUrl } from './database-url.js';
import { git, openRepo } from './git.js';
import { installHook } from './hooks/install.js';
import { log, warn } from './log.js';
import { composeFile, findHardCodedPorts } from './steps/compose.js';

/** The config is committed, so it must never carry a username or password. */
export function withoutCredentials(url: string): string {
  const next = new URL(url);
  next.username = '';
  next.password = '';
  next.search = '';
  return next.toString();
}

export async function init(cwd: string, cli: string): Promise<void> {
  const repo = await openRepo(cwd);
  const path = join(repo.root, CONFIG_FILE);
  const copy = ['.env', '.env.local'];

  if (existsSync(path)) {
    loadConfig(repo.root);
    log(`${CONFIG_FILE} already exists`);
  } else {
    const database = mainUrl(repo.main, copy, 'DATABASE_URL');
    const usesPostgres = database && /^postgres(ql)?:/.test(database);
    const config = {
      copy,
      ports: {
        count: 10,
        range: [4000, 4999],
        env: composeFile(repo.root) ? ['PORT', 'API_PORT', 'WT_PG_PORT'] : ['PORT'],
      },
      ...(usesPostgres && { postgres: { url: withoutCredentials(database), env: 'DATABASE_URL' } }),
      ...(mainUrl(repo.main, copy, 'REDIS_URL') && { redis: { env: 'REDIS_URL' } }),
      compose: !!composeFile(repo.root),
      install: 'auto',
    };
    await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);
    log(`wrote ${CONFIG_FILE}. Commit it so every worktree has it.`);
  }

  const hook = await installHook(repo.root, process.execPath, cli);
  log(`installed ${relative(repo.root, hook)}`);

  const hooksPath = await git(repo.root, ['config', '--get', 'core.hooksPath']).catch(() => '');
  if (hooksPath && !hooksPath.startsWith('/')) {
    warn(`core.hooksPath is "${hooksPath}", which git resolves inside each worktree. Commit the hook there, or run "wtenv up" by hand.`);
  }

  const hardCoded = findHardCodedPorts(repo.root);
  if (hardCoded) {
    warn(`${hardCoded.file} publishes fixed ports (${hardCoded.ports.join(', ')}). Use a variable such as \${WT_PG_PORT:-5432} so worktrees do not clash.`);
  }
}
