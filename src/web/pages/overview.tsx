import type { Overview as Data } from '../../shared/types.ts'
import { api, useData } from '../api.ts'
import { Empty, fullDay, Head, Load, plural, plus, RUN_LABEL, Section, shortDay, useAct, useSession, weekday } from '../ui.tsx'

const KIND = { hearing: 'Hearing', filing: 'Filing', limitation: 'Limitation', internal: 'Internal' }
export function Overview() {
  const d = useData<Data>('/overview'), { user } = useSession(), { act, busy } = useAct()
  return <Load of={d}>{(o) => {
    const days = Array.from({ length: 14 }, (_, i) => plus(o.today, i))
    const late = o.docket.filter((x) => x.due_on < o.today)
    const listed = [...new Set(o.docket.map((x) => x.due_on))]
    const law = o.docket.filter((x) => x.kind === 'limitation').length
    return <>
      <Head title={`${plural(o.docket.length, 'date')} in the next two weeks`} sub={`${fullDay(o.today)}. ${plural(o.counts.matters, 'open matter')}, ${plural(law, 'limitation date')}${late.length ? `, ${late.length} already past` : ''}.`} />
      <div className="docket">
        <div className="strip" aria-hidden="true">{days.map((day) => { const xs = o.docket.filter((x) => x.due_on === day); return <div key={day} className={`${day === o.today ? 'now' : ''} ${['Sat', 'Sun'].includes(weekday(day)) ? 'off' : ''}`}><span>{weekday(day)}</span><b>{Number(day.slice(8))}</b><i>{xs.map((x) => <u key={x.id} className={x.kind} />)}</i></div> })}</div>
        {listed.length ? <ol className="list">{listed.map((day) => <li key={day} className={day < o.today ? 'late' : ''}><time dateTime={day}>{day === o.today ? 'Today' : shortDay(day)}</time>
          <div>{o.docket.filter((x) => x.due_on === day).map((x) => <a key={x.id} href={`#matter-${x.matter_id}`}><u className={x.kind} /><span><b>{x.title}</b><small>{x.matter}</small></span><em>{KIND[x.kind]}</em></a>)}</div></li>)}</ol> : <Empty>Nothing is listed in the next two weeks.</Empty>}
      </div>
      <div className="two">
        <Section title="Needs attention">
          <ul className="rows">
            {user.role === 'partner' && o.approvals > 0 && <li><a href="#approvals"><b>{plural(o.approvals, 'draft')} waiting for you</b><span>Nothing leaves the firm until a partner approves it</span></a></li>}
            {o.counts.enquiries > 0 && <li><a href="#matters"><b>{plural(o.counts.enquiries, 'new enquiry', 'new enquiries')}</b><span>Run the conflict check and open a matter</span></a></li>}
            {o.attention.map((a) => <li key={a.matter_id}><a href={`#matter-${a.matter_id}`}><b>{a.reason}</b><span>{a.ref} {a.matter}</span></a></li>)}
          </ul>
        </Section>
        <div>
          <Section title="Your tasks">{o.my_tasks.length ? <ul className="checks">{o.my_tasks.map((t) => <li key={t.id}><label><input id={`o-${t.id}`} type="checkbox" checked={false} disabled={busy} onChange={() => act(() => api('PATCH', `/tasks/${t.id}`, { done: true }), 'Task done')} /><span>{t.title}<small className={t.due_on && t.due_on < o.today ? 'red' : ''}>{t.ref}{t.due_on && `, due ${shortDay(t.due_on)}`}</small></span></label></li>)}</ul> : <Empty>You have no open tasks.</Empty>}</Section>
          {o.runs.length > 0 && <Section title="Recent workflows"><ul className="rows">{o.runs.map((r) => <li key={r.id}><a href="#workflows"><b>{r.title}</b><span>{RUN_LABEL[r.status]}</span></a></li>)}</ul></Section>}
        </div>
      </div>
    </>
  }}</Load>
}
