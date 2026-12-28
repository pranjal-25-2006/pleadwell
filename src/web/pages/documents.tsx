import { useMemo, useState, type ReactNode } from 'react'
import type { Authority, DocFull, DocRow, Finding, Run } from '../../shared/types.ts'
import { api, DEMO, useData } from '../api.ts'
import { cap, Empty, Field, fullDay, Head, Load, plural, Sev, useAct } from '../ui.tsx'

const state = (d: DocRow) => d.reviewed_at ? (d.open ? `${plural(d.open, 'open point')}` : 'Reviewed, nothing open') : d.kind === 'contract' ? 'Not reviewed' : ''
export const DocList = ({ docs, matter }: { docs: DocRow[]; matter?: boolean }) => docs.length ? <ul className="rows docs">{docs.map((d) => <li key={d.id}><a href={`#document-${d.id}`}><b>{d.title}</b><span>{matter ? `${d.ref} ${d.matter}` : `${cap(d.kind)}, ${fullDay(d.created_at)}`}</span></a><em className={d.high ? 'red' : ''}>{d.high ? `${d.high} serious` : state(d)}</em></li>)}</ul> : <Empty>No documents yet.</Empty>

export function Documents() {
  const d = useData<DocRow[]>('/documents')
  return <><Head title="Documents" sub="Open a contract to read it beside the points a reviewer should raise. Add new ones from their matter." /><Load of={d}>{(ds) => <DocList docs={ds} matter />}</Load></>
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
    parts.push(body.slice(at, s.start), <button key={s.start} id={`q-${s.ids[0]}`} className={`mark ${s.high ? 'high' : ''} ${on && s.ids.includes(on) ? 'on' : ''}`} onClick={() => pick(s.ids[0]!)}>{body.slice(s.start, s.end)}</button>)
    at = s.end
  }
  parts.push(body.slice(at))
  return <div className="paper">{parts}</div>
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
        {doc.kind === 'contract' && <button className={doc.reviewed_at ? 'main' : ''} disabled={busy} onClick={() => act(() => api<Run>('POST', '/runs', { workflow: 'contract', target: id }), 'Tasks set. The note to the client is waiting for a partner.')}>Review and draft client note</button>}
      </Head>
      <div className="reader">
        <Marked body={doc.body} findings={doc.findings} on={on} pick={fromText} />
        <aside aria-label="Findings">{doc.reviewed_at ? <><p className="sum">{doc.summary}{doc.review_note && <small>{doc.review_note}</small>}</p>
          {live.length ? <ul className="finds">{live.map(card)}</ul> : <Empty>No open points.</Empty>}{settled.length > 0 && <><h2>Decided</h2><ul className="finds">{settled.map(card)}</ul></>}</> : <Empty>Not reviewed yet. A review marks clauses that are risky or missing, and quotes the words it relies on.</Empty>}</aside>
      </div>
    </>
  }}</Load>
}
