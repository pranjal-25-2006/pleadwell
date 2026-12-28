import { BookOpen, CalendarClock, FileSearch, FileSignature, Gavel, Inbox, MessagesSquare, ShieldCheck, Users, type LucideIcon } from 'lucide-react'
import { Head, Section } from '../ui.tsx'

type Who = 'Client' | 'System' | 'Lawyer' | 'Partner'
const TONE: Record<Who, string> = { Client: 'intake', System: 'active', Lawyer: 'ok', Partner: 'litigation' }
const PATH: [LucideIcon, string, Who, string, string, string][] = [
  [Inbox, 'Someone asks for help', 'Client', 'A person fills in the form on the firm’s website: what happened, and who it is against.', '#enquiries', 'See enquiries'],
  [Users, 'Check for a conflict', 'System', 'A firm may not act for both sides of a dispute. The system compares both names with every client and opponent the firm has ever had.', '#enquiries', 'Try a check'],
  [FileSignature, 'Draft the engagement letter', 'System', 'This is the agreement between the firm and the client. The draft leaves the fee blank for a person to fill in.', '#workflows', 'See the steps'],
  [ShieldCheck, 'A partner says yes', 'Partner', 'Nothing is opened, filed or sent until a senior lawyer has read it. They can edit it, approve it or reject it.', '#approvals', 'Open approvals'],
  [CalendarClock, 'The matter opens', 'System', 'A matter is one case or job, with its people, papers, tasks and fees in one file. Give it one date, such as a bounced cheque, and it counts the legal deadlines that follow.', '#calendar', 'Open the calendar'],
  [FileSearch, 'Contracts are read', 'System', 'It marks risky or missing clauses, quotes the exact words, says why each one matters and what to ask for instead.', '#document-d-flat', 'See a reviewed contract'],
  [BookOpen, 'The law is looked up', 'Lawyer', 'Ask in plain words. Each sentence of the answer names its source, and if the library doesn’t cover the question, it says so.', '#research', 'Ask a question'],
  [Gavel, 'The hearing is prepared', 'System', 'It gathers the file, finds the judgments that fit and drafts a brief for the lawyer to correct.', '#matter-m-flat', 'Open a court case'],
  [MessagesSquare, 'The client is told', 'Partner', 'The system drafts the reply from the file. A partner approves it before it counts as sent.', '#messages', 'See messages'],
]
const WORDS: [string, string][] = [['Matter', 'One case or piece of work for a client.'], ['Partner', 'A senior lawyer who owns the firm and answers for its work.'], ['Associate and paralegal', 'An associate is a lawyer who isn’t a partner. A paralegal helps with papers and research.'], ['Limitation date', 'The last day the law lets you start a claim.'], ['Pleading', 'A paper filed in court that sets out one side’s case.'], ['Brief', 'A short summary a lawyer takes into a hearing.'], ['Restricted matter', 'A secret case. People outside its team can’t find it anywhere in the system.']]
export function Guide() {
  return <>
    <Head title="How it works" sub="Follow one case from the first enquiry to the client’s update. The label on each step shows who does it." />
    <ol className="path">{PATH.map(([Icon, title, who, text, href, link]) => <li key={title} className="card"><div className="hd"><span className="ic"><Icon size={20} aria-hidden="true" /></span><h2>{title}</h2></div><p>{text}</p><div className="ft"><span className={`tag ${TONE[who]}`}>{who}</span><a className="more" href={href}>{link}</a></div></li>)}</ol>
    <div className="two"><Section title="What it saves a lawyer"><ul className="rows">{[['Hours of reading', 'A first pass over a contract in seconds, with the words that matter already marked.'], ['Missed deadlines', 'Dates are counted by rule and show on the calendar, the dashboard and the matter.'], ['Conflicts found too late', 'The check runs before the file opens, across every matter, secret ones included.'], ['Made-up law', 'A quote that isn’t in the document is thrown away. An answer without a source isn’t shown.']].map(([a, b]) => <li key={a}><div className="row"><b>{a}</b><span>{b}</span></div></li>)}</ul></Section>
      <Section title="Words lawyers use"><dl className="words">{WORDS.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl></Section></div>
    <p className="foot">The reviews, answers and drafts come from a built-in set of rules and templates about Indian law, unless the firm adds an AI key. Either way they are a first draft for a lawyer to check, not legal advice.</p>
  </>
}
