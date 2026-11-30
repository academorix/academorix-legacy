/*
 * The Ops assistant's confirm cards (ACA-1048), the pure part. The assistant only SUGGESTS: each
 * suggestion is a card the operator reviews, edits (the reason, the days, the note) and confirms.
 * This file turns a confirmed card into the input of the action's own hook — the same hooks and
 * endpoints as the academy page, so the server checks the roster capability, the reason, a fresh
 * second factor (step-up) and audits it. It decides nothing: the server answers.
 */

import { REASON_MAX, REASON_MIN, reasonOk } from "./go-live.function.ts";

export type AssistKind = "note" | "trial" | "plan" | "suspend" | "reinstate" | "live";

/** The suggestion as the server sent it (a structural copy of `OperatorAssistSuggestion`). */
export interface AssistCard {
  kind: AssistKind;
  academyId: string;
  days: number | null;
  plan: string | null;
  note: string | null;
  reason: string;
}

/** What the operator may change on a card before confirming. */
export interface CardEdits {
  reason: string;
  days: string;
  note: string;
}

/** The roster capability each card needs (the same as its endpoint's; presentation only). */
export const CARD_CAPABILITY: Readonly<Record<AssistKind, string>> = {
  note: "support",
  trial: "billing",
  plan: "billing",
  suspend: "support",
  reinstate: "support",
  live: "support",
};

export const NOTE_MAX = 2_000;
export const DAYS_MIN = 1;
export const DAYS_MAX = 90;

/** The card's starting edits: the AI's drafts, which the operator reviews. */
export function initialEdits(c: AssistCard): CardEdits {
  return { reason: c.reason, days: c.days !== null ? String(c.days) : "", note: c.note ?? "" };
}

/** A note card needs no reason (the note endpoint takes none); every other card does. */
export const needsReason = (kind: AssistKind) => kind !== "note";

const daysOf = (v: string): number | null => {
  const n = Number(v.trim());
  return v.trim() && Number.isInteger(n) && n >= DAYS_MIN && n <= DAYS_MAX ? n : null;
};

/** What is wrong with the edits now (empty = the card can be confirmed). */
export function cardProblems(c: AssistCard, e: CardEdits): ("reason" | "days" | "note")[] {
  const out: ("reason" | "days" | "note")[] = [];
  if (needsReason(c.kind) && !reasonOk(e.reason)) out.push("reason");
  if (c.kind === "trial" && daysOf(e.days) === null) out.push("days");
  if (c.kind === "note") {
    const n = e.note.trim().length;
    if (n === 0 || n > NOTE_MAX) out.push("note");
  }
  return out;
}

/** The call a confirmed card makes: which hook, with what input. */
export type CardCall =
  | { hook: "tenant"; input: { kind: "note"; id: string; body: string } }
  | { hook: "tenant"; input: { kind: "trial"; id: string; reason: string; days: number } }
  | { hook: "tenant"; input: { kind: "plan"; id: string; reason: string; plan: string } }
  | { hook: "suspend"; input: { id: string; suspend: boolean; reason: string } }
  | { hook: "live"; input: { id: string; reason: string } };

/** The confirmed card as a hook call, or null while the edits are not valid. */
export function callFor(c: AssistCard, e: CardEdits): CardCall | null {
  if (cardProblems(c, e).length) return null;
  const id = c.academyId;
  const reason = e.reason.trim();
  switch (c.kind) {
    case "note":
      return { hook: "tenant", input: { kind: "note", id, body: e.note.trim() } };
    case "trial":
      return { hook: "tenant", input: { kind: "trial", id, reason, days: daysOf(e.days)! } };
    case "plan":
      return c.plan ? { hook: "tenant", input: { kind: "plan", id, reason, plan: c.plan } } : null;
    case "suspend":
    case "reinstate":
      return { hook: "suspend", input: { id, suspend: c.kind === "suspend", reason } };
    case "live":
      return { hook: "live", input: { id, reason } };
  }
}

/** The cards this operator is shown: the server already filtered; this hides one it no longer may. */
export function visibleCards<T extends AssistCard>(
  cards: readonly T[],
  caps: readonly string[],
): T[] {
  return cards.filter((c) => caps.includes(CARD_CAPABILITY[c.kind]));
}

/** Whether a card is a change that takes something away (shown in the danger tone). */
export const isDanger = (kind: AssistKind) => kind === "suspend";

export { REASON_MAX, REASON_MIN };
