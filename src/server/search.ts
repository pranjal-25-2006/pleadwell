import type { Source } from '../shared/types.ts'

const STOP = new Set('a an and are as at be been but by can could do does did for from had has have he her his how i if in into is it its may me my no not of on or our shall she should so such than that the their them then there these they this to under up us was we were what when where which who whom why will with would you your any all also am about after before between very get got give given make made'.split(' '))
// What clients and juniors call things, mapped to what statutes and judgments call them.
const SYNONYMS: Record<string, string[]> = {
  bounce: ['dishonour', 'cheque'], check: ['cheque'], noncompete: ['restraint', 'trade'], compete: ['restraint', 'trade'], deposit: ['earnest', 'forfeiture'],
  whatsapp: ['electronic', 'record'], email: ['electronic', 'record'], screenshot: ['electronic', 'record'], builder: ['promoter', 'apartment'], flat: ['apartment'],
  delay: ['possession'], penalty: ['liquidated', 'damage'], pandemic: ['frustration', 'force', 'majeure'], employee: ['employment', 'service'], refund: ['refund', 'interest'],
}
export function stem(w: string) {
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  for (const s of ['ments', 'ment', 'ing', 'ed', 'es', 's']) if (w.length - s.length >= 4 && w.endsWith(s) && !w.endsWith('ss')) return w.slice(0, -s.length).replace(/e$/, '')
  return w.length > 4 ? w.replace(/e$/, '') : w
}
export const words = (s: string) => (s.toLowerCase().replace(/non-compete/g, 'noncompete').match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map(stem)

export interface Passage { id: string; kind: 'authority' | 'document'; ref_id: string; title: string; detail: string; text: string; boost?: string }

/** Okapi BM25 over passages. `coverage` is the share of the question's meaning (by rarity) the best passage touches. */
export function search(passages: Passage[], query: string, limit = 6): { hits: Source[]; coverage: number } {
  const own = [...new Set(words(query))]
  if (!own.length || !passages.length) return { hits: [], coverage: 0 }
  const extra = new Set(own.flatMap((w) => Object.entries(SYNONYMS).filter(([k]) => stem(k) === w).flatMap(([, v]) => v.map(stem))))
  const docs = passages.map((p) => {
    const tf = new Map<string, number>()
    const bag = [...words(p.text), ...words(p.title), ...words(p.title), ...words(p.boost ?? ''), ...words(p.boost ?? '')]
    for (const w of bag) tf.set(w, (tf.get(w) ?? 0) + 1)
    return { p, tf, len: bag.length }
  })
  const avg = docs.reduce((s, d) => s + d.len, 0) / docs.length
  const idf = (w: string) => {
    const n = docs.filter((d) => d.tf.has(w)).length
    return Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))
  }
  const terms = [...own.map((w) => ({ w, k: 1 })), ...[...extra].filter((w) => !own.includes(w)).map((w) => ({ w, k: 0.6 }))].map((t) => ({ ...t, idf: idf(t.w) }))
  const scored = docs.map((d) => {
    let score = 0
    for (const t of terms) {
      const f = d.tf.get(t.w)
      if (f) score += t.k * t.idf * ((f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.len) / avg)))
    }
    return { d, score }
  }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score)
  const best = scored[0]
  // A term counts as covered if the passage has the word itself or one of its synonyms
  const total = own.reduce((s, w) => s + idf(w), 0)
  const covered = best ? own.filter((w) => best.d.tf.has(w) || Object.entries(SYNONYMS).some(([k, v]) => stem(k) === w && v.some((x) => best.d.tf.has(stem(x))))).reduce((s, w) => s + idf(w), 0) : 0
  const floor = (best?.score ?? 0) * 0.35
  const hits = scored.filter((s) => s.score >= floor).slice(0, limit).map(({ d, score }) => ({
    id: d.p.id, kind: d.p.kind, ref_id: d.p.ref_id, title: d.p.title, detail: d.p.detail, text: d.p.text, score: Math.round(score * 100) / 100,
  }))
  return { hits, coverage: total ? covered / total : 0 }
}

/** Splits text into sentences or numbered clauses, keeping character offsets. */
export function sentences(text: string): { text: string; start: number; end: number }[] {
  const out: { text: string; start: number; end: number }[] = []
  // A full stop ends a sentence only before a space and a capital or a line break, so "Rs. 5" and "2.1" stay whole
  const re = /[^\n]+?(?:[.;?!](?=\s+["“(]?[A-Z]|\s*\n|\s*$)|(?=\n)|$)/g
  for (const m of text.matchAll(re)) {
    const lead = m[0].length - m[0].trimStart().length
    const t = m[0].trim()
    if (t.length > 2) out.push({ text: t, start: m.index + lead, end: m.index + lead + t.length })
  }
  return out
}
export function chunk(text: string, size = 700): string[] {
  const out: string[] = []
  let cur = ''
  for (const para of text.split(/\n\s*\n/)) {
    if (cur && cur.length + para.length > size) { out.push(cur); cur = '' }
    cur += (cur ? '\n\n' : '') + para.trim()
  }
  if (cur) out.push(cur)
  return out
}
