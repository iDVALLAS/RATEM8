import type { Metadata } from "next";
import { PORTAL as P, PP_LETTER } from "@/lib/content/partner-portal";
import { GENERAL, MAX_MESSAGE, markRead, threadsFor } from "@/lib/partners/messages";
import { lettersForAgent } from "@/lib/partners/letters";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { requirePortal } from "../session";
import { postMessageAction } from "../actions";
import "../deal.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.messages.title };

const M = P.messages;
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });

/**
 * /partner/messages — D108: General plus one thread per shared deal, with the loan officer. `?d=` opens one
 * (General, or a deal that's shared right now); opening it marks the loan officer's messages read.
 */
export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ d?: string; ok?: string; err?: string }> }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const { d, ok, err } = await searchParams;
  const [t, letters] = await Promise.all([threadsFor(ws.partner, "agent"), lettersForAgent(ws.partner)]);
  // D110: a letter's PDF opens from the message that sent it (only while the deal is shared).
  const pdf = new Set(letters.filter((x) => x.download).map((x) => x.id));
  const open = d === GENERAL ? t.general : t.deals.find((x) => x.deal.loanId === d) ?? null;
  const openId = open ? ("deal" in open ? open.deal.loanId : GENERAL) : null;
  if (open && openId && open.unread) await markRead(ws.partner, "agent", openId);
  const name = (loanId: string) => (loanId === GENERAL ? M.general : t.deals.find((x) => x.deal.loanId === loanId)?.deal.name ?? "");
  const rows = [{ id: GENERAL, label: M.general, sub: M.generalNote, unread: t.general.unread, last: t.general.last }, ...t.deals.map((x) => ({ id: x.deal.loanId, label: x.deal.name, sub: x.deal.next ?? "", unread: x.unread, last: x.last }))];
  return (
    <PortalShell ws={v} active="messages">
      <h1>{M.title}</h1>
      <p className="pp-lede">{M.lede(ws.loFirst)}</p>
      <div className="pp-grid pp-msgs-grid">
        <nav aria-label={M.title} className="pp-card">
          <ul className="pp-threads">
            {rows.map((r) => (
              <li key={r.id}>
                <a href={`/partner/messages?d=${encodeURIComponent(r.id)}#thread`} aria-current={openId === r.id ? "true" : undefined}>
                  <span className="pp-threads__name">
                    {r.label}
                    <span className="pp-threads__last">{r.last ? `${r.last.from === "agent" ? M.you : ws.loFirst}: ${when(r.last.at)}` : r.sub}</span>
                  </span>
                  {r.unread ? <span className="pp-count" aria-label={P.deals.unread(r.unread)}>{r.unread}</span> : null}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {openId ? (
          <section className="pp-card" id="thread" aria-labelledby="pp-thread-h">
            <h2 id="pp-thread-h">{name(openId)}</h2>
            {ok ? <div className="mlo-flash mlo-flash--ok" role="status">{M.sent}</div> : null}
            {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
            {open!.messages.length ? (
              <ol className="pp-msgs">
                {open!.messages.map((m) => (
                  <li key={m.id} className={`pp-msg${m.from === "agent" ? " pp-msg--mine" : ""}`}>
                    <span className="pp-msg__who">{m.from === "agent" ? M.you : ws.loFirst} · {when(m.at)}</span>
                    <p className="pp-msg__body">{m.body}</p>
                    {m.letterId && m.from === "lo" && pdf.has(m.letterId) ? <a className="pp-msg__file" href={`/api/partner/letter/${encodeURIComponent(m.letterId)}`}>{PP_LETTER.messageLink}</a> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="pp-note">{M.empty}</p>
            )}
            <form action={postMessageAction.bind(null, openId)} className="pp-compose">
              <label className="mlo-field"><span>{M.box}</span><textarea name="body" required maxLength={MAX_MESSAGE} rows={3} className="mlo-textarea" /></label>
              <div className="mlo-actions"><button type="submit" className="mlo-btn">{M.send}</button></div>
            </form>
          </section>
        ) : d ? (
          <section className="pp-card" id="thread"><p className="pp-note">{M.errors.deal}</p></section>
        ) : null}
      </div>
      {openId ? <div className="mlo-actions pp-after"><a className="mlo-btn mlo-btn--ghost" href="/partner/messages">{M.back}</a></div> : null}
    </PortalShell>
  );
}
