"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cleanRule, describeRule, ruleQuery, WORD_RULES, type ListRule, type RuleChip, type WordRule } from "@/lib/contacts/filter";
import { LOAN_PROGRAMS, LOAN_PURPOSES, RATE_TYPES, type LoanProgram, type LoanPurpose, type RateType } from "@/lib/contacts/loan";
import { RELATIONSHIP_LABELS } from "@/lib/contacts/mapping";
import { contactListsCopy as lc } from "@/lib/content/contact-lists";
import { US_STATES } from "@/lib/us-states";
import { KNOWN_SOURCES, SPHERE_KEY, sourceKey, VENDOR_FILE_KEY } from "@/lib/leads/source-key";
import { askListAction } from "./actions";
import { Icon } from "../icons";

const a = lc.ask;
export type Group = "rate" | "closed" | "amount" | "program" | "rateType" | "arm" | "purpose" | "lender" | "hasClosed" | "relationship" | "state" | "tag" | "city" | "source" | "worked" | WordRule;
/** Which editor a chip opens (others can only be removed; the Filters fold changes them). */
export const GROUP_OF: Record<string, Group> = { "rmin,rmax": "rate", "cfrom,cto": "closed", "amin,amax": "amount", prog: "program", rtype: "rateType", armdays: "arm", purpose: "purpose", lender: "lender", closed: "hasClosed", rel: "relationship", state: "state", tag: "tag", city: "city", src: "source", worked: "worked", ...Object.fromEntries(WORD_RULES.map(([k, key]) => [key, k])), hasref: "referredBy" };
/** The rules "+ Add a rule" offers for people and for agents. */
export const groupsFor = (kind: "contact" | "agent"): Group[] => (kind === "agent" ? ["worked", "state", "city", "tag", "notes"] : ["relationship", ...LOAN_GROUPS, "source", "state", "city", "tag", ...DETAIL_GROUPS]);
/** D120: the detail rules (words in Referred by, Notes, the address, the subject property, the co-borrower, your own fields). */
const DETAIL_GROUPS: Group[] = WORD_RULES.map(([k]) => k);
/** D101: the lead sources a chip can pick (the named vendors and your web form). */
const SOURCE_PICKS = KNOWN_SOURCES.filter((x) => x.key !== SPHERE_KEY && x.key !== VENDOR_FILE_KEY);
/** The chips' words, for every rule (D80 loan chips, D101 city, lead source, worked with). */
export const chipLabels = { relationship: RELATIONSHIP_LABELS, permission: lc.permissionLabels, chip: lc.chip };
const LOAN_GROUPS: Group[] = ["rate", "closed", "program", "rateType", "arm", "purpose", "lender", "amount", "hasClosed"];
const ARM_DAYS = [90, 180, 365, 730];

/** The rule without the parts a chip stands for. */
export function without(rule: ListRule, key: string, label: string): ListRule {
  const r: ListRule = { ...cleanRule(rule) };
  for (const k of key.split(",")) {
    switch (k) {
      case "q": delete r.q; break;
      case "rel": delete r.relationship; break;
      case "tag": r.tagsAny = (r.tagsAny ?? []).filter((t) => lc.chip.tag(t) !== label); break;
      case "tagall": r.tagsAll = (r.tagsAll ?? []).filter((t) => lc.chip.loan.tagAll(t) !== label); break;
      case "state": delete r.state; break;
      case "perm": delete r.permission; break;
      case "added": delete r.addedWithinDays; break;
      case "import": delete r.importId; break;
      case "contacted": delete r.contactedWithinDays; delete r.quietDays; delete r.neverContacted; break;
      case "noreply": delete r.neverReplied; break;
      case "cfrom": delete r.closedFrom; break;
      case "cto": delete r.closedTo; break;
      case "closed": delete r.hasClosedDate; break;
      case "rmin": delete r.rateMin; break;
      case "rmax": delete r.rateMax; break;
      case "amin": delete r.amountMin; break;
      case "amax": delete r.amountMax; break;
      case "prog": delete r.program; break;
      case "rtype": delete r.rateType; break;
      case "armdays": delete r.armChangeWithinDays; break;
      case "purpose": delete r.purpose; break;
      case "lender": delete r.lender; break;
      case "city": delete r.city; break;
      case "src": delete r.leadSource; break;
      case "worked": delete r.workedLoan; delete r.workedFrom; delete r.workedTo; break;
      case "hasref": delete r.hasReferrer; break;
      default: {
        const w = WORD_RULES.find(([, key]) => key === k);
        if (w) delete r[w[0]];
      }
    }
  }
  return cleanRule(r);
}

/**
 * D80 "Ask M8 for a list", at the top of Contacts. The loan officer types a
 * request; the server reads it into a rule (M8 sees only the request, never
 * a contact; without the AI, simple word matching) and the page shows the
 * people. The rule is shown as chips: tap one to change it, × to drop it,
 * "+ Add a rule" for another. Every change is a new address, so the filter
 * always runs on the server, in the viewer's own book.
 */
/** D120.2: what the page found, shown right under the chips (the people themselves are further down, at #list-results). */
export type AskFound = { total: number; textable: number; checked: number };

export default function AskList({ rule, asked, prefill = "", found = null }: { rule: ListRule; asked: "m8" | "words" | null; prefill?: string; found?: AskFound | null }) {
  const router = useRouter();
  const [text, setText] = useState(prefill);
  const input = useRef<HTMLInputElement>(null);
  // D101: the floating Concierge hands an ask over in the address (?ask=…): it lands in the box, never asked by itself.
  useEffect(() => {
    if (!prefill) return;
    setText(prefill);
    input.current?.focus();
  }, [prefill]);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<Group | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, start] = useTransition();
  const kind = rule.kind ?? "contact";
  const chips = describeRule(rule, chipLabels);

  const go = (r: ListRule, by: "m8" | "words" | null = asked) => {
    const q = ruleQuery(cleanRule(r));
    const parts = [q, by ? `asked=${by}` : ""].filter(Boolean).join("&");
    setEdit(null);
    setAdding(false);
    router.push(parts ? `/mlo/contacts?${parts}` : "/mlo/contacts");
  };

  const ask = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const req = text.trim();
    if (!req) return setError(a.empty);
    start(async () => {
      const r = await askListAction(req).catch(() => null);
      if (!r) return setError(lc.failed);
      if (!r.ok) return setError(r.error);
      setEdit(null);
      setAdding(false);
      router.push(`/mlo/contacts?${r.query ? `${r.query}&` : ""}asked=${r.by}`);
    });
  };

  const groups = groupsFor(kind);
  return (
    <section className="cc-ask" id="ask-list" aria-labelledby="cc-ask-title" data-cc-help="contacts.ask">
      <form className="cc-ask__form" onSubmit={ask}>
        <label id="cc-ask-title" htmlFor="cc-ask-input" className="cc-ask__title">{a.title}</label>
        <div className="mlo-row-form cc-ask__row">
          <input id="cc-ask-input" ref={input} className="mlo-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={a.placeholder} maxLength={300} autoComplete="off" aria-describedby="cc-ask-try" disabled={pending} />
          <button type="submit" className="mlo-btn" disabled={pending}>{pending ? a.working : a.go}</button>
        </div>
      </form>
      {error ? <p className="cc-ask__error" role="alert">{error}</p> : null}
      {chips.length || asked ? (
        <div className="cc-ask__read">
          <span className="cc-ask__as">{asked === "m8" ? a.readAs : asked === "words" ? a.readAsWords : a.filters}</span>
          <ul className="cc-ask__chips" aria-label={asked ? a.readAs : a.filters}>
            {chips.map((c: RuleChip) => {
              const g = GROUP_OF[c.key];
              return (
                <li key={`${c.key}|${c.label}`} className="cc-ask__chip">
                  {g ? (
                    <button type="button" className="cc-tag cc-ask__chipbtn" aria-expanded={edit === g} aria-label={a.edit(c.label)} onClick={() => { setAdding(false); setEdit(edit === g ? null : g); }}><Icon name="pen" size={15} className="cc-ask__pen" />{c.label}</button>
                  ) : (
                    <span className="cc-tag">{c.label}</span>
                  )}
                  <button type="button" className="cc-ask__x" aria-label={a.remove(c.label)} onClick={() => go(without(rule, c.key, c.label))}>×</button>
                </li>
              );
            })}
            <li>
              <button type="button" className="cc-linkbtn cc-ask__add" aria-expanded={adding} onClick={() => { setEdit(null); setAdding(!adding); }}>{a.addRule}</button>
            </li>
          </ul>
        </div>
      ) : null}
      {chips.some((c: RuleChip) => GROUP_OF[c.key]) ? <p className="cc-ask__hint">{a.hint}</p> : null}
      {found && chips.length ? (
        found.total > 0 ? (
          <p className="cc-ask__found" aria-live="polite">
            <strong>{a.found(found.total, kind === "agent")}</strong>
            <span>{a.foundRest}{found.checked ? ` · ${a.foundTextable(found.textable, found.checked, found.total)}` : ""}</span>
            <a href="#list-results" className="cc-ask__see">{a.seeThem}</a>
          </p>
        ) : (
          <p className="cc-ask__found cc-ask__found--none" aria-live="polite"><span>{a.foundNone}</span></p>
        )
      ) : null}
      {adding ? (
        <label className="mlo-field cc-ask__pick">
          <span>{a.pickRule}</span>
          <select className="mlo-select" value="" onChange={(e) => { if (e.target.value) { setAdding(false); setEdit(e.target.value as Group); } }}>
            <option value="">…</option>
            {groups.map((g) => <option key={g} value={g}>{a.fields[g]}</option>)}
          </select>
        </label>
      ) : null}
      {edit ? <Editor key={edit} group={edit} rule={rule} onApply={(r) => go(r)} onCancel={() => setEdit(null)} /> : null}
      {asked === "words" ? <p className="mlo-note cc-ask__note">{a.noAi}</p> : null}
      <p id="cc-ask-try" className="mlo-note cc-ask__note">{a.tryLine}</p>
    </section>
  );
}

/** One rule's editor: the values, then Show them (D101: also used by Lists for your team, with its own button words). */
export function Editor({ group, rule, onApply, onCancel, applyLabel = a.apply }: { group: Group; rule: ListRule; onApply: (r: ListRule) => void; onCancel: () => void; applyLabel?: string }) {
  const isWords = WORD_RULES.some(([k]) => k === group);
  // D120: Referred by also has "anyone on file" / "no one on file".
  const [how, setHow] = useState<"words" | "any" | "none">(() => (group === "referredBy" && !rule.referredBy && rule.hasReferrer !== undefined ? (rule.hasReferrer ? "any" : "none") : "words"));
  const [lo, setLo] = useState(() => (group === "rate" ? String(rule.rateMin ?? "") : group === "amount" ? String(rule.amountMin ?? "") : group === "closed" ? rule.closedFrom ?? "" : group === "worked" ? rule.workedFrom ?? "" : ""));
  const [hi, setHi] = useState(() => (group === "rate" ? String(rule.rateMax ?? "") : group === "amount" ? String(rule.amountMax ?? "") : group === "closed" ? rule.closedTo ?? "" : group === "worked" ? rule.workedTo ?? "" : ""));
  const [progs, setProgs] = useState<LoanProgram[]>(rule.program ?? []);
  const [one, setOne] = useState<string>(() => {
    switch (group) {
      case "rateType": return rule.rateType ?? "arm";
      case "arm": return String(rule.armChangeWithinDays ?? 365);
      case "purpose": return rule.purpose ?? "purchase";
      case "lender": return rule.lender ?? "";
      case "hasClosed": return rule.hasClosedDate === false ? "0" : "1";
      case "relationship": return rule.relationship ?? "past_client";
      case "state": return rule.state ?? "WA";
      case "tag": return rule.tagsAny?.[0] ?? "";
      case "city": return rule.city ?? "";
      case "source": return rule.leadSource ?? SOURCE_PICKS[0].key;
      default: return isWords ? rule[group as WordRule] ?? "" : "";
    }
  });
  const num = (s: string) => (s.trim() === "" ? undefined : Number(s));
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    const r: ListRule = { ...rule };
    switch (group) {
      case "rate": r.rateMin = num(lo); r.rateMax = num(hi); break;
      case "amount": r.amountMin = num(lo); r.amountMax = num(hi); break;
      case "closed": r.closedFrom = lo || undefined; r.closedTo = hi || undefined; delete r.hasClosedDate; break;
      case "program": r.program = progs.length ? progs : undefined; break;
      case "rateType": r.rateType = one as RateType; break;
      case "arm": r.armChangeWithinDays = Number(one); r.rateType = "arm"; break;
      case "purpose": r.purpose = one as LoanPurpose; break;
      case "lender": r.lender = one.trim() || undefined; break;
      case "hasClosed": r.hasClosedDate = one === "1"; if (one === "0") { delete r.closedFrom; delete r.closedTo; } break;
      case "relationship": r.relationship = one as ListRule["relationship"]; break;
      case "state": r.state = one; break;
      case "tag": r.tagsAny = one.trim() ? [one.trim(), ...(rule.tagsAny ?? []).slice(1)] : (rule.tagsAny ?? []).slice(1); break;
      case "city": r.city = one.trim() || undefined; break;
      case "source": r.leadSource = sourceKey(one) || undefined; break;
      case "worked": r.workedLoan = true; r.workedFrom = lo || undefined; r.workedTo = hi || undefined; break;
      default:
        if (isWords) {
          const k = group as WordRule;
          if (k === "referredBy" && how !== "words") { delete r.referredBy; r.hasReferrer = how === "any"; }
          else { r[k] = one.trim() || undefined; if (k === "referredBy") delete r.hasReferrer; }
        }
    }
    onApply(r);
  };
  const title = a.fields[group];
  return (
    <form className="cc-card cc-ask__edit" onSubmit={apply} aria-label={title}>
      <p className="cc-card__title">{title}</p>
      <div className="cc-ask__fields">
        {group === "rate" || group === "amount" || group === "closed" || group === "worked" ? (
          <>
            <label className="mlo-field"><span>{a.min}</span><input className="mlo-input" type={group === "closed" || group === "worked" ? "date" : "number"} step={group === "rate" ? "0.001" : group === "amount" ? "1000" : undefined} min={group === "closed" || group === "worked" ? undefined : "0"} inputMode={group === "closed" || group === "worked" ? undefined : "decimal"} value={lo} onChange={(e) => setLo(e.target.value)} /></label>
            <label className="mlo-field"><span>{a.max}</span><input className="mlo-input" type={group === "closed" || group === "worked" ? "date" : "number"} step={group === "rate" ? "0.001" : group === "amount" ? "1000" : undefined} min={group === "closed" || group === "worked" ? undefined : "0"} inputMode={group === "closed" || group === "worked" ? undefined : "decimal"} value={hi} onChange={(e) => setHi(e.target.value)} /></label>
          </>
        ) : group === "program" ? (
          <fieldset className="cc-ask__set">
            <legend className="sr-only">{title}</legend>
            {LOAN_PROGRAMS.map((p) => (
              <label key={p} className="mlo-check">
                <input type="checkbox" checked={progs.includes(p)} onChange={(e) => setProgs((cur) => (e.target.checked ? [...cur, p] : cur.filter((x) => x !== p)))} />
                <span>{lc.loan.programs[p]}</span>
              </label>
            ))}
          </fieldset>
        ) : isWords ? (
          <>
            {group === "referredBy" ? (
              <label className="mlo-field">
                <span>{title}</span>
                <select className="mlo-select" value={how} onChange={(e) => setHow(e.target.value as typeof how)}>
                  {(["words", "any", "none"] as const).map((h) => <option key={h} value={h}>{a.refHow[h]}</option>)}
                </select>
              </label>
            ) : null}
            {how === "words" ? <label className="mlo-field"><span>{group === "referredBy" ? a.refHow.words : title}</span><input className="mlo-input" value={one} onChange={(e) => setOne(e.target.value)} maxLength={80} autoComplete="off" /></label> : null}
            <p className="mlo-note cc-ask__wordsnote">{a.wordsNote}</p>
          </>
        ) : group === "lender" || group === "tag" || group === "city" ? (
          <label className="mlo-field"><span>{title}</span><input className="mlo-input" value={one} onChange={(e) => setOne(e.target.value)} maxLength={60} autoComplete="off" /></label>
        ) : (
          <label className="mlo-field">
            <span>{group === "arm" ? a.withinDays : title}</span>
            <select className="mlo-select" value={one} onChange={(e) => setOne(e.target.value)}>
              {group === "rateType" ? RATE_TYPES.map((t) => <option key={t} value={t}>{lc.loan.rateTypes[t]}</option>) : null}
              {group === "arm" ? ARM_DAYS.map((d) => <option key={d} value={String(d)}>{lc.chip.loan.armChange(d)}</option>) : null}
              {group === "purpose" ? LOAN_PURPOSES.map((p) => <option key={p} value={p}>{lc.loan.purposes[p]}</option>) : null}
              {group === "hasClosed" ? <><option value="1">{lc.chip.loan.hasClosed}</option><option value="0">{lc.chip.loan.noClosed}</option></> : null}
              {group === "relationship" ? Object.entries(RELATIONSHIP_LABELS).filter(([k]) => k !== "agent").map(([k, l]) => <option key={k} value={k}>{l}</option>) : null}
              {group === "state" ? US_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>) : null}
              {group === "source" ? SOURCE_PICKS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>) : null}
            </select>
          </label>
        )}
      </div>
      <div className="mlo-actions">
        <button type="submit" className="mlo-btn">{applyLabel}</button>
        <button type="button" className="mlo-btn mlo-btn--ghost" onClick={onCancel}>{a.cancel}</button>
      </div>
    </form>
  );
}
