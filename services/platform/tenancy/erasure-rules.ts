/** Tenant erasure rules (docs/policies/tenant-erasure.md): when the closing grace is over. */

/** Whether the closure sweep should publish `due` for this academy. */
export function eraseDue(status: string, eraseAt: Date | null, now: Date): boolean {
  return status === "closing" && eraseAt !== null && now.getTime() >= eraseAt.getTime();
}
