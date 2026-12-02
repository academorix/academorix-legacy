import { ACADEMORIX_ROLES, type AcademorixGrant } from "@academorix/iam";

import type { ActingFor, AuthData } from "./auth-data";

/*
 * Support Access policy (spec 046) — pure, no Encore imports, so platform/service-kit/grants.ts, the authHandler
 * and the middleware share one definition.
 *
 *   Stripping List   inside an Impersonation Session without Special Allowance, these
 *                    permissions are removed from the impersonated member's grants: medical,
 *                    safeguarding / cases, message oversight and audit reveals. Role grants are
 *                    expanded into permission grants first (same scope, same conditions plus the
 *                    role's own), so nothing a role implies survives either.
 *   Financial Tag    endpoints that move money or change bank / card details carry
 *                    `tags: ["financial"]`; an Impersonation Session never reaches them.
 */

/** Exact keys removed without Special Allowance. */
export const STRIPPED_PERMISSIONS: readonly string[] = [
  "messages.oversee",
  "community.oversee",
  // Sending a post to an academy's public social channels is the academy's own act (CD-22).
  "community.publish_external",
  // Publishing a Showcase piece (a child's likeness) is the academy's own act (spec 059 SC-10).
  "showcase.publish",
  "audit.reveal_special",
  "audit.reveal_pii",
];

/** Key prefixes removed without Special Allowance (`medical.*`, `safeguarding.*`, `cases.*`). */
export const STRIPPED_PREFIXES: readonly string[] = ["medical.", "safeguarding.", "cases."];

/** Whether `permission` is on the Stripping List. */
export function isStrippedPermission(permission: string): boolean {
  return (
    STRIPPED_PERMISSIONS.includes(permission) ||
    STRIPPED_PREFIXES.some((p) => permission.startsWith(p))
  );
}

/** Tag on endpoints that move money or change payment / bank details (criterion 3.7). */
export const FINANCIAL_TAG = "financial";

/**
 * Tag on an endpoint of a tenant-data service that also serves a platform operator's system view
 * — data that belongs to no academy (system workflow runs, BL 14.19). The Impersonation
 * Middleware lets an operator outside a session reach it; the endpoint itself must answer
 * `not_found` to an operator for any academy scope (criterion 3.5) and check the second factor
 * (5.3) for the system one, as platform/service-kit/workflow-runs.ts `workflowScope` does.
 */
export const OPERATOR_SYSTEM_TAG = "operator-system";

/**
 * Tag on an endpoint only the person's own first-party session may call, never a support session
 * acting for them: the press on an outside assistant's approval card (ACA-2723 threat SA), where
 * acting for the person would be approving for them. The Impersonation Middleware refuses such a
 * call in a session with `permission_denied` FIRST, before and whatever the support recording
 * does (ACA-3114): the refusal never depends on the Support Service answering.
 */
export const FIRST_PARTY_ONLY_TAG = "first-party-only";

/** The refusal message a first-party-only endpoint answers in an Impersonation Session. */
export const FIRST_PARTY_ONLY_REFUSAL =
  "Only the person themself can do this, from their own session";

/** The refusal message a financial endpoint answers in an Impersonation Session. */
export const FINANCIAL_REFUSAL =
  "Payments, payouts and bank or card details can't be changed under support access";

/** The refusal an ended (revoked / expired) Impersonation Session answers with. */
export const SESSION_ENDED = "support access ended";

/** Whether the request runs in an Impersonation Session that must lose special categories. */
export function mustStrip(actingFor: ActingFor | null | undefined): boolean {
  return !!actingFor && !actingFor.special;
}

/**
 * The impersonated member's grants with the Stripping List removed: permission grants on the
 * list are dropped; role grants become one permission grant per (permission, condition set) the
 * role holds, minus the list. An unknown role is dropped (fail closed).
 */
export function stripSpecialGrants(grants: readonly AcademorixGrant[]): AcademorixGrant[] {
  const out: AcademorixGrant[] = [];
  for (const g of grants) {
    if (g.permission !== undefined) {
      if (!isStrippedPermission(g.permission)) out.push(g);
      continue;
    }
    const role = (
      ACADEMORIX_ROLES as Record<string, (typeof ACADEMORIX_ROLES)[keyof typeof ACADEMORIX_ROLES]>
    )[g.role];
    if (!role) continue;
    const { role: _role, ...base } = g;
    for (const [permission, alternatives] of role.grants) {
      if (isStrippedPermission(permission)) continue;
      for (const when of alternatives) {
        const conditions = [...new Set([...(g.conditions ?? []), ...when])];
        out.push({ ...base, permission, conditions } as AcademorixGrant);
      }
    }
  }
  return out;
}

/** What the Impersonation Middleware does with one call (pure; the middleware applies it). */
export type GuardDecision =
  | { kind: "pass" }
  | { kind: "not_found" }
  | { kind: "first_party_only" }
  | { kind: "financial" }
  | { kind: "record" };

/**
 * Criterion 3.5: an operator outside an Impersonation Session gets `not_found` from every tenant
 * endpoint. ACA-3114: a first-party-only endpoint is refused in a session before anything else
 * (the self-approval rule comes first). Criterion 3.7: financial endpoints are refused in a
 * session. Criterion 4.1: every other call in a session is served and recorded.
 */
export function guardDecision(call: {
  operator: boolean;
  actingFor: ActingFor | null;
  tags: readonly string[];
}): GuardDecision {
  if (call.actingFor) {
    if (call.tags.includes(FIRST_PARTY_ONLY_TAG)) return { kind: "first_party_only" };
    return call.tags.includes(FINANCIAL_TAG) ? { kind: "financial" } : { kind: "record" };
  }
  if (call.operator)
    return call.tags.includes(OPERATOR_SYSTEM_TAG) ? { kind: "pass" } : { kind: "not_found" };
  return { kind: "pass" };
}

/** The second factors that open operator surfaces (criterion 5.3). */
export const OPERATOR_FACTORS: readonly string[] = ["totp", "backup_code", "passkey"];

/** Stable message of the refusal; the console shows its own enrol / re-sign-in state. */
export const OPERATOR_FACTOR_REQUIRED = "the operator console needs a second factor";

/**
 * Criterion 5.3 — every operator action (support console, platform settings, config overrides)
 * requires a second factor on this sign-in, regardless of any academy's policy: the session was
 * signed in with a TOTP code, a backup code or a passkey (`AuthData.secondFactor`, stamped by
 * identity when the session was created). A password, magic-link, social or trusted-device
 * sign-in does not count. Fails closed: no Operator Flag, an Impersonation Session, or a missing
 * / unknown factor answers false.
 */
export function operatorFactorPresent(
  a: Pick<AuthData, "operator" | "actingFor" | "secondFactor">,
): boolean {
  if (a.operator !== true || a.actingFor) return false;
  return typeof a.secondFactor === "string" && OPERATOR_FACTORS.includes(a.secondFactor);
}

/** Stable messages of the operator session policy's refusals (identity/operator-session.ts). */
export const OPERATOR_SESSION_LOCKED = "the operator session is locked: confirm your second factor";
export const OPERATOR_SESSION_EXPIRED = "the operator session has ended: sign in again";
/**
 * ACA-2764: the operator has one second factor or no unused backup codes. Ops opens only with two
 * factors (a passkey and the app, or two passkeys) plus backup codes; the gate asks for what is
 * missing (identity/backup-code-rule.ts `operatorEnrolmentComplete`).
 */
export const OPERATOR_ENROLMENT_INCOMPLETE =
  "add a second way to confirm it's you and save your backup codes before Ops opens";

/**
 * Why the operator session policy withholds operator authority from this request, or null: the
 * session sat idle past the timeout (`idle`: a fresh second factor unlocks it), outlived the
 * operator maximum age (`expired`: sign in again), or belongs to an operator whose enrolment is
 * not finished (`enrol`, ACA-2764: two factors plus backup codes). Set by the authHandler only.
 * Every caller refuses on ANY non-null answer.
 */
export function operatorSessionBlock(
  a: Pick<AuthData, "operatorSession">,
): "idle" | "expired" | "enrol" | null {
  const s = a.operatorSession?.state;
  if (!s || s === "active") return null;
  if (s === "idle" || s === "enrol") return s;
  // Any state this build doesn't know withholds authority too (fail closed).
  return "expired";
}

/**
 * Whether the request may use operator authority: the factor rule above AND the operator session
 * policy (not idle-locked, not past the operator maximum age). Every operator surface — support,
 * settings, config, verification review, ai, system workflow runs — asks this one question.
 */
export function operatorFactorSatisfied(
  a: Pick<AuthData, "operator" | "actingFor" | "secondFactor" | "operatorSession">,
): boolean {
  return operatorFactorPresent(a) && operatorSessionBlock(a) === null;
}
