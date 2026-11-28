/*
 * The operator step-up policy (R1-108c, ACA-1051, board OpsStepUpPolicy), the pure part: which
 * operator writes ask for a second factor proved in the last few minutes
 * (`operator_step_up_required`, lib/operator-authority.ts) before they run. No Encore, no
 * database: the settings definitions file imports it, so the Settings Service validates a write
 * with the same list the gate reads.
 *
 * Two kinds of write:
 *
 *   always     fixed in code (`operatorWith(cap, { stepUp: true })`, authority.ts): a write that
 *              changes platform behaviour, an academy's standing or commercial state, the roster,
 *              or this policy itself. The editor lists them by capability; nothing turns them off.
 *   optional   the lower-stakes writes that do not ask by default. The platform setting
 *              `support.operator.stepUpActions` names the ones that ask too (default: none), so
 *              the policy can only ADD a step-up to today's rule, never take one away.
 */

// Type only (erased): the settings definitions file still imports nothing at runtime from here.
import type { OperatorCapability } from "@academorix/api";

/** The platform setting that holds the optional actions that ask (string[], platform scope). */
export const STEP_UP_ACTIONS_KEY = "support.operator.stepUpActions";

/**
 * The writes that always ask, one line per capability (what the editor shows; the code is the
 * `stepUp: true` calls). `platformConfig` includes changing this policy.
 */
export const STEP_UP_ALWAYS = [
  { id: "academyStanding", capability: "support" },
  { id: "billing", capability: "billing" },
  { id: "platformConfig", capability: "platform_config" },
  { id: "releases", capability: "releases" },
  { id: "roster", capability: "roster" },
  { id: "verification", capability: "verification_review" },
] as const;

/**
 * The writes an operator may make ask too, in the editor's order. Each one's endpoint calls
 * `operatorWithStepUpPolicy(<id>)` (authority.ts); every one needs the roster's `support`.
 *
 *   academyNote      a note on an academy's page (`POST /support/operator/tenants/:id/notes`)
 *   ownerEmail       resend the owner's verification email
 *   accessRequest    ask an academy's owners for a Support Grant
 *   inviteRevoke     revoke an academy invite
 *   deadLetterRetry  send a dead-lettered delivery again
 */
export const STEP_UP_OPTIONAL_ACTIONS = [
  "academyNote",
  "ownerEmail",
  "accessRequest",
  "inviteRevoke",
  "deadLetterRetry",
] as const;

export type StepUpOptionalAction = (typeof STEP_UP_OPTIONAL_ACTIONS)[number];

/** The roster capability each optional action needs (least privilege: as before the policy). */
export const STEP_UP_OPTIONAL_CAPABILITY: Readonly<
  Record<StepUpOptionalAction, OperatorCapability>
> = {
  academyNote: "support",
  ownerEmail: "support",
  accessRequest: "support",
  inviteRevoke: "support",
  deadLetterRetry: "support",
};

const isOptional = (v: unknown): v is StepUpOptionalAction =>
  STEP_UP_OPTIONAL_ACTIONS.some((a) => a === v);

/**
 * The settings validator: a list of known optional actions, each once (null = valid). An unknown
 * id is refused rather than dropped, so a typo never reads as "saved".
 */
export function stepUpActionsProblem(v: unknown): string | null {
  if (!Array.isArray(v)) return "must be a list of operator actions";
  if (!v.every(isOptional))
    return `choose from the operator actions listed: ${STEP_UP_OPTIONAL_ACTIONS.join(", ")}`;
  if (new Set(v).size !== v.length) return "each operator action may be listed once";
  return null;
}

/**
 * The optional actions that ask, from the stored value. A value that is not a list asks for
 * every optional action (fail closed: a broken value never loosens the rule); unknown ids in a
 * list are ignored.
 */
export function stepUpAsksFrom(v: unknown): ReadonlySet<StepUpOptionalAction> {
  if (!Array.isArray(v)) return new Set(STEP_UP_OPTIONAL_ACTIONS);
  return new Set(v.filter(isOptional));
}
