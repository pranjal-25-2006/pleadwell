// Demo data. The firm, clients, disputes and documents are invented. Dates are set relative to the day you seed.
import { AUTHORITIES } from './authorities.ts'
import { rulesAi } from './ai/rules.ts'
import { groundFindings } from './ai/ground.ts'
import { audit } from './context.ts'
import { insert, TABLES, type Db } from './db.ts'
import { seedHistory } from './seed-history.ts'
import { seedLive } from './seed-live.ts'
import { PLACEHOLDER, SEED_DOCS } from './seed-docs.ts'
import { addDays, hashPassword, id, longDate, today } from './util.ts'

export const DEMO_PASSWORD = 'pleadwell-demo'
type Dl = [title: string, inDays: number, kind: 'hearing' | 'filing' | 'limitation' | 'internal', basis?: string]
interface M {
  id: string; title: string; client: string; practice: string; stage: string; court?: string; case_no?: string; lead: string; team: string[]; restricted?: boolean; opened: number; summary: string
  parties: [string, string][]; deadlines: Dl[]; tasks: [string, string, number, boolean?][]; messages: ['in' | 'out', string, number, string][]
}
const USERS = [
  ['u-anika', 'Anika Iyer', 'anika@marloweiyer.example', 'partner'], ['u-rohan', 'Rohan Marlowe', 'rohan@marloweiyer.example', 'partner'],
  ['u-kabir', 'Kabir Sethi', 'kabir@marloweiyer.example', 'associate'], ['u-meera', 'Meera Nair', 'meera@marloweiyer.example', 'paralegal'],
] as const
const CLIENTS = [
  ['c-sona', 'Sonali Deshpande', 'sonali@example.com'], ['c-brine', 'Brinewave Foods Pvt. Ltd.', 'legal@brinewave.example'], ['c-tarini', 'Tarini Textiles LLP', 'accounts@tarinitextiles.example'],
  ['c-arvo', 'Arvo Robotics Pvt. Ltd.', 'founders@arvorobotics.example'], ['c-farhan', 'Farhan Qureshi', 'farhan@example.com'], ['c-nila', 'Nilgiri Power Systems Ltd.', 'gc@nilgiripower.example'], ['c-orchid', 'Orchid Lane Hotels Pvt. Ltd.', 'office@orchidlane.example'],
] as const
const MATTERS: M[] = [
  { id: 'm-flat', title: 'Deshpande v. Skyline Crest Developers', client: 'c-sona', practice: 'Real estate', stage: 'litigation', court: 'MahaRERA, Mumbai', case_no: 'Complaint 4417', lead: 'u-anika', team: ['u-anika', 'u-kabir', 'u-meera'], opened: -140,
    summary: 'The client booked an apartment and paid most of the price. Possession is 22 months late. The promoter threatens forfeiture of earnest money. We seek a refund with interest for delay in possession.',
    parties: [['Skyline Crest Developers LLP', 'opposing party'], ['Adv. P. Khanna', 'opposing counsel']],
    deadlines: [['Hearing on interim refund', 3, 'hearing'], ['File rejoinder', 1, 'filing', 'Directions given at the last hearing'], ['Next case management date', 34, 'hearing']],
    tasks: [['Prepare payment chart with receipts', 'u-meera', 0], ['Finalise rejoinder', 'u-anika', 1], ['Inspect project page on the RERA site', 'u-kabir', -2, true]],
    messages: [['in', 'Sonali Deshpande', -9, 'I have found the last two payment receipts. Shall I send the originals or are scans enough?'], ['out', 'Anika Iyer', -8, 'Scans are enough for now. Please keep the originals safe, as we may need to produce them at the hearing.'], ['in', 'Sonali Deshpande', -2, 'Thank you. When is the next hearing, and do I need to attend? The builder’s office called again asking me to accept a later possession date.']] },
  { id: 'm-brine', title: 'Brinewave Foods: cold storage services agreement', client: 'c-brine', practice: 'Commercial contracts', stage: 'active', lead: 'u-anika', team: ['u-anika', 'u-kabir'], opened: -12,
    summary: 'The client is about to sign a three-year services agreement for cold storage. Review the draft from the supplier’s side, with attention to liability, payment and termination.',
    parties: [['Frostline Logistics Ltd.', 'counterparty']], deadlines: [['Comments due to Frostline', 5, 'internal']],
    tasks: [['Confirm insurance cover with broker', 'u-kabir', 2]],
    messages: [['in', 'Brinewave Foods', -1, 'Frostline want this signed by the end of the week. Is there anything in the draft that should stop us?']] },
  { id: 'm-cheque', title: 'Tarini Textiles v. Volga Garments', client: 'c-tarini', practice: 'Cheque dishonour', stage: 'active', lead: 'u-kabir', team: ['u-kabir', 'u-meera', 'u-anika'], opened: -20,
    summary: 'A cheque for Rs. 18,40,000 from a buyer was dishonoured for insufficient funds. The demand notice must go out in time and a complaint may follow.',
    parties: [['Volga Garments Pvt. Ltd.', 'opposing party']], deadlines: [['Send demand notice for dishonoured cheque', 8, 'limitation', 'Negotiable Instruments Act 1881, s. 138 proviso (b): 30 days']],
    tasks: [['Get certified copy of return memo', 'u-meera', -1], ['Draft demand notice', 'u-kabir', 2]],
    messages: [['out', 'Kabir Sethi', -6, 'We have received the return memo and are preparing the demand notice.']] },
  { id: 'm-arvo', title: 'Arvo Robotics: senior engineer contracts', client: 'c-arvo', practice: 'Employment', stage: 'active', lead: 'u-kabir', team: ['u-kabir', 'u-anika'], opened: -30,
    summary: 'The client wants one employment contract for all senior engineers. It asks whether a non-compete that applies after employment ends can be enforced.',
    parties: [], deadlines: [['Send revised template', 9, 'internal']], tasks: [['Compare notice periods across existing contracts', 'u-meera', 4]],
    messages: [['in', 'Arvo Robotics', -5, 'Two engineers are asking about the non-compete before they sign.'], ['out', 'Kabir Sethi', -4, 'We are revising that clause and will send you the new template shortly.']] },
  { id: 'm-nila', title: 'Nilgiri Power v. Kestrel EPC', client: 'c-nila', practice: 'Arbitration', stage: 'litigation', court: 'Bombay High Court', case_no: 'Commercial Arbitration Petition 212', lead: 'u-anika', team: ['u-anika', 'u-kabir'], opened: -75,
    summary: 'An arbitral award went against the client on liquidated damages for delay. We are to file an application to set aside the award. The sole arbitrator was appointed by the other side’s managing director.',
    parties: [['Kestrel EPC Ltd.', 'opposing party'], ['Hon. R. Bhatt (Retd.)', 'arbitrator']], deadlines: [['File application to set aside award', 11, 'limitation', 'Arbitration and Conciliation Act 1996, s. 34(3): three months'], ['Conference with senior counsel', 6, 'internal']],
    tasks: [['Index the arbitral record', 'u-meera', 5], ['Draft grounds on appointment of arbitrator', 'u-anika', 4]], messages: [['out', 'Anika Iyer', -3, 'The draft petition will reach you before our conference with senior counsel.']] },
  { id: 'm-orchid', title: 'Orchid Lane Hotels: proposed acquisition', client: 'c-orchid', practice: 'Mergers and acquisitions', stage: 'active', lead: 'u-rohan', team: ['u-rohan'], restricted: true, opened: -18,
    summary: 'Confidential purchase of a competing hotel group. Price talks are under way and the target’s staff have not been told.', parties: [['Lakeside Retreats Pvt. Ltd.', 'target']],
    deadlines: [['Exclusivity period ends', 10, 'internal']], tasks: [['Prepare disclosure schedule', 'u-rohan', 6]], messages: [] },
  { id: 'm-farhan', title: 'Qureshi: shop lease dispute', client: 'c-farhan', practice: 'Property', stage: 'settlement', lead: 'u-anika', team: ['u-anika', 'u-meera'], opened: -200,
    summary: 'The landlord claims arrears of rent and wants the shop back. The parties are close to terms on an exit date and the return of the deposit.', parties: [['Mehta Estates', 'opposing party']],
    deadlines: [['Settlement meeting', 7, 'internal']], tasks: [['Draft consent terms', 'u-anika', 5]], messages: [['out', 'Anika Iyer', -1, 'We will meet Mehta Estates next week with the figures you approved.']] },
  { id: 'm-old', title: 'Tarini Textiles: warehouse lease', client: 'c-tarini', practice: 'Property', stage: 'closed', lead: 'u-anika', team: ['u-anika'], opened: -320, summary: 'Lease of a warehouse, signed and registered.', parties: [['Bhoomi Warehousing', 'landlord']], deadlines: [], tasks: [], messages: [] },
]

const workday = (n: number) => { const d = addDays(today(), n), w = new Date(d + 'T00:00:00Z').getUTCDay(); return w === 0 ? addDays(d, 1) : w === 6 ? addDays(d, n < 0 ? -1 : 2) : d }
const stamp = (n: number, hour: number) => `${addDays(today(), n)}T${String(hour).padStart(2, '0')}:15:00.000Z`

export async function seed(db: Db, password = DEMO_PASSWORD) {
  const password_hash = hashPassword(password)
  await db.tx(async (db) => {
    await insert(db, 'users', USERS.map(([uid, name, email, role]) => ({ id: uid, name, email, role, password_hash })))
    await insert(db, 'clients', CLIENTS.map(([cid, name, email]) => ({ id: cid, name, email, phone: null })))
    await insert(db, 'authorities', AUTHORITIES.map((a) => ({ ...a })))
    for (const [i, m] of MATTERS.toSorted((a, b) => a.opened - b.opened).entries()) {
      const opened_on = workday(m.opened)
      await insert(db, 'matters', { id: m.id, ref: `${opened_on.slice(0, 4)}/${String(i + 21).padStart(3, '0')}`, title: m.title, client_id: m.client, practice: m.practice, stage: m.stage, court: m.court ?? null, case_no: m.case_no ?? null, lead_id: m.lead, restricted: m.restricted ? 1 : 0, summary: m.summary, opened_on, closed_on: m.stage === 'closed' ? workday(-290) : null })
      await insert(db, 'matter_members', m.team.map((user_id) => ({ matter_id: m.id, user_id })))
      if (m.parties.length) await insert(db, 'parties', m.parties.map(([name, role]) => ({ id: id('p'), matter_id: m.id, name, role })))
      if (m.deadlines.length) await insert(db, 'deadlines', m.deadlines.map(([title, n, kind, basis]) => ({ id: id('dl'), matter_id: m.id, title, due_on: workday(n), kind, basis: basis ?? null })))
      if (m.tasks.length) await insert(db, 'tasks', m.tasks.map(([title, who, n, done]) => ({ id: id('t'), matter_id: m.id, title, assignee_id: who, due_on: workday(n), done: done ? 1 : 0 })))
      if (m.messages.length) await insert(db, 'messages', m.messages.map(([direction, author, n, body], k) => ({ id: id('msg'), matter_id: m.id, direction, author, body, created_at: stamp(n, 4 + k), status: direction === 'in' ? 'received' : 'sent' })))
    }
    await insert(db, 'documents', SEED_DOCS.map((d, i) => {
      const body = d.body.trim().replace(PLACEHOLDER, (_, n: string) => longDate(addDays(today(), Number(n))))
      return { id: d.id, matter_id: d.matter_id, title: d.title, kind: d.kind, body, created_at: stamp(-10 + i, 6) }
    }))
    await insert(db, 'enquiries', { id: 'e-1', name: 'Ishaan Batra', email: 'ishaan@example.com', phone: '', adverse: 'Skyline Crest Developers', practice: 'Real estate', details: 'I booked a flat in the same Skyline Crest project. Possession is more than a year late and they are not answering my letters. I would like a refund.', status: 'new', matter_id: null, created_at: stamp(-1, 9) })
    await insert(db, 'enquiries', { id: 'e-2', name: 'Frostline Logistics Ltd.', email: 'counsel@frostline.example', phone: '', adverse: 'Brinewave Foods', practice: 'Commercial contracts', details: 'We need advice on a cold storage agreement we are about to sign with a food company.', status: 'new', matter_id: null, created_at: stamp(0, 3) })
    await seedHistory(db)
    await audit(db, null, 'seed', 'Demo data created')
  })
}

/** Reviews one contract so that the first visit shows a finished review. Separate from seed because the engine is async. */
export async function seedReview(db: Db, docId = 'd-flat') {
  const d = (await db.get<{ title: string; body: string; matter_id: string }>('SELECT * FROM documents WHERE id = ?', docId))!
  const r = await rulesAi.review(d.title, d.body)
  const { kept } = groundFindings(d.body, r.findings, new Set(AUTHORITIES.map((a) => a.id)))
  await db.tx(async (db) => {
    await insert(db, 'findings', kept.map((f) => ({ id: id('f'), document_id: docId, ...f, status: 'open' })))
    await db.run('UPDATE documents SET summary = ?, reviewed_at = ?, review_engine = ? WHERE id = ?', r.summary, stamp(-3, 7), 'rules', docId)
    await audit(db, 'u-kabir', 'document.review', `Reviewed ${d.title}: ${kept.length} findings`, d.matter_id)
  })
}

/** Everything the demo starts with. */
export async function seedDemo(db: Db, password?: string) { await seed(db, password); await seedReview(db); await seedLive(db) }

/** Demo dates are set relative to the day of seeding, so a public demo starts over each day. Never call this on real data. */
export async function reseed(db: Db, password?: string, onlyIfOld = false) {
  await db.tx(async (db) => {
    await db.lock('reseed')
    const seeded = await db.get<{ at: string }>(`SELECT at FROM audit WHERE action = 'seed' ORDER BY id DESC LIMIT 1`)
    if (onlyIfOld && seeded && today(new Date(seeded.at)) === today()) return
    for (const t of TABLES.toReversed()) await db.run(`DELETE FROM ${t}`)
    await seedDemo(db, password)
  })
}
