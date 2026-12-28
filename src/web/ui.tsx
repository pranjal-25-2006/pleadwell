import { Circle, CircleAlert, CircleCheck, CircleMinus, Clock } from 'lucide-react'
import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react'
import type { Engine, RunStep, Severity, Stage, User } from '../shared/types.ts'
import { refresh } from './api.ts'

export interface Session { user: User; users: User[]; engine: Engine }
export const SessionCtx = createContext<Session>(null!)
export const useSession = () => useContext(SessionCtx)
export const ToastCtx = createContext<(m: string, bad?: boolean) => void>(() => {})

/** Wraps a change: one at a time, errors shown, and every view re-read afterwards. */
export function useAct() {
  const toast = useContext(ToastCtx)
  const [busy, setBusy] = useState(false)
  const act = async <T,>(fn: () => Promise<T>, done?: string): Promise<T | undefined> => {
    if (busy) return
    setBusy(true)
    try { const r = await fn(); refresh(); if (done) toast(done); return r }
    catch (e) { toast((e as Error).message, true) }
    finally { setBusy(false) }
  }
  return { act, busy }
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o })
const asDay = (d: string) => new Date(d.slice(0, 10) + 'T00:00:00Z')
export const shortDay = (d: string) => fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(asDay(d))
export const fullDay = (d: string) => fmt({ day: 'numeric', month: 'short', year: 'numeric' }).format(asDay(d))
export const weekday = (d: string) => fmt({ weekday: 'short' }).format(asDay(d))
export const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
export const todayIN = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
export const plus = (d: string, n: number) => { const x = asDay(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
export const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** Rupees the way they are written in India: ₹4.2L is 4,20,000. */
export const rupees = (n: number, full = false) => full || n < 100000 ? `₹${Math.round(n).toLocaleString('en-IN')}` : n < 1e7 ? `₹${Number((n / 1e5).toFixed(1))}L` : `₹${Number((n / 1e7).toFixed(2))}Cr`
export const hours = (min: number) => `${Number((min / 60).toFixed(1))}h`
export const STAGE_COLOR: Record<Stage, string> = { intake: 'var(--c4)', active: 'var(--c2)', litigation: 'var(--c1)', settlement: 'var(--c3)', closed: 'var(--c0)' }
export const StageTag = ({ s }: { s: Stage }) => <span className={`tag ${s}`}>{cap(s)}</span>
export const Avatar = ({ name, sm }: { name: string; sm?: boolean }) => <span className={`av ${sm ? 'sm' : ''}`} aria-hidden="true">{name.split(' ').slice(0, 2).map((w) => w[0]).join('')}</span>

/** A seal press: the mark a firm puts on a paper once someone has read it. */
export const Logo = () => <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#d2466f" /><path d="M9 8.5h9.2a5.8 5.8 0 0 1 0 11.6H13V24H9zm4 3.6v4.4h4.8a2.2 2.2 0 0 0 0-4.4z" fill="#fff" /><circle cx="22.5" cy="23" r="2" fill="#fff" /></svg>

export const Sev = ({ s }: { s: Severity }) => <span className={`tag ${s}`}>{s === 'high' ? 'Serious' : s === 'medium' ? 'Worth raising' : 'Minor'}</span>
export const Head = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => <header className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="acts">{children}</div>}</header>
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>
export function Load<T>({ of, children }: { of: { data?: T; error?: string }; children: (d: T) => ReactNode }) {
  if (of.data !== undefined) return <>{children(of.data)}</>
  if (of.error) return <div className="empty"><p>{of.error}</p><button onClick={refresh}>Try again</button></div>
  return <p className="empty" role="status">Loading…</p>
}
export const Section = ({ title, children, side }: { title: string; children: ReactNode; side?: ReactNode }) => <section className="card"><div className="ch"><h2>{title}</h2>{side && <div className="cs">{side}</div>}</div>{children}</section>
const STEP_ICON = { todo: <Circle size={20} />, done: <CircleCheck size={20} />, waiting: <Clock size={20} />, failed: <CircleAlert size={20} />, skipped: <CircleMinus size={20} /> }
export const Steps = ({ steps }: { steps: RunStep[] }) => <ol className="steps">{steps.map((s) => <li key={s.idx} className={s.status}>{STEP_ICON[s.status]}<b>{s.label}</b>{s.output && <span>{s.output}</span>}<i>{{ todo: 'Not started', done: 'Done', waiting: 'Waiting', failed: 'Failed', skipped: 'Skipped' }[s.status]}</i></li>)}</ol>
export const RUN_LABEL = { running: 'Running', waiting: 'Needs a partner', done: 'Finished', rejected: 'Rejected', failed: 'Stopped' }
export function Form({ onSubmit, children, className }: { onSubmit: (f: Record<string, string>, el: HTMLFormElement) => void; children: ReactNode; className?: string }) {
  return <form className={className} onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const el = e.currentTarget; onSubmit(Object.fromEntries([...new FormData(el)].filter((x): x is [string, string] => typeof x[1] === 'string')), el) }}>{children}</form>
}
export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
