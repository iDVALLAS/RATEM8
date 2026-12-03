"use client";

import { useState } from "react";
import { AGENT_FINDER as F, VENDOR_NAMES } from "@/lib/content/agent-finder";
import { VENDORS, type VendorId } from "@/lib/finder/types";
import { createFinderKeyAction } from "../actions";
import { TechSteps } from "../../NotOnYet";

const D = F.data;

/**
 * D106: makes the loan officer's connection link for RETR, MMI or Modex and shows it once, with that vendor's steps.
 * The header form (for a vendor that can't put the key in the address) is in the owner's technical steps.
 */
export default function FinderKeyMaker({ owner }: { owner: boolean }) {
  const [vendor, setVendor] = useState<VendorId>("retr");
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mlo-grid">
      <fieldset className="fd-pick">
        <legend>{D.pick}</legend>
        <div className="fd-pick__row">
          {VENDORS.map((v) => (
            <label key={v} className="fd-pick__opt">
              <input type="radio" name="finder-vendor" value={v} checked={vendor === v} onChange={() => { setVendor(v); setLink(null); setCopied(false); }} />
              <span>{VENDOR_NAMES[v]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <ol className="fd-steps">
        {D.steps[vendor].map((s) => <li key={s}>{s}</li>)}
      </ol>
      <div className="mlo-actions">
        <button
          type="button"
          className="mlo-btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await createFinderKeyAction(vendor).catch(() => ({ ok: false as const, error: "Couldn't make the link. Try once more." }));
            setBusy(false);
            if (r.ok) {
              setLink(r.link);
              setCopied(false);
            } else setError(r.error);
          }}
        >
          {D.make}
        </button>
      </div>
      {error ? <p className="mlo-flash mlo-flash--err" role="alert">{error}</p> : null}
      {link ? (
        <div className="mlo-flash mlo-flash--ok" role="status">
          <p><strong>{D.once}</strong></p>
          <code className="mlo-code fd-link">{link}</code>
          <div className="mlo-actions">
            <button
              type="button"
              className="mlo-btn mlo-btn--ghost"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? D.copied : D.copy}
            </button>
          </div>
          <TechSteps owner={owner}>
            <p className="mlo-note">The link is a webhook address: the vendor POSTs JSON (one agent, a list, or {"{ agents: [...] }"}, up to 100 a delivery and 2 MB) to it. For a system that takes a header instead, POST to the same address without <code>key=</code> and send the header <code>X-CC-Key</code> with the key from the link.</p>
          </TechSteps>
        </div>
      ) : null}
    </div>
  );
}
