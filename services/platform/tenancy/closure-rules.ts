/** Tenant erasure rules (docs/policies/tenant-erasure.md): the grace period and the name check. */

export const CLOSING_GRACE_DAYS = 30;

const DAY = 86_400_000;

/** When erasure starts for a closure requested at `now`. */
export function eraseAfter(now: Date): Date {
  return new Date(now.getTime() + CLOSING_GRACE_DAYS * DAY);
}

/** The owner must type the academy name exactly (trimmed, case-insensitive). */
export function nameConfirmed(typed: string, academyName: string): boolean {
  return typed.trim().toLowerCase() === academyName.trim().toLowerCase();
}

/** Whether the sweep should publish the erasure request for this academy. */
export function eraseDue(status: string, eraseAt: Date | null, now: Date): boolean {
  return status === "closing" && eraseAt !== null && now.getTime() >= eraseAt.getTime();
}
