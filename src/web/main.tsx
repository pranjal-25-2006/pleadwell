import '@fontsource-variable/hanken-grotesk'
import '@fontsource-variable/newsreader'
import './style.css'
import { Bell, BookOpen, Briefcase, CalendarClock, CalendarDays, ChevronDown, CircleHelp, FileText, Inbox, LayoutDashboard, LogOut, Menu, MessagesSquare, ScrollText, Search, ShieldCheck, Workflow, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Overview as OverviewData, SearchHit } from '../shared/types.ts'
import { api, ApiError, DEMO, refresh, useData } from './api.ts'
import { Approvals, Log, Workflows } from './pages/firm.tsx'
import { Documents, DocumentView } from './pages/documents.tsx'
import { Calendar } from './pages/calendar.tsx'
import { Guide } from './pages/guide.tsx'
import { Enquiries, MatterView, Matters } from './pages/matters.tsx'
import { Enquire, Login } from './pages/outside.tsx'
import { Overview } from './pages/overview.tsx'
import { Messages, Research } from './pages/desk.tsx'
import { Avatar, cap, Load, Logo, SessionCtx, ToastCtx, useAct, useSession, type Session } from './ui.tsx'

function useHash() {
  const [h, set] = useState(location.hash.slice(1) || 'today')
  useEffect(() => { const f = () => { set(location.hash.slice(1) || 'today'); scrollTo(0, 0) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return h
}
function route(h: string) {
  const at = (p: string) => (h.startsWith(p) ? h.slice(p.length) : null)
  const matter = at('matter-'), doc = at('document-'), thread = at('messages-')
  if (matter) return <MatterView key={matter} id={matter} />
  if (doc) return <DocumentView key={doc} id={doc} />
  if (thread) return <Messages id={thread} />
  switch (h) {
    case 'calendar': return <Calendar />
    case 'enquiries': return <Enquiries />
    case 'matters': return <Matters />
    case 'guide': return <Guide />
    case 'documents': return <Documents />
    case 'research': return <Research />
    case 'messages': return <Messages id={null} />
    case 'workflows': return <Workflows />
    case 'approvals': return <Approvals />
    case 'log': return <Log />
    default: return <Overview />
  }
}
const NAV: [string, [string, string, LucideIcon][]][] = [
  ['Firm', [['today', 'Dashboard', LayoutDashboard], ['calendar', 'Calendar', CalendarDays], ['enquiries', 'Enquiries', Inbox], ['matters', 'Matters', Briefcase], ['messages', 'Client messages', MessagesSquare]]],
  ['Legal work', [['documents', 'Contract review', FileText], ['research', 'Legal research', BookOpen], ['workflows', 'Workflows', Workflow], ['approvals', 'Approvals', ShieldCheck]]],
  ['Reference', [['log', 'Activity log', ScrollText], ['guide', 'How it works', CircleHelp]]],
]

function Find() {
  const [q, setQ] = useState(''), [hits, setHits] = useState<SearchHit[] | null>(null)
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return }
    let live = true
    const t = setTimeout(() => api<SearchHit[]>('GET', `/search?q=${encodeURIComponent(q)}`).then((h) => { if (live) setHits(h) }, () => {}), 180)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); box.current?.focus() } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])
  const close = () => { setQ(''); setHits(null) }
  return <div className="find" onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
    <Search size={17} aria-hidden="true" /><input id="find" ref={box} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the firm" aria-label="Search" autoComplete="off" /><kbd>Ctrl K</kbd>
    {hits && <ul>{hits.length ? hits.map((h) => <li key={h.kind + h.id}><a href={h.kind === 'authority' ? '#research' : `#${h.kind}-${h.id}`} onClick={close}><b>{h.title}</b><span>{h.kind === 'authority' ? 'Law' : h.kind === 'matter' ? 'Matter' : 'Document'}, {h.detail}</span></a></li>) : <li className="none">Nothing matches “{q}”.</li>}</ul>}
  </div>
}

/** A button with a panel under it. Closes on Escape, on a click elsewhere and after a choice. */
function Drop({ button, label, className, children }: { button: ReactNode; label: string; className?: string; children: ReactNode }) {
  const [open, set] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) set(false) }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { set(false); box.current?.querySelector('button')?.focus() } }
    addEventListener('pointerdown', off); addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', off); removeEventListener('keydown', esc) }
  }, [open])
  return <div className="drop" ref={box}><button className={className} aria-label={label} aria-expanded={open} onClick={() => set(!open)}>{button}</button>{open && <div className="menu" onClick={(e) => { if ((e.target as HTMLElement).closest('a,button')) set(false) }}>{children}</div>}</div>
}

function Shell({ h, onUser }: { h: string; onUser: () => void }) {
  const s = useSession(), o = useData<OverviewData>('/overview'), { act } = useAct(), [open, setOpen] = useState(false)
  const base = h.startsWith('matter-') ? 'matters' : h.startsWith('document-') ? 'documents' : h.startsWith('messages-') ? 'messages' : h
  const all = NAV.flatMap(([, xs]) => xs), here = all.find(([k]) => k === base) ?? all[0]!
  useEffect(() => { setOpen(false); document.title = `${here[1]} | Pleadwell` }, [h])
  const badge: Record<string, number | undefined> = { approvals: o.data?.approvals, enquiries: o.data?.counts.enquiries }
  const late = o.data?.docket.filter((d) => d.due_on < o.data!.today).length ?? 0, soon = o.data?.docket.filter((d) => d.kind === 'limitation').length ?? 0
  const alerts: [LucideIcon, string, string][] = o.data ? [[ShieldCheck, o.data.approvals, 'waiting for a partner’s approval', '#approvals'], [Inbox, o.data.counts.enquiries, 'new to check for conflicts', '#enquiries'], [CalendarClock, late, 'past due', '#calendar'], [CalendarClock, soon, 'limitation dates in two weeks', '#calendar']].filter((x) => x[1]).map(([i, n, t, a]) => [i as LucideIcon, `${n} ${t}`, a as string]) : []
  const switchTo = async (id: string) => { if (import.meta.env.MODE === 'demo') (await import('./demo.ts')).actAs(id); onUser() }
  return <div className="shell">
    <button className={`scrim ${open ? 'open' : ''}`} aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
    <nav className={`side ${open ? 'open' : ''}`} aria-label="Main">
      <a className="logo" href="#today"><Logo />Pleadwell</a>
      {NAV.map(([group, xs]) => <div key={group}><h2>{group}</h2><ul>{xs.filter(([k]) => k !== 'log' || s.user.role === 'partner').map(([k, l, Icon]) => <li key={k}><a href={`#${k}`} aria-current={here[0] === k ? 'page' : undefined}><Icon size={18} aria-hidden="true" />{l}{!!badge[k] && <em>{badge[k]}</em>}</a></li>)}</ul></div>)}
      <div className="rule"><b><ShieldCheck size={16} aria-hidden="true" />A lawyer decides</b>Drafts stay inside until a partner approves them.</div>
    </nav>
    <div>
      <header className="top"><button className="icon burger" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={19} /></button>
        <div className="crumb"><a href="#today">Marlowe Iyer &amp; Co.</a><span>/</span><b>{here[1]}</b></div><Find />
        <Drop className="icon" label={`Notifications, ${alerts.length}`} button={<><Bell size={18} />{alerts.length > 0 && <i className="dot" />}</>}><h2>Needs you</h2>{alerts.length ? <ul>{alerts.map(([Icon, t, a]) => <li key={t}><a href={a}><Icon size={17} aria-hidden="true" />{t}</a></li>)}</ul> : <p>You’re up to date.</p>}</Drop>
        <Drop className="me" label={`${s.user.name}, ${s.user.role}`} button={<><Avatar name={s.user.name} /><span>{s.user.name}<small>{cap(s.user.role)}</small></span><ChevronDown size={16} /></>}>
          {DEMO ? <><h2>Look at the firm as</h2><ul>{s.users.map((u) => <li key={u.id}><button aria-pressed={u.id === s.user.id} onClick={() => switchTo(u.id)}><Avatar name={u.name} sm /><span>{u.name}<small>{cap(u.role)}</small></span></button></li>)}</ul></>
            : <><p><b>{s.user.name}</b><small>{s.user.email}</small></p><ul><li><button onClick={() => act(() => api('POST', '/logout')).then(() => dispatchEvent(new Event('signed-out')))}><LogOut size={17} />Sign out</button></li></ul></>}</Drop>
      </header>
      <main>{route(h)}<p className="foot">{s.engine === 'claude' ? 'Drafting and research by Claude.' : 'Drafting and research by the built-in rules engine.'} The firm, its clients and its cases are invented.{DEMO && ' This demo keeps its data in the page and starts over when you reload.'}</p></main>
    </div>
  </div>
}

function App() {
  const h = useHash()
  const [session, setSession] = useState<Session | null | undefined>(undefined), [err, setErr] = useState<string>()
  const [toast, setToast] = useState<{ m: string; bad?: boolean } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const say = useCallback((m: string, bad?: boolean) => { setToast({ m, bad }); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(null), bad ? 7000 : 3500) }, [])
  const load = useCallback(() => { setErr(undefined); api<Session>('GET', '/me').then((s) => { setSession(s); refresh() }, (e: ApiError) => (e.status === 401 ? setSession(null) : setErr(e.message))) }, [])
  useEffect(() => { load(); const out = () => setSession(null); addEventListener('signed-out', out); return () => removeEventListener('signed-out', out) }, [load])
  return <ToastCtx.Provider value={say}>
    {h === 'enquire' ? <Enquire /> : session ? <SessionCtx.Provider value={session}><Shell key={session.user.id} h={h} onUser={load} /></SessionCtx.Provider> : session === null ? <Login onIn={load} /> : <Load of={{ error: err }}>{() => null}</Load>}
    <div className={`toast ${toast?.bad ? 'bad' : ''}`} role="status" hidden={!toast}>{toast?.m}</div>
  </ToastCtx.Provider>
}
createRoot(document.getElementById('root')!).render(<App />)
