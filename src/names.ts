import { createHash } from 'node:crypto';

const shortHash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 6);

export function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'worktree';
}

/** Shortens a name to fit a limit while keeping it unique. */
export function fit(name: string, max: number): string {
  return name.length <= max ? name : `${name.slice(0, max - 7)}_${shortHash(name)}`;
}

export function unique(name: string, key: string, taken: Set<string>, max: number): string {
  const first = fit(name, max);
  return taken.has(first) ? `${first.slice(0, max - 7)}_${shortHash(key)}` : first;
}
