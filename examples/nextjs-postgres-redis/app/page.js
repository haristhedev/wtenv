import Redis from 'ioredis';
import pg from 'pg';

export const dynamic = 'force-dynamic';

async function load() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  const redis = new Redis(process.env.REDIS_URL, { keyPrefix: process.env.REDIS_KEY_PREFIX });
  try {
    await db.connect();
    const { rows } = await db.query('SELECT current_database() AS database, count(*)::int AS notes FROM notes');
    return { ...rows[0], visits: await redis.incr('visits') };
  } finally {
    await db.end();
    redis.disconnect();
  }
}

export default async function Page() {
  const { database, notes, visits } = await load();
  return (
    <main>
      <h1>wtenv example</h1>
      <p>Port {process.env.PORT}</p>
      <p>
        Database {database} holds {notes} notes
      </p>
      <p>Visits counted in this worktree's Redis: {visits}</p>
    </main>
  );
}
