/*
 * The pure rules behind the refund drawer, the refunds queue and the dispute strip (R1-18). No
 * React and no I/O, so `refund-flow-model.test.ts` runs them. The server still decides every
 * amount, approval and deadline; these functions only decide what the screen shows and offers.
 */

export type RefundScope = "full" | "part";

/** The amount a scope sends: all that is still refundable, or the part the person typed. */
export function scopeAmount(
  scope: RefundScope,
  refundableMinor: number | null,
  partMinor: number | null,
): number | null {
  return scope === "full" ? refundableMinor : partMinor;
}

/** "unknown" while the threshold is not known (never guessed); the server uses `amount > threshold`. */
export type ApprovalRoute = "unknown" | "direct" | "second";

export function approvalRoute(
  amountMinor: number | null,
  thresholdMinor: number | null,
): ApprovalRoute {
  if (amountMinor === null || !Number.isFinite(amountMinor) || amountMinor <= 0) return "unknown";
  if (thresholdMinor === null || !Number.isFinite(thresholdMinor)) return "unknown";
  return amountMinor > thresholdMinor ? "second" : "direct";
}

export interface DecisionRow {
  status: "pending_approval" | "processed" | "rejected" | "failed";
  resolution: string | null;
  can: { decide: boolean; blocker: string | null };
}

/** A request, or a failed card refund nobody has settled yet, waits for a decision. */
export const awaitsDecision = (r: Pick<DecisionRow, "status" | "resolution">) =>
  r.status === "pending_approval" || (r.status === "failed" && !r.resolution);

/**
 * What the approve control does for a row. The requester can never approve their own request:
 * the server returns `can.decide = false` with a blocker, and the control stays visible but
 * disabled with that reason (never a hidden button that leaves the person guessing).
 * `reason` is the server's sentence, or null when the server gave none (the screen then uses its
 * own generic words).
 */
export type ApproveControl =
  | { state: "none" }
  | { state: "enabled" }
  | { state: "disabled"; reason: string | null };

export function approveControl(r: DecisionRow, roleCanApprove: boolean): ApproveControl {
  if (!roleCanApprove || !awaitsDecision(r)) return { state: "none" };
  if (r.can.decide) return { state: "enabled" };
  return { state: "disabled", reason: r.can.blocker };
}

// --- dispute deadline strip --------------------------------------------------------------------

export type DeadlineKind = "days" | "hours" | "overdue" | "closed";
export interface DeadlineStrip {
  kind: DeadlineKind;
  /** Whole days (kind "days") or hours (kind "hours"); 0 otherwise. */
  count: number;
  tone: "default" | "warning" | "danger";
  /** How much of the window has passed, 0 to 1 (a full bar when overdue). */
  elapsed: number;
}

/** The deadline in words, from the server's `hoursLeft` and `urgency`; the window gives the bar. */
export function deadlineStrip(
  d: { hoursLeft: number; urgency: "ok" | "soon" | "urgent" | "overdue" | "closed" },
  window: { openedAt: string; dueBy: string },
  nowMs: number,
): DeadlineStrip {
  const start = Date.parse(window.openedAt);
  const end = Date.parse(window.dueBy);
  const span = end - start;
  const raw = span > 0 ? (nowMs - start) / span : 1;
  const elapsed = Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 1));
  if (d.urgency === "closed") return { kind: "closed", count: 0, tone: "default", elapsed };
  // The server's hours were true at fetch time; the clock keeps running, so the words never read
  // more time than is left now (an open screen cannot show stale hours). Overdue is the server's
  // word, or the deadline actually passed: never while time is left (lead, wave 9: no flooring).
  const liveHours = Number.isFinite(end) ? (end - nowMs) / 3_600_000 : d.hoursLeft;
  const hoursLeft = Math.min(d.hoursLeft, liveHours);
  if (d.urgency === "overdue" || hoursLeft <= 0)
    return { kind: "overdue", count: 0, tone: "danger", elapsed: 1 };
  // The tone is the server's urgency, never recomputed here.
  const tone = d.urgency === "urgent" ? "danger" : d.urgency === "soon" ? "warning" : "default";
  // Hours round up (40 minutes left reads "1 hour", not "0" or "overdue"); whole days round down,
  // so the strip never promises a day that is not left.
  return hoursLeft >= 48
    ? { kind: "days", count: Math.floor(hoursLeft / 24), tone, elapsed }
    : { kind: "hours", count: Math.ceil(hoursLeft), tone, elapsed };
}

// --- order switch and confirm ------------------------------------------------------------------

/**
 * A refund may be reviewed only once the chosen order has loaded (what is refundable is known);
 * until then the amount could belong to the order that was picked before.
 */
export const orderLoaded = (orderId: string | null, refundableMinor: number | null): boolean =>
  orderId === null || refundableMinor !== null;

/** The error the flow gets when the person cancels the money dialog (code "cancelled", not a fault). */
export function refundCancelled(message: string): Error & { code: "cancelled" } {
  return Object.assign(new Error(message), { code: "cancelled" as const });
}
