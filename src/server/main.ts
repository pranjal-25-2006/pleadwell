import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { serveStatic } from '@hono/node-server/serve-static'
import { start } from './start.ts'
import { recover } from './workflows.ts'

const env = process.env
const { app, db, ai, log, store } = await start(env,
  // Behind a proxy the socket address is the proxy's. Trust the header only when told to, since anyone can send it.
  (c) => (env.TRUST_PROXY === '1' && c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim()) || getConnInfo(c).remote.address || 'unknown')
if (existsSync('dist')) app.get('*', serveStatic({ root: './dist' }), serveStatic({ path: './dist/index.html' }))

const port = Number(env.PORT ?? 8787), hostname = env.HOST ?? '127.0.0.1'
const server = serve({ fetch: app.fetch, port, hostname }, () => console.log(`Pleadwell is at http://${hostname}:${port} (database: ${store}, engine: ${ai.engine})`))
void recover({ db, ai, log })
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref() })
