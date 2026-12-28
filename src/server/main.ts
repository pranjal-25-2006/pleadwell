import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { serveStatic } from '@hono/node-server/serve-static'
import { claudeAi } from './ai/claude.ts'
import { rulesAi } from './ai/rules.ts'
import { createApp } from './app.ts'
import { openNodeDb } from './db-node.ts'
import { extract } from './extract.ts'
import { seed, seedReview } from './seed.ts'
import { token } from './util.ts'
import { recover } from './workflows.ts'

const env = process.env
const db = openNodeDb(env.DATABASE_PATH ?? 'data/pleadwell.db')
if (!db.get('SELECT 1 FROM users LIMIT 1')) {
  // A public server must not come up with a password that is printed in the README
  const password = env.DEMO_PASSWORD ?? (env.NODE_ENV === 'production' ? token().slice(0, 16) : undefined)
  seed(db, password)
  await seedReview(db)
  console.log(`Created the database with demo data${env.NODE_ENV === 'production' && !env.DEMO_PASSWORD ? `. Password for the demo accounts: ${password}` : ''}`)
}
const ai = env.ANTHROPIC_API_KEY ? claudeAi({ model: env.CLAUDE_MODEL }) : rulesAi
const app = createApp({
  db, ai, extract, log: (m) => console.error(m), secureCookies: env.NODE_ENV === 'production',
  // Behind a proxy the socket address is the proxy's. Trust the header only when told to, since anyone can send it.
  address: (c) => (env.TRUST_PROXY === '1' && c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim()) || getConnInfo(c).remote.address || 'unknown',
})
if (existsSync('dist')) app.get('*', serveStatic({ root: './dist' }), serveStatic({ path: './dist/index.html' }))

const port = Number(env.PORT ?? 8787), hostname = env.HOST ?? '127.0.0.1'
const server = serve({ fetch: app.fetch, port, hostname }, () => console.log(`Pleadwell is at http://${hostname}:${port} (engine: ${ai.engine})`))
void recover({ db, ai, log: (m) => console.error(m) })
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref() })
