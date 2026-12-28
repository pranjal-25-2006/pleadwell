import type { Enquiry, Run, RunStatus, RunStep, User } from '../shared/types.ts'
import { ask, audit, FIRM, requireMatter, VISIBLE, type Ctx } from './context.ts'
import { insert, type Db } from './db.ts'
import { search } from './search.ts'
import { conflictCheck, factsFor, getDocument, nextRef, passagesFor, requestMessage, reviewDocument } from './services.ts'
import { addDays, HttpError, id, now, today } from './util.ts'

interface Bag { enquiry_id?: string; document_id?: string; matter_id?: string; conflicts?: string[]; blocked?: boolean; draft?: string; authorities?: { title: string; citation: string; summary: string }[]; high?: number }
interface StepCtx { ctx: Ctx; user: User; runId: string; bag: Bag }
/**
 * A step does its slow work first (reading, calling a model) and returns what to write.
 * The engine then commits `save`, the step's result and the bag in one transaction, so a crash
 * between steps can never leave half a step behind or run a finished one twice.
 */
interface StepResult { output: string; bag?: Partial<Bag>; save?: (db: Db) => Promise<unknown>; wait?: boolean }
interface Step { key: string; label: string; run: (s: StepCtx) => Promise<StepResult> }
interface Workflow { id: string; name: string; description: string; needs: 'enquiry' | 'document' | 'matter'; steps: Step[]; onReject?: (s: StepCtx, db: Db) => Promise<unknown> }

const enquiryOf = async (s: StepCtx, db = s.ctx.db) => (await db.get<Enquiry>('SELECT * FROM enquiries WHERE id = ?', s.bag.enquiry_id!))!
async function approval(db: Db, s: StepCtx, kind: 'engagement' | 'brief', title: string, body: string, warning: string | null = null) {
  await insert(db, 'approvals', { id: id('ap'), run_id: s.runId, message_id: null, matter_id: s.bag.matter_id ?? null, kind, title, body, warning, status: 'pending', requested_by: s.user.id, created_at: now() })
}

export const WORKFLOWS: Workflow[] = [
  {
    id: 'intake', name: 'Open a new matter', needs: 'enquiry', description: 'Checks for conflicts, drafts the engagement letter and opens the file once a partner agrees.',
    onReject: (s, db) => db.run(`UPDATE enquiries SET status = 'declined' WHERE id = ?`, s.bag.enquiry_id!),
    steps: [
      { key: 'conflicts', label: 'Check for conflicts', run: async (s) => {
        const e = await enquiryOf(s)
        const found = await conflictCheck(s.ctx.db, s.user, e.name, e.adverse)
        return { output: found.length ? found.map((f) => f.text).join('. ') + '.' : `No match for ${e.name}${e.adverse ? ` or ${e.adverse}` : ''} on any matter.`,
          bag: { conflicts: found.map((f) => f.text), blocked: found.some((f) => f.level === 'conflict') }, save: (db) => db.run(`UPDATE enquiries SET status = 'processing' WHERE id = ?`, e.id) }
      } },
      { key: 'letter', label: 'Draft the engagement letter', run: async (s) => {
        const e = await enquiryOf(s)
        const { value, note } = await ask(s.ctx, (ai) => ai.draft('engagement_letter', { today: today(), firm: FIRM, lawyer: s.user.name, client: e.name, matter: `${e.name}: ${e.practice}`, practice: e.practice, summary: e.details, parties: e.adverse ? [`${e.adverse} (opposing party)`] : [] }))
        return { output: ['Letter drafted. The fee terms are left blank for the partner.', note].filter(Boolean).join(' '), bag: { draft: value } }
      } },
      { key: 'approve', label: 'Partner approves', run: async (s) => ({ output: 'Waiting for a partner.', wait: true,
        save: async (db) => approval(db, s, 'engagement', `Act for ${(await enquiryOf(s, db)).name}`, s.bag.draft!, s.bag.conflicts?.length ? `${s.bag.blocked ? 'Conflict found' : 'Check first'}. ${s.bag.conflicts.join('. ')}.` : null) }) },
      { key: 'open', label: 'Open the matter', run: async (s) => {
        const e = await enquiryOf(s)
        const matter_id = id('m'), ref = await nextRef(s.ctx.db)
        return { output: `Opened ${ref} and filed the engagement letter.`, bag: { matter_id }, save: async (db) => {
          const known = await db.get<{ id: string }>('SELECT id FROM clients WHERE lower(email) = lower(?)', e.email)
          const client_id = known?.id ?? id('c')
          if (!known) await insert(db, 'clients', { id: client_id, name: e.name, email: e.email, phone: e.phone })
          await insert(db, 'matters', { id: matter_id, ref, title: e.adverse ? `${e.name} v. ${e.adverse}` : `${e.name}: ${e.practice}`, client_id, practice: e.practice, stage: 'intake', court: null, case_no: null, lead_id: s.user.id, restricted: 0, summary: e.details, opened_on: today(), closed_on: null })
          await insert(db, 'matter_members', { matter_id, user_id: s.user.id })
          if (e.adverse) await insert(db, 'parties', { id: id('p'), matter_id, name: e.adverse, role: 'opposing party' })
          await insert(db, 'documents', { id: id('d'), matter_id, title: 'Engagement letter', kind: 'letter', body: s.bag.draft!, created_at: now() })
          await db.run(`UPDATE enquiries SET status = 'opened', matter_id = ? WHERE id = ?`, matter_id, e.id)
          await db.run('UPDATE runs SET matter_id = ? WHERE id = ?', matter_id, s.runId)
          await audit(db, s.user.id, 'matter.open', `Opened ${ref} for ${e.name}`, matter_id)
        } }
      } },
      { key: 'tasks', label: 'Set the first tasks', run: async (s) => {
        const list: [string, number][] = [['Complete fee terms and send engagement letter', 1], ['Collect identity and authority documents from client', 3], ['Work out limitation dates', 2]]
        return { output: `${list.length} tasks added.`, save: (db) => insert(db, 'tasks', list.map(([title, n]) => ({ id: id('t'), matter_id: s.bag.matter_id!, title, assignee_id: s.user.id, due_on: addDays(today(), n) }))) }
      } },
    ],
  },
  {
    id: 'contract', name: 'Review a contract', needs: 'document', description: 'Reads the contract against the playbook, sets tasks for the serious points and drafts a note to the client.',
    steps: [
      { key: 'review', label: 'Read against the playbook', run: async (s) => {
        const r = await reviewDocument(s.ctx, s.user, s.bag.document_id!)
        const high = r.kept.filter((f) => f.severity === 'high').length
        return { output: `${r.kept.length} findings, ${high} high risk.`, bag: { high }, save: r.save }
      } },
      { key: 'tasks', label: 'Set tasks for serious points', run: async (s) => {
        const doc = await getDocument(s.ctx.db, s.user, s.bag.document_id!)
        const have = new Set((await s.ctx.db.all<{ title: string }>('SELECT title FROM tasks WHERE matter_id = ? AND done = 0', doc.matter_id)).map((t) => t.title))
        const add = doc.findings.filter((f) => f.severity === 'high' && f.status === 'open').map((f) => `Renegotiate: ${f.title.toLowerCase()}`).filter((t) => !have.has(t))
        return { output: add.length ? `${add.length} task${add.length > 1 ? 's' : ''} added.` : 'Nothing new to add.', save: async (db) => { if (add.length) await insert(db, 'tasks', add.map((title) => ({ id: id('t'), matter_id: doc.matter_id, title, assignee_id: s.user.id, due_on: addDays(today(), 3) }))) } }
      } },
      { key: 'note', label: 'Draft a note to the client', run: async (s) => {
        const doc = await getDocument(s.ctx.db, s.user, s.bag.document_id!)
        const top = doc.findings.filter((f) => f.status !== 'dismissed' && f.severity !== 'low').slice(0, 5)
        const { value, note } = await ask(s.ctx, async (ai) => ai.draft('review_note', { ...(await factsFor(s.ctx.db, doc.matter_id)), documents: [doc.title], findings: top }))
        return { output: ['Note drafted.', note].filter(Boolean).join(' '), bag: { draft: value } }
      } },
      { key: 'approve', label: 'Partner approves', run: async (s) => ({ output: 'Waiting for a partner.', wait: true, save: async (db) => requestMessage(db, s.user, s.bag.matter_id!, s.bag.draft!, `Review note on ${(await getDocument(db, s.user, s.bag.document_id!)).title}`, s.runId) }) },
      { key: 'sent', label: 'Record the note as sent', run: async () => ({ output: 'Note added to the client’s thread.' }) },
    ],
  },
  {
    id: 'hearing', name: 'Prepare for a hearing', needs: 'matter', description: 'Gathers the file, finds the authorities that matter and drafts the brief.',
    steps: [
      { key: 'gather', label: 'Gather the file', run: async (s) => {
        const f = await factsFor(s.ctx.db, s.bag.matter_id!)
        return { output: `${f.documents!.length} documents, ${f.parties!.length} parties, ${f.tasks!.length} open tasks. ${f.next ? `Listed on ${f.next.due_on}.` : 'No hearing date is fixed.'}` }
      } },
      { key: 'law', label: 'Find the authorities', run: async (s) => {
        const f = await factsFor(s.ctx.db, s.bag.matter_id!)
        const law = (await passagesFor(s.ctx.db, s.user, s.bag.matter_id!)).filter((p) => p.kind === 'authority')
        const { hits } = search(law, `${f.practice} ${f.summary}`, 5)
        return { output: hits.length ? hits.map((h) => h.title).join('; ') + '.' : 'No authority in the library fits this matter.', bag: { authorities: hits.map((h) => ({ title: h.title, citation: h.detail, summary: h.text })) } }
      } },
      { key: 'brief', label: 'Draft the brief', run: async (s) => {
        const { value, note } = await ask(s.ctx, async (ai) => ai.draft('hearing_brief', { ...(await factsFor(s.ctx.db, s.bag.matter_id!)), last_message: null, authorities: s.bag.authorities ?? [] }))
        return { output: ['Brief drafted.', note].filter(Boolean).join(' '), bag: { draft: value } }
      } },
      { key: 'approve', label: 'Partner approves', run: async (s) => ({ output: 'Waiting for a partner.', wait: true, save: async (db) => approval(db, s, 'brief', `Hearing brief: ${(await requireMatter(db, s.user, s.bag.matter_id!)).title}`, s.bag.draft!) }) },
      { key: 'file', label: 'File the brief', run: async (s) => ({ output: 'Brief filed under documents.', save: (db) => insert(db, 'documents', { id: id('d'), matter_id: s.bag.matter_id!, title: `Hearing brief, ${today()}`, kind: 'brief', body: s.bag.draft!, created_at: now() }) }) },
    ],
  },
]
const find = (wid: string) => WORKFLOWS.find((w) => w.id === wid)
const userById = async (db: Db, uid: string) => (await db.get<User>('SELECT id, name, email, role FROM users WHERE id = ?', uid))!

export async function startRun(ctx: Ctx, user: User, workflow: string, target: string): Promise<string> {
  const w = find(workflow)
  if (!w) throw new HttpError(404, 'That workflow does not exist')
  const { db } = ctx
  let bag: Bag, title: string, matter_id: string | null = null
  if (w.needs === 'enquiry') {
    const e = await db.get<Enquiry>('SELECT * FROM enquiries WHERE id = ?', target)
    if (!e) throw new HttpError(404, 'That enquiry was not found')
    if (e.status !== 'new') throw new HttpError(409, 'This enquiry is already being handled')
    bag = { enquiry_id: e.id }; title = `${w.name}: ${e.name}`
  } else if (w.needs === 'document') {
    const d = await getDocument(db, user, target)
    bag = { document_id: d.id, matter_id: d.matter_id }; title = `${w.name}: ${d.title}`; matter_id = d.matter_id
  } else {
    const m = await requireMatter(db, user, target)
    bag = { matter_id: m.id }; title = `${w.name}: ${m.title}`; matter_id = m.id
  }
  const runId = id('run')
  await db.tx(async (db) => {
    await db.lock('runs')
    const open = (await db.all<{ context: string }>(`SELECT context FROM runs WHERE workflow = ? AND status IN ('running','waiting')`, w.id)).some((r) => { const b = JSON.parse(r.context) as Bag; return bag.document_id ? b.document_id === bag.document_id : bag.enquiry_id ? b.enquiry_id === bag.enquiry_id : b.matter_id === bag.matter_id })
    if (open) throw new HttpError(409, 'This workflow is already open for that item')
    await insert(db, 'runs', { id: runId, workflow: w.id, title, matter_id, status: 'running', context: JSON.stringify(bag), started_by: user.id, started_at: now() })
    await insert(db, 'run_steps', w.steps.map((s, idx) => ({ run_id: runId, idx, key: s.key, label: s.label, status: 'todo' })))
    await audit(db, user.id, 'workflow.start', `Started ${title}`, matter_id)
  })
  await advance(ctx, runId)
  return runId
}

const active = new Set<string>()
/** Runs steps until the workflow finishes, fails or has to wait for a person. */
export async function advance(ctx: Ctx, runId: string) {
  if (active.has(runId)) return
  active.add(runId)
  const { db } = ctx
  try {
    for (;;) {
      const run = (await db.get<{ workflow: string; status: RunStatus; context: string; started_by: string }>('SELECT * FROM runs WHERE id = ?', runId))!
      if (run.status !== 'running') return
      const next = await db.get<{ idx: number }>(`SELECT idx FROM run_steps WHERE run_id = ? AND status = 'todo' ORDER BY idx LIMIT 1`, runId)
      if (!next) { await db.run(`UPDATE runs SET status = 'done', finished_at = ? WHERE id = ?`, now(), runId); return }
      const bag = JSON.parse(run.context) as Bag
      try {
        const r = await find(run.workflow)!.steps[next.idx]!.run({ ctx, user: await userById(db, run.started_by), runId, bag })
        await db.tx(async (db) => {
          // Claim the step first. If another copy of the server got here before us, its result stands.
          if (!await db.run(`UPDATE run_steps SET status = ?, output = ?, at = ? WHERE run_id = ? AND idx = ? AND status = 'todo'`, r.wait ? 'waiting' : 'done', r.output, now(), runId, next.idx)) return
          await r.save?.(db)
          await db.run('UPDATE runs SET context = ?, status = ? WHERE id = ?', JSON.stringify({ ...bag, ...r.bag }), r.wait ? 'waiting' : 'running', runId)
        })
        if (r.wait) return
      } catch (e) {
        ctx.log?.(`Workflow ${runId} step ${next.idx} failed: ${e instanceof Error ? e.stack : e}`)
        const mine = await db.run(`UPDATE run_steps SET status = 'failed', output = ?, at = ? WHERE run_id = ? AND idx = ? AND status = 'todo'`, e instanceof HttpError ? e.message : 'This step could not be completed. Try again.', now(), runId, next.idx)
        if (mine) await db.run(`UPDATE runs SET status = 'failed' WHERE id = ?`, runId)
        return
      }
    }
  } finally { active.delete(runId) }
}

export async function retryRun(ctx: Ctx, user: User, runId: string) {
  const run = await getRun(ctx.db, user, runId)
  if (run.status !== 'failed') throw new HttpError(409, 'Only a failed workflow can be retried')
  await ctx.db.tx(async (db) => {
    await db.run(`UPDATE run_steps SET status = 'todo', output = NULL, at = NULL WHERE run_id = ? AND status = 'failed'`, runId)
    await db.run(`UPDATE runs SET status = 'running' WHERE id = ?`, runId)
  })
  await advance(ctx, runId)
}
/** After a restart, picks up whatever was mid-flight. */
export async function recover(ctx: Ctx) {
  for (const r of await ctx.db.all<{ id: string }>(`SELECT id FROM runs WHERE status = 'running'`)) await advance(ctx, r.id)
}

export async function decide(ctx: Ctx, user: User, approvalId: string, approve: boolean, body: string | null, note: string | null) {
  if (user.role !== 'partner') throw new HttpError(403, 'Only a partner can decide this')
  const { db } = ctx
  const runId = await db.tx(async (db) => {
    const a = await db.get<{ id: string; run_id: string | null; message_id: string | null; matter_id: string | null; kind: string; title: string; status: string; body: string }>(
      `SELECT a.* FROM approvals a LEFT JOIN matters m ON m.id = a.matter_id WHERE a.id = ? AND (a.matter_id IS NULL OR ${VISIBLE})`, approvalId, user.id)
    if (!a) throw new HttpError(404, 'That request was not found')
    if (a.status !== 'pending') throw new HttpError(409, 'Someone has already decided this')
    const text = approve && body?.trim() ? body.trim() : a.body
    if (!await db.run(`UPDATE approvals SET status = ?, body = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ? AND status = 'pending'`, approve ? 'approved' : 'rejected', text, user.id, now(), note, a.id)) throw new HttpError(409, 'Someone has already decided this')
    if (a.message_id) await db.run('UPDATE messages SET status = ?, body = ?, created_at = ? WHERE id = ?', approve ? 'sent' : 'rejected', text, now(), a.message_id)
    await audit(db, user.id, approve ? 'approval.approve' : 'approval.reject', `${approve ? 'Approved' : 'Rejected'} “${a.title}”${text !== a.body ? ' after editing it' : ''}${note ? `. Note: ${note}` : ''}`, a.matter_id)
    if (!a.run_id) return null
    const run = (await db.get<{ workflow: string; context: string; started_by: string }>('SELECT * FROM runs WHERE id = ?', a.run_id))!
    const bag = { ...(JSON.parse(run.context) as Bag), draft: text }
    await db.run(`UPDATE run_steps SET status = 'done', output = ?, at = ? WHERE run_id = ? AND status = 'waiting'`, `${approve ? 'Approved' : 'Rejected'} by ${user.name}.${note ? ` ${note}` : ''}`, now(), a.run_id)
    if (approve) await db.run(`UPDATE runs SET status = 'running', context = ? WHERE id = ?`, JSON.stringify(bag), a.run_id)
    else {
      await db.run(`UPDATE run_steps SET status = 'skipped' WHERE run_id = ? AND status = 'todo'`, a.run_id)
      await db.run(`UPDATE runs SET status = 'rejected', finished_at = ? WHERE id = ?`, now(), a.run_id)
      await find(run.workflow)!.onReject?.({ ctx, user: await userById(db, run.started_by), runId: a.run_id, bag }, db)
    }
    return approve ? a.run_id : null
  })
  if (runId) await advance(ctx, runId)
}

export async function listRuns(db: Db, user: User, matterId: string | null = null, limit = 40): Promise<Run[]> {
  const runs = await db.all<Omit<Run, 'steps'>>(`SELECT r.id, r.workflow, r.title, r.matter_id, r.status, u.name AS started_by, r.started_at, r.finished_at FROM runs r JOIN users u ON u.id = r.started_by LEFT JOIN matters m ON m.id = r.matter_id
    WHERE (r.matter_id IS NULL OR ${VISIBLE}) ${matterId ? 'AND r.matter_id = ?' : ''} ORDER BY r.started_at DESC LIMIT ${limit}`, ...(matterId ? [user.id, matterId] : [user.id]))
  if (!runs.length) return []
  const steps = await db.all<RunStep & { run_id: string }>(`SELECT run_id, idx, key, label, status, output, at FROM run_steps WHERE run_id IN (${runs.map(() => '?').join(',')}) ORDER BY idx`, ...runs.map((r) => r.id))
  return runs.map((r) => ({ ...r, steps: steps.filter((s) => s.run_id === r.id).map(({ run_id: _, ...s }) => s) }))
}
export async function getRun(db: Db, user: User, runId: string): Promise<Run> {
  const r = (await listRuns(db, user, null, 1000)).find((x) => x.id === runId)
  if (!r) throw new HttpError(404, 'That workflow was not found')
  return r
}
