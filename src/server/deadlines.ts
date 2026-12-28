import { addDays, addMonths } from './util.ts'

export interface Rule { id: string; label: string; trigger: string; compute: (from: string) => { title: string; due_on: string; kind: 'filing' | 'limitation'; basis: string }[] }

// Where a rule can be counted two ways, the earlier date is used. The lawyer still confirms every date.
export const RULES: Rule[] = [
  { id: 'cheque-notice', label: 'Cheque bounced: demand notice', trigger: 'Date the bank’s return memo was received',
    compute: (d) => [{ title: 'Send demand notice for dishonoured cheque', due_on: addDays(d, 30), kind: 'limitation', basis: 'Negotiable Instruments Act 1881, s. 138 proviso (b): 30 days' }] },
  { id: 'cheque-complaint', label: 'Cheque bounced: complaint', trigger: 'Date the drawer received the demand notice',
    compute: (d) => [{ title: 'File s. 138 complaint', due_on: addMonths(addDays(d, 15), 1), kind: 'limitation', basis: 'Negotiable Instruments Act 1881, ss. 138(c) and 142(1)(b): one month after the 15-day payment window' }] },
  { id: 'written-statement', label: 'Commercial suit: written statement', trigger: 'Date summons was served',
    compute: (d) => [
      { title: 'File written statement', due_on: addDays(d, 30), kind: 'filing', basis: 'CPC Order VIII r. 1: 30 days' },
      { title: 'Last possible day for written statement', due_on: addDays(d, 120), kind: 'limitation', basis: 'CPC Order VIII r. 1 (commercial disputes): 120 days, right forfeited after' },
    ] },
  { id: 'award-challenge', label: 'Challenge an arbitral award', trigger: 'Date the signed award was received',
    compute: (d) => [
      { title: 'File application to set aside award', due_on: addMonths(d, 3), kind: 'limitation', basis: 'Arbitration and Conciliation Act 1996, s. 34(3): three months' },
      { title: 'End of period the court may condone', due_on: addDays(addMonths(d, 3), 30), kind: 'limitation', basis: 'Arbitration and Conciliation Act 1996, s. 34(3) proviso: 30 days, not thereafter' },
    ] },
  { id: 'contract-breach', label: 'Suit for breach of contract', trigger: 'Date of the breach',
    compute: (d) => [{ title: 'File suit for compensation for breach', due_on: addMonths(d, 36), kind: 'limitation', basis: 'Limitation Act 1963, Sch. art. 55: three years' }] },
]
