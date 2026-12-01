/**
 * @file dsl-ops-gate.ts
 * @description Who may confirm a safeguarding-lead change from Academorix Ops (ACA-2885 s2, owner
 * ruling 30 Nov), checked again in iam after the support service's roster gate
 * (`operatorWith("support", { stepUp: true })`, support/safeguarding-lead-ops.ts). The rule is
 * `opsGateRefusal` (dsl-nominations-rules.ts, pure and unit-tested); this file reads the session and
 * throws the matching refusal:
 *
 *   1. an Academorix Ops operator (the Operator Flag) in their own session, never a member acting
 *      under support access: anyone else gets `not_found`, as if the request did not exist;
 *   2. a second factor proved in the step-up window (`operator_step_up_required`, the shared operator
 *      rule of lib/operator-authority.ts, ACA-2707): the Ops app confirms and sends the same request
 *      again;
 *   3. a typed reason (`operator_reason_must_be_characters`): at least the platform's shortest, at
 *      most the longest the platform settings may allow (support applies the live rule first).
 *
 * Purpose: the operator gate of the Ops confirmation.
 * Boundary: AuthData and the typed reason only; no database or client.
 * Runtime: Encore service (iam).
 * Governing contract: Linear ACA-2885 (s2), ACA-2707 (operator step-up); services/platform/iam/AGENTS.md.
 */
import type { AuthData } from "../../../../../service-kit/auth-data";
import { coded } from "../../../../../service-kit/errors";
import {
  OPERATOR_REASON_MAX_BOUNDS,
  OPERATOR_REASON_MIN,
  OPERATOR_STEP_UP_CODE,
  OPERATOR_STEP_UP_REQUIRED,
  validOperatorReason,
} from "../../../../../service-kit/operator-authority";
import { hasFreshSecondFactor } from "../../../../../service-kit/step-up";
import { opsGateRefusal } from "./dsl-nominations-rules";

/** The widest reason the platform settings may allow (support has applied the live rule). */
const REASON_RULE = { min: OPERATOR_REASON_MIN, max: OPERATOR_REASON_MAX_BOUNDS.max } as const;

/** The refusal anyone but an operator gets: the request "does not exist". */
export const opsNotFound = () =>
  coded.notFound("iam_dsl_confirmation_not_found", "That confirmation request was not found");

/** (1) An Academorix Ops operator in their own session, else `not_found` (reads). */
export function requireOpsOperator<A extends Pick<AuthData, "operator" | "actingFor">>(a: A): A {
  if (a.operator !== true || a.actingFor) throw opsNotFound();
  return a;
}

/** (1), (2) and (3) in that order for a confirmation: answers the trimmed reason. */
export function opsConfirmGate(
  a: Pick<AuthData, "operator" | "actingFor" | "secondFactorAt"> &
    Pick<Partial<AuthData>, "stepUpMinutes">,
  reason: string | null | undefined,
): string {
  const refusal = opsGateRefusal({
    operator: a.operator === true,
    underSupport: !!a.actingFor,
    freshFactor: hasFreshSecondFactor(a),
    reason,
    reasonMin: REASON_RULE.min,
    reasonMax: REASON_RULE.max,
  });
  if (refusal === "not_operator") throw opsNotFound();
  if (refusal === "step_up")
    throw coded.permissionDenied(OPERATOR_STEP_UP_CODE, OPERATOR_STEP_UP_REQUIRED);
  // `reason` or none: the shared rule trims and answers (or throws its own refusal).
  return validOperatorReason(reason, REASON_RULE);
}
