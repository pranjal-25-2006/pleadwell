import { AlertTriangle, ArrowRight, Briefcase, CalendarClock, Inbox, IndianRupee, Clock, ShieldCheck, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Analytics, MatterRow, Overview as Data } from '../../shared/types.ts'
import { api, useData } from '../api.ts'
import { Area, Bars, Card, Columns, Donut, Legend, monthName, Spark, Stack } from '../charts.tsx'
import { cap, Empty, Head, hours, Load, plural, plus, RUN_LABEL, rupees, shortDay, STAGE_COLOR, StageTag, useAct, useSession, weekday } from '../ui.tsx'

const KIND = { hearing: 'Hearing', filing: 'Filing', limitation: 'Limitation', internal: 'Internal' }
function Kpi({ icon: Icon, label, value, note, href, hot, spark }: { icon: LucideIcon; label: string; value: ReactNode; note: ReactNode; href: string; hot?: boolean; spark?: number[] }) {
  return <a className={`kpi ${hot ? 'hot' : ''}`} href={href}><span><Icon size={17} aria-hidden="true" />{label}</span><b>{value}</b><small>{note}</small>{spark && <Spark values={spark} color="var(--c1)" />}</a>
}
export function Overview() {
  const d = useData<Data>('/overview'), [span, setSpan] = useState<'6' | '12'>('6'), a = useData<Analytics>(`/analytics?months=${span}`), ms = useData<MatterRow[]>('/matters'), { user } = useSession(), { act, busy } = useAct()
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date()))
  return <Load of={d}>{(o) => {
    const days = Array.from({ length: 14 }, (_, i) => plus(o.today, i)), listed = [...new Set(o.docket.map((x) => x.due_on))].slice(0, 5), law = o.docket.filter((x) => x.kind === 'limitation').length
    return <>
      <Head title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${user.name.split(' ')[0]}`} sub={new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(o.today + 'T00:00:00Z'))}><a className="btn" href="#research">Ask a legal question</a><a className="btn main" href="#enquire">New enquiry</a></Head>
      <div className="kpis">
        <Kpi icon={Briefcase} label="Open matters" value={o.counts.matters} note={a.data ? `${a.data.kpi.opened_this_month} opened this month` : ' '} href="#matters" />
        <Kpi icon={CalendarClock} label="Next 14 days" value={o.docket.length} note={plural(law, 'limitation date')} href="#calendar" />
        <Kpi icon={ShieldCheck} label="To approve" value={o.approvals} note={o.approvals ? 'Waiting for a partner' : 'All clear'} href="#approvals" hot={o.approvals > 0} />
        <Kpi icon={Inbox} label="New enquiries" value={o.counts.enquiries} note={o.counts.enquiries ? 'Need a conflict check' : 'All handled'} href="#enquiries" />
        <Kpi icon={AlertTriangle} label="Serious risks" value={a.data?.kpi.high_risks ?? '–'} note={`${plural(o.counts.unreviewed, 'contract')} to review`} href="#documents" />
        {(() => { const k = a.data?.kpi; if (!k) return <Kpi icon={Clock} label="This month" value="–" note=" " href="#today" />
          const [now, was] = k.fees !== null ? [k.fees, k.fees_before!] : [k.minutes, k.minutes_before], pct = was ? Math.round(((now - was) / was) * 100) : null
          return <Kpi icon={k.fees !== null ? IndianRupee : Clock} label={k.fees !== null ? 'Fees this month' : 'Hours this month'} value={k.fees !== null ? rupees(k.fees) : hours(k.minutes)} note={pct === null ? 'No figure last month' : `${pct >= 0 ? '+' : '−'}${Math.abs(pct)}% vs ${monthName(a.data!.months.at(-2)!.month)} to date`} href="#today" spark={a.data!.months.map((m) => m.fees ?? m.minutes)} /> })()}
      </div>
      <Load of={a}>{(x) => { const labels = x.months.map((m) => monthName(m.month)), long = x.months.map((m) => monthName(m.month, true)), money = x.kpi.fees !== null
        const pick = <select id="span" aria-label="Period" value={span} onChange={(e) => setSpan(e.target.value as '6' | '12')}><option value="6">6 months</option><option value="12">12 months</option></select>
        const vol = [{ name: 'Opened', color: 'var(--c1)', values: x.months.map((m) => m.opened) }, { name: 'Closed', color: 'var(--c0)', values: x.months.map((m) => m.closed) }]
        return <div className="grid">
          <Card className="w8" title="Matters opened and closed" sub={`${x.months.reduce((s, m) => s + m.opened, 0)} opened and ${x.months.reduce((s, m) => s + m.closed, 0)} closed in ${span} months`} side={pick} table={{ head: ['Month', 'Opened', 'Closed'], rows: x.months.map((m) => [monthName(m.month, true), m.opened, m.closed]) }}><Legend items={vol.map((v) => [v.name, v.color])} /><Columns labels={labels} long={long} series={vol} format={String} whole height={300} label="Matters opened and closed by month" /></Card>
          <Card className="w4" title="Matters by stage" sub="Every matter you can see"><Donut unit="matters" parts={o.stages.map((s) => ({ name: cap(s.stage), n: s.n, color: STAGE_COLOR[s.stage] }))} /></Card>
          <Card className="w8" title={money ? 'Fees recorded' : 'Hours recorded'} sub={`${labels.at(-1)} is the month so far`} table={{ head: ['Month', 'Hours', ...(money ? ['Fees'] : [])], rows: x.months.map((m) => [monthName(m.month, true), hours(m.minutes), ...(money ? [rupees(m.fees!, true)] : [])]) }}><Area labels={labels} long={long} series={[{ name: money ? 'Fees' : 'Hours', color: 'var(--c2)', values: x.months.map((m) => (money ? m.fees! : m.minutes / 60)) }]} format={money ? (n) => rupees(n) : (n) => `${Math.round(n)}h`} label={money ? 'Fees recorded by month' : 'Hours recorded by month'} /></Card>
          <Card className="w4" title="Hours this month" sub="By person"><Bars color="var(--c2)" rows={x.team.map((p) => ({ name: p.name, n: p.minutes, show: hours(p.minutes) }))} /></Card>
          <Card className="w8" title="Coming up" sub="Court dates, filings and limitation dates" side={<a className="more" href="#calendar">Full calendar<ArrowRight size={16} aria-hidden="true" /></a>}>
            <div className="strip" aria-hidden="true">{days.map((day) => { const xs = o.docket.filter((q) => q.due_on === day); return <div key={day} className={`${day === o.today ? 'now' : ''} ${xs.length ? 'has' : ''}`}><span>{weekday(day)}</span><b>{Number(day.slice(8))}</b><i>{xs.slice(0, 3).map((q) => <u key={q.id} className={q.kind} />)}</i></div> })}</div>
            {listed.length ? <ol className="list">{listed.flatMap((day) => o.docket.filter((q) => q.due_on === day)).slice(0, 5).map((q) => <li key={q.id}><a href={`#matter-${q.matter_id}`}><time dateTime={q.due_on} className={q.due_on < o.today ? 'red' : ''}>{q.due_on === o.today ? 'Today' : shortDay(q.due_on)}</time><span><b>{q.title}</b><small>{q.matter}</small></span><em className={`tag ${q.kind}`}>{KIND[q.kind]}</em></a></li>)}</ol> : <Empty>Nothing is listed in the next two weeks.</Empty>}</Card>
          <Card className="w4" title="Open matters by practice" sub="Kinds of work on hand now"><Bars color="var(--c1)" rows={x.practices.slice(0, 7).map((p) => ({ name: p.name, n: p.n, show: String(p.n) }))} /></Card>
          <Card className="w8" title="Matter activity" side={<a className="more" href="#matters">View all<ArrowRight size={16} aria-hidden="true" /></a>}>{ms.data ? <div className="scroll"><table><thead><tr><th>Matter</th><th>Client</th><th>Stage</th><th>Next date</th></tr></thead><tbody>{ms.data.filter((m) => m.stage !== 'closed').slice(0, 6).map((m) => <tr key={m.id}><td><a href={`#matter-${m.id}`}><b>{m.title}</b></a><small>{m.ref}</small></td><td>{m.client}</td><td><StageTag s={m.stage} /></td><td className="nw">{m.next_date ? shortDay(m.next_date) : 'None set'}</td></tr>)}</tbody></table></div> : <Empty>Loading…</Empty>}</Card>
          <Card className="w4" title="Contract risks" sub="Open points by clause">{x.risks.length ? <><Legend items={[['Serious', 'var(--s1)'], ['Worth raising', 'var(--s2)'], ['Minor', 'var(--s3)']]} /><Stack rows={x.risks.slice(0, 7).map((r) => ({ name: r.clause, parts: [{ name: 'Serious', n: r.high, color: 'var(--s1)' }, { name: 'Worth raising', n: r.medium, color: 'var(--s2)' }, { name: 'Minor', n: r.low, color: 'var(--s3)' }] }))} /></> : <Empty>No open points in reviewed contracts.</Empty>}</Card>
        </div> }}</Load>
      <div className="grid">
        <Card className="w4" title="Needs attention"><ul className="rows">{o.attention.slice(0, 6).map((q) => <li key={q.matter_id}><a href={`#matter-${q.matter_id}`}><b>{q.reason}</b><span>{q.matter}</span></a></li>)}</ul>{!o.attention.length && <Empty>Nothing is waiting on you.</Empty>}</Card>
        <Card className="w4" title="Your tasks">{o.my_tasks.length ? <ul className="checks">{o.my_tasks.slice(0, 6).map((t) => <li key={t.id}><label><input id={`o-${t.id}`} type="checkbox" checked={false} disabled={busy} onChange={() => act(() => api('PATCH', `/tasks/${t.id}`, { done: true }), 'Task done')} /><span>{t.title}<small className={t.due_on && t.due_on < o.today ? 'red' : ''}>{t.ref}{t.due_on && `, due ${shortDay(t.due_on)}`}</small></span></label></li>)}</ul> : <Empty>You have no open tasks.</Empty>}</Card>
        <Card className="w4" title="Workflows" side={<a className="more" href="#workflows">Open<ArrowRight size={16} aria-hidden="true" /></a>}>{o.runs.length ? <ul className="rows">{o.runs.map((r) => <li key={r.id}><a href="#workflows"><b>{r.title}</b><span><em className={`run ${r.status}`}>{RUN_LABEL[r.status]}</em></span></a></li>)}</ul> : <Empty>None has run yet. Open an enquiry to start the first one.</Empty>}</Card>
      </div>
    </>
  }}</Load>
}
