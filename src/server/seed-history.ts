// A year of past matters and time records, so the dashboard has something true to add up.
import { RATES } from './analytics.ts'
import { insert, type Db, type Param } from './db.ts'
import type { Role } from '../shared/types.ts'
import { addDays, addMonths, id, today } from './util.ts'

/** [title, client, practice, months ago it opened, months ago it closed or null, stage while open] */
const PAST: [string, string, string, number, number | null, string][] = [
  ['Tarini Textiles: yarn supply terms', 'c-tarini', 'Commercial contracts', 11, 9, ''], ['Qureshi: partnership deed', 'c-farhan', 'Commercial contracts', 10, 8, ''], ['Nilgiri Power: staff handbook', 'c-nila', 'Employment', 10, 7, ''],
  ['Nilgiri Power: transformer warranty claim', 'c-nila', 'Arbitration', 9, 4, ''], ['Brinewave Foods v. Harbour Cartons', 'c-brine', 'Cheque dishonour', 8, 5, ''], ['Arvo Robotics: founders’ agreement', 'c-arvo', 'Commercial contracts', 8, 7, ''],
  ['Tarini Textiles v. Amber Apparel', 'c-tarini', 'Cheque dishonour', 7, 3, ''], ['Deshpande: rental agreement', 'c-sona', 'Property', 6, 5, ''], ['Tarini Textiles: dye supplier dispute', 'c-tarini', 'Commercial contracts', 5, 2, ''],
  ['Nilgiri Power: land lease, Hassan', 'c-nila', 'Property', 5, null, 'active'], ['Arvo Robotics: distributor agreement', 'c-arvo', 'Commercial contracts', 4, 1, ''], ['Brinewave Foods: warehouse licence', 'c-brine', 'Property', 3, 1, ''],
  ['Tarini Textiles v. Sable Fashions', 'c-tarini', 'Cheque dishonour', 3, null, 'litigation'], ['Brinewave Foods: manager’s dismissal', 'c-brine', 'Employment', 2, null, 'settlement'], ['Nilgiri Power: solar module purchase', 'c-nila', 'Commercial contracts', 2, 0, ''],
  ['Arvo Robotics: patent licence to Kite Labs', 'c-arvo', 'Commercial contracts', 1, null, 'active'], ['Brinewave Foods: food safety notice', 'c-brine', 'Commercial contracts', 1, null, 'active'],
]
const NOTES = ['Drafting', 'Call with client', 'Reading the file', 'Research', 'Conference with counsel', 'Settling the draft', 'Correspondence with the other side', 'Court attendance']
/** Hours a month the firm recorded, oldest first. The last figure is a full month and is cut at today. */
const LOAD = [92, 121, 104, 148, 133, 117, 146, 169, 138, 187, 161, 212]
const WHO: [string, Role, number][] = [['u-anika', 'partner', 0.31], ['u-kabir', 'associate', 0.36], ['u-meera', 'paralegal', 0.17], ['u-rohan', 'partner', 0.16]]

export async function seedHistory(db: Db) {
  if (!await db.get(`SELECT 1 FROM matters WHERE id = 'm-flat'`) || await db.get('SELECT 1 FROM time_entries LIMIT 1')) return
  const t = today(), first = t.slice(0, 7) + '-01'
  await db.tx(async (db) => {
    const taken = new Set((await db.all<{ ref: string }>('SELECT ref FROM matters')).map((r) => r.ref))
    const rows: Record<'matters' | 'members' | 'parties' | 'deadlines' | 'time', Record<string, Param>[]> = { matters: [], members: [], parties: [], deadlines: [], time: [] }
    PAST.forEach(([title, client_id, practice, open, close, stage], i) => {
      const cap = (d: string) => (d > t ? t : d)
      const opened_on = cap(addDays(addMonths(first, -open), 3 + ((i * 5) % 20))), closed_on = close === null ? null : cap(addDays(addMonths(first, -close), 2 + ((i * 7) % 22)))
      let n = 1, ref: string
      do ref = `${opened_on.slice(0, 4)}/${String(n++).padStart(3, '0')}`; while (taken.has(ref))
      taken.add(ref)
      const matter_id = `m-past-${i + 1}`, lead_id = i % 3 === 1 ? 'u-kabir' : i % 4 === 3 ? 'u-rohan' : 'u-anika'
      rows.matters.push({ id: matter_id, ref, title, client_id, practice, stage: closed_on ? 'closed' : stage, court: null, case_no: null, lead_id, restricted: 0, summary: `${practice} matter: ${title.split(/: | v\. /).at(-1)}.`, opened_on, closed_on })
      for (const user_id of new Set([lead_id, 'u-kabir'])) rows.members.push({ matter_id, user_id })
      if (title.includes(' v. ')) rows.parties.push({ id: id('p'), matter_id, name: title.split(' v. ')[1]!, role: 'opposing party' })
      if (!closed_on) rows.deadlines.push({ id: id('dl'), matter_id, title: stage === 'litigation' ? 'Hearing' : stage === 'settlement' ? 'Reply to settlement offer' : 'Next review', due_on: weekday(addDays(t, 12 + ((i * 6) % 40))), kind: stage === 'litigation' ? 'hearing' : 'internal', basis: null, done: 0 })
    })
    await insert(db, 'matters', rows.matters)
    await insert(db, 'matter_members', rows.members)
    await insert(db, 'parties', rows.parties)
    await insert(db, 'deadlines', rows.deadlines)
    const matters = await db.all<{ id: string; opened_on: string; closed_on: string | null; restricted: number }>('SELECT id, opened_on, closed_on, restricted FROM matters ORDER BY id')
    LOAD.forEach((hours, m) => {
      const start = addMonths(first, m - 11), days = Array.from({ length: 31 }, (_, d) => addDays(start, d)).filter((d) => d.slice(0, 7) === start.slice(0, 7) && ![0, 6].includes(new Date(d).getUTCDay()))
      WHO.forEach(([user_id, role, share], w) => {
        const each = Math.max(1, Math.round((hours * 60 * share) / 9 / 15)) * 15
        for (let k = 0; k < 9; k++) {
          const worked_on = days[(k * 2 + w * 3 + m) % days.length]!
          const open = matters.filter((x) => x.opened_on <= worked_on && (!x.closed_on || x.closed_on >= worked_on) && (x.restricted ? user_id === 'u-rohan' : true))
          if (worked_on > t || !open.length) continue
          rows.time.push({ id: id('te'), matter_id: open[(k * 5 + w * 3 + m) % open.length]!.id, user_id, worked_on, minutes: Math.max(15, each + ((k % 3) - 1) * 30), rate: RATES[role], note: NOTES[(k + w + m) % NOTES.length]! })
        }
      })
    })
    await insert(db, 'time_entries', rows.time)
  })
}
const weekday = (d: string) => { const w = new Date(d).getUTCDay(); return w === 0 ? addDays(d, 1) : w === 6 ? addDays(d, 2) : d }
