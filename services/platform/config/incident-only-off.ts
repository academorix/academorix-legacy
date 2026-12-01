/*
 * Flags that go off only through an incident pause, never through a plain write to the flag store
 * (ACA-2919 kill switch, CTO FIG-88 30 Nov). Pure, so the unit test runs without the runtime.
 *
 *   identity.tokenRevocationCheck   the revoked-before check. Turning it ON is an ordinary operator
 *                                   write (production starts off until the test track's verify).
 *                                   Turning it OFF, or removing the override (production's
 *                                   default is off), is refused here: the escape is the Ops pause
 *                                   (support/ops-revocation-check.ts), which turns the check back on
 *                                   by itself after 60 minutes, so it can't be left off by mistake.
 */

/** The flags whose only write here is "on". */
export const INCIDENT_ONLY_OFF_FLAGS: ReadonlySet<string> = new Set([
  "identity.tokenRevocationCheck",
]);

/** The refusal's words (the Ops app shows its own copy for the code). */
export const INCIDENT_ONLY_OFF_REFUSAL =
  "This check goes off only through the incident pause in Ops (it turns back on by itself after 60 minutes)";

/** Whether a write of `value` to `key` is refused: anything but `true` for an incident-only flag. */
export function incidentOnlyOffRefused(key: string, value: unknown): boolean {
  return INCIDENT_ONLY_OFF_FLAGS.has(key) && value !== true;
}
