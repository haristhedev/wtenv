import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import lockfile from 'proper-lockfile';

export interface Entry {
  repo: string;
  path: string;
  name: string;
  branch?: string;
  status: 'setting-up' | 'ready' | 'failed';
  ports?: [number, number];
  /** Database created for this worktree. Connection details are never stored. */
  database?: string;
  redis?: { server: string; db?: number; prefix?: string };
  compose?: string;
}

export interface Registry {
  version: 1;
  entries: Entry[];
}

export const home = () => process.env.WTENV_HOME ?? join(homedir(), '.wtenv');
const file = () => join(home(), 'registry.json');

export async function readRegistry(): Promise<Registry> {
  try {
    return JSON.parse(await readFile(file(), 'utf8')) as Registry;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, entries: [] };
    throw new Error(`Cannot read ${file()}: ${(error as Error).message}`);
  }
}

/** Runs a task while holding a named lock shared by every wtenv process. */
export async function withLock<T>(name: string, task: () => Promise<T>): Promise<T> {
  await mkdir(home(), { recursive: true });
  const release = await lockfile.lock(join(home(), name), {
    realpath: false,
    stale: 30_000,
    retries: { retries: 600, factor: 1.1, minTimeout: 50, maxTimeout: 1000 },
  });
  try {
    return await task();
  } finally {
    await release();
  }
}

/** Reads, changes and saves the registry under its lock. */
export function updateRegistry<T>(change: (registry: Registry) => T | Promise<T>): Promise<T> {
  return withLock('registry', async () => {
    const registry = await readRegistry();
    const result = await change(registry);
    const temp = `${file()}.${process.pid}.tmp`;
    await writeFile(temp, `${JSON.stringify(registry, null, 2)}\n`);
    await rename(temp, file());
    return result;
  });
}
