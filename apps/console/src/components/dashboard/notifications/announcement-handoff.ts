/*
 * The assistant's hand-off to the announcement composer (ACA-2434). "Use" under an AI message
 * draft puts the draft here, in memory and never in the URL, and opens /communication/announcements/new;
 * the composer starts from it (title, body, the suggested audience and channels), labelled as an
 * AI draft until the person changes it. Nothing is sent until the person goes through the flow
 * and presses Send. Pure (one in-memory slot, like the Coach Studio hand-off). The command center's
 * "Send an announcement: “…”" (K1, ACA-703) hands over typed words the same way, as a plain title
 * that is not an AI draft (`fromAssistant` false, so no AI draft label).
 */

import type { AnnouncementPersona } from "@academorix/domain";

/** How long a hand-off waits for the composer to open. */
export const ANNOUNCEMENT_HANDOFF_KEEP_MS = 60_000;

export interface AnnouncementPrefill {
  title: string;
  body: string;
  personas: AnnouncementPersona[];
  push: boolean;
  email: boolean;
  /** An AI draft (labelled as one until changed); false for words the person typed in ⌘K. */
  fromAssistant: boolean;
}

const PERSONAS: readonly AnnouncementPersona[] = ["guardian", "athlete", "coach", "staff"];

let pending: { prefill: AnnouncementPrefill; at: number } | null = null;

/** Build the composer's prefill from an assistant draft (unknown audiences are left out). */
export function prefillFromDraft(draft: {
  title: string;
  body: string;
  audience: readonly string[];
  channels: readonly string[];
}): AnnouncementPrefill {
  const personas = PERSONAS.filter((p) => draft.audience.includes(p));
  return {
    title: draft.title.trim().slice(0, 120),
    body: draft.body.trim().slice(0, 4000),
    personas: personas.length ? personas : ["guardian"],
    push: draft.channels.includes("push"),
    email: draft.channels.includes("email"),
    fromAssistant: true,
  };
}

/** ⌘K's "Send an announcement: “…”": the typed words as the title; the usual audience and channels. */
export function prefillFromTyped(text: string): AnnouncementPrefill {
  return {
    title: text.trim().split(/\s+/).join(" ").slice(0, 120),
    body: "",
    personas: ["guardian"],
    push: true,
    email: true,
    fromAssistant: false,
  };
}

/** "Use": this draft is for the composer that opens next. */
export function handOffAnnouncementDraft(prefill: AnnouncementPrefill, now = Date.now()): void {
  pending = prefill.title || prefill.body ? { prefill, at: now } : null;
}

/** The draft handed over in the last minute, or null (never consumed here). */
export function peekAnnouncementHandOff(now = Date.now()): AnnouncementPrefill | null {
  return pending && now - pending.at <= ANNOUNCEMENT_HANDOFF_KEEP_MS ? pending.prefill : null;
}

/** Forget the hand-off (the composer took it). */
export function clearAnnouncementHandOff(): void {
  pending = null;
}
