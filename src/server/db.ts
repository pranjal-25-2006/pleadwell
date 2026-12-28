// A deliberately small synchronous interface. Two drivers implement it: node:sqlite on the
// server, and sql.js when the same API runs inside the browser for the hosted demo.
export type Param = string | number | null
export interface Db {
  exec(sql: string): void
  all<T>(sql: string, ...params: Param[]): T[]
  get<T>(sql: string, ...params: Param[]): T | undefined
  run(sql: string, ...params: Param[]): number
}

let depth = 0
/** Runs fn in a transaction. Nested calls join the outer one. fn must be synchronous. */
export function tx<T>(db: Db, fn: () => T): T {
  if (depth > 0) return fn()
  db.exec('BEGIN')
  depth++
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  } finally {
    depth--
  }
}

export function insert(db: Db, table: string, row: Record<string, Param>) {
  const keys = Object.keys(row)
  db.run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...Object.values(row))
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('partner','associate','paralegal')), password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT);
CREATE TABLE IF NOT EXISTS matters (id TEXT PRIMARY KEY, ref TEXT NOT NULL UNIQUE, title TEXT NOT NULL, client_id TEXT NOT NULL REFERENCES clients(id),
  practice TEXT NOT NULL, stage TEXT NOT NULL CHECK (stage IN ('intake','active','litigation','settlement','closed')),
  court TEXT, case_no TEXT, lead_id TEXT NOT NULL REFERENCES users(id), restricted INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL, opened_on TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS matter_members (matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id), PRIMARY KEY (matter_id, user_id));
CREATE TABLE IF NOT EXISTS parties (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, name TEXT NOT NULL, role TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS deadlines (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, title TEXT NOT NULL,
  due_on TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('hearing','filing','limitation','internal')), basis TEXT, done INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS deadlines_due ON deadlines(due_on) WHERE done = 0;
CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, title TEXT NOT NULL,
  assignee_id TEXT REFERENCES users(id), due_on TEXT, done INTEGER NOT NULL DEFAULT 0);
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
