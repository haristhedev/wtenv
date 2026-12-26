import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execa } from 'execa';
import { slug } from '../names.js';

const FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];

export const composeFile = (root: string) => FILES.find((file) => existsSync(join(root, file)));

export const projectName = (repo: string, worktree: string) => `${slug(repo)}-${slug(worktree)}`;

/** Published ports written as numbers, which two worktrees would both try to bind. */
export function hardCodedPorts(content: string): string[] {
  const found: string[] = [];
  let inPorts = -1;
  for (const line of content.split('\n')) {
    const indent = line.search(/\S/);
    if (indent === -1) continue;
    if (/^\s*ports:\s*(#.*)?$/.test(line)) {
      inPorts = indent;
      continue;
    }
    if (inPorts >= 0 && (indent < inPorts || (indent === inPorts && !line.trim().startsWith('-')))) inPorts = -1;
    if (inPorts < 0) continue;
    const short = /^\s*-\s*["']?(?:[\d.]+:)?(\d+(?:-\d+)?):\d+/.exec(line);
    const long = /^\s*(?:-\s*)?published:\s*["']?(\d+)/.exec(line);
    const port = short?.[1] ?? long?.[1];
    if (port) found.push(port);
  }
  return found;
}

export function findHardCodedPorts(root: string): { file: string; ports: string[] } | undefined {
  const file = composeFile(root);
  if (!file) return undefined;
  const ports = hardCodedPorts(readFileSync(join(root, file), 'utf8'));
  return ports.length ? { file, ports } : undefined;
}

export async function composeDown(project: string, cwd: string): Promise<void> {
  await execa('docker', ['compose', '-p', project, 'down', '-v', '--remove-orphans'], { cwd });
}
