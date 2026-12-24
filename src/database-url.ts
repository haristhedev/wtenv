import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from './config.js';
import { readValue } from './steps/env.js';

/**
 * The URL the main worktree uses, so passwords stay in env files and out of the
 * config. Later files win, as .env.local does in most frameworks.
 */
export function mainUrl(main: string, copy: string[], key: string): string | undefined {
  let url: string | undefined;
  for (const file of copy) {
    const path = join(main, file);
    if (existsSync(path)) url = readValue(readFileSync(path, 'utf8'), key) || url;
  }
  return url;
}

export const postgresUrl = (main: string, config: Config) =>
  config.postgres && (mainUrl(main, config.copy, config.postgres.env) ?? config.postgres.url);
