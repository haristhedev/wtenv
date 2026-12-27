import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';
import { withoutCredentials } from '../src/init.js';

describe('config', () => {
  it('fills in defaults', () => {
    const config = parseConfig({});
    expect(config.ports).toEqual({ count: 10, range: [4000, 4999], env: ['PORT'] });
    expect(config.install).toBe('auto');
    expect(config.compose).toBe(false);
  });

  it('rejects unknown keys and paths outside the repository', () => {
    expect(() => parseConfig({ prots: {} })).toThrow(/Invalid/);
    expect(() => parseConfig({ copy: ['../secrets'] })).toThrow(/inside the repository/);
    expect(() => parseConfig({ copy: ['/etc/passwd'] })).toThrow(/inside the repository/);
  });

  it('rejects more port variables than a block holds', () => {
    expect(() => parseConfig({ ports: { count: 1, env: ['A', 'B'] } })).toThrow(/more variables/);
  });

  it('keeps credentials out of a generated config', () => {
    expect(withoutCredentials('postgres://me:secret@localhost:5432/app?sslmode=disable')).toBe(
      'postgres://localhost:5432/app',
    );
  });
});
