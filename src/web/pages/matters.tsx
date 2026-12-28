import { useState } from 'react'
import { STAGES, type Deadline, type Enquiry, type MatterFull, type MatterRow, type Run } from '../../shared/types.ts'
import { api, useData } from '../api.ts'
import { cap, Empty, Field, Form, fullDay, Head, Load, plural, RUN_LABEL, Section, shortDay, Steps, todayIN, useAct, useSession, when } from '../ui.tsx'
import { DocList, AddDocument } from './documents.tsx'

export function Matters() {
  const m = useData<MatterRow[]>('/matters'), e = useData<Enquiry[]>('/enquiries'), { act, busy } = useAct()
  const [stage, setStage] = useState('open')
  const t = todayIN()
  return <>
    <Head title="Matters" sub="Every matter starts as an enquiry, so nothing opens without a conflict check."><a className="btn" href="#enquire">Enquiry form</a></Head>
    <Load of={e}>{(es) => { const fresh = es.filter((x) => x.status === 'new'); return fresh.length ? <Section title="New enquiries"><ul className="enq">{fresh.map((x) => <li key={x.id}><div><b>{x.name}</b><span>{x.practice}{x.adverse && `, against ${x.adverse}`}</span><p>{x.details}</p></div>
      <button className="main" disabled={busy} onClick={() => act(() => api<Run>('POST', '/runs', { workflow: 'intake', target: x.id }), 'Conflict check done. The engagement letter is waiting for a partner.')}>Check conflicts and draft letter</button></li>)}</ul></Section> : null }}</Load>
    <Load of={m}>{(ms) => {
      const rows = ms.filter((x) => (stage === 'open' ? x.stage !== 'closed' : x.stage === stage))
      return <Section title="All matters" side={<div className="tabs" role="group" aria-label="Stage">{['open', ...STAGES].map((s) => <button key={s} aria-pressed={stage === s} onClick={() => setStage(s)}>{cap(s)} <i>{ms.filter((x) => (s === 'open' ? x.stage !== 'closed' : x.stage === s)).length}</i></button>)}</div>}>
        {rows.length ? <div className="scroll"><table><thead><tr><th>Matter</th><th>Next date</th><th>Lead</th><th>Stage</th><th>Open</th></tr></thead><tbody>{rows.map((x) => <tr key={x.id}>
          <td><a href={`#matter-${x.id}`}><b>{x.title}</b></a><small>{x.ref}, {x.practice}{x.restricted ? <span className="lock">Restricted</span> : null}</small></td>
          <td className={x.next_date && x.next_date < t ? 'red' : ''}>{x.next_date ? <>{shortDay(x.next_date)}<small>{x.next_title}</small></> : <small>None set</small>}</td><td>{x.lead}</td><td>{cap(x.stage)}</td>
          <td>{plural(x.open_tasks, 'task')}{x.high_risks > 0 && <small className="red">{plural(x.high_risks, 'serious point')}</small>}</td></tr>)}</tbody></table></div> : <Empty>No matters at this stage.</Empty>}
      </Section>
    }}</Load>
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
  const [open, setOpen] = useState<'' | 'deadline' | 'task' | 'doc' | 'team'>('')
  const t = todayIN(), partner = user.role === 'partner'
  return <Load of={d}>{(m) => <>
    <Head title={m.title} sub={<>{m.ref}, {m.practice}. {m.lead} leads for {m.client}.{m.court && <> {m.court}{m.case_no && `, ${m.case_no}`}.</>}</>}>
      <button className="main" disabled={busy} onClick={() => act(() => api('POST', '/runs', { workflow: 'hearing', target: id }), 'Brief drafted. It is waiting for a partner.')}>Prepare for hearing</button>
      <a className="btn" href={`#messages-${id}`}>Write to client</a>
    </Head>
    <div className="stages" role="group" aria-label="Stage">{STAGES.map((s) => <button key={s} aria-pressed={m.stage === s} disabled={busy || (s === 'closed' && !partner)} onClick={() => m.stage !== s && act(() => api('PATCH', `/matters/${id}`, { stage: s }), `Moved to ${s}`)}>{cap(s)}</button>)}</div>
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
            : <dl>{m.team.map((u) => <div key={u.id}><dt>{u.name}</dt><dd>{cap(u.role)}</dd></div>)}{m.parties.map((p) => <div key={p.id}><dt>{p.name}</dt><dd>{cap(p.role)}</dd></div>)}</dl>}
          {partner && <p className="wall">{m.restricted ? 'Only the team can see that this matter exists.' : 'Everyone at the firm can see this matter.'} <button className="link" disabled={busy} onClick={() => act(() => api('PATCH', `/matters/${id}`, { restricted: !m.restricted }), m.restricted ? 'Open to the firm' : 'Restricted to the team')}>{m.restricted ? 'Open to the firm' : 'Restrict to the team'}</button></p>}
        </Section>
        {m.runs.map((r) => <Section key={r.id} title={r.title.split(':')[0]!} side={<span className={`run ${r.status}`}>{RUN_LABEL[r.status]}</span>}><Steps steps={r.steps} /></Section>)}
        <Section title="Activity">{m.activity.length ? <ul className="feed">{m.activity.map((a) => <li key={a.id}><span>{a.detail}</span><small>{a.user ?? 'System'}, {when(a.at)}</small></li>)}</ul> : <Empty>Nothing has happened here yet.</Empty>}</Section>
      </div>
    </div>
  </>}</Load>
}
