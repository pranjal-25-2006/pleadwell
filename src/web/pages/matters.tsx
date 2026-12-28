import { useState } from 'react'
import { FileText, Lock } from 'lucide-react'
import { STAGES, type Conflict, type Deadline, type Enquiry, type MatterFull, type MatterRow, type Run, type Stage } from '../../shared/types.ts'
import { api, useData } from '../api.ts'
import { Avatar, cap, Empty, Field, Form, fullDay, Head, hours, Load, plural, RUN_LABEL, rupees, Section, shortDay, STAGE_COLOR, StageTag, Steps, todayIN, useAct, useSession, when } from '../ui.tsx'
import { DocList, AddDocument } from './documents.tsx'

const NextDate = ({ m }: { m: MatterRow }) => <span className={m.next_date && m.next_date < todayIN() ? 'red' : ''}>{m.next_date ? shortDay(m.next_date) : 'No date set'}</span>
/** Drag a card to another stage, or open it and use the stage bar. Closing is for partners, and the server checks that too. */
function Board({ ms }: { ms: MatterRow[] }) {
  const { act } = useAct(), { user } = useSession(), [over, setOver] = useState<Stage | null>(null)
  return <div className="board">{STAGES.map((s) => { const xs = ms.filter((x) => x.stage === s), shown = s === 'closed' ? xs.slice(0, 6) : xs; return <section key={s} className={over === s ? 'over' : ''} onDragOver={(e) => { if (s !== 'closed' || user.role === 'partner') { e.preventDefault(); setOver(s) } }} onDragLeave={() => setOver(null)}
    onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (ms.some((x) => x.id === id && x.stage !== s)) void act(() => api('PATCH', `/matters/${id}`, { stage: s }), `Moved to ${s}`) }}>
    <h2><i style={{ background: STAGE_COLOR[s] }} />{cap(s)}<span>{xs.length}</span></h2>
    <ul>{shown.map((x) => <li key={x.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', x.id)}><a href={`#matter-${x.id}`} draggable={false}><b>{x.title}</b><small>{x.ref}, {x.practice}</small></a><div className="bf"><NextDate m={x} />{x.high_risks > 0 && <span className="red">{x.high_risks} serious</span>}<Avatar name={x.lead} sm /></div></li>)}</ul>{xs.length > shown.length && <small>{xs.length - shown.length} more in the list view</small>}</section> })}</div>
}
export function Matters() {
  const m = useData<MatterRow[]>('/matters'), [stage, setStage] = useState('open'), [view, setView] = useState<'list' | 'board'>('list')
  return <>
    <Head title="Matters" sub="Every case or job the firm is working on. A new one starts as an enquiry, so nothing opens without a conflict check."><a className="btn main" href="#enquiries">Start from an enquiry</a></Head>
    <Load of={m}>{(ms) => {
      const rows = ms.filter((x) => (stage === 'open' ? x.stage !== 'closed' : x.stage === stage))
      return <><div className="bar"><div className="tabs" role="group" aria-label="View">{(['list', 'board'] as const).map((v) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{cap(v)}</button>)}</div>
        {view === 'list' && <div className="tabs" role="group" aria-label="Stage">{['open', ...STAGES].map((s) => <button key={s} aria-pressed={stage === s} onClick={() => setStage(s)}>{cap(s)} <i>{ms.filter((x) => (s === 'open' ? x.stage !== 'closed' : x.stage === s)).length}</i></button>)}</div>}</div>
        {view === 'board' ? <Board ms={ms} /> : <div className="card">{rows.length ? <div className="scroll"><table><thead><tr><th>Matter</th><th>Client</th><th>Stage</th><th>Next date</th><th>Lead</th><th>Open</th></tr></thead><tbody>{rows.map((x) => <tr key={x.id}>
          <td><a href={`#matter-${x.id}`}><b>{x.title}</b></a><small>{x.ref}, {x.practice}{x.restricted ? <span className="lock"><Lock size={13} />Restricted</span> : null}</small></td><td>{x.client}</td><td><StageTag s={x.stage} /></td>
          <td><NextDate m={x} />{x.next_title && <small>{x.next_title}</small>}</td><td><span className="who2"><Avatar name={x.lead} sm />{x.lead}</span></td>
          <td>{plural(x.open_tasks, 'task')}{x.high_risks > 0 && <small className="red">{plural(x.high_risks, 'serious point')}</small>}</td></tr>)}</tbody></table></div> : <Empty>No matters at this stage.</Empty>}</div>}</>
    }}</Load>
  </>
}

const ENQ = { new: ['New', 'intake'], processing: ['With a partner', 'active'], opened: ['Matter opened', 'ok'], declined: ['Declined', ''] } as const
export function Enquiries() {
  const e = useData<Enquiry[]>('/enquiries'), { act, busy } = useAct(), [found, setFound] = useState<Conflict[] | null>(null)
  return <>
    <Head title="Enquiries" sub="People who asked the firm for help. Before we say yes, the system checks that we don’t already act for the other side."><a className="btn" href="#enquire">Open the public form</a></Head>
    <div className="two"><Section title="Inbox"><Load of={e}>{(es) => es.length ? <ul className="enq">{es.map((x) => <li key={x.id}><Avatar name={x.name} /><div><b>{x.name}</b> <span className={`tag ${ENQ[x.status][1]}`}>{ENQ[x.status][0]}</span><small>{x.practice}{x.adverse && `, against ${x.adverse}`}. {when(x.created_at)}</small><p>{x.details}</p></div>
      <div className="acts">{x.status === 'new' ? <button className="main" disabled={busy} onClick={() => act(() => api<Run>('POST', '/runs', { workflow: 'intake', target: x.id }), 'Conflict check done. The engagement letter is waiting for a partner.')}><FileText size={16} />Check and draft letter</button> : x.status === 'processing' ? <a className="btn" href="#approvals">See approval</a> : x.matter_id && <a className="btn" href={`#matter-${x.matter_id}`}>Open matter</a>}</div></li>)}</ul> : <Empty>No enquiries yet.</Empty>}</Load></Section>
    <Section title="Quick conflict check"><p className="note">Someone on the phone? Check the names first. Company endings such as Ltd. are ignored.</p>
      <Form className="panel" onSubmit={(f) => act(() => api<Conflict[]>('POST', '/conflicts', f)).then((r) => r && setFound(r))}><Field label="Person or company asking"><input id="cc-n" name="name" required maxLength={120} placeholder="Frostline Logistics" /></Field><Field label="Other side (optional)"><input id="cc-a" name="adverse" maxLength={120} placeholder="Brinewave Foods" /></Field><div className="acts"><button className="main" disabled={busy}>Check</button></div></Form>
      {found && (found.length ? <ul className="rows">{found.map((x) => <li key={x.text}><div className="row"><span className={`tag ${x.level === 'conflict' ? 'high' : 'medium'}`} style={{ display: 'inline-flex' }}>{x.level === 'conflict' ? 'Conflict' : 'Look closer'}</span><p>{x.text}.</p></div></li>)}</ul> : <p className="seal">No match on any matter.</p>)}</Section></div>
  </>
}

function AddDeadline({ id, close }: { id: string; close: () => void }) {
  const rules = useData<{ id: string; label: string; trigger: string }[]>('/deadline-rules'), { act, busy } = useAct()
  const [rule, setRule] = useState(''), [from, setFrom] = useState(''), [preview, setPreview] = useState<Deadline[]>([])
  const look = async (r: string, d: string) => { setRule(r); setFrom(d); setPreview(r && d ? await api<Deadline[]>('POST', `/deadline-rules/${r}`, { from: d }).catch(() => []) : []) }
  const chosen = rules.data?.find((r) => r.id === rule)
  return <Form className="panel" onSubmit={(f) => act(() => api('POST', `/matters/${id}/deadlines`, rule ? { rule, from } : { title: f.title, due_on: f.due_on, kind: f.kind }), 'Date added').then((r) => r && close())}>
    <Field label="How is it counted?"><select id="dl-rule" value={rule} onChange={(e) => look(e.target.value, from)}><option value="">I know the date</option>{rules.data?.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></Field>
    {chosen ? <><Field label={chosen.trigger}><input id="dl-from" type="date" required value={from} onChange={(e) => look(rule, e.target.value)} /></Field>
      {preview.length > 0 && <ul className="preview">{preview.map((p) => <li key={p.title}><b>{fullDay(p.due_on)}</b> {p.title}<small>{p.basis}</small></li>)}<li><small>Check these against the facts before relying on them. Court holidays are not taken into account.</small></li></ul>}</>
      : <><Field label="What is due"><input id="dl-title" name="title" required maxLength={200} /></Field><div className="pair"><Field label="Date"><input id="dl-due" name="due_on" type="date" required /></Field><Field label="Type"><select id="dl-kind" name="kind"><option value="hearing">Hearing</option><option value="filing">Filing</option><option value="limitation">Limitation</option><option value="internal">Internal</option></select></Field></div></>}
    <div className="acts"><button className="main" disabled={busy}>Add</button><button type="button" onClick={close}>Cancel</button></div>
  </Form>
}

export function MatterView({ id }: { id: string }) {
  const d = useData<MatterFull>(`/matters/${id}`), { act, busy } = useAct(), { user, users } = useSession()
  const [open, setOpen] = useState<'' | 'deadline' | 'task' | 'doc' | 'team' | 'time'>('')
  const t = todayIN(), partner = user.role === 'partner'
  return <Load of={d}>{(m) => <>
    <Head title={m.title} sub={<>{m.ref}, {m.practice}. {m.lead} leads for {m.client}.{m.court && <> {m.court}{m.case_no && `, ${m.case_no}`}.</>}</>}>
      <button className="main" disabled={busy} onClick={() => act(() => api('POST', '/runs', { workflow: 'hearing', target: id }), 'Brief drafted. It is waiting for a partner.')}>Prepare for hearing</button>
      <a className="btn" href={`#messages-${id}`}>Write to client</a>
    </Head>
    <div className="stages" role="group" aria-label="Stage">{STAGES.map((s, i) => <button key={s} className={i < STAGES.indexOf(m.stage) ? 'past' : ''} aria-pressed={m.stage === s} disabled={busy || (s === 'closed' && !partner)} onClick={() => m.stage !== s && act(() => api('PATCH', `/matters/${id}`, { stage: s }), `Moved to ${s}`)}>{cap(s)}</button>)}</div>
    <p className="lead">{m.summary}</p>
    <div className="two">
      <div>
        <Section title="Dates" side={<button onClick={() => setOpen(open === 'deadline' ? '' : 'deadline')}>Add date</button>}>
          {open === 'deadline' && <AddDeadline id={id} close={() => setOpen('')} />}
          {m.deadlines.length ? <ul className="checks">{m.deadlines.map((x) => <li key={x.id} className={x.done ? 'done' : ''}><label><input id={x.id} type="checkbox" checked={!!x.done} disabled={busy} onChange={() => act(() => api('PATCH', `/deadlines/${x.id}`, { done: !x.done }))} /><span>{x.title}<small className={!x.done && x.due_on < t ? 'red' : ''}>{fullDay(x.due_on)}{x.basis && `. ${x.basis}`}</small></span></label></li>)}</ul> : <Empty>No dates yet.</Empty>}
        </Section>
        <Section title="Tasks" side={<button onClick={() => setOpen(open === 'task' ? '' : 'task')}>Add task</button>}>
          {open === 'task' && <Form className="panel" onSubmit={(f) => act(() => api('POST', `/matters/${id}/tasks`, { title: f.title, assignee_id: f.who || null, due_on: f.due || null }), 'Task added').then((r) => r && setOpen(''))}>
            <Field label="Task"><input id="t-title" name="title" required maxLength={200} /></Field><div className="pair"><Field label="For"><select id="t-who" name="who" defaultValue={user.id}>{users.filter((u) => !m.restricted || m.team.some((x) => x.id === u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field><Field label="Due"><input id="t-due" name="due" type="date" /></Field></div>
            <div className="acts"><button className="main" disabled={busy}>Add</button><button type="button" onClick={() => setOpen('')}>Cancel</button></div></Form>}
          {m.tasks.length ? <ul className="checks">{m.tasks.map((x) => <li key={x.id} className={x.done ? 'done' : ''}><label><input id={x.id} type="checkbox" checked={!!x.done} disabled={busy} onChange={() => act(() => api('PATCH', `/tasks/${x.id}`, { done: !x.done }))} /><span>{x.title}<small className={!x.done && x.due_on && x.due_on < t ? 'red' : ''}>{[x.assignee, x.due_on && shortDay(x.due_on)].filter(Boolean).join(', ')}</small></span></label></li>)}</ul> : <Empty>No tasks yet.</Empty>}
        </Section>
        <Section title="Documents" side={<button onClick={() => setOpen(open === 'doc' ? '' : 'doc')}>Add document</button>}>
          {open === 'doc' && <AddDocument matterId={id} close={() => setOpen('')} />}
          <DocList docs={m.documents} />
        </Section>
      </div>
      <div>
        <Section title="People" side={partner && <button onClick={() => setOpen(open === 'team' ? '' : 'team')}>Change team</button>}>
          {open === 'team' ? <form className="panel" onSubmit={(e) => { e.preventDefault(); void act(() => api('PUT', `/matters/${id}/team`, { user_ids: new FormData(e.currentTarget).getAll('u') }), 'Team changed').then((r) => r && setOpen('')) }}>
            <ul className="checks">{users.map((u) => <li key={u.id}><label><input id={`tm-${u.id}`} type="checkbox" name="u" value={u.id} defaultChecked={m.team.some((x) => x.id === u.id)} disabled={u.id === m.lead_id} /><span>{u.name}<small>{u.id === m.lead_id ? 'Leads the matter' : cap(u.role)}</small></span></label></li>)}</ul>
            <div className="acts"><button className="main" disabled={busy}>Save</button><button type="button" onClick={() => setOpen('')}>Cancel</button></div></form>
            : <ul className="people">{[...m.team, ...m.parties].map((u) => <li key={u.id}><Avatar name={u.name} /><div>{u.name}<small>{cap(u.role)}</small></div></li>)}</ul>}
          {partner && <p className="wall">{m.restricted ? 'Only the team can see that this matter exists.' : 'Everyone at the firm can see this matter.'} <button className="link" disabled={busy} onClick={() => act(() => api('PATCH', `/matters/${id}`, { restricted: !m.restricted }), m.restricted ? 'Open to the firm' : 'Restricted to the team')}>{m.restricted ? 'Open to the firm' : 'Restrict to the team'}</button></p>}
        </Section>
        <Section title="Time and fees" side={<button onClick={() => setOpen(open === 'time' ? '' : 'time')}>Record time</button>}>
          {open === 'time' && <Form className="panel" onSubmit={(f) => act(() => api('POST', `/matters/${id}/time`, { worked_on: f.day, minutes: Math.round(Number(f.hours) * 60), note: f.note }), 'Time recorded').then((r) => r && setOpen(''))}>
            <div className="pair"><Field label="Day"><input id="te-day" name="day" type="date" required max={t} defaultValue={t} /></Field><Field label="Hours"><input id="te-h" name="hours" type="number" required min={0.1} max={24} step={0.1} defaultValue={1} /></Field></div>
            <Field label="Work done"><input id="te-note" name="note" required maxLength={300} placeholder="Drafting the rejoinder" /></Field>
            <div className="acts"><button className="main" disabled={busy}>Save</button><button type="button" onClick={() => setOpen('')}>Cancel</button></div></Form>}
          <div className="totals"><div><b>{hours(m.time.minutes)}</b><span>recorded</span></div>{m.time.fees !== null && <div><b>{rupees(m.time.fees, true)}</b><span>in fees</span></div>}</div>
          {m.time.rows.length ? <ul className="rows">{m.time.rows.slice(0, 5).map((x) => <li key={x.id}><div className="row"><b>{x.note}</b><span>{x.user}, {shortDay(x.worked_on)}</span></div><span className="nw">{hours(x.minutes)}{x.fee !== null && `, ${rupees(x.fee, true)}`}</span></li>)}</ul> : <Empty>No time recorded yet.</Empty>}
        </Section>
        {m.runs.map((r) => <Section key={r.id} title={r.title.split(':')[0]!} side={<span className={`run ${r.status}`}>{RUN_LABEL[r.status]}</span>}><Steps steps={r.steps} /></Section>)}
        <Section title="Activity">{m.activity.length ? <ul className="feed">{m.activity.map((a) => <li key={a.id}><span>{a.detail}</span><small>{a.user ?? 'System'}, {when(a.at)}</small></li>)}</ul> : <Empty>Nothing has happened here yet.</Empty>}</Section>
      </div>
    </div>
  </>}</Load>
}
