/**
 * @file step-up-policy.ts
 * @description Purpose: the academy's "Confirm it's you" policy (ACA-3565, board SettingsStepUp on the
 * console-direction canvas): which acts ask for a fresh second factor, which factor counts, and how
 * long a confirmation lasts. Pure: no Encore, no I/O, so the services and the console read one rule.
 * Boundary: the services decide (platform/service-kit/step-up-policy.ts `requireStepUpFor`, then
 * `requireFresh`); the console only presents this catalogue and edits the academy's own rows.
 * Governing contract: services/platform/service-kit/step-up.ts (the fresh-second-factor contract).
 *
 * Two lists:
 *   - Always asked, set by Academorix: they move money, hand over the academy or let software act
 *     for it. Every academy asks for them and none can switch them off. A passkey or an app code
 *     (or a backup code) counts; a code sent by email never does. Giving someone the reach to do
 *     them is one of them too (`privilegedRole`, CTO 3 Dec): an invite, a staff import or a grant
 *     that gives admin, or any role or permission that can do an always-asked act, asks whatever
 *     the academy's "Change someone's role" row says (iam decides which grants those are; making
 *     someone an owner stays `ownershipTransfer`). Other role changes follow that row.
 *   - Also ask for these: the academy's choice, each with its own switch and window (5, 10 or 30
 *     minutes). Refunds ask only above the academy's amount (integer minor units, AGENTS.md rule 3).
 *
 * Each kind of change has its own window (board: "Deleting a team in that time would still ask").
 * A confirmation counts only when the "Confirm it's you" prompt made it (identity records each
 * step-up proof; a sign-in does not count) and is bound to the first kind of change that uses it
 * (`stepUpClaimDecision`): inside its window the same kind goes straight through, any other kind
 * asks again. "Every time" is a proof from the last `STEP_UP_EVERY_TIME_MINUTES` that no change has
 * used yet, spent by this one.
 *
 * Behind the platform flag `security.stepUpPolicy` (HIGH: off in production until the test track's
 * adversarial verify). Off: every act keeps today's guard. An unreadable flag or policy asks
 * (fail closed): a missing confirmation is a retry, a missing check is a hole.
 */

/** The platform flag (packages/academorix/api/src/core/flags.ts). */
export const STEP_UP_POLICY_FLAG = "security.stepUpPolicy";

/** The academy setting that holds the "Also ask for these" rows (identity's definitions). */
export const STEP_UP_POLICY_SETTING_KEY = "security.stepUp.actions";

/** The acts every academy asks for (board: "Always asked · Set by Academorix"). */
export type StepUpAlwaysAction =
  | "payoutBank"
  | "payrollBankFile"
  | "closeAcademy"
  | "ownershipTransfer"
  | "appInstall"
  | "apiAccess"
  | "privilegedRole";

export const STEP_UP_ALWAYS_ACTIONS = [
  "payoutBank",
  "payrollBankFile",
  "closeAcademy",
  "ownershipTransfer",
  "appInstall",
  "apiAccess",
  "privilegedRole",
] as const satisfies readonly StepUpAlwaysAction[];

/** The acts an academy may add (board: "Also ask for these"). */
export type StepUpOptionalAction = "refunds" | "teamDelete" | "messageAllFamilies" | "roleChange";

export const STEP_UP_OPTIONAL_ACTIONS = [
  "refunds",
  "teamDelete",
  "messageAllFamilies",
  "roleChange",
] as const satisfies readonly StepUpOptionalAction[];

export type StepUpAction = StepUpAlwaysAction | StepUpOptionalAction;

export const STEP_UP_ACTIONS = [
  ...STEP_UP_ALWAYS_ACTIONS,
  ...STEP_UP_OPTIONAL_ACTIONS,
] as const satisfies readonly StepUpAction[];

/** `strong`: a passkey, an app code or a backup code. `standard`: the emailed code counts too. */
export type StepUpFactor = "strong" | "standard";

/** The windows an academy may pick for its own rows. */
export type StepUpWindowChoice = 5 | 10 | 30;

export const STEP_UP_WINDOW_CHOICES = [5, 10, 30] as const satisfies readonly StepUpWindowChoice[];

/** "Every time": the confirmation the prompt has just made for this act. */
export const STEP_UP_EVERY_TIME_MINUTES = 2;

/** Asked again after this long, for an always-asked act that is not "every time". */
export const STEP_UP_ALWAYS_WINDOW_MINUTES = 10;

/** The window used while the academy's own rows can't be read (the shortest choice). */
export const STEP_UP_UNREADABLE_WINDOW_MINUTES = 5;

/** The largest refund threshold an academy may set (minor units). */
export const STEP_UP_MAX_REFUND_THRESHOLD_MINOR = 10_000_000_000;

/** One always-asked act: always a strong factor; `everyTime` or again after ten minutes. */
export interface StepUpAlwaysRule {
  readonly factor: "strong";
  readonly everyTime: boolean;
}

export const STEP_UP_ALWAYS: Readonly<Record<StepUpAlwaysAction, StepUpAlwaysRule>> = {
  payoutBank: { factor: "strong", everyTime: true },
  payrollBankFile: { factor: "strong", everyTime: false },
  closeAcademy: { factor: "strong", everyTime: true },
  ownershipTransfer: { factor: "strong", everyTime: true },
  appInstall: { factor: "strong", everyTime: false },
  apiAccess: { factor: "strong", everyTime: false },
  privilegedRole: { factor: "strong", everyTime: false },
};

/** Which factor each optional act takes (board: "Passkey or app code" / "... or email code"). */
export const STEP_UP_OPTIONAL_FACTOR: Readonly<Record<StepUpOptionalAction, StepUpFactor>> = {
  refunds: "strong",
  teamDelete: "standard",
  messageAllFamilies: "standard",
  roleChange: "strong",
};

/** One "Also ask for these" row. */
export interface StepUpRow {
  on: boolean;
  minutes: StepUpWindowChoice;
}

/** The refunds row: asked only above `amountMinor` (integer minor units). */
export interface StepUpRefundRow extends StepUpRow {
  amountMinor: number;
}

/** The value of `security.stepUp.actions`. */
export interface StepUpPolicy {
  refunds: StepUpRefundRow;
  teamDelete: StepUpRow;
  messageAllFamilies: StepUpRow;
  roleChange: StepUpRow;
}

/** Nothing extra is asked until the academy turns a row on (today's behaviour). */
export const DEFAULT_STEP_UP_POLICY: StepUpPolicy = {
  refunds: { on: false, minutes: 10, amountMinor: 100_000 },
  teamDelete: { on: false, minutes: 10 },
  messageAllFamilies: { on: false, minutes: 30 },
  roleChange: { on: false, minutes: 5 },
};

export const isStepUpAlwaysAction = (a: StepUpAction): a is StepUpAlwaysAction =>
  (STEP_UP_ALWAYS_ACTIONS as readonly string[]).includes(a);

/**
 * The acts only a member's own signed-in session may do, whatever `security.stepUpPolicy` says
 * (ACA-3978, CTO ruling 3 Dec): where payouts land (Stripe onboarding and the OAuth link) and the
 * payroll bank file. A baseline, not part of the policy flag: a delegated member (a chat's approved
 * write, an outside app over OAuth, a job acting as the member), an academy API key and a support
 * session (an operator acting for a member, p2) are refused them with the flag off as with it on.
 * The services apply it (`requireStepUpFor`); for a support session it is defence in depth, as the
 * services' impersonation guard already refuses their `financial`-tagged endpoints.
 */
export type StepUpSessionOnlyAction = "payoutBank" | "payrollBankFile";

export const STEP_UP_SESSION_ONLY_ACTIONS = [
  "payoutBank",
  "payrollBankFile",
] as const satisfies readonly StepUpSessionOnlyAction[];

/** Whether only a member's own session may do `a`, whatever the policy flag (ACA-3978). */
export const isStepUpSessionOnlyAction = (a: StepUpAction): a is StepUpSessionOnlyAction =>
  (STEP_UP_SESSION_ONLY_ACTIONS as readonly string[]).includes(a);

/** Whether `v` names an act of the policy (a request field read by identity). */
export const isStepUpAction = (v: unknown): v is StepUpAction =>
  (STEP_UP_ACTIONS as readonly unknown[]).includes(v);

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isWindow = (v: unknown): v is StepUpWindowChoice =>
  (STEP_UP_WINDOW_CHOICES as readonly unknown[]).includes(v);

/** Why `v` is not a valid policy (null = valid): exactly the four rows, each well formed. */
export function stepUpPolicyProblem(v: unknown): string | null {
  if (!isObj(v)) return "must be the four rows";
  const keys = Object.keys(v);
  for (const k of keys)
    if (!(STEP_UP_OPTIONAL_ACTIONS as readonly string[]).includes(k)) return `unknown row ${k}`;
  for (const k of STEP_UP_OPTIONAL_ACTIONS) {
    const row = v[k];
    if (!isObj(row)) return `${k} is missing`;
    const allowed = k === "refunds" ? ["on", "minutes", "amountMinor"] : ["on", "minutes"];
    for (const f of Object.keys(row)) if (!allowed.includes(f)) return `${k}.${f} is not allowed`;
    if (typeof row.on !== "boolean") return `${k}.on must be true or false`;
    if (!isWindow(row.minutes)) return `${k}.minutes must be 5, 10 or 30`;
    if (k === "refunds") {
      const n = row.amountMinor;
      if (
        typeof n !== "number" ||
        !Number.isSafeInteger(n) ||
        n < 0 ||
        n > STEP_UP_MAX_REFUND_THRESHOLD_MINOR
      )
        return "refunds.amountMinor must be a whole amount in minor units";
    }
  }
  return null;
}

/** Whether `v` is a well-formed policy (`stepUpPolicyProblem` finds nothing). */
export const isStepUpPolicy = (v: unknown): v is StepUpPolicy => stepUpPolicyProblem(v) === null;

/** The policy, or null when the value is not one (read as "unreadable": ask). */
export function parseStepUpPolicy(v: unknown): StepUpPolicy | null {
  return isStepUpPolicy(v) ? v : null;
}

/** Whether the policy applies, from the flag's answer (null = the flag couldn't be read: apply). */
export function stepUpPolicyEnforced(answer: { on: boolean; source: string } | null): boolean {
  if (!answer || answer.source !== "store") return true;
  return answer.on === true;
}

/** What an act asks for: the factor and the window in minutes. */
export interface StepUpDemand {
  factor: StepUpFactor;
  windowMinutes: number;
}

export interface StepUpFacts {
  /** The academy's rows; null when they couldn't be read (then every optional act asks). */
  policy: StepUpPolicy | null;
  /** A refund's amount in minor units; null or absent when not known yet (then it asks). */
  amountMinor?: number | null;
}

/** What `action` asks for under the academy's policy, or null when it goes through as today. */
export function stepUpDemand(action: StepUpAction, facts: StepUpFacts): StepUpDemand | null {
  if (isStepUpAlwaysAction(action)) {
    const rule = STEP_UP_ALWAYS[action];
    return {
      factor: rule.factor,
      windowMinutes: rule.everyTime ? STEP_UP_EVERY_TIME_MINUTES : STEP_UP_ALWAYS_WINDOW_MINUTES,
    };
  }
  const factor = STEP_UP_OPTIONAL_FACTOR[action];
  if (!facts.policy) return { factor, windowMinutes: STEP_UP_UNREADABLE_WINDOW_MINUTES };
  const row = facts.policy[action];
  if (!row.on) return null;
  if (action === "refunds") {
    const amount = facts.amountMinor;
    const threshold = facts.policy.refunds.amountMinor;
    // "Smaller refunds go through as today": only an amount above the threshold asks.
    if (typeof amount === "number" && Number.isFinite(amount) && amount <= threshold) return null;
  }
  return { factor, windowMinutes: row.minutes };
}

/** The factor an act takes: always-asked acts a strong one, the academy's rows their own. */
export function stepUpFactorOf(action: StepUpAction): StepUpFactor {
  return isStepUpAlwaysAction(action)
    ? STEP_UP_ALWAYS[action].factor
    : STEP_UP_OPTIONAL_FACTOR[action];
}

/** Whether a confirmation is spent by the act that uses it ("Every time"). */
export function stepUpSingleUse(action: StepUpAction): boolean {
  return isStepUpAlwaysAction(action) && STEP_UP_ALWAYS[action].everyTime;
}

/** What a step-up proof has been used for: the first kind of change that used it. */
export interface StepUpProofClaim {
  act: StepUpAction;
  /** The act was "Every time": the proof is spent. */
  single: boolean;
}

/**
 * Whether a step-up proof may confirm `action`, given what has used it (`existing`; null = nothing
 * yet). `claim`: bind it to this kind now. `reuse`: it was bound to this same kind, which is not
 * "Every time", and stays inside that kind's window. `refuse`: another kind used it, or it was
 * spent, or this act is "Every time" and needs a proof nothing has used: ask again.
 */
export function stepUpClaimDecision(
  existing: StepUpProofClaim | null,
  action: StepUpAction,
): "claim" | "reuse" | "refuse" {
  if (!existing) return "claim";
  if (existing.single || stepUpSingleUse(action)) return "refuse";
  return existing.act === action ? "reuse" : "refuse";
}

/** The rows whose value differs between two policies (the console's save bar counts them). */
export function stepUpPolicyChanges(
  before: StepUpPolicy,
  after: StepUpPolicy,
): StepUpOptionalAction[] {
  return STEP_UP_OPTIONAL_ACTIONS.filter((k) => {
    const b: StepUpRow & { amountMinor?: number } = before[k];
    const a: StepUpRow & { amountMinor?: number } = after[k];
    return b.on !== a.on || b.minutes !== a.minutes || b.amountMinor !== a.amountMinor;
  });
}
