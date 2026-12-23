import { createServer } from 'node:net';
import type { Config } from '../config.js';
import type { Entry } from '../registry.js';

function canBind(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) => {
      // A host without IPv6 cannot test "::", which says nothing about the port.
      resolve(error.code === 'EAFNOSUPPORT' || error.code === 'EADDRNOTAVAIL');
    });
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

export async function isFree(port: number): Promise<boolean> {
  for (const host of ['0.0.0.0', '127.0.0.1', '::']) {
    if (!(await canBind(port, host))) return false;
  }
  return true;
}

/** First block that no worktree holds and in which every port can be bound. */
export async function allocatePorts(
  ports: Config['ports'],
  entries: Entry[],
  free: (port: number) => Promise<boolean> = isFree,
): Promise<[number, number]> {
  const [low, high] = ports.range;
  for (let start = low; start + ports.count - 1 <= high; start += ports.count) {
    const end = start + ports.count - 1;
    if (entries.some((e) => e.ports && start <= e.ports[1] && end >= e.ports[0])) continue;
    let usable = true;
    for (let port = start; usable && port <= end; port++) usable = await free(port);
    if (usable) return [start, end];
  }
  throw new Error(`No free block of ${ports.count} ports between ${low} and ${high}. Try "wtenv prune".`);
}

export function portValues(ports: Config['ports'], block: [number, number]): Record<string, string> {
  return Object.fromEntries(ports.env.map((key, index) => [key, String(block[0] + index)]));
}
