import { useState } from 'react'
import { api, DEMO } from '../api.ts'
import { Field, Form, useAct } from '../ui.tsx'

export function Login({ onIn }: { onIn: () => void }) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  return <div className="outside"><div className="sheet"><h1>Pleadwell</h1><p>Sign in to Marlowe Iyer &amp; Co.</p>
    <Form onSubmit={async (f) => { setBusy(true); setErr(''); try { await api('POST', '/login', f); onIn() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }}>
      <Field label="Email"><input id="email" name="email" type="email" autoComplete="username" required autoFocus /></Field><Field label="Password"><input id="password" name="password" type="password" autoComplete="current-password" required /></Field>
      {err && <p className="warn" role="alert">{err}</p>}<button className="main" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></Form>
    <p className="note">Need a lawyer? <a href="#enquire">Tell the firm about your case</a>.</p></div></div>
}
export function Enquire() {
  const { act, busy } = useAct(), [sent, setSent] = useState(false)
  return <div className="outside"><div className="sheet"><h1>{sent ? 'Thank you' : 'Tell us what happened'}</h1>
    {sent ? <><p>We will check that we are free to act for you and reply by email. Please do not send documents until then.</p><div className="acts"><button onClick={() => setSent(false)}>Send another</button><a className="btn" href="#matters">{DEMO ? 'See it arrive at the firm' : 'Firm sign-in'}</a></div></>
      : <><p>Marlowe Iyer &amp; Co. We first check for conflicts, so tell us who the other side is.</p><Form onSubmit={(f) => act(() => api('POST', '/public/enquiries', f)).then((r) => r && setSent(true))}>
        <Field label="Your name or company"><input id="e-name" name="name" required maxLength={120} autoComplete="name" /></Field><div className="pair"><Field label="Email"><input id="e-email" name="email" type="email" required autoComplete="email" /></Field><Field label="Phone (optional)"><input id="e-phone" name="phone" type="tel" maxLength={40} autoComplete="tel" /></Field></div>
        <div className="pair"><Field label="Who is it against? (optional)"><input id="e-adv" name="adverse" maxLength={120} /></Field><Field label="Area"><select id="e-area" name="practice">{['Real estate', 'Commercial contracts', 'Cheque dishonour', 'Employment', 'Arbitration', 'Property', 'Something else'].map((x) => <option key={x}>{x}</option>)}</select></Field></div>
        <Field label="What happened?"><textarea id="e-det" name="details" rows={5} required maxLength={4000} /></Field><button className="main" disabled={busy}>Send</button></Form>
        <p className="note">Sending this does not make us your lawyers. {DEMO ? 'This is a demo: the firm is invented and nothing leaves this page.' : ''}</p></>}</div></div>
}
