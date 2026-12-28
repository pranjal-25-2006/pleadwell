import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Analytics, Approval, DocFull, Enquiry, MatterFull, MatterRow, Overview, ResearchRow, Run } from '../src/shared/types.ts'
import { rulesAi } from '../src/server/ai/rules.ts'
import { verifyAudit } from '../src/server/context.ts'
import { openNodeDb } from '../src/server/db-node.ts'
import { reseed, seed } from '../src/server/seed.ts'
import { seedHistory } from '../src/server/seed-history.ts'
import { recover } from '../src/server/workflows.ts'
import { setup } from './helpers.ts'

describe('signing in', () => {
  it('refuses requests without a session', async () => {
    const { app } = await setup()
    for (const p of ['/matters', '/documents/d-flat', '/audit', '/overview']) expect((await app.request('/api' + p)).status).toBe(401)
  })
  it('sets a cookie scripts cannot read and stores only its hash', async () => {
    const { app, db } = await setup()
    const res = await app.request('/api/login', { method: 'POST', body: JSON.stringify({ email: 'anika@marloweiyer.example', password: 'pleadwell-demo' }) })
    const cookie = res.headers.get('set-cookie')!
    expect(cookie).toMatch(/HttpOnly/); expect(cookie).toMatch(/SameSite=Lax/)
    expect((await db.get<{ token_hash: string }>('SELECT * FROM sessions'))!.token_hash).not.toBe(cookie.match(/=(\w+);/)![1])
  })
  it('stops guessing after ten tries', async () => {
    const { app } = await setup()
    const go = () => app.request('/api/login', { method: 'POST', body: JSON.stringify({ email: 'anika@marloweiyer.example', password: 'nope' }) })
    for (let i = 0; i < 10; i++) expect((await go()).status).toBe(401)
    expect((await go()).status).toBe(429)
  })
  it('ends the session on sign out', async () => {
    const { login } = await setup(); const a = await login('anika')
    await a.post('/logout'); expect((await a.get('/me')).status).toBe(401)
  })
  it('refuses writes that come from another site', async () => {
    const { app, login } = await setup(); const a = await login('anika')
    const res = await app.request('http://localhost/api/logout', { method: 'POST', headers: { cookie: a.cookie, origin: 'https://evil.example', host: 'localhost' } })
    expect(res.status).toBe(403)
  })
})

describe('restricted matters', () => {
  it('do not exist for anyone off the team, a partner included', async () => {
    const { login } = await setup(); const out = await login('anika'), inside = await login('rohan')
    expect((await inside.get('/matters/m-orchid')).status).toBe(200)
    expect((await out.get('/matters/m-orchid')).status).toBe(404)
    expect((await out.get('/matters/m-orchid/messages')).status).toBe(404)
    expect((await out.post('/matters/m-orchid/tasks', { title: 'x' })).status).toBe(404)
    expect((await out.get<MatterRow[]>('/matters')).data.map((m) => m.id)).not.toContain('m-orchid')
    for (const p of ['/overview', '/search?q=orchid', '/audit']) expect(JSON.stringify((await out.get(p)).data)).not.toMatch(/orchid/i)
  })
  it('keep their documents out of search and research', async () => {
    const { login } = await setup(); const inside = await login('rohan'), out = await login('anika')
    const { data } = await inside.post<{ id: string }>('/matters/m-orchid/documents', { title: 'Term sheet', kind: 'contract', body: 'Agreement. The zebrafish escrow releases on closing.' })
    expect((await out.get(`/documents/${data.id}`)).status).toBe(404)
    expect((await out.post(`/documents/${data.id}/review`)).status).toBe(404)
    expect((await out.get('/search?q=zebrafish')).data).toEqual([])
    expect((await out.post<ResearchRow>('/research', { question: 'zebrafish escrow' })).data.answer.abstained).toBe(true)
    expect((await inside.post<ResearchRow>('/research', { question: 'zebrafish escrow' })).data.answer.abstained).toBe(false)
  })
  it('still count in a conflict check, without giving away which matter', async () => {
    const { login } = await setup(); const out = await login('anika')
    const { data } = await out.post('/conflicts', { name: 'Someone New', adverse: 'Orchid Lane Hotels' })
    expect(data).toHaveLength(1)
    expect(data[0].level).toBe('conflict')
    expect(data[0].text).toContain('a restricted matter. Speak to Rohan Marlowe')
    expect(data[0].text).not.toMatch(/acquisition/)
  })
})

describe('intake workflow', () => {
  it('waits for a partner, then opens the matter', async () => {
    const { login } = await setup(); const k = await login('kabir'), a = await login('anika')
    const run = (await k.post<Run>('/runs', { workflow: 'intake', target: 'e-1' })).data
    expect(run.status).toBe('waiting')
    expect(run.steps.map((s) => s.status)).toEqual(['done', 'done', 'waiting', 'todo', 'todo'])
    expect((await k.post('/runs', { workflow: 'intake', target: 'e-1' })).status).toBe(409)
    const ap = (await a.get<Approval[]>('/approvals')).data.find((x) => x.run_id === run.id)!
    expect(ap.body).toContain('Ishaan Batra')
    expect((await k.post(`/approvals/${ap.id}`, { approve: true })).status).toBe(403)
    expect((await a.post(`/approvals/${ap.id}`, { approve: true, body: 'Edited letter' })).status).toBe(200)
    expect((await a.post(`/approvals/${ap.id}`, { approve: true })).status).toBe(409)
    const done = (await a.get<Run[]>('/runs')).data.find((r) => r.id === run.id)!
    expect(done.status).toBe('done')
    const m = (await a.get<MatterFull>(`/matters/${done.matter_id}`)).data
    expect(m.title).toBe('Ishaan Batra v. Skyline Crest Developers')
    expect(m.tasks).toHaveLength(3)
    expect((await a.get<DocFull>(`/documents/${m.documents[0]!.id}`)).data.body).toBe('Edited letter')
  })
  it('warns about a conflict, and rejecting it declines the enquiry', async () => {
    const { login } = await setup(); const a = await login('anika')
    const run = (await a.post<Run>('/runs', { workflow: 'intake', target: 'e-2' })).data
    const ap = (await a.get<Approval[]>('/approvals')).data.find((x) => x.run_id === run.id)!
    expect(ap.warning).toMatch(/^Conflict found\. Brinewave Foods is already our client/)
    const before = (await a.get<MatterRow[]>('/matters')).data.length
    await a.post(`/approvals/${ap.id}`, { approve: false, note: 'We act for Brinewave' })
    expect((await a.get<Run[]>('/runs')).data[0]!.status).toBe('rejected')
    expect((await a.get<Enquiry[]>('/enquiries')).data.find((e) => e.id === 'e-2')!.status).toBe('declined')
    expect((await a.get<MatterRow[]>('/matters')).data).toHaveLength(before)
  })
})

describe('other workflows', () => {
  it('reviews a contract, sets tasks and sends the note only after approval', async () => {
    const { login } = await setup(); const a = await login('anika')
    const run = (await a.post<Run>('/runs', { workflow: 'contract', target: 'd-msa' })).data
    const sent = async () => (await a.get<MatterFull>('/matters/m-brine')).data.messages.filter((m) => m.direction === 'out')
    expect((await sent()).map((m) => m.status)).toEqual(['pending'])
    expect((await a.get<MatterFull>('/matters/m-brine')).data.tasks.filter((t) => t.title.startsWith('Renegotiate')).length).toBeGreaterThan(1)
    const ap = (await a.get<Approval[]>('/approvals')).data.find((x) => x.run_id === run.id)!
    await a.post(`/approvals/${ap.id}`, { approve: true })
    expect((await sent()).map((m) => m.status)).toEqual(['sent'])
  })
  it('puts the appointment point in the arbitration brief', async () => {
    const { login } = await setup(); const a = await login('anika')
    await a.post<Run>('/runs', { workflow: 'hearing', target: 'm-nila' })
    const ap = (await a.get<Approval[]>('/approvals')).data[0]!
    expect(ap.kind).toBe('brief')
    expect(ap.body).toContain('Arbitration and Conciliation Act 1996, s. 34')
  })
  it('keeps a failed step, writes nothing from it, and can retry', async () => {
    let broken = true
    const { login } = await setup({ ...rulesAi, draft: async (k, f) => { if (broken) throw new Error('boom'); return rulesAi.draft(k, f) } })
    const a = await login('anika')
    const run = (await a.post<Run>('/runs', { workflow: 'contract', target: 'd-msa' })).data
    expect(run.status).toBe('failed'); expect(run.steps[2]!.status).toBe('failed')
    expect(JSON.stringify(run)).not.toContain('boom')
    broken = false
    expect((await a.post<Run>(`/runs/${run.id}/retry`)).data.status).toBe('waiting')
  })
  it('picks up a run that a restart interrupted, without repeating finished steps', async () => {
    const { db, login } = await setup(); const a = await login('anika')
    const run = (await a.post<Run>('/runs', { workflow: 'hearing', target: 'm-flat' })).data
    // As if the process died after step 2 was committed
    await db.run('DELETE FROM approvals WHERE run_id = ?', run.id)
    await db.run(`UPDATE run_steps SET status = 'todo', output = NULL WHERE run_id = ? AND idx >= 2`, run.id)
    await db.run(`UPDATE runs SET status = 'running' WHERE id = ?`, run.id)
    const at = run.steps[0]!.at
    await recover({ db, ai: rulesAi })
    const after = (await a.get<Run[]>('/runs')).data.find((r) => r.id === run.id)!
    expect(after.status).toBe('waiting'); expect(after.steps[0]!.at).toBe(at)
  })
})

describe('documents', () => {
  it('keeps a lawyer’s decision when the document is reviewed again', async () => {
    const { login } = await setup(); const a = await login('anika')
    const first = (await a.post<DocFull>('/documents/d-flat/review')).data
    for (const f of first.findings) if (f.quote) expect(first.body.slice(f.start_at!, f.end_at!)).toBe(f.quote)
    await a.patch(`/findings/${first.findings[0]!.id}`, { status: 'dismissed' })
    const again = (await a.post<DocFull>('/documents/d-flat/review')).data
    expect(again.findings.find((f) => f.title === first.findings[0]!.title)!.status).toBe('dismissed')
  })
  it('reads an uploaded text file and refuses other types', async () => {
    const { login } = await setup(); const a = await login('anika')
    const form = (name: string, body: string) => { const f = new FormData(); f.set('file', new File([body], name)); f.set('kind', 'evidence'); return f }
    expect((await a.post('/matters/m-flat/documents', form('note.txt', 'hello there'))).status).toBe(201)
    expect((await a.post('/matters/m-flat/documents', form('note.exe', 'x'))).status).toBe(415)
    expect((await a.post('/matters/m-flat/documents', form('broken.pdf', 'not a pdf'))).status).toBe(422)
  })
})

describe('messages, deadlines and the log', () => {
  it('answers from the file and does not send without approval', async () => {
    const { login } = await setup(); const m = await login('meera')
    const { data } = await m.post<{ body: string }>('/matters/m-flat/draft-reply')
    expect(data.body).toMatch(/Hearing on interim refund/)
    await m.post('/matters/m-flat/messages', { body: data.body })
    expect((await m.get<MatterFull>('/matters/m-flat')).data.messages.at(-1)!.status).toBe('pending')
  })
  it('adds deadlines from a rule and rejects a date that does not exist', async () => {
    const { login } = await setup(); const m = await login('meera')
    expect((await m.post('/matters/m-nila/deadlines', { rule: 'award-challenge', from: '2026-10-01' })).data).toEqual({ added: 2 })
    expect((await m.post('/matters/m-nila/deadlines', { rule: 'award-challenge', from: '2026-02-30' })).status).toBe(422)
  })
  it('shows a changed or deleted log entry', async () => {
    const { db, login } = await setup(); const a = await login('anika')
    await a.patch('/matters/m-flat', { stage: 'settlement' })
    expect((await verifyAudit(db)).ok).toBe(true)
    await db.run(`UPDATE audit SET detail = 'nothing happened' WHERE action = 'matter.stage'`)
    expect((await a.get('/audit')).data.check.ok).toBe(false)
    expect((await (await login('meera')).get('/audit')).status).toBe(403)
  })
  it('ranks what needs attention', async () => {
    const { login } = await setup(); const { data } = await (await login('anika')).get<Overview>('/overview')
    expect(data.attention.map((x) => x.reason)).toEqual(expect.arrayContaining(['Client has waited 2 days for a reply']))
    expect(data.docket.map((d) => d.due_on)).toEqual(data.docket.map((d) => d.due_on).toSorted())
  })
})

describe('dashboard figures', () => {
  it('add up to the records behind them', async () => {
    const { db, login } = await setup(); const r = await login('rohan')
    const { data } = await r.get<Analytics>('/analytics?months=12')
    expect(data.months).toHaveLength(12)
    // Rohan is inside every wall, so his totals are the firm's
    expect(data.months.reduce((s, m) => s + m.minutes, 0)).toBe((await db.get<{ n: number }>('SELECT SUM(minutes) AS n FROM time_entries WHERE worked_on >= ?', data.months[0]!.month))!.n)
    expect(data.months.every((m) => m.opened > 0)).toBe(true)
    expect((await r.get('/analytics?months=7')).status).toBe(422)
  })
  it('leave restricted matters out for outsiders, and money out for non-partners', async () => {
    const { login } = await setup()
    const inside = (await (await login('rohan')).get<Analytics>('/analytics')).data, out = (await (await login('anika')).get<Analytics>('/analytics')).data
    expect(inside.practices.map((p) => p.name)).toContain('Mergers and acquisitions')
    expect(out.practices.map((p) => p.name)).not.toContain('Mergers and acquisitions')
    const k = await login('kabir')
    expect((await k.get<Analytics>('/analytics')).data.kpi.fees).toBeNull()
    const time = (await k.get<MatterFull>('/matters/m-flat')).data.time
    expect(time.fees).toBeNull(); expect(JSON.stringify(time)).not.toContain('rate')
  })
  it('count new time at the rate of whoever recorded it', async () => {
    const { login } = await setup(); const m = await login('meera'), a = await login('anika')
    const before = (await a.get<MatterFull>('/matters/m-flat')).data.time
    const day = (await a.get<Overview>('/overview')).data.today
    expect((await m.post('/matters/m-flat/time', { worked_on: day, minutes: 90, note: 'Payment chart' })).status).toBe(201)
    const after = (await a.get<MatterFull>('/matters/m-flat')).data.time
    expect(after.minutes - before.minutes).toBe(90); expect(after.fees! - before.fees!).toBe(2700)
    expect((await m.post('/matters/m-flat/time', { worked_on: '2999-01-01', minutes: 5, note: 'x' })).status).toBe(422)
  })
  it('records when a matter closed, and clears it on reopening', async () => {
    const { db, login } = await setup(); const a = await login('anika')
    const closed = async () => (await db.get<{ closed_on: string | null }>(`SELECT closed_on FROM matters WHERE id = 'm-flat'`))!.closed_on
    await a.patch('/matters/m-flat', { stage: 'closed' }); expect(await closed()).toMatch(/^\d{4}-/)
    await a.patch('/matters/m-flat', { stage: 'active' }); expect(await closed()).toBeNull()
  })
})
it('upgrades a file from the first version and keeps what was in it', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'pleadwell-')), 'old.db')
  let db = await openNodeDb(path)
  await seed(db)
  await db.exec(`DELETE FROM time_entries; DELETE FROM matters WHERE id LIKE 'm-past-%'; DROP INDEX time_day; DROP TABLE time_entries; ALTER TABLE matters DROP COLUMN closed_on;`)
  await db.run(`UPDATE matters SET title = 'Mine' WHERE id = 'm-flat'`)
  db = await openNodeDb(path)
  await seedHistory(db)
  expect((await db.get<{ title: string }>(`SELECT title FROM matters WHERE id = 'm-flat'`))!.title).toBe('Mine')
  const n = async () => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM time_entries'))!.n
  const once = await n(); await seedHistory(db); expect(once).toBeGreaterThan(300); expect(await n()).toBe(once)
})

describe('at the same moment', () => {
  it('lets only one of two partners decide', async () => {
    const { login } = await setup(); const a = await login('anika'), r = await login('rohan')
    const run = (await a.post<Run>('/runs', { workflow: 'hearing', target: 'm-flat' })).data
    const ap = (await a.get<Approval[]>('/approvals')).data.find((x) => x.run_id === run.id)!
    const got = await Promise.all([a.post(`/approvals/${ap.id}`, { approve: true }), r.post(`/approvals/${ap.id}`, { approve: false })])
    expect(got.map((x) => x.status).sort()).toEqual([200, 409])
  })
  it('keeps the log chain whole and opens a workflow once', async () => {
    const { db, login } = await setup(); const a = await login('anika')
    await Promise.all(Array.from({ length: 12 }, (_, i) => a.post('/matters/m-flat/time', { worked_on: '2026-01-05', minutes: 5, note: `Entry ${i}` })))
    expect((await verifyAudit(db)).ok).toBe(true)
    const runs = await Promise.all([1, 2, 3].map(() => a.post('/runs', { workflow: 'hearing', target: 'm-nila' })))
    expect(runs.map((x) => x.status).sort()).toEqual([201, 409, 409])
  })
})

describe('the public demo', () => {
  it('is closed unless switched on', async () => {
    const { app } = await setup()
    expect((await app.request('/api/demo-login', { method: 'POST', body: '{"role":"partner"}' })).status).toBe(404)
  })
  it('lets a visitor in by role, and starts over only when the data is from another day', async () => {
    let fresh = async () => {}
    const { app, db } = await setup(rulesAi, { openDemo: () => fresh() })
    fresh = () => reseed(db, 'x'.repeat(12), true)
    const enter = async () => { const r = await app.request('/api/demo-login', { method: 'POST', body: '{"role":"associate"}' }); expect(r.status).toBe(200); return (await r.json() as any).user.role }
    const title = async () => (await db.get<{ title: string }>(`SELECT title FROM matters WHERE id = 'm-flat'`))!.title
    await db.run(`UPDATE matters SET title = 'Changed' WHERE id = 'm-flat'`)
    expect(await enter()).toBe('associate'); expect(await title()).toBe('Changed')
    await db.run(`UPDATE audit SET at = '2026-01-01T00:00:00.000Z' WHERE action = 'seed'`)
    await enter(); expect(await title()).not.toBe('Changed'); expect((await verifyAudit(db)).ok).toBe(true)
  })
})

describe('the calendar', () => {
  it('shows a month of dates, without those of a restricted matter', async () => {
    const { db, login } = await setup()
    const wall = (await db.get<{ id: string }>('SELECT id FROM matters WHERE restricted = 1'))!.id
    await db.run(`INSERT INTO deadlines (id, matter_id, title, due_on, kind) VALUES ('w1', ?, 'Secret hearing', '2031-03-10', 'hearing'), ('w2', 'm-flat', 'Open hearing', '2031-03-11', 'hearing')`, wall)
    const titles = async (who: string) => (await (await login(who)).get<{ title: string }[]>('/calendar?month=2031-03')).data.map((d) => d.title)
    expect(await titles('rohan')).toEqual(['Secret hearing', 'Open hearing']); expect(await titles('kabir')).toEqual(['Open hearing'])
    expect((await (await login('kabir')).get('/calendar?month=2031-13')).status).toBe(422)
  })
})

it('starts the demo with work in progress and a sound log', async () => {
  const { db, login } = await setup()
  await reseed(db, 'pleadwell-demo'); const a = await login('anika')
  const runs = (await a.get<Run[]>('/runs')).data.map((r) => r.status)
  expect(runs).toContain('done'); expect((await a.get<Approval[]>('/approvals')).data.filter((x) => x.status === 'pending').length).toBeGreaterThanOrEqual(2)
  expect((await verifyAudit(db)).ok).toBe(true)
})
