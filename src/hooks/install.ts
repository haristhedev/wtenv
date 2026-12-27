import { existsSync, readFileSync } from 'node:fs';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { git } from '../git.js';

const START = '# >>> wtenv >>>';
const END = '# <<< wtenv <<<';

const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * Runs only for a new worktree, where git passes an all-zero old HEAD. A failed
 * setup is reported without failing the command that created the worktree.
 */
export function hookBlock(node: string, cli: string): string {
  return `${START}
case "$1" in
  *[!0]*) ;;
  *)
    if [ "$3" = "1" ]; then
      (
        unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
        if command -v wtenv >/dev/null 2>&1; then
          wtenv up
        else
          ${shellQuote(node)} ${shellQuote(cli)} up
        fi
      ) || echo "wtenv: setup failed. Fix the problem above, then run: wtenv up" >&2
    fi
    ;;
esac
${END}
`;
}

export function addBlock(existing: string | undefined, block: string): string {
  if (existing === undefined) return `#!/bin/sh\n${block}`;
  const start = existing.indexOf(START);
  const end = existing.indexOf(`${END}\n`);
  if (start >= 0 && end > start) {
    return existing.slice(0, start) + block + existing.slice(end + END.length + 1);
  }
  const [first = '', ...rest] = existing.split('\n');
  if (!/^#!.*\b(sh|bash|zsh|dash)\b/.test(first)) {
    throw new Error('The existing post-checkout hook is not a shell script. Add "wtenv up" to it by hand.');
  }
  // Placed first so an early "exit" further down cannot skip it.
  return `${first}\n${block}${rest.join('\n')}`;
}

export async function installHook(root: string, node: string, cli: string): Promise<string> {
  const dir = resolve(root, await git(root, ['rev-parse', '--git-path', 'hooks']));
  const file = join(dir, 'post-checkout');
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  await mkdir(dir, { recursive: true });
  await writeFile(file, addBlock(existing, hookBlock(node, cli)));
  await chmod(file, 0o755);
  return file;
}
