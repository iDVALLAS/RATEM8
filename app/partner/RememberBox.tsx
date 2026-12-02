import { PORTAL as P } from "@/lib/content/partner-portal";

/** D107: "Remember this device for 30 days" on the agent's code and link pages (unticked by default). */
export default function RememberBox() {
  return (
    <div>
      <label className="mlo-check">
        <input type="checkbox" name="remember" value="1" aria-describedby="pp-remember-note" />
        <span>{P.signIn.remember}</span>
      </label>
      <p className="mlo-note" id="pp-remember-note">{P.signIn.rememberNote}</p>
    </div>
  );
}
