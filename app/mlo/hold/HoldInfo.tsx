import InfoTip from "../InfoTip";
import { HOLD_TIPS, type HoldTipKey } from "@/lib/content/hold";

/** D104 (owner: "page info 'i' quick tutorial for functions unless it's obvious"): a quick tutorial beside a page's main actions. */
export default function HoldInfo({ k, size }: { k: HoldTipKey; size?: "sm" }) {
  const t = HOLD_TIPS[k];
  return (
    <InfoTip label={t.label} title={t.title} size={size}>
      {t.lines.map((l) => <p key={l}>{l}</p>)}
    </InfoTip>
  );
}
