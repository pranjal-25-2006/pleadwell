import '@fontsource-variable/hanken-grotesk'
import '@fontsource-variable/newsreader'
import './style.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Overview as OverviewData, SearchHit } from '../shared/types.ts'
import { api, ApiError, DEMO, refresh, useData } from './api.ts'
import { Approvals, Log, Workflows } from './pages/firm.tsx'
import { Documents, DocumentView } from './pages/documents.tsx'
import { MatterView, Matters } from './pages/matters.tsx'
import { Enquire, Login } from './pages/outside.tsx'
import { Overview } from './pages/overview.tsx'
import { Messages, Research } from './pages/desk.tsx'
import { Load, SessionCtx, ToastCtx, useAct, useSession, type Session } from './ui.tsx'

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
    case 'matters': return <Matters />
    case 'documents': return <Documents />
    case 'research': return <Research />
    case 'messages': return <Messages id={null} />
    case 'workflows': return <Workflows />
    case 'approvals': return <Approvals />
    case 'log': return <Log />
    default: return <Overview />
  }
}
const NAV = [['today', 'Today'], ['matters', 'Matters'], ['documents', 'Documents'], ['research', 'Research'], ['messages', 'Messages'], ['workflows', 'Workflows'], ['approvals', 'Approvals'], ['log', 'Activity log']] as const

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
    <input id="find" ref={box} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search matters, documents, law" aria-label="Search" autoComplete="off" />
    {hits && <ul>{hits.length ? hits.map((h) => <li key={h.kind + h.id}><a href={h.kind === 'authority' ? '#research' : `#${h.kind}-${h.id}`} onClick={close}><b>{h.title}</b><span>{h.kind === 'authority' ? 'Law' : h.kind === 'matter' ? 'Matter' : 'Document'}, {h.detail}</span></a></li>) : <li className="none">Nothing matches “{q}”.</li>}</ul>}
  </div>
}

function Shell({ h, onUser }: { h: string; onUser: () => void }) {
  const s = useSession(), o = useData<OverviewData>('/overview'), { act } = useAct()
  const base = h.startsWith('matter-') ? 'matters' : h.startsWith('document-') ? 'documents' : h.startsWith('messages-') ? 'messages' : h
  return <div className="shell">
    <nav className="pad" aria-label="Main">
      <a className="logo" href="#today">Pleadwell</a>
      <ul>{NAV.filter(([k]) => k !== 'log' || s.user.role === 'partner').map(([k, l]) => <li key={k}><a href={`#${k}`} aria-current={(base === k || (k === 'today' && !NAV.some(([x]) => x === base))) ? 'page' : undefined}>{l}{k === 'approvals' && !!o.data?.approvals && <em>{o.data.approvals}</em>}{k === 'matters' && !!o.data?.counts.enquiries && <em>{o.data.counts.enquiries} new</em>}</a></li>)}</ul>
      <div className="who">
        {DEMO ? <label className="field"><span>Acting as</span><select id="acting" value={s.user.id} onChange={async (e) => { const id = e.target.value; if (import.meta.env.MODE === 'demo') (await import('./demo.ts')).actAs(id); onUser() }}>{s.users.map((u) => <option key={u.id} value={u.id}>{u.name}, {u.role}</option>)}</select></label>
          : <><b>{s.user.name}</b><span>{s.user.role}</span><button className="link" onClick={() => act(() => api('POST', '/logout')).then(() => dispatchEvent(new Event('signed-out')))}>Sign out</button></>}
        <small>{s.engine === 'claude' ? 'Drafting and research by Claude' : 'Running on the built-in rules engine'}. {DEMO ? 'The firm and its cases are invented. This demo keeps its data in the page and resets when you reload.' : ''}</small>
      </div>
    </nav>
    <main><Find />{route(h)}</main>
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
