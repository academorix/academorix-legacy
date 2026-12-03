/*
 * The audit reveal's reason rule (ACA-3192), pure so it is tested on its own: the same minimum the
 * server applies in revealAuditEvent (`audit_reason_required` under 3 characters after trimming).
 * The dialog refuses a shorter reason before asking; the server still decides.
 */
export const REVEAL_REASON_MIN = 3;

export function revealReasonMissing(reason: string): boolean {
  return reason.trim().length < REVEAL_REASON_MIN;
}
