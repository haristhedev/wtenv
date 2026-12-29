# Next.js + Postgres + Redis example

Copy this folder out of the wtenv repository so it can be its own git repo.

```bash
cp -r examples/nextjs-postgres-redis ~/wtenv-example
```

```bash
cd ~/wtenv-example && git init && git add . && git commit -m "Example app"
```

Start the shared services and prepare the dev database.

```bash
docker compose up -d
```

```bash
cp .env.example .env && npm install && npm run db:seed
```

Install the hook, then create as many worktrees as you like.

```bash
wtenv init
```

```bash
git worktree add ../feature-auth -b feature-auth
```

```bash
cd ../feature-auth && npm run dev
```

Each worktree serves on its own port and reads its own database.

`compose` is off here because the worktrees share one Postgres and one Redis.
Turn it on when each worktree should run its own containers.
