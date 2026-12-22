import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, normalize, sep } from 'node:path';
import { z } from 'zod';

export const CONFIG_FILE = 'wtenv.config.json';

const insideRepo = z.string().min(1).refine(
  (p) => !isAbsolute(p) && normalize(p) !== '..' && !normalize(p).startsWith(`..${sep}`),
  'must be a relative path inside the repository',
);
const envKey = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'must be an environment variable name');

const schema = z
  .object({
    copy: z.array(insideRepo).default(['.env', '.env.local']),
    ports: z
      .object({
        count: z.number().int().min(1).max(100).default(10),
        range: z.tuple([z.number().int().min(1024), z.number().int().max(65535)]).default([4000, 4999]),
        env: z.array(envKey).default(['PORT']),
      })
      .strict()
      .default({ count: 10, range: [4000, 4999], env: ['PORT'] }),
    postgres: z
      .object({
        url: z.string().url(),
        env: envKey.default('DATABASE_URL'),
        maxCopies: z.number().int().min(1).default(20),
      })
      .strict()
      .optional(),
    redis: z
      .object({ env: envKey.default('REDIS_URL'), prefixEnv: envKey.default('REDIS_KEY_PREFIX') })
      .strict()
      .optional(),
    compose: z.boolean().default(false),
    install: z.union([z.literal('auto'), z.literal(false), z.string().min(1)]).default('auto'),
  })
  .strict()
  .superRefine((c, ctx) => {
    const [low, high] = c.ports.range;
    if (high - low + 1 < c.ports.count) {
      ctx.addIssue({ code: 'custom', path: ['ports', 'range'], message: 'range is smaller than one block' });
    }
    if (c.ports.env.length > c.ports.count) {
      ctx.addIssue({ code: 'custom', path: ['ports', 'env'], message: 'more variables than ports in a block' });
    }
  });

export type Config = z.infer<typeof schema>;

export function parseConfig(value: unknown): Config {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`);
  throw new Error(`Invalid ${CONFIG_FILE}:\n${problems.join('\n')}`);
}

/** Reads the config from the first directory that has one. */
export function loadConfig(...dirs: string[]): Config {
  for (const dir of dirs) {
    const file = join(dir, CONFIG_FILE);
    if (!existsSync(file)) continue;
    let value: unknown;
    try {
      value = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`${file} is not valid JSON: ${(error as Error).message}`);
    }
    return parseConfig(value);
  }
  throw new Error(`No ${CONFIG_FILE} found. Run "wtenv init" first.`);
}
