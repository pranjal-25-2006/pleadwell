// Shapes the API returns. The web app imports these, so a changed response is a type error there.
export type Role = 'partner' | 'associate' | 'paralegal'
export type Severity = 'high' | 'medium' | 'low'
export type Engine = 'rules' | 'claude'
export const STAGES = ['intake', 'active', 'litigation', 'settlement', 'closed'] as const
export type Stage = (typeof STAGES)[number]

export interface User { id: string; name: string; email: string; role: Role }
export interface MatterRow {
  id: string; ref: string; title: string; client: string; client_id: string; practice: string; stage: Stage
  court: string | null; case_no: string | null; lead: string; lead_id: string; restricted: number; summary: string
  opened_on: string; next_date: string | null; next_title: string | null; open_tasks: number; high_risks: number
}
export interface Deadline { id: string; matter_id: string; title: string; due_on: string; kind: 'hearing' | 'filing' | 'limitation' | 'internal'; basis: string | null; done: number; matter?: string; ref?: string }
export interface Task { id: string; matter_id: string; title: string; assignee_id: string | null; assignee: string | null; due_on: string | null; done: number }
export interface DocRow { id: string; matter_id: string; matter: string; ref: string; title: string; kind: string; created_at: string; reviewed_at: string | null; high: number; open: number }
export interface Finding {
  id: string; clause: string; severity: Severity; title: string; explanation: string; suggestion: string
  quote: string | null; start_at: number | null; end_at: number | null; authority_id: string | null; status: 'open' | 'accepted' | 'dismissed'
}
export interface DocFull extends DocRow { body: string; summary: string | null; review_engine: Engine | null; review_note: string | null; findings: Finding[] }
export interface Message { id: string; matter_id: string; direction: 'in' | 'out'; author: string; body: string; created_at: string; status: 'received' | 'pending' | 'sent' | 'rejected' }
export interface ThreadRow { matter_id: string; matter: string; ref: string; client: string; last_body: string; last_at: string; needs_reply: number }
export interface Party { id: string; name: string; role: string }
export interface AuditRow { id: number; at: string; user: string | null; action: string; detail: string }
export interface TimeRow { id: string; user: string; worked_on: string; minutes: number; fee: number | null; note: string }
/** Money is null for anyone who is not a partner. */
export interface Analytics {
  months: { month: string; opened: number; closed: number; minutes: number; fees: number | null }[]
  practices: { name: string; n: number }[]; team: { name: string; minutes: number }[]
  risks: { clause: string; high: number; medium: number; low: number }[]
  kpi: { opened_this_month: number; minutes: number; minutes_before: number; fees: number | null; fees_before: number | null; high_risks: number; decided: number }
}
export interface MatterFull extends MatterRow {
  time: { rows: TimeRow[]; minutes: number; fees: number | null }
  team: User[]; parties: Party[]; deadlines: Deadline[]; tasks: Task[]; documents: DocRow[]; messages: Message[]; runs: Run[]; activity: AuditRow[]
}
export interface Authority { id: string; title: string; citation: string; kind: 'case' | 'statute'; year: number; topics: string; summary: string }
export interface Source { id: string; kind: 'authority' | 'document'; ref_id: string; title: string; detail: string; text: string; score: number }
export interface Answer { abstained: boolean; paragraphs: { text: string; sources: string[] }[]; sources: Source[]; engine: Engine; note: string | null }
export interface ResearchRow { id: string; question: string; matter_id: string | null; matter: string | null; created_at: string; answer: Answer }
export interface Enquiry { id: string; name: string; email: string; phone: string; adverse: string; practice: string; details: string; status: 'new' | 'processing' | 'opened' | 'declined'; matter_id: string | null; created_at: string }
export type RunStatus = 'running' | 'waiting' | 'done' | 'rejected' | 'failed'
export interface RunStep { idx: number; key: string; label: string; status: 'todo' | 'done' | 'waiting' | 'failed' | 'skipped'; output: string | null; at: string | null }
export interface Run { id: string; workflow: string; title: string; matter_id: string | null; status: RunStatus; started_by: string; started_at: string; finished_at: string | null; steps: RunStep[] }
export interface Approval {
  id: string; run_id: string | null; matter_id: string | null; matter: string | null; kind: 'message' | 'engagement' | 'brief'; title: string; body: string; warning: string | null
  status: 'pending' | 'approved' | 'rejected'; requested_by: string; decided_by: string | null; decided_at: string | null; note: string | null; created_at: string
}
export interface Overview {
  today: string; docket: Deadline[]; approvals: number; attention: { matter_id: string; matter: string; ref: string; reason: string }[]
  counts: { matters: number; documents: number; unreviewed: number; enquiries: number }; stages: { stage: Stage; n: number }[]; runs: Run[]; my_tasks: (Task & { ref: string })[]
}
export interface SearchHit { kind: 'matter' | 'document' | 'authority'; id: string; title: string; detail: string }
export interface Conflict { level: 'conflict' | 'check'; text: string }
