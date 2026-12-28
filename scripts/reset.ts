// Deletes the local database and creates it again with fresh demo data.
import { rmSync } from 'node:fs'
import { openNodeDb } from '../src/server/db-node.ts'
import { seed, seedReview } from '../src/server/seed.ts'
const path = process.env.DATABASE_PATH ?? 'data/pleadwell.db'
for (const x of ['', '-wal', '-shm']) rmSync(path + x, { force: true })
const db = openNodeDb(path)
seed(db, process.env.DEMO_PASSWORD)
await seedReview(db)
console.log(`Reset ${path}`)
