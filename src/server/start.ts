// Everything a server needs before it can answer, shared by the Node server and the Vercel function.
import { claudeAi } from './ai/claude.ts'
import { rulesAi } from './ai/rules.ts'
import type { Ai } from './ai/types.ts'
import { createApp, type AppOptions } from './app.ts'
import type { Db } from './db.ts'
import { openPostgres } from './db-postgres.ts'
import { extract } from './extract.ts'
import { reseed, seedDemo } from './seed.ts'
import { seedHistory } from './seed-history.ts'
import { seedLive } from './seed-live.ts'
import { token } from './util.ts'

type Env = Record<string, string | undefined>
export async function start(env: Env, address: AppOptions['address']) {
  const production = env.NODE_ENV === 'production', open = env.OPEN_DEMO === '1'
  const url = env.DATABASE_URL ?? env.POSTGRES_URL
  // Loaded only when used, so that a host without node:sqlite can still run the Postgres version
  const db: Db = url ? await openPostgres(url) : await (await import('./db-node.ts')).openNodeDb(env.DATABASE_PATH ?? 'data/pleadwell.db')
  if (!await db.get('SELECT 1 FROM users LIMIT 1')) {
    // A public server must not come up with a password that is printed in the README
    const password = env.DEMO_PASSWORD ?? (production ? token().slice(0, 16) : undefined)
    await db.tx(async (db) => {
      await db.lock('reseed')
      if (await db.get('SELECT 1 FROM users LIMIT 1')) return
      await seedDemo(db, password)
    })
    console.log(`Created the database with demo data${production && !open && !env.DEMO_PASSWORD ? `. Password for the demo accounts: ${password}` : ''}`)
  } else if (!env.VERCEL) await db.tx(async (db) => { await seedHistory(db); await seedLive(db) }) // a demo database from before time records existed gets them; anything else is left alone
  const ai: Ai = env.ANTHROPIC_API_KEY ? claudeAi({ model: env.CLAUDE_MODEL }) : rulesAi
  const log = (m: string) => console.error(m)
  const app = createApp({ db, ai, extract, log, secureCookies: production, address, openDemo: open ? () => reseed(db, env.DEMO_PASSWORD ?? token(), true) : undefined })
  return { app, db, ai, log, store: url ? 'Postgres' : 'SQLite file' }
}
