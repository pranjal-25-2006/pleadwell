// Empties the database and fills it with fresh demo data. Uses DATABASE_URL if set, otherwise the local file.
import { openNodeDb } from '../src/server/db-node.ts'
import { openPostgres } from '../src/server/db-postgres.ts'
import { reseed } from '../src/server/seed.ts'
const url = process.env.DATABASE_URL, path = process.env.DATABASE_PATH ?? 'data/pleadwell.db'
if (url && !process.argv.includes('--yes')) { console.log(`This deletes everything in the database ${new URL(url).pathname.slice(1)} on ${new URL(url).hostname}. Run it again with --yes to go ahead.`); process.exit(1) }
await reseed(url ? await openPostgres(url) : await openNodeDb(path), process.env.DEMO_PASSWORD)
console.log(`Reset ${url ? 'the Postgres database' : path}`)
process.exit(0)
