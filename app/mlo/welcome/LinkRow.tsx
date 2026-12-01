import { MY_LINKS as L } from "@/lib/content/my-links";
import type { LinkField } from "@/lib/registry/links";
import { saveMyLinkAction } from "./actions";

const ANCHOR: Record<LinkField, string> = { calendly: "booking-link", applicationUrl: "application-link", phone: "phone" };

/**
 * D100: one of the loan officer's own links in Your details: what's in use (or "Not set yet"), where it came from,
 * and its fix right there: Edit (or "Add your …") opens the box in the row. Works without JavaScript (a <details>);
 * a link elsewhere to #booking-link, #application-link or #phone opens it (HashOpen).
 */
export default function LinkRow({ field, value, saved, canEdit }: { field: LinkField; value: string; saved: boolean; canEdit: boolean }) {
  const f = L.fields[field];
  const isSet = field === "phone" ? /\d{3}.*\d{4}/.test(value) : /^https:\/\/[^\s\[\]]+$/.test(value.trim());
  const id = ANCHOR[field];
  return (
    <tr id={`${id}-row`} className="cc-linkrow">
      <th scope="row">{f.label}</th>
      <td>
        <div className="cc-linkrow__value">
          {isSet ? (
            field === "phone" ? <span>{value}</span> : <a href={value.trim()} target="_blank" rel="noopener noreferrer" className="cc-linkrow__url">{value.trim()}</a>
          ) : (
            <span className="mlo-pill mlo-pill--off">{L.notSet}</span>
          )}
          {isSet ? <span className="mlo-note">{saved ? L.savedHere : L.fromBuild}</span> : null}
        </div>
        {canEdit ? (
          <details className="cc-inline-edit" data-open-on={id} id={id}>
            <summary className="mlo-btn mlo-btn--ghost" aria-label={isSet ? L.editLabel(f.label) : undefined}>{isSet ? L.edit : L.add(f.label)}</summary>
            <form action={saveMyLinkAction.bind(null, field)} className="cc-inline-edit__form">
              <label className="mlo-field">
                <span>{f.box}</span>
                <input name="value" type={field === "phone" ? "tel" : "url"} inputMode={field === "phone" ? "tel" : "url"} maxLength={field === "phone" ? 30 : 300} defaultValue={isSet ? value.trim() : ""} placeholder={f.placeholder} className="mlo-input" autoComplete={field === "phone" ? "tel" : "url"} />
              </label>
              <p className="mlo-note">{f.hint}{saved && field !== "phone" ? ` ${L.clearNote}` : ""}</p>
              <div className="mlo-actions">
                <button type="submit" className="mlo-btn">{L.save}</button>
              </div>
            </form>
          </details>
        ) : null}
      </td>
    </tr>
  );
}
