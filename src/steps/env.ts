import { constants, existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { execa } from 'execa';
import { isIgnored, isTracked } from '../git.js';

const assignment = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.*)$/;

/** Returns the quote a value opens without closing, meaning it continues on the next line. */
function openQuote(value: string): string | undefined {
  const quote = value[0];
  if (quote !== '"' && quote !== "'" && quote !== '`') return undefined;
  return value.indexOf(quote, 1) === -1 ? quote : undefined;
}

function* assignments(lines: string[]) {
  let quote: string | undefined;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (quote) {
      if (line.includes(quote)) quote = undefined;
      continue;
    }
    const match = assignment.exec(line.replace(/\r$/, ''));
    if (!match) continue;
    quote = openQuote(match[4]!);
    yield { index, prefix: match[1]!, key: match[2]!, equals: match[3]!, raw: match[4]!, multiline: !!quote };
  }
}

function unquote(raw: string): { value: string; quote: string; rest: string } {
  const quoted = /^(["'`])(.*?)\1(.*)$/.exec(raw);
  if (quoted) return { quote: quoted[1]!, value: quoted[2]!, rest: quoted[3]! };
  const plain = /^(.*?)(\s+#.*)?$/.exec(raw)!;
  return { quote: '', value: plain[1]!.trimEnd(), rest: plain[2] ?? '' };
}

export function readValue(content: string, key: string): string | undefined {
  let value: string | undefined;
  for (const found of assignments(content.split('\n'))) {
    if (found.key === key && !found.multiline) value = unquote(found.raw).value;
  }
  return value;
}

/** Replaces the values of the named keys and leaves every other line as it was. */
export function rewrite(
  content: string,
  values: Record<string, (current: string) => string>,
): { content: string; found: Set<string> } {
  const lines = content.split('\n');
  const found = new Set<string>();
  for (const item of assignments(lines)) {
    const change = Object.hasOwn(values, item.key) ? values[item.key] : undefined;
    if (!change || item.multiline) continue;
    const { value, quote, rest } = unquote(item.raw);
    const cr = lines[item.index]!.endsWith('\r') ? '\r' : '';
    lines[item.index] = `${item.prefix}${item.key}${item.equals}${quote}${change(value)}${quote}${rest}${cr}`;
    found.add(item.key);
  }
  return { content: lines.join('\n'), found };
}

/** Files matched by .worktreeinclude that git also ignores. */
async function includedFiles(main: string): Promise<string[]> {
  if (!existsSync(join(main, '.worktreeinclude'))) return [];
  const { stdout } = await execa(
    'git',
    ['ls-files', '-z', '--others', '--ignored', '--exclude-from=.worktreeinclude'],
    { cwd: main },
  );
  const files: string[] = [];
  for (const file of stdout.split('\0').filter(Boolean)) {
    if (await isIgnored(main, file)) files.push(file);
  }
  return files;
}

/** Copies env files from the main worktree without overwriting any that exist. */
export async function copyEnvFiles(main: string, root: string, copy: string[]): Promise<string[]> {
  const present: string[] = [];
  for (const file of new Set([...copy, ...(await includedFiles(main))])) {
    const source = join(main, file);
    if (!existsSync(source) || (await isTracked(root, file))) continue;
    const target = join(root, file);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target, constants.COPYFILE_EXCL).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    present.push(file);
  }
  return present;
}

/**
 * Writes the worktree's own values into its env files. Keys that appear in no
 * file are appended to the first env file that git does not track.
 */
export async function writeValues(
  root: string,
  files: string[],
  values: Record<string, (current: string) => string>,
  warn: (message: string) => void,
): Promise<void> {
  const envFiles = files.filter((f) => basename(f).startsWith('.env'));
  const missing = new Set(Object.keys(values));
  for (const file of envFiles) {
    const path = join(root, file);
    const result = rewrite(readFileSync(path, 'utf8'), values);
    await writeFile(path, result.content);
    result.found.forEach((key) => missing.delete(key));
  }
  if (missing.size === 0) return;

  let target = envFiles[0];
  for (const candidate of ['.env', '.env.local']) {
    if (target) break;
    if (!(await isTracked(root, candidate))) target = candidate;
  }
  if (!target) throw new Error('.env and .env.local are both tracked by git, so there is nowhere safe to write.');

  const path = join(root, target);
  let content = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (content && !content.endsWith('\n')) content += '\n';
  for (const key of missing) content += `${key}=${values[key]!('')}\n`;
  await writeFile(path, content);
  if (!(await isIgnored(root, target))) warn(`${target} is not ignored by git. Add it to .gitignore.`);
}
