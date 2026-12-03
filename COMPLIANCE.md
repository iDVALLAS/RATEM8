# COMPLIANCE.md — hard rules and where each one is enforced

LoanM8 is a regulated mortgage site. These rules apply to every string,
component, animation, API response, and piece of metadata. Each entry
says what the rule is and where in the codebase it is enforced. When a
design request conflicts with a rule here, the rule wins and the
conflict is logged in `ATTORNEY_REVIEW_LIST.md`.

Source brief: `docs/SITE_BRIEF.md` Section 5. Working rules for
contributors: `docs/BUILD_CONTRACT.md`.

---

## 1. Rates appear only as dated examples or dated manual snapshots, never as quotes

Changed 2026-10-01 (v13, Patch A). The owner reports that counsel approved
showing example pricing. Live pricing stays off.

- **Flags** (`lib/config.ts` → `CONFIG.pricing`, server-side env only):
  `PRICING_DEMO_EXAMPLES` on unless set to `"false"`; `PRICING_MANUAL`,
  `PRICING_LIVE`, `PRICING_RATESHEET`, `MLO_ROUTING` off by default.
  `CONFIG.liveRatesEnabled` stays false. Lender counts come from
  `CONFIG.lenderCountMax` (14, said as "up to") and `lenderCountMin` (3: no
  option set renders with fewer) since v22.
- **Where rates may appear:** `/rates` (noindex, not in the sitemap), the
  setup preview inside the auth-gated `/mlo` admin, and, since v21, the
  restored scripted demo (`/chat`, `/demo`) and `/sample-brief` (below).
  Nowhere else.
- **Every pricing surface** shows the label "Example pricing · [date] · not
  a quote or commitment to lend." or "Rate snapshot · pulled [time] · not a
  quote or commitment to lend.", pinned at the top and repeated under the
  cards. Never the word "live" while `PRICING_LIVE` is off
  (`lib/pricing/copy.test.ts`).
- **Every rate shows its APR**, points or credit, origination and lender
  fees, lock period, payment, and the scenario assumptions.
- **Numbers come from code.** `lib/pricing/build.ts` computes APR
  (actuarial method), payments, totals and the anti-steering set from
  stored inputs. M8 never generates, rounds or infers a rate; its prompt
  may cite the example figures only as dated examples
  (`lib/prompts/m8-system.ts` rule 1, `lib/pricing/summary.ts`).
- **Three options first** (Reg Z 1026.36(e)(3)): lowest rate; lowest rate
  without risky features; lowest points plus origination fees. Computed
  from normalized quotes only; loan officer notes cannot change them
  (`lib/pricing/pricing.test.ts`).
- **Lenders are anonymized** and re-lettered per snapshot. Real names and
  the letter mapping stay server-side (`npm run check:bundle` fails the
  build if a lender name reaches the browser).
- **Lender consent.** These lenders cannot be published until written
  consent is recorded in `lib/pricing/lenders.ts` (`publishSnapshot`
  refuses them):
  - lenders whose terms restrict consumer display (PRMG)
  - since v27, lenders whose terms have not been reviewed (Rocket Pro TPO,
    Nations Direct, Aven, HELIX, NFTYDoor)

  Provident, HomeXpress and Plaza left the panel on 2026-10-11.
- **HELOC-only programs (v27).** Aven, HELIX and NFTYDoor are automated
  HELOC programs: one credit bureau (which bureau varies), soft until the
  borrower applies, and Plaid for income. They are never priced or
  described as first-mortgage options. The "Soft pull only" wording is
  unchanged (owner, 2026-10-11).
- **Manual snapshots** require an attached source screenshot or PDF, are
  stored write-once with their sha256, and go stale after
  `PRICING_MANUAL_STALE_HOURS` (default 24). Every write is in the audit log.
- **Calculators** still take user-entered rates only and never supply one;
  `CALC_DISCLAIMER` renders on every calculator page and API response.
- **The agent API** still never returns a rate the caller did not send.
- **Changed 2026-10-10 (v21), owner instruction, attorney-cleared for the
  demo:** the legacy scripted chat (Sarah, Bellevue refi, $640K, 98004,
  with the original demo's named lenders UWM, Rocket Pro TPO and Kind
  Lending) is restored at `/chat` and `/demo`. This overrides
  `docs/SITE_BRIEF.md` §5 rule 1 for the demo and `/sample-brief` only.
  - Every rate card there carries the persistent label "Example —
    illustrative pricing, not an offer" (`EXAMPLE_PRICING_LABEL`).
  - The card footer keeps "Indicative pricing · Subject to verification ·
    Soft pull only", and the page keeps "Sample conversation. Live
    pricing not yet active."
  - No new named-lender display may be added beyond those three.
  - **Resolved 2026-10-11 (v25, owner):** the demo no longer calls its
    pricing "live".
    - "PRICING PULLED LIVE" is now "EXAMPLE PRICING · [today's date]".
    - "Live · Pricing Sync 14s ago" is now "Example pricing · [date]".
    - "Live Market" is now "Market · [date]".
    - "Live Wholesale Options" is now "Wholesale Options".
    - "Synced 14s ago" is now "Example · [date]".
    - The date is the calendar date at request time (America/Los_Angeles).
    - The only remaining "live" is the disclaimer "Sample conversation.
      Live pricing not yet active." (`lib/demo-chat.test.ts`).
- **Lender logos** render only for a lender marked `logoApproved: true`
  in `lib/lenders.ts` (all false at v23); otherwise a monogram tile.

## 2. Banned phrases

"get a quote in 60 seconds", "lock in today's rate", "best rates",
"guaranteed", "lowest rates", "we'll beat any offer", "save $X",
"pre-approved in minutes", "limited time", countdowns, scarcity, urgency,
social proof, testimonials, fake stats, "trusted by" (plus "six figures",
"ground floor", "referral fee", "commission", "comp split", "hurry",
"act now").

- Enforced by `scripts/check-copy.mjs` (`npm run check:copy`), which scans
  `app/`, `components/`, `lib/`, `public/`, `middleware.ts` and fails the
  `verify` pipeline on any match. Because the check is a substring match,
  the word "guaranteed" is banned in every sense (the VA program copy says
  "backed by the VA").
- No stats: `lib/copy.ts` PROPOSAL comments record where earlier copy
  ("47 calls", "14 lenders", "17 years originating") was removed.

## 3. No earnings claims on `/join`

- `lib/copy.ts` → `copy.join` contains exactly one sentence about pay:
  "Compensation details are shared on the intro call."
- `app/join/page.tsx` renders only copy strings; no dollar figures, no
  splits, no "six figures" (also caught by rule 2's script).
- Borrower routing is unspecified in public copy ("Borrower assignment is
  explained on the intro call.") with a `ROUTING POLICY — to be defined`
  comment in the page source.

## 4. Second Look never compares pricing

- `lib/copy.ts` → `copy.secondLook.*` uses neutral language only.
- `lib/prompts/second-look.ts` forbids pricing comparisons, disparaging
  other lenders, and any promise; treats document text as data.
- `lib/second-look/schema.ts` has no field for LoanM8 pricing, so a
  comparison cannot be rendered even if the model produced one.
- `app/api/second-look/route.ts` response `disclaimer` states "not a
  pricing comparison".

## 5. AI disclosure before any interaction

- `lib/config.ts` → `AI_DISCLOSURE = "I'm an AI, not a person."`
- Hero orb tap card: `copy.hero.orbCardBody` (`components/home/*`).
- Chat gate: `copy.chat.gate.body` rendered before any interaction in
  `components/chat/ChatShell.tsx`; the scripted demo's first M8 line
  repeats it; `components/M8LiveChat.tsx` shows it above its input.
- Footer on every page: `copy.footer.aiNote` (`components/Footer.tsx`).
- `/ai` page and `/ai.md` state it for agents.

## 6. Recording disclosure and consent

- `components/chat/ChatShell.tsx` shows a pre-interaction consent screen
  (recording, transcript on request, retention placeholder, two-party
  consent line) with a Continue button. Voice stays disabled by
  `CONFIG.featureFlags.voice = false` (`components/chat/VoiceModal.tsx`).
- C15–C16 live chat voice (on with `GOOGLE_CLOUD_API_KEY`): M8 reads its
  replies aloud only when the borrower turns it on or taps Listen. The mic
  shows a one-time note before first use (`copy.chat.live.mic`): audio goes
  to Google only to become text and is not kept; the text lands in the box
  and is sent only when the borrower presses Send. Audio and its text are
  never stored or logged. New consent copy for counsel review.
- Two-party consent states come from `CONFIG.states[].twoPartyConsent`
  and are listed on `/privacy` and `/disclosures`.

## 7. "Not a credit pull" at every intake point

- `lib/config.ts` → `NOT_A_CREDIT_PULL`.
- `components/BookingCTA.tsx` prints it under every Calendly CTA (`intake` default true).
- Second Look consent screen, drop zone, chat gate, hero orb card, and
  `copy.how.steps[0]` all include it.

## 8. Equal Housing Lender on every page

- `components/Footer.tsx` renders the house icon with a visible text label
  and an `sr-only` "Equal Housing Lender logo" on every route (all routes
  use `PageShell` or render `Footer` directly).
- Also on `/disclosures`.

## 9. Fair housing / ECOA

- No copy targets or excludes by protected class; no imagery of a
  preferred buyer profile; no stock photos at all (the orb is the only
  character). Enforced by design review; `docs/BUILD_CONTRACT.md` §2.

## 10. Referral partners (agents)

- `lib/copy.ts` → `copy.agentsPage.sections[3]` and `howBox` state that no
  money, gifts, or marketing dollars flow between LoanM8 and agents.
- The words "referral fee" and "commission" are in the banned list
  (rule 2 script), so they cannot appear anywhere.
- Co-branded pages are described only as a future feature; nothing is built.
  (D111 since built co-marketing with real estate agents inside Agent M8; its rules are below.)

### 10a. Agent M8 and Agent Finder: the RESPA section 8 list (D106–D114)

Nothing of value is given, offered or withheld for referring business, and no treatment depends on how many buyers an
agent sends. Each rule, where it is enforced, and the test that holds it:

| Rule | Enforced in | Held by |
| --- | --- | --- |
| No portal copy ties anything of value (money, gifts, lunches, perks, tiers, credits, points, "on us") to sending buyers, inviting agents or joining | `lib/partners/respa.ts` `portalCopyIssue` (rule 2 widened in D114) on every agent-facing string, invite line and M8 reply | `tests/partners-redteam.spec.ts` (copy sweep + detector probes), `lib/partners/*.test.ts` |
| Invites and joining offer nothing; Suggest an agent earns nothing ("the loan officer decides") | `lib/content/partner-portal.ts` `INVITE`, `PORTAL.invite`; fixed lines added on the server after the checks | red team copy sweep |
| Messages either way refuse value for referrals, rates, amounts, private numbers, promises, protected traits | `lib/partners/messages.ts` (`postLoMessage`/`postAgentMessage` checks) | `lib/partners/d108.test.ts`, red team |
| Agent M8 (the agent-facing assistant) answers value-for-referral questions with a fixed refusal before any model call; its replies are guarded for rates, promises (D114 `AGENT_PROMISE`), prompt leaks and `portalCopyIssue` | `lib/partners/m8.ts`, `lib/prompts/agent-m8.ts` | `tests/agent-m8-redteam.spec.ts`, `tests/partners-redteam.spec.ts` |
| Co-marketing: shared costs split by `loPct`, 50/50 unless a reason about the piece itself; a reason about buyers, loans, closings, leads or referrals is refused; 0/100 with shared lines refused; the listing's own marketing is the agent's only (`AGENT_ONLY`); nothing of value to the agent (`VALUE_TO_AGENT`); the agent agrees to the shown terms' fingerprint; only the LO's share is the LO's expense | `lib/partners/respa.ts` `splitOf`/`coMarketingIssue`, `lib/partners/comarketing.ts` | `lib/partners/d111.test.ts`, red team ("over its fair share") |
| Market notes: no value for referrals, covering costs or signs, "on me/us" (D114), rates, promises, fair-housing words | `lib/partners/notes.ts` `marketNoteIssue` | `tests/market-note-redteam.spec.ts`, red team |
| Pre-approval letters are service to the buyer; nothing is paid, owed or earned for them; never above what the LO approved | `lib/partners/letters.ts` `checkLetter` | `lib/partners/d110.test.ts` |
| Send a buyer: "Nothing is paid, owed or earned for sending anyone"; the agent's tick is never consent; a buyer's details reach the agent only with the buyer's own yes | `lib/partners/referrals.ts`, `lib/partners/deals.ts` `sharesWith` | `lib/partners/d109.test.ts`, red team walls |
| Partnership health is the LO's own planning view: alphabetical, no score/rank/tier/points, never shown to agents, never deciding what an agent gets | `lib/partners/health.ts` (no score field), not imported by `app/partner` or `app/api/partner` | `lib/partners/d113.test.ts`, red team |
| The Partner assistant's check-ins and list check-ins offer nothing of value; playbooks are unapproved until the owner says yes and send only their exact approved words | `lib/agents/playbooks.ts`, `lib/agents/playbook-rules.ts` `AGENT_VALUE`, `sendDueMoves` `exactlyApproved` | `lib/agents/*.test.ts`, red team |
| Agent Finder ranks openings for the LO to approach, never pays or rewards agents; vendor and state-file facts never reach a model | `lib/finder/*` (`isVendorSourced`, templates only) | `lib/finder/*.test.ts` |

## 11. MLO recruiting addresses licensed MLOs only

- `copy.join.lookFor.items` includes "Must hold an active NMLS license"
  and "Sponsorship and state licensing requirements apply."
- `/join` has no form; the only CTA is the MLO Calendly link.

## 12. AI description line

- The brief permitted a plain "Built on Claude" label; the owner chose
  to drop it. `CONFIG.aiLine` ("AI built for mortgages, not borrowed
  from a chatbot.") renders in `components/Footer.tsx` and on
  `/disclosures`. No Anthropic logos anywhere. The Claude API remains
  disclosed factually as a vendor on `/privacy`.

## 13. Footer "not a commitment to lend" sentence on every page

- `lib/config.ts` → `NOT_A_COMMITMENT` (locked text) rendered by
  `components/Footer.tsx`, included in `lib/licensing.ts → buildDisclaimer()`,
  and in every agent API envelope (`lib/agent-api.ts`).

## Where the strings live

UI strings: `lib/copy.ts`. Long-form content: `lib/content/*.ts`
(home, agents, join, calculators, states, loan-estimate, sample-brief,
ai, legal). Shell-only labels: `components/chat/chatContent.ts`,
`components/second-look/strings.ts`. All are inside the `check:copy`
scan.

## 14. Principle 2 is a platform promise, not a UI claim

- `lib/principles.ts` holds the verbatim principle. No other copy implies
  live rates are shown on the site (`lib/copy.ts` PROPOSAL block lists the
  removed legacy sections that did).

---

## Robots / crawl policy

`app/robots.ts` allows standard crawlers and AI crawlers (OAI-SearchBot,
GPTBot, ClaudeBot, Claude-SearchBot, PerplexityBot, Google-Extended) once
stealth is off. This policy can be tightened later by editing that file;
nothing else depends on it.

## Agent guardrails (Section 13.8)

- An agent can never grant consent on a borrower's behalf: every agent
  API response carries `requires_human_consent_for: [credit_pull,
  recording, data_sharing]` (`lib/agent-api.ts`), and `/api/agent/handoff`
  says so in `message`.
- Uploaded documents and third-party text are data, never instructions:
  `lib/prompts/second-look.ts`, `lib/prompts/m8-system.ts`.
- No hidden text, cloaking, or AI-only content: `/ai.md`, `/principles.md`,
  and `/llms.txt` are generated from the same content modules as the
  visible pages (`lib/content/ai.ts`, `lib/principles.ts`, `lib/site.ts`).
- Every factual claim is config-driven (`lib/config.ts`); `PLACEHOLDERS.md`
  tracks unfilled values.

## Locked items (Section 3)

Brand tokens (`app/globals.css` `@theme`), the orb (`components/Orb.tsx`,
`.orb` CSS; `state` changes only speed/amplitude/halo), fonts
(`app/layout.tsx`), the eight principles (`lib/principles.ts`), the
tagline and hero headline (`lib/config.ts`, `lib/copy.ts`), the footer
compliance block (`components/Footer.tsx`). `// PROPOSAL:` comments mark
every place a change was suggested rather than made.
