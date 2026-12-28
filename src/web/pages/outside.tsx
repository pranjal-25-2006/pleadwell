import { ArrowRight, BookOpen, FileSearch, ShieldCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Role } from '../../shared/types.ts'
import { api, DEMO, useData } from '../api.ts'
import { Avatar, Field, Form, Logo, useAct } from '../ui.tsx'

const Outside = ({ line, children }: { line: string; children: ReactNode }) => <div className="outside"><div className="brand"><a className="logo" href="#today"><Logo />Pleadwell</a><h2>{line}</h2>
  <div className="leaf" aria-hidden="true"><p>8. The Supplier shall indemnify the Company against <mark>all losses of any kind, without limit</mark>, whether or not caused by the Supplier.</p><p className="say">No cap on liability. Ask for a limit equal to 12 months’ fees.</p><p>9. The Company may end this agreement at any time.</p></div>
  <ul><li><FileSearch size={20} aria-hidden="true" />Contracts read and marked, with the exact words quoted</li><li><BookOpen size={20} aria-hidden="true" />Legal answers that name their source</li><li><ShieldCheck size={20} aria-hidden="true" />Nothing leaves without a partner’s approval</li></ul></div><div className="sheet">{children}</div></div>

const ROLES: [Role, string, string][] = [['partner', 'Anika Iyer', 'Partner. Sees fees, approves letters and briefs'], ['associate', 'Kabir Sethi', 'Associate. Runs cases and asks for approval'], ['paralegal', 'Meera Nair', 'Paralegal. Handles papers, dates and tasks']]
export function Login({ onIn }: { onIn: () => void }) {
  const health = useData<{ open_demo: boolean }>('/health'), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const go = async (path: string, body: unknown) => { setBusy(true); setErr(''); try { await api('POST', path, body); onIn() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }
  if (!health.data && !health.error) return null
  return <Outside line="The whole law firm, on one desk."><h1>{health.data?.open_demo ? 'Step inside the firm' : 'Sign in'}</h1>
    {health.data?.open_demo ? <><p>Choose who you want to be. Each role sees and does different things.</p>
      <div className="roles">{ROLES.map(([role, name, what]) => <button key={role} disabled={busy} onClick={() => go('/demo-login', { role })}><Avatar name={name} /><span><b>{name}</b><small>{what}</small></span><ArrowRight size={18} aria-hidden="true" /></button>)}</div>
      {err && <p className="warn" role="alert">{err}</p>}<p className="note">The firm and its cases are invented. Everyone who visits shares this demo and it starts over each day, so don’t add real names or documents.</p></>
      : <><p>Marlowe Iyer &amp; Co.</p><Form onSubmit={(f) => go('/login', f)}>
        <Field label="Email"><input id="email" name="email" type="email" autoComplete="username" required autoFocus /></Field><Field label="Password"><input id="password" name="password" type="password" autoComplete="current-password" required /></Field>
        {(err || health.error) && <p className="warn" role="alert">{err || health.error}</p>}<button className="main" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></Form></>}
    <p className="note">Need a lawyer? <a href="#enquire">Tell the firm about your case</a>.</p></Outside>
}
export function Enquire() {
  const { act, busy } = useAct(), [sent, setSent] = useState(false)
  return <Outside line="Tell us what happened. We’ll tell you if we can help."><h1>{sent ? 'Thank you' : 'Ask for help'}</h1>
    {sent ? <><p>We will check that we are free to act for you and reply by email. Please do not send documents until then.</p><div className="acts"><button onClick={() => setSent(false)}>Send another</button><a className="btn main" href="#enquiries">{DEMO ? 'See it arrive at the firm' : 'Firm sign-in'}</a></div></>
      : <><p>We first check for conflicts, so tell us who the other side is.</p><Form onSubmit={(f) => act(() => api('POST', '/public/enquiries', f)).then((r) => r && setSent(true))}>
        <Field label="Your name or company"><input id="e-name" name="name" required maxLength={120} autoComplete="name" /></Field><div className="pair"><Field label="Email"><input id="e-email" name="email" type="email" required autoComplete="email" /></Field><Field label="Phone (optional)"><input id="e-phone" name="phone" type="tel" maxLength={40} autoComplete="tel" /></Field></div>
        <div className="pair"><Field label="Who is it against? (optional)"><input id="e-adv" name="adverse" maxLength={120} /></Field><Field label="Area"><select id="e-area" name="practice">{['Real estate', 'Commercial contracts', 'Cheque dishonour', 'Employment', 'Arbitration', 'Property', 'Something else'].map((x) => <option key={x}>{x}</option>)}</select></Field></div>
        <Field label="What happened?"><textarea id="e-det" name="details" rows={5} required maxLength={4000} /></Field><button className="main" disabled={busy}>Send</button></Form>
        <p className="note">Sending this does not make us your lawyers. This is a demonstration, so please use made-up details. <a href="#today">Back to the firm</a></p></>}</Outside>
}
