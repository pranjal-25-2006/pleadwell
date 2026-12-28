import { rulesAi } from '../src/server/ai/rules.ts'
import type { Ai } from '../src/server/ai/types.ts'
import { createApp } from '../src/server/app.ts'
import { openNodeDb } from '../src/server/db-node.ts'
import { extract } from '../src/server/extract.ts'
import { DEMO_PASSWORD, seed } from '../src/server/seed.ts'

export function setup(ai: Ai = rulesAi) {
  const db = openNodeDb(':memory:')
  seed(db)
  const app = createApp({ db, ai, extract })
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
