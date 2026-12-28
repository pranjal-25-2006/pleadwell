import pg from 'pg'
import { onTestFinished } from 'vitest'
import { rulesAi } from '../src/server/ai/rules.ts'
import type { Ai } from '../src/server/ai/types.ts'
import { createApp, type AppOptions } from '../src/server/app.ts'
import type { Db } from '../src/server/db.ts'
import { openNodeDb } from '../src/server/db-node.ts'
import { openPostgres } from '../src/server/db-postgres.ts'
import { extract } from '../src/server/extract.ts'
import { DEMO_PASSWORD, seed } from '../src/server/seed.ts'

/** Tests run on SQLite in memory, or on Postgres when TEST_DATABASE_URL is set, each in a schema of its own. */
async function open(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL
  if (!url) return openNodeDb(':memory:')
  const schema = `t_${crypto.randomUUID().replaceAll('-', '')}`
  const admin = new pg.Client(url)
  await admin.connect(); await admin.query(`CREATE SCHEMA ${schema}`); await admin.end()
  const db = await openPostgres(url, schema)
  onTestFinished(async () => { await db.exec(`DROP SCHEMA ${schema} CASCADE`); await db.close() })
  return db
}

export async function setup(ai: Ai = rulesAi, more: Partial<AppOptions> = {}) {
  const db = await open()
  await seed(db)
  const app = createApp({ db, ai, extract, ...more })
  const login = async (who: string) => {
    const res = await app.request('/api/login', { method: 'POST', body: JSON.stringify({ email: `${who}@marloweiyer.example`, password: DEMO_PASSWORD }) })
    if (res.status !== 200) throw new Error(`login ${res.status}`)
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!
    const call = async <T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> => {
      const r = await app.request(`/api${path}`, { method, headers: { cookie }, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) })
      return { status: r.status, data: (await r.json()) as T }
    }
    return { get: <T = any>(p: string) => call<T>('GET', p), post: <T = any>(p: string, b: unknown = {}) => call<T>('POST', p, b), patch: (p: string, b: unknown) => call('PATCH', p, b), put: (p: string, b: unknown) => call('PUT', p, b), cookie }
  }
  return { db, app, login }
}
