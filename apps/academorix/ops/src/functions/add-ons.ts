/*
 * An academy's add-ons on its Ops page (ACA-2501, the Ops half of the own domain's sell path). The
 * server decides everything: whether an add-on runs, since when, who started it, until when, how the
 * plan has it, and whether Ops may grant or end it (`grantable`, `endable`). This only picks the
 * rows and words for its answer and keeps an operator from sending a form it will refuse. It never
 * decides a permission and never computes a price.
 */

import { DEFAULT_REASON_RULE, reasonOkFor, type ReasonRule } from "./reason-rule.function.ts";

/** The operator wire's add-on (`OperatorAddOn` in `@academorix/api`), as this reads it. */
export interface AddOnRowInput {
  id: string;
  active: boolean;
  since: string | null;
  source: "purchase" | "operator" | "contract" | "trial" | null;
  endedAt: string | null;
  endsAt: string | null;
  onPlan: "included" | "price" | "contract" | "not_sold" | null;
  grantable: boolean;
  endable: boolean;
}

/**
 * The rows worth a line: what runs, what Ops may grant, and what ran before (with its end). The
 * other catalogue add-ons (never run, not grantable) say nothing about this academy.
 */
export function visibleAddOns<T extends AddOnRowInput>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.active || r.grantable || r.endedAt !== null);
}

export type AddOnStatus =
  | { kind: "running"; since: string | null; endsAt: string | null }
  | { kind: "ended"; endedAt: string }
  | { kind: "off" };

export function addOnStatus(row: AddOnRowInput): AddOnStatus {
  if (row.active) return { kind: "running", since: row.since, endsAt: row.endsAt };
  if (row.endedAt) return { kind: "ended", endedAt: row.endedAt };
  return { kind: "off" };
}

export type AddOnStatusKey =
  | "ops.addOns.status.running"
  | "ops.addOns.status.ending"
  | "ops.addOns.status.ended"
  | "ops.addOns.status.off";

/** The chip's word and tone: running (success), ending on a date (warning), ended or off. */
export function statusChip(s: AddOnStatus): {
  key: AddOnStatusKey;
  tone: "success" | "warning" | "default";
} {
  if (s.kind === "running")
    return s.endsAt
      ? { key: "ops.addOns.status.ending", tone: "warning" }
      : { key: "ops.addOns.status.running", tone: "success" };
  if (s.kind === "ended") return { key: "ops.addOns.status.ended", tone: "default" };
  return { key: "ops.addOns.status.off", tone: "default" };
}

export type AddOnSourceKey =
  | "ops.addOns.source.purchase"
  | "ops.addOns.source.operator"
  | "ops.addOns.source.contract"
  | "ops.addOns.source.trial";

export function sourceKey(source: AddOnRowInput["source"]): AddOnSourceKey | null {
  return source ? `ops.addOns.source.${source}` : null;
}

export type OnPlanKey =
  | "ops.addOns.onPlan.included"
  | "ops.addOns.onPlan.price"
  | "ops.addOns.onPlan.contract"
  | "ops.addOns.onPlan.not_sold";

export function onPlanKey(onPlan: AddOnRowInput["onPlan"]): OnPlanKey | null {
  return onPlan ? `ops.addOns.onPlan.${onPlan}` : null;
}

/** The two sources a grant may carry, in the order the dialog offers them. */
export const GRANT_SOURCES = ["operator", "contract"] as const;
export type GrantSource = (typeof GRANT_SOURCES)[number];

/** What stops a grant form being sent: only the reason (the source has a default). */
export function grantFormProblem(
  reason: string,
  rule: ReasonRule = DEFAULT_REASON_RULE,
): "reason" | null {
  return reasonOkFor(rule, reason) ? null : "reason";
}

export type EndChoice = "now" | "date";
export const END_CHOICES: readonly EndChoice[] = ["now", "date"];

const DAY_MS = 86_400_000;
/** The server's bound on an end date (a year and a day ahead). */
export const END_AHEAD_DAYS = 366;

/** `YYYY-MM-DD` of a time in UTC. */
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The first and last day a date end may name: tomorrow and a year ahead (UTC days). */
export function endDateBounds(now: Date): { min: string; max: string } {
  return {
    min: dayOf(now.getTime() + DAY_MS),
    max: dayOf(now.getTime() + END_AHEAD_DAYS * DAY_MS),
  };
}

/**
 * The end the request carries: null = now; a date ends at the start of that day (UTC), so the
 * add-on runs through the day before. Undefined when the date is missing, malformed or outside
 * tomorrow .. a year ahead.
 */
export function endAtOf(choice: EndChoice, date: string, now: Date): string | null | undefined {
  if (choice === "now") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const ms = Date.parse(`${date}T00:00:00.000Z`);
  if (Number.isNaN(ms) || dayOf(ms) !== date) return undefined;
  const { min, max } = endDateBounds(now);
  if (date < min || date > max) return undefined;
  return new Date(ms).toISOString();
}

/** What stops an end form being sent: the date (when ending on one), then the reason. */
export function endFormProblem(
  form: { choice: EndChoice; date: string; reason: string },
  now: Date,
  rule: ReasonRule = DEFAULT_REASON_RULE,
): "date" | "reason" | null {
  if (endAtOf(form.choice, form.date, now) === undefined) return "date";
  return reasonOkFor(rule, form.reason) ? null : "reason";
}

/** The notice after a write, from the server's answer: it changed something, or it did not. */
export type AddOnNoticeKey =
  | "ops.addOns.notice.granted"
  | "ops.addOns.notice.grantUnchanged"
  | "ops.addOns.notice.ended"
  | "ops.addOns.notice.endScheduled"
  | "ops.addOns.notice.endUnchanged";

export function grantNoticeKey(r: { changed: boolean }): AddOnNoticeKey {
  return r.changed ? "ops.addOns.notice.granted" : "ops.addOns.notice.grantUnchanged";
}

export function endNoticeKey(r: {
  ended: boolean;
  addOn: { active: boolean; endsAt: string | null };
}): AddOnNoticeKey {
  if (!r.ended) return "ops.addOns.notice.endUnchanged";
  return r.addOn.active && r.addOn.endsAt
    ? "ops.addOns.notice.endScheduled"
    : "ops.addOns.notice.ended";
}
