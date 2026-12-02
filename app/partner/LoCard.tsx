import MloAvatar from "@/components/mlo/MloAvatar";
import { hasBooking, mloById } from "@/lib/config";
import { PORTAL as P } from "@/lib/content/partner-portal";
import type { Workspace } from "@/lib/partners/service";

/** D107: the agent's loan officer: photo, name and NMLS from the registry (never typed), and their booking link. */
export default function LoCard({ ws }: { ws: Workspace }) {
  const m = mloById(ws.lo.mloId);
  const name = m?.name ?? ws.lo.name;
  return (
    <section className="pp-card" aria-labelledby="pp-lo-h">
      <h2 id="pp-lo-h">{P.home.loCard}</h2>
      <div className="pp-lo">
        {m ? <MloAvatar mlo={m} size={48} /> : null}
        <div className="pp-lo__text">
          <span className="pp-lo__name">{name}</span>
          {m ? <span className="pp-note">NMLS #{m.nmls}</span> : null}
          <span className="pp-note">{ws.lo.email}</span>
        </div>
      </div>
      {m && hasBooking(m.calendly) ? (
        <div className="mlo-actions"><a className="mlo-btn mlo-btn--ghost" href={m.calendly} target="_blank" rel="noopener noreferrer">{P.home.book}</a></div>
      ) : null}
    </section>
  );
}
