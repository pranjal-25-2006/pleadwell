// The API as one Vercel function. `npm run build:vercel` bundles this file; the web app is served as static files.
import { getRequestListener } from '@hono/node-server'
import { start } from './start.ts'

let ready: ReturnType<typeof start> | undefined
// Started once per copy of the function and kept between requests. A failed start is retried on the next one.
const app = () => (ready ??= start({ NODE_ENV: 'production', ...process.env }, (c) => c.req.header('x-real-ip') ?? 'unknown').catch((e) => { ready = undefined; throw e }))
export default getRequestListener(async (req) => {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) return Response.json({ error: 'No database is connected yet. Add Neon to this project in Vercel under Storage, then redeploy.' }, { status: 503 })
  return (await app()).app.fetch(req)
})
