import Anthropic from '@anthropic-ai/sdk'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { DocFull, ResearchRow } from '../src/shared/types.ts'
import { claudeAi } from '../src/server/ai/claude.ts'
import { setup } from './helpers.ts'

// A stand-in for the API: it records what the app sends and returns what each test queues.
const sent: { body: any; headers: any }[] = []
let reply: { status?: number; text?: string; stop?: string } = {}
const server = createServer((req, res) => {
  let raw = ''
  req.on('data', (d) => (raw += d)).on('end', () => {
    sent.push({ body: JSON.parse(raw), headers: req.headers })
    res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(reply.status ? { type: 'error', error: { type: 'api_error', message: 'x' } } : { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: reply.text ?? '' }], stop_reason: reply.stop ?? 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }))
  })
})
beforeAll(() => new Promise<void>((r) => server.listen(0, '127.0.0.1', r)))
afterAll(() => { server.close() })
const app = () => setup(claudeAi({ client: new Anthropic({ apiKey: 'test', baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, maxRetries: 0 }) }))

it('keeps only findings whose quote is in the document', async () => {
  const f = { clause: 'Disputes', severity: 'high', title: 'T', explanation: 'E', suggestion: 'S', authority_id: 'perkins' }
  reply = { text: JSON.stringify({ summary: 'Two points.', findings: [{ ...f, quote: 'Disputes shall be decided by a sole arbitrator nominated by the Company.' }, { ...f, title: 'Invented', quote: 'The Supplier waives all rights forever.' }] }) }
  const { data } = await (await (await app()).login('anika')).post<DocFull>('/documents/d-msa/review')
  expect(data.review_engine).toBe('claude')
  expect(data.findings.map((x) => x.title)).toEqual(['T'])
  expect(data.review_note).toContain('1 finding was dropped')
  const req = sent.at(-1)!
  expect(req.body.model).toBe('claude-opus-5-6')
  expect(req.body.output_config.format.type).toBe('json_schema')
  expect(req.headers['anthropic-beta']).toContain('server-side-fallback')
})
it('never shows a citation that was not retrieved', async () => {
  reply = { text: JSON.stringify({ paragraphs: [{ text: 'Real.', sources: ['murgai'] }, { text: 'Invented v. Nobody says so.', sources: ['nobody'] }] }) }
  const { data } = await (await (await app()).login('anika')).post<ResearchRow>('/research', { question: 'Is a non-compete valid after employment ends?' })
  expect(data.answer.paragraphs).toEqual([{ text: 'Real.', sources: ['murgai'] }])
})
it.each([['an outage', { status: 500 }], ['a refusal', { stop: 'refusal', text: '{}' }], ['broken JSON', { text: '{"summary":' }]])('falls back to the rules after %s and says so', async (_n, r) => {
  reply = r
  const { data } = await (await (await app()).login('anika')).post<DocFull>('/documents/d-msa/review')
  expect(data.review_engine).toBe('rules')
  expect(data.review_note).toContain('Claude did not return a usable answer')
  expect(data.findings.length).toBeGreaterThan(4)
})
