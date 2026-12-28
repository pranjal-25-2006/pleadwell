import type { RawAnswer, RawFinding } from './types.ts'

/** Finds a quote in the text, ignoring differences in whitespace and quote marks. Returns offsets into the original. */
export function locate(body: string, quote: string): { start: number; end: number } | null {
  const norm = (c: string) => (/\s/.test(c) ? ' ' : /[“”]/.test(c) ? '"' : /[‘’]/.test(c) ? "'" : c.toLowerCase()[0] ?? c)
  let flat = ''
  const map: number[] = []
  for (let i = 0; i < body.length; i++) {
    const c = norm(body[i]!)
    if (c === ' ' && (flat === '' || flat.endsWith(' '))) continue
    flat += c
    map.push(i)
  }
  const want = [...quote.trim()].map(norm).join('').replace(/ +/g, ' ')
  if (want.length < 8) return null
  const at = flat.indexOf(want)
  return at < 0 ? null : { start: map[at]!, end: map[at + want.length - 1]! + 1 }
}

/** A finding that claims to quote the document is dropped unless the words are really there. */
export function groundFindings(body: string, findings: RawFinding[], authorityIds: Set<string>) {
  let dropped = 0
  const kept = findings.flatMap((f): (RawFinding & { start_at: number | null; end_at: number | null })[] => {
    const authority_id = f.authority_id && authorityIds.has(f.authority_id) ? f.authority_id : null
    if (f.quote === null) return [{ ...f, authority_id, start_at: null, end_at: null }]
    const at = locate(body, f.quote)
    if (!at) { dropped++; return [] }
    return [{ ...f, authority_id, quote: body.slice(at.start, at.end), start_at: at.start, end_at: at.end }]
  })
  return { kept, dropped }
}

/** Citations to anything that was not retrieved are removed, and a paragraph left with none goes too. */
export function groundAnswer(answer: RawAnswer, allowed: Set<string>) {
  let dropped = 0
  const paragraphs = answer.paragraphs.flatMap((p) => {
    const sources = [...new Set(p.sources.filter((s) => allowed.has(s)))]
    if (!sources.length || !p.text.trim()) { dropped++; return [] }
    return [{ text: p.text.trim(), sources }]
  })
  return { paragraphs, dropped }
}
