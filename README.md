# wtenv

Make every new git worktree ready to run in seconds: env files copied, its own
ports, its own Postgres database, its own Redis database, its own Docker Compose
project and its dependencies installed.

Two worktrees, two databases, no clashes:

```text
$ git worktree add ../feature-auth -b feature-auth
wtenv: ports 4000-4009
wtenv: database myapp_wt_feature_auth created
wtenv: ran npm ci --prefer-offline
wtenv: worktree is ready

$ git worktree add ../fix-billing -b fix-billing
wtenv: ports 4010-4019
wtenv: database myapp_wt_fix_billing created
wtenv: ran npm ci --prefer-offline
wtenv: worktree is ready

$ wtenv ls
WORKTREE               BRANCH        PORTS      DATABASE               REDIS  STATUS
/code/myapp            main          -          -                      -      main
/code/feature-auth     feature-auth  4000-4009  myapp_wt_feature_auth  1      ready
/code/fix-billing      fix-billing   4010-4019  myapp_wt_fix_billing   2      ready
```

wtenv runs on your machine only. It works with any tool that runs
`git worktree add` with a checkout: plain git, editors and coding agents.

## Requirements

- macOS or Linux
- Node 20 or later
- git
- Postgres 13 or later, if you want a database per worktree
- Docker Compose v2, if you want a Compose project per worktree

## Install

After the first npm release:

```bash
npm install -g wtenv
```

Until then, run it from source:

```bash
git clone https://github.com/haristhedev/wtenv.git && cd wtenv && npm ci && npm run build && npm link
```

## Quick start

In the main worktree of your project:

```bash
wtenv init
```

This writes `wtenv.config.json` and installs a git `post-checkout` hook. Commit
the config, then create worktrees as usual.

```bash
git worktree add ../feature-auth -b feature-auth
```

## Commands

| Command | What it does |
| --- | --- |
| `wtenv init` | Writes the config file and installs the git hook. |
| `wtenv up` | Sets up the current worktree. The hook runs it, and you can too. |
| `wtenv ls` | Lists worktrees with their ports, database and status. |
| `wtenv prune` | Removes databases, containers and ports of deleted worktrees. |
| `wtenv snapshot` | Refreshes the template database from your dev database. |

## Config

```json
{
  "copy": [".env", ".env.local"],
  "ports": { "count": 10, "range": [4000, 4999], "env": ["PORT", "API_PORT", "WT_PG_PORT"] },
  "postgres": { "url": "postgres://localhost:5432/myapp", "env": "DATABASE_URL" },
  "redis": { "env": "REDIS_URL" },
  "compose": true,
  "install": "auto"
}
```

| Key | Meaning |
| --- | --- |
| `copy` | Files to copy from the main worktree. |
| `ports.count`, `ports.range` | Size of each worktree's port block and where blocks come from. |
| `ports.env` | Variables that get the first, second, third port of the block. |
| `postgres.url` | Dev database, used when the main env file has no URL. Keep passwords out of it. |
| `postgres.env` | Variable that holds the database URL. |
| `postgres.maxCopies` | Most database copies one repository may have. Default 20. |
| `redis.env` | Variable that holds the Redis URL. |
| `redis.prefixEnv` | Variable for the key prefix fallback. Default `REDIS_KEY_PREFIX`. |
| `compose` | Sets `COMPOSE_PROJECT_NAME` when the repo has a Compose file. |
| `install` | `"auto"`, `false` or a shell command. |

Leave out `postgres` or `redis` to skip that step.

## How it works

**Trigger.** Git runs `post-checkout` after `git worktree add` with an all-zero
old HEAD, so switching branches does nothing. If your tool creates worktrees
with `--no-checkout`, run `wtenv up` yourself.

**Env files.** The files in `copy` are copied, along with any ignored files that
match `.worktreeinclude`. Existing files are never overwritten. Only the port,
database, Redis and Compose keys are rewritten, and values are never printed.

**Ports.** Each worktree gets a block that no other worktree holds and in which
every port can be bound. The record lives in `~/.wtenv/registry.json` behind a
lock, so worktrees created at the same moment do not collide.

**Postgres.** wtenv keeps a template, `myapp_wtenv_tpl`, that nothing connects
to, and creates `myapp_wt_<name>` from it. The template is built on first use.
Run `wtenv snapshot` after you change the dev database. If the dev database is
in use, wtenv does not disconnect anyone: it copies with `pg_dump` and
`pg_restore`, which then need to be installed. The database user needs
permission to create databases.

**Redis.** Each worktree gets its own database number from 0 to 15, skipping the
one the main worktree uses. When all are taken, wtenv sets
`REDIS_KEY_PREFIX` and your app has to apply it to its keys and queues.

**Docker Compose.** Publish ports through variables so worktrees do not clash:

```yaml
ports:
  - "${WT_PG_PORT:-5432}:5432"
```

`wtenv init` points out ports that are still fixed.

**Dependencies.** wtenv picks `pnpm`, `yarn` or `npm` from the lockfile and
installs from the local cache where it can.

**Cleanup.** Git has no hook for removing a worktree, so cleanup happens on the
next `wtenv up` or `wtenv prune`. It drops the database, runs
`docker compose down -v` for the worktree's project and frees its ports.
Locked worktrees are left alone.

## Limits

- Windows is not supported yet.
- Postgres only, local or in Docker.
- Redis keys are not flushed when a worktree is removed, so a later worktree
  that gets the same database number can see them.
- If `core.hooksPath` is a relative path, as with some hook managers, commit the
  hook there or run `wtenv up` by hand.
- The hook installs dependencies and runs the `install` command from the
  checked-out config. Treat a branch from someone else as you would before
  running `npm install` on it.

## Example

[examples/nextjs-postgres-redis](examples/nextjs-postgres-redis) is a small
Next.js app with Postgres and Redis.

## Development

```bash
npm ci && npm run typecheck && npm test
```

The integration tests create real worktrees and need a Postgres user that may
create databases:

```bash
WTENV_TEST_POSTGRES=postgres://user:password@localhost:5432/postgres npm run test:integration
```

Pushing a `v*` tag publishes to npm. It needs an `NPM_TOKEN` repository secret,
and npm provenance needs the repository to be public.

## License

MIT
