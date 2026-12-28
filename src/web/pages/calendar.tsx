import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { Deadline } from '../../shared/types.ts'
import { useData } from '../api.ts'
import { Legend, monthName } from '../charts.tsx'
import { Head, Load, plus, todayIN } from '../ui.tsx'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const step = (m: string, n: number) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7) }
export function Calendar() {
  const t = todayIN(), [month, setMonth] = useState(t.slice(0, 7)), d = useData<Deadline[]>(`/calendar?month=${month}`)
  const first = month + '-01', lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7, start = plus(first, -lead)
  const weeks = Math.ceil((lead + Number(plus(step(month, 1) + '-01', -1).slice(8))) / 7), days = Array.from({ length: weeks * 7 }, (_, i) => plus(start, i))
  return <>
    <Head title={monthName(month, true)} sub="Hearings, filings and limitation dates. A limitation date is the last day the law allows, so missing one can end a case.">
      <button className="icon" aria-label="Previous month" onClick={() => setMonth(step(month, -1))}><ChevronLeft size={19} /></button><button onClick={() => setMonth(t.slice(0, 7))}>Today</button><button className="icon" aria-label="Next month" onClick={() => setMonth(step(month, 1))}><ChevronRight size={19} /></button></Head>
    <Legend items={[['Hearing', 'var(--c2)'], ['Limitation', 'var(--c1)'], ['Filing', 'var(--c4)'], ['Internal', 'var(--c0)']]} />
    <Load of={d}>{(xs) => <div className="cal">{DAYS.map((x) => <b key={x}>{x}</b>)}{days.map((day) => { const on = xs.filter((x) => x.due_on === day); return <div key={day} className={`${day.slice(0, 7) !== month ? 'out' : ''} ${day === t ? 'now' : ''} ${on.length ? '' : 'none'}`}><span>{Number(day.slice(8))}</span>{on.map((x) => <a key={x.id} href={`#matter-${x.matter_id}`} className={`tag ${x.kind} ${x.done ? 'done' : ''}`} title={x.matter}>{x.title}</a>)}</div> })}</div>}</Load>
  </>
}
