import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { loadConfig } from './config.js';
import { postgresUrl } from './database-url.js';
import { openRepo } from './git.js';
import { init } from './init.js';
import { log } from './log.js';
import { ls } from './ls.js';
import { prune } from './prune.js';
import { withLock } from './registry.js';
import { snapshot } from './steps/postgres.js';
import { up } from './up.js';

const self = realpathSync(fileURLToPath(import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const program = new Command()
  .name('wtenv')
  .description('Make every new git worktree ready to run.')
  .version(version);

program
  .command('init')
  .description('write the config file and install the git hook')
  .action(() => init(process.cwd(), self));

program
  .command('up')
  .description('set up the current worktree')
  .option('--if-needed', 'skip the dependency install when the worktree is already set up')
  .action((options: { ifNeeded?: boolean }) => up(process.cwd(), options));

program
  .command('ls')
  .description('list worktrees with their ports, database and status')
  .action(() => ls(process.cwd()));

program
  .command('prune')
  .description('remove databases, containers and ports of deleted worktrees')
  .action(async () => {
    const removed = await prune(await openRepo(process.cwd()));
    if (!removed) log('nothing to remove');
  });

program
  .command('snapshot')
  .description('refresh the template database from the main dev database')
  .action(async () => {
    const repo = await openRepo(process.cwd());
    const url = postgresUrl(repo.main, loadConfig(repo.root, repo.main));
    if (!url) throw new Error('The config has no "postgres" section.');
    const template = await withLock('database', () => snapshot(url));
    log(`refreshed ${template}`);
  });

try {
  await program.parseAsync();
} catch (error) {
  console.error(`wtenv: ${(error as Error).message}`);
  process.exitCode = 1;
}
