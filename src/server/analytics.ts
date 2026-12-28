import type { Analytics, MatterFull, Role, User } from '../shared/types.ts'
import { VISIBLE } from './context.ts'
import type { Db } from './db.ts'
import { addDays, addMonths, today } from './util.ts'

/** Rupees per hour. Copied onto each entry, so changing a rate never rewrites past fees. */
export const RATES: Record<Role, number> = { partner: 9000, associate: 4500, paralegal: 1800 }
const FEE = 'ROUND(SUM(t.minutes * t.rate / 60.0))'

/** Every figure counts only matters this person may see, so a chart cannot give away a restricted one. */
export async function analytics(db: Db, user: User, span: number): Promise<Analytics> {
  const t = today(), first = t.slice(0, 7) + '-01', from = addMonths(first, -(span - 1)), money = user.role === 'partner'
  const months = Array.from({ length: span }, (_, i) => addMonths(from, i).slice(0, 7))
  const by = async (sql: string) => new Map((await db.all<{ k: string; n: number }>(sql, user.id, from)).map((r) => [r.k, r.n]))
  const T = `FROM time_entries t JOIN matters m ON m.id = t.matter_id WHERE ${VISIBLE} AND t.worked_on >= ?`
  // This month so far is compared with last month up to the same day, not with a whole month
  const range = async (a: string, b: string) => { const r = (await db.get<{ m: number | null; f: number | null }>(`SELECT SUM(t.minutes) AS m, ${FEE} AS f ${T} AND t.worked_on < ?`, user.id, a, b))!; return { minutes: r.m ?? 0, fees: r.f ?? 0 } }
  // All at once, because the database may be a network hop away
  const [opened, closed, minutes, fees, cur, before, risks, practices, team, decided] = await Promise.all([
    by(`SELECT substr(m.opened_on, 1, 7) AS k, COUNT(*) AS n FROM matters m WHERE ${VISIBLE} AND m.opened_on >= ? GROUP BY k`),
    by(`SELECT substr(m.closed_on, 1, 7) AS k, COUNT(*) AS n FROM matters m WHERE ${VISIBLE} AND m.closed_on >= ? GROUP BY k`),
    by(`SELECT substr(t.worked_on, 1, 7) AS k, SUM(t.minutes) AS n ${T} GROUP BY k`),
    by(`SELECT substr(t.worked_on, 1, 7) AS k, ${FEE} AS n ${T} GROUP BY k`),
    range(first, addDays(t, 1)),
    range(addMonths(first, -1), addDays(addMonths(t, -1), 1)),
    db.all<{ clause: string; high: number; medium: number; low: number }>(`SELECT f.clause, SUM(CASE WHEN f.severity = 'high' THEN 1 ELSE 0 END) AS high, SUM(CASE WHEN f.severity = 'medium' THEN 1 ELSE 0 END) AS medium, SUM(CASE WHEN f.severity = 'low' THEN 1 ELSE 0 END) AS low
    FROM findings f JOIN documents d ON d.id = f.document_id JOIN matters m ON m.id = d.matter_id WHERE f.status = 'open' AND ${VISIBLE} GROUP BY f.clause ORDER BY high DESC, medium DESC, low DESC, f.clause`, user.id),
    db.all<{ name: string; n: number }>(`SELECT m.practice AS name, COUNT(*) AS n FROM matters m WHERE m.stage <> 'closed' AND ${VISIBLE} GROUP BY m.practice ORDER BY n DESC, name`, user.id),
    db.all<{ name: string; minutes: number }>(`SELECT u.name, COALESCE((SELECT SUM(t.minutes) ${T} AND t.user_id = u.id), 0) AS minutes FROM users u ORDER BY minutes DESC, u.name`, user.id, first),
    db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM approvals a LEFT JOIN matters m ON m.id = a.matter_id WHERE a.status <> 'pending' AND (a.matter_id IS NULL OR ${VISIBLE})`, user.id),
  ])
  return {
    months: months.map((month) => ({ month, opened: opened.get(month) ?? 0, closed: closed.get(month) ?? 0, minutes: minutes.get(month) ?? 0, fees: money ? fees.get(month) ?? 0 : null })),
    practices, team, risks,
    kpi: { opened_this_month: opened.get(t.slice(0, 7)) ?? 0, minutes: cur.minutes, minutes_before: before.minutes, fees: money ? cur.fees : null, fees_before: money ? before.fees : null,
      high_risks: risks.reduce((s, r) => s + r.high, 0),
      decided: decided!.n },
  }
}

export async function timeFor(db: Db, user: User, matterId: string): Promise<MatterFull['time']> {
  const rows = await db.all<{ id: string; user: string; worked_on: string; minutes: number; rate: number; note: string }>('SELECT t.id, u.name AS user, t.worked_on, t.minutes, t.rate, t.note FROM time_entries t JOIN users u ON u.id = t.user_id WHERE t.matter_id = ? ORDER BY t.worked_on DESC, t.id', matterId)
  const money = user.role === 'partner', fee = (r: { minutes: number; rate: number }) => Math.round((r.minutes * r.rate) / 60)
  return { minutes: rows.reduce((s, r) => s + r.minutes, 0), fees: money ? rows.reduce((s, r) => s + fee(r), 0) : null, rows: rows.slice(0, 8).map(({ rate, ...r }) => ({ ...r, fee: money ? fee({ minutes: r.minutes, rate }) : null })) }
}
