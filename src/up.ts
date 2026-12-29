import { basename } from 'node:path';
import { loadConfig, type Config } from './config.js';
import { postgresUrl, mainUrl } from './database-url.js';
import { openRepo, type Repo } from './git.js';
import { log, warn } from './log.js';
import { slug, unique } from './names.js';
import { prune } from './prune.js';
import { updateRegistry, withLock, type Entry } from './registry.js';
import { composeFile, projectName } from './steps/compose.js';
import { copyEnvFiles, writeValues } from './steps/env.js';
import { install } from './steps/install.js';
import { allocatePorts, portValues } from './steps/ports.js';
import { createDatabase, databaseName, withDatabase } from './steps/postgres.js';
import { allocateRedis, withRedisDb } from './steps/redis.js';

/** Claims ports, names and a Redis database for this worktree, reusing any it already has. */
async function reserve(repo: Repo, config: Config, urls: { pg?: string; redis?: string }): Promise<{ entry: Entry; wasReady: boolean }> {
  const name = slug(basename(repo.root));
  const branch = repo.worktrees.find((w) => w.path === repo.root)?.branch;

  return updateRegistry(async (registry) => {
    let entry = registry.entries.find((e) => e.repo === repo.id && e.path === repo.root);
    const others = registry.entries.filter((e) => e !== entry);
    if (!entry) {
      entry = { repo: repo.id, path: repo.root, name, status: 'setting-up' };
    }
    const wasReady = entry.status === 'ready';
    entry.branch = branch;
    entry.status = 'setting-up';
    entry.ports ??= await allocatePorts(config.ports, others);

    if (urls.pg && !entry.database) {
      const base = databaseName(urls.pg);
      const taken = new Set(others.flatMap((e) => e.database ?? []));
      const copies = others.filter((e) => e.repo === repo.id && e.database).length;
      const max = config.postgres!.maxCopies;
      if (copies >= max) throw new Error(`Already at ${max} database copies. Remove a worktree and run "wtenv prune".`);
      entry.database = unique(`${base}_wt_${name}`, repo.root, taken, 63);
    }
    if (urls.redis) entry.redis ??= allocateRedis(urls.redis, name, others);
    if (config.compose && composeFile(repo.root)) {
      const taken = new Set(others.flatMap((e) => e.compose ?? []));
      entry.compose ??= unique(projectName(basename(repo.main), name), repo.root, taken, 63);
    }

    if (!registry.entries.includes(entry)) registry.entries.push(entry);
    return { entry: structuredClone(entry), wasReady };
  });
}

function setStatus(entry: Entry, status: Entry['status']): Promise<void> {
  return updateRegistry((registry) => {
    const found = registry.entries.find((e) => e.repo === entry.repo && e.path === entry.path);
    if (found) found.status = status;
  });
}

/** With ifNeeded, a worktree that is already set up keeps its installed dependencies. */
export async function up(cwd: string, { ifNeeded = false } = {}): Promise<void> {
  const repo = await openRepo(cwd);
  if (repo.isMain) {
    log('this is the main worktree, which keeps its own settings. Nothing to do.');
    return;
  }
  const config = loadConfig(repo.root, repo.main);
  await prune(repo).catch((error: Error) => warn(`cleanup failed: ${error.message.split('\n')[0]}`));

  const pgUrl = postgresUrl(repo.main, config);
  let redisUrl: string | undefined;
  if (config.redis) {
    redisUrl = mainUrl(repo.main, config.copy, config.redis.env) ?? 'redis://localhost:6379';
  }

  const { entry, wasReady } = await reserve(repo, config, { pg: pgUrl, redis: redisUrl });
  try {
    const files = await copyEnvFiles(repo.main, repo.root, config.copy);

    const values: Record<string, (current: string) => string> = {};
    for (const [key, value] of Object.entries(portValues(config.ports, entry.ports!))) {
      values[key] = () => value;
    }
    if (pgUrl && entry.database) {
      values[config.postgres!.env] = (current) => withDatabase(current || pgUrl, entry.database!);
    }
    if (redisUrl && entry.redis) {
      values[config.redis!.env] = (current) => withRedisDb(current || redisUrl, entry.redis!.db);
      if (entry.redis.prefix) values[config.redis!.prefixEnv] = () => entry.redis!.prefix!;
    }
    if (entry.compose) values.COMPOSE_PROJECT_NAME = () => entry.compose!;
    await writeValues(repo.root, files, values, warn);
    log(`ports ${entry.ports![0]}-${entry.ports![1]}`);

    if (pgUrl && entry.database) {
      const result = await withLock('database', () => createDatabase(pgUrl, entry.database!));
      log(`database ${entry.database} ${result}`);
    }

    const installed = ifNeeded && wasReady ? undefined : await install(repo.root, config.install);
    if (installed) log(`ran ${installed}`);

    await setStatus(entry, 'ready');
    log('worktree is ready');
  } catch (error) {
    await setStatus(entry, 'failed');
    throw error;
  }
}
