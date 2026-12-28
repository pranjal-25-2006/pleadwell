# Pleadwell

An operating system for a law firm: a dashboard, calendar, matters, contract review, legal research, client messages, time and fees, and workflows that stop for a partner's approval. TypeScript throughout, with a real API, database, logins and access rules behind the interface.

**[Try it live](https://pleadwell.vercel.app)**: pick a role and walk in, no password. The data is wiped and made again each day.

![The dashboard: open matters, what needs a partner, and matters opened and closed](docs/today.jpg)

The firm, its clients and its disputes are invented. The 29 statutes and Supreme Court decisions in the research library are real, but the summaries are short paraphrases written for this project. This is a portfolio project, not legal advice.

## Run it

Needs Node 22.13 or newer.

```sh
npm install
npm run build
npm start          # http://127.0.0.1:8787
```

The first start creates `data/pleadwell.db` with demo data. The password for every account is `pleadwell-demo`.

| Account | Role | Try |
|---|---|---|
| `anika@marloweiyer.example` | Partner | Approve or edit drafts, read the activity log |
| `rohan@marloweiyer.example` | Partner | Sees a restricted matter that Anika cannot |
| `kabir@marloweiyer.example` | Associate | Starts workflows, cannot approve them |
| `meera@marloweiyer.example` | Paralegal | Drafts replies, adds deadlines |

New to law? The app has a **How it works** page that follows one case from the first enquiry to the client's update, in plain words.

`npm run dev` reloads on change. `npm run seed` resets the data. `npm run build:demo` makes one HTML file that runs the same API and SQL inside the browser, for hosting without a server.

### With Neon or another Postgres

Copy `.env.example` to `.env` and set `DATABASE_URL` to the connection string from Neon. The tables and demo data are created on the first start. Without it, the app uses a local SQLite file. `npm run seed -- --yes` wipes and refills whichever database is set.

### With Claude

It works without a key, on a built-in rules engine. To have Claude do the reviewing, research answers and drafting, copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. The model is `claude-opus-5-6` unless you set `CLAUDE_MODEL`. Document text and matter facts are then sent to the Anthropic API.

## What it does

- **Dashboard.** Graphs of matters opened and closed, stages, fees, hours and contract risks, with the dates and approvals that need someone now. Only partners see fees.
- **Calendar.** Hearings, filings and limitation dates by month.
- **Matters.** A list or a board you can drag. Parties, team, dates, tasks, time and fees. Limitation and filing dates can be computed from a rule, with the section it comes from.
- **Intake.** A public enquiry form, a conflict check against every client and party, an engagement letter, then a new matter.
- **Document review.** Upload PDF, DOCX or text. Risky and missing clauses are listed beside the document, with the exact words marked.
- **Research.** Plain questions, answers with numbered sources, and a clear "not covered" when the library has nothing.
- **Messages.** Replies drafted from the facts on the file.
- **Workflows.** Open a matter, review a contract, prepare for a hearing.
- **Activity log.** Who did what, in a chain that shows tampering.

## Decisions worth a look

**A model's output is checked, not trusted.** A finding must quote the document. If the words are not there, the finding is dropped and the reviewer is told. A research paragraph must cite a passage that was actually retrieved, or it is removed. See `src/server/ai/ground.ts`.

**It can say it does not know.** Retrieval is BM25 with a small legal synonym map. When the best passage covers less than 40% of the question, weighted by how rare each word is, no answer is written. The tests include questions it must refuse.

**Restricted matters do not exist for outsiders.** An ethical wall applies to partners too, and covers lists, search, research, documents and the log. Asking for one returns 404, since a 403 would confirm it exists. The conflict check still sees behind the wall, but says only "a restricted matter" and whom to ask.

**A crash cannot repeat a step.** A workflow step does its slow work first. Its writes, its result and the run's state are then committed in one transaction. On restart, unfinished runs carry on from the next step. See `src/server/workflows.ts`.

**Nothing leaves without a partner.** Drafts wait in Approvals, where a partner can edit, approve or reject them. The rule is enforced in the API.

**One set of SQL, three databases.** The same queries run on Neon, on a local SQLite file, and on SQLite inside the browser for the one-page demo. The test suite runs on both SQLite and Postgres. See `src/server/db.ts`.

**Two people can press the same button.** A workflow step and an approval are claimed in the database before any work is done, so only one of two partners can decide, even when the API runs as several copies.

**Dates use the firm's calendar.** "Today" is the date in India, not on the server, and adding months clamps to the end of short ones.

## Layout

```
src/shared/types.ts      API response types, imported by both sides
src/server/app.ts        Routes, sessions, validation, rate limits
src/server/context.ts    Access rule, activity log, fallback from Claude to the rules
src/server/services.ts   Review, research, conflict check, drafting facts
src/server/workflows.ts  Workflow engine and the three workflows
src/server/ai/           Claude client, rules engine, grounding
src/web/                 React interface
test/                    API, engine and Claude tests (npm test)
```

Stack: Hono, Postgres (Neon) or SQLite, Zod, React, Vite, Vitest.

## Limits

- Approved messages are recorded as sent. No email provider is connected.
- Rate limits are kept in memory, so on Vercel each copy of the function counts its own.
- Scanned PDFs need OCR first.
- Computed dates ignore court holidays, and a lawyer should confirm them.
- The Claude path is tested against a stand-in server, not the live API.
- Accounts come from the demo data. There is no screen to add people or reset a password.

## Deploy

### Vercel and Neon

1. Import this repository at [vercel.com/new](https://vercel.com/new). `vercel.json` sets the build, so leave the settings as they are.
2. In the project, open **Storage**, create a Neon database in Singapore, and connect it. This sets `DATABASE_URL`.
3. Redeploy. The first visit creates the tables and demo data.

This is the public demo: a visitor picks a role instead of signing in, and **the data is wiped and made again each day**. Give it a database of its own. For private use, set `OPEN_DEMO=0` and `DEMO_PASSWORD` in the project's environment variables before the first visit.

The API runs in Singapore, beside the database. Set `FUNCTION_REGION` at build time to move it.

### Docker

The `Dockerfile` builds the app and keeps its data in the `/data` volume, or in Postgres when `DATABASE_URL` is set. Set `DEMO_PASSWORD`, or a random one is printed on first start. Serve it over HTTPS: in production the session cookie is refused on plain HTTP.
