# Pleadwell

An operating system for a law firm: matters, document review, legal research, client messages and workflows that stop for a partner's approval. TypeScript throughout, with a real API, database, logins and access rules behind the interface.

![The next two weeks of court and filing dates](docs/today.jpg)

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

`npm run dev` reloads on change. `npm run seed` resets the data. `npm run build:demo` makes one HTML file that runs the same API and SQL inside the browser, for hosting without a server.

### With Claude

It works without a key, on a built-in rules engine. To have Claude do the reviewing, research answers and drafting, copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. The model is `claude-opus-5-6` unless you set `CLAUDE_MODEL`. Document text and matter facts are then sent to the Anthropic API.

## What it does

- **Matters.** Stages, parties, team, dates and tasks. Limitation and filing dates can be computed from a rule, with the section it comes from.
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

Stack: Hono, SQLite through `node:sqlite`, Zod, React, Vite, Vitest.

## Limits

- Approved messages are recorded as sent. No email provider is connected.
- One server process: rate limits are in memory and SQLite is a single file.
- Scanned PDFs need OCR first.
- Computed dates ignore court holidays, and a lawyer should confirm them.
- The Claude path is tested against a stand-in server, not the live API.
- Accounts come from the demo data. There is no screen to add people or reset a password.

## Deploy

The `Dockerfile` builds the app and keeps its data in the `/data` volume. Set `DEMO_PASSWORD`, or a random one is printed on first start. Serve it over HTTPS: in production the session cookie is refused on plain HTTP.
