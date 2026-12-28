import { describe, expect, it } from 'vitest'
import type { Approval, DocFull, Enquiry, MatterFull, MatterRow, Overview, ResearchRow, Run } from '../src/shared/types.ts'
import { rulesAi } from '../src/server/ai/rules.ts'
import { verifyAudit } from '../src/server/context.ts'
import { recover } from '../src/server/workflows.ts'
import { setup } from './helpers.ts'

describe('signing in', () => {
  it('refuses requests without a session', async () => {
    const { app } = setup()
    for (const p of ['/matters', '/documents/d-flat', '/audit', '/overview']) expect((await app.request('/api' + p)).status).toBe(401)
  })
  it('sets a cookie scripts cannot read and stores only its hash', async () => {
    const { app, db } = setup()
    const res = await app.request('/api/login', { method: 'POST', body: JSON.stringify({ email: 'anika@marloweiyer.example', password: 'pleadwell-demo' }) })
    const cookie = res.headers.get('set-cookie')!
    expect(cookie).toMatch(/HttpOnly/); expect(cookie).toMatch(/SameSite=Lax/)
    expect(db.get<{ token_hash: string }>('SELECT * FROM sessions')!.token_hash).not.toBe(cookie.match(/=(\w+);/)![1])
  })
  it('stops guessing after ten tries', async () => {
    const { app } = setup()
    const go = () => app.request('/api/login', { method: 'POST', body: JSON.stringify({ email: 'anika@marloweiyer.example', password: 'nope' }) })
    for (let i = 0; i < 10; i++) expect((await go()).status).toBe(401)
    expect((await go()).status).toBe(429)
  })
  it('ends the session on sign out', async () => {
    const { login } = setup(); const a = await login('anika')
    await a.post('/logout'); expect((await a.get('/me')).status).toBe(401)
  })
  it('refuses writes that come from another site', async () => {
    const { app, login } = setup(); const a = await login('anika')
    const res = await app.request('http://localhost/api/logout', { method: 'POST', headers: { cookie: a.cookie, origin: 'https://evil.example', host: 'localhost' } })
    expect(res.status).toBe(403)
  })
})

describe('restricted matters', () => {
  it('do not exist for anyone off the team, a partner included', async () => {
    const { login } = setup(); const out = await login('anika'), inside = await login('rohan')
    expect((await inside.get('/matters/m-orchid')).status).toBe(200)
    expect((await out.get('/matters/m-orchid')).status).toBe(404)
    expect((await out.get('/matters/m-orchid/messages')).status).toBe(404)
    expect((await out.post('/matters/m-orchid/tasks', { title: 'x' })).status).toBe(404)
    expect((await out.get<MatterRow[]>('/matters')).data.map((m) => m.id)).not.toContain('m-orchid')
    for (const p of ['/overview', '/search?q=orchid', '/audit']) expect(JSON.stringify((await out.get(p)).data)).not.toMatch(/orchid/i)
  })
  it('keep their documents out of search and research', async () => {
    const { login } = setup(); const inside = await login('rohan'), out = await login('anika')
    const { data } = await inside.post<{ id: string }>('/matters/m-orchid/documents', { title: 'Term sheet', kind: 'contract', body: 'Agreement. The zebrafish escrow releases on closing.' })
    expect((await out.get(`/documents/${data.id}`)).status).toBe(404)
    expect((await out.post(`/documents/${data.id}/review`)).status).toBe(404)
    expect((await out.get('/search?q=zebrafish')).data).toEqual([])
    expect((await out.post<ResearchRow>('/research', { question: 'zebrafish escrow' })).data.answer.abstained).toBe(true)
    expect((await inside.post<ResearchRow>('/research', { question: 'zebrafish escrow' })).data.answer.abstained).toBe(false)
  })
  it('still count in a conflict check, without giving away which matter', async () => {
    const { login } = setup(); const out = await login('anika')
    const { data } = await out.post('/conflicts', { name: 'Someone New', adverse: 'Orchid Lane Hotels' })
    expect(data).toHaveLength(1)
    expect(data[0].level).toBe('conflict')
    expect(data[0].text).toContain('a restricted matter. Speak to Rohan Marlowe')
    expect(data[0].text).not.toMatch(/acquisition/)
  })
})

describe('intake workflow', () => {
  it('waits for a partner, then opens the matter', async () => {
    const { login } = setup(); const k = await login('kabir'), a = await login('anika')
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
    const { login } = setup(); const a = await login('anika')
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
    const { login } = setup(); const a = await login('anika')
    const run = (await a.post<Run>('/runs', { workflow: 'contract', target: 'd-msa' })).data
    const sent = async () => (await a.get<MatterFull>('/matters/m-brine')).data.messages.filter((m) => m.direction === 'out')
    expect((await sent()).map((m) => m.status)).toEqual(['pending'])
    expect((await a.get<MatterFull>('/matters/m-brine')).data.tasks.filter((t) => t.title.startsWith('Renegotiate')).length).toBeGreaterThan(1)
    const ap = (await a.get<Approval[]>('/approvals')).data.find((x) => x.run_id === run.id)!
    await a.post(`/approvals/${ap.id}`, { approve: true })
    expect((await sent()).map((m) => m.status)).toEqual(['sent'])
  })
  it('puts the appointment point in the arbitration brief', async () => {
    const { login } = setup(); const a = await login('anika')
    await a.post<Run>('/runs', { workflow: 'hearing', target: 'm-nila' })
    const ap = (await a.get<Approval[]>('/approvals')).data[0]!
    expect(ap.kind).toBe('brief')
    expect(ap.body).toContain('Arbitration and Conciliation Act 1996, s. 34')
  })
  it('keeps a failed step, writes nothing from it, and can retry', async () => {
    let broken = true
    const { login } = setup({ ...rulesAi, draft: async (k, f) => { if (broken) throw new Error('boom'); return rulesAi.draft(k, f) } })
    const a = await login('anika')
    const run = (await a.post<Run>('/runs', { workflow: 'contract', target: 'd-msa' })).data
    expect(run.status).toBe('failed'); expect(run.steps[2]!.status).toBe('failed')
    expect(JSON.stringify(run)).not.toContain('boom')
    broken = false
    expect((await a.post<Run>(`/runs/${run.id}/retry`)).data.status).toBe('waiting')
  })
  it('picks up a run that a restart interrupted, without repeating finished steps', async () => {
    const { db, login } = setup(); const a = await login('anika')
    const run = (await a.post<Run>('/runs', { workflow: 'hearing', target: 'm-flat' })).data
    // As if the process died after step 2 was committed
    db.run('DELETE FROM approvals WHERE run_id = ?', run.id)
    db.run(`UPDATE run_steps SET status = 'todo', output = NULL WHERE run_id = ? AND idx >= 2`, run.id)
    db.run(`UPDATE runs SET status = 'running' WHERE id = ?`, run.id)
    const at = run.steps[0]!.at
    await recover({ db, ai: rulesAi })
    const after = (await a.get<Run[]>('/runs')).data.find((r) => r.id === run.id)!
    expect(after.status).toBe('waiting'); expect(after.steps[0]!.at).toBe(at)
  })
})

describe('documents', () => {
  it('keeps a lawyer’s decision when the document is reviewed again', async () => {
    const { login } = setup(); const a = await login('anika')
    const first = (await a.post<DocFull>('/documents/d-flat/review')).data
    for (const f of first.findings) if (f.quote) expect(first.body.slice(f.start_at!, f.end_at!)).toBe(f.quote)
    await a.patch(`/findings/${first.findings[0]!.id}`, { status: 'dismissed' })
    const again = (await a.post<DocFull>('/documents/d-flat/review')).data
    expect(again.findings.find((f) => f.title === first.findings[0]!.title)!.status).toBe('dismissed')
  })
  it('reads an uploaded text file and refuses other types', async () => {
    const { login } = setup(); const a = await login('anika')
    const form = (name: string, body: string) => { const f = new FormData(); f.set('file', new File([body], name)); f.set('kind', 'evidence'); return f }
    expect((await a.post('/matters/m-flat/documents', form('note.txt', 'hello there'))).status).toBe(201)
    expect((await a.post('/matters/m-flat/documents', form('note.exe', 'x'))).status).toBe(415)
    expect((await a.post('/matters/m-flat/documents', form('broken.pdf', 'not a pdf'))).status).toBe(422)
  })
})

describe('messages, deadlines and the log', () => {
  it('answers from the file and does not send without approval', async () => {
    const { login } = setup(); const m = await login('meera')
    const { data } = await m.post<{ body: string }>('/matters/m-flat/draft-reply')
    expect(data.body).toMatch(/Hearing on interim refund/)
    await m.post('/matters/m-flat/messages', { body: data.body })
    expect((await m.get<MatterFull>('/matters/m-flat')).data.messages.at(-1)!.status).toBe('pending')
  })
  it('adds deadlines from a rule and rejects a date that does not exist', async () => {
    const { login } = setup(); const m = await login('meera')
    expect((await m.post('/matters/m-nila/deadlines', { rule: 'award-challenge', from: '2026-10-01' })).data).toEqual({ added: 2 })
    expect((await m.post('/matters/m-nila/deadlines', { rule: 'award-challenge', from: '2026-02-30' })).status).toBe(422)
  })
  it('shows a changed or deleted log entry', async () => {
    const { db, login } = setup(); const a = await login('anika')
    await a.patch('/matters/m-flat', { stage: 'settlement' })
    expect(verifyAudit(db).ok).toBe(true)
    db.run(`UPDATE audit SET detail = 'nothing happened' WHERE action = 'matter.stage'`)
    expect((await a.get('/audit')).data.check.ok).toBe(false)
    expect((await (await login('meera')).get('/audit')).status).toBe(403)
  })
  it('ranks what needs attention', async () => {
    const { login } = setup(); const { data } = await (await login('anika')).get<Overview>('/overview')
    expect(data.attention.map((x) => x.reason)).toEqual(expect.arrayContaining(['Client has waited 2 days for a reply']))
    expect(data.docket.map((d) => d.due_on)).toEqual(data.docket.map((d) => d.due_on).toSorted())
  })
})
