/*
 * The Ops assistant's confirm cards (ACA-1048), the pure part. The assistant only SUGGESTS: each
 * suggestion is a card the operator reviews, edits (the reason, the days, the note) and confirms.
 * This file turns a confirmed card into the input of the action's own hook — the same hooks and
 * endpoints as the academy page, so the server checks the roster capability, the reason, a fresh
 * second factor (step-up) and audits it. It decides nothing: the server answers.
 *
 * ACA-2446: every confirmed card is sent with `origin: "assistant"`, so the operator trail and the
 * audit log mark the action "AI suggested" (a mark only; it grants nothing). A follow-up keeps the
 * last question and the reply (`lastTurn`) and sends them with the next question.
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
/** The question and reply bounds the server keeps (ops-assistant-rule.ts). */
export const QUESTION_MAX = 2_000;
export const REPLY_MAX = 1_200;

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

/** Every confirmed card says where it came from: the trail marks it "AI suggested". */
type FromCard = { origin: "assistant" };

/** The call a confirmed card makes: which hook, with what input. */
export type CardCall =
  | { hook: "tenant"; input: { kind: "note"; id: string; body: string } & FromCard }
  | {
      hook: "tenant";
      input: { kind: "trial"; id: string; reason: string; days: number } & FromCard;
    }
  | { hook: "tenant"; input: { kind: "plan"; id: string; reason: string; plan: string } & FromCard }
  | { hook: "suspend"; input: { id: string; suspend: boolean; reason: string } & FromCard }
  | { hook: "live"; input: { id: string; reason: string } & FromCard };

/** The confirmed card as a hook call, or null while the edits are not valid. */
export function callFor(c: AssistCard, e: CardEdits): CardCall | null {
  if (cardProblems(c, e).length) return null;
  const id = c.academyId;
  const reason = e.reason.trim();
  const origin = "assistant" as const;
  switch (c.kind) {
    case "note":
      return { hook: "tenant", input: { kind: "note", id, body: e.note.trim(), origin } };
    case "trial": {
      const days = daysOf(e.days);
      return days === null
        ? null
        : { hook: "tenant", input: { kind: "trial", id, reason, days, origin } };
    }
    case "plan":
      return c.plan
        ? { hook: "tenant", input: { kind: "plan", id, reason, plan: c.plan, origin } }
        : null;
    case "suspend":
    case "reinstate":
      return { hook: "suspend", input: { id, suspend: c.kind === "suspend", reason, origin } };
    case "live":
      return { hook: "live", input: { id, reason, origin } };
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

/** The last question and the assistant's reply, which a follow-up sends back (ACA-2446). */
export interface AssistTurn {
  question: string;
  reply: string;
}

/**
 * The turn a follow-up keeps: the question that was asked and the reply shown, trimmed to the
 * server's bounds; null when either is empty (an answer with no words has nothing to follow up).
 */
export function lastTurn(
  question: string | null,
  reply: string | null | undefined,
): AssistTurn | null {
  const q = (question ?? "").trim();
  const r = (reply ?? "").trim();
  return q && r ? { question: q.slice(0, QUESTION_MAX), reply: r.slice(0, REPLY_MAX) } : null;
}

export { REASON_MAX, REASON_MIN };
