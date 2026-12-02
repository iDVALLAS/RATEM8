/**
 * lib/concierge/float/pages.ts — which page the floating Concierge is on, and the one job it offers there (D98).
 * Pure and client-safe: the server gathers the counts (lib/concierge/float/service.ts) and this picks the job.
 *
 * Home's job is a dated reason from the loan officer's own book, handed to Marketing as drafts: D102 birthdays today
 * (month and day only; "Draft or send N birthday notes"), then home anniversaries in the next two weeks, then people
 * quiet for 90 days. Then replies, new leads and drafts waiting. Other pages get their own default
 * (Contacts: Clean up or Ask M8 for a list; a contact: Write it with M8; a loan: the LOA).
 */
import type { AgentKey } from "@/lib/agents/team";
import { activeKey, DESTS } from "@/app/mlo/nav";
import { floatCopy as F, type BatchTopic } from "@/lib/content/concierge-float";
import type { WriteTopic } from "@/lib/content/write-with-m8";

export const FLOAT_PAGES = ["home", "contacts", "contact", "loan", "pipeline", "inbox", "import", "leads", "concierge", "cleanup", "calls", "teamsetup", "other"] as const;
export type FloatPage = (typeof FLOAT_PAGES)[number];
export type PageRef = { page: FloatPage; id: string | null; navKey: string | null };

export const BATCH_TOPICS = ["anniversary", "checkin", "agents", "birthday"] as const satisfies readonly BatchTopic[];
export const isBatchTopic = (v: unknown): v is BatchTopic => (BATCH_TOPICS as readonly unknown[]).includes(v);
/** Which "Write it with M8" quick pick each batch uses, and who it's handed to. */
export const BATCH_WRITE: Record<BatchTopic, { topic: WriteTopic; member: AgentKey }> = {
  anniversary: { topic: "home_anniversary", member: "marketing" },
  checkin: { topic: "check_in", member: "marketing" },
  agents: { topic: "agent_check_in", member: "partner" },
  birthday: { topic: "birthday", member: "marketing" },
};

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const CONTACT_PAGES: Record<string, FloatPage> = { import: "import", cleanup: "cleanup", permission: "other" };

/** The page a Command Center path is. Query strings and anchors are ignored. */
export function floatPageOf(rawPath: string): PageRef {
  const path = (String(rawPath ?? "").split(/[?#]/)[0] || "/mlo").replace(/\/+$/, "") || "/mlo";
  const navKey = activeKey(path);
  if (path === "/mlo") return { page: "home", id: null, navKey: "home" };
  let m = path.match(/^\/mlo\/contacts\/([^/]+)/);
  if (m) {
    const seg = m[1];
    if (CONTACT_PAGES[seg]) return { page: CONTACT_PAGES[seg], id: null, navKey };
    return ID.test(seg) ? { page: "contact", id: seg, navKey: "contacts" } : { page: "other", id: null, navKey };
  }
  if (path === "/mlo/contacts") return { page: "contacts", id: null, navKey: "contacts" };
  m = path.match(/^\/mlo\/pipeline\/([^/]+)/);
  if (m) return ID.test(m[1]) ? { page: "loan", id: m[1], navKey: "pipeline" } : { page: "other", id: null, navKey };
  const simple: [RegExp, FloatPage][] = [
    [/^\/mlo\/pipeline$/, "pipeline"],
    [/^\/mlo\/inbox$/, "inbox"],
    [/^\/mlo\/leads(\/|$)/, "leads"],
    [/^\/mlo\/concierge$/, "concierge"],
    [/^\/mlo\/calls$/, "calls"],
    [/^\/mlo\/agents\/setup$/, "teamsetup"],
  ];
  for (const [re, page] of simple) if (re.test(path)) return { page, id: null, navKey };
  return { page: "other", id: null, navKey };
}

/** Counts from the loan officer's own book (an assistant's: the book they work). */
export type FloatFacts = {
  people: number;
  replies: number;
  newLeads: number;
  anniversaries: number;
  /** D102: birthdays today (the loan officer's own day) not yet given a note, and birthdays in the next 7 days. */
  birthdays: number;
  birthdaysWeek: number;
  quiet: number;
  agentsQuiet: number;
  drafts: number;
  cleanup: number;
  openLoans: number;
  loaTasks: number;
  /** On a contact's page: their first name and kind (only when the viewer may see them). */
  contact: { first: string; kind: "contact" | "agent" } | null;
  /** On a loan's page: the borrower's name (only when it's in the viewer's book). */
  loan: { borrower: string } | null;
};

export const emptyFacts = (): FloatFacts => ({ people: 0, replies: 0, newLeads: 0, anniversaries: 0, birthdays: 0, birthdaysWeek: 0, quiet: 0, agentsQuiet: 0, drafts: 0, cleanup: 0, openLoans: 0, loaTasks: 0, contact: null, loan: null });

export type FloatAction = { kind: "batch"; topic: BatchTopic; count: number } | { kind: "link"; href: string } | { kind: "view"; view: "brainstorm" | "help" | "import" | "business" };
export type Suggestion = { key: string; member: AgentKey; title: string; note: string; label: string; action: FloatAction };
export type PageJob = { where: string; main: Suggestion; also: Suggestion[] };

const link = (href: string): FloatAction => ({ kind: "link", href });

/** Home's dated reasons and waiting work, most useful first. Each only when there's something to do. */
function homeJobs(f: FloatFacts): Suggestion[] {
  const out: Suggestion[] = [];
  if (f.birthdays) out.push({ key: "birthday", member: "marketing", ...F.suggest.birthday(f.birthdays), action: { kind: "batch", topic: "birthday", count: f.birthdays } });
  if (f.anniversaries) out.push({ key: "anniversary", member: "marketing", ...F.suggest.anniversary(f.anniversaries), action: { kind: "batch", topic: "anniversary", count: f.anniversaries } });
  if (f.quiet) out.push({ key: "checkin", member: "marketing", ...F.suggest.checkin(f.quiet), action: { kind: "batch", topic: "checkin", count: f.quiet } });
  if (f.replies) out.push({ key: "replies", member: "chief", ...F.suggest.replies(f.replies), action: link("/mlo/inbox") });
  if (f.newLeads) out.push({ key: "newLeads", member: "finder", ...F.suggest.newLeads(f.newLeads), action: link("/mlo/calls") });
  if (f.drafts) out.push({ key: "drafts", member: "chief", ...F.suggest.drafts(f.drafts), action: link("/mlo/concierge#drafts") });
  return out;
}

/** The page's top job, plus up to two other things waiting (Home only). Pure: same facts, same answer. */
export function suggestionFor(ref: PageRef, f: FloatFacts): PageJob {
  const where = ref.page === "other" ? (DESTS.find((d) => d.key === ref.navKey)?.label ?? F.where.home) : F.where[ref.page];
  const jobs = homeJobs(f);
  const fallback = (): Suggestion => (f.people ? { key: "caughtUp", member: "coach", ...F.suggest.caughtUp, action: { kind: "view", view: "brainstorm" } } : { key: "empty", member: "chief", ...F.suggest.empty, action: { kind: "view", view: "import" } });
  switch (ref.page) {
    case "home":
      return { where, main: jobs[0] ?? fallback(), also: jobs.slice(1, 3) };
    case "contacts":
      return { where, main: f.cleanup ? { key: "cleanup", member: "chief", ...F.suggest.cleanup(f.cleanup), action: link("/mlo/contacts/cleanup") } : { key: "askList", member: "finder", ...F.suggest.askList, action: link("/mlo/contacts#ask-list") }, also: [] };
    case "contact": {
      const agent = f.contact?.kind === "agent";
      const t = agent ? F.suggest.agentContact(f.contact?.first ?? "") : F.suggest.contact(f.contact?.first ?? "");
      return { where, main: { key: "write", member: agent ? "partner" : "marketing", ...t, action: link(`/mlo/contacts/${ref.id}#conversation`) }, also: [] };
    }
    case "loan":
      return { where, main: { key: "loa", member: "loa", ...F.suggest.loan(f.loan?.borrower ?? ""), action: link(`/mlo/pipeline/${ref.id}#loa`) }, also: [] };
    case "pipeline":
      return { where, main: f.loaTasks ? { key: "loaTasks", member: "loa", ...F.suggest.loaTasks(f.loaTasks), action: link("/mlo/loa#needs") } : { key: "pipeline", member: "pipeline", ...F.suggest.pipeline, action: link("/mlo/loa") }, also: [] };
    case "inbox":
      return { where, main: f.replies ? { key: "replies", member: "chief", ...F.suggest.replies(f.replies), action: link("/mlo/inbox") } : { key: "inbox", member: "chief", ...F.suggest.inbox, action: link("/mlo/inbox") }, also: [] };
    case "import":
      return { where, main: { key: "import", member: "chief", ...F.suggest.import, action: { kind: "view", view: "import" } }, also: [] };
    case "leads":
      return { where, main: { key: "leads", member: "business", ...F.suggest.leads, action: link("/mlo/leads#ask") }, also: [] };
    case "concierge":
      return { where, main: f.drafts ? { key: "drafts", member: "chief", ...F.suggest.drafts(f.drafts), action: link("/mlo/concierge#drafts") } : (jobs[0] ?? fallback()), also: [] };
    case "cleanup":
      return { where, main: { key: "cleanup", member: "chief", ...F.suggest.cleanup(f.cleanup), action: link("/mlo/contacts/cleanup") }, also: [] };
    case "calls":
      return { where, main: jobs.find((j) => j.key === "newLeads") ?? jobs[0] ?? fallback(), also: [] };
    case "teamsetup":
      return { where, main: { key: "teamList", member: "partner", ...F.suggest.teamList, action: link("/mlo/agents/setup#team-ask") }, also: [] };
    default: {
      const d = DESTS.find((x) => x.key === ref.navKey);
      return { where, main: d ? { key: "page", member: "chief", ...F.suggest.other(d.label, d.desc), action: { kind: "view", view: "help" } } : (jobs[0] ?? fallback()), also: [] };
    }
  }
}
