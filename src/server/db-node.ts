import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SCHEMA, sqliteDb, type Db } from './db.ts'

export async function openNodeDb(path: string): Promise<Db> {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const raw = new DatabaseSync(path)
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
  raw.exec(SCHEMA)
  // Files made before closing dates were kept
  if (!raw.prepare('PRAGMA table_info(matters)').all().some((c) => c.name === 'closed_on')) raw.exec('ALTER TABLE matters ADD COLUMN closed_on TEXT')
  return sqliteDb({
    exec: (sql) => raw.exec(sql),
    // node:sqlite rows have a null prototype; copy them so they compare and serialise like plain objects
    all: (sql, p) => raw.prepare(sql).all(...p).map((r) => ({ ...r })),
    run: (sql, p) => Number(raw.prepare(sql).run(...p).changes),
  })
}
