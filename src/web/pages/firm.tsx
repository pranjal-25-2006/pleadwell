import { useState } from 'react'
import type { Approval, AuditRow, Run } from '../../shared/types.ts'
import { CircleCheck, FileSearch, FileSignature, FileText, Gavel, MessageSquareText, ShieldCheck, UserPlus } from 'lucide-react'
import { api, useData } from '../api.ts'
import { Empty, Field, Head, Load, plural, RUN_LABEL, Section, Steps, useAct, useSession, when } from '../ui.tsx'

const KIND_ICON = { message: <MessageSquareText size={20} />, engagement: <FileSignature size={20} />, brief: <FileText size={20} /> }
function Request({ a }: { a: Approval }) {
  const { user } = useSession(), { act, busy } = useAct()
  const [body, setBody] = useState(a.body), [note, setNote] = useState('')
  const decide = (approve: boolean) => act(() => api('POST', `/approvals/${a.id}`, { approve, body: approve ? body : null, note: note || null }), approve ? 'Approved' : 'Rejected')
  return <li className="req card"><div className="rh"><span className="ic">{KIND_ICON[a.kind]}</span><div><h2>{a.title}</h2><p>{a.requested_by}, {when(a.created_at)}{a.matter && <>. <a href={`#matter-${a.matter_id}`}>{a.matter}</a></>}</p></div></div>
    {a.warning && <p className="warn">{a.warning}</p>}
    {user.role === 'partner' ? <><Field label="You can edit this before you approve it"><textarea id={`b-${a.id}`} className="letter" rows={14} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <Field label="Note for the record (optional)"><input id={`n-${a.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></Field>
      <div className="acts"><button className="main" disabled={busy || !body.trim()} onClick={() => decide(true)}>{a.kind === 'message' ? 'Approve and send' : a.kind === 'brief' ? 'Approve and file' : 'Approve and open matter'}</button><button disabled={busy} onClick={() => decide(false)}>Reject</button></div></>
      : <><div className="letter read">{a.body}</div><p className="note">Only a partner can approve this.</p></>}
  </li>
}
export function Approvals() {
  const d = useData<Approval[]>('/approvals')
  return <><Head title="Approvals" sub="Letters, briefs and client messages stop here until a partner has read them." /><Load of={d}>{(xs) => {
    const open = xs.filter((x) => x.status === 'pending'), past = xs.filter((x) => x.status !== 'pending')
    return <>{open.length ? <ul className="reqs">{open.map((a) => <Request key={a.id} a={a} />)}</ul> : <div className="card"><Empty>Nothing is waiting. Try “Prepare for hearing” on a matter, or draft a reply in Messages.</Empty></div>}
      {past.length > 0 && <Section title="Decided"><ul className="rows">{past.map((a) => <li key={a.id}><details><summary><b>{a.title}</b><span>{a.status === 'approved' ? 'Approved' : 'Rejected'} by {a.decided_by}, {when(a.decided_at!)}{a.note && `. ${a.note}`}</span></summary><div className="letter read">{a.body}</div></details></li>)}</ul></Section>}</>
  }}</Load></>
}

const START: Record<string, [string, string]> = { enquiry: ['#enquiries', 'Start from a new enquiry'], document: ['#documents', 'Start from a contract'], matter: ['#matters', 'Start from a matter'] }
export function Workflows() {
  const w = useData<{ id: string; name: string; description: string; needs: string; steps: string[] }[]>('/workflows'), r = useData<Run[]>('/runs'), { act, busy } = useAct()
  return <><Head title="Workflows" sub="Each one runs by itself until it needs a partner. If a step fails, the finished ones are kept and you can carry on from there." />
    <Load of={w}>{(ws) => <ul className="flows">{ws.map((x) => <li key={x.id} className="card"><span className="ic">{x.needs === 'enquiry' ? <UserPlus size={20} /> : x.needs === 'document' ? <FileSearch size={20} /> : <Gavel size={20} />}</span><h2>{x.name}</h2><p>{x.description}</p><ol>{x.steps.map((s) => <li key={s} className={s === 'Partner approves' ? 'gate' : ''}>{s === 'Partner approves' ? <ShieldCheck size={17} /> : <CircleCheck size={17} />}{s}</li>)}</ol><a className="btn" href={START[x.needs]![0]}>{START[x.needs]![1]}</a></li>)}</ul>}</Load>
    <Section title="Runs"><Load of={r}>{(rs) => rs.length ? <ul className="runs">{rs.map((x) => <li key={x.id}><details open={x.status === 'waiting' || x.status === 'failed'}><summary><b>{x.title}</b><span className={`run ${x.status}`}>{RUN_LABEL[x.status]}</span><small>{x.started_by}, {when(x.started_at)}</small></summary><Steps steps={x.steps} /><div className="acts">{x.status === 'waiting' && <a href="#approvals">Go to approvals</a>}{x.status === 'failed' && <button disabled={busy} onClick={() => act(() => api('POST', `/runs/${x.id}/retry`), 'Tried again')}>Try again</button>}{x.matter_id && <a href={`#matter-${x.matter_id}`}>Open matter</a>}</div></details></li>)}</ul> : <Empty>No workflow has run yet.</Empty>}</Load></Section></>
}

export function Log() {
  const d = useData<{ check: { ok: boolean; entries: number; broken_at: number | null }; rows: AuditRow[] }>('/audit')
  return <><Head title="Activity log" sub="Each entry is sealed with a hash of the one before it, so a changed or deleted entry can be seen." /><Load of={d}>{(l) => <>
    <p className={l.check.ok ? 'seal' : 'warn'}>{l.check.ok && <ShieldCheck size={18} />}{l.check.ok ? `${plural(l.check.entries, 'entry', 'entries')} checked. The chain is intact.` : `The chain breaks at entry ${l.check.broken_at}. Someone changed the database directly.`}</p>
    <div className="card scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>{l.rows.map((r) => <tr key={r.id}><td className="nw">{when(r.at)}</td><td className="nw">{r.user ?? 'System'}</td><td>{r.detail}</td></tr>)}</tbody></table></div></>}</Load></>
}
