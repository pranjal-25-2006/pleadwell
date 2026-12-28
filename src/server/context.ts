import type { Engine, User } from '../shared/types.ts'
import { rulesAi } from './ai/rules.ts'
import type { Ai } from './ai/types.ts'
import { insert, type Db } from './db.ts'
import { hash, HttpError, now } from './util.ts'

export const FIRM = 'Marlowe Iyer & Co.'
export interface Ctx { db: Db; ai: Ai; log?: (msg: string) => void }

/**
 * Ethical wall. A restricted matter exists only for the people on its team, whatever their role.
 * Every query that can reveal a matter goes through this, including search, research and the audit log.
 */
export const VISIBLE = `(m.restricted = 0 OR EXISTS (SELECT 1 FROM matter_members mm WHERE mm.matter_id = m.id AND mm.user_id = ?))`
export async function requireMatter(db: Db, user: User, matterId: string) {
  const m = await db.get<{ id: string; ref: string; title: string }>(`SELECT m.id, m.ref, m.title FROM matters m WHERE m.id = ? AND ${VISIBLE}`, matterId, user.id)
  // 404, not 403: a 403 would confirm that the matter exists
  if (!m) throw new HttpError(404, 'That matter was not found')
  return m
}

/** Appends to a log where each entry's hash covers the one before it, so an edited or deleted row shows. */
export async function audit(db: Db, userId: string | null, action: string, detail: string, matterId: string | null = null) {
  await db.tx(async (db) => {
    await db.lock('audit') // two entries written at once would both point at the same predecessor
    const prev = (await db.get<{ hash: string }>('SELECT hash FROM audit ORDER BY id DESC LIMIT 1'))?.hash ?? 'start'
    const at = now()
    await insert(db, 'audit', { at, user_id: userId, matter_id: matterId, action, detail, prev, hash: hash(JSON.stringify([prev, at, userId, matterId, action, detail])) })
  })
}
export async function verifyAudit(db: Db): Promise<{ ok: boolean; entries: number; broken_at: number | null }> {
  let prev = 'start'
  const rows = await db.all<{ id: number; at: string; user_id: string | null; matter_id: string | null; action: string; detail: string; prev: string; hash: string }>('SELECT * FROM audit ORDER BY id')
  for (const r of rows) {
    if (r.prev !== prev || r.hash !== hash(JSON.stringify([prev, r.at, r.user_id, r.matter_id, r.action, r.detail]))) return { ok: false, entries: rows.length, broken_at: r.id }
    prev = r.hash
  }
  return { ok: true, entries: rows.length, broken_at: null }
}

/** Runs a request on the configured engine. If Claude fails, the built-in rules answer and the note says so. */
export async function ask<T>(ctx: Ctx, fn: (ai: Ai) => Promise<T>): Promise<{ value: T; engine: Engine; note: string | null }> {
  if (ctx.ai.engine === 'claude') {
    try {
      return { value: await fn(ctx.ai), engine: 'claude', note: null }
    } catch (e) {
      ctx.log?.(`Claude request failed: ${e instanceof Error ? e.message : e}`)
      return { value: await fn(rulesAi), engine: 'rules', note: 'Claude did not return a usable answer, so the built-in rules were used.' }
    }
  }
  return { value: await fn(ctx.ai), engine: ctx.ai.engine, note: null }
}
