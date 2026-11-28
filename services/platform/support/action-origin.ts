/*
 * Where an operator action came from (ACA-2446), the pure part. No Encore.
 *
 * An action the operator confirmed on an Ops assistant card carries `origin: "assistant"`; the
 * operator trail row (`operator_tenant_log.origin`) and the academy's audit entry (an `origin`
 * change line) then say "AI suggested". It is a MARK, never authority: the operator still pressed
 * Confirm, and the endpoint checks the roster capability, the reason and the second factor exactly
 * as for an action typed on the academy page. The page sends the value, so nothing decides on it;
 * an unknown value is read as no origin (typed by the operator).
 */

/** The only origin besides "typed on a page" (null). */
export type ActionOrigin = "assistant";

export const ACTION_ORIGINS: readonly ActionOrigin[] = ["assistant"];

/** The origin a request or a row names, or null (typed by the operator, or an unknown value). */
export function originOf(v: unknown): ActionOrigin | null {
  return (ACTION_ORIGINS as readonly unknown[]).includes(v) ? (v as ActionOrigin) : null;
}

/** The audit change line that marks an AI-suggested action (none for a typed one). */
export function originChanges(
  origin: ActionOrigin | null,
): { field: "origin"; after: ActionOrigin; class: "internal" }[] {
  return origin ? [{ field: "origin", after: origin, class: "internal" }] : [];
}
