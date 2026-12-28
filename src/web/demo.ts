// Runs the real API inside the page: the same Hono app and SQL, on SQLite compiled to JavaScript.
import initSqlJs from 'sql.js/dist/sql-asm.js'
import { rulesAi } from '../server/ai/rules.ts'
import { createApp } from '../server/app.ts'
import { SCHEMA, sqliteDb } from '../server/db.ts'
import { seedDemo } from '../server/seed.ts'

let acting = 'u-anika'
export const actAs = (id: string) => { acting = id }

async function boot() {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  raw.exec('PRAGMA foreign_keys = ON;')
  const all = (sql: string, p: (string | number | null)[]) => {
    const st = raw.prepare(sql)
    try { st.bind(p); const out: unknown[] = []; while (st.step()) out.push(st.getAsObject()); return out } finally { st.free() }
  }
  raw.exec(SCHEMA)
  const db = sqliteDb({ exec: (sql) => { raw.exec(sql) }, all, run: (sql, p) => { raw.run(sql, p); return raw.getRowsModified() } })
  await seedDemo(db)
  return createApp({ db, ai: rulesAi, actAs: () => acting, log: (m) => console.error(m) })
}
const app = boot()
export const demoFetch = async (path: string, init?: RequestInit) => (await app).request(path, init)
