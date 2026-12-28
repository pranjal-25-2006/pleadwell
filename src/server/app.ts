import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { z } from 'zod'
import { STAGES, type Approval, type Authority, type Deadline, type DocRow, type Enquiry, type MatterFull, type MatterRow, type Message, type Overview, type ResearchRow, type SearchHit, type Stage, type Task, type ThreadRow, type User } from '../shared/types.ts'
import { ask, audit, requireMatter, verifyAudit, VISIBLE, type Ctx } from './context.ts'
import { insert, tx } from './db.ts'
import { RULES } from './deadlines.ts'
import { search } from './search.ts'
import { conflictCheck, DOC_SELECT, factsFor, getDocument, MATTER_SELECT, passagesFor, requestMessage, research, reviewDocument } from './services.ts'
import { addDays, checkPassword, daysBetween, hash, hashPassword, HttpError, id, now, today, token } from './util.ts'
import { decide, getRun, listRuns, retryRun, startRun, WORKFLOWS } from './workflows.ts'

export interface AppOptions extends Ctx {
  /** Turns an uploaded PDF or DOCX into text. Left out in the browser demo, which accepts text only. */
  extract?: (file: File) => Promise<string>
  /** The browser demo has no login: it says who is acting. Never set on a server. */
  actAs?: () => string
  secureCookies?: boolean
  /** The caller's address, used for rate limits. */
  address?: (c: Context) => string
}
type Env = { Variables: { user: User } }

const COOKIE = 'pleadwell_session'
const DAY = 86400000
const MAX_TEXT = 400_000
const text = (max: number) => z.string().trim().min(1, 'This is required').max(max)
const day = z.iso.date('Use a real date')
const optionalDay = day.nullable().optional().transform((v) => v ?? null)

/** Sliding window counter. In memory, so it resets on restart and is per process. */
function limiter(max: number, windowMs: number) {
  const seen = new Map<string, number[]>()
  return (key: string) => {
    const t = Date.now()
    const recent = (seen.get(key) ?? []).filter((x) => t - x < windowMs)
    if (recent.length >= max) throw new HttpError(429, 'Too many attempts. Wait a few minutes and try again.')
    recent.push(t)
    if (seen.size > 5000) seen.clear()
    seen.set(key, recent)
  }
}

export function createApp(opts: AppOptions) {
  const { db } = opts
  const ctx: Ctx = opts
  const app = new Hono<Env>()
  const loginLimit = limiter(10, 15 * 60000), enquiryLimit = limiter(5, 60 * 60000), aiLimit = limiter(60, 60 * 60000)
  const address = (c: Context) => opts.address?.(c) ?? 'local'
  const dummyHash = hashPassword(token())

  async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
    const raw = await c.req.json().catch(() => { throw new HttpError(400, 'The request was not valid JSON') })
    const r = schema.safeParse(raw)
    if (!r.success) { const i = r.error.issues[0]!; throw new HttpError(422, `${i.path.join('.') || 'request'}: ${i.message}`) }
    return r.data
  }
  const partnerOnly = (u: User) => { if (u.role !== 'partner') throw new HttpError(403, 'Only a partner can do this') }

  app.onError((e, c) => {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status)
    if (e instanceof HTTPException) return c.json({ error: e.message }, e.status)
    ctx.log?.(e.stack ?? String(e))
    return c.json({ error: 'Something went wrong on our side' }, 500)
  })
  app.use('*', secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], fontSrc: ["'self'"], imgSrc: ["'self'", 'data:'], frameAncestors: ["'none'"], objectSrc: ["'none'"], baseUri: ["'self'"] } }))

  const api = new Hono<Env>()
  // Browsers send Origin on every cross-site write. With SameSite=Lax cookies this closes CSRF twice over.
  api.use('*', async (c, next) => {
    const origin = c.req.header('origin')
    if (!opts.actAs && c.req.method !== 'GET' && origin && new URL(origin).host !== c.req.header('host')) throw new HttpError(403, 'Requests from other sites are not accepted')
    c.header('Cache-Control', 'no-store')
    await next()
  })

  // ---- Open to anyone
  api.get('/health', (c) => { db.get('SELECT 1'); return c.json({ ok: true, engine: ctx.ai.engine }) })
  api.post('/login', async (c) => {
    const { email, password } = await body(c, z.object({ email: text(200), password: z.string().min(1).max(200) }))
    loginLimit(`${address(c)}|${email.toLowerCase()}`)
    const u = db.get<User & { password_hash: string }>('SELECT * FROM users WHERE lower(email) = lower(?)', email)
    // Hash even when the address is unknown, so timing does not reveal who has an account
    if (!checkPassword(password, u?.password_hash ?? dummyHash) || !u) throw new HttpError(401, 'That email and password do not match')
    const t = token()
    db.run('DELETE FROM sessions WHERE expires_at < ?', now())
    insert(db, 'sessions', { token_hash: hash(t), user_id: u.id, expires_at: new Date(Date.now() + 7 * DAY).toISOString() })
    setCookie(c, COOKIE, t, { httpOnly: true, sameSite: 'Lax', secure: opts.secureCookies ?? false, path: '/', maxAge: 7 * 86400 })
    audit(db, u.id, 'login', 'Signed in')
    return c.json({ user: { id: u.id, name: u.name, email: u.email, role: u.role } })
  })
  api.post('/public/enquiries', async (c) => {
    enquiryLimit(address(c))
    const e = await body(c, z.object({ name: text(120), email: z.email('Enter a valid email address').max(200), phone: z.string().trim().max(40).default(''), adverse: z.string().trim().max(120).default(''), practice: text(60), details: text(4000) }))
    insert(db, 'enquiries', { id: id('e'), ...e, status: 'new', matter_id: null, created_at: now() })
    audit(db, null, 'enquiry.new', `Enquiry from ${e.name}`)
    return c.json({ ok: true }, 201)
  })

  // ---- Everything below needs a signed-in user
  api.use('*', async (c, next) => {
    let user: User | undefined
    if (opts.actAs) user = db.get<User>('SELECT id, name, email, role FROM users WHERE id = ?', opts.actAs())
    else {
      const t = getCookie(c, COOKIE)
      if (t) user = db.get<User>('SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?', hash(t), now())
    }
    if (!user) throw new HttpError(401, 'Sign in to continue')
    c.set('user', user)
    await next()
  })
  api.post('/logout', (c) => {
    const t = getCookie(c, COOKIE)
    if (t) db.run('DELETE FROM sessions WHERE token_hash = ?', hash(t))
    deleteCookie(c, COOKIE, { path: '/' })
    return c.json({ ok: true })
  })
  api.get('/me', (c) => c.json({ user: c.get('user'), engine: ctx.ai.engine, users: db.all<User>('SELECT id, name, email, role FROM users ORDER BY role DESC, name') }))

  const pendingApprovals = (u: User) => db.all<Approval>(`SELECT a.id, a.run_id, a.matter_id, m.title AS matter, a.kind, a.title, a.body, a.warning, a.status, r.name AS requested_by, d.name AS decided_by, a.decided_at, a.note, a.created_at
    FROM approvals a LEFT JOIN matters m ON m.id = a.matter_id JOIN users r ON r.id = a.requested_by LEFT JOIN users d ON d.id = a.decided_by
    WHERE (a.matter_id IS NULL OR ${VISIBLE}) ORDER BY a.status = 'pending' DESC, COALESCE(a.decided_at, a.created_at) DESC LIMIT 100`, u.id)

  api.get('/overview', (c) => {
    const u = c.get('user'), t = today()
    const one = (sql: string, ...p: (string | number)[]) => db.get<{ n: number }>(sql, ...p)!.n
    const docket = db.all<Deadline>(`SELECT d.*, m.title AS matter, m.ref FROM deadlines d JOIN matters m ON m.id = d.matter_id WHERE d.done = 0 AND d.due_on <= ? AND m.stage <> 'closed' AND ${VISIBLE} ORDER BY d.due_on, d.kind`, addDays(t, 13), u.id)
    const attention: Overview['attention'] = []
    for (const m of db.all<MatterRow>(`${MATTER_SELECT} WHERE m.stage <> 'closed' AND ${VISIBLE} ORDER BY m.ref`, u.id)) {
      const add = (reason: string) => attention.push({ matter_id: m.id, matter: m.title, ref: m.ref, reason })
      const waiting = db.get<{ created_at: string; direction: string }>(`SELECT created_at, direction FROM messages WHERE matter_id = ? AND status <> 'rejected' ORDER BY created_at DESC LIMIT 1`, m.id)
      const late = one('SELECT COUNT(*) AS n FROM tasks WHERE matter_id = ? AND done = 0 AND due_on < ?', m.id, t)
      if (m.next_date && m.next_date < t) add(`Past due: ${m.next_title}`)
      else if (waiting?.direction === 'in') { const n = daysBetween(waiting.created_at.slice(0, 10), t); add(n > 0 ? `Client has waited ${n} day${n > 1 ? 's' : ''} for a reply` : 'Client wrote today') }
      else if (late) add(`${late} task${late > 1 ? 's' : ''} overdue`)
      else if (m.high_risks) add(`${m.high_risks} serious point${m.high_risks > 1 ? 's' : ''} open in documents`)
      else if (!m.next_date) add('No next date is set')
    }
    const out: Overview = {
      today: t, docket, attention, approvals: pendingApprovals(u).filter((a) => a.status === 'pending').length,
      counts: {
        matters: one(`SELECT COUNT(*) AS n FROM matters m WHERE m.stage <> 'closed' AND ${VISIBLE}`, u.id), documents: one(`SELECT COUNT(*) AS n FROM documents d JOIN matters m ON m.id = d.matter_id WHERE ${VISIBLE}`, u.id),
        unreviewed: one(`SELECT COUNT(*) AS n FROM documents d JOIN matters m ON m.id = d.matter_id WHERE d.kind = 'contract' AND d.reviewed_at IS NULL AND ${VISIBLE}`, u.id), enquiries: one(`SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'`),
      },
      stages: STAGES.map((stage) => ({ stage, n: one(`SELECT COUNT(*) AS n FROM matters m WHERE m.stage = ? AND ${VISIBLE}`, stage, u.id) })),
      runs: listRuns(db, u, null, 4),
      my_tasks: db.all(`SELECT t.*, u.name AS assignee, m.ref FROM tasks t JOIN matters m ON m.id = t.matter_id LEFT JOIN users u ON u.id = t.assignee_id WHERE t.done = 0 AND t.assignee_id = ? AND ${VISIBLE} ORDER BY t.due_on IS NULL, t.due_on LIMIT 8`, u.id, u.id),
    }
    return c.json(out)
  })

  api.get('/search', (c) => {
    const u = c.get('user'), q = (c.req.query('q') ?? '').trim().slice(0, 200)
    if (q.length < 2) return c.json([])
    const like = `%${q.replace(/[\\%_]/g, (x) => '\\' + x)}%`
    const hits: SearchHit[] = db.all<MatterRow>(`${MATTER_SELECT} WHERE ${VISIBLE} AND (m.title LIKE ? ESCAPE '\\' OR m.ref LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR m.case_no LIKE ? ESCAPE '\\') LIMIT 5`, u.id, like, like, like, like).map((m) => ({ kind: 'matter', id: m.id, title: m.title, detail: `${m.ref}, ${m.practice}` }))
    const seen = new Set<string>()
    for (const h of search(passagesFor(db, u, null), q, 12).hits) if (!seen.has(h.ref_id)) { seen.add(h.ref_id); hits.push({ kind: h.kind, id: h.ref_id, title: h.title, detail: h.detail }) }
    return c.json(hits.slice(0, 10))
  })

  // ---- Matters
  api.get('/matters', (c) => c.json(db.all<MatterRow>(`${MATTER_SELECT} WHERE ${VISIBLE} ORDER BY m.stage = 'closed', next_date IS NULL, next_date`, c.get('user').id)))
  api.get('/matters/:id', (c) => {
    const u = c.get('user'), mid = requireMatter(db, u, c.req.param('id')).id
    const m = db.get<MatterRow>(`${MATTER_SELECT} WHERE m.id = ?`, mid)!
    const full: MatterFull = {
      ...m, team: db.all('SELECT u.id, u.name, u.email, u.role FROM matter_members mm JOIN users u ON u.id = mm.user_id WHERE mm.matter_id = ? ORDER BY u.role DESC, u.name', mid),
      parties: db.all('SELECT id, name, role FROM parties WHERE matter_id = ?', mid), deadlines: db.all('SELECT * FROM deadlines WHERE matter_id = ? ORDER BY done, due_on', mid),
      tasks: db.all('SELECT t.*, u.name AS assignee FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.matter_id = ? ORDER BY t.done, t.due_on IS NULL, t.due_on', mid),
      documents: db.all(`${DOC_SELECT} WHERE d.matter_id = ? ORDER BY d.created_at DESC`, mid), messages: db.all('SELECT id, matter_id, direction, author, body, created_at, status FROM messages WHERE matter_id = ? ORDER BY created_at', mid),
      runs: listRuns(db, u, mid), activity: db.all('SELECT a.id, a.at, u.name AS user, a.action, a.detail FROM audit a LEFT JOIN users u ON u.id = a.user_id WHERE a.matter_id = ? ORDER BY a.id DESC LIMIT 30', mid),
    }
    return c.json(full)
  })
  api.patch('/matters/:id', async (c) => {
    const u = c.get('user'), m = requireMatter(db, u, c.req.param('id'))
    const p = await body(c, z.object({ stage: z.enum(STAGES).optional(), court: z.string().trim().max(200).nullable().optional(), case_no: z.string().trim().max(100).nullable().optional(), restricted: z.boolean().optional() }))
    if (p.stage === 'closed' || p.restricted !== undefined) partnerOnly(u)
    tx(db, () => {
      if (p.stage) {
        const was = db.get<{ stage: Stage }>('SELECT stage FROM matters WHERE id = ?', m.id)!.stage
        if (was !== p.stage) { db.run('UPDATE matters SET stage = ? WHERE id = ?', p.stage, m.id); audit(db, u.id, 'matter.stage', `Moved ${m.ref} from ${was} to ${p.stage}`, m.id) }
      }
      if (p.court !== undefined) db.run('UPDATE matters SET court = ? WHERE id = ?', p.court, m.id)
      if (p.case_no !== undefined) db.run('UPDATE matters SET case_no = ? WHERE id = ?', p.case_no, m.id)
      if (p.restricted !== undefined) {
        // Whoever puts up the wall must end up inside it
        if (p.restricted) db.run('INSERT OR IGNORE INTO matter_members (matter_id, user_id) VALUES (?, ?)', m.id, u.id)
        db.run('UPDATE matters SET restricted = ? WHERE id = ?', p.restricted ? 1 : 0, m.id)
        audit(db, u.id, 'matter.wall', `${p.restricted ? 'Restricted' : 'Unrestricted'} ${m.ref}`, m.id)
      }
    })
    return c.json({ ok: true })
  })
  api.put('/matters/:id/team', async (c) => {
    const u = c.get('user'), m = requireMatter(db, u, c.req.param('id')); partnerOnly(u)
    const { user_ids } = await body(c, z.object({ user_ids: z.array(z.string()).min(1).max(50) }))
    const lead = db.get<{ lead_id: string }>('SELECT lead_id FROM matters WHERE id = ?', m.id)!.lead_id
    const known = new Set(db.all<{ id: string }>('SELECT id FROM users').map((x) => x.id))
    const ids = [...new Set([lead, ...user_ids])]
    if (ids.some((x) => !known.has(x))) throw new HttpError(422, 'user_ids: unknown person')
    tx(db, () => {
      db.run('DELETE FROM matter_members WHERE matter_id = ?', m.id)
      ids.forEach((user_id) => insert(db, 'matter_members', { matter_id: m.id, user_id }))
      audit(db, u.id, 'matter.team', `Changed the team on ${m.ref}`, m.id)
    })
    return c.json({ ok: true })
  })

  // ---- Deadlines and tasks
  api.get('/deadline-rules', (c) => c.json(RULES.map(({ id, label, trigger }) => ({ id, label, trigger }))))
  api.post('/deadline-rules/:id', async (c) => {
    const r = RULES.find((x) => x.id === c.req.param('id'))
    if (!r) throw new HttpError(404, 'That rule does not exist')
    return c.json(r.compute((await body(c, z.object({ from: day }))).from))
  })
  api.post('/matters/:id/deadlines', async (c) => {
    const u = c.get('user'), m = requireMatter(db, u, c.req.param('id'))
    const d = await body(c, z.union([z.object({ rule: z.string(), from: day }), z.object({ title: text(200), due_on: day, kind: z.enum(['hearing', 'filing', 'limitation', 'internal']) })]))
    const rows = 'rule' in d ? RULES.find((r) => r.id === d.rule)?.compute(d.from) : [{ ...d, basis: null }]
    if (!rows) throw new HttpError(422, 'rule: unknown rule')
    tx(db, () => rows.forEach((r) => { insert(db, 'deadlines', { id: id('dl'), matter_id: m.id, title: r.title, due_on: r.due_on, kind: r.kind, basis: r.basis }); audit(db, u.id, 'deadline.add', `Added “${r.title}” for ${r.due_on}`, m.id) }))
    return c.json({ added: rows.length }, 201)
  })
  api.post('/matters/:id/tasks', async (c) => {
    const u = c.get('user'), m = requireMatter(db, u, c.req.param('id'))
    const t = await body(c, z.object({ title: text(200), assignee_id: z.string().nullable().default(null), due_on: optionalDay }))
    if (t.assignee_id && !db.get('SELECT 1 FROM users WHERE id = ?', t.assignee_id)) throw new HttpError(422, 'assignee_id: unknown person')
    const tid = id('t')
    insert(db, 'tasks', { id: tid, matter_id: m.id, ...t })
    return c.json({ id: tid }, 201)
  })
  for (const [path, table, label] of [['deadlines', 'deadlines', 'deadline'], ['tasks', 'tasks', 'task']] as const) {
    api.patch(`/${path}/:id`, async (c) => {
      const u = c.get('user')
      const row = db.get<Task | Deadline>(`SELECT * FROM ${table} WHERE id = ?`, c.req.param('id'))
      if (!row) throw new HttpError(404, `That ${label} was not found`)
      requireMatter(db, u, row.matter_id)
      const { done } = await body(c, z.object({ done: z.boolean() }))
      tx(db, () => { db.run(`UPDATE ${table} SET done = ? WHERE id = ?`, done ? 1 : 0, row.id); audit(db, u.id, `${label}.${done ? 'done' : 'reopen'}`, `${done ? 'Completed' : 'Reopened'} “${row.title}”`, row.matter_id) })
      return c.json({ ok: true })
    })
  }

  // ---- Documents
  api.get('/documents', (c) => c.json(db.all<DocRow>(`${DOC_SELECT} WHERE ${VISIBLE} ORDER BY d.created_at DESC`, c.get('user').id)))
  api.get('/documents/:id', (c) => c.json(getDocument(db, c.get('user'), c.req.param('id'))))
  api.post('/matters/:id/documents', async (c) => {
    const u = c.get('user'), m = requireMatter(db, u, c.req.param('id'))
    let title: string, content: string, kind: string
    const KIND = z.enum(['contract', 'pleading', 'evidence', 'letter', 'brief', 'other'])
    if (c.req.header('content-type')?.includes('multipart/form-data')) {
      if (Number(c.req.header('content-length') ?? 0) > 11_000_000) throw new HttpError(413, 'Files can be up to 10 MB')
      const form = await c.req.formData(), file = form.get('file')
      if (!(file instanceof File)) throw new HttpError(422, 'file: choose a file')
      if (file.size > 10_000_000) throw new HttpError(413, 'Files can be up to 10 MB')
      if (/\.(txt|md)$/i.test(file.name)) content = await file.text()
      else if (/\.(pdf|docx)$/i.test(file.name) && opts.extract) content = await opts.extract(file)
      else throw new HttpError(415, opts.extract ? 'Upload a PDF, DOCX or text file' : 'The demo reads text files only')
      if (!content.trim()) throw new HttpError(422, 'No text was found in that file. A scanned page needs OCR first.')
      if (content.length > MAX_TEXT) throw new HttpError(413, 'That document is too long')
      title = (String(form.get('title') ?? '').trim() || file.name.replace(/\.\w+$/, '')).slice(0, 200)
      const k = KIND.safeParse(form.get('kind')); if (!k.success) throw new HttpError(422, 'kind: choose a type')
      kind = k.data
    } else ({ title, body: content, kind } = await body(c, z.object({ title: text(200), kind: KIND, body: text(MAX_TEXT) })))
    const did = id('d')
    tx(db, () => { insert(db, 'documents', { id: did, matter_id: m.id, title, kind, body: content.replace(/\r\n?/g, '\n'), created_at: now() }); audit(db, u.id, 'document.add', `Added ${title}`, m.id) })
    return c.json({ id: did }, 201)
  })
  api.post('/documents/:id/review', async (c) => {
    const u = c.get('user'); aiLimit(u.id)
    const r = await reviewDocument(ctx, u, c.req.param('id'))
    tx(db, r.save)
    return c.json(getDocument(db, u, c.req.param('id')))
  })
  api.patch('/findings/:id', async (c) => {
    const u = c.get('user')
    const f = db.get<{ id: string; document_id: string; title: string }>('SELECT * FROM findings WHERE id = ?', c.req.param('id'))
    if (!f) throw new HttpError(404, 'That finding was not found')
    const doc = getDocument(db, u, f.document_id)
    const { status } = await body(c, z.object({ status: z.enum(['open', 'accepted', 'dismissed']) }))
    tx(db, () => { db.run('UPDATE findings SET status = ? WHERE id = ?', status, f.id); audit(db, u.id, `finding.${status}`, `Marked “${f.title}” ${status} in ${doc.title}`, doc.matter_id) })
    return c.json({ ok: true })
  })

  // ---- Research
  api.get('/authorities', (c) => c.json(db.all<Authority>('SELECT * FROM authorities ORDER BY kind DESC, year')))
  const researchRows = (u: User) => db.all<Omit<ResearchRow, 'answer'> & { answer: string }>(`SELECT r.id, r.question, r.matter_id, m.title AS matter, r.created_at, r.answer FROM research r LEFT JOIN matters m ON m.id = r.matter_id WHERE r.user_id = ? AND (r.matter_id IS NULL OR ${VISIBLE}) ORDER BY r.created_at DESC LIMIT 30`, u.id, u.id).map((r): ResearchRow => ({ ...r, answer: JSON.parse(r.answer) }))
  api.get('/research', (c) => c.json(researchRows(c.get('user'))))
  api.post('/research', async (c) => {
    const u = c.get('user')
    const q = await body(c, z.object({ question: text(1000), matter_id: z.string().nullable().default(null) }))
    aiLimit(u.id)
    const answer = await research(ctx, u, q.question, q.matter_id)
    const rid = id('r')
    tx(db, () => { insert(db, 'research', { id: rid, user_id: u.id, matter_id: q.matter_id, question: q.question, answer: JSON.stringify(answer), created_at: now() }); audit(db, u.id, 'research', 'Asked a research question', q.matter_id) })
    return c.json(researchRows(u).find((r) => r.id === rid), 201)
  })

  // ---- Client messages
  api.get('/threads', (c) => c.json(db.all<ThreadRow>(`SELECT m.id AS matter_id, m.title AS matter, m.ref, c.name AS client, x.body AS last_body, x.created_at AS last_at, x.direction = 'in' AS needs_reply
    FROM matters m JOIN clients c ON c.id = m.client_id JOIN messages x ON x.id = (SELECT id FROM messages WHERE matter_id = m.id AND status <> 'rejected' ORDER BY created_at DESC LIMIT 1) WHERE ${VISIBLE} ORDER BY needs_reply DESC, x.created_at DESC`, c.get('user').id)))
  api.get('/matters/:id/messages', (c) => c.json(db.all<Message>('SELECT id, matter_id, direction, author, body, created_at, status FROM messages WHERE matter_id = ? ORDER BY created_at', requireMatter(db, c.get('user'), c.req.param('id')).id)))
  api.post('/matters/:id/draft-reply', async (c) => {
    const u = c.get('user'), m = requireMatter(db, u, c.req.param('id')); aiLimit(u.id)
    const { value, engine, note } = await ask(ctx, (ai) => ai.draft('client_reply', factsFor(db, m.id)))
    return c.json({ body: value, engine, note })
  })
  api.post('/matters/:id/messages', async (c) => {
    const u = c.get('user'), m = requireMatter(db, u, c.req.param('id'))
    const { body: b } = await body(c, z.object({ body: text(10000) }))
    return c.json(requestMessage(db, u, m.id, b, `Reply to ${db.get<{ name: string }>('SELECT c.name FROM clients c JOIN matters m ON m.client_id = c.id WHERE m.id = ?', m.id)!.name}`), 201)
  })

  // ---- Enquiries, workflows, approvals
  api.get('/enquiries', (c) => c.json(db.all<Enquiry>(`SELECT * FROM enquiries ORDER BY status = 'new' DESC, created_at DESC LIMIT 100`)))
  api.post('/conflicts', async (c) => { const q = await body(c, z.object({ name: text(120), adverse: z.string().trim().max(120).default('') })); return c.json(conflictCheck(db, c.get('user'), q.name, q.adverse)) })
  api.get('/workflows', (c) => c.json(WORKFLOWS.map((w) => ({ id: w.id, name: w.name, description: w.description, needs: w.needs, steps: w.steps.map((s) => s.label) }))))
  api.get('/runs', (c) => c.json(listRuns(db, c.get('user'))))
  api.post('/runs', async (c) => {
    const u = c.get('user'), r = await body(c, z.object({ workflow: z.string(), target: z.string() })); aiLimit(u.id)
    return c.json(getRun(db, u, await startRun(ctx, u, r.workflow, r.target)), 201)
  })
  api.post('/runs/:id/retry', async (c) => { await retryRun(ctx, c.get('user'), c.req.param('id')); return c.json(getRun(db, c.get('user'), c.req.param('id'))) })
  api.get('/approvals', (c) => c.json(pendingApprovals(c.get('user'))))
  api.post('/approvals/:id', async (c) => {
    const d = await body(c, z.object({ approve: z.boolean(), body: z.string().max(40000).nullable().default(null), note: z.string().trim().max(1000).nullable().default(null) }))
    await decide(ctx, c.get('user'), c.req.param('id'), d.approve, d.body, d.note || null)
    return c.json({ ok: true })
  })

  // ---- Audit
  api.get('/audit', (c) => {
    const u = c.get('user'); partnerOnly(u)
    return c.json({ check: verifyAudit(db), rows: db.all(`SELECT a.id, a.at, u.name AS user, a.action, a.detail FROM audit a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN matters m ON m.id = a.matter_id WHERE (a.matter_id IS NULL OR ${VISIBLE}) ORDER BY a.id DESC LIMIT 200`, u.id) })
  })
  api.all('*', () => { throw new HttpError(404, 'No such endpoint') })
  app.route('/api', api)
  return app
}
