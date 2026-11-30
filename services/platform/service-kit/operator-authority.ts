import type { AuthData } from "./auth-data";
import { coded } from "./errors";
import { hasFreshSecondFactor } from "./step-up";

/*
 * Operator authority beyond "is an operator" (ADR-0015, ops auth hardening): the shared rules
 * every sensitive operator write applies at its endpoint. Pure (no Encore runtime beyond
 * APIError), so support, settings, config and verification share one definition.
 *
 *   step-up     a write that changes platform behaviour or an academy's commercial state needs a
 *               second factor proved in the last few minutes (platform/service-kit/step-up.ts: at sign-in, or with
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

/** The defaults of the two platform settings `ops.reason.minLength` and `ops.reason.maxLength`. */
export const OPERATOR_REASON_MIN = 10;
export const OPERATOR_REASON_MAX = 500;

/**
 * What an Ops operator may set: the shortest allowed reason can only be RAISED from today's 10 (a
 * shorter reason would weaken the operator trail, a security rule), the longest is 100 to 2000.
 * The settings definitions validate the same bounds; `reasonRule` re-applies them on read.
 */
export const OPERATOR_REASON_MIN_BOUNDS = { min: OPERATOR_REASON_MIN, max: 100 } as const;
export const OPERATOR_REASON_MAX_BOUNDS = { min: 100, max: 2000 } as const;

export interface ReasonRule {
  min: number;
  max: number;
}

const within = (v: unknown, b: { min: number; max: number }, fallback: number): number =>
  typeof v === "number" && Number.isInteger(v) && v >= b.min && v <= b.max ? v : fallback;

/**
 * The rule from the two platform setting values (`undefined` / unreadable / out of bounds = the
 * default, so an unreachable Settings Service never blocks an operator write).
 */
export function reasonRule(minLength?: unknown, maxLength?: unknown): ReasonRule {
  const min = within(minLength, OPERATOR_REASON_MIN_BOUNDS, OPERATOR_REASON_MIN);
  const max = within(maxLength, OPERATOR_REASON_MAX_BOUNDS, OPERATOR_REASON_MAX);
  return min <= max ? { min, max } : { min: OPERATOR_REASON_MIN, max: OPERATOR_REASON_MAX };
}

/**
 * The reason, trimmed, or `invalid_argument` (`operator_reason_must_be_characters`) outside the
 * rule (default 10–500; the live rule is the platform settings, see `reasonRule`).
 */
export function validOperatorReason(
  reason: string | null | undefined,
  rule: ReasonRule = reasonRule(),
): string {
  const r = (reason ?? "").trim();
  if (r.length < rule.min || r.length > rule.max)
    throw coded.invalidArgument(
      "operator_reason_must_be_characters",
      `reason must be ${rule.min}–${rule.max} characters`,
    );
  return r;
}
