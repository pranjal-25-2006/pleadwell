import type { Engine, Severity } from '../../shared/types.ts'
import type { Passage } from '../search.ts'
export interface RawFinding { clause: string; severity: Severity; title: string; explanation: string; suggestion: string; quote: string | null; authority_id: string | null }
export interface RawReview { summary: string; findings: RawFinding[] }
export interface RawAnswer { paragraphs: { text: string; sources: string[] }[] }
export interface DraftFacts {
  today: string; firm: string; lawyer: string; client: string; matter: string; practice: string; summary: string
  court?: string | null; case_no?: string | null; next?: { title: string; due_on: string } | null; tasks?: string[]; last_message?: string | null
  parties?: string[]; findings?: { title: string; suggestion: string }[]; authorities?: { title: string; citation: string; summary: string }[]; documents?: string[]
}
export type DraftKind = 'client_reply' | 'review_note' | 'engagement_letter' | 'hearing_brief'
/** Everything the product asks of a model. Nothing a model returns is trusted until ground.ts has checked it. */
export interface Ai {
  engine: Engine
  review(title: string, body: string): Promise<RawReview>
  answer(question: string, passages: Pick<Passage, 'id' | 'title' | 'detail' | 'text'>[]): Promise<RawAnswer>
  draft(kind: DraftKind, facts: DraftFacts): Promise<string>
}
