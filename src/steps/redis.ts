import type { Entry } from '../registry.js';

const DATABASES = 16;

export function redisServer(url: string): string {
  const { hostname, port } = new URL(url);
  return `${hostname}:${port || '6379'}`;
}

const redisDb = (url: string) => Number(new URL(url).pathname.slice(1) || '0');

/**
 * A database number no other worktree on this server holds, skipping the one the
 * main worktree uses. When all are taken, a key prefix on the main database.
 */
export function allocateRedis(url: string, name: string, entries: Entry[]): NonNullable<Entry['redis']> {
  const server = redisServer(url);
  const taken = new Set([redisDb(url)]);
  for (const entry of entries) {
    if (entry.redis?.server === server && entry.redis.db !== undefined) taken.add(entry.redis.db);
  }
  for (let db = 0; db < DATABASES; db++) {
    if (!taken.has(db)) return { server, db };
  }
  return { server, prefix: `wt_${name}:` };
}

export function withRedisDb(url: string, db: number | undefined): string {
  if (db === undefined) return url;
  const next = new URL(url);
  next.pathname = `/${db}`;
  return next.toString();
}
