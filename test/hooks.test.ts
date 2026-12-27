import { describe, expect, it } from 'vitest';
import { parseWorktrees } from '../src/git.js';
import { addBlock, hookBlock } from '../src/hooks/install.js';
import { hardCodedPorts } from '../src/steps/compose.js';

describe('hook', () => {
  const block = hookBlock('/usr/bin/node', "/opt/it's/cli.js");

  it('goes before the rest of an existing hook and is replaced, not repeated', () => {
    const once = addBlock('#!/bin/sh\necho mine\nexit 0\n', block);
    expect(once.indexOf('wtenv up')).toBeLessThan(once.indexOf('exit 0'));
    expect(addBlock(once, block)).toBe(once);
  });

  it('leaves a hook in another language alone', () => {
    expect(() => addBlock('#!/usr/bin/env python3\n', block)).toThrow(/by hand/);
  });
});

describe('git and compose output', () => {
  it('reads the porcelain worktree list', () => {
    const list = 'worktree /a\nHEAD 1\nbranch refs/heads/main\n\nworktree /b\nHEAD 2\ndetached\nlocked usb\n';
    expect(parseWorktrees(list)).toEqual([
      { path: '/a', branch: 'main', locked: false, prunable: false },
      { path: '/b', branch: undefined, locked: true, prunable: false },
    ]);
  });

  it('finds published ports written as numbers', () => {
    const file = `services:
  db:
    ports:
      - "5432:5432"
      - "\${WT_REDIS_PORT:-6379}:6379"
    volumes:
      - data:/var/lib
  web:
    ports:
    - target: 80
      published: 8080
    environment:
      - "1:1"
`;
    expect(hardCodedPorts(file)).toEqual(['5432', '8080']);
  });
});
