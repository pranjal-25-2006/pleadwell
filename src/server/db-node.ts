import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SCHEMA, type Db } from './db.ts'

export function openNodeDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const raw = new DatabaseSync(path)
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
  raw.exec(SCHEMA)
  return {
    exec: (sql) => raw.exec(sql),
    // node:sqlite rows have a null prototype; copy them so they compare and serialise like plain objects
    all: <T>(sql: string, ...p: (string | number | null)[]) => raw.prepare(sql).all(...p).map((r) => ({ ...r }) as T),
    get: <T>(sql: string, ...p: (string | number | null)[]) => {
      const r = raw.prepare(sql).get(...p)
      return r ? ({ ...r } as T) : undefined
    },
    run: (sql, ...p) => Number(raw.prepare(sql).run(...p).changes),
  }
}
