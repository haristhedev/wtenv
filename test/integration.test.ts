import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { execa } from 'execa';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const adminUrl = process.env.WTENV_TEST_POSTGRES;
const cli = resolve('dist/cli.js');
const dbName = `wtenv_it_${process.pid}`;

/** Needs a Postgres server whose user may create databases. */
describe.skipIf(!adminUrl)('worktrees against a real Postgres', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'wtenv-it-')));
  const main = join(dir, 'myapp');
  const bin = join(dir, 'bin');
  const dockerLog = join(dir, 'docker.log');
  const env = {
    WTENV_HOME: join(dir, 'home'),
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };

  const url = (database: string) => {
    const next = new URL(adminUrl!);
    next.pathname = `/${database}`;
    return next.toString();
  };
  const query = async (database: string, sql: string) => {
    const client = new pg.Client({ connectionString: url(database) });
    await client.connect();
    try {
      return (await client.query(sql)).rows;
    } finally {
      await client.end();
    }
  };
  const databases = async () =>
    (await query('postgres', `SELECT datname FROM pg_database WHERE datname LIKE '${dbName}%' ORDER BY 1`)).map(
      (r) => r.datname as string,
    );
  const run = (cwd: string, file: string, args: string[]) => execa(file, args, { cwd, env, all: true });
  const read = (file: string) => readFileSync(file, 'utf8');

  beforeAll(async () => {
    await query('postgres', `CREATE DATABASE ${dbName}`);
    await query(dbName, 'CREATE TABLE users (name text); INSERT INTO users VALUES (\'ada\')');

    // Stands in for Docker and records how it was called.
    mkdirSync(bin);
    writeFileSync(join(bin, 'docker'), `#!/bin/sh\necho "$@" >> '${dockerLog}'\n`);
    chmodSync(join(bin, 'docker'), 0o755);

    mkdirSync(main);
    await run(main, 'git', ['init', '-b', 'main']);
    writeFileSync(join(main, '.gitignore'), '.env\n.env.local\nlocal.json\n');
    writeFileSync(join(main, '.worktreeinclude'), 'local.json\n');
    writeFileSync(join(main, 'local.json'), '{}');
    writeFileSync(join(main, 'compose.yaml'), 'services:\n  db:\n    ports:\n      - "5432:5432"\n');
    writeFileSync(
      join(main, '.env'),
      `DATABASE_URL=${url(dbName)}\nREDIS_URL=redis://localhost:6379\nPORT=3000\nSECRET=keep-me\n`,
    );
    const init = await run(main, process.execPath, [cli, 'init']);
    expect(init.all).toContain('publishes fixed ports (5432)');
    await run(main, 'git', ['add', '.']);
    await run(main, 'git', ['commit', '-m', 'first']);
  });

  afterAll(async () => {
    for (const name of await databases()) {
      await query('postgres', `ALTER DATABASE ${name} WITH ALLOW_CONNECTIONS true`);
      await query('postgres', `DROP DATABASE ${name} WITH (FORCE)`);
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes a config without credentials', () => {
    const config = read(join(main, 'wtenv.config.json'));
    expect(config).not.toContain('@');
    expect(JSON.parse(config).ports.env).toEqual(['PORT', 'API_PORT', 'WT_PG_PORT']);
  });

  it('sets up a worktree from the git hook', async () => {
    const tree = join(dir, 'feature-auth');
    const added = await run(main, 'git', ['worktree', 'add', '-b', 'feature-auth', tree]);
    expect(added.all).toContain('worktree is ready');

    const env = read(join(tree, '.env'));
    expect(env).toContain(`/${dbName}_wt_feature_auth`);
    expect(env).toMatch(/^PORT=4\d\d0$/m);
    expect(env).toMatch(/^WT_PG_PORT=4\d\d2$/m);
    expect(env).toMatch(/^REDIS_URL=redis:\/\/localhost:6379\/1$/m);
    expect(env).toMatch(/^COMPOSE_PROJECT_NAME=myapp-feature_auth$/m);
    expect(env).toContain('SECRET=keep-me');
    expect(added.all).not.toContain('keep-me');
    expect(existsSync(join(tree, 'local.json'))).toBe(true);
    expect(await query(`${dbName}_wt_feature_auth`, 'SELECT name FROM users')).toEqual([{ name: 'ada' }]);
  });

  it('gives a second worktree its own values and keeps them on rerun', async () => {
    const tree = join(dir, 'fix-bug');
    await run(main, 'git', ['worktree', 'add', '-b', 'fix-bug', tree]);
    const first = read(join(tree, '.env'));
    expect(first).toMatch(/localhost:6379\/2$/m);
    expect(first.match(/^PORT=.*$/m)![0]).not.toBe(read(join(dir, 'feature-auth', '.env')).match(/^PORT=.*$/m)![0]);

    await query(`${dbName}_wt_fix_bug`, "INSERT INTO users VALUES ('grace')");
    await run(tree, process.execPath, [cli, 'up']);
    expect(read(join(tree, '.env'))).toBe(first);
    expect(await query(`${dbName}_wt_fix_bug`, 'SELECT count(*)::int AS n FROM users')).toEqual([{ n: 2 }]);
  });

  it('skips only the install when asked and already set up', async () => {
    const tree = join(dir, 'fix-bug');
    const config = join(tree, 'wtenv.config.json');
    const original = read(config);
    writeFileSync(config, JSON.stringify({ ...JSON.parse(original), install: 'echo installing' }));
    try {
      const skipped = await run(tree, process.execPath, [cli, 'up', '--if-needed']);
      expect(skipped.all).not.toContain('installing');
      const full = await run(tree, process.execPath, [cli, 'up']);
      expect(full.all).toContain('installing');
    } finally {
      writeFileSync(config, original);
    }
  });

  it('refreshes the template while the dev database is in use', async () => {
    const client = new pg.Client({ connectionString: url(dbName) });
    await client.connect();
    try {
      await client.query("INSERT INTO users VALUES ('linus')");
      await run(main, process.execPath, [cli, 'snapshot']);
      await client.query('SELECT 1');
    } finally {
      await client.end();
    }
    const tree = join(dir, 'after-snapshot');
    await run(main, 'git', ['worktree', 'add', '-b', 'after-snapshot', tree]);
    expect(await query(`${dbName}_wt_after_snapshot`, 'SELECT count(*)::int AS n FROM users')).toEqual([{ n: 2 }]);
  });

  it('leaves a branch switch alone', async () => {
    const switched = await run(join(dir, 'fix-bug'), 'git', ['switch', '-c', 'other']);
    expect(switched.all).not.toContain('wtenv:');
  });

  it('lists and prunes', async () => {
    const listed = await run(main, process.execPath, [cli, 'ls']);
    expect(listed.all).toMatch(/feature-auth\s+feature-auth\s+4\d+-4\d+\s+\S+_wt_feature_auth\s+1\s+ready/);

    await run(main, 'git', ['worktree', 'remove', '--force', join(dir, 'feature-auth')]);
    const pruned = await run(main, process.execPath, [cli, 'prune']);
    expect(pruned.all).toContain('removed feature_auth');
    expect(await databases()).not.toContain(`${dbName}_wt_feature_auth`);
    expect(await databases()).toContain(dbName);
    expect(read(dockerLog)).toContain('compose -p myapp-feature_auth down -v');
  });
});
