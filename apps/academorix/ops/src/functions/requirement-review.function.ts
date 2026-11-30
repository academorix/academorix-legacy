import type {
  RequirementDecisionAction,
  RequirementDocumentKind,
  RequirementHistoryEntry,
  RequirementRequester,
  RequirementReviewState,
} from "@academorix/api";

import { DEFAULT_REASON_RULE, reasonOkFor, type ReasonRule } from "./reason-rule.function.ts";

/*
 * The decide panel of the Ops requirement reviews board (ACA-2444, board OpsRequirements), pure:
 * which decisions an item takes, what a decision needs before it is sent, which item comes next,
 * and whether a document link is still alive. The server checks every rule again (reviewer gate,
 * step-up, the operator reason rule, the academy reason, the state); this only keeps a reviewer
 * from sending what it will refuse. Pure, so a node test runs it as it is.
 */

/** The decisions in the order the panel offers them. */
export const DECISION_ORDER: readonly RequirementDecisionAction[] = [
  "approve",
  "request_reupload",
  "reject",
  "escalate",
];

/** The reason the academy reads on a rejection or a request for a new upload (server: 10–500). */
export const ACADEMY_REASON_MIN = 10;
export const ACADEMY_REASON_MAX = 500;

/** The states a reviewer decides from (the queue; escalated is the senior reviewers' queue). */
const AWAITING: ReadonlySet<RequirementReviewState> = new Set(["submitted", "escalated"]);

/** Whether the item waits for a reviewer's decision. */
export const awaitsDecision = (state: string): boolean =>
  AWAITING.has(state as RequirementReviewState);

/** The decisions an item in `state` takes: none once decided; escalating twice changes nothing. */
export function decisionOptions(state: string): RequirementDecisionAction[] {
  if (!awaitsDecision(state)) return [];
  return DECISION_ORDER.filter((a) => !(a === "escalate" && state === "escalated"));
}

/** Rejecting or asking for a new upload tells the academy why. */
export const needsAcademyReason = (action: RequirementDecisionAction | null): boolean =>
  action === "reject" || action === "request_reupload";

/** The academy-facing reason is 10 to 500 characters once trimmed. */
export function academyReasonOk(text: string): boolean {
  const n = text.trim().length;
  return n >= ACADEMY_REASON_MIN && n <= ACADEMY_REASON_MAX;
}

export type RequirementDecisionProblem = "action" | "academyReason" | "reason";

/** The first thing the form still needs, or null when it can be sent. */
export function requirementDecisionProblem(
  form: { action: RequirementDecisionAction | null; academyReason: string; reason: string },
  state: string,
  rule: ReasonRule = DEFAULT_REASON_RULE,
): RequirementDecisionProblem | null {
  if (!form.action || !decisionOptions(state).includes(form.action)) return "action";
  if (needsAcademyReason(form.action) && !academyReasonOk(form.academyReason))
    return "academyReason";
  if (!reasonOkFor(rule, form.reason)) return "reason";
  return null;
}

/** What the decision sends: the academy reason only where the academy reads one. */
export function decisionInput(form: {
  action: RequirementDecisionAction;
  academyReason: string;
  reason: string;
}): { action: RequirementDecisionAction; reason: string; academyReason?: string } {
  return needsAcademyReason(form.action)
    ? { action: form.action, reason: form.reason.trim(), academyReason: form.academyReason.trim() }
    : { action: form.action, reason: form.reason.trim() };
}

/**
 * The item after `current` in the board's order, skipping `current` itself; when `current` is the
 * last one (or no longer listed), the first other item; null when nothing else waits.
 */
export function nextRequirement(order: readonly string[], current: string): string | null {
  const others = order.filter((id) => id !== current);
  if (others.length === 0) return null;
  const at = order.indexOf(current);
  if (at === -1) return others[0]!;
  return order.slice(at + 1).find((id) => id !== current) ?? others[0]!;
}

/** Whether a signed document link has stopped working (an unreadable time counts as expired). */
export function linkExpired(expiresAt: string, now: number): boolean {
  const t = Date.parse(expiresAt);
  return !Number.isFinite(t) || now >= t;
}

/** History oldest first, as the server sends it; a stable copy sorted by time then id. */
export function historyInOrder(
  entries: readonly RequirementHistoryEntry[],
): RequirementHistoryEntry[] {
  return [...entries].sort(
    (a, b) => Date.parse(a.decidedAt) - Date.parse(b.decidedAt) || a.id.localeCompare(b.id),
  );
}

/** The kinds a reviewer can ask an academy for, in the order the picker lists them. */
export const ASK_KINDS: readonly RequirementDocumentKind[] = [
  "trade_licence",
  "proof_of_address",
  "background_check",
  "sms_sender_letter",
];

/** Who usually needs each kind; the server uses the same default when none is sent. */
export const USUAL_REQUESTER: Readonly<Record<RequirementDocumentKind, RequirementRequester>> = {
  trade_licence: "academorix",
  proof_of_address: "stripe",
  background_check: "safety",
  sms_sender_letter: "telecom_regulator",
};
