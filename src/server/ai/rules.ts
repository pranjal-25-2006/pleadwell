// The built-in engine. No network, no key: a clause playbook, extractive answers and letter templates.
import { sentences, words } from '../search.ts'
import { longDate } from '../util.ts'
import type { Ai, DraftFacts, RawFinding } from './types.ts'

interface Risk { clause: string; severity: RawFinding['severity']; title: string; explanation: string; suggestion: string; authority_id?: string; match: (s: string) => boolean }
const has = (...res: RegExp[]) => (s: string) => res.every((r) => r.test(s))
export const PLAYBOOK: Risk[] = [
  { clause: 'Liability', severity: 'high', title: 'Liability has no limit', match: has(/\b(unlimited|without (any )?(limit|limitation|cap)|uncapped)\b/i, /liab|indemni/i),
    explanation: 'One party carries open-ended exposure that may far exceed the value of the contract.', suggestion: 'Cap liability at the fees paid in the previous 12 months, with carve-outs for fraud and wilful default.' },
  { clause: 'Forfeiture', severity: 'high', title: 'Forfeiture may be a penalty', authority_id: 'kailash', match: has(/forfeit/i),
    explanation: 'Section 74 allows reasonable compensation up to the named sum. Keeping the whole amount without loss is open to challenge.', suggestion: 'Limit the deduction to a stated, reasonable percentage and require written notice with time to cure.' },
  { clause: 'Liquidated damages', severity: 'medium', title: 'Fixed damages need a basis', authority_id: 'ica-74', match: has(/liquidated damages/i),
    explanation: 'The named sum is a ceiling. It is easier to enforce where the contract records it as a genuine pre-estimate of loss.', suggestion: 'Record how the figure was reached and state an overall cap.' },
  { clause: 'Non-compete', severity: 'high', title: 'Restraint runs after the contract ends', authority_id: 'murgai', match: has(/\b(after|following|post)\b.{0,50}\b(terminat|expir|cessation|leaving|employment|separation)/i, /\b(compet|similar business|engage|join)/i),
    explanation: 'A restraint that starts once employment or the contract is over is generally void under section 27, however reasonable it looks.', suggestion: 'Replace with confidentiality and non-solicitation covenants, and garden leave within the notice period.' },
  { clause: 'Arbitrator', severity: 'high', title: 'One side chooses the arbitrator', authority_id: 'perkins', match: has(/arbitrator/i, /(appointed|nominated|chosen|selected) (solely |only )?by (the )?(company|developer|employer|client|promoter|managing director|chairman)/i),
    explanation: 'A party with an interest in the outcome may not appoint the sole arbitrator. The clause invites a challenge before the dispute is even heard.', suggestion: 'Provide for joint appointment, failing which the court or an arbitral institution appoints.' },
  { clause: 'Termination', severity: 'medium', title: 'Only one side can walk away', match: has(/\b(company|developer|client|employer|promoter)\b.{0,40}\bterminate\b/i, /at any time|without (assigning )?(any )?(reason|cause)|for (its )?convenience/i),
    explanation: 'Termination at will by one party leaves the other with sunk cost and no notice.', suggestion: 'Make the right mutual, with at least 60 days’ notice and payment for work done.' },
  { clause: 'Payment', severity: 'medium', title: 'Payment period is longer than 45 days', authority_id: 'msmed-15', match: (s) => /pay|invoice/i.test(s) && [...s.matchAll(/(\d{2,3})\s*(?:\([a-z -]+\)\s*)?days/gi)].some((m) => Number(m[1]) > 45),
    explanation: 'If the supplier is a micro or small enterprise, payment is due within 45 days at most and late payment carries statutory compound interest.', suggestion: 'Bring payment to 30 days, or 45 at the outside.' },
  { clause: 'Interest', severity: 'medium', title: 'Interest rate is steep', match: (s) => /interest/i.test(s) && [...s.matchAll(/(\d{2})(?:\.\d+)?\s*(?:%|per cent)/gi)].some((m) => Number(m[1]) >= 18),
    explanation: 'A high contractual rate, especially one that runs in one direction, is likely to be reduced as unreasonable.', suggestion: 'Use one rate for both parties, linked to a published benchmark.' },
  { clause: 'Renewal', severity: 'low', title: 'Renews by itself', match: has(/automatic(ally)?/i, /renew/i),
    explanation: 'The term rolls over unless someone remembers to object.', suggestion: 'Require written agreement to renew, or a reminder 60 days ahead.' },
  { clause: 'Unilateral change', severity: 'medium', title: 'Terms can change without consent', authority_id: 'pioneer', match: has(/(sole|absolute) discretion|without (the )?(prior )?consent/i, /(revise|amend|modify|alter|change|vary)/i),
    explanation: 'One party can rewrite the bargain after signing. In a consumer contract this points to an unfair term.', suggestion: 'Allow changes only by written agreement signed by both parties.' },
]
const EXPECTED: { clause: string; re: RegExp; severity: RawFinding['severity']; why: string; fix: string }[] = [
  { clause: 'Limitation of liability', re: /(limit|cap)[^.]{0,60}liab|liab[^.]{0,80}(limited to|not exceed|unlimited|without (any )?limit)/i, severity: 'medium', why: 'Nothing limits what either side can claim.', fix: 'Add a mutual cap and exclude indirect loss.' },
  { clause: 'Dispute resolution', re: /arbitrat|courts? (at|of|in) /i, severity: 'medium', why: 'There is no agreed forum, so the first fight will be about where to fight.', fix: 'Add an arbitration clause with seat, or an exclusive jurisdiction clause.' },
  { clause: 'Force majeure', re: /force majeure|act of god|beyond (its|their|the) (reasonable )?control/i, severity: 'low', why: 'Relief for unforeseen events would rest on section 56 alone, which is narrow.', fix: 'Add a clause that lists events, notice and a long-stop date.' },
  { clause: 'Confidentiality', re: /confidential/i, severity: 'low', why: 'Nothing protects information exchanged under the contract.', fix: 'Add a mutual confidentiality clause that survives termination.' },
  { clause: 'Personal data', re: /personal data|data protection/i, severity: 'low', why: 'The contract is silent on the Digital Personal Data Protection Act 2023.', fix: 'State who is the data fiduciary and what the processor must do.' },
]

/** People are greeted by first name, companies by their full name. */
const first = (name: string) => (/\b(ltd|limited|llp|pvt|inc|co)\b/i.test(name) ? name : name.split(/[\s,]/)[0] ?? name)
const bullets = (xs: string[]) => xs.map((x) => `  •  ${x}`).join('\n')

export const rulesAi: Ai = {
  engine: 'rules',
  async review(title, body) {
    const findings: RawFinding[] = []
    const seen = new Set<string>()
    for (const s of sentences(body)) {
      for (const r of PLAYBOOK) {
        if (seen.has(r.title) || !r.match(s.text)) continue
        seen.add(r.title)
        const { match: _match, authority_id = null, ...rest } = r
        findings.push({ ...rest, quote: s.text, authority_id })
      }
    }
    const contract = /agreement|contract|deed/i.test(title + body.slice(0, 300))
    if (contract) for (const e of EXPECTED) {
      if (!e.re.test(body)) findings.push({ clause: e.clause, severity: e.severity, title: `No ${e.clause.toLowerCase()} clause`, explanation: e.why, suggestion: e.fix, quote: null, authority_id: null })
    }
    const amounts = [...new Set(body.match(/(?:Rs\.?|₹|INR)\s?[\d,]+(?:\.\d+)?(?:\s?(?:lakh|crore))?/g) ?? [])].slice(0, 3)
    const dates = [...new Set(body.match(/\b\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/g) ?? [])].slice(0, 3)
    const high = findings.filter((f) => f.severity === 'high').length
    const summary = [
      findings.length ? `${findings.length} points to look at, ${high} of them high risk.` : 'No playbook rule matched this document.',
      amounts.length ? `Sums mentioned: ${amounts.join(', ')}.` : '', dates.length ? `Dates mentioned: ${dates.join(', ')}.` : '',
    ].filter(Boolean).join(' ')
    return { summary, findings }
  },
  async answer(question, passages) {
    const q = new Set(words(question))
    return {
      paragraphs: passages.slice(0, 4).map((p) => {
        const all = sentences(p.text)
        const ranked = all.map((s, i) => ({ s, i, n: new Set(words(s.text).filter((w) => q.has(w))).size })).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 2).sort((a, b) => a.i - b.i)
        return { text: `${p.title}: ${ranked.map((r) => r.s.text).join(' ')}`, sources: [p.id] }
      }),
    }
  },
  async draft(kind, f) { return TEMPLATES[kind](f) },
}

const sign = (f: DraftFacts) => `${f.lawyer}\n${f.firm}`
const TEMPLATES = {
  client_reply(f: DraftFacts) {
    const asked = (f.last_message ?? '').toLowerCase()
    const next = f.next ? `The next date in your matter is ${longDate(f.next.due_on)}: ${f.next.title}.` : 'No date is fixed in your matter at the moment. I will write to you as soon as one is.'
    const doing = f.tasks?.length ? `Before then we are working on:\n${bullets(f.tasks.slice(0, 3))}` : ''
    const fee = /\b(fee|fees|bill|invoice|cost)\b/.test(asked) ? 'On your question about fees, I will send a separate note with the exact figures so that nothing here is approximate.' : ''
    const attend = /\b(attend|come|present|appear)\b/.test(asked) && f.next ? 'I will confirm separately whether you need to be there in person.' : ''
    return [`Dear ${first(f.client)},`, 'Thank you for your message.', next, attend, doing, fee, 'Please call me if anything here is unclear.', sign(f)].filter(Boolean).join('\n\n')
  },
  review_note(f: DraftFacts) {
    const pts = (f.findings ?? []).map((x) => `${x.title}. ${x.suggestion}`)
    return [`Dear ${first(f.client)},`, `We have reviewed ${f.documents?.[0] ?? 'the document you sent'}.`,
      pts.length ? `We suggest raising ${pts.length === 1 ? 'one point' : 'these points'} before you sign:\n${bullets(pts)}` : 'We found nothing that should stop you from signing.',
      'Please do not sign or return the document until we have spoken.', sign(f)].join('\n\n')
  },
  engagement_letter(f: DraftFacts) {
    return [longDate(f.today), `Dear ${f.client},`, `Thank you for instructing ${f.firm.replace(/\.$/, '')}. This letter sets out the basis on which we will act for you.`,
      `Scope. We will advise and represent you in the following matter: ${f.summary}`, `Who will act. ${f.lawyer} will lead the matter and is your first point of contact.`,
      'Fees. Our fees will be agreed with you in writing before work begins: [fee arrangement to be completed].',
      'Confidentiality. We will keep your information confidential, subject to any disclosure the law requires.',
      'Ending the engagement. You may end our engagement at any time in writing. We may withdraw for good cause and on reasonable notice.',
      'Please sign and return a copy of this letter to confirm your agreement.', sign(f)].join('\n\n')
  },
  hearing_brief(f: DraftFacts) {
    return [`HEARING BRIEF\n${f.matter}`, [f.court, f.case_no].filter(Boolean).join('\n'), f.next ? `Listed: ${longDate(f.next.due_on)}, ${f.next.title}` : 'Listed: no date fixed',
      `Parties\n${bullets(f.parties ?? [])}`, `The matter in short\n${f.summary}`,
      f.authorities?.length ? `Authorities to have ready\n${f.authorities.map((a) => `  •  ${a.title}, ${a.citation}. ${a.summary}`).join('\n')}` : '',
      f.findings?.length ? `Weak points in our documents\n${bullets(f.findings.map((x) => x.title))}` : '',
      f.documents?.length ? `On file\n${bullets(f.documents)}` : '', f.tasks?.length ? `Still to do\n${bullets(f.tasks)}` : '', `Prepared for ${f.lawyer}`].filter(Boolean).join('\n\n')
  },
}
