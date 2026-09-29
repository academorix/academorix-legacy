/*
 * Academorix plans — what an ACADEMY pays Academorix (platform billing), not what a family pays
 * an academy (`MembershipPlan`, billing.ts). Ids and limits follow the landing's pricing page
 * (owner-approved, 2026-09-29). Only `free` is self-serve today; every other plan is sold
 * through "Book a demo".
 *
 * The limits here are the rules; the backend enforces them where athletes, branches and staff
 * logins are created (tenancy / people / iam) and the fixture adapter mirrors them.
 */

export type AcademyPlanId = "free" | "starter" | "pro" | "business" | "enterprise";

export const ACADEMY_PLAN_IDS: readonly AcademyPlanId[] = [
  "free",
  "starter",
  "pro",
  "business",
  "enterprise",
];

/** The plans a visitor can start without talking to us. */
export const SELF_SERVE_PLANS: readonly AcademyPlanId[] = ["free"];

export interface AcademyPlanLimits {
  /** Athletes included; `null` = unlimited. */
  athletes: number | null;
  /**
   * Whether `athletes` is a hard stop (Free) or an allowance billed per extra athlete above it
   * (Starter, Pro, Business).
   */
  athletesHardCap: boolean;
  /** Branches (venues); `null` = unlimited. */
  branches: number | null;
  /** People who can sign in to the console (the owner counts); `null` = unlimited. */
  staffLogins: number | null;
}

export interface AcademyPlanDefinition {
  id: AcademyPlanId;
  name: string;
  limits: AcademyPlanLimits;
}

export const ACADEMY_PLANS: Readonly<Record<AcademyPlanId, AcademyPlanDefinition>> = {
  free: {
    id: "free",
    name: "Free",
    limits: { athletes: 5, athletesHardCap: true, branches: 1, staffLogins: 1 },
  },
  starter: {
    id: "starter",
    name: "Starter",
    limits: { athletes: 50, athletesHardCap: false, branches: 1, staffLogins: 3 },
  },
  pro: {
    id: "pro",
    name: "Pro",
    limits: { athletes: 200, athletesHardCap: false, branches: 2, staffLogins: 10 },
  },
  business: {
    id: "business",
    name: "Business",
    limits: { athletes: 750, athletesHardCap: false, branches: 5, staffLogins: null },
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    limits: { athletes: null, athletesHardCap: false, branches: null, staffLogins: null },
  },
};

export function isAcademyPlanId(v: unknown): v is AcademyPlanId {
  return typeof v === "string" && (ACADEMY_PLAN_IDS as readonly string[]).includes(v);
}

export function isSelfServePlan(v: unknown): v is AcademyPlanId {
  return isAcademyPlanId(v) && SELF_SERVE_PLANS.includes(v);
}

/** The limits of a plan (an unknown id is treated as Free — the strictest). */
export function academyPlanLimits(plan: string): AcademyPlanLimits {
  return (isAcademyPlanId(plan) ? ACADEMY_PLANS[plan] : ACADEMY_PLANS.free).limits;
}

export type PlanLimitKind = "athletes" | "branches" | "staffLogins";

/**
 * A plan-limit refusal is `failed_precondition` whose details carry one field error with this
 * `field` (and the limit kind as `message`), so every surface can offer an upgrade prompt.
 */
export const PLAN_LIMIT_FIELD = "plan_limit";

const NOUN: Record<PlanLimitKind, [one: string, many: string]> = {
  athletes: ["athlete", "athletes"],
  branches: ["branch", "branches"],
  staffLogins: ["staff login", "staff logins"],
};

/**
 * Whether adding `adding` more of `kind` fits the plan, given `used` today. Returns the
 * user-facing reason when it does not ("… upgrade to add more"), or null when it fits.
 * Soft athlete allowances (paid plans) never block: extra athletes are billed.
 */
export function planLimitFailure(
  plan: string,
  kind: PlanLimitKind,
  used: number,
  adding = 1,
): string | null {
  const def = isAcademyPlanId(plan) ? ACADEMY_PLANS[plan] : ACADEMY_PLANS.free;
  const max = def.limits[kind];
  if (max === null) return null;
  if (kind === "athletes" && !def.limits.athletesHardCap) return null;
  if (used + adding <= max) return null;
  const [one, many] = NOUN[kind];
  return `The ${def.name} plan includes ${max} ${max === 1 ? one : many}. Upgrade to add more.`;
}
