/**
 * app/mlo/hold/types.ts — what a tap-and-hold preview shows (D104). Types only, shared by the server (which builds
 * them, gate answers included) and the client sheet (which draws them). Nothing here is a send path: every preview's
 * hold calls a server action that calls the existing send/approve functions.
 */
import type { HoldResult } from "@/lib/hold/pending";

export type { HoldResult };

export type PurposeKey = "service" | "marketing";
export type Fix = { href: string; label: string };

/** The contact rules' answer for one channel and purpose, worked out on the server. */
export type PermLine = { allowed: boolean; reason: string | null; fix?: Fix | null };

export type ChannelSpec = {
  id: "text" | "email";
  /** The gate's answer per purpose (only the purposes that can be picked). */
  perm: Partial<Record<PurposeKey, PermLine>>;
  /** Not set up (texting isn't connected, email isn't connected): blocks with this reason and fix. */
  off?: { reason: string; fix: Fix | null } | null;
  subject?: string;
  body: string;
  max: number;
  /** The line under the box: what the send adds (sign-off and STOP; signature and footer). */
  foot: string;
  /** A text's sign-off, counted in the segments for an offer or check-in. */
  signOff?: string;
};

export type SendModel = {
  /** One send per key at a time (the draft's id, or "compose:<contact>"). */
  key: string;
  title: string;
  sub?: string;
  /** Their first name, for "Sent to Maya". */
  first: string;
  why?: string | null;
  by?: "m8" | "template" | "automation" | "you" | null;
  purpose: PurposeKey;
  /** A draft's purpose is fixed; a composer's can be changed. */
  purposeFixed?: boolean;
  channels: ChannelSpec[];
  start?: "text" | "email";
  holdLabel?: string;
  /** The words can't be changed here (an assistant's planned message: change its playbook instead). */
  readOnly?: boolean;
  /** An email address the preview shows (and, for LOA letters, lets you change). */
  to?: { value: string; editable: boolean; label: string } | null;
  /** Block "[blanks]" still in the words (LOA letters). */
  blanks?: boolean;
  /** A whole-preview block (not about one channel). */
  blocked?: { reason: string; fix: Fix | null } | null;
  /** Hidden form fields (ids the actions need). */
  hidden?: Record<string, string>;
  /** D97 quick picks for "Write it with M8" (none: no M8 here). */
  topics?: { id: string; label: string }[];
  /** D122: the photo shown inside the email (its own hidden fields ride in `hidden`). */
  photo?: { src: string; alt: string; w: number; h: number } | null;
};

/** A Home or list button's draft, fetched when it's tapped. */
export type LoadedDraft = { ok: true; model: SendModel; proposalId: string | null; contactId: string } | { ok: false; message: string; href: string | null; label: string | null };
