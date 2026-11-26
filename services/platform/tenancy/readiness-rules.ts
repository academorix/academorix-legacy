import type { GateGroup, RequirementKey, RequirementRow } from "@academorix/domain";
import { gateGroupOf } from "@academorix/domain";

/*
 * Go-live readiness (feedback #37 / #49 / #53): the server decides, the console only renders. Pure
 * rules over facts the endpoint gathered, so they are testable without a database. Sample data
 * never ticks a step: callers pass counts with the sample records already subtracted.
 *
 * ACA-2165: three steps are fed by the requirements gate (`goLiveGate` in @academorix/domain, the
 * same function the Requirements page uses): the verification items, the agreements and the
 * safeguarding lead. They are required, so Go live waits for them.
 */

export type StepState = "not_started" | "in_progress" | "done" | "blocked";

export type StepId =
  | "companyInfo"
  | "profile"
  | "plan"
  | "verification"
  | "agreements"
  | "safeguardingLead"
  | "team"
  | "coach"
  | "athletes"
  | "families"
  | "payments"
  | "payouts"
  | "sampleData"
  | "domain";

export interface ReadinessStep {
  id: StepId;
  state: StepState;
  /** Go live needs every required step `done`. */
  required: boolean;
  /** The number the hint shows ("1 invite pending", "3 details needed", "12 sample records"). */
  count: number | null;
  /** English fallback reason when the step isn't done (the console localises by `id` + `state`). */
  reason: string | null;
  /** Where in the console the step is finished. */
  link: string;
}

/** Stripe's account state as the commerce service reports it; null when it couldn't be read. */
export interface PayFacts {
  state: "not_started" | "onboarding" | "restricted" | "active";
  payoutsEnabled: boolean;
  dueCount: number;
}

export interface ReadinessFacts {
  company: { hasEntity: boolean; complete: boolean };
  profile: { logo: boolean; sports: number };
  plan: { status: "trialing" | "active" | "read_only" | null };
  teams: number;
  coach: { pending: number; accepted: number; staffLogins: number | null };
  athletes: number;
  families: { pending: number; accepted: number } | null;
  pay: PayFacts | null;
  sampleRecords: number;
  domainVerified: boolean;
  /**
   * The academy takes card payments (`tenants.flags.onlinePayments`). False (the pilot, owner
   * decision C-2: fees are paid at the desk or by bank transfer) → the payments and payouts steps
   * are not required. Omitted counts as on, so nothing weakens by accident.
   */
  onlinePayments?: boolean;
  /**
   * The requirements the academy owes (ACA-2165): its gating rows, from `requirementRowsOf`. Null
   * when they could not be read: the three requirement steps are then blocked, never assumed done.
   */
  requirements: { rows: readonly RequirementRow[] } | null;
}

/** The three go-live gate groups as readiness steps, in the order the gate names them. */
const REQUIREMENT_STEPS: readonly { id: GateGroup; fallback: string; reason: string }[] = [
  {
    id: "verification",
    fallback: "/settings/requirements",
    reason: "Send your documents for review: Academorix checks them before you go live.",
  },
  {
    id: "agreements",
    fallback: "/settings/requirements",
    reason: "Accept the agreements Academorix needs from you: terms, data processing and privacy.",
  },
  {
    id: "safeguardingLead",
    fallback: "/settings/requirements#safeguarding_lead",
    reason: "Name a safeguarding lead: the person who receives child-safety concerns.",
  },
];

function requirementStep(
  group: GateGroup,
  fallback: string,
  reason: string,
  requirements: ReadinessFacts["requirements"],
): ReadinessStep {
  if (!requirements)
    return step(
      group,
      "blocked",
      true,
      "/settings/requirements",
      "Requirements aren't available to you. Ask an owner.",
    );
  const rows = requirements.rows.filter((r) => r.gates && gateGroupOf(r.key) === group);
  const open = rows.filter((r) => r.status !== "done");
  if (open.length === 0) return step(group, "done", true, fallback, null);
  const first: RequirementKey = open[0]!.key;
  const waiting = open.some((r) => r.status === "in_review");
  const started = open.length < rows.length || open.some((r) => r.status !== "todo");
  return step(
    group,
    started || waiting ? "in_progress" : "not_started",
    true,
    `/settings/requirements#${first}`,
    waiting && open.every((r) => r.status === "in_review")
      ? "Waiting for Academorix to review what you sent."
      : reason,
    open.length,
  );
}

const step = (
  id: StepId,
  state: StepState,
  required: boolean,
  link: string,
  reason: string | null,
  count: number | null = null,
): ReadinessStep => ({
  id,
  state,
  required,
  link,
  count,
  reason: state === "done" ? null : reason,
});

export function computeSteps(f: ReadinessFacts): ReadinessStep[] {
  const payBlocked = !f.pay;
  const payActive = f.pay?.state === "active";
  const payRequired = f.onlinePayments !== false;
  return [
    step(
      "companyInfo",
      f.company.complete ? "done" : f.company.hasEntity ? "in_progress" : "not_started",
      true,
      "/settings/invoicing",
      "Add your legal name, address and a trade licence or VAT number.",
    ),
    step(
      "profile",
      f.profile.logo && f.profile.sports > 0
        ? "done"
        : f.profile.logo || f.profile.sports > 0
          ? "in_progress"
          : "not_started",
      true,
      "/settings/branding",
      "Add your logo and choose your sports.",
    ),
    step(
      "plan",
      // No plan record = provisioned by us, nothing to choose.
      f.plan.status === null || f.plan.status === "active"
        ? "done"
        : f.plan.status === "trialing"
          ? "in_progress"
          : "blocked",
      true,
      "/settings/plan",
      f.plan.status === "read_only"
        ? "The trial has ended. Choose a plan to continue."
        : "You're on the free trial. Choose a plan to go live.",
    ),
    ...REQUIREMENT_STEPS.map((s) => requirementStep(s.id, s.fallback, s.reason, f.requirements)),
    step(
      "team",
      f.teams > 0 ? "done" : "not_started",
      true,
      "/teams",
      "Create your first team.",
      f.teams,
    ),
    step(
      "coach",
      f.coach.accepted > 0 || (f.coach.staffLogins ?? 0) > 1
        ? "done"
        : f.coach.pending > 0
          ? "in_progress"
          : "not_started",
      false,
      // A sent invite is resent / revoked from the staff list; a new one starts in the invite drawer.
      f.coach.pending > 0 && f.coach.accepted === 0 ? "/people/staff" : "/people/staff/invite",
      f.coach.pending > 0
        ? `${f.coach.pending} coach invite${f.coach.pending === 1 ? "" : "s"} waiting to be accepted.`
        : "Invite a coach.",
      f.coach.pending,
    ),
    step(
      "athletes",
      f.athletes > 0 ? "done" : "not_started",
      false,
      "/people/athletes/new",
      "Add your first athlete.",
      f.athletes,
    ),
    step(
      "families",
      !f.families
        ? "not_started"
        : f.families.accepted > 0
          ? "done"
          : f.families.pending > 0
            ? "in_progress"
            : "not_started",
      false,
      "/people/guardians",
      f.families && f.families.pending > 0
        ? `${f.families.pending} family invite${f.families.pending === 1 ? "" : "s"} waiting to be accepted.`
        : "Invite families to join.",
      f.families?.pending ?? 0,
    ),
    step(
      "payments",
      payBlocked
        ? "blocked"
        : payActive
          ? "done"
          : f.pay!.state === "not_started"
            ? "not_started"
            : "in_progress",
      payRequired,
      "/settings/pay",
      payBlocked
        ? "Payment status isn't available to you. Ask an owner or finance manager."
        : f.pay!.state === "not_started"
          ? "Set up Academorix Pay to take card payments."
          : `Stripe still needs ${f.pay!.dueCount} detail${f.pay!.dueCount === 1 ? "" : "s"}.`,
      f.pay?.dueCount ?? null,
    ),
    step(
      "payouts",
      f.pay?.payoutsEnabled
        ? "done"
        : !f.pay || f.pay.state === "not_started"
          ? "blocked"
          : "in_progress",
      payRequired,
      "/settings/pay",
      "Finish Stripe verification, then add the bank account payouts go to.",
    ),
    step(
      "sampleData",
      f.sampleRecords === 0 ? "done" : "in_progress",
      true,
      "/settings/general",
      `Remove the ${f.sampleRecords} sample record${f.sampleRecords === 1 ? "" : "s"} before families see your academy.`,
      f.sampleRecords,
    ),
    step(
      "domain",
      f.domainVerified ? "done" : "not_started",
      false,
      "/settings/branding",
      "Optional: use your own web address.",
    ),
  ];
}

/** Why Go live is disabled (null: it isn't). Names the first missing required step. */
export function goLiveBlocker(steps: ReadinessStep[]): string | null {
  const open = steps.filter((s) => s.required && s.state !== "done");
  if (!open.length) return null;
  return `${open.length} required step${open.length === 1 ? "" : "s"} left. Start with: ${open[0]!.reason ?? open[0]!.id}`;
}
