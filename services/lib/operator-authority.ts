import type { AuthData } from "./auth-data";
import { coded } from "./errors";
import { hasFreshSecondFactor } from "./step-up";

/*
 * Operator authority beyond "is an operator" (ADR-0015, ops auth hardening): the shared rules
 * every sensitive operator write applies at its endpoint. Pure (no Encore runtime beyond
 * APIError), so support, settings, config and verification share one definition.
 *
 *   step-up     a write that changes platform behaviour or an academy's commercial state needs a
 *               second factor proved in the last few minutes (lib/step-up.ts: at sign-in, or with
 *               POST /identity/me/step-up). The refusal is `permission_denied` with the stable
 *               code `operator_step_up_required`: the Ops app opens its confirm dialog and sends
 *               the SAME request again with the SAME Idempotency-Key.
 *   reason      a typed reason of 10–500 characters, kept in the operator trail.
 *   capability  the roster capability the write needs (the roster is read by the caller's
 *               service; this file only names them).
 */

/** The refusal's stable code (`details.fields[code]`); never renamed. */
export const OPERATOR_STEP_UP_CODE = "operator_step_up_required";

/** The refusal's message (the Ops app shows its own copy for the code). */
export const OPERATOR_STEP_UP_REQUIRED =
  "confirm your second factor to make this change (a code from your authenticator app, or your passkey)";

/**
 * `permission_denied` (`operator_step_up_required`) unless the session proved a second factor in
 * the step-up window. Call it AFTER the operator and capability checks (someone who may not make
 * the change learns nothing about the rule) and BEFORE any validation that reads state or any
 * write, so the retry after the confirm dialog is the first time the request does anything.
 */
export function requireOperatorStepUp(a: Pick<AuthData, "secondFactorAt" | "actingFor">): void {
  if (!hasFreshSecondFactor(a))
    throw coded.permissionDenied(OPERATOR_STEP_UP_CODE, OPERATOR_STEP_UP_REQUIRED);
}

export const OPERATOR_REASON_MIN = 10;
export const OPERATOR_REASON_MAX = 500;

/** The reason, trimmed, or `invalid_argument` (`operator_reason_must_be_characters`) outside 10–500. */
export function validOperatorReason(reason: string | null | undefined): string {
  const r = (reason ?? "").trim();
  if (r.length < OPERATOR_REASON_MIN || r.length > OPERATOR_REASON_MAX)
    throw coded.invalidArgument(
      "operator_reason_must_be_characters",
      `reason must be ${OPERATOR_REASON_MIN}–${OPERATOR_REASON_MAX} characters`,
    );
  return r;
}
