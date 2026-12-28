// Work in progress for the demo: three more reviewed contracts, a finished brief, and three things waiting for a partner.
// It goes through the same code a user would, so every record, step and log entry is a real one.
import type { User } from '../shared/types.ts'
import { rulesAi } from './ai/rules.ts'
import type { Ctx } from './context.ts'
import { insert, type Db } from './db.ts'
import { requestMessage, reviewDocument } from './services.ts'
import { addDays, now, today } from './util.ts'
import { decide, startRun } from './workflows.ts'

const DOCS = [
  { id: 'd-lease', matter_id: 'm-past-10', title: 'Land lease, Hassan, draft 1', body: `LEASE DEED

This lease is made between Gowda Estates ("the Lessor") and Nilgiri Power Systems Ltd. ("the Lessee").

1. Land
1.1 The Lessor leases 14 acres at Hassan to the Lessee for a solar plant for 25 years.

2. Rent
2.1 The Lessee shall pay Rs. 9,80,000 each year. Interest on late rent is 21% per annum.
2.2 If rent stays unpaid for 60 days, the Lessor may end this lease and forfeit the security deposit of Rs. 25,00,000.

3. Use
3.1 The Lessor may alter the access road and the boundary at its sole discretion.

4. Liability
4.1 The Lessee shall indemnify the Lessor against all claims arising from the plant without limit.

5. Courts
5.1 The courts at Hassan shall have jurisdiction.` },
  { id: 'd-licence', matter_id: 'm-past-16', title: 'Patent licence, Kite Labs draft', body: `LICENCE AGREEMENT

This agreement is made between Kite Labs Pvt. Ltd. ("the Company") and Arvo Robotics Pvt. Ltd. ("the Licensor").

1. Licence
1.1 The Licensor grants the Company a licence of its gripper patent for five years. The licence shall automatically renew each year after that.

2. Royalty
2.1 The Company shall pay royalties within 60 days of the end of each quarter.

3. Restriction
3.1 After termination of this agreement, the Licensor shall not engage in any similar business for two years.

4. Ending the licence
4.1 The Company may terminate this agreement at any time without assigning any reason.

5. Confidentiality
5.1 Each party shall keep the other's confidential information secret.

6. Disputes
6.1 Disputes shall go to a sole arbitrator appointed by the Company, seated in Bengaluru.` },
  { id: 'd-supply', matter_id: 'm-past-17', title: 'Packaging supply agreement', body: `SUPPLY AGREEMENT

This agreement is made between Brinewave Foods Pvt. Ltd. ("the Buyer") and Coastal Packaging LLP ("the Supplier").

1. Price
1.1 The Supplier may revise prices without the prior consent of the Buyer.

2. Payment
2.1 The Buyer shall pay each invoice within 30 days.

3. Late delivery
3.1 The Supplier shall pay liquidated damages of 1% of the order value for each week of delay.

4. Liability
4.1 Neither party's liability shall exceed the price paid in the previous 12 months.

5. Force majeure
5.1 Neither party is liable for events beyond its reasonable control.

6. Disputes
6.1 The courts at Mumbai shall have jurisdiction.` },
]

export async function seedLive(db: Db) {
  if (!await db.get(`SELECT 1 FROM matters WHERE id = 'm-past-17'`) || await db.get(`SELECT 1 FROM documents WHERE id = 'd-lease'`)) return
  const ctx: Ctx = { db, ai: rulesAi }
  const who = async (id: string) => (await db.get<User>('SELECT id, name, email, role FROM users WHERE id = ?', id))!
  const kabir = await who('u-kabir'), anika = await who('u-anika')
  await insert(db, 'documents', DOCS.map((d, i) => ({ ...d, kind: 'contract', created_at: `${addDays(today(), i * 3 - 24)}T06:00:00.000Z` })))
  for (const d of DOCS) { const r = await reviewDocument(ctx, kabir, d.id); await r.save(db) }
  // One brief approved and filed, one waiting
  const done = await startRun(ctx, kabir, 'hearing', 'm-past-13')
  const a = (await db.get<{ id: string }>('SELECT id FROM approvals WHERE run_id = ?', done))!
  await decide(ctx, anika, a.id, true, null, 'Good. Add the bank memo as an annexure.')
  await startRun(ctx, kabir, 'hearing', 'm-nila')
  await requestMessage(db, kabir, 'm-cheque', 'The demand notice is ready and goes out by registered post this week. Volga Garments then has 15 days to pay. If it does not, we have one month to file the complaint.', 'Update to Tarini Textiles')
  await db.run('UPDATE messages SET created_at = ? WHERE matter_id = ? AND status = ?', now(), 'm-cheque', 'pending')
}
