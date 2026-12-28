import { describe, expect, it } from 'vitest'
import { groundAnswer, groundFindings, locate } from '../src/server/ai/ground.ts'
import { rulesAi } from '../src/server/ai/rules.ts'
import { AUTHORITIES } from '../src/server/authorities.ts'
import { RULES } from '../src/server/deadlines.ts'
import { search, sentences, type Passage } from '../src/server/search.ts'
import { SEED_DOCS } from '../src/server/seed-docs.ts'
import { MIN_COVERAGE, nameKey } from '../src/server/services.ts'
import { addMonths, checkPassword, hashPassword, today } from '../src/server/util.ts'

const doc = (id: string) => SEED_DOCS.find((d) => d.id === id)!
const law: Passage[] = AUTHORITIES.map((a) => ({ id: a.id, kind: 'authority', ref_id: a.id, title: a.title, detail: a.citation, text: a.summary, boost: a.topics }))

describe('dates', () => {
  it('clamps to the end of a short month', () => {
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28')
    expect(addMonths('2027-11-30', 3)).toBe('2028-02-29')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
  })
  it('uses the calendar date in India, not UTC', () => expect(today(new Date('2026-03-01T20:00:00Z'))).toBe('2026-03-02'))
  it('computes statutory deadlines', () => {
    const run = (id: string, d: string) => RULES.find((r) => r.id === id)!.compute(d).map((x) => x.due_on)
    expect(run('cheque-notice', '2026-01-10')).toEqual(['2026-02-09'])
    expect(run('cheque-complaint', '2026-01-10')).toEqual(['2026-02-25'])
    expect(run('award-challenge', '2026-01-31')).toEqual(['2026-04-30', '2026-05-30'])
    expect(run('written-statement', '2026-01-01')).toEqual(['2026-01-31', '2026-05-01'])
  })
})

describe('grounding', () => {
  const body = 'First line.\nThe Supplier’s   liability\nshall be unlimited. End.'
  it('finds a quote across line breaks and curly quotes, and returns true offsets', () => {
    const at = locate(body, "the supplier's liability shall be unlimited.")!
    expect(body.slice(at.start, at.end)).toBe('The Supplier’s   liability\nshall be unlimited.')
  })
  it('drops a finding whose quote is not in the document', () => {
    const f = { clause: 'x', severity: 'high' as const, title: 't', explanation: 'e', suggestion: 's', authority_id: 'made-up' }
    const r = groundFindings(body, [{ ...f, quote: 'words that never appear' }, { ...f, quote: null }], new Set(['ica-27']))
    expect(r.dropped).toBe(1)
    expect(r.kept).toMatchObject([{ quote: null, authority_id: null }])
  })
  it('strips citations to sources that were not retrieved', () => {
    const r = groundAnswer({ paragraphs: [{ text: 'a', sources: ['s1', 'ghost'] }, { text: 'b', sources: ['ghost'] }] }, new Set(['s1']))
    expect(r).toEqual({ paragraphs: [{ text: 'a', sources: ['s1'] }], dropped: 1 })
  })
})

describe('playbook', () => {
  const titles = async (id: string) => (await rulesAi.review(doc(id).title, doc(id).body)).findings.map((f) => f.title)
  it('finds the traps in the buyer’s agreement', async () => {
    expect(await titles('d-flat')).toEqual(expect.arrayContaining(['Forfeiture may be a penalty', 'One side chooses the arbitrator', 'Interest rate is steep', 'Terms can change without consent']))
  })
  it('finds the traps in the services agreement', async () => {
    expect(await titles('d-msa')).toEqual(expect.arrayContaining(['Liability has no limit', 'Only one side can walk away', 'Payment period is longer than 45 days', 'One side chooses the arbitrator', 'Renews by itself']))
  })
  it('flags the post-employment restraint but not the one during employment', async () => {
    const r = await rulesAi.review('Employment contract', doc('d-emp').body)
    const hit = r.findings.filter((f) => f.clause === 'Non-compete')
    expect(hit).toHaveLength(1)
    expect(hit[0]!.quote).toContain('24 months after termination')
  })
  it('does not ask a bank memo for contract clauses', async () => expect(await titles('d-memo')).toEqual([]))
  it('only quotes text at the offsets it reports', () => {
    for (const d of SEED_DOCS) for (const s of sentences(d.body)) expect(d.body.slice(s.start, s.end)).toBe(s.text)
  })
})

describe('research retrieval', () => {
  const top = (q: string, n = 3) => { const r = search(law, q); return r.coverage < MIN_COVERAGE ? [] : r.hits.slice(0, n).map((h) => h.id) }
  it.each([
    ['Can a non-compete be enforced after employment ends?', 'murgai'],
    ['The cheque bounced, how long do I have to send a notice?', 'ni-138'],
    ['Can the builder keep my deposit if they suffered no loss?', 'kailash'],
    ['Is a WhatsApp screenshot admissible as evidence?', 'bsa-63'],
    ['One party appointed the sole arbitrator. Is that valid?', 'perkins'],
    ['How long do we have to challenge an arbitral award?', 'arb-34'],
    ['possession of the flat is late, can the buyer get a refund with interest', 'rera-18'],
    ['Do rising costs amount to force majeure?', 'energy'],
  ])('%s', (q, id) => expect(top(q)).toContain(id))
  it.each(['What is the capital gains tax rate on shares?', 'How do I register a trademark?', 'Best biryani in Hyderabad', 'Who gets custody of the children after divorce?', 'Can I get bail in a murder case?'])('says it does not know: %s', (q) => expect(top(q)).toEqual([]))
})

it('hashes passwords with a salt', () => {
  const h = hashPassword('correct horse')
  expect(h).not.toBe(hashPassword('correct horse'))
  expect(checkPassword('correct horse', h)).toBe(true)
  expect(checkPassword('wrong', h)).toBe(false)
})
it('ignores legal forms when comparing names', () => expect(nameKey('M/s. Volga Garments Pvt. Ltd.')).toBe(nameKey('Volga Garments Private Limited')))
