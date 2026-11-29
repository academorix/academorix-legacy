import type {
  Cadence,
  Id,
  IsoDate,
  Membership,
  MembershipPlan,
  MembershipStatus,
  Money,
} from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

/*
 * Memberships (Finance › Memberships) — every athlete's membership with its plan, status,
 * renewal date, payer and balance, and the desk's actions on it: pause, resume, cancel (now or
 * at period end) and change plan (from the next period — never a mid-period re-price here;
 * proration belongs to commerce).
 *
 * These are membership state changes only: nothing is charged or refunded. Workspace roles
 * with `orders.manage` act (owner, admin, branch manager, front desk, finance); coaches never
 * open /finance. Every change is audited.
 */

export interface MembershipRow {
  membership: Membership;
  plan: Pick<MembershipPlan, "id" | "name" | "cadence" | "price" | "teamId">;
  athlete: { id: Id<"athlete">; name: string };
  teamName: string | null;
  branchName: string | null;
  payer: { userId: Id<"user">; name: string; email: string };
  /** The next renewal (`nextBillOn`), or the period end when it won't renew. */
  renewalOn: IsoDate | null;
  /** Still owed on this membership's open invoices; null when nothing is owed. */
  balance: Money | null;
  /** A plan change waiting for the next period. */
  pendingPlan: { id: Id<"plan">; name: string } | null;
  can: {
    pause: boolean;
    resume: boolean;
    cancel: boolean;
    changePlan: boolean;
    /** Spec 058 E.37: freeze dates or pause for an injury (the desk). */
    freeze: boolean;
  };
}

export interface MembershipsBoard {
  rows: readonly MembershipRow[];
  plans: readonly (Pick<MembershipPlan, "id" | "name" | "price" | "teamId"> & {
    cadence: Cadence;
  })[];
  can: { manage: boolean };
}

export type MembershipChange =
  | { kind: "pause"; reason: string }
  | { kind: "resume" }
  | { kind: "cancel"; atPeriodEnd: boolean; reason: string }
  | { kind: "change_plan"; planId: Id<"plan"> };

export interface MembershipsApi {
  /**
   * `POST /commerce/admin/memberships` — start a membership on a plan for an athlete already in
   * the academy, from `startsOn` (may be past). `skipFirstInvoice` is the explicit option for a
   * member paid up elsewhere: no first invoice, the cycle that contains today becomes current,
   * the first bill is the next renewal. Audited with `note`. One live membership per plan.
   */
  startAthleteMembership(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      planId: Id<"plan">;
      startsOn: IsoDate;
      /** Defaults to the athlete's payer. */
      payerUserId?: Id<"user">;
      skipFirstInvoice?: boolean;
      /** Why (audit trail), up to 200 characters. */
      note?: string;
    },
  ): Promise<Membership>;
  /** `GET /billing/memberships` — every membership in the caller's workspace. */
  adminMemberships(query?: { status?: MembershipStatus }): Promise<MembershipsBoard>;
  /** Pause / resume / cancel / change plan (state only — nothing is charged). */
  adminUpdateMembership(
    input: Idempotent & { membershipId: Id<"membership">; change: MembershipChange },
  ): Promise<MembershipRow>;
}
