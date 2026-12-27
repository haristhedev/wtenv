import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { fit, slug, unique } from '../src/names.js';
import type { Entry } from '../src/registry.js';
import { allocatePorts, isFree, portValues } from '../src/steps/ports.js';
import { allocateRedis, withRedisDb } from '../src/steps/redis.js';

const ports = { count: 10, range: [4000, 4029] as [number, number], env: ['PORT', 'API_PORT'] };
const entry = (extra: Partial<Entry>): Entry => ({ repo: 'r', path: '/p', name: 'n', status: 'ready', ...extra });

describe('ports', () => {
  it('skips blocks that are taken or have a port in use', async () => {
    const block = await allocatePorts(ports, [entry({ ports: [4000, 4009] })], async (p) => p !== 4015);
    expect(block).toEqual([4020, 4029]);
    expect(portValues(ports, block)).toEqual({ PORT: '4020', API_PORT: '4021' });
  });

  it('says so when the range is full', async () => {
    await expect(allocatePorts(ports, [], async () => false)).rejects.toThrow(/No free block/);
  });

  it('sees a port that something is listening on', async () => {
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as { port: number };
    expect(await isFree(port)).toBe(false);
    server.close();
  });
});

describe('redis', () => {
  const url = 'redis://localhost:6379';

  it('skips the database of the main worktree and of other worktrees', () => {
    const taken = [entry({ redis: { server: 'localhost:6379', db: 1 } })];
    expect(allocateRedis(url, 'x', taken)).toEqual({ server: 'localhost:6379', db: 2 });
    expect(withRedisDb(url, 2)).toBe('redis://localhost:6379/2');
  });

  it('falls back to a key prefix when all databases are taken', () => {
    const taken = Array.from({ length: 15 }, (_, i) => entry({ redis: { server: 'localhost:6379', db: i + 1 } }));
    expect(allocateRedis(url, 'x', taken)).toEqual({ server: 'localhost:6379', prefix: 'wt_x:' });
  });
});

describe('names', () => {
  it('makes safe names that stay unique within a limit', () => {
    expect(slug('Feature/Auth-v2')).toBe('feature_auth_v2');
    expect(fit('a'.repeat(100), 63)).toHaveLength(63);
    expect(unique('app_wt_x', '/other', new Set(['app_wt_x']), 63)).toMatch(/^app_wt_x_[0-9a-f]{6}$/);
  });
});
