import type { Iso, IsoDate } from "../ids";

/*
 * Membership state changes — the rules both the desk (Finance › Memberships) and the payer
 * (family app) go through. State only: nothing here charges or refunds (proration belongs to
 * orders). A plan change always takes effect from the next period.
 */

export interface MembershipState {
  status: string;
  currentPeriodEnd: IsoDate;
  nextBillOn: IsoDate | null;
  cancelAtPeriodEnd: boolean;
  pausedAt: Iso | null;
}

export type DeskMembershipChange =
  | { kind: "pause"; reason: string }
  | { kind: "resume" }
  | { kind: "cancel"; atPeriodEnd: boolean; reason: string }
  | { kind: "change_plan"; planId: string };

export type PayerMembershipAction = "pause" | "resume" | "cancel_at_period_end" | "reactivate";

export class MembershipChangeError extends Error {
  constructor(
    message: string,
    readonly code: "failed_precondition" | "invalid_argument",
    readonly field: string | null = null,
  ) {
    super(message);
    this.name = "MembershipChangeError";
  }
}

const live = (s: MembershipState) => s.status !== "cancelled";

/** What the desk may do to this membership now. */
export function membershipCan(s: MembershipState): {
  pause: boolean;
  resume: boolean;
  cancel: boolean;
  changePlan: boolean;
} {
  return {
    pause: ["active", "trialing", "past_due"].includes(s.status),
    resume: s.status === "paused",
    cancel: live(s),
    changePlan: live(s),
  };
}

/** The next renewal, or the period end when it won't renew; null once cancelled. */
export function membershipRenewalOn(s: MembershipState): IsoDate | null {
  if (!live(s)) return null;
  return s.cancelAtPeriodEnd || s.status === "paused" ? s.currentPeriodEnd : s.nextBillOn;
}

export interface MembershipChangeResult {
  state: MembershipState;
  action:
    | "membership.paused"
    | "membership.resumed"
    | "membership.cancelled"
    | "membership.plan_changed";
  reason: string | null;
  /** For `change_plan`: the plan taking over next period (null clears a pending change). */
  pendingPlanId?: string | null;
}

const needReason = (r: string) => {
  if (!r.trim()) throw new MembershipChangeError("Give a reason", "invalid_argument", "reason");
  return r.trim();
};

/**
 * A desk change. `currentPlanId` / `planAllowed` decide `change_plan`: choosing the current plan
 * clears a pending change; a team plan must match one of the athlete's teams (the caller checks
 * and passes the verdict).
 */
export function applyDeskMembershipChange(
  s: MembershipState,
  change: DeskMembershipChange,
  ctx: { today: IsoDate; now: Iso; currentPlanId: string | null; planAllowed: boolean | string },
): MembershipChangeResult {
  const can = membershipCan(s);
  const bad = (why: string) => new MembershipChangeError(why, "failed_precondition");
  switch (change.kind) {
    case "pause": {
      if (!can.pause) throw bad(`A ${s.status.replace("_", " ")} membership can't be paused`);
      const reason = needReason(change.reason);
      return {
        state: { ...s, status: "paused", pausedAt: ctx.now, nextBillOn: null },
        action: "membership.paused",
        reason,
      };
    }
    case "resume":
      if (!can.resume) throw bad("Only a paused membership can be resumed");
      return {
        state: {
          ...s,
          status: "active",
          pausedAt: null,
          nextBillOn: s.currentPeriodEnd >= ctx.today ? s.currentPeriodEnd : ctx.today,
        },
        action: "membership.resumed",
        reason: null,
      };
    case "cancel": {
      if (!can.cancel) throw bad("This membership is already cancelled");
      const reason = needReason(change.reason);
      return {
        state: change.atPeriodEnd
          ? { ...s, cancelAtPeriodEnd: true }
          : { ...s, status: "cancelled", nextBillOn: null, cancelAtPeriodEnd: false },
        action: "membership.cancelled",
        reason: `${change.atPeriodEnd ? "At period end" : "Now"} — ${reason}`,
        ...(change.atPeriodEnd ? {} : { pendingPlanId: null }),
      };
    }
    case "change_plan": {
      if (!can.changePlan) throw bad("A cancelled membership can't change plan");
      if (!change.planId)
        throw new MembershipChangeError("Choose a plan", "invalid_argument", "planId");
      if (change.planId === ctx.currentPlanId)
        return { state: s, action: "membership.plan_changed", reason: null, pendingPlanId: null };
      if (ctx.planAllowed !== true)
        throw new MembershipChangeError(
          typeof ctx.planAllowed === "string" ? ctx.planAllowed : "That plan is for another team",
          "failed_precondition",
          "planId",
        );
      return {
        state: s,
        action: "membership.plan_changed",
        reason: null,
        pendingPlanId: change.planId,
      };
    }
  }
}

/** The payer's own actions from the family app (payer only — the caller checks). */
export function applyPayerMembershipAction(
  s: MembershipState,
  action: PayerMembershipAction,
  now: Iso,
): MembershipState {
  const bad = (why: string) => new MembershipChangeError(why, "failed_precondition");
  switch (action) {
    case "pause":
      if (s.status !== "active") throw bad("Only an active membership can be paused");
      return { ...s, status: "paused", pausedAt: now };
    case "resume":
      if (s.status !== "paused") throw bad("This membership isn't paused");
      return { ...s, status: "active", pausedAt: null };
    case "cancel_at_period_end":
      if (s.cancelAtPeriodEnd || !["active", "paused", "trialing"].includes(s.status))
        throw bad("This membership can't be cancelled");
      return { ...s, cancelAtPeriodEnd: true };
    case "reactivate":
      if (!s.cancelAtPeriodEnd) throw bad("This membership isn't set to cancel");
      return { ...s, cancelAtPeriodEnd: false };
  }
}

/** The plan a pending change points at, as billing sees it on the renewal day. */
export interface RenewalPlan {
  id: string;
  name: string;
  priceMinor: number;
  cadence: "monthly" | "termly" | "annual";
  currency: string;
  /** Archived plans take no new members. */
  active: boolean;
}

/**
 * What the renewal does to a membership whose bill date has come (the billing cron calls it
 * once per period):
 * - `cancel` — "cancel at period end" was chosen: the membership ends, nothing is invoiced;
 * - `renew` — invoice the next period, on `switchTo` when a scheduled plan change is due
 *   (the pending plan is still active and bills in the membership's currency) and on the
 *   current plan otherwise. `dropPending` clears the pending choice either way, and
 *   `skipped` says why a scheduled change could not be applied (the audit carries it).
 */
export type RenewalOutcome =
  | { action: "cancel" }
  | {
      action: "renew";
      switchTo: RenewalPlan | null;
      dropPending: boolean;
      skipped: string | null;
    };

export function renewalOutcome(
  s: { cancelAtPeriodEnd: boolean; pendingPlanId: string | null; currency: string },
  pending: RenewalPlan | null,
): RenewalOutcome {
  if (s.cancelAtPeriodEnd) return { action: "cancel" };
  if (!s.pendingPlanId)
    return { action: "renew", switchTo: null, dropPending: false, skipped: null };
  if (!pending || !pending.active)
    return {
      action: "renew",
      switchTo: null,
      dropPending: true,
      skipped: "The scheduled plan is no longer offered; the membership stays on its current plan",
    };
  if (pending.currency !== s.currency)
    return {
      action: "renew",
      switchTo: null,
      dropPending: true,
      skipped: `The scheduled plan bills in ${pending.currency}, the membership in ${s.currency}; it stays on its current plan`,
    };
  return { action: "renew", switchTo: pending, dropPending: true, skipped: null };
}
