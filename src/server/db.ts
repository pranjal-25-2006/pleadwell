// One small interface over the database. Three drivers implement it: Postgres (Neon) for the server,
// node:sqlite for running without any setup, and sql.js for the demo that lives inside one web page.
// The SQL in this project is written so that all three accept it. Placeholders are always `?`.
export type Param = string | number | null
export interface Db {
  exec(sql: string): Promise<void>
  all<T>(sql: string, ...params: Param[]): Promise<T[]>
  get<T>(sql: string, ...params: Param[]): Promise<T | undefined>
  run(sql: string, ...params: Param[]): Promise<number>
  /** Runs fn in a transaction. Use the db it is handed, never the outer one. Nested calls join the outer transaction. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>
  /** Until the transaction ends, makes others who ask for the same name wait. SQLite already runs one transaction at a time. */
  lock(name: string): Promise<void>
}
interface SyncDriver { exec(sql: string): void; all(sql: string, params: Param[]): unknown[]; run(sql: string, params: Param[]): number }

/** Wraps a one-connection SQLite driver so that nothing else can slip in between a transaction's statements. */
export function sqliteDb(raw: SyncDriver): Db {
  let last: Promise<unknown> = Promise.resolve()
  const queue = <T>(fn: () => T | Promise<T>): Promise<T> => { const p = last.then(fn); last = p.catch(() => {}); return p }
  const inner: Db = {
    exec: async (sql) => raw.exec(sql), all: async <T>(sql: string, ...p: Param[]) => raw.all(sql, p) as T[], get: async <T>(sql: string, ...p: Param[]) => raw.all(sql, p)[0] as T | undefined,
    run: async (sql, ...p) => raw.run(sql, p), tx: (fn) => fn(inner), lock: async () => {},
  }
  return {
    exec: (sql) => queue(() => inner.exec(sql)), all: <T>(sql: string, ...p: Param[]) => queue(() => inner.all<T>(sql, ...p)), get: <T>(sql: string, ...p: Param[]) => queue(() => inner.get<T>(sql, ...p)),
    run: (sql, ...p) => queue(() => inner.run(sql, ...p)), lock: async () => {},
    tx: (fn) => queue(async () => {
      raw.exec('BEGIN')
      try { const out = await fn(inner); raw.exec('COMMIT'); return out } catch (e) { raw.exec('ROLLBACK'); throw e }
    }),
  }
}

/** Adds one row or many. Rows of one call must have the same columns. */
export async function insert(db: Db, table: string, rows: Record<string, Param> | Record<string, Param>[]) {
  const list = Array.isArray(rows) ? rows : [rows]
  for (let i = 0; i < list.length; i += 400) {
    const part = list.slice(i, i + 400), keys = Object.keys(part[0]!), one = `(${keys.map(() => '?').join(',')})`
    await db.run(`INSERT INTO ${table} (${keys.join(',')}) VALUES ${part.map(() => one).join(',')}`, ...part.flatMap((r) => keys.map((k) => r[k]!)))
  }
}

/** Parents before children, so that emptying them in reverse never breaks a reference. */
export const TABLES = ['users', 'sessions', 'clients', 'matters', 'matter_members', 'parties', 'deadlines', 'tasks', 'time_entries', 'documents', 'findings', 'messages', 'authorities', 'research', 'enquiries', 'runs', 'run_steps', 'approvals', 'audit']

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('partner','associate','paralegal')), password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT);
CREATE TABLE IF NOT EXISTS matters (id TEXT PRIMARY KEY, ref TEXT NOT NULL UNIQUE, title TEXT NOT NULL, client_id TEXT NOT NULL REFERENCES clients(id),
  practice TEXT NOT NULL, stage TEXT NOT NULL CHECK (stage IN ('intake','active','litigation','settlement','closed')),
  court TEXT, case_no TEXT, lead_id TEXT NOT NULL REFERENCES users(id), restricted INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL, opened_on TEXT NOT NULL, closed_on TEXT);
CREATE TABLE IF NOT EXISTS matter_members (matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id), PRIMARY KEY (matter_id, user_id));
CREATE TABLE IF NOT EXISTS parties (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, name TEXT NOT NULL, role TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS deadlines (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, title TEXT NOT NULL,
  due_on TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('hearing','filing','limitation','internal')), basis TEXT, done INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS deadlines_due ON deadlines(due_on) WHERE done = 0;
CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, title TEXT NOT NULL,
  assignee_id TEXT REFERENCES users(id), due_on TEXT, done INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS time_entries (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id),
  worked_on TEXT NOT NULL, minutes INTEGER NOT NULL CHECK (minutes > 0), rate INTEGER NOT NULL, note TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS time_day ON time_entries(worked_on);
CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, title TEXT NOT NULL, kind TEXT NOT NULL,
  body TEXT NOT NULL, created_at TEXT NOT NULL, summary TEXT, reviewed_at TEXT, review_engine TEXT, review_note TEXT);
CREATE TABLE IF NOT EXISTS findings (id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, clause TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('high','medium','low')), title TEXT NOT NULL, explanation TEXT NOT NULL, suggestion TEXT NOT NULL,
  quote TEXT, start_at INTEGER, end_at INTEGER, authority_id TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','dismissed')));
CREATE INDEX IF NOT EXISTS findings_doc ON findings(document_id);
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  author TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('received','pending','sent','rejected')));
CREATE TABLE IF NOT EXISTS authorities (id TEXT PRIMARY KEY, title TEXT NOT NULL, citation TEXT NOT NULL, kind TEXT NOT NULL, year INTEGER NOT NULL, topics TEXT NOT NULL, summary TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS research (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), matter_id TEXT REFERENCES matters(id) ON DELETE SET NULL,
  question TEXT NOT NULL, answer TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS enquiries (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, adverse TEXT NOT NULL, practice TEXT NOT NULL,
  details TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('new','processing','opened','declined')), matter_id TEXT REFERENCES matters(id), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, workflow TEXT NOT NULL, title TEXT NOT NULL, matter_id TEXT REFERENCES matters(id), status TEXT NOT NULL,
  context TEXT NOT NULL, started_by TEXT NOT NULL REFERENCES users(id), started_at TEXT NOT NULL, finished_at TEXT);
CREATE TABLE IF NOT EXISTS run_steps (run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, idx INTEGER NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL,
  status TEXT NOT NULL, output TEXT, at TEXT, PRIMARY KEY (run_id, idx));
CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY, run_id TEXT REFERENCES runs(id), message_id TEXT REFERENCES messages(id), matter_id TEXT REFERENCES matters(id), kind TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, warning TEXT, status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')), requested_by TEXT NOT NULL REFERENCES users(id),
  decided_by TEXT REFERENCES users(id), decided_at TEXT, note TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT, matter_id TEXT, action TEXT NOT NULL, detail TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL);
`
