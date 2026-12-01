/*
 * Stacking governance on the academy page (ACA-2492; the rule is ACA-769's, in `@academorix/domain`
 * add-on-stacking.ts). The server decides everything: the academy's add-ons against every higher
 * plan that includes them, in its own quote and currency, what the academy itself sees (`shown`)
 * and the Ops exception in force. This only orders the rows, picks the words for the server's
 * answer and keeps an operator from sending an exception form the server will refuse. It never
 * computes a price, and never decides what the academy sees.
 *
 * Pure: no value imports, so it can be tested without the workspace.
 */

import { reasonOk } from "./go-live.function.ts";
import { DEFAULT_REASON_RULE, type ReasonRule } from "./reason-rule.function.ts";

/** One higher plan as the operator wire sends it (`OperatorStackingOffer` in `@academorix/api`). */
export interface StackingOfferInput {
  plan: string;
  addOns: readonly string[];
  stackedMonthlyMinor: number;
  gapMonthlyMinor: number;
  planMonthlyMinor: number;
  passesGap: boolean;
  currency: string;
}

/** The operator wire's stacking answer (`OperatorStacking` in `@academorix/api`), as this reads it. */
export interface StackingInput {
  plan: string | null;
  /** What the academy itself sees now (self-serve plans only, none under an exception), or null. */
  shown: StackingOfferInput | null;
  /** Every higher plan that includes some of the add-ons, Enterprise included (Ops' view). */
  offers: readonly StackingOfferInput[];
  exception: { reason: string; endsAt: string; setAt: string; setByName: string | null } | null;
}

/**
 * Why the academy sees no comparison although a higher plan includes its add-ons. `exception`: an
 * Ops exception runs. `selfServe`: only a plan the academy can't choose itself (Enterprise)
 * includes them.
 */
export type HiddenReason = "exception" | "selfServe";

/**
 * What the section says first. `unavailable`: the server could not read it. `none`: no higher plan
 * includes a paid add-on the academy runs. `compare`: the academy sees `shown`. `hidden`: the
 * academy sees no comparison (`why`), Ops still sees every plan. Only the server's `shown` is ever
 * named as what the academy sees; an Ops-only plan never stands in for it.
 */
export type StackingState =
  | { kind: "unavailable" }
  | { kind: "none" }
  | { kind: "compare"; shown: StackingOfferInput; offers: readonly StackingOfferInput[] }
  | { kind: "hidden"; why: HiddenReason; offers: readonly StackingOfferInput[] };

export function stackingState(s: StackingInput | null): StackingState {
  if (!s) return { kind: "unavailable" };
  if (s.shown)
    return { kind: "compare", shown: s.shown, offers: s.offers.length > 0 ? s.offers : [s.shown] };
  if (s.offers.length === 0) return { kind: "none" };
  return { kind: "hidden", why: s.exception ? "exception" : "selfServe", offers: s.offers };
}

export type HiddenKey =
  | "ops.detail.stacking.hidden.exception"
  | "ops.detail.stacking.hidden.selfServe";

/** The words for "the academy sees no comparison", by reason. */
export function hiddenKey(why: HiddenReason): HiddenKey {
  return why === "exception"
    ? "ops.detail.stacking.hidden.exception"
    : "ops.detail.stacking.hidden.selfServe";
}

export type VerdictKey =
  | "ops.detail.stacking.verdict.upgrade"
  | "ops.detail.stacking.verdict.addOns";

/** The verdict word of one comparison row: upgrading is the better deal, or the add-ons still are. */
export function verdictKey(o: Pick<StackingOfferInput, "passesGap">): VerdictKey {
  return o.passesGap ? "ops.detail.stacking.verdict.upgrade" : "ops.detail.stacking.verdict.addOns";
}

/** Whole days until `endsAt` from `now`, at least 0 (a part day counts as a day). */
export function daysLeft(endsAt: string, now: Date): number {
  const ms = Date.parse(endsAt) - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.ceil(ms / 86_400_000);
}

/** Set a new exception (a new end, replacing any earlier one) or clear the one in force. */
export type ExceptionMode = "set" | "clear";

export interface ExceptionForm {
  mode: ExceptionMode;
  /** The days field as typed. */
  days: string;
  reason: string;
}

/** The days field as a whole number of 1 to `maxDays`, or null when it is not one. */
export function exceptionDays(days: string, maxDays: number): number | null {
  const t = days.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= maxDays ? n : null;
}

/**
 * Why the exception form can't be sent yet, or null. `days`: setting needs 1 to `maxDays` days
 * (`STACKING_EXCEPTION_MAX_DAYS`). `reason`: outside the platform's reason rule. The server checks
 * both again.
 */
export function exceptionFormProblem(
  f: ExceptionForm,
  maxDays: number,
  rule: ReasonRule = DEFAULT_REASON_RULE,
): "days" | "reason" | null {
  if (f.mode === "set" && exceptionDays(f.days, maxDays) === null) return "days";
  if (!reasonOk(f.reason, rule)) return "reason";
  return null;
}

/** The request the form sends: `days` for a set, null for a clear. */
export function exceptionRequestDays(f: ExceptionForm, maxDays: number): number | null {
  return f.mode === "clear" ? null : exceptionDays(f.days, maxDays);
}

/** The server's answer to the exception write (`setAcademyStackingException`), as this reads it. */
export interface ExceptionResult {
  exception: { endsAt: string } | null;
  changed: boolean;
}

/** Narrow the mutation's untyped answer to an exception result, or null. */
export function exceptionResultOf(r: unknown): ExceptionResult | null {
  if (typeof r !== "object" || r === null) return null;
  const changed = "changed" in r ? r.changed : undefined;
  const exception = "exception" in r ? r.exception : undefined;
  if (typeof changed !== "boolean") return null;
  if (exception === null) return { exception: null, changed };
  if (typeof exception !== "object") return null;
  const endsAt = "endsAt" in exception ? exception.endsAt : undefined;
  return typeof endsAt === "string" ? { exception: { endsAt }, changed } : null;
}

export type ExceptionNoticeKey =
  | "ops.detail.stacking.notice.set"
  | "ops.detail.stacking.notice.cleared"
  | "ops.detail.stacking.notice.noneToClear";

/** The line that reports what this call did (the page refetches either way). */
export function exceptionNoticeKey(r: ExceptionResult): ExceptionNoticeKey {
  if (r.exception) return "ops.detail.stacking.notice.set";
  return r.changed
    ? "ops.detail.stacking.notice.cleared"
    : "ops.detail.stacking.notice.noneToClear";
}
