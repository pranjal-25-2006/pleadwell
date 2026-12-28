import type { Answer, Conflict, DocFull, Finding, MatterRow, Severity, User } from '../shared/types.ts'
import { AUTHORITIES } from './authorities.ts'
import { groundAnswer, groundFindings } from './ai/ground.ts'
import type { DraftFacts } from './ai/types.ts'
import { ask, audit, FIRM, requireMatter, VISIBLE, type Ctx } from './context.ts'
import { insert, type Db } from './db.ts'
import { chunk, search, type Passage } from './search.ts'
import { HttpError, id, now, today } from './util.ts'

export const MATTER_SELECT = `SELECT m.id, m.ref, m.title, m.client_id, c.name AS client, m.practice, m.stage, m.court, m.case_no, m.lead_id, u.name AS lead, m.restricted, m.summary, m.opened_on,
  (SELECT due_on FROM deadlines d WHERE d.matter_id = m.id AND d.done = 0 ORDER BY due_on LIMIT 1) AS next_date,
  (SELECT title FROM deadlines d WHERE d.matter_id = m.id AND d.done = 0 ORDER BY due_on LIMIT 1) AS next_title,
  (SELECT COUNT(*) FROM tasks t WHERE t.matter_id = m.id AND t.done = 0) AS open_tasks,
  (SELECT COUNT(*) FROM findings f JOIN documents d ON d.id = f.document_id WHERE d.matter_id = m.id AND f.status = 'open' AND f.severity = 'high') AS high_risks
  FROM matters m JOIN clients c ON c.id = m.client_id JOIN users u ON u.id = m.lead_id`
export const DOC_SELECT = `SELECT d.id, d.matter_id, m.title AS matter, m.ref, d.title, d.kind, d.created_at, d.reviewed_at,
  (SELECT COUNT(*) FROM findings f WHERE f.document_id = d.id AND f.status = 'open' AND f.severity = 'high') AS high,
  (SELECT COUNT(*) FROM findings f WHERE f.document_id = d.id AND f.status = 'open') AS open
  FROM documents d JOIN matters m ON m.id = d.matter_id`
export const BY_SEVERITY = `CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END`

export async function getDocument(db: Db, user: User, docId: string): Promise<DocFull> {
  const d = await db.get<Omit<DocFull, 'findings'>>(`${DOC_SELECT.replace('d.reviewed_at,', 'd.reviewed_at, d.body, d.summary, d.review_engine, d.review_note,')} WHERE d.id = ? AND ${VISIBLE}`, docId, user.id)
  if (!d) throw new HttpError(404, 'That document was not found')
  const findings = await db.all<Finding>(`SELECT id, clause, severity, title, explanation, suggestion, quote, start_at, end_at, authority_id, status FROM findings WHERE document_id = ? ORDER BY ${BY_SEVERITY}, start_at IS NULL, start_at`, docId)
  return { ...d, findings }
}

export async function reviewDocument(ctx: Ctx, user: User, docId: string) {
  const doc = await getDocument(ctx.db, user, docId)
  const { value, engine, note } = await ask(ctx, (ai) => ai.review(doc.title, doc.body))
  const { kept, dropped } = groundFindings(doc.body, value.findings, new Set(AUTHORITIES.map((a) => a.id)))
  const notes = [note, dropped ? `${dropped} finding${dropped > 1 ? 's were' : ' was'} dropped because the quoted words are not in the document.` : null].filter(Boolean).join(' ')
  return {
    kept, engine,
    async save(db: Db) {
      // A second review keeps what a lawyer already decided about the same point
      const decided = new Map((await db.all<{ title: string; status: string }>(`SELECT title, status FROM findings WHERE document_id = ? AND status <> 'open'`, docId)).map((f) => [f.title, f.status]))
      await db.run('DELETE FROM findings WHERE document_id = ?', docId)
      if (kept.length) await insert(db, 'findings', kept.map((f) => ({ id: id('f'), document_id: docId, ...f, status: decided.get(f.title) ?? 'open' })))
      await db.run('UPDATE documents SET summary = ?, reviewed_at = ?, review_engine = ?, review_note = ? WHERE id = ?', value.summary, now(), engine, notes || null, docId)
      await audit(db, user.id, 'document.review', `Reviewed ${doc.title}: ${kept.length} findings`, doc.matter_id)
    },
  }
}

/** Below this share of the question, the best passage is about something else and the system says it does not know. */
export const MIN_COVERAGE = 0.4
export async function passagesFor(db: Db, user: User, matterId: string | null): Promise<Passage[]> {
  const law: Passage[] = (await db.all<{ id: string; title: string; citation: string; topics: string; summary: string }>('SELECT * FROM authorities')).map((a) => ({ id: a.id, kind: 'authority', ref_id: a.id, title: a.title, detail: a.citation, text: a.summary, boost: a.topics }))
  const docs = await db.all<{ id: string; title: string; ref: string; body: string }>(`SELECT d.id, d.title, m.ref, d.body FROM documents d JOIN matters m ON m.id = d.matter_id WHERE ${VISIBLE} ${matterId ? 'AND m.id = ?' : ''}`, ...(matterId ? [user.id, matterId] : [user.id]))
  return [...law, ...docs.flatMap((d) => chunk(d.body).map((text, i): Passage => ({ id: `${d.id}#${i + 1}`, kind: 'document', ref_id: d.id, title: d.title, detail: `${d.ref}, part ${i + 1}`, text })))]
}
export async function research(ctx: Ctx, user: User, question: string, matterId: string | null): Promise<Answer> {
  if (matterId) await requireMatter(ctx.db, user, matterId)
  const { hits, coverage } = search(await passagesFor(ctx.db, user, matterId), question)
  const none = (note: string | null): Answer => ({ abstained: true, paragraphs: [], sources: hits.slice(0, 3), engine: ctx.ai.engine, note })
  if (!hits.length || coverage < MIN_COVERAGE) return none(null)
  const { value, engine, note } = await ask(ctx, (ai) => ai.answer(question, hits))
  const { paragraphs, dropped } = groundAnswer(value, new Set(hits.map((h) => h.id)))
  if (!paragraphs.length) return none(note)
  const cited = new Set(paragraphs.flatMap((p) => p.sources))
  return { abstained: false, paragraphs, sources: hits.filter((h) => cited.has(h.id)), engine, note: [note, dropped ? 'A passage without a valid source was removed.' : null].filter(Boolean).join(' ') || null }
}

const LEGAL_FORMS = /\b(pvt|private|ltd|limited|llp|inc|co|company|and|the|m\/s|messrs|mr|mrs|ms|dr|shri|smt)\b/g
export const nameKey = (s: string) => s.toLowerCase().replace(/[.,&()'’]/g, ' ').replace(LEGAL_FORMS, ' ').replace(/\s+/g, ' ').trim()
function sameName(a: string, b: string) {
  const x = nameKey(a).split(' ').filter(Boolean), y = nameKey(b).split(' ').filter(Boolean)
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  return short.length > 0 && short.join('').length >= 4 && short.every((w) => long.includes(w)) && (short.length > 1 || long.length === 1 || short[0]!.length >= 7)
}
/** Looks at every matter, walled ones included. What a walled match reveals is limited to the fact of it. */
export async function conflictCheck(db: Db, user: User, prospect: string, adverse: string): Promise<Conflict[]> {
  const seen = await db.all<{ name: string; role: string; ref: string; title: string; lead: string; visible: number }>(
    `SELECT p.name, p.role, m.ref, m.title, u.name AS lead, CASE WHEN ${VISIBLE} THEN 1 ELSE 0 END AS visible FROM (
       SELECT matter_id, name, role FROM parties UNION ALL SELECT m2.id, c.name, 'client' FROM matters m2 JOIN clients c ON c.id = m2.client_id) p
     JOIN matters m ON m.id = p.matter_id JOIN users u ON u.id = m.lead_id`, user.id)
  // One line for each reason, however many matters it is true of
  const found = new Map<string, { level: Conflict['level']; open: string[]; walled: Set<string> }>()
  const add = (level: Conflict['level'], reason: string, r: (typeof seen)[number]) => {
    const f = found.get(reason) ?? { level, open: [], walled: new Set<string>() }
    if (r.visible) f.open.push(`${r.ref} ${r.title}`); else f.walled.add(r.lead)
    found.set(reason, f)
  }
  for (const r of seen) {
    const isClient = r.role === 'client'
    if (adverse && sameName(r.name, adverse) && isClient) add('conflict', `${adverse} is already our client in`, r)
    else if (sameName(r.name, prospect) && !isClient) add(r.role === 'opposing party' ? 'conflict' : 'check', `${prospect} appears as ${r.role} in`, r)
    else if (adverse && sameName(r.name, adverse)) add('check', `${adverse} also appears as ${r.role} in`, r)
  }
  return [...found].map(([reason, f]): Conflict => {
    const newest = f.open.toSorted().reverse(), more = newest.length - 1
    const where = [newest[0] && newest[0] + (more ? ` and ${more} other matter${more > 1 ? 's' : ''}` : ''), f.walled.size && `a restricted matter. Speak to ${[...f.walled].join(' or ')}`].filter(Boolean)
    return { level: f.level, text: `${reason} ${where.join(', and in ')}` }
  }).sort((a, b) => a.level.localeCompare(b.level) * -1)
}

export async function factsFor(db: Db, matterId: string): Promise<DraftFacts> {
  const m = (await db.get<MatterRow>(`${MATTER_SELECT} WHERE m.id = ?`, matterId))!
  const list = <T>(sql: string) => db.all<T>(sql, matterId)
  return {
    today: today(), firm: FIRM, lawyer: m.lead, client: m.client, matter: m.title, practice: m.practice, summary: m.summary, court: m.court, case_no: m.case_no,
    next: await db.get<{ title: string; due_on: string }>(`SELECT title, due_on FROM deadlines WHERE matter_id = ? AND done = 0 AND kind = 'hearing' AND due_on >= ? ORDER BY due_on LIMIT 1`, matterId, today()) ?? null,
    tasks: (await list<{ title: string }>('SELECT title FROM tasks WHERE matter_id = ? AND done = 0 ORDER BY due_on')).map((t) => t.title),
    parties: [`${m.client} (client)`, ...(await list<{ name: string; role: string }>('SELECT name, role FROM parties WHERE matter_id = ?')).map((p) => `${p.name} (${p.role})`)],
    documents: (await list<{ title: string }>('SELECT title FROM documents WHERE matter_id = ?')).map((d) => d.title),
    findings: await list<{ title: string; suggestion: string; severity: Severity }>(`SELECT f.title, f.suggestion, f.severity FROM findings f JOIN documents d ON d.id = f.document_id WHERE d.matter_id = ? AND f.status <> 'dismissed' AND f.severity = 'high'`),
    last_message: (await db.get<{ body: string }>(`SELECT body FROM messages WHERE matter_id = ? AND direction = 'in' ORDER BY created_at DESC LIMIT 1`, matterId))?.body ?? null,
  }
}

export async function nextRef(db: Db) {
  const year = today().slice(0, 4)
  const n = (await db.all<{ ref: string }>('SELECT ref FROM matters WHERE ref LIKE ?', `${year}/%`)).reduce((max, r) => Math.max(max, Number(r.ref.split('/')[1])), 0)
  return `${year}/${String(n + 1).padStart(3, '0')}`
}

/** Queues a message for a partner. It reaches the client's thread as sent only once approved. */
export async function requestMessage(db: Db, user: User, matterId: string, body: string, title: string, runId: string | null = null) {
  return await db.tx(async (db) => {
    const m = await requireMatter(db, user, matterId)
    const message_id = id('msg')
    await insert(db, 'messages', { id: message_id, matter_id: matterId, direction: 'out', author: user.name, body, created_at: now(), status: 'pending' })
    const approval = id('ap')
    await insert(db, 'approvals', { id: approval, run_id: runId, message_id, matter_id: matterId, kind: 'message', title, body, warning: null, status: 'pending', requested_by: user.id, created_at: now() })
    await audit(db, user.id, 'message.request', `Asked for approval to write to the client in ${m.ref}`, matterId)
    return { message_id, approval_id: approval }
  })
}
