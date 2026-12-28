import { useMemo, useState, type ReactNode } from 'react'
import type { Authority, DocFull, DocRow, Finding, Run } from '../../shared/types.ts'
import { Printer, Search } from 'lucide-react'
import { api, DEMO, useData } from '../api.ts'
import { Legend } from '../charts.tsx'
import { cap, Empty, Field, fullDay, Head, Load, plural, Sev, useAct } from '../ui.tsx'

const state = (d: DocRow) => d.reviewed_at ? (d.open ? `${plural(d.open, 'open point')}` : 'Reviewed, nothing open') : d.kind === 'contract' ? 'Not reviewed' : ''
export const DocList = ({ docs, matter }: { docs: DocRow[]; matter?: boolean }) => docs.length ? <ul className="rows docs">{docs.map((d) => <li key={d.id}><a href={`#document-${d.id}`}><b>{d.title}</b><span>{matter ? `${d.ref} ${d.matter}` : `${cap(d.kind)}, ${fullDay(d.created_at)}`}</span></a>{(d.high > 0 || state(d)) && <span className={`tag ${d.high ? 'high' : d.reviewed_at ? 'ok' : 'medium'}`}>{d.high ? `${d.high} serious` : state(d)}</span>}</li>)}</ul> : <Empty>No documents yet.</Empty>

export function Documents() {
  const d = useData<DocRow[]>('/documents')
  const [kind, setKind] = useState('all'), [q, setQ] = useState('')
  return <><Head title="Contract review" sub="Open a contract to read it beside the points a reviewer should raise. Add new files from their matter." /><Load of={d}>{(ds) => { const kinds = ['all', ...new Set(ds.map((x) => x.kind))], rows = ds.filter((x) => (kind === 'all' || x.kind === kind) && `${x.title} ${x.matter}`.toLowerCase().includes(q.toLowerCase())); return <>
    <div className="bar"><div className="tabs" role="group" aria-label="Type">{kinds.map((k) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{cap(k)} <i>{k === 'all' ? ds.length : ds.filter((x) => x.kind === k).length}</i></button>)}</div><div className="find"><Search size={17} /><input id="dq" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name" aria-label="Filter by name" /></div></div>
    <div className="card">{rows.length ? <div className="scroll"><table><thead><tr><th>Document</th><th>Matter</th><th>Type</th><th>Added</th><th>Review</th></tr></thead><tbody>{rows.map((x) => <tr key={x.id}><td><a href={`#document-${x.id}`}><b>{x.title}</b></a></td><td><a href={`#matter-${x.matter_id}`}>{x.matter}</a><small>{x.ref}</small></td><td>{cap(x.kind)}</td><td className="nw">{fullDay(x.created_at)}</td><td>{x.high ? <span className="tag high">{x.high} serious, {x.open} open</span> : state(x) ? <span className={`tag ${x.reviewed_at ? 'ok' : 'medium'}`}>{state(x)}</span> : <small>Not needed</small>}</td></tr>)}</tbody></table></div> : <Empty>No document matches.</Empty>}</div></> }}</Load></>
}

export function AddDocument({ matterId, close }: { matterId: string; close: () => void }) {
  const { act, busy } = useAct(), [paste, setPaste] = useState(false)
  return <form className="panel" onSubmit={(e) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    void act(() => api<{ id: string }>('POST', `/matters/${matterId}/documents`, paste ? { title: f.get('title'), kind: f.get('kind'), body: f.get('body') } : f), 'Document added').then((r) => { if (r) { close(); location.hash = `document-${r.id}` } })
  }}>
    <div className="tabs" role="group"><button type="button" aria-pressed={!paste} onClick={() => setPaste(false)}>Upload</button><button type="button" aria-pressed={paste} onClick={() => setPaste(true)}>Paste text</button></div>
    {paste ? <Field label="Text"><textarea id="d-body" name="body" rows={6} required /></Field> : <Field label="File" hint={DEMO ? 'Text files here. The full app also reads PDF and DOCX.' : 'PDF, DOCX or text, up to 10 MB'}><input id="d-file" name="file" type="file" required accept={DEMO ? '.txt,.md' : '.pdf,.docx,.txt,.md'} /></Field>}
    <div className="pair"><Field label="Title"><input id="d-title" name="title" required={paste} maxLength={200} placeholder={paste ? '' : 'Uses the file name if empty'} /></Field><Field label="Type"><select id="d-kind" name="kind">{['contract', 'pleading', 'evidence', 'letter', 'brief', 'other'].map((k) => <option key={k} value={k}>{cap(k)}</option>)}</select></Field></div>
    <div className="acts"><button className="main" disabled={busy}>Add</button><button type="button" onClick={close}>Cancel</button></div>
  </form>
}

const SEVS = [['high', 'serious', 'var(--s1)'], ['medium', 'worth raising', 'var(--s2)'], ['low', 'minor', 'var(--s3)']] as const
/** The document with each quoted finding marked. Overlapping quotes share one mark. */
function Marked({ body, findings, on, pick }: { body: string; findings: Finding[]; on: string | null; pick: (id: string) => void }) {
  const spans = useMemo(() => {
    const out: { start: number; end: number; ids: string[]; high: boolean }[] = []
    for (const f of findings.filter((x) => x.quote && x.status !== 'dismissed').toSorted((a, b) => a.start_at! - b.start_at!)) {
      const last = out.at(-1)
      if (last && f.start_at! < last.end) { last.end = Math.max(last.end, f.end_at!); last.ids.push(f.id); last.high ||= f.severity === 'high' }
      else out.push({ start: f.start_at!, end: f.end_at!, ids: [f.id], high: f.severity === 'high' })
    }
    return out
  }, [findings])
  const parts: ReactNode[] = []
  let at = 0
  for (const s of spans) {
    parts.push(body.slice(at, s.start), <mark key={s.start} role="button" tabIndex={0} id={`q-${s.ids[0]}`} className={`mark ${s.high ? 'high' : ''} ${on && s.ids.includes(on) ? 'on' : ''}`} onClick={() => pick(s.ids[0]!)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(s.ids[0]!) } }}>{body.slice(s.start, s.end)}</mark>)
    at = s.end
  }
  parts.push(body.slice(at))
  return <div className="paper card">{parts}</div>
}

export function DocumentView({ id }: { id: string }) {
  const d = useData<DocFull>(`/documents/${id}`), law = useData<Authority[]>('/authorities'), { act, busy } = useAct()
  const [on, setOn] = useState<string | null>(null)
  const go = (el: string) => requestAnimationFrame(() => document.getElementById(el)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
  return <Load of={d}>{(doc) => {
    const fromText = (f: string) => { setOn(f); go(`f-${f}`) }
    const fromCard = (f: Finding) => { setOn(f.id); const mark = doc.findings.find((x) => x.quote && x.status !== 'dismissed' && x.start_at! <= f.start_at! && x.end_at! >= f.end_at!); if (mark) go(`q-${mark.id}`) }
    const live = doc.findings.filter((f) => f.status === 'open'), settled = doc.findings.filter((f) => f.status !== 'open')
    const card = (f: Finding) => { const a = law.data?.find((x) => x.id === f.authority_id); return <li key={f.id} id={`f-${f.id}`} className={`${on === f.id ? 'on' : ''} ${f.status}`}>
      <div className="fh"><Sev s={f.severity} /><h3>{f.title}</h3></div><p>{f.explanation}</p><p><b>Ask for:</b> {f.suggestion}</p>{a && <p className="cite">{a.title}, {a.citation}</p>}
      <div className="acts">{f.quote && f.status !== 'dismissed' && <button className="link" onClick={() => fromCard(f)}>Show in document</button>}{f.status === 'open' ? <><button className="link" disabled={busy} onClick={() => act(() => api('PATCH', `/findings/${f.id}`, { status: 'accepted' }))}>Will raise</button><button className="link" disabled={busy} onClick={() => act(() => api('PATCH', `/findings/${f.id}`, { status: 'dismissed' }))}>Dismiss</button></> : <><i>{f.status === 'accepted' ? 'Will raise' : 'Dismissed'}</i><button className="link" disabled={busy} onClick={() => act(() => api('PATCH', `/findings/${f.id}`, { status: 'open' }))}>Undo</button></>}</div></li> }
    return <>
      <Head title={doc.title} sub={<><a href={`#matter-${doc.matter_id}`}>{doc.ref} {doc.matter}</a>. {cap(doc.kind)}, added {fullDay(doc.created_at)}.</>}>
        <button className={doc.reviewed_at ? '' : 'main'} disabled={busy} onClick={() => act(() => api('POST', `/documents/${id}/review`), 'Review finished')}>{busy ? 'Working…' : doc.reviewed_at ? 'Review again' : 'Review'}</button>
        {!DEMO && <button onClick={() => print()}><Printer size={16} />Print or save PDF</button>}
        {doc.kind === 'contract' && <button className={doc.reviewed_at ? 'main' : ''} disabled={busy} onClick={() => act(() => api<Run>('POST', '/runs', { workflow: 'contract', target: id }), 'Tasks set. The note to the client is waiting for a partner.')}>Review and draft client note</button>}
      </Head>
      <div className="reader">
        <Marked body={doc.body} findings={doc.findings} on={on} pick={fromText} />
        <aside aria-label="Findings">{doc.reviewed_at ? <><div className="card"><p className="sum">{doc.summary}{doc.review_note && <small>{doc.review_note}</small>}</p>
          {live.length > 0 && <><div className="sevbar" aria-hidden="true">{SEVS.map(([k, , c]) => { const n = live.filter((f) => f.severity === k).length; return n > 0 && <i key={k} style={{ flex: n, background: c }} /> })}</div><Legend items={SEVS.map(([k, l, c]) => [`${live.filter((f) => f.severity === k).length} ${l}`, c])} /></>}</div>
          {live.length ? <ul className="finds">{live.map(card)}</ul> : <Empty>No open points.</Empty>}{settled.length > 0 && <><h2>Decided</h2><ul className="finds">{settled.map(card)}</ul></>}</> : <div className="card"><Empty>Not reviewed yet. A review marks clauses that are risky or missing, and quotes the words it relies on.</Empty></div>}</aside>
      </div>
    </>
  }}</Load>
}
