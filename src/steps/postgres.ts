import { execa } from 'execa';
import pg from 'pg';
import { fit } from '../names.js';

const MAX_NAME = 63;

export const databaseName = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1));

export function withDatabase(url: string, database: string): string {
  const next = new URL(url);
  next.pathname = `/${encodeURIComponent(database)}`;
  return next.toString();
}

export const templateName = (base: string) => fit(`${base}_wtenv_tpl`, MAX_NAME);

const quote = (name: string) => pg.escapeIdentifier(name);

async function withAdmin<T>(url: string, task: (client: pg.Client) => Promise<T>): Promise<T> {
  // Connect to the maintenance database so no connection is held on the ones being copied.
  const client = new pg.Client({ connectionString: withDatabase(url, 'postgres') });
  try {
    await client.connect();
  } catch (error) {
    const { host } = new URL(url);
    throw new Error(`Cannot connect to Postgres at ${host}: ${(error as Error).message}`);
  }
  try {
    return await task(client);
  } finally {
    await client.end();
  }
}

async function exists(client: pg.Client, name: string): Promise<boolean> {
  const result = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  return result.rowCount === 1;
}

async function drop(client: pg.Client, name: string): Promise<void> {
  await client.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`);
}

/**
 * pg_dump 17 and later set transaction_timeout, which older servers reject.
 * Only the first match is removed: it is in the preamble, before any data.
 */
export const portableDump = (sql: string) => sql.replace(/^SET transaction_timeout = 0;\n/m, '');

async function copyByDump(url: string, source: string, target: string): Promise<void> {
  const { stdout } = await execa('pg_dump', ['--no-owner', withDatabase(url, source)], {
    encoding: 'utf8',
    maxBuffer: Infinity,
    stripFinalNewline: false,
  });
  await execa('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '--dbname', withDatabase(url, target)], {
    input: portableDump(stdout),
  });
}

/**
 * Rebuilds the template from the dev database. Connections to the dev database
 * are never terminated: if it is in use, the copy goes through pg_dump instead.
 */
export function snapshot(url: string): Promise<string> {
  const source = databaseName(url);
  const template = templateName(source);
  const next = fit(`${template}_next`, MAX_NAME);
  return withAdmin(url, async (client) => {
    if (!(await exists(client, source))) throw new Error(`Database "${source}" does not exist.`);
    await drop(client, next);
    try {
      await client.query(`CREATE DATABASE ${quote(next)} TEMPLATE ${quote(source)}`);
    } catch (error) {
      if ((error as { code?: string }).code !== '55006') throw error;
      await client.query(`CREATE DATABASE ${quote(next)} TEMPLATE template0`);
      try {
        await copyByDump(url, source, next);
      } catch (dumpError) {
        await drop(client, next);
        throw new Error(
          `"${source}" is in use and copying it with pg_dump failed. Stop whatever is connected to it and retry.\n${(dumpError as Error).message.split('\n')[0]}`,
        );
      }
    }
    await drop(client, template);
    await client.query(`ALTER DATABASE ${quote(next)} RENAME TO ${quote(template)}`);
    await client.query(`ALTER DATABASE ${quote(template)} WITH ALLOW_CONNECTIONS false`);
    return template;
  });
}

/** Creates the worktree's database from the template. An existing one is kept. */
export async function createDatabase(url: string, name: string): Promise<'created' | 'kept'> {
  const template = templateName(databaseName(url));
  if (!(await withAdmin(url, (client) => exists(client, template)))) await snapshot(url);
  return withAdmin(url, async (client) => {
    if (await exists(client, name)) return 'kept';
    await client.query(`CREATE DATABASE ${quote(name)} TEMPLATE ${quote(template)}`);
    return 'created';
  });
}

export async function dropDatabase(url: string, name: string): Promise<void> {
  const base = databaseName(url);
  // Guard against a damaged registry: only ever drop a worktree copy.
  if (name === base || !name.includes('_wt_')) throw new Error(`Refusing to drop "${name}".`);
  await withAdmin(url, (client) => drop(client, name));
}
