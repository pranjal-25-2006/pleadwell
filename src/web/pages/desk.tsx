import { useEffect, useState } from 'react'
import type { Authority, Engine, MatterRow, Message, ResearchRow, ThreadRow } from '../../shared/types.ts'
import { Sparkles } from 'lucide-react'
import { api, useData } from '../api.ts'
import { Avatar, Empty, Field, Head, Load, useAct, useSession, when } from '../ui.tsx'

const TRY = ['Can a non-compete be enforced after employment ends?', 'Can the builder keep the deposit if they suffered no loss?', 'How long do we have to challenge an arbitral award?', 'Is a WhatsApp screenshot admissible?']
export function Research() {
  const past = useData<ResearchRow[]>('/research'), ms = useData<MatterRow[]>('/matters'), law = useData<Authority[]>('/authorities'), { act, busy } = useAct()
  const [q, setQ] = useState(''), [matter, setMatter] = useState(''), [show, setShow] = useState<string | null>(null)
  const ask = (question: string) => { setQ(question); void act(() => api<ResearchRow>('POST', '/research', { question, matter_id: matter || null })).then((r) => { if (r) { setShow(r.id); setQ('') } }) }
  const cur = past.data?.find((r) => r.id === show) ?? past.data?.[0]
  return <>
    <Head title="Legal research" sub="Answers come only from the firm’s library and the documents you can see. If the library does not cover it, you are told so." />
    <form className="ask card" onSubmit={(e) => { e.preventDefault(); if (q.trim()) ask(q.trim()) }}>
      <Field label="Question"><textarea id="rq" rows={2} value={q} maxLength={1000} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }} placeholder="Ask in plain words" /></Field>
      <div className="pair"><Field label="Documents to include"><select id="rm" value={matter} onChange={(e) => setMatter(e.target.value)}><option value="">All matters I can see</option>{ms.data?.map((m) => <option key={m.id} value={m.id}>{m.ref} {m.title}</option>)}</select></Field><button className="main" disabled={busy || !q.trim()}>{busy ? 'Searching…' : 'Ask'}</button></div>
    </form>
    {!cur && <div className="tries">{TRY.map((t) => <button key={t} disabled={busy} onClick={() => ask(t)}><Sparkles size={17} />{t}</button>)}</div>}
    <div className="two">
      <div>{cur && <article className="answer card"><h2>{cur.question}</h2>
        {cur.answer.abstained ? <><p>The library does not cover this well enough to answer.{cur.answer.sources.length > 0 && ' The nearest passages are below, but they are probably about something else.'}</p></> : cur.answer.paragraphs.map((p, i) => <p key={i}>{p.text} {p.sources.map((s) => { const n = cur.answer.sources.findIndex((x) => x.id === s) + 1; return <a key={s} className="ref" href="#research" onClick={(e) => { e.preventDefault(); document.getElementById(`s-${n}`)?.scrollIntoView({ block: 'center' }) }} aria-label={`Source ${n}`}>{n}</a> })}</p>)}
        {cur.answer.note && <p className="note">{cur.answer.note}</p>}
        {cur.answer.sources.length > 0 && <ol className="sources">{cur.answer.sources.map((s, i) => <li key={s.id} id={`s-${i + 1}`}><b>{s.kind === 'document' ? <a href={`#document-${s.ref_id}`}>{s.title}</a> : s.title}</b><span>{s.detail}</span><p>{s.text}</p>{s.kind === 'authority' && <a href={`https://indiankanoon.org/search/?formInput=${encodeURIComponent(s.title)}`} target="_blank" rel="noreferrer">Find the full text on Indian Kanoon</a>}</li>)}</ol>}
        <p className="note">Summaries in the library are paraphrases. Read the source before you rely on it.</p></article>}
        {!cur && past.data && <div className="card"><Empty>Your answers will appear here, each sentence with its source.</Empty></div>}
      </div>
      <aside>{!!past.data?.length && <div className="card"><div className="ch"><h2>Your questions</h2></div><ul className="rows">{past.data.map((r) => <li key={r.id}><button className="row" aria-pressed={cur?.id === r.id} onClick={() => setShow(r.id)}><b>{r.question}</b><span>{r.answer.abstained ? 'Not covered' : `${r.answer.sources.length} sources`}{r.matter && `, ${r.matter}`}</span></button></li>)}</ul></div>}
        <Load of={law}>{(xs) => <details className="card"><summary>{xs.length} authorities in the library</summary><ul className="lib">{xs.map((a) => <li key={a.id}><b>{a.title}</b><small>{a.citation}</small></li>)}</ul></details>}</Load></aside>
    </div>
  </>
}

function Thread({ id }: { id: string }) {
  const ms = useData<Message[]>(`/matters/${id}/messages`), m = useData<MatterRow>(`/matters/${id}`), { act, busy } = useAct(), { engine } = useSession()
  const [text, setText] = useState(''), [note, setNote] = useState<string | null>(null)
  return <div className="thread">
    <Load of={m}>{(x) => <div className="th"><h2>{x.client}</h2><a href={`#matter-${id}`}>{x.ref} {x.title}</a></div>}</Load>
    <Load of={ms}>{(xs) => xs.length ? <ol className="msgs">{xs.map((x) => <li key={x.id} className={`${x.direction} ${x.status}`}><p>{x.body}</p><small>{x.author}, {when(x.created_at)}{x.status === 'pending' && '. Waiting for a partner'}{x.status === 'rejected' && '. Not sent'}</small></li>)}</ol> : <Empty>No messages with this client yet.</Empty>}</Load>
    <form className="reply" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void act(() => api('POST', `/matters/${id}/messages`, { body: text }), 'Sent to a partner for approval').then((r) => { if (r) { setText(''); setNote(null) } }) }}>
      <Field label="Reply"><textarea id="msg" rows={text ? 11 : 3} value={text} onChange={(e) => setText(e.target.value)} maxLength={10000} /></Field>
      {note && <p className="note">{note}</p>}
      <div className="acts"><button type="button" disabled={busy} onClick={() => act(() => api<{ body: string; engine: Engine; note: string | null }>('POST', `/matters/${id}/draft-reply`)).then((r) => { if (r) { setText(r.body); setNote(r.note ?? `Drafted from this matter’s file by ${engine === 'claude' ? 'Claude' : 'the built-in rules'}. Check it before you ask for approval.`) } })}>Draft from the file</button><button className="main" disabled={busy || !text.trim()}>Ask for approval</button></div>
    </form>
  </div>
}
export function Messages({ id }: { id: string | null }) {
  const t = useData<ThreadRow[]>('/threads')
  const first = t.data?.[0]?.matter_id ?? null, cur = id ?? first
  const [wide, setWide] = useState(() => matchMedia('(min-width: 900px)').matches)
  useEffect(() => { const q = matchMedia('(min-width: 900px)'), f = () => setWide(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f) }, [])
  const list = <Load of={t}>{(ts) => ts.length ? <ul className="rows threads">{ts.map((x) => <li key={x.matter_id}><a href={`#messages-${x.matter_id}`} aria-current={cur === x.matter_id && wide ? 'true' : undefined}><Avatar name={x.client} /><div><b>{x.client}</b><span>{x.last_body}</span>{!!x.needs_reply && <em className="tag medium">Needs a reply</em>}</div></a></li>)}</ul> : <Empty>No client has written yet.</Empty>}</Load>
  return <><Head title="Client messages" sub="Replies wait for a partner. In this build an approved reply is recorded as sent; no email leaves the system." />
    {wide ? <div className="mail card">{list}{cur && <Thread key={cur} id={cur} />}</div> : id ? <><a href="#messages">All messages</a><div className="card"><Thread key={id} id={id} /></div></> : <div className="card">{list}</div>}</>
}
